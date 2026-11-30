import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { findBrowser } from './browser.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Take every screenshot in a resolved config (see resolveConfig).
 * Each language gets its own throwaway browser profile, so nothing leaks between runs.
 * Returns { files, outDir, size }.
 */
export async function capture(config, { log = () => {}, executablePath } = {}) {
  const exe = executablePath ?? findBrowser(config.browserPath);
  const files = [];

  for (const lang of config.languages) {
    const dir = path.join(config.outDir, lang);
    fs.mkdirSync(dir, { recursive: true });
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'store-shots-'));
    const browser = await puppeteer.launch({
      executablePath: exe,
      headless: true,
      userDataDir: profile,
      args: [`--lang=${lang}`, '--hide-scrollbars', ...(config.disableWebSecurity ? ['--disable-web-security'] : []), ...config.browserArgs],
    });

    try {
      const page = await browser.newPage();
      await page.setExtraHTTPHeaders({ 'Accept-Language': lang });

      // Language and storage are set before any page script runs, so apps that read them at startup see them.
      const storage = { ...(config.localStorage['*'] ?? {}), ...(config.localStorage[lang] ?? {}) };
      await page.evaluateOnNewDocument(
        (language, entries) => {
          Object.defineProperty(navigator, 'language', { get: () => language });
          Object.defineProperty(navigator, 'languages', { get: () => [language] });
          try {
            for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
          } catch {
            // storage can be blocked on some origins; screenshots still work without it
          }
        },
        lang,
        storage,
      );
      if (config.colorScheme) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: config.colorScheme }]);
      await page.setViewport({ ...config.viewport, isMobile: config.mobile, hasTouch: config.mobile });

      for (const shot of config.shots) {
        try {
          await page.goto(shot.url, { waitUntil: shot.waitUntil, timeout: shot.timeoutMs });
          await page.evaluate(() => document.fonts.ready);
          if (shot.waitFor) await page.waitForSelector(shot.waitFor, { visible: true, timeout: shot.timeoutMs });
          if (shot.waitForText) {
            await page.waitForFunction((text) => document.body.innerText.includes(text), { timeout: shot.timeoutMs }, shot.waitForText);
          }
          await sleep(shot.settleMs);
          const file = path.join(dir, `${shot.name}.png`);
          await page.screenshot({ path: file, fullPage: shot.fullPage });
          files.push(file);
          log(`saved ${path.relative(process.cwd(), file)}`);
        } catch (error) {
          throw new Error(`[${lang}] shot "${shot.name}" (${shot.url}): ${error.message}`);
        }
      }
    } finally {
      await browser.close();
      try {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      } catch {
        // a locked temp folder is not worth failing the run for
      }
    }
  }

  return { files, outDir: config.outDir, size: config.size };
}
