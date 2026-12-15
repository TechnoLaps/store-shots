import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { findBrowser } from '../src/browser.mjs';
import { ConfigError, DEVICES, resolveConfig } from '../src/config.mjs';

const shots = [{ name: '01-home', path: '/' }];

test('defaults: phone preset gives 1080x2160, English, dark-agnostic', () => {
  const c = resolveConfig({ shots }, { configDir: '/work' });
  assert.deepEqual(c.viewport, DEVICES.phone);
  assert.deepEqual(c.size, { width: 1080, height: 2160 });
  assert.deepEqual(c.languages, ['en-US']);
  assert.equal(c.colorScheme, null);
  assert.equal(c.baseUrl, 'http://localhost:8081');
  assert.equal(c.mobile, true);
  assert.equal(c.outDir, path.resolve('/work', 'screenshots'));
  assert.deepEqual(c.warnings, []);
  assert.equal(c.shots[0].url, 'http://localhost:8081/');
});

test('device presets and explicit viewport overrides', () => {
  assert.deepEqual(resolveConfig({ device: 'tablet10', shots }).size, { width: 1600, height: 2560 });
  assert.deepEqual(resolveConfig({ device: 'tablet7', shots }).size, { width: 1200, height: 1920 });
  const c = resolveConfig({ device: 'phone', viewport: { width: 430, height: 932 }, shots });
  assert.deepEqual(c.size, { width: 1290, height: 2796 }); // width/height overridden, scale factor 3 kept from the preset
  assert.throws(() => resolveConfig({ device: 'watch', shots }), ConfigError);
});

test('shot urls: relative paths, query strings, absolute urls, trailing slash on baseUrl', () => {
  const c = resolveConfig({ baseUrl: 'https://example.com/', shots: [{ name: 'a', path: '/x' }, { name: 'b', path: 'y' }, { name: 'c', path: '?tab=1' }, { name: 'd', path: 'https://other.test/z' }] });
  assert.deepEqual(
    c.shots.map((s) => s.url),
    ['https://example.com/x', 'https://example.com/y', 'https://example.com?tab=1', 'https://other.test/z'],
  );
});

test('command-line overrides: --base, --lang, --out, --only', () => {
  const raw = { baseUrl: 'http://a.test', languages: ['en-US', 'ar'], outDir: 'out', shots: [{ name: 'one', path: '/' }, { name: 'two', path: '/2' }] };
  const c = resolveConfig(raw, { configDir: '/work', base: 'http://b.test/', languages: ['ar'], out: '/elsewhere', only: ['two'] });
  assert.equal(c.baseUrl, 'http://b.test');
  assert.deepEqual(c.languages, ['ar']);
  assert.equal(c.outDir, path.resolve('/elsewhere'));
  assert.deepEqual(c.shots.map((s) => s.name), ['two']);
  assert.throws(() => resolveConfig(raw, { only: ['nope'] }), /no shot named "nope"/);
});

test('per-shot options inherit config defaults', () => {
  const c = resolveConfig({ settleMs: 100, waitUntil: 'load', shots: [{ name: 'a', path: '/' }, { name: 'b', path: '/', settleMs: 5, waitFor: '#x', waitForText: 'hi', fullPage: true, waitUntil: 'networkidle2' }] });
  assert.deepEqual([c.shots[0].settleMs, c.shots[0].waitUntil, c.shots[0].fullPage], [100, 'load', false]);
  assert.deepEqual([c.shots[1].settleMs, c.shots[1].waitUntil, c.shots[1].waitFor, c.shots[1].waitForText, c.shots[1].fullPage], [5, 'networkidle2', '#x', 'hi', true]);
});

test('validation: clear errors for bad input', () => {
  assert.throws(() => resolveConfig(null), /JSON object/);
  assert.throws(() => resolveConfig({}), /"shots" must be a non-empty list/);
  assert.throws(() => resolveConfig({ shots: [{ name: 'a' }] }), /needs a "path"/);
  assert.throws(() => resolveConfig({ shots: [{ name: 'a', path: '/' }, { name: 'a', path: '/2' }] }), /unique/);
  assert.throws(() => resolveConfig({ colorScheme: 'sepia', shots }), /colorScheme/);
  assert.throws(() => resolveConfig({ waitUntil: 'never', shots }), /waitUntil/);
  assert.throws(() => resolveConfig({ baseUrl: 'localhost:3000', shots }), /http/);
  assert.throws(() => resolveConfig({ settleMs: -1, shots }), /settleMs/);
  assert.throws(() => resolveConfig({ localStorage: [], shots }), /localStorage/);
  assert.throws(() => resolveConfig({ shots: [{ name: 'a', path: '/', waitFor: 5 }] }), /waitFor/);
});

test('names are file and folder names: no path tricks', () => {
  for (const bad of ['../evil', 'a/b', 'a\\b', '.hidden', '', 'spa ce']) {
    assert.throws(() => resolveConfig({ shots: [{ name: bad, path: '/' }] }), ConfigError, `shot name ${JSON.stringify(bad)}`);
    assert.throws(() => resolveConfig({ languages: [bad], shots }), ConfigError, `language ${JSON.stringify(bad)}`);
  }
  assert.doesNotThrow(() => resolveConfig({ languages: ['en-US', 'ar', 'pt_BR'], shots: [{ name: '01-home.v2', path: '/' }] }));
});

test('warnings for sizes Google Play would reject', () => {
  assert.match(resolveConfig({ viewport: { width: 300, height: 900, deviceScaleFactor: 1 }, shots }).warnings.join(), /Aspect ratio/);
  assert.match(resolveConfig({ viewport: { width: 400, height: 800, deviceScaleFactor: 5 }, shots }).warnings.join(), /320-3840/);
});

test('findBrowser: explicit paths must exist, never fall back silently', () => {
  assert.throws(() => findBrowser('/definitely/not/here', {}), /not found/);
  assert.throws(() => findBrowser(undefined, { CHROME_PATH: '/definitely/not/here' }), /not found/);
  assert.equal(findBrowser(process.execPath, {}), process.execPath); // any existing file counts as an explicit choice
  assert.equal(findBrowser(undefined, { CHROME_PATH: process.execPath }), process.execPath);
});

test('profileDir: off by default, resolved against the config folder, rejected when not a path', () => {
  assert.equal(resolveConfig({ shots }, { configDir: '/work' }).profileDir, null);
  assert.equal(resolveConfig({ profileDir: '.store-shots-profile', shots }, { configDir: '/work' }).profileDir, path.resolve('/work', '.store-shots-profile'));
  assert.throws(() => resolveConfig({ profileDir: '', shots }), ConfigError);
  assert.throws(() => resolveConfig({ profileDir: 42, shots }), ConfigError);
});
