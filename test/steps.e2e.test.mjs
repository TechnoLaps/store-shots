// End-to-end: drive a tap-driven app (no URLs per screen) through steps, across languages and themes, with frames.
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
  // no browser here: these tests are skipped
}
const skip = browser ? false : 'no Chrome, Chromium or Edge found (set CHROME_PATH to run these)';

/**
 * A small single-URL app in the style of an Expo web build: screens switch on taps, sign-in and settings
 * live in localStorage, the settings list scrolls inside a container, and it reports what it saw.
 */
const APP = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;font:22px sans-serif"><div id="root"></div>
<script>
  const report = (data) => navigator.sendBeacon('/__seen', JSON.stringify({ lang: navigator.language, ...data }));
  const prefs = JSON.parse(localStorage.getItem('prefs') || '{}');
  const visits = Number(localStorage.getItem('visits') || 0) + 1;
  localStorage.setItem('visits', String(visits));
  report({ event: 'load', visits, prefs, session: localStorage.getItem('session'), dark: matchMedia('(prefers-color-scheme: dark)').matches });
  document.body.style.background = prefs.theme === 'dark' ? '#111' : '#fafafa';
  document.body.style.color = prefs.theme === 'dark' ? '#eee' : '#111';
  const ar = navigator.language.startsWith('ar');
  const root = document.getElementById('root');
  const screens = {
    signin: () => '<h2>Welcome</h2><input aria-label="Email" value="old@example.com" onblur="report({ event: &quot;blur&quot; })"><div role="button" id="go" style="padding:12px">Sign in</div>',
    home: () => '<h2>Home</h2><div role="button" id="settings" style="padding:12px">' + (ar ? 'الإعدادات' : 'Settings') + '</div><div aria-label="Open menu" role="button" style="padding:12px">&#9776;</div>',
    settings: () => '<div id="list" style="height:700px;overflow:auto"><div style="height:2500px">Top of the list</div><div>Bottom item</div></div>',
  };
  function show(name) {
    root.innerHTML = screens[name]();
    if (name === 'signin') document.getElementById('go').onclick = () => {
      localStorage.setItem('session', document.querySelector('input').value);
      show('home');
    };
    if (name === 'home') document.getElementById('settings').onclick = () => show('settings');
    if (name === 'settings') document.getElementById('list').onscroll = (e) => report({ event: 'scroll', top: e.target.scrollTop });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const p = document.createElement('p'); p.textContent = 'Pressed Enter'; root.appendChild(p); }
  });
  show(localStorage.getItem('session') ? 'home' : 'signin');
</script>`;

let server;
let base;
const seen = [];

before(async () => {
  server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/__seen') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seen.push(JSON.parse(body));
        res.writeHead(204).end();
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(APP);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  server.unref(); // see e2e.test.mjs: don't let the fixture server keep the process alive
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server?.closeAllConnections?.();
  server?.close();
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'store-shots-steps-'));
const pngSize = (file) => {
  const b = fs.readFileSync(file);
  assert.equal(b.subarray(1, 4).toString(), 'PNG');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
};
const waitForBeacons = async () => new Promise((r) => setTimeout(r, 300));

const FLOW = {
  flow: 'continuous',
  startPath: '/app',
  languages: ['en-US', 'ar'],
  themes: ['light', 'dark'],
  settleMs: 0,
  stepDelayMs: 50,
  timeoutMs: 5000,
  waitUntil: 'load',
  localStorage: { '*': { prefs: { theme: '{theme}', lang: '{lang}' }, visits: '0' } },
  frame: { background: { light: '#e0f2fe', dark: 'linear-gradient(#000, #333)' }, color: { light: '#0c4a6e', dark: '#ffffff' } },
  shots: [
    {
      name: '01-home',
      steps: [
        { type: { label: 'Email', value: 'demo@example.com' } },
        { click: 'Sign in' },
        { waitForText: 'Home' },
      ],
      caption: { 'en-US': 'Everything in one place', ar: 'كل شيء في مكان واحد' },
      frame: { size: 'featureGraphic' },
    },
    {
      name: '02-settings',
      steps: [
        { click: { text: { '*': 'Settings', ar: 'الإعدادات' } } },
        { waitFor: '#list' },
        { scroll: { y: 3000 } },
        { wait: 100 },
      ],
      waitForText: 'Bottom item',
      caption: { '*': 'Settings', ar: 'الإعدادات' },
    },
    // Reloading the page keeps the sign-in: storage is seeded only on the first load in this flow.
    { name: '03-reloaded', path: '/app', waitForText: 'Home', frame: false },
    { name: '04-keys', steps: [{ click: { label: 'Open menu' } }, { press: 'Enter' }, { waitForText: 'Pressed Enter' }], frame: false },
  ],
};

test('continuous flow: steps drive a tap-only app per language and theme, keep state, and frame the shots', { skip }, async () => {
  const dir = tmp();
  seen.length = 0;
  const config = resolveConfig({ ...FLOW, baseUrl: base }, { configDir: dir });
  const { files, framed } = await capture(config);
  await waitForBeacons();

  assert.equal(files.length, 16);
  assert.equal(framed.length, 8);
  for (const lang of ['en-US', 'ar']) {
    for (const theme of ['light', 'dark']) {
      for (const name of ['01-home', '02-settings', '03-reloaded', '04-keys']) {
        assert.deepEqual(pngSize(path.join(dir, 'screenshots', lang, theme, `${name}.png`)), { width: 1080, height: 2160 });
      }
      assert.deepEqual(pngSize(path.join(dir, 'screenshots-framed', lang, theme, '01-home.png')), { width: 1024, height: 500 });
      assert.deepEqual(pngSize(path.join(dir, 'screenshots-framed', lang, theme, '02-settings.png')), { width: 1080, height: 1920 });
      assert.ok(!fs.existsSync(path.join(dir, 'screenshots-framed', lang, theme, '03-reloaded.png')), 'frame: false skips framing');

      const loads = seen.filter((s) => s.event === 'load' && s.lang === lang && s.prefs.theme === theme);
      assert.equal(loads.length, 2, `${lang}/${theme}: one start load and one reload`);
      assert.deepEqual(loads[0].prefs, { theme, lang }, '{theme} and {lang} placeholders were filled in');
      assert.equal(loads[0].dark, theme === 'dark', 'prefers-color-scheme follows the theme');
      assert.equal(loads[0].session, null);
      assert.equal(loads[1].session, 'demo@example.com', 'typed value replaced the old one and the sign-in survived the reload');
      assert.equal(loads[1].visits, 2, 'seeded storage was not re-applied on the reload');
      assert.ok(seen.some((s) => s.event === 'scroll' && s.lang === lang && s.top > 1000), `${lang}: scrolled inside the list container`);
    }
  }
});

test('reload flow (default): each shot starts from the seeded state; a missing element names the step', { skip }, async () => {
  const dir = tmp();
  seen.length = 0;
  const config = resolveConfig(
    {
      baseUrl: base,
      startPath: '/app',
      settleMs: 0,
      timeoutMs: 1500,
      waitUntil: 'load',
      localStorage: { '*': { visits: '0' } },
      shots: [
        { name: 'a', steps: [{ click: 'Sign in' }, { waitForText: 'Home' }] },
        { name: 'b', path: '/app', waitForText: 'Home' }, // the sign-in was kept in storage...
      ],
    },
    { configDir: dir },
  );
  await capture(config);
  await waitForBeacons();
  assert.deepEqual(seen.filter((s) => s.event === 'load').map((s) => s.visits), [1, 1], '...but storage is re-seeded on every load');

  // The field typed into is blurred before the screenshot (no focus ring or caret), unless keepFocus is set.
  seen.length = 0;
  await capture(resolveConfig({ baseUrl: base, startPath: '/app', settleMs: 0, waitUntil: 'load', shots: [{ name: 'typed', steps: [{ type: { label: 'Email', value: 'x' } }] }] }, { configDir: dir }));
  await waitForBeacons();
  assert.ok(seen.some((s) => s.event === 'blur'), 'the focused field was blurred');

  const failing = resolveConfig({ baseUrl: base, startPath: '/app', settleMs: 0, waitUntil: 'load', shots: [{ name: 'x', steps: [{ click: { text: 'Nope' }, timeoutMs: 800 }] }] }, { configDir: dir });
  await assert.rejects(capture(failing), /shot "x".*step 1 \(click text "Nope"\).*no visible element with text "Nope"/s);
});

const run = (args, cwd) =>
  new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ status: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout, stderr });
    });
  });

test('CLI --list prints the plan without opening a browser; --theme limits themes', async () => {
  const dir = tmp();
  const cfg = path.join(dir, 'app.json');
  fs.writeFileSync(cfg, JSON.stringify({ ...FLOW, baseUrl: 'http://localhost:9' }));
  const res = await run([cfg, '--list', '--theme', 'dark', '--lang', 'ar', '--only', '02-settings'], dir);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /ar \/ dark \(rtl\)/);
  assert.doesNotMatch(res.stdout, /light/);
  assert.match(res.stdout, /01-home \(steps only\)/);
  assert.match(res.stdout, /step 1 \(click text "الإعدادات"\)/);
  assert.match(res.stdout, /framed 1080x1920 "الإعدادات"/);
  assert.match(res.stdout, /localStorage: prefs, visits/);
  assert.doesNotMatch(res.stdout, /03-reloaded/, '--only drops later shots in continuous flow');
  assert.ok(!fs.existsSync(path.join(dir, 'screenshots')), 'nothing was captured');
});
