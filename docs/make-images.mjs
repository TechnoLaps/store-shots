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
  await browser.close();
  console.log('wrote docs/showcase.png and docs/feature-graphic.png');
} finally {
  server.close();
}
