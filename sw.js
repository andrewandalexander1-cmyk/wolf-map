/* Wolf Map service worker: lets the app open offline and keeps recently viewed map tiles. */
const VERSION = 'wolfmap-1.0.2';
const TILES = 'wolfmap-tiles';
const MAX_TILES = 4000;
const SHELL = ['./', './index.html', './app.js', './config.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const LIBS = ['https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js'];
const TILE_HOSTS = ['basemap.nationalmap.gov', 'server.arcgisonline.com', 'tile.opentopomap.org', 'gis.blm.gov', 'carto.nationalmap.gov'];
const LIB_HOSTS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  // Cache each file on its own, so one missing file can't switch off offline mode.
  e.waitUntil(caches.open(VERSION).then(c => Promise.all([
    ...SHELL.map(u => c.add(u).catch(() => {})),
    ...LIBS.map(u => fetch(u, { mode: 'cors' }).then(r => r.ok && c.put(u, r)).catch(() => {})),
  ])));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

let puts = 0;
async function trimTiles() {
  const c = await caches.open(TILES), keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('supabase.co')) return;                 // live data: always network

  if (url.origin === self.location.origin) {                         // the app itself: fresh when online
    e.respondWith(fetch(req).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return r;
    }).catch(() => caches.match(req).then(m => m || caches.match('./index.html'))));
    return;
  }
  if (LIB_HOSTS.includes(url.hostname)) {                            // libraries + fonts: cache first
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(r => {
      if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return r;
    })));
    return;
  }
  if (TILE_HOSTS.some(h => url.hostname.endsWith(h))) {              // map tiles: cache first, keep the newest 4000
    e.respondWith(caches.open(TILES).then(c => c.match(req).then(m => m || fetch(req).then(r => {
      if (r.ok && r.type !== 'opaque') { c.put(req, r.clone()); if (++puts % 100 === 0) trimTiles(); }
      return r;
    }))));
  }
});
