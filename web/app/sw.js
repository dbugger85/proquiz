// The website's service worker (docs/dev/web.md "Installing as an app"): only so phones can install ProQuiz as an
// app. It handles page loads (and the offline page's icon) alone, always from the network, and shows a small "no internet" page when that fails.
// Everything else (scripts, pictures, clips, the game's connection) goes straight to the network, untouched, so a
// deploy is seen at once and nothing of a game is ever cached.
const CACHE = 'proquiz-offline-v1';
const OFFLINE = '/offline';
const ICON = '/icons/icon-192.png'; // the offline page's picture

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([new Request(OFFLINE, { cache: 'reload' }), new Request(ICON, { cache: 'reload' })])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  if (new URL(e.request.url).pathname === ICON) return e.respondWith(fetch(e.request).catch(() => caches.match(ICON).then((r) => r ?? Response.error())));
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE).then((r) => r ?? Response.error())));
});
