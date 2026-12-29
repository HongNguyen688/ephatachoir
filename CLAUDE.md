# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Vietnamese Catholic choir website for **CĐ Ephata San Jose**.
Stack: Vanilla HTML5 / CSS3 / ES6 JS — no build step, no framework.
Deployed on Netlify. Wrapped as a native iOS/Android app via Capacitor 8.

---

## Running Locally

```bash
npx serve www
# or
python3 -m http.server 8080 --directory www
```

Open http://localhost:8080. No build step required.

There is no test suite, linter, or CI. (The README links a `.gemini/...test_cases.md` doc that does not exist in the repo.) Verification is manual in the browser and the native apps. There is no root `.gitignore` (only the ones Capacitor generated inside `ios/` and `android/`), so `node_modules/` and `.DS_Store` files are committed. Don't include `.DS_Store` changes in commits unless asked.

The repo directory name has a **trailing space** (`ephatachoir /`) — always quote absolute paths in shell commands.

---

## Deploying

Push to `main` → Netlify auto-deploys the `www/` folder.
Live site: https://ephatachoir.org

---

## Capacitor Mobile Workflow

**After ANY change to `www/` files**, sync before rebuilding the native app:

```bash
npx cap sync ios        # copies www/ → ios/App/App/public/
npx cap sync android    # copies www/ → android/app/src/main/assets/public/
```

Then rebuild in Xcode (`Cmd+R`) or Android Studio.

The root `capacitor.config.json` sets `server.url` to `https://ephatachoir.org`, so a correctly synced app loads the live site and web changes reach it through the Netlify deploy. **But the native projects only see that setting after a sync:** `cap sync` generates `ios/App/App/capacitor.config.json` and `android/app/src/main/assets/capacitor.config.json`, and both are git-ignored. If the generated iOS/Android config lacks `server.url`, the app silently runs the stale copy bundled in `public/` (this happened on iOS in Nov 2026: the app showed May 2026 data and the wrong theme). After changing the root config, run `npx cap sync`, then rebuild and ship a new native build — installed apps keep their old config until updated.

---

## Page Architecture

Each HTML page is self-contained: it contains an inline `<script>` at the bottom of `<body>` that fetches its JSON data source and builds the DOM dynamically. There is no shared page-controller JS — only `index.js` (loaded on every page via `<script src="./statics/js/index.js">`), which handles cross-cutting concerns: theme, audio management, hamburger menu, lightbox, external link helper, service worker registration, and push notifications.

CSS is split by page. `style.css` + `responsive.css` are loaded everywhere. Each page loads its own additional stylesheet:

| Page | Extra CSS |
|------|-----------|
| `weeklysongs.html` | `weeklysong.css` |
| `song-detail.html` | `detailweeklysongs.css` |
| `performance.html` | `performance.css` |
| `life.html` | `life.css` |

### Shared JS Utilities

`www/statics/js/pagination.js` exposes `window.setupPagination(items, container, paginationEl, itemsPerPage, renderItem)`. Used by the four list pages: `weeklysongs`, `thongbao`, `performance`, `life`. Renders page controls only when item count exceeds `itemsPerPage` (default 12).

`www/statics/js/pdf.min.js` + `pdf.worker.min.js` are a bundled copy of PDF.js, used by `pdf-viewer.html` for desktop/Android rendering.

---

## Data Layer

All data lives in `www/data/` as JSON files. No backend.

> The repo root also has a stray `data/weeks.json`, a stray `statics/` folder (~15 MB of old `audio/` and `pdf/`), and `temp.pdf` / `ephata.png` scratch files. None of these are served, and they are out of sync with `www/`. Only edit `www/data/` and `www/statics/`.

| File | Top-level key | Purpose |
|------|---------------|---------|
| `weeks.json` | `weeks[]` | Weekly liturgical songs + PDFs |
| `announcements.json` | `announcements[]` | Announcements/news |
| `performances.json` | `performances[]` | YouTube performance videos |
| `life.json` | `images[]` | Choir memory gallery |

### weeks.json shape
```json
{
  "weeks": [{
    "title": "Chúa Nhật V Phục Sinh",
    "liturgical_year": "A | B | C",
    "season": "Mùa Vọng | Mùa Giáng Sinh | Mùa Thường Niên I | Mùa Chay | Mùa Phục Sinh | Mùa Thường Niên II | Các Ngày Lễ Khác",
    "date": "YYYY-MM-DD",
    "theme": "optional string",
    "full_pdf": "/statics/pdf/filename.pdf",
    "songs": [{
      "part": "Nhập Lễ | Đáp Ca | Phần Khác | Dâng Lễ | Hiệp Lễ | Kết Lễ",
      "song_title": "string",
      "author": "optional string",
      "audio": "optional: /statics/mp4/filename.m4a or a YouTube URL",
      "voices": [{
        "name": "Soprano | Alto | Tenor | Bass | Nữ Cao | … | Bè 1–4",
        "audio": "/statics/mp4/filename.m4a or a YouTube URL"
      }]
    }]
  }]
}
```

`voices` is optional (per-part practice tracks). `song-detail.html` shows a button row when a song has more than one track (`audio` first, labelled "Tổng hợp", then each voice) and swaps a single player in place on click; a song with one track renders exactly as before. The service worker caches voice audio for offline alongside `audio`.

---

## Theme System

Themes are CSS custom properties in `www/statics/css/style.css`.
Applied by setting `data-theme="X"` on `<html>` (`documentElement`).
`applyTheme()` always sets the attribute explicitly, including for `purple`. The bare `:root` palette (no attribute) is Christmas green, so removing the attribute does **not** give purple.

| Season | Theme value |
|--------|-------------|
| Mùa Vọng | `purple` |
| Mùa Chay | `purple` |
| Mùa Giáng Sinh | `christmas_green` |
| Mùa Phục Sinh | `christmas_green` |
| Mùa Thường Niên I / II | `green` |
| Các Ngày Lễ Khác | *(no colour of its own — inherits the season it falls in)* |

`bonmang` (royal blue & gold) is not season-mapped — the campaign override below forces it, and members can also pick it by hand. Settings (`settings.html`) offers these manual themes: `bonmang`, `navy`, `purple`, `gold_white`, `green`, `red`, `christmas_green`, `white`.

Auto-theme logic: `www/statics/js/index.js` → `applyAutoTheme()` — fetches `weeks.json`, finds the most recent week dated on or before today (compared as local `YYYY-MM-DD` strings, not `new Date()`, which parses as UTC), **skipping `Các Ngày Lễ Khác` entries**, and maps its `season` to a theme. **Christmas Eve rule:** if that week is `Mùa Vọng` and today is on or after Dec 24 of that week's year, it is treated as `Mùa Giáng Sinh`. So Christmas colours start at 00:00 local time on Dec 24 every year, even when the CMS has no Christmas entry yet. A timer re-runs `applyAutoTheme()` at each local midnight, so an app left open overnight switches without a reload.
Manual override stored in localStorage keys: `ephata_theme`, `theme_mode`

Global functions exposed on `window`: `applyTheme(name, save)`, `applyAutoTheme()`, `setThemeMode(mode)`, `updateSettingsUI()`, `openExternalLink(url)`, `getNativeCapacitor()`

### Seasonal Campaign Override (`bonmang.js`)

`www/statics/js/bonmang.js` is a date-windowed override that outranks both the auto-theme and each member's saved theme. It is loaded **in `<head>` without `defer`** on all 9 top-level pages (including `pdf-viewer.html`) so it stamps `<html>` before first paint — that ordering is load-bearing; deferring it reintroduces a flash of the normal design.

Edit the single `CAMPAIGN` object at the top of the file to retarget or retire it:

| Field | Meaning |
|---|---|
| `enabled` | Master switch — `false` disables regardless of dates |
| `start` / `end` | Local-time window, start inclusive / end exclusive |
| `force` | `true` = override a member's manually saved theme |

When active it sets `data-theme="bonmang"` **and** adds the class `campaign-bonmang` to `<html>`. The class is what swaps the homepage hero: CSS at the bottom of `style.css` hides `.hero-home .text-container` and reveals `.bonmang-banner`. `index.js` reads `window.EPHATA_CAMPAIGN` via `campaignOverride()` and skips the season lookup while it is active.

Last configured campaign: **Bổn Mạng / 20 Năm Thành Lập, Sept 1–30 2026** (still `enabled: true`, but its date window has passed, so it is dormant), artwork `www/statics/images/bonmang-2026.jpeg`. The artwork reads "2006 – 2026", so it must be replaced — not just re-dated — if reused in a later year. The unoptimized 3.2 MB master is `BonMangCĐ.png` at the repo root; the served JPEG is 322 KB.

All campaign hero rules are scoped to `.hero-home` (the homepage hero only) so other pages keep their normal hero padding. The `.hero-home` padding override needs `!important` because `responsive.css` re-applies hero padding with `!important` in its mobile media query.

---

## Service Worker & Offline Mode

File: `www/service-worker.js`. Goal: a member opens the app online once, then everything except "Lời Ca Tiếng Hát" (YouTube) works offline.

Two caches:
- `ephata-cache-${CACHE_VERSION}`: pages, CSS, JS, JSON data, Google Fonts. Ordinary edits **don't** need a `CACHE_VERSION` bump: these files are network-first and re-synced, so changes reach phones without one. Bump it only to wipe the shell cache (e.g. after changing the cache layout).
- `ephata-media-v1`: PDFs, images, audio. It is deliberately **not** versioned, so phones never re-download the whole pack. Files no longer referenced by the data are pruned on each sync.

Strategy:
- Network-first with a 5 s timeout (falls back to the cache on weak signal): HTML pages, JSON data, CSS, JS. A website change shows on the next online open. Cache keys drop the query string, so `song-detail.html?date=…` is served offline from one entry.
- Cache-first: PDFs, images, audio. Range requests are answered from the cached full file with a 206 slice, because iOS `<audio>` won't play a plain 200 for a range request. A ranged network response (206) can't be cached, so the worker downloads the whole file in the background instead.
- Stale-while-revalidate: Google Fonts only.

**Offline sync** (`doSync`): `index.js` posts `sync-offline-pack` on every page load while online. After a completed sync, the worker skips new syncs for `RESYNC_AFTER_MS` (10 min). Each sync:
1. Fetches the 4 JSON files. If that fails (offline), the sync stops and the cache is left untouched.
2. `refreshShell()`: fetches every page again in full, so the offline copy of a page matches the website even if the member didn't open it. It also follows `.html` links found in the pages (two levels deep), so **a new page linked from the menu or another page is picked up automatically**. Pages not linked from anywhere must be added to `PAGES`. It also checks every CSS/JS file the pages reference with an ETag request (Netlify answers 304 when unchanged).
3. Builds the media list: every `full_pdf`, every announcement/gallery image, every `statics/images/…` path found in the pages and `style.css` (comments too, so keep paths in comments real), and the audio of the newest `OFFLINE_AUDIO_WEEKS` (4) weeks. It downloads missing files 3 at a time and can resume (if iOS stops the worker, the next open continues).
4. Once every 24 h, checks the saved media with ETags, so **a file replaced under the same name is updated too**.

Status goes to `#offline-status` in `settings.html` through `offline-status` messages. `pdf-viewer.html` loads PDFs with `disableRange`/`disableStream` so the first view caches the whole file.

Offline correctness relies on Netlify's `Cache-Control: public,max-age=0,must-revalidate`. With a server that omits it (e.g. `python3 -m http.server`), Chrome's HTTP cache can return stale files even in offline mode, which makes local offline testing misleading.

**iOS requires app-bound domains for service workers in WKWebView:** `ios.limitsNavigationsToAppBoundDomains: true` in `capacitor.config.json`, plus `ephatachoir.org` in `WKAppBoundDomains` in `ios/App/App/Info.plist` (max 10 domains). Without both, the worker never registers in the iOS app and it shows nothing offline. Both are native settings, so they reach phones only through a new App Store build, not a Netlify deploy. App-bound mode also blocks navigation (including iframes) to domains not on the list. Today only YouTube is embedded, and other-origin links go through the Browser plugin, but a new embed from another domain must be added to `WKAppBoundDomains`.

**Android:** Capacitor routes the worker's own requests through `WebViewLocalServer.handleProxyRequest`. It injects the native bridge (`window.Capacitor`) only into requests whose `Accept` header contains `text/html`, so the worker pre-caches pages with `Accept: text/html`. Offline, the proxy only logs the error and returns `null` (no error page is set), so the worker's cache fallback takes over.

---

## CMS (Sveltia/Decap CMS)

Admin panel: https://ephatachoir.org/admin/
Config: `www/admin/config.yml`
Backend: git-gateway (requires Netlify Identity login — commits directly to `main`).
`www/_redirects` rewrites `/admin/*` → `/admin/index.html` so the CMS's client-side routes resolve on Netlify.

**Because the CMS pushes commits to `main` on its own, your local `main` goes stale often.** Always `git pull --rebase origin main` before starting work or pushing; a rejected push almost always means CMS/content commits landed remotely.

Media upload paths:
| Asset type | Stored in | Public URL prefix |
|------------|-----------|-------------------|
| Audio | `www/statics/mp4/` | `/statics/mp4/` |
| PDFs | `www/statics/pdf/` | `/statics/pdf/` |
| Announcement images | `www/statics/images/announcements/` | `/statics/images/announcements/` |
| Gallery images | `www/statics/images/memory/` | `/statics/images/memory/` |

---

## Page Map

| URL | File | Data source |
|-----|------|-------------|
| `/` | `index.html` | `weeks.json` (auto-theme only) |
| `/weeklysongs.html` | `weeklysongs.html` | `weeks.json` |
| `/song-detail.html?date=YYYY-MM-DD` | `song-detail.html` | `weeks.json` |
| `/thongbao.html` | `thongbao.html` | `announcements.json` |
| `/performance.html` | `performance.html` | `performances.json` |
| `/life.html` | `life.html` | `life.json` |
| `/pdf-viewer.html?file=URL` | `pdf-viewer.html` | — |
| `/about.html` | `about.html` | — |
| `/settings.html` | `settings.html` | localStorage |

`www/archives/` contains legacy static HTML pages (hardcoded song lists, no JSON) from before the data-driven system. They are served but not linked from the main nav.

---

## Platform Quirks

**PDFs (`pdf-viewer.html`)**
All platforms render PDFs with the bundled PDF.js into `<canvas>` elements (no native PDF `<iframe>`, no iOS user-agent redirect). `song-detail.html` embeds `pdf-viewer.html` in an `<iframe>`. The viewer has its own zoom (buttons, pinch, double-tap, ctrl+wheel, keys). The floating buttons are hidden on touch screens (`(hover: none) and (pointer: coarse)`: phones and iPads), where double-tap toggles fit-width ↔ 2×; computers keep them, with bottom padding so they never cover the last page and re-renders pages for sharpness; on iOS each page canvas is capped at 4 MP and old canvases are zeroed, because WebKit renders pages blank once the page's total canvas memory exceeds its limit. iOS fires both `gesture*` and `touch*` events for one pinch, so only one of them may drive the zoom.

**External links on Capacitor**
WKWebView has no tabs: `target="_blank"` and `window.open` error or trap the user. `index.js` installs a capture-phase click handler that, **only in the native app**, sends every `target="_blank"` link and every http(s) link to another origin through `window.openExternalLink(url)` → `Capacitor.Plugins.Browser.open` (in-app Safari view). So plain `<a target="_blank">` markup is fine. That includes links built at runtime and links in CMS content. On the website the handler does nothing. iOS injects `window.Capacitor` into the **top frame only**, so code that may run inside an iframe must use `getNativeCapacitor()` (it checks `window.top`), not `window.Capacitor`.

**Audio format**
Most audio files are `.m4a` (AAC), but the CMS also accepts `.mp3`. `song-detail.html` sets the `<source>` type from the extension: `audio/mpeg` for `.mp3`, `audio/mp4` otherwise. iOS Safari trusts that attribute and silently skips a source whose real format doesn't match it (desktop Chrome/Safari sniff and play anyway), so a mislabelled file only fails on iPhone.

**Service worker registration path**
Register as `/service-worker.js` (absolute path), not `./service-worker.js` — the relative path causes a crash in the Capacitor web context.

**Push notifications**
The push notification setup in `index.js` is guarded by `window.Capacitor.isNativePlatform()` — it only runs inside the iOS/Android app, never on the web.
