// A2B Ski Service Worker: App + Pistendaten offline, angesehene Kartenkacheln zwischenspeichern
const VERSION = 'v55';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'nav.js', 'graph.js', 'search.js', 'poi.js', 'terrain.js', 'weather.js', 'basemap.js', 'icons.js', 'i18n.js', 'rec.js', 'bus.js', 'datenschutz.html', 'data/bus.json', 'data/poi.json', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'data/arlberg.json', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const TILE_HOSTS = /(elevation-tiles-prod\/terrarium|tiles\.openfreemap\.org\/(planet\/\d|fonts))/;
const MAX_TILES = 6000;

self.addEventListener('install', e => {
  e.waitUntil(caches.open('shell-' + VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('shell-') && k !== 'shell-' + VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trimTiles(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_TILES) for (const k of keys.slice(0, keys.length - MAX_TILES)) await cache.delete(k);
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/') || url.pathname.endsWith('admin.html')) return; // Server-Daten nie zwischenspeichern
  // Kartenkacheln: erst Cache, sonst Netz (und merken)
  if (TILE_HOSTS.test(url.href)) {
    e.respondWith(caches.open('tiles').then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) { c.put(e.request, r.clone()); if (Math.random() < 0.02) trimTiles(c); }
      return r;
    }));
    return;
  }
  // Eigene Dateien: Netz zuerst (immer aktuell), offline aus dem Cache
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const cl = r.clone(); caches.open('shell-' + VERSION).then(c => c.put(e.request, cl)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
  }
});
