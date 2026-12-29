// 1.3: App Store presets, `hide`, warnings for misspelled keys, and a clear error when the app isn't running.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { findBrowser } from '../src/browser.mjs';
import { capture, describePlan } from '../src/capture.mjs';
import { resolveConfig } from '../src/config.mjs';

const shots = [{ name: '01-home', path: '/' }];

test('App Store presets give sizes App Store Connect accepts, without the Google Play warning', () => {
  const sizes = { iphone: [1206, 2622], iphoneMax: [1320, 2868], ipad13: [2064, 2752] };
  for (const [device, [width, height]] of Object.entries(sizes)) {
    const c = resolveConfig({ device, frame: true, shots });
    assert.deepEqual(c.size, { width, height }, device);
    assert.deepEqual(c.warnings, [], device);
    assert.deepEqual(c.frame.size, { preset: device, width, height }, 'a frame defaults to the same store size');
  }
  // an explicit frame size still wins, and Android devices keep their default
  assert.equal(resolveConfig({ device: 'iphone', frame: { size: 'playPhone' }, shots }).frame.size.preset, 'playPhone');
  assert.equal(resolveConfig({ device: 'tablet10', frame: true, shots }).frame.size.preset, 'playPhone');
});

test('unknown keys: a warning with a suggestion, never an error', () => {
  const warnings = (raw) => resolveConfig({ shots, ...raw }).warnings;
  assert.match(warnings({ colourScheme: 'dark' }).join(), /unknown key "colourScheme".*did you mean "colorScheme"/);
  assert.match(warnings({ basurl: 'x' }).join(), /did you mean "baseUrl"/);
  assert.match(warnings({ viewport: { widht: 5 } }).join(), /"viewport".*"widht".*"width"/);
  assert.match(warnings({ shots: [{ name: 'a', path: '/', waitForTxt: 'Hi' }] }).join(), /Shot "a".*"waitForTxt".*"waitForText"/);
  const far = warnings({ somethingElse: 1 });
  assert.equal(far.length, 1);
  assert.doesNotMatch(far[0], /did you mean/);
  assert.deepEqual(warnings({ $schema: 'x', _note: 'a comment', '//': 'another' }), []);
});

test('every example config resolves without unknown-key warnings', () => {
  const dir = new URL('../examples/', import.meta.url);
  for (const file of fs.readdirSync(dir)) {
    const c = resolveConfig(JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8')));
    assert.deepEqual(c.warnings, [], file);
  }
});

test('hide: a selector or a list; the shot adds to the global list', () => {
  const c = resolveConfig({ hide: '#cookies', shots: [{ name: 'a', path: '/' }, { name: 'b', path: '/', hide: ['.chat', '.promo'] }] });
  assert.deepEqual(c.shots.map((s) => s.hide), [['#cookies'], ['#cookies', '.chat', '.promo']]);
  assert.deepEqual(resolveConfig({ shots }).shots[0].hide, []);
  assert.match(describePlan(c), /hide: #cookies, \.chat, \.promo/);
  assert.throws(() => resolveConfig({ hide: 5, shots }), /"hide"/);
  assert.throws(() => resolveConfig({ hide: [''], shots }), /"hide"/);
  assert.throws(() => resolveConfig({ shots: [{ name: 'a', path: '/', hide: [] }] }), /Shot "a" hide/);
});

let browser = null;
try {
  browser = findBrowser();
} catch {
  // no browser here: the tests below are skipped
}
const skip = browser ? false : 'no Chrome, Chromium or Edge found (set CHROME_PATH to run these)';

// The banner covers the button, so a click only lands when the banner is already hidden. The strict
// Content-Security-Policy checks that hiding doesn't rely on an inline <style>, which such apps block.
const PAGE = `<!doctype html><meta charset="utf-8"><title>hide</title>
<body><button id="go">Go</button><div id="banner">Cookies?</div><div id="chat">Chat</div><script src="/app.js"></script>`;
const APP = `
  const s = (id, css) => Object.assign(document.getElementById(id).style, css);
  s('banner', { position: 'fixed', inset: '0', background: 'red' });
  const report = (at) => navigator.sendBeacon('/__seen', JSON.stringify({ at, page: location.search, banner: getComputedStyle(banner).display, chat: getComputedStyle(chat).display }));
  go.addEventListener('click', () => { document.title = 'clicked'; report('click'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'a') report('key'); if (e.key === 'n') location.search = '?next'; });
`;
let server;
let base;
let seen = [];
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/__seen') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seen.push(JSON.parse(body));
        res.writeHead(204).end();
      });
      return;
    }
    if (req.url === '/app.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(APP);
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'; style-src 'self'" }).end(PAGE);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  server.unref();
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server?.closeAllConnections?.();
  server?.close();
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'store-shots-test-'));
const run = (raw) => capture(resolveConfig({ baseUrl: base, settleMs: 0, stepDelayMs: 0, timeoutMs: 8000, ...raw }, { configDir: tmp() }));

test('hide: applies before the steps, and a shot\'s own list does not leak into the next one', { skip }, async () => {
  seen = [];
  await run({
    flow: 'continuous',
    hide: '#banner',
    shots: [
      { name: 'a', hide: '#chat', steps: [{ click: { selector: '#go' } }, { press: 'a' }] },
      { name: 'b', steps: [{ press: 'a' }, { wait: 200 }] },
    ],
  });
  assert.deepEqual(seen.map((s) => [s.at, s.banner, s.chat]), [['click', 'none', 'none'], ['key', 'none', 'none'], ['key', 'none', 'block']]);
});

test('hide: still applied when a step loads another page', { skip }, async () => {
  const image = async (raw) => fs.readFileSync((await run(raw)).files[0]);
  const steps = [{ press: 'n' }, { wait: 600 }];
  const hidden = await image({ hide: ['#banner', '#chat'], shots: [{ name: 'a', steps }] });
  const plain = await image({ hide: ['#banner', '#chat'], shots: [{ name: 'a', path: '/?next' }] });
  const shown = await image({ shots: [{ name: 'a', path: '/?next' }] });
  assert.ok(hidden.equals(plain), 'same picture as loading that page directly');
  assert.ok(!hidden.equals(shown), 'and not the one with the banner');
});

test('hide: an invalid selector fails with its name', { skip }, async () => {
  await assert.rejects(run({ hide: 'div[', shots }), /shot "01-home".*"hide".*div\[/s);
});

test('an app that is not running gives a clear error', { skip }, async () => {
  const spare = http.createServer();
  await new Promise((resolve) => spare.listen(0, '127.0.0.1', resolve));
  const { port } = spare.address();
  await new Promise((resolve) => spare.close(resolve));
  await assert.rejects(run({ baseUrl: `http://127.0.0.1:${port}`, shots }), new RegExp(`Nothing is answering at http://127\\.0\\.0\\.1:${port}.*baseUrl`, 's'));
});
