// A2B Ski Service Worker: App + Pistendaten offline, angesehene Kartenkacheln zwischenspeichern
const VERSION = 'v103';
const SHELL = ['./', 'index.html', 'style.css', 'boot.js', 'app.js', 'nav.js', 'cut.js', 'areas.js', 'graph.js', 'lifts.js', 'search.js', 'poi.js', 'dem.js', 'terrain.js', 'bauten.js', 'weather.js', 'basemap.js', 'icons.js', 'i18n.js', 'rec.js', 'bus.js', 'apres.js', 'sos.js', 'datenschutz.html', 'nutzungsbedingungen.html', 'impressum.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'qr.svg'];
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
  if (url.origin !== self.location.origin) return;
  // Große Dateien (Pisten, Bus, Orte, Gelände, Kartenbibliothek, Bilder): sofort aus dem eigenen Speicher „data“,
  // der bei neuen App-Versionen NICHT gelöscht wird (früher: bei jedem Update 7 MB neu übers Handynetz → langsamer Start).
  // Im Hintergrund kurz nachfragen, ob sich die Datei geändert hat (ETag, meist 304 = nichts zu laden); neue Daten gelten ab dem nächsten Start.
  if (/\/(data\/(arlberg|flachau|(bus|poi|terrain|hang|bauten)(-\w+)*)\.|vendor\/|icon|apple-touch)/.test(url.pathname)) {
    e.respondWith(caches.open('data').then(async c => {
      const key = url.origin + url.pathname, hit = await c.match(key);
      const net = fetch(key, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net;
    }));
    return;
  }
  // Eigener Code: Netz zuerst (immer aktuell); bei schlechtem Netz am Berg nach 3 s den gespeicherten nehmen
  e.respondWith((async () => {
    const cache = await caches.open('shell-' + VERSION);
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    // Cloudflare leitet x.html auf /x um; eine umgeleitete Antwort lehnt der Browser beim Seitenaufruf ab → als normale Antwort ausgeben
    const plain = r => (r && r.redirected ? new Response(r.body, { status: r.status, headers: r.headers }) : r);
    const cached = async () => plain(await caches.match(e.request, { ignoreSearch: true }));
    const slow = new Promise(res => setTimeout(async () => res(await cached()), 3000));
    try {
      const r = await Promise.race([net, slow.then(c => c || net)]);
      return r;
    } catch (err) { return (await cached()) || plain(await caches.match('./')); }
  })());
});
