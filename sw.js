// Keeps a copy of the whole game on the device, so it opens with no connection after the first visit.
// The two lines marked "written by" are filled in by tools/make-offline.mjs (npm run build:offline).
// Run it after changing any file; a changed VERSION is what tells the iPad to fetch the new copy.
const VERSION = '29d32f538669'; // written by tools/make-offline.mjs
const FILES = ["css/app.css","data/NOTICE.txt","data/world.json","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","index.html","js/config.js","js/core/audio.js","js/core/fx.js","js/core/globe.js","js/core/rng.js","js/core/scenery.js","js/core/store.js","js/core/three-kit.js","js/core/tour.js","js/core/ui.js","js/games/hoops-sim.js","js/games/hoops-table.js","js/games/hoops-view.js","js/games/hoops.js","js/games/roller-sim.js","js/games/roller.js","js/hub.js","js/main.js","js/vendor/three.min.js","manifest.webmanifest"]; // written by tools/make-offline.mjs
const PREFIX = 'world-tour-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // all or nothing: if one file fails, nothing is kept and the next visit tries again
    await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = req.mode === 'navigate' ? await cache.match('index.html') : await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(req); } catch { return new Response('', { status: 504, statusText: 'No connection' }); }
  })());
});
