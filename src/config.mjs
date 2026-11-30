import fs from 'node:fs';
import path from 'node:path';

/** Viewport presets. Size in pixels = width × deviceScaleFactor by height × deviceScaleFactor. */
export const DEVICES = {
  phone: { width: 360, height: 720, deviceScaleFactor: 3 }, //   1080 × 2160
  tablet7: { width: 600, height: 960, deviceScaleFactor: 2 }, //  1200 × 1920
  tablet10: { width: 800, height: 1280, deviceScaleFactor: 2 }, // 1600 × 2560
};

const COLOR_SCHEMES = ['dark', 'light'];
const WAIT_UNTIL = ['load', 'domcontentloaded', 'networkidle0', 'networkidle2'];
/** Used for file and folder names, so it can never contain a path separator or start with a dot. */
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function readConfigFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new ConfigError(`Can't read config file "${file}" (${e.code ?? e.message}).`);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new ConfigError(`"${file}" is not valid JSON: ${e.message}`);
  }
}

function number(value, name, { min = 0, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || (integer && !Number.isInteger(value))) {
    throw new ConfigError(`"${name}" must be ${integer ? 'a whole number' : 'a number'} of at least ${min}.`);
  }
  return value;
}

function oneOf(value, name, allowed) {
  if (!allowed.includes(value)) throw new ConfigError(`"${name}" must be one of: ${allowed.join(', ')}.`);
  return value;
}

function stringList(value, name) {
  if (!Array.isArray(value) || value.length === 0 || value.some((v) => typeof v !== 'string')) {
    throw new ConfigError(`"${name}" must be a non-empty list of strings.`);
  }
  return value;
}

function safeName(value, what) {
  if (typeof value !== 'string' || !NAME_RE.test(value)) {
    throw new ConfigError(`${what} "${value}" may only use letters, numbers, ".", "_" and "-" (and must start with a letter or number).`);
  }
  return value;
}

/**
 * Validate a raw config object and fill in defaults.
 * `options` carries command-line overrides: { configDir, base, languages, out, only }.
 */
export function resolveConfig(raw, options = {}) {
  const { configDir = process.cwd(), base, languages: languagesOverride, out, only } = options;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ConfigError('The config must be a JSON object.');

  const device = oneOf(raw.device ?? 'phone', 'device', Object.keys(DEVICES));
  const viewport = { ...DEVICES[device], ...(raw.viewport ?? {}) };
  number(viewport.width, 'viewport.width', { min: 1, integer: true });
  number(viewport.height, 'viewport.height', { min: 1, integer: true });
  number(viewport.deviceScaleFactor, 'viewport.deviceScaleFactor', { min: 0.5 });
  const size = { width: Math.round(viewport.width * viewport.deviceScaleFactor), height: Math.round(viewport.height * viewport.deviceScaleFactor) };

  const baseUrl = String(base ?? raw.baseUrl ?? 'http://localhost:8081').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(baseUrl)) throw new ConfigError('"baseUrl" must start with http:// or https://');

  const languages = (languagesOverride ?? raw.languages ?? ['en-US']).map((l) => safeName(l, 'Language'));
  if (languages.length === 0) throw new ConfigError('"languages" must not be empty.');

  const colorScheme = raw.colorScheme == null ? null : oneOf(raw.colorScheme, 'colorScheme', COLOR_SCHEMES);
  const settleMs = number(raw.settleMs ?? 2500, 'settleMs');
  const timeoutMs = number(raw.timeoutMs ?? 120000, 'timeoutMs', { min: 1 });
  const waitUntil = oneOf(raw.waitUntil ?? 'networkidle0', 'waitUntil', WAIT_UNTIL);

  const localStorage = raw.localStorage ?? {};
  if (typeof localStorage !== 'object' || Array.isArray(localStorage)) {
    throw new ConfigError('"localStorage" must be an object like { "*": { "key": "value" }, "ar": { ... } }.');
  }
  const browserArgs = raw.browserArgs == null ? [] : stringList(raw.browserArgs, 'browserArgs');

  if (!Array.isArray(raw.shots) || raw.shots.length === 0) throw new ConfigError('"shots" must be a non-empty list, e.g. [{ "name": "01-home", "path": "/" }].');
  const seen = new Set();
  let shots = raw.shots.map((s, i) => {
    if (!s || typeof s !== 'object') throw new ConfigError(`shots[${i}] must be an object.`);
    const name = safeName(s.name, `shots[${i}].name`);
    if (seen.has(name)) throw new ConfigError(`Two shots are named "${name}". Names must be unique.`);
    seen.add(name);
    if (typeof s.path !== 'string' || !s.path) throw new ConfigError(`Shot "${name}" needs a "path", e.g. "/" or "/pricing".`);
    for (const key of ['waitFor', 'waitForText']) {
      if (s[key] != null && (typeof s[key] !== 'string' || !s[key])) throw new ConfigError(`Shot "${name}": "${key}" must be a non-empty string.`);
    }
    const url = /^https?:\/\//.test(s.path) ? s.path : baseUrl + (/^[/?#]/.test(s.path) ? '' : '/') + s.path;
    return {
      name,
      url,
      settleMs: s.settleMs == null ? settleMs : number(s.settleMs, `Shot "${name}" settleMs`),
      timeoutMs: s.timeoutMs == null ? timeoutMs : number(s.timeoutMs, `Shot "${name}" timeoutMs`, { min: 1 }),
      waitUntil: s.waitUntil == null ? waitUntil : oneOf(s.waitUntil, `Shot "${name}" waitUntil`, WAIT_UNTIL),
      waitFor: s.waitFor ?? null,
      waitForText: s.waitForText ?? null,
      fullPage: s.fullPage === true,
    };
  });

  if (only) {
    const missing = only.filter((n) => !seen.has(n));
    if (missing.length) throw new ConfigError(`--only: no shot named ${missing.map((n) => `"${n}"`).join(', ')}. Available: ${[...seen].join(', ')}.`);
    shots = shots.filter((s) => only.includes(s.name));
  }

  const warnings = [];
  const ratio = Math.max(size.width, size.height) / Math.min(size.width, size.height);
  if (ratio > 2) warnings.push(`Aspect ratio is ${ratio.toFixed(2)}:1; Google Play wants the long side at most 2x the short side.`);
  if (Math.min(size.width, size.height) < 320 || Math.max(size.width, size.height) > 3840) {
    warnings.push(`Size ${size.width}x${size.height} is outside Google Play's 320-3840 px range per side.`);
  }

  return {
    baseUrl,
    outDir: path.resolve(configDir, out ?? raw.outDir ?? 'screenshots'),
    device,
    viewport: { width: viewport.width, height: viewport.height, deviceScaleFactor: viewport.deviceScaleFactor },
    size,
    mobile: raw.mobile !== false,
    colorScheme,
    languages,
    disableWebSecurity: raw.disableWebSecurity === true,
    localStorage,
    browserPath: raw.browserPath ?? null,
    browserArgs,
    shots,
    warnings,
  };
}
