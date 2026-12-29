# store-shots

![store-shots: store-ready screenshots from your app's web build](docs/banner.png)

**Store-ready screenshots of your app, in every language and theme, from its web build.**

MIT licensed · Node.js 18+ · [npm](https://www.npmjs.com/package/store-shots) · [GitHub](https://github.com/TechnoLaps/store-shots)

[Quick start](#quick-start) · [Steps](#steps-tap-through-apps-without-urls) · [Themes](#themes) · [Captions and frames](#captions-and-frames) · [Config reference](#config-reference) · [Recipes](#recipes)

![Four framed store screenshots of a demo app: English and Arabic, light and dark](docs/showcase.png)

Publishing a mobile app means 2–8 good screenshots *per language*, and every UI change means taking them all again. Doing that by hand on a phone leaves you with battery icons, notifications, mismatched data and a lot of repetition.

`store-shots` opens your app in your own Chrome, emulates a phone or tablet, reaches each screen by URL or by tapping through it, and saves clean PNGs for every language and theme you list. Optionally it frames them with a caption, ready for the store listing. Anything that renders in a browser works: Expo / React Native Web, React, Vue, Next.js, Flutter web, plain HTML.

```text
store-shots.config.json ─► headless Chrome ─► screenshots/en/light/01-home.png
  languages × themes        phone viewport      screenshots/ar/dark/01-home.png
  shots + steps             seeded storage      screenshots-framed/ar/dark/01-home.png
  captions                  taps and typing     …
```

## Features

| | |
|---|---|
| 📐 **Store sizes out of the box** | 1080 × 2160 by default, 7" and 10" tablets, App Store iPhone and 13" iPad, or any viewport. |
| 🌍 **Languages done properly** | Sets `Accept-Language`, `navigator.language` and the browser UI language per run, so apps that localise themselves switch automatically. Right-to-left languages just work. |
| 🌗 **Light and dark in one run** | `"themes": ["light", "dark"]` sets `prefers-color-scheme` and, through `{theme}` placeholders, your app's own theme setting. |
| 👆 **Apps without URLs** | `steps` tap, type, press keys and scroll through screens that switch on in-app state. A continuous flow keeps sign-in and app state between shots. |
| 🖼️ **Captions and frames** | Optional: background, caption per language, device bezel, at Google Play's phone size (1080 × 1920) or as the feature graphic (1024 × 500). Rendered by Chrome, no image libraries. |
| 🌱 **Seeded app state** | Put values into `localStorage` (AsyncStorage on web) before the app starts: sign-in, theme, language, demo data. No changes to your app. |
| 🙈 **No banners or dev badges** | `hide` removes cookie banners, chat bubbles and framework dev badges from the screenshots by CSS selector. |
| ⏱️ **Reliable waiting** | Wait for network idle, a selector, some text, or a fixed delay. Errors name the language, shot and step that failed. |
| 🔁 **Fast iteration** | Recapture one screen with `--only`, `--lang`, `--theme`; check the whole plan with `--list` without opening a browser. |
| 🪶 **Light install** | Uses the Chrome, Chromium or Edge you already have (via `puppeteer-core`); no browser download. |

![A 1024 × 500 Google Play feature graphic made with a frame](docs/feature-graphic.png)

## Requirements

- Node.js 18 or newer
- Google Chrome (recommended), Chromium or Edge

## Install

```bash
npm install -D store-shots      # per project, then: npx store-shots
npm install -g store-shots      # or as a global command
npx store-shots init            # or try it without installing
```

From GitHub or a clone:

```bash
npm install -D github:TechnoLaps/store-shots

git clone https://github.com/TechnoLaps/store-shots && cd store-shots && npm install
node bin/store-shots.mjs --help   # or `npm link` for the `store-shots` command
```


## Quick start

1. **Create a config** in your app's folder:
   ```bash
   store-shots init            # writes store-shots.config.json
   ```
2. **Edit it.** Set `baseUrl` to where your app runs, and list the screens in `shots`, each by URL path (`/gold`, `/details?id=1`) or, for screens without a URL, by `steps` that tap their way there (see [Steps](#steps-tap-through-apps-without-urls)).
3. **Start your app's web build**, for example `npx expo start --web --port 8081` or `npm run dev`.
4. **Run it:**
   ```bash
   store-shots
   ```
5. **Check the results** in `screenshots/<language>/<name>.png` (`screenshots/<language>/<theme>/` with `themes`), then upload them to the Play Console / App Store Connect.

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
| `outDir` | `screenshots` | Output folder. Files go to `<outDir>/<language>/<name>.png`, or `<outDir>/<language>/<theme>/<name>.png` when `themes` is set. |
| `device` | `phone` | Size preset: `phone` (360×720 @3 = **1080×2160**), `tablet7` (600×960 @2 = 1200×1920), `tablet10` (800×1280 @2 = 1600×2560); for the App Store `iphone` (402×874 @3 = **1206×2622**), `iphoneMax` (440×956 @3 = 1320×2868), `ipad13` (1032×1376 @2 = 2064×2752). |
| `viewport` | from `device` | `{ "width", "height", "deviceScaleFactor" }`. Anything you give overrides the preset. Output pixels = size × scale. |
| `mobile` | `true` | Mobile emulation (touch, mobile user agent behaviour). Set `false` to capture desktop-style pages. |
| `colorScheme` | none | `"dark"` or `"light"`. Sets `prefers-color-scheme` for the whole run. |
| `themes` | none | e.g. `["light", "dark"]`: one run per language *and* theme, each in `<language>/<theme>/`. Use instead of `colorScheme`. See [Themes](#themes). |
| `flow` | `reload` | `reload`: every shot loads its page fresh. `continuous`: one page for all shots of a language/theme; shots without `path` carry on where the previous one stopped. See [Steps](#steps-tap-through-apps-without-urls). |
| `startPath` | `/` | Where a shot without `path` starts (in `reload` flow: every such shot; in `continuous` flow: the first one). |
| `stepDelayMs` | `250` | Pause after every step, so transitions can start. |
| `languages` | `["en-US"]` | One run and one folder per language code. |
| `settleMs` | `2500` | Extra wait after the page has loaded, for charts and animations to finish. |
| `timeoutMs` | `120000` | How long to wait for a page load or a `waitFor` condition. |
| `waitUntil` | `networkidle0` | When a page counts as loaded: `load`, `domcontentloaded`, `networkidle0` or `networkidle2`. See [Waiting](#waiting-networkidle-or-load). |
| `localStorage` | none | `{ "*": { … }, "dark": { … }, "ar": { … } }`: values set before the page runs. Merged in that order: `"*"`, then the theme, then the language. Non-string values are stored as JSON. `{lang}` and `{theme}` in keys or values are replaced. |
| `hide` | none | CSS selector, or a list of them, to hide on every shot: `["#cookie-banner", "nextjs-portal"]`. Applied before the steps, so a banner can't get in the way of a tap. |
| `frame` | off | Captions and device frames, see [Captions and frames](#captions-and-frames). |
| `disableWebSecurity` | `false` | Ignore CORS in the throwaway browser. Only for your own dev server (see Recipes). |
| `browserPath` | auto | Path to a Chrome/Chromium/Edge executable. The `CHROME_PATH` environment variable takes priority. |
| `browserArgs` | `[]` | Extra Chrome flags, e.g. `["--no-sandbox"]` in Docker/CI. |
| `profileDir` | none | Reuse one browser profile for every run and keep it, so an app that needs a sign-in stays signed in. Sign in once with `store-shots login`, which opens the app in a visible browser with that profile. Keep the folder out of Git: it holds your session. |

A key the tool doesn't know is ignored with a warning that suggests the closest match, so typos don't go unnoticed. Keys starting with `_` or `//` never warn; use them for comments.

Each entry in `shots`:

| Key | Required | What it does |
|---|---|---|
| `name` | yes | File name without extension. Letters, numbers, `.`, `_`, `-`. Must be unique. |
| `path` | yes, unless the shot has `steps` or `flow` is `continuous` | URL path (`/gold`, `/x?tab=2`) added to `baseUrl`, or a full `https://…` URL. `{lang}` / `{theme}` are replaced. |
| `steps` | no | Actions to run before the screenshot, see [Steps](#steps-tap-through-apps-without-urls). |
| `caption` | no | Caption for the framed image: a string, or `{ "en-US": "…", "ar": "…", "*": "…" }`. Needs `frame`. |
| `frame` | no | `false` skips framing this shot; an object overrides keys of the top-level `frame` (e.g. `{ "size": "featureGraphic" }`). |
| `waitFor` | no | CSS selector that must be visible before the screenshot. |
| `waitForText` | no | Text that must appear on the page before the screenshot. Handy for apps with no stable selectors. May be per language. |
| `fullPage` | no | `true` captures the whole scroll height instead of one screen. |
| `keepFocus` | no | `true` keeps the focused element focused. By default focus is cleared before the screenshot, so a field you just typed into shows no focus ring or caret. |
| `hide` | no | More selectors to hide, for this shot only (added to the global `hide`). |
| `settleMs`, `timeoutMs`, `waitUntil` | no | Per-shot overrides of the global values. |

## Steps: tap through apps without URLs

Many apps (Expo / React Native Web builds especially) switch screens on taps and keep everything in memory, so there is no URL to visit. Give such shots `steps`:

```json
{
  "flow": "continuous",
  "languages": ["en-US", "ar"],
  "shots": [
    { "name": "01-home", "waitForText": "Home" },
    { "name": "02-settings", "steps": [
      { "click": { "label": "Open settings" } },
      { "waitForText": { "en-US": "Settings", "ar": "الإعدادات" } }
    ] }
  ]
}
```

| Step | Example | What it does |
|---|---|---|
| `click` | `{ "click": "Sign in" }`, `{ "click": { "label": "Open menu" } }` | Clicks (taps) an element. A plain string means `text`. |
| `type` | `{ "type": { "placeholder": "Email", "value": "demo@example.com" } }` | Clicks the field, clears it (unless `"clear": false`) and types. Without a target it types into whatever has focus. |
| `press` | `{ "press": "Enter" }` | Presses a key (`Enter`, `Tab`, `Escape`, `ArrowDown`, …). |
| `scroll` | `{ "scroll": 600 }`, `{ "scroll": { "text": "Footer" } }`, `{ "scroll": { "selector": "#list", "y": 800 } }` | Scrolls by pixels, or brings an element into view. Scrolling by pixels finds the scrolling container under the middle of the screen (React Native's `ScrollView` / `FlatList` scroll inside a container, not the window). |
| `wait` | `{ "wait": 500 }` | Waits a number of milliseconds. |
| `waitFor` | `{ "waitFor": "#ready" }` | Waits until a CSS selector is visible. |
| `waitForText` | `{ "waitForText": "Done" }` | Waits until the text is on the page. |

Elements are found by exactly one of:

- `text`: the visible text. An exact match on the smallest element wins, then a "contains" match; when several match, the one actually on top is used.
- `label`: the `aria-label`. React Native's `accessibilityLabel` becomes `aria-label` on web, so this is usually the most stable choice.
- `testId`: `data-testid` (React Native's `testID` on web).
- `placeholder`: an input's placeholder.
- `selector`: any CSS selector.

Every string in a step can be per language, like `{ "en-US": "Settings", "ar": "الإعدادات", "*": "fallback" }` (`"ar"` also matches `ar-EG`). Any step can have its own `timeoutMs`; otherwise the shot's applies. Failures name the run, the shot and the step, e.g. `[ar/dark] shot "02-settings" (continuing, step 1 (click label "Open settings")): no visible element with label "Open settings" after 60000 ms`.

**Flows.** In the default `reload` flow every shot starts afresh: its `path` (or `startPath`) is loaded and `localStorage` is seeded again, so shots don't depend on each other. In `continuous` flow each language/theme run opens one page, and a shot without `path` continues from where the previous shot left off; sign-in, navigation and in-memory state all carry over. `localStorage` is seeded **once**, on the first load, so a later shot that does reload (has a `path`) never resets what the app has stored since. With `--only` in continuous flow, the earlier shots still run their steps (without saving) so the app reaches the same state.

## Themes

`"themes": ["light", "dark"]` runs every language once per theme, each in a fresh browser, into `<outDir>/<language>/<theme>/`. Each run sets `prefers-color-scheme`. Apps that keep their own theme setting (for example in AsyncStorage, which is `localStorage` on web) can be driven through placeholders or per-theme keys:

```json
"localStorage": {
  "*":    { "settings": { "theme": "{theme}", "language": "{lang}" } },
  "dark": { "useDarkMode": true }
}
```

`{lang}` and `{theme}` work in any key or value (also inside JSON strings) and in shot paths. Without `themes`, the old `<outDir>/<language>/` layout and `colorScheme` work as before.

## Captions and frames

Off by default. Add a `frame` block and each screenshot is also composed onto a background with a caption and an optional device bezel, written to a separate folder (`<outDir>-framed/` with the same language/theme subfolders, or `frame.outDir`). The raw screenshots stay untouched.

```json
"frame": {
  "size": "playPhone",
  "background": { "light": "linear-gradient(160deg, #e0f2fe, #bae6fd)", "dark": "#0f172a" },
  "color": { "light": "#0c4a6e", "dark": "#ffffff" },
  "font": { "*": "Inter, sans-serif", "ar": "Cairo, Tahoma, sans-serif" }
},
"shots": [
  { "name": "01-home", "path": "/", "caption": { "en-US": "Everything at a glance", "ar": "كل شيء في لمحة" } },
  { "name": "09-banner", "path": "/", "caption": "Your app", "frame": { "size": "featureGraphic" } }
]
```

| Key | Default | What it does |
|---|---|---|
| `size` | `playPhone`, or the device's own size for the App Store presets | `playPhone` (1080 × 1920, Google Play phone), `featureGraphic` (1024 × 500, Google Play feature graphic), `iphone`, `iphoneMax`, `ipad13` (App Store sizes, as in `device`), or `{ "width", "height" }`. Landscape sizes put the caption beside the device. |
| `background` | dark slate gradient | Any CSS background (a colour, `linear-gradient(…)`). May be per theme. |
| `color` | `#ffffff` | Caption colour. May be per theme. |
| `font` | system fonts | CSS `font-family`. May be per language. |
| `fontFile` | none | A `.ttf` / `.otf` / `.woff` / `.woff2` file (relative to the config) to embed, e.g. a brand font or an Arabic font. May be per language. |
| `fontSize`, `fontWeight` | auto, `700` | Caption size in pixels (it shrinks automatically when a translation doesn't fit) and weight. |
| `captionPosition` | `top` | `top` or `bottom` (portrait sizes). |
| `bezel`, `bezelColor` | `true`, `#0b0b0f` | A simple rounded phone bezel around the screenshot; `false` gives rounded corners and a shadow only. `bezelColor` may be per theme. |
| `padding` | auto | Space around the content, in pixels. |
| `outDir` | `<outDir>-framed` | Where framed images go. Must differ from `outDir`. |

Right-to-left languages (Arabic, Hebrew, Persian, Urdu, …) get `dir="rtl"`, so captions align and wrap correctly, and landscape layouts are mirrored. Use `\n` in a caption for a line break. A shot can override any key with its own `frame` object, or opt out with `"frame": false`.

## Waiting: networkidle or load

The default `waitUntil` is `networkidle0` (no network requests for 500 ms). It is the safest choice for apps that load their data once, because the data is in by the time the screenshot is taken. Apps that poll, stream or keep a websocket open never go idle, so the page load times out. For those use `"waitUntil": "load"` and say what "ready" looks like with `waitFor` / `waitForText` (or a `waitForText` step); the timeout error suggests this when it happens. `networkidle2` (at most 2 open requests) is a middle ground. The default stays `networkidle0` so existing configs behave as before; the tap-driven example uses `load`.

## Command line

```text
store-shots [config.json] [options]    take the screenshots (default config: store-shots.config.json)
store-shots init [file]                write a starter config

  --base <url>     override "baseUrl"            --only <a,b>   only these shots, by name
  --lang <a,b>     only these languages          --out <dir>    override "outDir"
  --theme <a,b>    only these themes             --list         print the plan (urls, steps, files) and exit
  -h, --help       -v, --version

CHROME_PATH        environment variable: path to Chrome / Chromium / Edge if it isn't found automatically
```

Exit code is `0` on success and `1` on any error, with a message that names the language and shot that failed.

## Recipes

**Expo / React Native Web.** Run `npx expo start --web --port 8081`, then point `baseUrl` at it. Expo Router screens are URLs already. For states that have no route (a selected tab, an open section), add a query parameter your screen reads (`/markets?tab=crypto`); it's a few lines of code and makes the shot repeatable. See `examples/expo-web.config.json`.

**Next.js / React / any web app.** Same idea; `examples/nextjs.config.json` shows `waitUntil: "networkidle2"`, `waitFor` and `fullPage`.

**Apps that need a sign-in.** Set `"profileDir": ".store-shots-profile"`, start your app, then run `store-shots login`: a normal browser window opens on your app with that profile, you sign in by hand and close the window. Every later `store-shots` run reuses that profile, so it starts signed in. No password goes into the config. Add the folder to `.gitignore`, because it holds your session.

**Seed demo data, skip onboarding, pick a theme.** Find the `localStorage` key your app persists to (browser dev tools → Application → Local Storage) and set it:

```json
"localStorage": {
  "*":  { "my-app-settings": { "version": 2, "state": { "theme": "dark", "onboardingDone": true } } },
  "ar": { "my-app-settings": { "version": 2, "state": { "lang": "ar", "theme": "dark", "onboardingDone": true } } }
}
```

Objects are stored as JSON; strings as they are. See `examples/seeded-app.config.json`. Use *real* data for store screenshots wherever you can, since the stores expect screenshots to reflect the actual app.

**Localised screenshots.** List the languages in `languages`. Your app must react to the browser language (`navigator.language`), the `Accept-Language` header, or a language value in `localStorage`; if it only reads a setting, seed that setting per language as above. Right-to-left languages work the same way.

**Dark and light sets.** `"themes": ["light", "dark"]` (see [Themes](#themes)).

**Tap-driven Expo app, signed in, with its own language and theme settings.** Seed the session key the app restores on start and its settings key (AsyncStorage is `localStorage` on web), then tap through with steps in a continuous flow. `examples/expo-tap-driven.config.json` shows the whole thing: languages × themes, `{lang}` / `{theme}` placeholders, steps by `testId`, `label` and `placeholder`, captions per language and a feature graphic. Prefer `accessibilityLabel` / `testID` targets over visible text, because they don't change with the language. Run `store-shots <config> --list` first to check the plan.

**App Store, tablets and other sizes.** `"device": "iphone"` for the App Store's required iPhone size, `"ipad13"` if your app runs on iPad, `"tablet10"` for Android tablets, or a custom `viewport` (`examples/app-store-iphone.config.json`, `examples/tablet.config.json`). To cover both stores, keep one config per store, each with its own `outDir` (and `frame.outDir`, if you set one).

**Hide banners and dev badges.** `"hide": ["#cookie-banner", "nextjs-portal"]`: the first is your own banner's selector, the second is the Next.js dev badge. Everything matching is left out of the layout (`display: none`).

**Recapture one screen or one language.**

```bash
store-shots --only 04-gold --lang ar
```

**Apps that call APIs which block browsers (CORS).** Some public APIs work from a phone but refuse browser requests. `"disableWebSecurity": true` ignores CORS *inside the throwaway browser profile this tool creates*. Use it only against your own dev server and your own app, never to browse the web.

**CI / Docker.** Install Chrome, set `CHROME_PATH`, and add `"browserArgs": ["--no-sandbox"]` if Chrome refuses to start as root.

## Store requirements

The tool warns when a config would produce a size Google Play rejects (each side 320–3840 px, long side at most twice the short side). Play also asks for 2–8 phone screenshots per language and accepts PNG or JPEG.

The App Store presets follow Apple's [screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) as of December 2026: at least one screenshot for the medium Dynamic Island iPhone (`iphone`), and one for the 13" iPad (`ipad13`) if the app runs on iPad. The images have no alpha channel, which Apple requires.

Rules change, so always confirm against the current Play Console and App Store Connect guidance before uploading.

## Programmatic use

```js
import { capture } from 'store-shots';
import { resolveConfig } from 'store-shots/config';

const config = resolveConfig(
  { baseUrl: 'http://localhost:8081', languages: ['en-US', 'ar'], shots: [{ name: '01-home', path: '/' }] },
  { configDir: process.cwd() },
);
const { files, framed, size } = await capture(config, { log: console.log });
```

`resolveConfig` validates and fills in defaults (it throws `ConfigError` with a readable message); `capture` takes the screenshots and returns the lists of raw and framed files. `describePlan(config)`, also exported from `store-shots`, returns the `--list` text.

## Limitations

- It captures your **web** build. Native-only components, fonts and safe-area behaviour can differ from the real app, so review the images before you publish.
- There is no status bar, and the optional frame is a simple generic bezel, not a specific phone model.
- Steps drive the web build with mouse and keyboard events. Gestures such as swipes or long presses aren't steps; add a button, deep link or query parameter for those states.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `No Chrome, Chromium or Edge found` | Install Chrome, or set `CHROME_PATH` to the executable. |
| `Failed to launch the browser process` with Edge | Use Chrome. Edge's launcher can exit early under automation on some Windows setups. |
| `Nothing is answering at …` | Start your app's web build first, and check that `baseUrl` has the right port. |
| Timeout while loading a page | The app keeps polling or holds a websocket open, so it never goes "network idle". Use `"waitUntil": "networkidle2"` (or `"load"`) together with `waitForText`. |
| Blank or half-loaded screenshot | Add `waitForText` / `waitFor` for something that only exists once the data is there, or raise `settleMs`. The first request to a dev server can take long while it bundles; raise `timeoutMs` or open the page once first. |
| Screenshots stay in English | Your app isn't reading the browser language. Seed its language setting with `localStorage` per language. |
| `localStorage` values have no effect | Check the exact storage key and shape in dev tools. Values are written before the page's scripts run, so apps that read them at startup pick them up. |
| Chrome won't start in Docker | Add `"browserArgs": ["--no-sandbox"]`. |
| `no visible element with text "…"` | Check the text in that language (use a per-language value), or switch to `label` / `testId`. Use `--only` and `--lang` to iterate quickly. |
| A step clicks but nothing changes | The app needs longer for its transition: raise `stepDelayMs`, or add a `waitForText` step after the click. |
| Sign-in is lost between shots | Use `"flow": "continuous"`; in the default flow each shot reloads and re-seeds storage. |

## Development

```bash
npm install
npm test                    # config tests always run; the end-to-end tests need Chrome and are skipped without it
node docs/make-images.mjs   # regenerate the README images from the demo app in docs/demo
```

```text
bin/store-shots.mjs   command-line interface
src/config.mjs        validation, defaults and device presets
src/capture.mjs       the capture loop and steps (puppeteer-core)
src/frame.mjs         caption and device-frame layout (rendered by Chrome)
src/browser.mjs       finds Chrome / Chromium / Edge
examples/             ready-to-copy configs
docs/                 logo, README images, and the demo app they are made from
test/                 config tests, and end-to-end tests against local fixture pages (URL-based and tap-driven)
```

## License

MIT, see [LICENSE](LICENSE).
