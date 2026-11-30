import fs from 'node:fs';
import path from 'node:path';

/** Where Chrome, Chromium or Edge usually live. Chrome first: Edge's launcher can exit early under puppeteer on some Windows setups. */
export function autoPaths(env = process.env, platform = process.platform) {
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    return [
      ...roots.map((r) => path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')),
      ...roots.map((r) => path.join(r, 'Chromium', 'Application', 'chrome.exe')),
      ...roots.map((r) => path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    ];
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ];
  }
  return [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge',
  ];
}

/**
 * Find a browser executable. Order: the CHROME_PATH environment variable, the config's
 * `browserPath`, then the usual install locations. An explicit path that doesn't exist is an
 * error (it never silently falls back to another browser).
 */
export function findBrowser(preferred, env = process.env, platform = process.platform) {
  const explicit = [env.CHROME_PATH, preferred].filter(Boolean);
  const hit = explicit.find((p) => fs.existsSync(p));
  if (hit) return hit;
  if (explicit.length) throw new Error(`Browser not found at ${explicit.join(' or ')}. Fix CHROME_PATH / "browserPath", or unset them to auto-detect.`);
  const found = autoPaths(env, platform).find((p) => fs.existsSync(p));
  if (!found) throw new Error('No Chrome, Chromium or Edge found. Install one, or set CHROME_PATH to its executable.');
  return found;
}
