// Lucky Cats Planner service worker: makes the home-screen app open fast and work offline.
// Bump VERSION whenever this file's caching rules change.
const VERSION = 'lc-v2';
const SHELL = ['/', '/index.html', '/privacy.html', '/terms.html', '/manifest.webmanifest',
  '/favicon.png', '/luckycatslogo.png', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];
// Versioned third-party files the page loads; safe to keep once fetched.
const CDN = /^https:\/\/(www\.gstatic\.com\/firebasejs\/|cdn\.jsdelivr\.net\/npm\/|fonts\.googleapis\.com\/|fonts\.gstatic\.com\/|api\.fontshare\.com\/|cdn\.fontshare\.com\/)/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (same && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/'))) return;  // server job & sign-in pages: always live
  if (!same && !CDN.test(req.url)) return;                // Firebase data/auth go straight to the network

  // Pages: try the network first so updates show up right away; fall back to the saved copy offline.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('/index.html'))));
    return;
  }
  // Everything else (icons, fonts, Firebase SDK): use the saved copy, refresh it in the background.
  e.respondWith(caches.match(req).then(cached => {
    const net = fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => cached);
    return cached || net;
  }));
});
