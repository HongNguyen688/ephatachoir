// CĐ Ephata Service Worker — offline app
// ============================================================
// Goal: a member opens the app online once, and afterwards everything except
// "Lời Ca Tiếng Hát" (YouTube) works offline: pages, data, PDFs, images and
// the audio of the most recent weeks.
//
// Two caches:
//   CACHE_NAME  (versioned)  — page shells, CSS, JS, JSON data, fonts.
//                              Replaced whenever CACHE_VERSION is bumped.
//   MEDIA_CACHE (long-lived) — PDFs, images, audio. Kept across version bumps
//                              so members don't re-download ~50 MB each time;
//                              files no longer referenced are pruned on sync.
//
// The "offline pack" (all PDFs + images + recent audio) is downloaded in the
// background when a page asks for it (index.js → 'sync-offline-pack'). It is
// resumable: files already cached are skipped, so if iOS stops the worker
// half-way, the next app open continues where it left off.

const CACHE_VERSION = 'v20';
const CACHE_NAME = `ephata-cache-${CACHE_VERSION}`;
const MEDIA_CACHE = 'ephata-media-v1';
const STATUS_KEY = '/__offline-status';

// How many of the most recent weeks get their audio downloaded ahead of time.
// (All weeks' audio together is ~1 GB, too much for a phone.) Any other song a
// member plays online is saved too.
const OFFLINE_AUDIO_WEEKS = 4;

const NETWORK_TIMEOUT_MS = 5000; // weak signal: fall back to the saved copy

const DATA_FILES = [
  '/data/weeks.json',
  '/data/announcements.json',
  '/data/life.json',
  '/data/performances.json',
];

const PAGES = [
  '/index.html',
  '/weeklysongs.html',
  '/song-detail.html',
  '/thongbao.html',
  '/performance.html',
  '/life.html',
  '/about.html',
  '/settings.html',
  '/pdf-viewer.html',
];

// Assets to pre-cache on install
const STATIC_SHELL = [
  ...PAGES,
  '/manifest.json',
  '/statics/css/style.css',
  '/statics/css/responsive.css',
  '/statics/css/weeklysong.css',
  '/statics/css/detailweeklysongs.css',
  '/statics/css/performance.css',
  '/statics/css/life.css',
  '/statics/js/index.js',
  '/statics/js/bonmang.js',
  '/statics/js/pagination.js',
  '/statics/js/pdf.min.js',
  '/statics/js/pdf.worker.min.js',
  '/statics/images/logo.png',
  ...DATA_FILES,
];

// Google Fonts are the only cross-origin assets the pages need to look right.
const FONT_ORIGINS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

const MEDIA_RE = /\.(m4a|mp3|pdf|png|jpe?g|webp|gif|svg)$/i;
const AUDIO_RE = /\.(m4a|mp3)$/i;

/* ---------------- install / activate ---------------- */

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(STATIC_SHELL.map((url) =>
        // Bypass the HTTP cache so a new version really gets the new files.
        // Pages are requested with Accept: text/html because the Android app
        // (Capacitor) only injects its native bridge into requests that ask
        // for HTML; a page cached without it would lose window.Capacitor offline.
        fetch(url, {
          cache: 'reload',
          headers: url.endsWith('.html') ? { Accept: 'text/html' } : {},
        }).then((res) => {
          if (!res.ok) throw new Error('Failed ' + url);
          return cache.put(cleanKey(url), res);
        }).catch((e) => console.warn('Pre-cache failed for', url, e))
      ))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names
        .filter((n) => n.startsWith('ephata-') && n !== CACHE_NAME && n !== MEDIA_CACHE)
        .map((n) => caches.delete(n)))
    ).then(() => self.clients.claim())
  );
});

/* ---------------- helpers ---------------- */

// Cache key without query string, so ?date=… / ?file=… / ?t=… don't create
// duplicate entries.
function cleanKey(url) {
  const u = new URL(url, self.location.origin);
  return u.origin === self.location.origin ? u.origin + u.pathname : u.href;
}

function okToStore(res) {
  return !!res && res.status === 200 && !res.redirected;
}

function offlineResponse() {
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// fetch() that also stores a good response under `key`. Returns
// { net, done }: `net` resolves with the response as soon as it arrives,
// `done` once the cache write has finished (pass it to event.waitUntil
// synchronously — waitUntil can't be called after the event has settled).
function fetchAndStore(request, key, cacheName, allowOpaque) {
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  const net = fetch(request).then((res) => {
    if (okToStore(res) || (allowOpaque && res.type === 'opaque')) {
      const copy = res.clone();
      caches.open(cacheName).then((c) => c.put(key, copy)).catch(() => {}).then(resolveDone);
    } else {
      resolveDone();
    }
    return res;
  }, (err) => { resolveDone(); throw err; });
  return { net, done };
}

// Network-first with a timeout; a late network answer still refreshes the cache.
function networkFirst(event, key, fallbackKey) {
  const { net, done } = fetchAndStore(event.request, key, CACHE_NAME);
  event.waitUntil(done);
  const fromCache = () => caches.match(key, { ignoreSearch: true })
    .then((hit) => hit || (fallbackKey ? caches.match(cleanKey(fallbackKey)) : undefined));

  return withTimeout(net, NETWORK_TIMEOUT_MS)
    .catch(() => fromCache().then((hit) => hit || net)) // slow network & nothing saved: keep waiting
    .catch(() => fromCache())
    .then((res) => res || offlineResponse());
}

function staleWhileRevalidate(event, key, allowOpaque) {
  const { net, done } = fetchAndStore(event.request, key, CACHE_NAME, allowOpaque);
  event.waitUntil(done);
  const safeNet = net.catch(() => null);
  return caches.match(key, { ignoreSearch: true }).then((cached) =>
    cached || safeNet.then((res) => res || offlineResponse()));
}

// <audio> on iOS and PDF.js ask for byte ranges. A cached full response must
// be answered with a 206 slice, or Safari refuses to play it.
async function serveRange(request, cached) {
  const range = request.headers.get('range');
  if (!range) return cached;
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) return cached;
  const buf = await cached.arrayBuffer();
  const size = buf.byteLength;
  let start, end;
  if (m[1] === '') { // suffix range: last N bytes
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

// Download a whole media file (no Range header) into the media cache.
const inFlight = new Map();
function saveMedia(key) {
  if (inFlight.has(key)) return inFlight.get(key);
  const p = fetch(key, { cache: 'no-cache' })
    .then(async (res) => {
      if (!okToStore(res)) throw new Error(`HTTP ${res.status} ${key}`);
      const cache = await caches.open(MEDIA_CACHE);
      await cache.put(key, res);
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

async function serveMedia(event, key) {
  const req = event.request;
  const cached = await caches.match(key, { ignoreSearch: true });
  if (cached) return serveRange(req, cached);
  try {
    const res = await fetch(req);
    if (okToStore(res) && !req.headers.has('range')) {
      const copy = res.clone();
      event.waitUntil(caches.open(MEDIA_CACHE).then((c) => c.put(key, copy)).catch(() => {}));
    } else if (res.ok) {
      // A partial (206) answer can't be cached; fetch the whole file in the
      // background so it plays / opens offline next time.
      event.waitUntil(saveMedia(key).catch(() => {}));
    }
    return res;
  } catch (e) {
    return offlineResponse();
  }
}

/* ---------------- fetch ---------------- */

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Fonts: stale-while-revalidate (the no-cors CSS is stored opaque; fine).
  if (FONT_ORIGINS.includes(url.origin)) {
    event.respondWith(staleWhileRevalidate(event, req.url, true));
    return;
  }

  // Everything else cross-origin (YouTube, Netlify Identity…) goes straight
  // to the network: "Lời Ca Tiếng Hát" needs internet by design.
  // The CMS (/admin) and Netlify's own endpoints (/.netlify/git, /.netlify/identity)
  // must never be touched: the CMS reads and saves files through
  // /.netlify/git/github/contents/…/life.json or …/photo.jpg, and answering
  // those from the offline cache breaks saving in the CMS.
  if (url.origin !== self.location.origin ||
      url.pathname.startsWith('/admin') ||
      url.pathname.startsWith('/.netlify/')) return;

  const key = cleanKey(req.url);

  // 1. Pages: network-first; offline, serve the saved page (query ignored).
  // Netlify's "Pretty URLs" rewrites links in the served HTML from
  // ./thongbao.html to /thongbao, so an extensionless path must map to the
  // saved /thongbao.html — otherwise offline it falls back to the homepage.
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/') {
    let path = url.pathname;
    if (path === '/') path = '/index.html';
    else if (!/\.[a-z0-9]+$/i.test(path)) path = path.replace(/\/+$/, '') + '.html';
    event.respondWith(networkFirst(event, cleanKey(path), '/index.html'));
    return;
  }

  // 2. Data: network-first, so online members always see the newest songs.
  if (url.pathname.endsWith('.json')) {
    event.respondWith(networkFirst(event, key));
    return;
  }

  // 3. PDFs, images, audio: cache-first, with byte-range support.
  if (MEDIA_RE.test(url.pathname)) {
    event.respondWith(serveMedia(event, key));
    return;
  }

  // 4. CSS / JS / other: network-first too, so a change on the website shows
  // up on the very next open (no CACHE_VERSION bump needed); offline or on a
  // weak signal, the saved copy is used.
  event.respondWith(networkFirst(event, key));
});

/* ---------------- offline pack ---------------- */

async function readStatus() {
  const res = await caches.match(cleanKey(STATUS_KEY));
  return res ? res.json() : { state: 'none' };
}

async function writeStatus(status) {
  const cache = await caches.open(MEDIA_CACHE);
  await cache.put(cleanKey(STATUS_KEY), new Response(JSON.stringify(status), {
    headers: { 'Content-Type': 'application/json' },
  }));
}

async function broadcast(status) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  clients.forEach((c) => c.postMessage({ type: 'offline-status', status: { ...status } }));
}

// Same-origin cache key for a path from the data files, or null (YouTube…).
function localKey(p) {
  if (!p || typeof p !== 'string') return null;
  if (/^https?:\/\//i.test(p)) {
    const abs = new URL(p);
    return abs.origin === self.location.origin ? cleanKey(abs.href) : null;
  }
  return cleanKey('/' + p.replace(/^\.?\//, ''));
}

// Re-download a cached file only if it changed: Netlify answers 304 when the
// stored ETag still matches, so checking ~100 files costs almost nothing.
async function revalidate(key, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(key);
  const etag = cached && cached.headers.get('etag');
  const res = await fetch(key, { cache: 'no-store', headers: etag ? { 'If-None-Match': etag } : {} });
  if (res.status === 304) return false;
  if (!okToStore(res)) throw new Error(`HTTP ${res.status} ${key}`);
  await cache.put(key, res);
  return true;
}

// Re-fetch a page in full. No conditional request here: on Android,
// Capacitor's proxy turns a 304 into an empty "200" page with its bridge
// injected, which would replace the real page in the cache.
async function refreshPage(key) {
  const res = await fetch(key, { cache: 'no-store', headers: { Accept: 'text/html' } });
  if (!okToStore(res)) return null;
  const text = await res.clone().text();
  if (!/<\/html>/i.test(text)) return null; // empty / truncated: keep the old copy
  await (await caches.open(CACHE_NAME)).put(key, res);
  return text;
}

// Matches ./page.html and, as served by Netlify's Pretty URLs, href='/page'.
const PAGE_LINK_RE = /(?:href|src)\s*=\s*["'`](?:(?:\.?\/)?([\w\-]+)\.html|\/([\w\-]+))(?:[?#][^"'`]*)?["'`]/gi;
const ASSET_LINK_RE = /(?:href|src)\s*=\s*["'](?:\.?\/)?(statics\/(?:css|js)\/[^"'?#\s]+\.(?:css|js))/gi;

// Keep every page, stylesheet and script fresh in the cache, so an edit on
// the website also shows offline. Pages linked from the known pages (e.g. a
// newly added page in the menu) are picked up automatically.
async function refreshShell() {
  const pages = new Set(PAGES.map(cleanKey));
  const assets = new Set(STATIC_SHELL.filter((p) => /\.(css|js)$/.test(p)).map(cleanKey));
  const texts = new Map();

  const scan = (text) => {
    for (const m of text.matchAll(PAGE_LINK_RE)) {
      const name = m[1] || m[2];
      if (name !== 'admin') pages.add(cleanKey('/' + name + '.html'));
    }
    for (const m of text.matchAll(ASSET_LINK_RE)) assets.add(cleanKey('/' + m[1]));
  };
  // Two passes: known pages first, then any new pages they link to.
  for (let pass = 0; pass < 2; pass++) {
    const todo = [...pages].filter((p) => !texts.has(p));
    await Promise.all(todo.map(async (p) => {
      try {
        const text = await refreshPage(p);
        texts.set(p, text);
        if (text) scan(text);
      } catch (e) { texts.set(p, null); }
    }));
  }
  await Promise.all([...assets].map((a) => revalidate(a, CACHE_NAME).catch(() => {})));
  return [...pages];
}

// Fresh copies of the data files (also stored for offline use). Throws when
// offline, which stops the sync before anything in the cache is touched.
async function fetchData() {
  const cache = await caches.open(CACHE_NAME);
  const json = {};
  await Promise.all(DATA_FILES.map(async (f) => {
    const res = await fetch(f, { cache: 'no-store' });
    if (!okToStore(res)) throw new Error('Failed ' + f);
    json[f] = await res.clone().json();
    await cache.put(cleanKey(f), res);
  }));
  return json;
}

// Everything the offline pack should contain, built from the live data.
async function buildPackList(json, pages) {
  const wanted = new Set();    // must be in the pack
  const keepAudio = new Set(); // audio still referenced: keep if already saved
  const add = (p) => { const k = localKey(p); if (k && MEDIA_RE.test(k)) wanted.add(k); };

  const weeks = (json['/data/weeks.json'].weeks || []).filter((w) => w && w.date);
  const recent = new Set([...weeks].sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, OFFLINE_AUDIO_WEEKS));
  for (const w of weeks) {
    add(w.full_pdf);
    for (const s of w.songs || []) {
      // The main file plus every voice part (Soprano/Alto/Tenor/Bass…).
      for (const url of [s.audio, ...(s.voices || []).map((v) => v && v.audio)]) {
        const k = localKey(url);
        if (!k || !AUDIO_RE.test(k)) continue;
        keepAudio.add(k);
        if (recent.has(w)) wanted.add(k);
      }
    }
  }
  for (const a of json['/data/announcements.json'].announcements || []) add(a.image);
  for (const i of json['/data/life.json'].images || []) add(i.image);

  // Images used directly by the pages and stylesheet (About photos, logo…).
  for (const p of [...pages, '/statics/css/style.css']) {
    const res = await caches.match(cleanKey(p));
    if (!res) continue;
    const text = await res.text();
    for (const m of text.matchAll(/statics\/images\/[^"'()\s]+\.(?:png|jpe?g|webp|gif|svg)/gi)) add(m[0]);
  }
  return { wanted, keepAudio };
}

let syncPromise = null;
let liveStatus = null; // progress of the sync running right now
function syncOfflinePack() {
  if (!syncPromise) syncPromise = doSync().finally(() => { syncPromise = null; liveStatus = null; });
  return syncPromise;
}

const RESYNC_AFTER_MS = 10 * 60 * 1000;

async function doSync() {
  const prev = await readStatus();
  // Every page open asks for a sync; once complete, redo it at most every
  // 10 minutes. (Online, pages and data are fetched fresh anyway — this only
  // controls how soon the *offline* copy catches up with the website.)
  if (prev.state === 'ready' && prev.lastSync &&
      Date.now() - Date.parse(prev.lastSync) < RESYNC_AFTER_MS) {
    return prev;
  }
  let list;
  try {
    const json = await fetchData(); // fails when offline → keep the cache as is
    const pages = await refreshShell();
    list = await buildPackList(json, pages);
  } catch (e) {
    return prev; // offline or server error: keep whatever we have
  }
  const { wanted, keepAudio } = list;
  const media = await caches.open(MEDIA_CACHE);

  // Prune files that no week / announcement / gallery entry uses any more.
  const statusKey = cleanKey(STATUS_KEY);
  for (const req of await media.keys()) {
    const k = cleanKey(req.url);
    if (k !== statusKey && !wanted.has(k) && !keepAudio.has(k)) await media.delete(req);
  }

  const missing = [];
  for (const k of wanted) if (!(await caches.match(k))) missing.push(k);

  const status = {
    state: missing.length ? 'downloading' : 'ready',
    total: wanted.size,
    done: wanted.size - missing.length,
    failed: 0,
    lastSync: prev.lastSync || null,
  };
  liveStatus = status;
  await broadcast(status);

  let next = 0;
  const worker = async () => {
    while (next < missing.length) {
      const k = missing[next++];
      try { await saveMedia(k); status.done++; } catch (e) { status.failed++; console.warn('Offline pack:', e); }
      if ((status.done + status.failed) % 5 === 0) broadcast(status);
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  // Once a day, also check saved PDFs / images / audio for a newer version
  // uploaded under the same filename (ETag → usually just a 304 each).
  const DAY = 24 * 60 * 60 * 1000;
  if (!prev.lastMediaCheck || Date.now() - Date.parse(prev.lastMediaCheck) > DAY) {
    const justSaved = new Set(missing);
    const toCheck = [...wanted, ...keepAudio].filter((k) => !justSaved.has(k));
    const saved = [];
    for (const k of new Set(toCheck)) if (await media.match(k)) saved.push(k);
    let n = 0;
    const checker = async () => {
      while (n < saved.length) {
        const k = saved[n++];
        try { await revalidate(k, MEDIA_CACHE); } catch (e) { /* keep the old copy */ }
      }
    };
    await Promise.all([checker(), checker(), checker()]);
    status.lastMediaCheck = new Date().toISOString();
  } else {
    status.lastMediaCheck = prev.lastMediaCheck;
  }

  status.state = status.failed ? 'partial' : 'ready';
  status.lastSync = new Date().toISOString();
  await writeStatus(status);
  liveStatus = null;
  await broadcast(status);
  return status;
}

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'sync-offline-pack') {
    event.waitUntil(syncOfflinePack());
  } else if (type === 'get-offline-status') {
    event.waitUntil((liveStatus ? Promise.resolve({ ...liveStatus }) : readStatus()).then((status) => {
      if (event.source) event.source.postMessage({ type: 'offline-status', status });
    }));
  }
});
