import fs from 'node:fs';
import path from 'node:path';

/** Viewport presets. Size in pixels = width × deviceScaleFactor by height × deviceScaleFactor. */
export const DEVICES = {
  phone: { width: 360, height: 720, deviceScaleFactor: 3 }, //   1080 × 2160
  tablet7: { width: 600, height: 960, deviceScaleFactor: 2 }, //  1200 × 1920
  tablet10: { width: 800, height: 1280, deviceScaleFactor: 2 }, // 1600 × 2560
  iphone: { width: 402, height: 874, deviceScaleFactor: 3 }, //   1206 × 2622, App Store "Dynamic Island (medium display)"
  iphoneMax: { width: 440, height: 956, deviceScaleFactor: 3 }, // 1320 × 2868, App Store "Dynamic Island (large display)"
  ipad13: { width: 1032, height: 1376, deviceScaleFactor: 2 }, // 2064 × 2752, App Store 13" iPad
};
/** Presets for the App Store: Google Play's size rules don't apply, and frames default to the same size. */
const APP_STORE_DEVICES = ['iphone', 'iphoneMax', 'ipad13'];

/** Output sizes for framed (captioned) images. */
export const FRAME_SIZES = {
  playPhone: { width: 1080, height: 1920 }, //       Google Play phone screenshot (9:16)
  featureGraphic: { width: 1024, height: 500 }, //   Google Play feature graphic
  iphone: { width: 1206, height: 2622 }, //          App Store sizes, the same as the device presets
  iphoneMax: { width: 1320, height: 2868 },
  ipad13: { width: 2064, height: 2752 },
};

const COLOR_SCHEMES = ['dark', 'light'];
const WAIT_UNTIL = ['load', 'domcontentloaded', 'networkidle0', 'networkidle2'];
const FLOWS = ['reload', 'continuous'];
const STEP_ACTIONS = ['click', 'type', 'press', 'scroll', 'wait', 'waitFor', 'waitForText'];
/** Ways to point at an element in a step. `label` is the aria-label (React Native's accessibilityLabel on web). */
export const TARGET_KEYS = ['text', 'label', 'selector', 'testId', 'placeholder'];
/** Every key the config understands. Anything else is most likely a typo, which would otherwise be silently ignored. */
const CONFIG_KEYS = [
  'baseUrl', 'outDir', 'device', 'viewport', 'mobile', 'colorScheme', 'themes', 'flow', 'startPath', 'stepDelayMs', 'languages', 'settleMs', 'timeoutMs',
  'waitUntil', 'localStorage', 'hide', 'frame', 'disableWebSecurity', 'browserPath', 'browserArgs', 'profileDir', 'shots',
];
const SHOT_KEYS = ['name', 'path', 'steps', 'caption', 'frame', 'waitFor', 'waitForText', 'fullPage', 'keepFocus', 'hide', 'settleMs', 'timeoutMs', 'waitUntil'];
const VIEWPORT_KEYS = ['width', 'height', 'deviceScaleFactor'];
/** Used for file and folder names, so it can never contain a path separator or start with a dot. */
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** Languages written right to left (matched on the part before the first "-" or "_"). */
const RTL_LANGUAGES = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'iw', 'ks', 'ku', 'ps', 'sd', 'ug', 'ur', 'yi']);

const DEFAULT_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", Tahoma, Arial, sans-serif';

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

const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const baseLanguage = (lang) => lang.split(/[-_]/)[0].toLowerCase();
export const isRtl = (lang) => RTL_LANGUAGES.has(baseLanguage(lang));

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

/** CSS selectors to hide: one string or a list. */
function selectorList(value, name) {
  if (value == null) return [];
  const list = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(list) || list.length === 0 || list.some((v) => typeof v !== 'string' || !v.trim())) {
    throw new ConfigError(`"${name}" must be a CSS selector or a non-empty list of them, e.g. ["#cookie-banner"].`);
  }
  return list;
}

/** Number of single-letter edits between two words (Levenshtein). */
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Warnings for keys that aren't in `allowed`. "$schema", "_…" and "//…" are left alone, so they can be used as comments. */
function unknownKeys(obj, allowed, where) {
  return Object.keys(obj)
    .filter((key) => !allowed.includes(key) && key !== '$schema' && !/^(_|\/\/)/.test(key))
    .map((key) => {
      const [best] = allowed.map((k) => ({ k, d: editDistance(key.toLowerCase(), k.toLowerCase()) })).sort((a, b) => a.d - b.d);
      return `${where}: unknown key "${key}" is ignored${best.d <= 2 ? `; did you mean "${best.k}"?` : '.'}`;
    });
}

function safeName(value, what) {
  if (typeof value !== 'string' || !NAME_RE.test(value)) {
    throw new ConfigError(`${what} "${value}" may only use letters, numbers, ".", "_" and "-" (and must start with a letter or number).`);
  }
  return value;
}

/**
 * Pick the value for one key out of a value that is either plain or keyed, e.g. `"Hi"` or
 * `{ "en-US": "Hi", "ar": "مرحبا", "*": "Hi" }`. For languages, "ar-EG" also matches "ar".
 * Returns undefined when nothing matches.
 */
export function pick(value, key) {
  if (!isObject(value)) return value;
  if (key != null) {
    if (value[key] !== undefined) return value[key];
    const base = baseLanguage(key);
    if (value[base] !== undefined) return value[base];
  }
  return value['*'];
}

/** A string, or an object of strings keyed by language/theme (and "*"). Checks every key in `keys` resolves. */
function keyedString(value, name, keys, what = 'language') {
  if (typeof value === 'string') {
    if (!value) throw new ConfigError(`"${name}" must not be empty.`);
    return value;
  }
  if (!isObject(value) || Object.values(value).some((v) => typeof v !== 'string' || !v)) {
    throw new ConfigError(`"${name}" must be a non-empty string, or an object of strings per ${what} (e.g. { "*": "…", "ar": "…" }).`);
  }
  for (const key of keys) {
    if (pick(value, key) === undefined) throw new ConfigError(`"${name}" has no value for ${what} "${key}" (add it, or a "*" fallback).`);
  }
  return value;
}

/** Replace {lang} and {theme} in every string (and object key) inside `value`. Unknown variables are left alone. */
export function fillPlaceholders(value, vars) {
  if (typeof value === 'string') return value.replace(/\{(lang|theme)\}/g, (m, k) => (vars[k] == null ? m : vars[k]));
  if (Array.isArray(value)) return value.map((v) => fillPlaceholders(v, vars));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [fillPlaceholders(k, vars), fillPlaceholders(v, vars)]));
  return value;
}

function target(obj, where, languages, { optional = false } = {}) {
  const keys = TARGET_KEYS.filter((k) => obj[k] != null);
  if (keys.length === 0 && optional) return null;
  if (keys.length !== 1) throw new ConfigError(`${where} needs exactly one of: ${TARGET_KEYS.join(', ')}.`);
  const by = keys[0];
  return { by, value: keyedString(obj[by], `${where}.${by}`, languages) };
}

function step(raw, where, languages) {
  if (!isObject(raw)) throw new ConfigError(`${where} must be an object like { "click": { "text": "Settings" } }.`);
  const actions = Object.keys(raw).filter((k) => STEP_ACTIONS.includes(k));
  const unknown = Object.keys(raw).filter((k) => !STEP_ACTIONS.includes(k) && k !== 'timeoutMs');
  if (unknown.length) throw new ConfigError(`${where}: unknown key "${unknown[0]}". Steps use one of: ${STEP_ACTIONS.join(', ')}.`);
  if (actions.length !== 1) throw new ConfigError(`${where} needs exactly one action: ${STEP_ACTIONS.join(', ')}.`);
  const action = actions[0];
  const arg = raw[action];
  const out = { action };
  if (raw.timeoutMs != null) out.timeoutMs = number(raw.timeoutMs, `${where}.timeoutMs`, { min: 1 });

  switch (action) {
    case 'click':
      if (typeof arg === 'string') out.target = { by: 'text', value: keyedString(arg, `${where}.click`, languages) };
      else if (isObject(arg)) out.target = target(arg, `${where}.click`, languages);
      else throw new ConfigError(`${where}.click must be some text, or an object like { "label": "Open menu" }.`);
      break;
    case 'type':
      if (!isObject(arg)) throw new ConfigError(`${where}.type must be an object like { "label": "Email", "value": "demo@example.com" }.`);
      out.target = target(arg, `${where}.type`, languages, { optional: true }); // none: type into whatever has focus
      if (arg.value == null) throw new ConfigError(`${where}.type needs a "value".`);
      out.value = typeof arg.value === 'string' ? arg.value : keyedString(arg.value, `${where}.type.value`, languages);
      out.clear = arg.clear !== false;
      break;
    case 'press':
      if (typeof arg !== 'string' || !arg) throw new ConfigError(`${where}.press must be a key name such as "Enter", "Tab" or "Escape".`);
      out.key = arg;
      break;
    case 'scroll': {
      const obj = typeof arg === 'number' ? { y: arg } : arg;
      if (!isObject(obj)) throw new ConfigError(`${where}.scroll must be a number of pixels, or an object like { "y": 600 } or { "text": "Footer" }.`);
      for (const k of ['x', 'y']) if (obj[k] != null && (typeof obj[k] !== 'number' || !Number.isFinite(obj[k]))) throw new ConfigError(`${where}.scroll.${k} must be a number.`);
      out.target = target(obj, `${where}.scroll`, languages, { optional: true });
      out.x = obj.x ?? 0;
      out.y = obj.y ?? 0;
      if (!out.target && !out.x && !out.y) throw new ConfigError(`${where}.scroll needs "x"/"y" pixels and/or an element (${TARGET_KEYS.join(', ')}).`);
      break;
    }
    case 'wait':
      out.ms = number(arg, `${where}.wait`);
      break;
    case 'waitFor':
      if (typeof arg !== 'string' || !arg) throw new ConfigError(`${where}.waitFor must be a CSS selector.`);
      out.selector = arg;
      break;
    case 'waitForText':
      out.text = keyedString(arg, `${where}.waitForText`, languages);
      break;
  }
  return out;
}

/** Validate a frame block (already merged with any per-shot override). */
function resolveFrame(raw, where, { languages, themes, configDir, defaultSize = 'playPhone' }) {
  if (raw === true) raw = {};
  if (!isObject(raw)) throw new ConfigError(`"${where}" must be an object (or true for the defaults).`);
  const allowed = ['size', 'background', 'color', 'font', 'fontFile', 'fontSize', 'fontWeight', 'captionPosition', 'bezel', 'bezelColor', 'padding', 'outDir'];
  const unknown = Object.keys(raw).find((k) => !allowed.includes(k));
  if (unknown) throw new ConfigError(`"${where}": unknown key "${unknown}". Allowed: ${allowed.join(', ')}.`);

  let size;
  const rawSize = raw.size ?? defaultSize;
  if (typeof rawSize === 'string') size = { preset: oneOf(rawSize, `${where}.size`, Object.keys(FRAME_SIZES)), ...FRAME_SIZES[rawSize] };
  else if (isObject(rawSize)) {
    size = {
      preset: null,
      width: number(rawSize.width, `${where}.size.width`, { min: 100, integer: true }),
      height: number(rawSize.height, `${where}.size.height`, { min: 100, integer: true }),
    };
  } else throw new ConfigError(`"${where}.size" must be ${Object.keys(FRAME_SIZES).join(' or ')}, or { "width", "height" }.`);

  const themeKeys = themes ?? [];
  let fontFile = null;
  if (raw.fontFile != null) {
    const files = keyedString(raw.fontFile, `${where}.fontFile`, languages);
    const resolveFile = (f) => {
      const abs = path.resolve(configDir, f);
      if (!fs.existsSync(abs)) throw new ConfigError(`"${where}.fontFile": no file at ${abs}.`);
      return abs;
    };
    fontFile = typeof files === 'string' ? resolveFile(files) : Object.fromEntries(Object.entries(files).map(([k, f]) => [k, resolveFile(f)]));
  }

  return {
    size,
    background: keyedString(raw.background ?? 'linear-gradient(160deg, #1e293b 0%, #0f172a 100%)', `${where}.background`, themeKeys, 'theme'),
    color: keyedString(raw.color ?? '#ffffff', `${where}.color`, themeKeys, 'theme'),
    font: keyedString(raw.font ?? DEFAULT_FONT, `${where}.font`, languages),
    fontFile,
    fontSize: raw.fontSize == null ? null : number(raw.fontSize, `${where}.fontSize`, { min: 6 }),
    fontWeight: raw.fontWeight == null ? 700 : number(raw.fontWeight, `${where}.fontWeight`, { min: 100, integer: true }),
    captionPosition: oneOf(raw.captionPosition ?? 'top', `${where}.captionPosition`, ['top', 'bottom']),
    bezel: raw.bezel !== false,
    bezelColor: keyedString(raw.bezelColor ?? '#0b0b0f', `${where}.bezelColor`, themeKeys, 'theme'),
    padding: raw.padding == null ? null : number(raw.padding, `${where}.padding`),
  };
}

/**
 * Validate a raw config object and fill in defaults.
 * `options` carries command-line overrides: { configDir, base, languages, themes, out, only }.
 */
export function resolveConfig(raw, options = {}) {
  const { configDir = process.cwd(), base, languages: languagesOverride, themes: themesOverride, out, only } = options;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ConfigError('The config must be a JSON object.');

  const warnings = unknownKeys(raw, CONFIG_KEYS, 'Config');
  if (isObject(raw.viewport)) warnings.push(...unknownKeys(raw.viewport, VIEWPORT_KEYS, '"viewport"'));

  const device = oneOf(raw.device ?? 'phone', 'device', Object.keys(DEVICES));
  const forAppStore = APP_STORE_DEVICES.includes(device);
  const viewport = { ...DEVICES[device], ...(raw.viewport ?? {}) };
  number(viewport.width, 'viewport.width', { min: 1, integer: true });
  number(viewport.height, 'viewport.height', { min: 1, integer: true });
  number(viewport.deviceScaleFactor, 'viewport.deviceScaleFactor', { min: 0.5 });
  const size = { width: Math.round(viewport.width * viewport.deviceScaleFactor), height: Math.round(viewport.height * viewport.deviceScaleFactor) };

  const baseUrl = String(base ?? raw.baseUrl ?? 'http://localhost:8081').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(baseUrl)) throw new ConfigError('"baseUrl" must start with http:// or https://');
  const toUrl = (p) => (/^https?:\/\//.test(p) ? p : baseUrl + (/^[/?#]/.test(p) ? '' : '/') + p);

  const languages = (languagesOverride ?? raw.languages ?? ['en-US']).map((l) => safeName(l, 'Language'));
  if (languages.length === 0) throw new ConfigError('"languages" must not be empty.');

  const colorScheme = raw.colorScheme == null ? null : oneOf(raw.colorScheme, 'colorScheme', COLOR_SCHEMES);
  let themes = null;
  const rawThemes = themesOverride ?? raw.themes;
  if (rawThemes != null) {
    if (!Array.isArray(rawThemes) || rawThemes.length === 0) throw new ConfigError('"themes" must be a non-empty list, e.g. ["light", "dark"].');
    themes = [...new Set(rawThemes.map((t, i) => oneOf(t, `themes[${i}]`, COLOR_SCHEMES)))];
    if (raw.colorScheme != null && !themesOverride) throw new ConfigError('Use either "colorScheme" or "themes", not both.');
  }

  const flow = oneOf(raw.flow ?? 'reload', 'flow', FLOWS);
  const startPath = raw.startPath ?? '/';
  if (typeof startPath !== 'string' || !startPath) throw new ConfigError('"startPath" must be a path such as "/".');
  const settleMs = number(raw.settleMs ?? 2500, 'settleMs');
  const stepDelayMs = number(raw.stepDelayMs ?? 250, 'stepDelayMs');
  const timeoutMs = number(raw.timeoutMs ?? 120000, 'timeoutMs', { min: 1 });
  const waitUntil = oneOf(raw.waitUntil ?? 'networkidle0', 'waitUntil', WAIT_UNTIL);

  const localStorage = raw.localStorage ?? {};
  if (typeof localStorage !== 'object' || Array.isArray(localStorage)) {
    throw new ConfigError('"localStorage" must be an object like { "*": { "key": "value" }, "ar": { ... } }.');
  }
  const browserArgs = raw.browserArgs == null ? [] : stringList(raw.browserArgs, 'browserArgs');
  if (raw.profileDir != null && (typeof raw.profileDir !== 'string' || !raw.profileDir.trim())) {
    throw new ConfigError('"profileDir" must be a folder path, e.g. ".store-shots-profile".');
  }
  const profileDir = raw.profileDir ? path.resolve(configDir, raw.profileDir) : null;

  const hide = selectorList(raw.hide, 'hide');

  const outDir = path.resolve(configDir, out ?? raw.outDir ?? 'screenshots');
  const frameRaw = raw.frame === false || raw.frame == null ? null : raw.frame === true ? {} : raw.frame;
  if (frameRaw != null && !isObject(frameRaw)) throw new ConfigError('"frame" must be an object (or true for the defaults).');
  const frameCtx = { languages, themes, configDir, defaultSize: forAppStore ? device : 'playPhone' };
  const frame = frameRaw ? resolveFrame(frameRaw, 'frame', frameCtx) : null;
  const framedOutDir = path.resolve(configDir, frameRaw?.outDir ?? `${outDir}-framed`);
  if (frameRaw?.outDir != null && typeof frameRaw.outDir !== 'string') throw new ConfigError('"frame.outDir" must be a folder path.');
  if (path.resolve(framedOutDir) === outDir) throw new ConfigError('"frame.outDir" must differ from "outDir", so framed images never overwrite the raw screenshots.');

  if (!Array.isArray(raw.shots) || raw.shots.length === 0) throw new ConfigError('"shots" must be a non-empty list, e.g. [{ "name": "01-home", "path": "/" }].');
  const seen = new Set();
  let shots = raw.shots.map((s, i) => {
    if (!s || typeof s !== 'object') throw new ConfigError(`shots[${i}] must be an object.`);
    const name = safeName(s.name, `shots[${i}].name`);
    if (seen.has(name)) throw new ConfigError(`Two shots are named "${name}". Names must be unique.`);
    seen.add(name);
    warnings.push(...unknownKeys(s, SHOT_KEYS, `Shot "${name}"`));
    if (s.steps != null && !Array.isArray(s.steps)) throw new ConfigError(`Shot "${name}": "steps" must be a list.`);
    const steps = (s.steps ?? []).map((st, j) => step(st, `Shot "${name}" steps[${j}]`, languages));
    if (s.path != null && (typeof s.path !== 'string' || !s.path)) throw new ConfigError(`Shot "${name}": "path" must be a non-empty string like "/" or "/pricing".`);
    if (s.path == null && flow === 'reload' && steps.length === 0) {
      throw new ConfigError(`Shot "${name}" needs a "path", e.g. "/" or "/pricing" (or "steps", or "flow": "continuous").`);
    }
    if (s.waitFor != null && (typeof s.waitFor !== 'string' || !s.waitFor)) throw new ConfigError(`Shot "${name}": "waitFor" must be a non-empty string.`);
    if (s.waitForText != null && typeof s.waitForText !== 'string' && !isObject(s.waitForText)) {
      throw new ConfigError(`Shot "${name}": "waitForText" must be a non-empty string.`);
    }
    const waitForText = s.waitForText == null ? null : keyedString(s.waitForText, `Shot "${name}" waitForText`, languages);
    const caption = s.caption == null ? null : keyedString(s.caption, `Shot "${name}" caption`, languages);

    let shotFrame = null;
    if (s.frame === false) shotFrame = null;
    else if (s.frame != null) {
      if (!isObject(s.frame) && s.frame !== true) throw new ConfigError(`Shot "${name}": "frame" must be an object, true or false.`);
      const override = s.frame === true ? {} : s.frame;
      if (override.outDir != null) throw new ConfigError(`Shot "${name}": set "outDir" on the top-level "frame", not per shot.`);
      shotFrame = resolveFrame({ ...(frameRaw ?? {}), ...override, outDir: undefined }, `Shot "${name}" frame`, frameCtx);
    } else shotFrame = frame;
    if (caption && !shotFrame) throw new ConfigError(`Shot "${name}" has a "caption" but framing is off. Add a top-level "frame" (or a per-shot one).`);

    return {
      name,
      url: s.path == null ? null : toUrl(s.path),
      steps,
      settleMs: s.settleMs == null ? settleMs : number(s.settleMs, `Shot "${name}" settleMs`),
      timeoutMs: s.timeoutMs == null ? timeoutMs : number(s.timeoutMs, `Shot "${name}" timeoutMs`, { min: 1 }),
      waitUntil: s.waitUntil == null ? waitUntil : oneOf(s.waitUntil, `Shot "${name}" waitUntil`, WAIT_UNTIL),
      waitFor: s.waitFor ?? null,
      waitForText,
      fullPage: s.fullPage === true,
      keepFocus: s.keepFocus === true,
      hide: [...hide, ...selectorList(s.hide, `Shot "${name}" hide`)],
      caption,
      frame: shotFrame,
      capture: true,
    };
  });

  if (only) {
    const missing = only.filter((n) => !seen.has(n));
    if (missing.length) throw new ConfigError(`--only: no shot named ${missing.map((n) => `"${n}"`).join(', ')}. Available: ${[...seen].join(', ')}.`);
    if (flow === 'continuous') {
      // Earlier shots still run their steps (the app state depends on them), they just aren't saved.
      for (const s of shots) s.capture = only.includes(s.name);
      const last = shots.findLastIndex((s) => s.capture);
      shots = shots.slice(0, last + 1);
    } else shots = shots.filter((s) => only.includes(s.name));
  }

  const ratio = Math.max(size.width, size.height) / Math.min(size.width, size.height);
  if (!forAppStore && ratio > 2) warnings.push(`Aspect ratio is ${ratio.toFixed(2)}:1; Google Play wants the long side at most 2x the short side.`);
  if (!forAppStore && (Math.min(size.width, size.height) < 320 || Math.max(size.width, size.height) > 3840)) {
    warnings.push(`Size ${size.width}x${size.height} is outside Google Play's 320-3840 px range per side.`);
  }

  // One run per language and theme, each in its own fresh browser profile.
  const runs = [];
  for (const lang of languages) {
    for (const theme of themes ?? [colorScheme]) {
      const sub = themes ? [lang, theme] : [lang];
      runs.push({ lang, theme, rtl: isRtl(lang), dir: path.join(outDir, ...sub), framedDir: path.join(framedOutDir, ...sub) });
    }
  }

  return {
    baseUrl,
    outDir,
    framedOutDir,
    device,
    viewport: { width: viewport.width, height: viewport.height, deviceScaleFactor: viewport.deviceScaleFactor },
    size,
    mobile: raw.mobile !== false,
    colorScheme,
    themes,
    languages,
    runs,
    flow,
    startUrl: toUrl(startPath),
    stepDelayMs,
    disableWebSecurity: raw.disableWebSecurity === true,
    localStorage,
    browserPath: raw.browserPath ?? null,
    browserArgs,
    profileDir,
    frame,
    shots,
    warnings,
  };
}

/** The localStorage entries for one run: "*", then the theme's key, then the language's key; {lang}/{theme} filled in. */
export function storageFor(config, lang, theme) {
  const ls = config.localStorage;
  const merged = { ...(ls['*'] ?? {}), ...((theme && ls[theme]) || {}), ...(ls[lang] ?? {}) };
  return fillPlaceholders(merged, { lang, theme });
}
