// Regenerates the README images: serves docs/demo, captures it with store-shots, then composes
// docs/showcase.png and docs/feature-graphic.png with Chrome. Run: node docs/make-images.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findBrowser } from '../src/browser.mjs';
import { capture } from '../src/capture.mjs';
import { readConfigFile, resolveConfig } from '../src/config.mjs';

const docs = path.dirname(fileURLToPath(import.meta.url));
const demo = path.join(docs, 'demo');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(path.join(demo, 'index.html')));
});
await new Promise((resolve) => server.listen(4173, '127.0.0.1', resolve));

try {
  const configFile = path.join(demo, 'store-shots.config.json');
  const config = resolveConfig(readConfigFile(configFile), { configDir: demo });
  await capture(config, { log: console.log });

  const framed = (lang, theme, name) => `data:image/png;base64,${fs.readFileSync(path.join(config.framedOutDir, lang, theme, `${name}.png`)).toString('base64')}`;
  const phones = [['en', 'light', '01-today'], ['ar', 'dark', '02-stats'], ['en', 'dark', '03-settings'], ['ar', 'light', '01-today']];
  const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true });
  const page = await browser.newPage();

  // Four framed phone screenshots side by side, transparent background so it suits light and dark pages.
  await page.setViewport({ width: 1600, height: 692, deviceScaleFactor: 1 });
  await page.setContent(`<body style="margin:0;background:transparent;display:flex;gap:24px;padding:16px;justify-content:center">
    ${phones.map((p) => `<img src="${framed(...p)}" style="height:660px;border-radius:22px;box-shadow:0 10px 30px rgba(15,23,42,.25)">`).join('')}</body>`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: path.join(docs, 'showcase.png'), omitBackground: true });

  fs.copyFileSync(path.join(config.framedOutDir, 'en', 'dark', '04-feature.png'), path.join(docs, 'feature-graphic.png'));

  // The README banner: a PNG with its own background, so it reads the same on light and dark pages and in
  // Markdown viewers that don't show SVG or raw HTML.
  const logo = fs.readFileSync(path.join(docs, 'logo.svg'), 'utf8').replace('width="128" height="128"', 'width="168" height="168"');
  await page.setViewport({ width: 1600, height: 400, deviceScaleFactor: 1 });
  await page.setContent(`<body style="margin:0;background:transparent;font-family:'Segoe UI',-apple-system,Roboto,Arial,sans-serif">
    <div style="margin:16px;height:368px;border-radius:32px;display:flex;align-items:center;gap:48px;padding:0 72px;box-sizing:border-box;
      background:radial-gradient(circle at 12% 20%,rgba(34,211,238,.28),transparent 45%),radial-gradient(circle at 90% 90%,rgba(99,102,241,.45),transparent 55%),linear-gradient(135deg,#0f172a,#1e1b4b)">
      ${logo}
      <div style="flex:1">
        <div style="font-size:92px;font-weight:700;letter-spacing:-3px;color:#f8fafc;line-height:1">store<span style="color:#818cf8">-</span>shots</div>
        <div style="font-size:30px;color:#cbd5e1;margin-top:18px">Store-ready screenshots from your app's web build</div>
        <div style="display:flex;gap:12px;margin-top:28px">${['Languages × themes', 'Tap-through steps', 'Captions & frames', 'Your own Chrome']
          .map((t) => `<span style="font-size:20px;color:#e0e7ff;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);padding:8px 16px;border-radius:999px">${t}</span>`).join('')}</div>
      </div>
    </div></body>`);
  await page.screenshot({ path: path.join(docs, 'banner.png'), omitBackground: true });

  await browser.close();
  console.log('wrote docs/showcase.png, docs/feature-graphic.png and docs/banner.png');
} finally {
  server.close();
}
