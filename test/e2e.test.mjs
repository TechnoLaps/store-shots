import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../src/browser.mjs';
import { capture } from '../src/capture.mjs';
import { resolveConfig } from '../src/config.mjs';

const CLI = fileURLToPath(new URL('../bin/store-shots.mjs', import.meta.url));

let browser = null;
try {
  browser = findBrowser();
} catch {
  // no browser here: the end-to-end tests below are skipped
}
const skip = browser ? false : 'no Chrome, Chromium or Edge found (set CHROME_PATH to run these)';

/** A tiny app: reports what it saw (language, storage, color scheme) and adds an element after a delay. */
const PAGE = (extra = '') => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;font:28px sans-serif"><h1>Fixture</h1>${extra}
<script>
  const seen = { page: location.pathname, lang: navigator.language, theme: localStorage.getItem('theme'), dark: matchMedia('(prefers-color-scheme: dark)').matches };
  navigator.sendBeacon('/__seen', JSON.stringify(seen));
  setTimeout(() => { const d = document.createElement('div'); d.id = 'late'; d.textContent = 'Loaded later'; document.body.appendChild(d); }, 300);
</script>`;

let server;
let base;
const seenByPage = [];
const acceptLanguage = [];

before(async () => {
  server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/__seen') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seenByPage.push(JSON.parse(body));
        res.writeHead(204).end();
      });
      return;
    }
    if (req.url === '/') acceptLanguage.push(req.headers['accept-language']);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(req.url === '/long' ? PAGE('<div style="height:3000px">tall</div>') : PAGE());
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  // Don't let the fixture server keep the process alive. Root-level `after` hooks aren't reliable on
  // every Node version (on 20.5 the test run never exited and hung `npm publish` via prepublishOnly).
  // Chrome and the child processes keep the loop alive for as long as a test actually needs it.
  server.unref();
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  // Chrome keeps idle connections to the fixture server open; close them explicitly or the
  // test process never exits on some Node versions (seen on Node 20.5), which hangs `npm publish`.
  server?.closeAllConnections?.();
  server?.close();
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'store-shots-test-'));
const pngSize = (file) => {
  const b = fs.readFileSync(file);
  assert.equal(b.subarray(1, 4).toString(), 'PNG');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
};

test('captures every language and shot with the right language, storage, color scheme and size', { skip }, async () => {
  const outDir = tmp();
  const config = resolveConfig(
    {
      baseUrl: base,
      colorScheme: 'dark',
      languages: ['en-US', 'ar'],
      settleMs: 0,
      localStorage: { '*': { theme: 'sand' }, ar: { theme: 'night' } },
      shots: [
        { name: 'home', path: '/', waitFor: '#late' },
        { name: 'long', path: '/long', waitForText: 'Loaded later', fullPage: true },
      ],
    },
    { configDir: outDir },
  );
  const { files } = await capture(config);

  assert.equal(files.length, 4);
  assert.deepEqual(pngSize(path.join(outDir, 'screenshots', 'en-US', 'home.png')), { width: 1080, height: 2160 });
  assert.deepEqual(pngSize(path.join(outDir, 'screenshots', 'ar', 'home.png')), { width: 1080, height: 2160 });
  const long = pngSize(path.join(outDir, 'screenshots', 'en-US', 'long.png'));
  assert.equal(long.width, 1080);
  assert.ok(long.height > 3000 * 3, `full-page capture should be taller than the viewport, got ${long.height}`);

  const home = (lang) => seenByPage.find((s) => s.page === '/' && s.lang === lang);
  assert.ok(home('en-US') && home('ar'), 'the page saw both languages');
  assert.equal(home('en-US').theme, 'sand'); // "*" storage
  assert.equal(home('ar').theme, 'night'); //   per-language storage wins over "*"
  assert.equal(home('ar').dark, true); //        prefers-color-scheme: dark
  assert.ok(acceptLanguage.some((h) => h?.startsWith('ar')), `Accept-Language header was sent: ${acceptLanguage}`);
});

test('a wait that never happens fails with the shot name and selector', { skip }, async () => {
  const config = resolveConfig(
    { baseUrl: base, settleMs: 0, timeoutMs: 1500, languages: ['en-US'], shots: [{ name: 'never', path: '/', waitFor: '#does-not-exist' }] },
    { configDir: tmp() },
  );
  await assert.rejects(capture(config), /shot "never".*does-not-exist|shot "never".*Waiting for selector/s);
});

// Async on purpose: a blocking spawnSync would freeze this process, which is also serving the fixture page.
const run = (args, cwd) =>
  new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ status: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout, stderr });
    });
  });

test('CLI: --help, --version, init, a run with --lang/--only/--out, and clear errors', { skip }, async () => {
  const help = await run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage/);
  assert.match((await run(['--version'])).stdout, /^\d+\.\d+\.\d+/);

  const dir = tmp();
  assert.equal((await run(['init'], dir)).status, 0);
  assert.ok(fs.existsSync(path.join(dir, 'store-shots.config.json')));
  const again = await run(['init'], dir);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already exists/);

  const cfg = path.join(dir, 'app.json');
  fs.writeFileSync(cfg, JSON.stringify({ baseUrl: 'http://invalid.test', languages: ['en-US', 'ar'], settleMs: 0, shots: [{ name: 'home', path: '/' }, { name: 'long', path: '/long' }] }));
  const out = path.join(dir, 'out');
  const ok = await run([cfg, '--base', base, '--lang', 'ar', '--only', 'home', '--out', out], dir);
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(fs.existsSync(path.join(out, 'ar', 'home.png')));
  assert.ok(!fs.existsSync(path.join(out, 'en-US')), '--lang limited the run to Arabic');
  assert.ok(!fs.existsSync(path.join(out, 'ar', 'long.png')), '--only limited the run to one shot');

  assert.equal((await run(['--nope'], dir)).status, 1);
  const missing = await run([path.join(dir, 'missing.json')], dir);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /store-shots init/);
});
