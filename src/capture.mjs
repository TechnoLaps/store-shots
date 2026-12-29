import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { findBrowser } from './browser.mjs';
import { fillPlaceholders, pick, storageFor } from './config.mjs';
import { renderFrame } from './frame.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pngSize = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });

/**
 * Runs in the page: find the visible element a step points at, or null.
 * `text` prefers an exact match on the smallest element, then the one actually on top at its centre.
 */
function findInPage(by, value) {
  const norm = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  };
  const onTop = (el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  };
  const best = (els) => els.find(onTop) ?? els[0] ?? null;
  const want = norm(value);
  const attr = (name) => best([...document.querySelectorAll(`[${name}]`)].filter((el) => norm(el.getAttribute(name)) === want && visible(el)));
  switch (by) {
    case 'selector':
      return best([...document.querySelectorAll(value)].filter(visible));
    case 'testId':
      return attr('data-testid');
    case 'label':
      return attr('aria-label');
    case 'placeholder':
      return attr('placeholder');
    case 'text': {
      const els = [...document.body.querySelectorAll('*')].filter((el) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) && norm(el.textContent).includes(want));
      const deepest = (pool) => pool.filter((el) => !pool.some((o) => o !== el && el.contains(o)));
      const exact = els.filter((el) => (norm(el.textContent) === want || norm(el.innerText) === want) && visible(el));
      if (exact.length) return best(deepest(exact));
      return best(deepest(els.filter(visible)));
    }
    default:
      return null;
  }
}

const describe = (t) => `${t.by} "${t.value}"`;

async function findElement(page, target, timeout) {
  try {
    const handle = await page.waitForFunction(findInPage, { timeout, polling: 200 }, target.by, target.value);
    return handle.asElement();
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error(`no visible element with ${describe(target)} after ${timeout} ms`);
    throw error;
  }
}

/** Resolve per-language values ({ "ar": …, "*": … }) in a step's target and text. */
const localTarget = (t, lang) => t && { by: t.by, value: pick(t.value, lang) };

async function runStep(page, step, { lang, timeout }) {
  const t = step.timeoutMs ?? timeout;
  switch (step.action) {
    case 'click': {
      const el = await findElement(page, localTarget(step.target, lang), t);
      await el.click();
      break;
    }
    case 'type': {
      if (step.target) {
        const el = await findElement(page, localTarget(step.target, lang), t);
        // A label or text can point at a wrapper; type into the field inside it.
        const field = await el.evaluateHandle((n) => (n.matches('input, textarea, [contenteditable="true"]') ? n : n.querySelector('input, textarea, [contenteditable="true"]') ?? n));
        await field.asElement().click();
        if (step.clear) {
          await field.evaluate((n) => {
            if (typeof n.select === 'function') n.select();
            else {
              const range = document.createRange();
              range.selectNodeContents(n);
              getSelection().removeAllRanges();
              getSelection().addRange(range);
            }
          });
          await page.keyboard.press('Backspace');
        }
      }
      await page.keyboard.type(pick(step.value, lang), { delay: 5 });
      break;
    }
    case 'press':
      await page.keyboard.press(step.key);
      break;
    case 'scroll': {
      const el = step.target ? await findElement(page, localTarget(step.target, lang), t) : null;
      await page.evaluate(
        (x, y, node) => {
          if (node && !x && !y) return node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          // React Native Web (and many apps) scroll inside a container, not the window: find the right one.
          const scrollable = (n) => {
            for (; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
              const s = getComputedStyle(n);
              if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (n.scrollHeight > n.clientHeight || n.scrollWidth > n.clientWidth)) return n;
            }
            return document.scrollingElement ?? document.documentElement;
          };
          scrollable(node ?? document.elementFromPoint(innerWidth / 2, innerHeight / 2)).scrollBy({ left: x, top: y, behavior: 'instant' });
        },
        step.x,
        step.y,
        el,
      );
      break;
    }
    case 'wait':
      await sleep(step.ms);
      break;
    case 'waitFor':
      await page.waitForSelector(step.selector, { visible: true, timeout: t });
      break;
    case 'waitForText':
      await page.waitForFunction((text) => document.body.innerText.includes(text), { timeout: t }, pick(step.text, lang));
      break;
  }
}

/**
 * Hide the elements matching `selectors` (cookie banners, dev badges) and show again whatever an earlier shot hid.
 * Uses a constructed stylesheet: unlike a <style> element, a strict Content-Security-Policy doesn't block it.
 */
async function hideElements(page, selectors) {
  const invalid = await page.evaluate((list) => {
    const sheet = (window.__storeShotsHide ??= new CSSStyleSheet());
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    while (sheet.cssRules.length) sheet.deleteRule(0);
    for (const selector of list) {
      try {
        document.querySelector(selector); // throws on an invalid selector
        sheet.insertRule(`${selector} { display: none !important; }`);
      } catch {
        return selector;
      }
    }
    return null;
  }, selectors);
  if (invalid != null) throw new Error(`"hide": "${invalid}" is not a valid CSS selector`);
}

const stepLabel = (step, i, lang) => {
  const by = step.action === 'scroll' && (step.x || step.y) ? ` by ${step.x},${step.y}px` : '';
  const detail = step.target ? ` ${describe(localTarget(step.target, lang))}${by}` : by ? by : step.key ? ` "${step.key}"` : step.selector ? ` "${step.selector}"` : step.text ? ` "${pick(step.text, lang)}"` : step.ms != null ? ` ${step.ms} ms` : '';
  return `step ${i + 1} (${step.action}${detail})`;
};

/**
 * Take every screenshot in a resolved config (see resolveConfig).
 * Each language (and theme) gets its own throwaway browser profile, so nothing leaks between runs,
 * unless the config sets `profileDir`: then every run reuses that profile (and its sign-in, made once
 * with `store-shots login`), and it is kept afterwards.
 * Returns { files, framed, outDir, size }.
 */
export async function capture(config, { log = () => {}, executablePath } = {}) {
  const exe = executablePath ?? findBrowser(config.browserPath);
  const files = [];
  const framed = [];
  const rel = (f) => path.relative(process.cwd(), f);

  for (const run of config.runs) {
    const { lang, theme } = run;
    const tag = theme && config.themes ? `${lang}/${theme}` : lang;
    fs.mkdirSync(run.dir, { recursive: true });
    const keepProfile = Boolean(config.profileDir);
    if (keepProfile) fs.mkdirSync(config.profileDir, { recursive: true });
    const profile = keepProfile ? config.profileDir : fs.mkdtempSync(path.join(os.tmpdir(), 'store-shots-'));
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
      await page.evaluateOnNewDocument((language) => {
        Object.defineProperty(navigator, 'language', { get: () => language });
        Object.defineProperty(navigator, 'languages', { get: () => [language] });
      }, lang);
      const seed = await page.evaluateOnNewDocument((entries) => {
        try {
          for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        } catch {
          // storage can be blocked on some origins; screenshots still work without it
        }
      }, storageFor(config, lang, theme));
      // "reload" flow re-seeds on every page load (each shot starts from the same state). "continuous" seeds
      // once: after the first load the app owns its storage, so a later navigation can't undo a sign-in or setting.
      let seeded = false;
      const afterFirstLoad = async () => {
        if (seeded || config.flow !== 'continuous') return;
        seeded = true;
        await page.removeScriptToEvaluateOnNewDocument(seed.identifier);
      };

      if (theme) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
      await page.setViewport({ ...config.viewport, isMobile: config.mobile, hasTouch: config.mobile });

      const usesHide = config.shots.some((s) => s.hide.length);
      let loaded = false;
      let framePage = null;
      for (const shot of config.shots) {
        const target = shot.url ?? (config.flow === 'continuous' && loaded ? null : config.startUrl);
        const url = target && fillPlaceholders(target, { lang, theme });
        let where = url ?? 'continuing';
        try {
          if (url) {
            try {
              await page.goto(url, { waitUntil: shot.waitUntil, timeout: shot.timeoutMs });
            } catch (error) {
              if (error.name === 'TimeoutError' && shot.waitUntil.startsWith('networkidle')) {
                error.message += ` (the app may never go network-idle because it polls or keeps a socket open; try "waitUntil": "load" with "waitFor"/"waitForText")`;
              }
              if (/net::ERR_(CONNECTION_REFUSED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE)/.test(error.message)) {
                error.message += `. Nothing is answering at ${new URL(url).origin}: start your app's web build first, or fix "baseUrl" (or use --base)`;
              }
              throw error;
            }
            loaded = true;
            await afterFirstLoad();
          }
          await page.evaluate(() => document.fonts.ready);
          // Before the steps, so a banner can't cover what they click; again before the screenshot, in case a step loaded a new page.
          if (usesHide) await hideElements(page, shot.hide);
          for (const [i, step] of shot.steps.entries()) {
            where = `${url ?? 'continuing'}, ${stepLabel(step, i, lang)}`;
            await runStep(page, step, { lang, timeout: shot.timeoutMs });
            if (config.stepDelayMs) await sleep(config.stepDelayMs);
          }
          where = url ?? 'continuing';
          if (shot.waitFor) await page.waitForSelector(shot.waitFor, { visible: true, timeout: shot.timeoutMs });
          if (shot.waitForText) {
            await page.waitForFunction((text) => document.body.innerText.includes(text), { timeout: shot.timeoutMs }, pick(shot.waitForText, lang));
          }
          if (!shot.capture) {
            log(`ran ${tag}/${shot.name} (not saved)`);
            continue;
          }
          if (usesHide) await hideElements(page, shot.hide);
          // A field that was just typed into or clicked keeps a focus ring and caret; nobody wants those in a store image.
          if (!shot.keepFocus) await page.evaluate(() => document.activeElement?.blur?.());
          await sleep(shot.settleMs);
          const file = path.join(run.dir, `${shot.name}.png`);
          const buffer = await page.screenshot({ path: file, fullPage: shot.fullPage });
          files.push(file);
          log(`saved ${rel(file)}`);

          if (shot.frame) {
            where = `${url ?? 'continuing'}, frame`;
            framePage ??= await browser.newPage();
            await framePage.bringToFront();
            fs.mkdirSync(run.framedDir, { recursive: true });
            const framedFile = path.join(run.framedDir, `${shot.name}.png`);
            const { width, height } = pngSize(Buffer.from(buffer));
            await renderFrame(framePage, {
              frame: shot.frame,
              lang,
              theme,
              rtl: run.rtl,
              caption: shot.caption == null ? null : pick(shot.caption, lang),
              screenshot: buffer,
              imageWidth: width,
              imageHeight: height,
              file: framedFile,
            });
            // Opening the frame tab sends the app's tab to the background, where Chrome throttles timers and
            // animation frames; the next steps would stall. Bring the app back to the front.
            await page.bringToFront();
            framed.push(framedFile);
            log(`framed ${rel(framedFile)}`);
          }
        } catch (error) {
          throw new Error(`[${tag}] shot "${shot.name}" (${where}): ${error.message}`);
        }
      }
    } finally {
      await browser.close();
      if (!keepProfile) try {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      } catch {
        // a locked temp folder is not worth failing the run for
      }
    }
  }

  return { files, framed, outDir: config.outDir, size: config.size };
}

/** A readable description of what a run would do, without opening a browser (for --list). */
export function describePlan(config) {
  const lines = [];
  const { width, height } = config.size;
  lines.push(`device ${config.device} ${width}x${height}, flow ${config.flow}, ${config.runs.length} run${config.runs.length === 1 ? '' : 's'} x ${config.shots.filter((s) => s.capture).length} shot(s)`);
  for (const run of config.runs) {
    lines.push('');
    lines.push(`${run.lang}${run.theme ? ` / ${run.theme}` : ''}${run.rtl ? ' (rtl)' : ''} -> ${run.dir}`);
    const storage = storageFor(config, run.lang, run.theme);
    if (Object.keys(storage).length) lines.push(`  localStorage: ${Object.keys(storage).join(', ')}`);
    let loaded = false;
    for (const shot of config.shots) {
      const target = shot.url ?? (config.flow === 'continuous' && loaded ? null : config.startUrl);
      if (target) loaded = true;
      const url = target ? fillPlaceholders(target, { lang: run.lang, theme: run.theme }) : '(same page)';
      lines.push(`  ${shot.capture ? shot.name + '.png' : `${shot.name} (steps only)`}  ${url}`);
      if (shot.hide.length) lines.push(`    hide: ${shot.hide.join(', ')}`);
      for (const [i, step] of shot.steps.entries()) lines.push(`    ${stepLabel(step, i, run.lang)}`);
      if (shot.capture && shot.frame) {
        const caption = shot.caption == null ? '' : ` "${pick(shot.caption, run.lang)}"`;
        lines.push(`    framed ${shot.frame.size.width}x${shot.frame.size.height}${caption} -> ${path.join(run.framedDir, shot.name + '.png')}`);
      }
    }
  }
  return lines.join('\n');
}

/**
 * Open a visible browser on the app with the config's `profileDir`, so you can sign in by hand once.
 * Resolves when you close the browser window. Screenshots taken afterwards reuse that sign-in.
 */
export async function login(config, { executablePath, log = () => {} } = {}) {
  if (!config.profileDir) throw new Error('"profileDir" is not set in the config. Add e.g. "profileDir": ".store-shots-profile" first.');
  fs.mkdirSync(config.profileDir, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: executablePath ?? findBrowser(config.browserPath),
    headless: false,
    userDataDir: config.profileDir,
    defaultViewport: null,
    args: [...(config.disableWebSecurity ? ['--disable-web-security'] : []), ...config.browserArgs],
  });
  const [page] = await browser.pages();
  await page.goto(config.startUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  log(`Sign in to the app in the browser window, then close the window. Profile: ${config.profileDir}`);
  await new Promise((resolve) => browser.on('disconnected', resolve));
}
