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

There is no test suite, linter, or CI. (The README links a `.gemini/...test_cases.md` doc that does not exist in the repo.) Verification is manual in the browser and the native apps. There is also no `.gitignore` — `node_modules/` and `.DS_Store` files are committed. Don't include `.DS_Store` changes in commits unless asked.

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

`capacitor.config.json` `server.url` is set to `https://ephatachoir.org` — the native shell loads the live site, so web-content changes reach app users through the Netlify deploy, not through the native rebuild. Syncing and rebuilding matter mainly for native config, plugin, or icon/splash changes, and for keeping the bundled fallback copy current.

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

`www/statics/js/pagination.js` exposes `window.setupPagination(items, container, paginationEl, itemsPerPage, renderItem)`. Loaded by pages that need it (performance, life). Renders page controls only when item count exceeds `itemsPerPage` (default 12).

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
      "audio": "/statics/mp4/filename.m4a"
    }]
  }]
}
```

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

`bonmang` (royal blue & gold) is not season-mapped — it is driven only by the campaign override below.

Auto-theme logic: `www/statics/js/index.js` → `applyAutoTheme()` — fetches `weeks.json`, finds the most recent week dated on or before today (compared as local `YYYY-MM-DD` strings, not `new Date()`, which parses as UTC), **skipping `Các Ngày Lễ Khác` entries**, and maps its `season` to a theme. `red` is still selectable manually in Settings.
Manual override stored in localStorage keys: `ephata_theme`, `theme_mode`

Global functions exposed on `window`: `applyTheme(name, save)`, `applyAutoTheme()`, `setThemeMode(mode)`, `updateSettingsUI()`, `openExternalLink(url)`

### Seasonal Campaign Override (`bonmang.js`)

`www/statics/js/bonmang.js` is a date-windowed override that outranks both the auto-theme and each member's saved theme. It is loaded **in `<head>` without `defer`** on all 8 main pages so it stamps `<html>` before first paint — that ordering is load-bearing; deferring it reintroduces a flash of the normal design.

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

## Service Worker Cache

File: `www/service-worker.js`
Cache name: `ephata-cache-${CACHE_VERSION}` — **bump the `CACHE_VERSION` constant** (top of the file; read the current value, don't trust a number written here) whenever cached assets change, to force clients to pick up new files.

Strategy:
- Network-first: HTML pages, JSON data files
- Cache-first: audio (`.m4a`), PDFs, images
- Stale-while-revalidate: CSS, JS, other assets

When adding a new HTML page or static asset, also add it to the `STATIC_SHELL` array in `service-worker.js` so it pre-caches on install.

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

**iOS Safari + PDF iframes**
iOS WebKit cannot scroll inside a PDF `<iframe>` — only the first page renders.
Fix: detect iOS via `navigator.userAgent`, then call `window.location.replace(file)` so Safari's native full-screen PDF viewer handles the file (all pages, scrollable). Applied in `song-detail.html` and `pdf-viewer.html`.

**External links on Capacitor**
`window.open(url, '_blank')` replaces the WKWebView on iOS, trapping the user. Use `window.openExternalLink(url)` (defined in `index.js`) instead — it calls `Capacitor.Plugins.Browser.open` for http URLs and falls back to a programmatic anchor click.

**Audio format**
All audio files are `.m4a` (AAC). The `<source>` tag must use `type="audio/mp4"`.

**Service worker registration path**
Register as `/service-worker.js` (absolute path), not `./service-worker.js` — the relative path causes a crash in the Capacitor web context.

**Push notifications**
The push notification setup in `index.js` is guarded by `window.Capacitor.isNativePlatform()` — it only runs inside the iOS/Android app, never on the web.
