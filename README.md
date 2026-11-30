# store-shots

**Store-ready app screenshots from the browser build of your app: any number of languages, one command.**

Publishing a mobile app means 2–8 good screenshots *per language*, and every UI change means redoing them all. Taking them by hand on a phone leaves you with battery icons, notifications, mismatched data and a lot of repetition.

`store-shots` opens your app in your own Chrome, emulates a phone (or tablet), visits each screen by URL, and saves clean PNGs for every language you list. Anything that renders in a browser works: Expo / React Native Web, React, Vue, Next.js, Flutter web, plain HTML.

```text
store-shots.config.json  ──►  headless Chrome (phone viewport, your language,
                              dark/light, seeded storage)  ──►  screenshots/
                                                                   ├─ en-US/01-home.png
                                                                   ├─ en-US/02-details.png
                                                                   ├─ ar/01-home.png
                                                                   └─ ar/02-details.png
```

## What you get

- **Right sizes out of the box.** The default is 1080 × 2160 PNG. Presets for 7" and 10" tablets, or any custom viewport (an iPhone example is included).
- **Languages done properly.** Per language it sets the `Accept-Language` header, `navigator.language` and the browser UI language, so apps that localise themselves switch automatically. Each language gets its own folder and its own throwaway browser profile.
- **Dark or light** via `prefers-color-scheme`.
- **Seeded app state.** Put values into `localStorage` before the page starts, to pick a theme, skip onboarding or load demo data, with no changes to your app.
- **Reliable waiting.** Wait for network idle, for a CSS selector, for some text to appear, and/or a fixed delay.
- **Full-page captures** when you want the whole scroll height.
- **Recapture just what changed** with `--only` and `--lang`.
- **No browser download.** It uses the Chrome, Chromium or Edge you already have (via `puppeteer-core`).

## Requirements

- Node.js 18 or newer
- Google Chrome (recommended), Chromium or Edge installed

## Install

```bash
# from npm
npm install -g store-shots          # global command
npm install -D store-shots          # or per project, then run: npx store-shots
npx store-shots init                # or no install at all

# from GitHub instead
npm install -g github:TechnoLaps/store-shots
store-shots --help

# or per project
npm install -D github:TechnoLaps/store-shots
npx store-shots --help

# or from a clone
git clone https://github.com/TechnoLaps/store-shots && cd store-shots && npm install
node bin/store-shots.mjs --help        # or `npm link` to get the `store-shots` command
```

## Quick start

1. **Create a config** in your app's folder:
   ```bash
   store-shots init            # writes store-shots.config.json
   ```
2. **Edit it.** Set `baseUrl` to where your app runs, and list the screens in `shots`. Every shot is a URL path, so give your screens deep links (`/gold`, `/details?id=1`, `/market?tab=crypto`).
3. **Start your app's web build**, for example `npx expo start --web --port 8081` or `npm run dev`.
4. **Run it:**
   ```bash
   store-shots
   ```
5. **Check the results** in `screenshots/<language>/<name>.png`, then upload them to the Play Console / App Store Connect.

A minimal config:

```json
{
  "baseUrl": "http://localhost:8081",
  "device": "phone",
  "colorScheme": "dark",
  "languages": ["en-US", "ar"],
  "shots": [
    { "name": "01-home", "path": "/" },
    { "name": "02-details", "path": "/details", "waitForText": "Details" }
  ]
}
```

## Config reference

All keys are optional except `shots`. Paths such as `outDir` are relative to the config file.

| Key | Default | What it does |
|---|---|---|
| `baseUrl` | `http://localhost:8081` | Where the app is served. Each shot's `path` is appended to it. |
| `outDir` | `screenshots` | Output folder. Files go to `<outDir>/<language>/<name>.png`. |
| `device` | `phone` | Size preset: `phone` (360×720 @3 = **1080×2160**), `tablet7` (600×960 @2 = 1200×1920), `tablet10` (800×1280 @2 = 1600×2560). |
| `viewport` | from `device` | `{ "width", "height", "deviceScaleFactor" }`. Anything you give overrides the preset. Output pixels = size × scale. |
| `mobile` | `true` | Mobile emulation (touch, mobile user agent behaviour). Set `false` to capture desktop-style pages. |
| `colorScheme` | none | `"dark"` or `"light"`. Sets `prefers-color-scheme`. |
| `languages` | `["en-US"]` | One run and one folder per language code. |
| `settleMs` | `2500` | Extra wait after the page has loaded, for charts and animations to finish. |
| `timeoutMs` | `120000` | How long to wait for a page load or a `waitFor` condition. |
| `waitUntil` | `networkidle0` | When a page counts as loaded: `load`, `domcontentloaded`, `networkidle0` or `networkidle2`. |
| `localStorage` | none | `{ "*": { … }, "ar": { … } }`: values set before the page runs. `"*"` applies to every language; a language key overrides it. Non-string values are stored as JSON. |
| `disableWebSecurity` | `false` | Ignore CORS in the throwaway browser. Only for your own dev server (see Recipes). |
| `browserPath` | auto | Path to a Chrome/Chromium/Edge executable. The `CHROME_PATH` environment variable takes priority. |
| `browserArgs` | `[]` | Extra Chrome flags, e.g. `["--no-sandbox"]` in Docker/CI. |

Each entry in `shots`:

| Key | Required | What it does |
|---|---|---|
| `name` | yes | File name without extension. Letters, numbers, `.`, `_`, `-`. Must be unique. |
| `path` | yes | URL path (`/gold`, `/x?tab=2`) added to `baseUrl`, or a full `https://…` URL. |
| `waitFor` | no | CSS selector that must be visible before the screenshot. |
| `waitForText` | no | Text that must appear on the page before the screenshot. Handy for apps with no stable selectors. |
| `fullPage` | no | `true` captures the whole scroll height instead of one screen. |
| `settleMs`, `timeoutMs`, `waitUntil` | no | Per-shot overrides of the global values. |

## Command line

```text
store-shots [config.json] [options]    take the screenshots (default config: store-shots.config.json)
store-shots init [file]                write a starter config

  --base <url>     override "baseUrl"            --only <a,b>   only these shots, by name
  --lang <a,b>     only these languages          --out <dir>    override "outDir"
  -h, --help       -v, --version

CHROME_PATH        environment variable: path to Chrome / Chromium / Edge if it isn't found automatically
```

Exit code is `0` on success and `1` on any error, with a message that names the language and shot that failed.

## Recipes

**Expo / React Native Web.** Run `npx expo start --web --port 8081`, then point `baseUrl` at it. Expo Router screens are URLs already. For states that have no route (a selected tab, an open section), add a query parameter your screen reads (`/markets?tab=crypto`); it's a few lines of code and makes the shot repeatable. See `examples/expo-web.config.json`.

**Next.js / React / any web app.** Same idea; `examples/nextjs.config.json` shows `waitUntil: "networkidle2"`, `waitFor` and `fullPage`.

**Seed demo data, skip onboarding, pick a theme.** Find the `localStorage` key your app persists to (browser dev tools → Application → Local Storage) and set it:

```json
"localStorage": {
  "*":  { "my-app-settings": { "version": 2, "state": { "theme": "dark", "onboardingDone": true } } },
  "ar": { "my-app-settings": { "version": 2, "state": { "lang": "ar", "theme": "dark", "onboardingDone": true } } }
}
```

Objects are stored as JSON; strings as they are. See `examples/seeded-app.config.json`. Use *real* data for store screenshots wherever you can, since the stores expect screenshots to reflect the actual app.

**Localised screenshots.** List the languages in `languages`. Your app must react to the browser language (`navigator.language`), the `Accept-Language` header, or a language value in `localStorage`; if it only reads a setting, seed that setting per language as above. Right-to-left languages work the same way.

**Dark and light sets.** Run two configs (or one config twice with `--out`): `"colorScheme": "dark"` into `screenshots/dark`, `"colorScheme": "light"` into `screenshots/light`.

**Tablet and other sizes.** `"device": "tablet10"`, or a custom `viewport` (`examples/tablet.config.json`, `examples/app-store-iphone.config.json`). Check the sizes the App Store currently requires, since they change with new devices. The iPhone example prints a Google Play aspect-ratio warning; that's expected and can be ignored for App Store uploads.

**Recapture one screen or one language.**

```bash
store-shots --only 04-gold --lang ar
```

**Apps that call APIs which block browsers (CORS).** Some public APIs work from a phone but refuse browser requests. `"disableWebSecurity": true` ignores CORS *inside the throwaway browser profile this tool creates*. Use it only against your own dev server and your own app, never to browse the web.

**CI / Docker.** Install Chrome, set `CHROME_PATH`, and add `"browserArgs": ["--no-sandbox"]` if Chrome refuses to start as root.

## Store requirements

The tool warns when a config would produce a size Google Play rejects (each side 320–3840 px, long side at most twice the short side). Play also asks for 2–8 phone screenshots per language and accepts PNG or JPEG. Rules change, so always confirm against the current Play Console and App Store Connect guidance before uploading.

## Programmatic use

```js
import { capture } from 'store-shots';
import { resolveConfig } from 'store-shots/config';

const config = resolveConfig(
  { baseUrl: 'http://localhost:8081', languages: ['en-US', 'ar'], shots: [{ name: '01-home', path: '/' }] },
  { configDir: process.cwd() },
);
const { files, size } = await capture(config, { log: console.log });
```

`resolveConfig` validates and fills in defaults (it throws `ConfigError` with a readable message); `capture` takes the screenshots and returns the file list.

## Limitations

- It captures your **web** build. Native-only components, fonts and safe-area behaviour can differ from the real app, so review the images before you publish.
- There is no device frame or status bar; the screenshots are the app content only.
- Screens must be reachable by URL. For anything else, add a deep link or a query parameter in your app.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `No Chrome, Chromium or Edge found` | Install Chrome, or set `CHROME_PATH` to the executable. |
| `Failed to launch the browser process` with Edge | Use Chrome. Edge's launcher can exit early under automation on some Windows setups. |
| Timeout while loading a page | The app keeps polling or holds a websocket open, so it never goes "network idle". Use `"waitUntil": "networkidle2"` (or `"load"`) together with `waitForText`. |
| Blank or half-loaded screenshot | Add `waitForText` / `waitFor` for something that only exists once the data is there, or raise `settleMs`. The first request to a dev server can take long while it bundles; raise `timeoutMs` or open the page once first. |
| Screenshots stay in English | Your app isn't reading the browser language. Seed its language setting with `localStorage` per language. |
| `localStorage` values have no effect | Check the exact storage key and shape in dev tools. Values are written before the page's scripts run, so apps that read them at startup pick them up. |
| Chrome won't start in Docker | Add `"browserArgs": ["--no-sandbox"]`. |

## Development

```bash
npm install
npm test        # config tests always run; the end-to-end tests need Chrome and are skipped without it
```

```text
bin/store-shots.mjs   command-line interface
src/config.mjs        validation, defaults and device presets
src/capture.mjs       the capture loop (puppeteer-core)
src/browser.mjs       finds Chrome / Chromium / Edge
examples/             ready-to-copy configs
test/                 config tests and an end-to-end test against a local fixture page
```

## License

MIT, see [LICENSE](LICENSE).
