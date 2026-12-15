#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { capture, describePlan, login } from '../src/capture.mjs';
import { ConfigError, readConfigFile, resolveConfig } from '../src/config.mjs';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const DEFAULT_CONFIG = 'store-shots.config.json';

const HELP = `store-shots ${pkg.version}
Capture store-ready app screenshots from any app that runs in a browser.

Usage
  store-shots [config.json] [options]    take the screenshots (default config: ${DEFAULT_CONFIG})
  store-shots init [file]                write a starter config (default: ${DEFAULT_CONFIG})
  store-shots login [config.json]        open the app in a visible browser to sign in once (needs "profileDir")

Options
  --base <url>        override "baseUrl" (e.g. http://localhost:8082)
  --lang <a,b>        only these languages (comma-separated), e.g. ar or en-US,ar
  --theme <a,b>       only these themes (light, dark); also turns on the <lang>/<theme>/ folders
  --only <a,b>        only these shots (by name), e.g. 01-home,04-gold
  --out <dir>         override "outDir"
  --list              print what would be captured (urls, steps, output files) and exit
  -h, --help          show this help
  -v, --version       show the version

Environment
  CHROME_PATH         path to Chrome / Chromium / Edge if it isn't found automatically

Config reference and recipes: see README.md
`;

const STARTER = {
  baseUrl: 'http://localhost:8081',
  outDir: 'screenshots',
  device: 'phone',
  colorScheme: 'dark',
  languages: ['en-US'],
  settleMs: 2500,
  shots: [
    { name: '01-home', path: '/' },
    { name: '02-details', path: '/details', waitForText: 'Details' },
  ],
};

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const out = { positional: [], flags: {} };
  const valued = new Set(['base', 'lang', 'theme', 'only', 'out']);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') out.flags.help = true;
    else if (arg === '--list') out.flags.list = true;
    else if (arg === '-v' || arg === '--version') out.flags.version = true;
    else if (arg.startsWith('--')) {
      const name = arg.slice(2);
      if (!valued.has(name)) fail(`unknown option ${arg}. Try --help.`);
      const value = argv[++i];
      if (value == null || value.startsWith('--')) fail(`${arg} needs a value.`);
      out.flags[name] = value;
    } else out.positional.push(arg);
  }
  return out;
}

const list = (value) => (value ? value.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  if (flags.help) return console.log(HELP);
  if (flags.version) return console.log(pkg.version);

  if (positional[0] === 'init') {
    const file = path.resolve(positional[1] ?? DEFAULT_CONFIG);
    if (fs.existsSync(file)) fail(`${path.relative(process.cwd(), file)} already exists; not overwriting it.`);
    fs.writeFileSync(file, JSON.stringify(STARTER, null, 2) + '\n');
    console.log(`wrote ${path.relative(process.cwd(), file)}. Edit the shots, start your app, then run: store-shots`);
    return;
  }

  const loginMode = positional[0] === 'login';
  if (loginMode) positional.shift();
  if (positional.length > 1) fail(`expected one config file, got: ${positional.join(' ')}`);
  const configPath = path.resolve(positional[0] ?? DEFAULT_CONFIG);
  if (!fs.existsSync(configPath)) {
    fail(`no config file at ${path.relative(process.cwd(), configPath) || configPath}. Create one with: store-shots init`);
  }

  const config = resolveConfig(readConfigFile(configPath), {
    configDir: path.dirname(configPath),
    base: flags.base,
    languages: list(flags.lang),
    themes: list(flags.theme),
    out: flags.out ? path.resolve(flags.out) : undefined,
    only: list(flags.only),
  });
  for (const warning of config.warnings) console.warn(`warning: ${warning}`);
  if (loginMode) return login(config, { log: console.log });

  if (flags.list) return console.log(describePlan(config));

  const result = await capture(config, { log: console.log });
  console.log(`${result.files.length} screenshot${result.files.length === 1 ? '' : 's'} (${result.size.width}x${result.size.height}) -> ${result.outDir}`);
  if (result.framed.length) console.log(`${result.framed.length} framed image${result.framed.length === 1 ? '' : 's'} -> ${config.framedOutDir}`);
}

main().catch((error) => {
  fail(error instanceof ConfigError ? error.message : error.message || String(error));
});
