// Config validation for 1.1: steps, continuous flow, themes, placeholders and frames.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { FRAME_SIZES, fillPlaceholders, isRtl, pick, resolveConfig, storageFor } from '../src/config.mjs';
import { frameLayout } from '../src/frame.mjs';

const shots = [{ name: '01-home', path: '/' }];

test('steps: every action is normalised, with string shorthands', () => {
  const c = resolveConfig({
    languages: ['en-US', 'ar'],
    shots: [{
      name: 'a',
      steps: [
        { click: 'Sign in' },
        { click: { label: 'Open menu' } },
        { click: { selector: '#x' }, timeoutMs: 500 },
        { click: { testId: 'tab-gold' } },
        { type: { placeholder: 'Email', value: 'demo@example.com' } },
        { type: { value: 'no target', clear: false } },
        { press: 'Enter' },
        { scroll: 600 },
        { scroll: { text: 'Footer' } },
        { wait: 200 },
        { waitFor: '.ready' },
        { waitForText: { '*': 'Home', ar: 'الرئيسية' } },
        { click: { text: { 'en-US': 'Settings', ar: 'الإعدادات' } } },
      ],
    }],
  });
  const s = c.shots[0];
  assert.equal(s.url, null); // no path: starts at startPath
  assert.equal(c.startUrl, 'http://localhost:8081/');
  assert.deepEqual(s.steps[0], { action: 'click', target: { by: 'text', value: 'Sign in' } });
  assert.deepEqual(s.steps[1].target, { by: 'label', value: 'Open menu' });
  assert.equal(s.steps[2].timeoutMs, 500);
  assert.deepEqual(s.steps[3].target, { by: 'testId', value: 'tab-gold' });
  assert.deepEqual(s.steps[4], { action: 'type', target: { by: 'placeholder', value: 'Email' }, value: 'demo@example.com', clear: true });
  assert.deepEqual(s.steps[5], { action: 'type', target: null, value: 'no target', clear: false });
  assert.deepEqual(s.steps[6], { action: 'press', key: 'Enter' });
  assert.deepEqual(s.steps[7], { action: 'scroll', target: null, x: 0, y: 600 });
  assert.deepEqual(s.steps[8], { action: 'scroll', target: { by: 'text', value: 'Footer' }, x: 0, y: 0 });
  assert.deepEqual(s.steps[9], { action: 'wait', ms: 200 });
  assert.deepEqual(s.steps[10], { action: 'waitFor', selector: '.ready' });
  assert.equal(pick(s.steps[11].text, 'ar'), 'الرئيسية');
  assert.equal(pick(s.steps[12].target.value, 'ar'), 'الإعدادات');
});

test('steps: clear errors', () => {
  const bad = (steps) => () => resolveConfig({ shots: [{ name: 'a', path: '/', steps }] });
  assert.throws(bad('click'), /"steps" must be a list/);
  assert.throws(bad([{ tap: 'x' }]), /unknown key "tap"/);
  assert.throws(bad([{ click: 'a', press: 'Enter' }]), /exactly one action/);
  assert.throws(bad([{}]), /exactly one action/);
  assert.throws(bad([{ click: {} }]), /needs exactly one of: text, label/);
  assert.throws(bad([{ click: { text: 'a', label: 'b' } }]), /exactly one of/);
  assert.throws(bad([{ click: '' }]), /must not be empty/);
  assert.throws(bad([{ type: { label: 'Email' } }]), /needs a "value"/);
  assert.throws(bad([{ press: 5 }]), /key name/);
  assert.throws(bad([{ scroll: {} }]), /scroll needs/);
  assert.throws(bad([{ scroll: { y: 'down' } }]), /scroll.y must be a number/);
  assert.throws(bad([{ wait: -1 }]), /wait/);
  assert.throws(bad([{ waitFor: '' }]), /CSS selector/);
  assert.throws(bad([{ click: 'x', timeoutMs: 0 }]), /timeoutMs/);
  // per-language text must cover every language (or have "*")
  assert.throws(() => resolveConfig({ languages: ['en-US', 'ar'], shots: [{ name: 'a', path: '/', steps: [{ click: { text: { 'en-US': 'Go' } } }] }] }), /no value for language "ar"/);
  assert.doesNotThrow(() => resolveConfig({ languages: ['en-US', 'ar-EG'], shots: [{ name: 'a', path: '/', steps: [{ click: { text: { en: 'Go', ar: 'اذهب' } } }] }] }));
});

test('flow: path is optional with steps or in continuous mode, required otherwise', () => {
  assert.throws(() => resolveConfig({ shots: [{ name: 'a' }] }), /needs a "path"/);
  assert.doesNotThrow(() => resolveConfig({ shots: [{ name: 'a', steps: [{ wait: 1 }] }] }));
  const c = resolveConfig({ flow: 'continuous', startPath: '/app', shots: [{ name: 'a' }, { name: 'b', path: '/x' }] });
  assert.equal(c.flow, 'continuous');
  assert.equal(c.startUrl, 'http://localhost:8081/app');
  assert.deepEqual(c.shots.map((s) => s.url), [null, 'http://localhost:8081/x']);
  assert.throws(() => resolveConfig({ flow: 'teleport', shots }), /flow/);
  assert.throws(() => resolveConfig({ startPath: '', shots }), /startPath/);
  assert.equal(resolveConfig({ shots }).flow, 'reload');
  assert.equal(resolveConfig({ shots }).stepDelayMs, 250);
});

test('--only in continuous flow keeps earlier shots as steps-only and drops later ones', () => {
  const raw = { flow: 'continuous', shots: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }] };
  const c = resolveConfig(raw, { only: ['c'] });
  assert.deepEqual(c.shots.map((s) => [s.name, s.capture]), [['a', false], ['b', false], ['c', true]]);
  const r = resolveConfig({ ...raw, flow: 'reload', shots: raw.shots.map((s) => ({ ...s, path: '/' })) }, { only: ['c'] });
  assert.deepEqual(r.shots.map((s) => s.name), ['c']);
});

test('themes: one run per language and theme, with nested folders; old layout without themes', () => {
  const c = resolveConfig({ languages: ['en-US', 'ar'], themes: ['light', 'dark'], shots }, { configDir: '/work' });
  assert.deepEqual(c.runs.map((r) => [r.lang, r.theme, r.rtl, path.relative(path.resolve('/work'), r.dir)]), [
    ['en-US', 'light', false, path.join('screenshots', 'en-US', 'light')],
    ['en-US', 'dark', false, path.join('screenshots', 'en-US', 'dark')],
    ['ar', 'light', true, path.join('screenshots', 'ar', 'light')],
    ['ar', 'dark', true, path.join('screenshots', 'ar', 'dark')],
  ]);
  const old = resolveConfig({ colorScheme: 'dark', languages: ['ar'], shots }, { configDir: '/work' });
  assert.deepEqual(old.runs.map((r) => [r.theme, path.relative(path.resolve('/work'), r.dir)]), [['dark', path.join('screenshots', 'ar')]]);
  assert.equal(old.themes, null);
  assert.throws(() => resolveConfig({ themes: ['sepia'], shots }), /themes\[0\]/);
  assert.throws(() => resolveConfig({ themes: [], shots }), /non-empty/);
  assert.throws(() => resolveConfig({ themes: ['dark'], colorScheme: 'dark', shots }), /either "colorScheme" or "themes"/);
  // --theme on the command line wins over the config's colorScheme
  assert.deepEqual(resolveConfig({ colorScheme: 'dark', shots }, { themes: ['light'] }).runs.map((r) => r.theme), ['light']);
});

test('localStorage: "*", then theme, then language, with {lang} and {theme} filled in', () => {
  const c = resolveConfig({
    themes: ['light', 'dark'],
    languages: ['en-US', 'ar'],
    localStorage: {
      '*': { settings: { lang: '{lang}', theme: '{theme}', n: 1 }, raw: '{"t":"{theme}"}', '{lang}-key': 'x' },
      dark: { isDark: true },
      ar: { rtl: true },
    },
    shots,
  });
  assert.deepEqual(storageFor(c, 'ar', 'dark'), { settings: { lang: 'ar', theme: 'dark', n: 1 }, raw: '{"t":"dark"}', 'ar-key': 'x', isDark: true, rtl: true });
  assert.deepEqual(storageFor(c, 'en-US', 'light'), { settings: { lang: 'en-US', theme: 'light', n: 1 }, raw: '{"t":"light"}', 'en-US-key': 'x' });
  assert.equal(fillPlaceholders('{theme}/{other}', { lang: 'ar', theme: null }), '{theme}/{other}'); // unknown or unset stay as they are
});

test('pick and isRtl', () => {
  assert.equal(pick('plain', 'ar'), 'plain');
  assert.equal(pick({ ar: 'a', '*': 'x' }, 'ar-EG'), 'a');
  assert.equal(pick({ 'ar-EG': 'eg', ar: 'a' }, 'ar-EG'), 'eg');
  assert.equal(pick({ '*': 'x' }, 'de'), 'x');
  assert.equal(pick({ en: 'e' }, 'de'), undefined);
  assert.deepEqual(['ar', 'ar-SA', 'he', 'fa_IR', 'ur'].map(isRtl), [true, true, true, true, true]);
  assert.deepEqual(['en-US', 'arn', 'fr'].map(isRtl), [false, false, false]);
});

test('frame: off by default; defaults, presets, per-theme and per-shot overrides', () => {
  const plain = resolveConfig({ shots });
  assert.equal(plain.frame, null);
  assert.equal(plain.shots[0].frame, null);

  const c = resolveConfig(
    {
      themes: ['light', 'dark'],
      languages: ['en-US', 'ar'],
      frame: { background: { light: '#fff', dark: '#000' }, font: { '*': 'Inter', ar: 'Cairo' } },
      shots: [
        { name: 'a', path: '/', caption: { 'en-US': 'Track your rides', ar: 'تابع رحلاتك' } },
        { name: 'b', path: '/', frame: false },
        { name: 'c', path: '/', frame: { size: 'featureGraphic', bezel: false } },
        { name: 'd', path: '/', frame: { size: { width: 1242, height: 2208 } } },
      ],
    },
    { configDir: '/work' },
  );
  assert.deepEqual(c.frame.size, { preset: 'playPhone', ...FRAME_SIZES.playPhone });
  assert.equal(c.frame.bezel, true);
  assert.equal(c.frame.captionPosition, 'top');
  assert.equal(c.framedOutDir, path.resolve('/work', 'screenshots-framed'));
  assert.equal(c.runs[3].framedDir, path.resolve('/work', 'screenshots-framed', 'ar', 'dark'));
  assert.equal(pick(c.shots[0].caption, 'ar'), 'تابع رحلاتك');
  assert.equal(pick(c.shots[0].frame.font, 'ar'), 'Cairo');
  assert.equal(c.shots[1].frame, null);
  assert.deepEqual(c.shots[2].frame.size, { preset: 'featureGraphic', width: 1024, height: 500 });
  assert.equal(c.shots[2].frame.bezel, false);
  assert.equal(pick(c.shots[2].frame.background, 'dark'), '#000'); // inherits the top-level frame
  assert.deepEqual(c.shots[3].frame.size, { preset: null, width: 1242, height: 2208 });

  // a per-shot frame works without a top-level one
  const one = resolveConfig({ shots: [{ name: 'a', path: '/' }, { name: 'b', path: '/', frame: true, caption: 'Hi' }] });
  assert.equal(one.shots[0].frame, null);
  assert.equal(one.shots[1].frame.size.width, 1080);
});

test('frame: clear errors', () => {
  const cfg = (frame, extra = {}) => () => resolveConfig({ frame, shots, ...extra });
  assert.throws(cfg({ size: 'billboard' }), /frame.size/);
  assert.throws(cfg({ size: { width: 10, height: 2000 } }), /width/);
  assert.throws(cfg({ shadow: true }), /unknown key "shadow"/);
  assert.throws(cfg({ captionPosition: 'middle' }), /captionPosition/);
  assert.throws(cfg({ fontFile: 'missing-font.ttf' }), /no file at/);
  assert.throws(cfg({ background: { light: '#fff' } }, { themes: ['light', 'dark'] }), /no value for theme "dark"/);
  assert.throws(cfg('blue'), /"frame" must be an object/);
  assert.throws(cfg({ outDir: 'shots' }, { outDir: 'shots' }), /must differ/);
  assert.throws(() => resolveConfig({ shots: [{ name: 'a', path: '/', caption: 'Hi' }] }), /framing is off/);
  assert.throws(() => resolveConfig({ frame: {}, languages: ['en-US', 'ar'], shots: [{ name: 'a', path: '/', caption: { 'en-US': 'Hi' } }] }), /no value for language "ar"/);
  assert.throws(() => resolveConfig({ frame: {}, shots: [{ name: 'a', path: '/', frame: { outDir: 'x' } }] }), /top-level "frame"/);
  assert.doesNotThrow(cfg({ fontFile: process.execPath })); // any existing file passes validation
});

test('frameLayout: device fits inside the canvas; caption above/below (portrait) or beside it, mirrored for RTL', () => {
  const inside = (l, w, h) => l.device.x >= 0 && l.device.y >= 0 && l.device.x + l.device.w <= w && l.device.y + l.device.h <= h;
  const p = frameLayout({ width: 1080, height: 1920, imageWidth: 1080, imageHeight: 2160, hasCaption: true });
  assert.ok(inside(p, 1080, 1920));
  assert.equal(p.landscape, false);
  assert.ok(p.caption.y + p.caption.h <= p.device.y, 'caption sits above the device');
  assert.ok(Math.abs(p.screen.w / p.screen.h - 0.5) < 0.01, 'screenshot keeps its aspect ratio');
  const bottom = frameLayout({ width: 1080, height: 1920, imageWidth: 1080, imageHeight: 2160, hasCaption: true, captionPosition: 'bottom' });
  assert.ok(bottom.caption.y >= bottom.device.y + bottom.device.h, 'caption sits below the device');

  const ltr = frameLayout({ width: 1024, height: 500, imageWidth: 1080, imageHeight: 2160, hasCaption: true });
  const rtl = frameLayout({ width: 1024, height: 500, imageWidth: 1080, imageHeight: 2160, hasCaption: true, rtl: true });
  assert.ok(ltr.landscape && inside(ltr, 1024, 500) && inside(rtl, 1024, 500));
  assert.ok(ltr.caption.x + ltr.caption.w <= ltr.device.x, 'LTR: caption left, device right');
  assert.ok(rtl.caption.x >= rtl.device.x + rtl.device.w, 'RTL: device left, caption right');
  const bare = frameLayout({ width: 1080, height: 1920, imageWidth: 1080, imageHeight: 2160, hasCaption: false, bezel: false });
  assert.equal(bare.caption, null);
  assert.equal(bare.device.bezel, 0);
});
