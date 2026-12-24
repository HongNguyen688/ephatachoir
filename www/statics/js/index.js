/*====================
   Hamburger menu
====================*/
document.querySelector(".hamburger")?.addEventListener("click", () => {
  document.querySelector(".nav-menu").classList.toggle("active");
});

/*============================
   Theme Management
============================*/
const THEME_META_COLORS = {
  purple: '#6A1B9A',
  green: '#1B5E20',
  red: '#C62828',
  gold_white: '#fdb52a',
  navy: '#1565C0',
  white: '#ffffff',
  christmas_green: '#2e7d32',
  bonmang: '#1a3a7a'
};
const THEME_MAP = {
  'Mùa Vọng': 'purple',
  'Mùa Chay': 'purple',
  'Mùa Giáng Sinh': 'christmas_green',
  'Mùa Phục Sinh': 'christmas_green',
  'Mùa Thường Niên I': 'green',
  'Mùa Thường Niên II': 'green'
};

// A running campaign (see statics/js/bonmang.js) outranks the liturgical
// season while it is active, so the whole choir sees the feast-day look.
function campaignOverride() {
  const c = window.EPHATA_CAMPAIGN;
  return c && c.active && c.force ? c : null;
}

async function applyAutoTheme() {
  const campaign = campaignOverride();
  if (campaign) {
    applyTheme(campaign.theme, false);
    console.log(`Campaign theme active: ${campaign.theme}`);
    return;
  }

  try {
    const response = await fetch('./data/weeks.json', { cache: 'no-cache' });
    const data = await response.json();
    // Compare as local YYYY-MM-DD strings: new Date('YYYY-MM-DD') is UTC
    // midnight, which in California flips the season 8 hours early.
    const today = new Date().toLocaleDateString('en-CA');

    // Find the current or most recent week. "Các Ngày Lễ Khác" entries (feasts,
    // retreats, weekday events) don't set a colour of their own — they keep
    // the colour of the liturgical season they fall in, so skip them here.
    const weeks = (data.weeks || []).filter(
      w => w.date && w.date <= today && w.season !== 'Các Ngày Lễ Khác'
    );
    const currentWeek = weeks.sort((a, b) => b.date.localeCompare(a.date))[0];

    if (currentWeek) {
      let season = currentWeek.season;
      // Advent always ends on Christmas Eve: from 00:00 local time on Dec 24,
      // switch to Christmas every year, even if no Christmas entry has been
      // added in the CMS yet (the next entry is often Holy Family, days later).
      if (season === 'Mùa Vọng' && today >= `${currentWeek.date.slice(0, 4)}-12-24`) {
        season = 'Mùa Giáng Sinh';
      }
      const theme = THEME_MAP[season];
      if (theme) {
        applyTheme(theme, false);
        console.log(`Auto-theme: ${season} (${currentWeek.date}) -> ${theme}`);
      } else {
        console.warn(`No theme mapping for season: ${currentWeek.season}`);
      }
    }
  } catch (e) {
    console.error('Failed to apply auto-theme:', e);
  }
}

function applyTheme(themeName, save = true) {
  if (!themeName) return;
  // Always set the attribute explicitly. The bare :root palette in style.css
  // is Christmas green, so removing the attribute does NOT give purple.
  document.documentElement.setAttribute('data-theme', themeName);
  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor && THEME_META_COLORS[themeName]) {
    metaThemeColor.setAttribute('content', THEME_META_COLORS[themeName]);
  }
  if (save) {
    localStorage.setItem('ephata_theme', themeName);
    localStorage.setItem('theme_mode', 'manual');
  }
  if (window.updateSettingsUI) window.updateSettingsUI();
}

// Initialize Theme
const themeMode = localStorage.getItem('theme_mode') || 'auto';
const savedTheme = localStorage.getItem('ephata_theme');

if (campaignOverride()) {
  // bonmang.js already stamped <html> from the <head>, so nothing repaints
  // here — this only syncs the browser chrome colour and the Settings UI.
  // Saved preferences are left untouched and return when the campaign ends.
  applyTheme(campaignOverride().theme, false);
} else if (themeMode === 'auto') {
  applyAutoTheme();
} else if (savedTheme) {
  applyTheme(savedTheme, false);
}

// If the app stays open past midnight, re-check the season at 00:00 so a
// season change (e.g. Christmas at 00:00 on Dec 24) shows without a reload.
(function scheduleMidnightThemeCheck() {
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  setTimeout(() => {
    if (!campaignOverride() && (localStorage.getItem('theme_mode') || 'auto') === 'auto') {
      applyAutoTheme();
    }
    scheduleMidnightThemeCheck();
  }, nextMidnight - now);
})();

// Make globally available
window.applyTheme = applyTheme;
window.applyAutoTheme = applyAutoTheme;
window.setThemeMode = (mode) => {
  localStorage.setItem('theme_mode', mode);
  if (mode === 'auto') {
    applyAutoTheme();
  } else {
    const savedTheme = localStorage.getItem('ephata_theme') || 'purple';
    applyTheme(savedTheme, false);
  }
  if (window.updateSettingsUI) window.updateSettingsUI();
};

/*=================================
   Lightbox gallery (memory page)
==================================*/
document.querySelectorAll(".gallery-item img").forEach((img) => {
  img.onclick = () => {
    document.getElementById("lightbox").style.display = "flex";
    document.getElementById("lightbox-img").src = img.src;
  };
});
document.querySelector(".close")?.addEventListener("click", () => {
  document.getElementById("lightbox").style.display = "none";
});
document.getElementById("lightbox")?.addEventListener("click", (e) => {
  if (e.target === e.currentTarget) e.currentTarget.style.display = "none";
});

/*============================
   Audio Management (One at a time)
============================*/
// 1. One audio at a time
document.addEventListener('play', (event) => {
  if (event.target.tagName === 'AUDIO') {
    document.querySelectorAll('audio').forEach(audio => {
      if (audio !== event.target) {
        audio.pause();
      }
    });
  }
}, true); // Capture phase required as 'play' doesn't bubble

// 2. Pause when page hidden (switching tabs/going home)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    document.querySelectorAll('audio').forEach(audio => audio.pause());
  }
});

/*=============================
   Sort weeklysongs by date
================================*/
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".sundays-grid").forEach((grid) => {
    const posts = Array.from(grid.querySelectorAll(".post-card"));

    posts.sort((a, b) => {
      return new Date(a.dataset.date) - new Date(b.dataset.date);
    });

    posts.forEach((post) => grid.appendChild(post));
  });
});

// Google Drive API key
async function getFiles(folderId) {
  const url = `https://www.googleapis.com/drive/v3/files?q='${folderId}' in parents&fields=files(id,name,mimeType,webViewLink,webContentLink,thumbnailLink)&key=${API_KEY}`;
  const res = await fetch(url);
  const data = await res.json();
  return (data.files || []).sort((a, b) => b.name.localeCompare(a.name));
}

// Helper to make YouTube thumbnail
function ytThumb(id) {
  return `https://img.youtube.com/vi/${id}/maxresdefault.jpg`;
}

/*============================
   Push Notifications
============================*/

// Push Notifications — only run on native iOS/Android (Capacitor), not on web
if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
  try {
    const { PushNotifications } = window.Capacitor.Plugins;

    PushNotifications.addListener("registration", (token) => {
      console.log("Push token:", token.value);
    });

    PushNotifications.addListener("registrationError", (error) => {
      console.error("Registration error:", error.error);
    });

    PushNotifications.addListener("pushNotificationReceived", (notification) => {
      console.log("Notification received (foreground):", notification);
      alert(`${notification.title || "Ephata Choir"}\n${notification.body}`);
    });

    PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      console.log("Notification tapped:", action.notification);
    });

    document.addEventListener("DOMContentLoaded", async () => {
      try {
        let permStatus = await PushNotifications.checkPermissions();
        console.log("Current permission:", permStatus.receive);

        if (permStatus.receive === "prompt") {
          permStatus = await PushNotifications.requestPermissions();
          console.log("After request:", permStatus.receive);
        }

        if (permStatus.receive !== "granted") {
          console.log("Permission not granted:", permStatus.receive);
          return;
        }

        await PushNotifications.register();
        console.log("Registration requested");
      } catch (e) {
        console.error("Push setup error:", e);
      }
    });
  } catch (e) {
    console.warn("Push Notifications not available:", e);
  }
}

/*============================
   External Link Helper (Mobile Safe)
==============================*/
// The Capacitor bridge, or null on the plain website. iOS injects
// window.Capacitor into the top frame only, so pages shown inside an <iframe>
// (pdf-viewer.html inside song-detail.html) must look it up on the parent.
function getNativeCapacitor() {
  let cap = window.Capacitor;
  try {
    if (!cap && window.top !== window.self) cap = window.top.Capacitor;
  } catch (_) { /* cross-origin parent */ }
  return cap && cap.isNativePlatform && cap.isNativePlatform() ? cap : null;
}
window.getNativeCapacitor = getNativeCapacitor;

function openInNewTab(url) {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.dataset.nativeHandled = '1'; // don't let the global click handler re-intercept
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

window.openExternalLink = async (url) => {
  const abs = new URL(url, window.location.href).href;
  const cap = getNativeCapacitor();
  if (!cap) { openInNewTab(abs); return; } // website: a normal new tab

  // Native app: WKWebView has no tabs, so target=_blank / window.open fail or
  // trap the user. Open http(s) links in the in-app Safari view instead.
  const Browser = cap.Plugins && cap.Plugins.Browser;
  if (Browser && /^https?:/i.test(abs)) {
    try { await Browser.open({ url: abs }); return; }
    catch (err) { console.error('Browser.open failed:', err); }
  }
  alert('Không thể mở liên kết này trên thiết bị.');
};

// In the native app, route every link that would leave the app — target=_blank,
// or http(s) to another site — through openExternalLink. Covers links built at
// runtime and links typed into CMS content. Does nothing on the website.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0) return;
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || a.dataset.nativeHandled) return;
  if (!getNativeCapacitor()) return;
  const href = a.getAttribute('href');
  if (!href || href.startsWith('#') || /^(mailto|tel|sms):/i.test(href)) return;
  const url = new URL(href, window.location.href);
  const external = /^https?:$/.test(url.protocol) && url.origin !== window.location.origin;
  if (a.target === '_blank' || external) {
    e.preventDefault();
    window.openExternalLink(url.href);
  }
}, true);

/*============================
   Service Worker Registration
==============================*/
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js')
      .then(reg => console.log('Service Worker registered with scope:', reg.scope))
      .catch(err => console.error('Service Worker registration failed:', err));

    // Offline pack: whenever we're online, ask the worker to download any PDFs,
    // images and recent audio it doesn't have yet (cheap when nothing is new).
    navigator.serviceWorker.ready.then(reg => {
      if (!reg.active) return;
      if (navigator.onLine) reg.active.postMessage({ type: 'sync-offline-pack' });
      if (document.getElementById('offline-status')) {
        reg.active.postMessage({ type: 'get-offline-status' });
      }
    });

    // Ask the browser not to evict our saved files when storage gets low.
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }
  });

  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'offline-status') renderOfflineStatus(event.data.status);
  });
}

// Settings page: "Dùng Offline" status line.
function renderOfflineStatus(s) {
  const el = document.getElementById('offline-status');
  if (!el || !s) return;
  const when = s.lastSync
    ? new Date(s.lastSync).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
    : '';
  let text;
  if (s.state === 'downloading') {
    const pct = s.total ? Math.floor((s.done / s.total) * 100) : 0;
    text = `⏳ Đang tải để dùng offline… ${s.done}/${s.total} (${pct}%). Xin giữ ứng dụng mở và có mạng.`;
  } else if (s.state === 'ready') {
    text = `✅ Sẵn sàng dùng offline${when ? ` (cập nhật ${when})` : ''}.`;
  } else if (s.state === 'partial') {
    text = `⚠️ Đã tải ${s.done}/${s.total} tệp; ${s.failed} tệp chưa tải được. Mở lại ứng dụng khi có mạng để tải tiếp.`;
  } else {
    text = navigator.onLine
      ? '⏳ Đang chuẩn bị tải để dùng offline…'
      : '📶 Cần kết nối mạng một lần để tải bài hát, PDF và hình ảnh.';
  }
  el.textContent = text;
}

/*============================
   Settings UI Logic
==============================*/
function updateSettingsUI() {
  const manualSection = document.getElementById('manual-theme-section');
  if (!manualSection) return; // Not on settings page

  const mode = localStorage.getItem('theme_mode') || 'auto';
  const theme = localStorage.getItem('ephata_theme');

  // Update Mode Buttons
  document.querySelectorAll('.mode-btn').forEach(btn => btn.classList.remove('active'));
  const activeModeBtn = document.getElementById(`mode-${mode}`);
  if (activeModeBtn) activeModeBtn.classList.add('active');

  // Update Manual Section State
  if (mode === 'auto') {
    manualSection.classList.add('disabled-section');
  } else {
    manualSection.classList.remove('disabled-section');
  }

  // Update Theme Buttons
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.classList.remove('active');
    if (btn.dataset.theme === theme) btn.classList.add('active');
  });
}

// Initial UI sync
document.addEventListener('DOMContentLoaded', updateSettingsUI);
// Export for settings.html
window.updateSettingsUI = updateSettingsUI;


