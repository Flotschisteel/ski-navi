'use strict';
// A2B Ski – Oberfläche im Stil einer Karten-App
const ROUTE_COL = { line: '#19e65f', edge: '#05401b', walk: '#0a9a45' }; // Routenlinie, Rand, Fußweg-Punkte
const COLORS = ['#2ecc71', '#1e6ff0', '#e0281e', '#111111', '#f1c40f'];
const DIFF_TXT = ['Anfänger', 'blau', 'rot', 'schwarz', 'Skiroute'];
const NEAR_NET_M = 3000; // Standort zählt als „im Skigebiet“, wenn so nah am Netz

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let G = null, INDEX = [];
let me = null;            // [lon, lat] aktueller Standort
let meFix = { acc: null, t: 0 }; // Genauigkeit (m) und Zeitpunkt dazu
let follow = false;
const state = {
  mode: 'browse',         // browse | place | dir | pick
  place: null,            // ausgewählter Ort {name, sub, coord, icon}
  from: null,             // null = Mein Standort, sonst Ort
  to: null,
  pick: null,             // 'from' | 'to' während der Suche nach Start/Ziel
  pickOnMap: null,
  alts: [], sel: 0
};

// ---------- Karte ----------
// Ohne WebGL (z. B. Stromsparmodus, Blockierungsmodus, manche In-App-Browser) kann MapLibre keine Karte zeichnen.
// Die Meldung dazu zeigt boot.js; hier nur einmal zählen statt lauter Folgefehler („map is not defined“).
function noWebGl() {
  if (typeof maplibregl === 'undefined') return; // Kartenbibliothek nicht geladen = anderer Fehler
  USE.x('err', 'Kein WebGL – Karte kann nicht angezeigt werden');
  window.A2B_NOGL = true;
}
const map = (() => {
  try {
    return new maplibregl.Map({
      container: 'map',
      style: BASEMAP_STYLE,
      center: AREA.center, zoom: 11.3, pitch: 55, bearing: -15, maxPitch: 80,
      attributionControl: { compact: true }
    });
  } catch (e) { noWebGl(); throw e; }
})();
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
map.on('styleimagemissing', e => { if (e.id === 'peak' && !map.hasImage('peak')) addPeakIcon(map); });
// Marker kleben sonst an alter Geländehöhe, wenn DEM-Kacheln nach der Bewegung nachladen
const MARKERS = new Set();
{ const P = maplibregl.Marker.prototype, add = P.addTo, rem = P.remove;
  P.addTo = function (m) {
    if (!this._lngLat) { this._waitMap = m; return this; } // noch keine gültige Position (NaN abgefangen) → erst beim ersten gültigen setLngLat zeigen
    const r = add.call(this, m); MARKERS.add(this); return r; }; // addTo ruft intern remove() auf → erst danach merken
  P.remove = function () { MARKERS.delete(this); return rem.call(this); }; }
// Schutz gegen ungültige Koordinaten (NaN, z. B. kurz nach GPS-Start oder bei Route mit nur einem Punkt):
// MapLibre wirft sonst „Invalid LngLat object (NaN, NaN)“ und hängt danach mit „Attempting to run(), but is already
// running“ fest (Karte friert ein). Ungültige Werte werden ignoriert und nur einmal mit Aufrufstelle gezählt.
const okLL = c => { if (!c) return false; const a = Array.isArray(c) ? c : [c.lng != null ? c.lng : c.lon, c.lat]; return isFinite(a[0]) && isFinite(a[1]); };
function badLL(what) {
  // Stapel: badLL → Schutz-Hülle → Aufrufer; gezählt wird die Stelle des Aufrufers
  const fr = String(new Error().stack || '').split('\n').filter(l => /\/(app|nav|sos|apres|poi|bus|search|weather|rec)\.js/.test(l) && !/badLL/.test(l));
  const at = (fr[1] || '').match(/([a-z]+\.js):(\d+)/);
  if (typeof USE !== 'undefined') USE.x('err', 'Ungültige Koordinate abgefangen (' + what + (at ? ' @' + at[1] + ':' + at[2] : '') + ')');
}
{ for (const C of [maplibregl.Marker, maplibregl.Popup]) {
    const P = C.prototype, set = P.setLngLat;
    P.setLngLat = function (c) {
      if (!okLL(c)) { badLL(C === maplibregl.Popup ? 'Popup' : 'Marker'); return this; }
      const r = set.call(this, c);
      if (this._waitMap) { const m = this._waitMap; this._waitMap = null; this.addTo(m); }
      return r;
    };
  }
  const P = maplibregl.Map.prototype, num = v => v == null || isFinite(v);
  for (const f of ['jumpTo', 'easeTo', 'flyTo']) {
    const orig = P[f];
    P[f] = function (o, e) {
      if (o && ((o.center != null && !okLL(o.center)) || !num(o.zoom) || !num(o.bearing) || !num(o.pitch))) {
        badLL('Kamera ' + f); o = Object.assign({}, o);
        if (o.center != null && !okLL(o.center)) delete o.center;
        for (const k of ['zoom', 'bearing', 'pitch']) if (!num(o[k])) delete o[k];
      }
      return orig.call(this, o, e);
    };
  }
  // Falls trotzdem ein Fehler in einem Kartenbild auftritt: Warteschlange wieder freigeben, sonst bleibt die Karte stehen
  const q = map._renderTaskQueue;
  if (q && typeof q.run === 'function') { const run = q.run.bind(q); q.run = t => { try { return run(t); } catch (e) { q._currentlyRunning = false; throw e; } }; }
}
let mkT = 0;
const refreshMarkers = () => { clearTimeout(mkT); mkT = setTimeout(() => MARKERS.forEach(m => { try { m.setLngLat(m.getLngLat()); } catch (e) {} }), 60); };
map.on('idle', refreshMarkers);
map.on('sourcedata', e => { if (e.sourceId === 'dem' && e.tile) refreshMarkers(); });

let is3d = true;
function set3d(on) {
  is3d = on;
  const cam = !document.body.classList.contains('navigating'); // in der Navigation führt nav.js die Kamera
  if (on) { map.setTerrain({ source: 'dem', exaggeration: 1.3 }); if (cam) map.easeTo({ pitch: 55, duration: 600 }); }
  else { map.setTerrain(null); if (cam) map.easeTo({ pitch: 0, bearing: 0, duration: 600 }); }
  $('btn3d').textContent = on ? '2D' : '3D';
  Bauten.show();
  liftGround(); stackLayers();
}
// Nur der eigene Tipp auf 2D/3D wird gemerkt. Früher speicherte auch der Netz-Notbehelf unten „2D“ → Karte blieb nach einem
// Funkloch bei jedem Start flach (Flo 23.12.). Neuer Schlüssel, damit so entstandene alte Werte nicht mehr gelten.
const KEY3D = 'skinavi.3dwahl';
$('btn3d').onclick = () => { demOff = false; set3d(!is3d); localStorage.setItem(KEY3D, is3d ? '1' : '0'); USE.x('feat', is3d ? '3D an' : '3D aus'); };
// MapLibre 4: nach abgebrochenen Kamerafahrten bleibt die Geländehöhe manchmal eingefroren → Kamera im Berg, Karte weiß
// Kamera nie im Berg (Flo 26.12.: „in 3D tief gedreht ist man im Berg und sie hängt“): beim Kippen/Drehen/Zoomen von Hand
// die Neigung so weit zurücknehmen, dass die Kamera mind. 120 m über dem Gelände unter ihr bleibt. Navigation hat ihre eigene Kamera.
let camGuard = false;
map.on('move', e => {
  if (camGuard || !e.originalEvent || !is3d || !map.terrain || (typeof Nav !== 'undefined' && Nav.active)) return;
  const tr = map.transform;
  for (let k = 0; k < 6; k++) {
    const cp = tr.getCameraPosition(), ground = map.terrain.getElevationForLngLatZoom(cp.lngLat, tr.zoom);
    if (!isFinite(cp.altitude) || !isFinite(ground) || cp.altitude >= ground + 120 || map.getPitch() <= 20) break;
    camGuard = true; try { map.jumpTo({ pitch: Math.max(20, map.getPitch() - 4) }); } finally { camGuard = false; }
  }
});
map.on('moveend', () => { setTimeout(() => { if (map._elevationFreeze && !map.isMoving() && !(typeof Cut !== 'undefined' && Cut.riding)) { map._elevationFreeze = false; map.triggerRepaint(); } }, 50); });
// Höhendaten gar nicht erreichbar (z. B. kein Netz): vorübergehend 2D, damit die Karte sichtbar bleibt, und von selbst zurück auf 3D,
// sobald wieder eine Höhenkachel kommt. Einzelne Aussetzer (schwacher Empfang, abgebrochene Kacheln) schalten 3D nicht ab.
let demErrors = 0, demOk = false, demOff = false, demT = 0;
map.on('sourcedata', e => { if (e.sourceId === 'dem' && e.tile && e.tile.state === 'loaded') { demOk = true; demErrors = 0; } });
map.on('error', e => {
  if (e.sourceId !== 'dem' || !is3d || demOk || ++demErrors < 3 || demAsk) return;
  // wackeliges Netz: erst nachfragen, ob wirklich gar nichts kommt (2 Versuche), sonst klappt die Karte unnötig um
  demAsk = true; demProbe().then(ok => ok || demProbe()).then(ok => { demAsk = false; demErrors = 0; if (ok || demOk || !is3d) return; demOff = true; set3d(false); toast('3D-Gelände lädt nicht, zeige kurz 2D'); demRetry(); });
});
let demAsk = false;
const demProbe = () => {
  const n = 2 ** 10, la = AREA.center[1] * Math.PI / 180;
  const x = Math.floor((AREA.center[0] + 180) / 360 * n), y = Math.floor((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n);
  return fetch(DEM_URL.replace('{z}', 10).replace('{x}', x).replace('{y}', y)).then(r => r.ok, () => false);
};
function demRetry() {
  clearTimeout(demT);
  demT = setTimeout(async () => {
    if (!demOff) return;
    const ok = await demProbe();
    if (!demOff) return;
    if (ok) { demOff = false; demErrors = 0; set3d(true); } else demRetry();
  }, 5000);
}
addEventListener('online', () => { if (demOff) demRetry(); });

// Ebenenfolge für 3D: erst alles, was auf dem Gelände liegt (Flächen, Linien, Bilder), dann alles Stehende (Häuser, Seile, Schilder).
// Jeder Wechsel dazwischen lässt MapLibre das ganze Gelände noch einmal zeichnen und braucht je Kachel eine weitere 1024er-Textur; bei
// 3 Durchgängen reichte der Texturspeicher (30) nicht und alles wurde in jedem Bild neu gemalt. In 2D liegt die Route über den Seilen.
const LIES = /^(background|fill|line|raster|hillshade)$/, ROUTE_LAYERS = ['alts-case', 'alts', 'alts-hit', 'route-walk', 'route-casing', 'route'];
function stackLayers() {
  if (!map.getLayer('route') || !map.getLayer('lift-labels')) return;
  const o = map.style._order, lies = id => LIES.test(map.style._layers[id].type);
  if (is3d) { const top = o.find(id => !lies(id)); if (top) o.slice(o.indexOf(top)).filter(lies).forEach(id => map.moveLayer(id, top)); }
  else if (o.indexOf('route') < o.indexOf('lift-cables')) ROUTE_LAYERS.forEach(id => map.getLayer(id) && map.moveLayer(id, 'lift-labels'));
}

async function loadData() {
  const r = await fetch(AREA.files.ski);
  if (!r.ok) throw new Error('Daten ' + r.status);
  const txt = await r.text();
  let h = txt.length; for (let i = 0; i < txt.length; i += 61) h = (h * 31 + txt.charCodeAt(i)) | 0; // Fingerabdruck der Pistendaten
  return { osm: JSON.parse(txt), fp: [txt.length, h] };
}
// Routennetz: die teure Lücken-Suche (Fußwege zwischen Pisten/Liften, am Handy ~1 s) ist vorab gerechnet: tools/graphpack.js → data/<gebiet>.pack.
// Der Graph ist identisch. Passt die Datei nicht zu den Pistendaten (Fingerabdruck, GRAPH_VER), rechnet buildGraph selbst.
const PACK_P = fetch(AREA.files.ski.replace('.json', '.pack')).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
function readPack(buf, fp) {
  if (!buf || buf.byteLength < 20) return null;
  const [v, n, m, len, h] = new Int32Array(buf, 0, 5), u = new Uint8Array(buf, 20); if (len !== fp[0] || h !== fp[1]) return null;
  const a = new Int32Array(m), b = new Int32Array(m); let p = 0, last = 0;
  const num = () => { let x = 0, s = 0, c; do { c = u[p++]; x |= (c & 127) << s; s += 7; } while (c > 127); return x & 1 ? -(x + 1) / 2 : x / 2; };
  for (let k = 0; k < m; k++) { a[k] = last += num(); b[k] = last + num(); }
  return p === u.length ? { v, n, a, b } : null;
}
if (window.caches) caches.delete('graphpack').catch(() => {}); // alter Zwischenspeicher bis v103
// Pistendaten sofort laden und den Routen-Graphen bauen – parallel zur Karte, nicht erst nach deren „load“
// (das kommt erst, wenn alle Kacheln der ersten Ansicht da sind: am Handy oft Sekunden später)
const DATA_P = loadData().then(async ({ osm, fp }) => {
  const segs = SkiGraph.extractSegments(osm), pack = readPack(await PACK_P, fp);
  const g = SkiGraph.buildGraph(segs, pack); g.LIFT_NAMES = SkiGraph.LIFT_NAMES;
  return { segs, g };
});
DATA_P.catch(() => {});
const POI_P = Promise.all([fetch(AREA.files.poi).then(r => r.json()), Apres.load().catch(() => null)]).then(([list, ap]) => ap ? Apres.tag(list, ap) : list);
POI_P.catch(() => {});
BUS.load().catch(() => {});

function pisteBadges() {
  const r = 2, w = 24 * r, h = 18 * r, rad = 6 * r;
  ['alt', 0, 1, 2, 3, 4].forEach(d => {
    if (map.hasImage('pb-' + d)) return;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.beginPath(); g.roundRect ? g.roundRect(r, r, w - 2 * r, h - 2 * r, rad) : g.rect(r, r, w - 2 * r, h - 2 * r);
    g.fillStyle = d === 'alt' ? '#ffffff' : d === 1 ? '#1e6ff0' : COLORS[d]; g.fill(); g.lineWidth = 1.6 * r; g.strokeStyle = d === 'alt' ? '#9aa7b4' : '#fff'; g.stroke();
    map.addImage('pb-' + d, g.getImageData(0, 0, w, h), { pixelRatio: r, stretchX: [[rad + r, w - rad - r]], stretchY: [[rad + r, h - rad - r]], content: [rad, r * 2, w - rad, h - r * 2] });
  });
}
function toGeoJSON(segs) {
  const features = [];
  segs.forEach((s, i) => {
    const props = { i, kind: s.kind, diff: s.diff ?? -1, name: s.name || '', ref: s.kind !== 'lift' ? (s.ref || '').split('/')[0] : '', area: !!s.area };
    // Pistenflächen als Fläche, alles andere als Linie
    features.push({ type: 'Feature', id: i, properties: props, geometry: s.area ? { type: 'Polygon', coordinates: [s.coords] } : { type: 'LineString', coordinates: s.coords } });
    if (s.kind === 'lift') {
      features.push({ type: 'Feature', properties: { i, kind: 'station' }, geometry: { type: 'Point', coordinates: s.coords[0] } });
      features.push({ type: 'Feature', properties: { i, kind: 'station' }, geometry: { type: 'Point', coordinates: s.coords[s.coords.length - 1] } });
    }
  });
  return { type: 'FeatureCollection', features };
}
const EMPTY = { type: 'FeatureCollection', features: [] };

// Eigene Ebenen schon einbauen, sobald der Kartenstil da ist („style.load“) – nicht erst, wenn alle Kacheln
// der Startansicht geladen sind („load“, am Handy oft Sekunden später). Was zuerst kommt, gewinnt.
let appInit = false;
const onMapReady = fn => { const go = () => { if (appInit) return; appInit = true; fn(); }; map.once('style.load', go); map.once('load', go); if (map.isStyleLoaded && map.isStyleLoaded()) go(); };
onMapReady(async () => {
  set3d(localStorage.getItem(KEY3D) !== '0');
  let segs;
  try { const d = await DATA_P; segs = d.segs; G = d.g; } catch (e) { $('splash').classList.add('done'); toast('Daten konnten nicht geladen werden: ' + e.message); return; }
  INDEX = SkiSearch.buildIndex(G);
  POI_P.then(list => {
    SkiPOI.addToMap(map, list, c => G.near(c, 400).length > 0); // Hütten nur im Skigebiet (≤ 400 m von Piste/Lift)
    SkiPOI.indexItems().forEach(it => { it.n = SkiSearch.norm(it.name); INDEX.push(it); });
  }).catch(() => {});

  BUS.load().then(busLayer).catch(() => {});

  map.addSource('ski', { type: 'geojson', data: toGeoJSON(segs) });
  const pisteColor = ['match', ['get', 'diff'], 0, COLORS[0], 1, COLORS[1], 2, COLORS[2], 3, COLORS[3], 4, COLORS[4], '#888'];
  map.addLayer({ id: 'piste-areas', type: 'fill', source: 'ski', filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': pisteColor, 'fill-opacity': 0.18 } });
  map.addLayer({ id: 'pistes-case', type: 'line', source: 'ski', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'kind'], 'lift']],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.3, 13, 4, 16, 7.6], 'line-opacity': 0.85 } });
  map.addLayer({ id: 'pistes', type: 'line', source: 'ski', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'kind'], 'lift']],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': pisteColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.3, 13, 2.4, 16, 4.9], 'line-opacity': 0.95 } });
  map.addLayer({ id: 'skiroutes', type: 'line', source: 'ski', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'kind'], 'lift'], ['==', ['get', 'diff'], 4]],
    paint: { 'line-color': '#111', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.75, 13, 1.2, 16, 2.3], 'line-dasharray': [2, 2] } });
  map.addLayer({ id: 'lifts-case', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 13, 5.6, 16, 7.8], 'line-opacity': 0.9 } });
  map.addLayer({ id: 'lifts', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    paint: { 'line-color': '#2e3640', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 13, 2.4, 16, 3.6], 'line-opacity': 1 } });
  // Lifte schweben in 3D über dem Gelände: Seil + Stützen als dünne Extrusionen
  map.addSource('cables', { type: 'geojson', data: liftCables(segs) });
  buildCables3d(segs).catch(() => {});
  map.addLayer(CableLayer);
  liftGround();
  map.addLayer({ id: 'lift-pylons', type: 'fill-extrusion', source: 'cables', minzoom: 12.5, filter: ['==', ['get', 't'], 'p'],
    paint: { 'fill-extrusion-color': '#78909c', 'fill-extrusion-base': 0, 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.95 } });
  map.addLayer({ id: 'stations', type: 'circle', source: 'ski', filter: ['==', ['get', 'kind'], 'station'], minzoom: 12,
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3.2, 16, 6], 'circle-color': '#fff', 'circle-stroke-color': '#3c4043', 'circle-stroke-width': 2 } });
  setTimeout(() => Bauten.init(map, AREA.files.bauten).catch(() => {}), 1200); // nach Pisten und Liften, bremst den Start nicht
  map.addLayer({ id: 'lift-names', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'], minzoom: 12.5,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 11, 16, 13.5], 'text-font': FONT.b, 'text-letter-spacing': 0.02 },
    paint: { 'text-color': '#1f2a33', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
  // Pistennummer wie auf dem Pistenplan: farbiges Schild direkt auf der Linie, Name erst ganz nah
  pisteBadges();
  map.addLayer({ id: 'piste-refs', type: 'symbol', source: 'ski', filter: ['all', ['!=', ['get', 'kind'], 'lift'], ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'ref'], '']], minzoom: 12.3,
    layout: { 'symbol-placement': 'line', 'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 12.3, 260, 16, 420], 'text-field': ['get', 'ref'], 'text-size': ['interpolate', ['linear'], ['zoom'], 12.3, 10.5, 16, 13], 'text-font': FONT.b,
      'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport', 'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport',
      'icon-image': ['concat', 'pb-', ['to-string', ['get', 'diff']]], 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 5, 2, 5], 'text-padding': 6, 'symbol-sort-key': ['-', 0, ['get', 'diff']] },
    paint: { 'text-color': ['case', ['==', ['get', 'diff'], 4], '#1f2a33', '#ffffff'] } });
  map.addLayer({ id: 'piste-names', type: 'symbol', source: 'ski', filter: ['all', ['==', ['get', 'kind'], 'piste'], ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'name'], '']], minzoom: 15,
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 500, 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': FONT.b, 'text-offset': [0, 1.1] },
    paint: { 'text-color': pisteColor, 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });

  map.addSource('alts', { type: 'geojson', data: EMPTY });
  map.addSource('route', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'alts-case', type: 'line', source: 'alts', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#5f6b7a', 'line-width': 8, 'line-opacity': 0.55 } });
  map.addLayer({ id: 'alts', type: 'line', source: 'alts', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#b8c4d2', 'line-width': 5, 'line-opacity': 0.95 } });
  map.addLayer({ id: 'alts-hit', type: 'line', source: 'alts', paint: { 'line-color': '#000', 'line-width': 26, 'line-opacity': 0.001 } });
  // Route durchgehend leuchtgrün mit dunklem Rand: hebt sich von blauen, roten und schwarzen Pisten und den lila Buslinien ab (Flo 23.12.). Schwierigkeit zeigen die Nummernschilder
  map.addLayer({ id: 'route-walk', type: 'line', source: 'route', filter: ['==', ['get', 'walk'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ROUTE_COL.walk, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 16, 8], 'line-dasharray': [0, 1.7] } });
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', filter: ['!=', ['get', 'walk'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['get', 'bus'], ROUTE_COL.line, ROUTE_COL.edge], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 8, 16, 15], 'line-opacity': ['case', ['get', 'lift'], 0.22, 1] } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', filter: ['!=', ['get', 'walk'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['get', 'bus'], 3.5, 5], 16, ['case', ['get', 'bus'], 7, 10]], 'line-opacity': ['case', ['get', 'lift'], 0, 1] } });
  map.addLayer({ id: 'alts-lbl', type: 'symbol', source: 'alts', layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 't'], 'text-font': FONT.b, 'text-size': 13,
      'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport', 'icon-image': 'pb-alt', 'icon-text-fit': 'both', 'icon-text-fit-padding': [4, 8, 4, 8], 'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' },
    paint: { 'text-color': '#3c4043' } });
  map.addLayer(LiftLabels, 'alts-lbl'); liftNames();
  map.addLayer({ id: 'route-refs', type: 'symbol', source: 'route', filter: ['all', ['has', 'ref'], ['!=', ['get', 'ref'], '']],
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-field': ['get', 'ref'], 'text-size': 13, 'text-font': FONT.b, 'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport',
      'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport', 'icon-image': ['concat', 'pb-', ['to-string', ['get', 'diff']]], 'icon-text-fit': 'both', 'icon-text-fit-padding': [3, 6, 3, 6], 'icon-allow-overlap': false },
    paint: { 'text-color': ['case', ['==', ['get', 'diff'], 4], '#1f2a33', '#ffffff'] } });

  const bb = new maplibregl.LngLatBounds();
  segs.forEach(s => { if (s.kind === 'lift') s.coords.forEach(c => bb.extend(c)); });
  if (bb.isEmpty()) bb.extend(AREA.box.slice(0, 2)).extend(AREA.box.slice(2)); // nie leer einpassen (Safari-Fehler „this._sw.lng“)
  // Erst von oben einpassen, dann kippen (gekippt eingepasst wäre zu weit weg)
  map.jumpTo({ pitch: 0, bearing: 0 });
  map.fitBounds(bb, { padding: 20, duration: 0 });
  if (is3d) map.jumpTo({ pitch: 50, bearing: -15, zoom: map.getZoom() + 0.9 });
  // Beschriftungen (Orte, Gipfel) über Pisten und Lifte legen
  LABEL_LAYERS.forEach(id => map.getLayer(id) && map.moveLayer(id));
  stackLayers(); map.on('styledata', stackLayers);
  map.once('idle', () => $('splash').classList.add('done')); setTimeout(() => $('splash').classList.add('done'), 2500); // nicht ewig auf die letzte Kachel warten
  LiftLive.start(G, liftLiveMap, liftChip); liftChip();
  geoInit(); afterAreaSwitch();
  // Erster Start: Testversion-Hinweis sofort nach dem Startbild, Mitmach-Frage später; nicht über ein offenes Blatt legen
  // Erster Start: EIN Blatt (Sprache, Testversion, Mitmachen) und EIN Knopf, der Standort + Kompass gleich mit anfragt (Flo 21.12.: „alles mit einmal“)
  if (gate.on) { const first = () => $('splash').classList.contains('done') ? askTerms() : setTimeout(first, 100); first(); }
  else if (firstRun()) { let n = 0; const first = () => { if ($('splash').classList.contains('done') && $('sheet').classList.contains('hidden')) { if (firstRun()) askTerms(); } else if (++n < 40) setTimeout(first, 800); }; setTimeout(first, 400); }
  SkiTerrain.loadAvalanche().then(ok => {
    if (!ok) return;
    updateAvBtn();
  }).catch(() => {});
  // Start: Hangneigung dezent oder aus (gemerkt). Gefahr + Auslauf nie von selbst, nur wenn man sie einschaltet (Flo 27.12.)
  if (localStorage.getItem('skinavi.ov') !== 'off') SkiTerrain.load().then(() => { if (!SkiTerrain.shown) { SkiTerrain.overlay(map, 'slope-subtle'); Bauten.tint(); syncLegend(); } }).catch(() => {});
  // Neuer Lawinenbericht (17 Uhr) oder Nachmittagsstufe: Karte neu färben, auch wenn die App offen bleibt
  const avSig = () => (SkiTerrain.bulletins || []).map(b => b.bulletinID + (b.validTime || {}).endTime).join() + (new Date().getHours() >= 12) + SkiTerrain.windAt;
  let avLast = null; const avTick = () => { if (document.hidden) return; Promise.all([SkiTerrain.loadAvalanche(), SkiTerrain.shown === 'risk' ? SkiTerrain.loadWind() : 0]).then(([ok]) => { if (!ok) return; const n = avSig(); if (avLast !== null && n !== avLast) { updateAvBtn(); if (SkiTerrain.shown === 'risk' && !(typeof Nav !== 'undefined' && Nav.active)) SkiTerrain.overlay(map, 'risk'); else if (SkiTerrain.shown === 'risk') return; } avLast = n; }).catch(() => {}); };
  avTick(); setInterval(avTick, 10 * 60e3); document.addEventListener('visibilitychange', avTick);
  refreshWx(); setInterval(refreshWx, 15 * 60e3);
  // Höhenmodell früh im Hintergrund laden: dann ist die Bus-Option gleich beim ersten Routen-Ergebnis dabei
  map.once('idle', () => (window.requestIdleCallback || setTimeout)(() => {
    SkiTerrain.load().catch(() => {});
    // Einmal-Vorarbeit der Routensuche jetzt erledigen (Netz-Komponenten, A*-Faktor, Rückwärts-Kanten), nicht beim ersten Tippen
    try { SkiGraph.nearestNode(G, G.nodes[0], 50); SkiGraph.route(G, 0, 1, 3); SkiGraph.costsTo(G, 0, 0); } catch (e) {}
  }, { timeout: 3000 }));
  // Quellenangabe 5 s zeigen, dann einklappen (OSMF-Leitlinie; Platz am Handy)
  setTimeout(() => document.querySelectorAll('.maplibregl-ctrl-attrib').forEach(el => el.classList.remove('maplibregl-compact-show')), 5000);
});

// ---------- Skifahrer-Symbol (eigener Standort + Navigation) ----------
function skierEl(cls) {
  const el = document.createElement('div'); el.className = 'skier ' + (cls || '');
  el.innerHTML = `<svg class="cone" viewBox="0 0 64 64" overflow="visible"><defs><linearGradient id="cg_${cls}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#1a73e8" stop-opacity=".5"/><stop offset="1" stop-color="#1a73e8" stop-opacity="0"/></linearGradient></defs><path d="M32 32 L10 -34 Q32 -42 54 -34 Z" fill="url(#cg_${cls})"/><path d="M32 1 L43 17 L21 17 Z" fill="#0b4fc4" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>
  <svg class="body" viewBox="0 0 64 64"><defs><linearGradient id="bg_${cls}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d8bff"/><stop offset="1" stop-color="#0b4fc4"/></linearGradient></defs>
  <circle cx="32" cy="32" r="19" fill="url(#bg_${cls})" stroke="#fff" stroke-width="3.5"/>
  <g class="walker" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.6" transform="translate(16 16) scale(1.35)">
    <circle cx="13" cy="4.3" r="1.9" fill="#fff" stroke="none"/><path d="M10 21l2-6.5L15 17v4M8 12.5l2-5 3.5 1 2 3.5 2.5 1M12 14.5 13.5 8.5"/>
  </g>
  <g class="skiing" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="35.5" cy="20.5" r="3" fill="#fff" stroke="none"/>
    <path d="M33 25.5 L28.5 32.5 L33.5 36 L30 42" stroke-width="3.4"/>
    <path d="M31.5 28 L38.5 31.5 L41 38" stroke-width="2.4"/>
    <path d="M28.5 32.5 L23.5 37" stroke-width="2.4"/>
    <path d="M20 41.5 L42 46.5" stroke-width="2.6"/>
  </g></svg>`;
  return el;
}
// Lifte als schwebende Seile (Stücke à ~30 m, weil 3D-Körper jeweils am Mittelpunkt aufs Gelände gesetzt werden)
// Höhenmodell direkt aus den Gelände-Kacheln (z13, ~13 m), damit Seile exakt zum 3D-Gelände passen
const DEM = { z: 13, tiles: new Map() };
async function demTile(x, y) {
  const k = x + '/' + y;
  if (!DEM.tiles.has(k)) DEM.tiles.set(k, Dem.heights(DEM.z, x, y).catch(() => null));
  return DEM.tiles.get(k);
}
async function demAt(ll) {
  const n = 2 ** DEM.z, fx = (ll[0] + 180) / 360 * n * 256;
  const la = ll[1] * Math.PI / 180, fy = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n * 256;
  const px = fx - 0.5, py = fy - 0.5, x0 = Math.floor(px), y0 = Math.floor(py), tx = px - x0, ty = py - y0;
  const v = async (X, Y) => { const H = await demTile(Math.floor(X / 256), Math.floor(Y / 256)); return H ? H[(Y & 255) * 256 + (X & 255)] : null; };
  const [a, b, c, d] = await Promise.all([v(x0, y0), v(x0 + 1, y0), v(x0, y0 + 1), v(x0 + 1, y0 + 1)]);
  if ([a, b, c, d].some(q => q == null)) return null;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
// Seil wie in echt: gerade Linie zwischen Tal- und Bergstation (über Tälern hoch in der Luft),
// nie tiefer als Mindestabstand über dem Gelände. Höhen in „gezeichneten“ Metern (inkl. Überhöhung).
let stopEdges = null; // Kanten der gezeigten Route (für Ein-/Ausstiege und X)
const CABLE = {}; // Lift-Index → { cum: [m], dh: [Höhe über Grund] } entlang der Liftrichtung
function liftHeight(s) {
  const big = /gondola|cable_car|mixed_lift|funicular/.test(s.liftType || '');
  return /drag_lift|t-bar|j-bar|platter|rope_tow|magic_carpet/.test(s.liftType || '') ? 6 : big ? 28 : 16;
}
async function buildCables3d(segs) {
  const ex = (map.getTerrain && map.getTerrain() && map.getTerrain().exaggeration) || 1;
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si]; if (s.kind !== 'lift') continue;
    const H = liftHeight(s), pts = [], cum = [];
    let acc = 0;
    for (let i = 0; i < s.coords.length; i++) {
      if (i) acc += SkiGraph.dist(s.coords[i - 1], s.coords[i]);
      const A = s.coords[i - 1], B = s.coords[i];
      if (i) { const L = SkiGraph.dist(A, B), n = Math.max(1, Math.ceil(L / 15)); for (let k = 1; k <= n; k++) { const t = k / n; pts.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); cum.push(acc - L + L * t); } }
      else { pts.push(B); cum.push(0); }
    }
    const g = await Promise.all(pts.map(demAt));
    if (g.some(v => v == null)) continue;
    const L = cum[cum.length - 1] || 1, top0 = g[0] * ex + H, top1 = g[g.length - 1] * ex + H;
    const dh = g.map((gi, i) => Math.max(H, top0 + (top1 - top0) * cum[i] / L - gi * ex));
    CABLE[si] = { cum, dh, pts, top: g.map((gi, i) => gi * ex + dh[i]), big: H >= 28 };
  }
  if (map.getSource('cables')) map.getSource('cables').setData(liftCables(segs));
  CableLayer.rebuild(); LiftLabels.reset(); liftNames(); if (stopEdges) setRouteStops(stopEdges);
}
// Höhe des Seils über Grund an Strecke m (ab Talstation) – für den Punkt in der Gondel
function cableDh(si, m) {
  const c = CABLE[si]; if (!c) return 0;
  let i = 1; while (i < c.cum.length - 1 && c.cum[i] < m) i++;
  const t = Math.max(0, Math.min(1, (m - c.cum[i - 1]) / ((c.cum[i] - c.cum[i - 1]) || 1)));
  return c.dh[i - 1] + (c.dh[i] - c.dh[i - 1]) * t;
}
// Seile als echte 3D-Linien (WebGL): gleichmäßig dünn wie bei echten Seilbahnen, in der Luft zwischen den Stationen,
// hinter Bergrücken verdeckt. Koordinaten relativ zu einem Bezugspunkt (Float32 reicht sonst bei Zoom 16 nicht).
const CableLayer = {
  id: 'lift-cables', type: 'custom', renderingMode: '3d', hl: new Set(), dim: false, n: 0,
  onAdd(m, gl) {
    this.gl = gl;
    const vs = `attribute vec3 a_pos; attribute vec3 a_oth; attribute float a_side; attribute vec4 a_col; attribute float a_w;
      uniform float u_k; uniform float u_cut; uniform vec2 u_tilt; uniform mat4 u_m; uniform vec2 u_res; varying vec4 v_col; varying float v_e; varying float v_h;
      void main() { vec4 p = u_m * vec4(a_pos, 1.0), o = u_m * vec4(a_oth, 1.0);
        vec2 a = p.xy / p.w, b = o.xy / o.w, d = (b - a) * u_res; float L = length(d); vec2 c0 = p.xy;
        vec2 n = L > 0.0 ? vec2(-d.y, d.x) / L : vec2(0.0, 1.0);
        v_h = a_w * u_k * 0.5; v_e = a_side * (v_h + 1.0); // 1 px Rand zum Weichzeichnen der Kante
        p.xy += n * v_e * 2.0 / u_res * p.w; p.z -= 0.0004 * p.w; gl_Position = p; v_col = a_col * vec4(1.0, 1.0, 1.0, u_cut > 0.0 ? smoothstep(u_cut * 0.84, u_cut, p.w + dot(u_tilt, c0)) : 1.0); }`; // Seile auf dem ausgeblendeten Berg (cut.js) weg
    const fs = `precision mediump float; varying vec4 v_col; varying float v_e; varying float v_h; void main() { float a = v_col.a * clamp(v_h + 0.5 - abs(v_e), 0.0, 1.0); gl_FragColor = vec4(v_col.rgb * a, a); }`;
    const sh = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
    this.pr = pr; this.buf = gl.createBuffer(); this.loc = {};
    ['a_pos', 'a_oth', 'a_side', 'a_col', 'a_w'].forEach(k => this.loc[k] = gl.getAttribLocation(pr, k));
    this.u = { m: gl.getUniformLocation(pr, 'u_m'), res: gl.getUniformLocation(pr, 'u_res'), k: gl.getUniformLocation(pr, 'u_k'), cut: gl.getUniformLocation(pr, 'u_cut'), tilt: gl.getUniformLocation(pr, 'u_tilt') };
    this.rebuild();
  },
  rebuild() {
    if (!this.gl) return;
    const gl = this.gl, V = [];
    const ref = this.ref = maplibregl.MercatorCoordinate.fromLngLat(AREA.center);
    const dpr = devicePixelRatio || 1;
    // Erst alle weißen Ränder, dann alle Seile: so heben sich die Lifte von Pisten und Gelände ab (Flo 23.12.: „Lifte markanter“)
    [true, false].forEach(edge => Object.keys(CABLE).forEach(k => {
      const C = CABLE[k], si = +k, on = this.hl.has(si), faint = this.dim && !on;
      const shut = G && G.closed && G.closed.has(si); // laut Live-Status zu → blassgrau (Rot wäre mit roten Pisten verwechselbar)
      const col = edge ? [1, 1, 1, faint ? 0.25 : 1] : shut ? [0.62, 0.66, 0.7, faint ? 0.45 : 1] : on ? [0.04, 0.66, 0.28, 1] : [0.18, 0.21, 0.25, faint ? 0.45 : 1];
      const w = ((on ? 4 : C.big ? 3 : 2.4) + (edge ? 3.2 : 0)) * dpr;
      const P = C.pts.map((ll, i) => { const m = maplibregl.MercatorCoordinate.fromLngLat(ll); return [m.x - ref.x, m.y - ref.y, C.top[i]]; });
      for (let i = 1; i < P.length; i++) {
        const A = P[i - 1], B = P[i];
        const q = (X, O, sd) => V.push(X[0], X[1], X[2], O[0], O[1], O[2], sd, ...col, w);
        // zwei Dreiecke; „anderer Punkt“ immer B bzw. A gespiegelt, damit die Normale gleich bleibt
        q(A, B, 1); q(A, B, -1); q(B, [2 * B[0] - A[0], 2 * B[1] - A[1], 2 * B[2] - A[2]], 1);
        q(A, B, -1); q(B, [2 * B[0] - A[0], 2 * B[1] - A[1], 2 * B[2] - A[2]], -1); q(B, [2 * B[0] - A[0], 2 * B[1] - A[1], 2 * B[2] - A[2]], 1);
      }
    }));
    this.n = V.length / 12;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
    map.triggerRepaint();
  },
  render(gl) {
    if (!this.n || map.getZoom() < 9.5) return;
    const t = map.transform, ws = t.worldSize, M = t.modelViewProjectionMatrix, flat = !map.getTerrain();
    // u_m = MVP · Translate(ref·ws) · Scale(ws, ws, flat ? 0 : 1)
    const S = [ws, 0, 0, 0, 0, ws, 0, 0, 0, 0, flat ? 0 : 1, 0, this.ref.x * ws, this.ref.y * ws, 0, 1], R = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let v = 0; for (let k = 0; k < 4; k++) v += M[k * 4 + r] * S[c * 4 + k]; R[c * 4 + r] = v; }
    gl.useProgram(this.pr);
    gl.uniformMatrix4fv(this.u.m, false, R); gl.uniform2f(this.u.res, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(this.u.cut, flat || typeof Cut === 'undefined' ? 0 : Cut.px()); gl.uniform2fv(this.u.tilt, typeof Cut === 'undefined' ? [0, 0] : Cut.tilt());
    gl.uniform1f(this.u.k, Math.max(0.5, Math.min(1.3, 0.65 + (map.getZoom() - 11) * 0.16))); // weit weg schmaler, nah breiter
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const st = 48, L = this.loc;
    gl.enableVertexAttribArray(L.a_pos); gl.vertexAttribPointer(L.a_pos, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(L.a_oth); gl.vertexAttribPointer(L.a_oth, 3, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(L.a_side); gl.vertexAttribPointer(L.a_side, 1, gl.FLOAT, false, st, 24);
    gl.enableVertexAttribArray(L.a_col); gl.vertexAttribPointer(L.a_col, 4, gl.FLOAT, false, st, 28);
    gl.enableVertexAttribArray(L.a_w); gl.vertexAttribPointer(L.a_w, 1, gl.FLOAT, false, st, 44);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, this.n);
    [L.a_pos, L.a_oth, L.a_side, L.a_col, L.a_w].forEach(l => gl.disableVertexAttribArray(l));
  }
};
// Liftnamen und rote X oben am schwebenden Seil (Flo 26.12.: „nicht darunter“). Kartentext kann MapLibre nur auf den Boden legen,
// deshalb eigene Ebene: alle Namen liegen in einem Bild, pro Frame wird nur ihre Lage am Seil neu gerechnet (~100 Lifte).
const LiftLabels = {
  id: 'lift-labels', type: 'custom', renderingMode: '3d', shut: new Set(), dirty: true, items: null, shown: new Set(), X: 15,
  reset() { this.dirty = true; if (this.gl) map.triggerRepaint(); },
  onAdd(m, gl) {
    this.gl = gl;
    const sh = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const pr = this.pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec4 a_p; attribute vec2 a_uv; varying vec2 v; void main() { v = a_uv; gl_Position = a_p; }'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D u_t; varying vec2 v; void main() { gl_FragColor = texture2D(u_t, v); }'));
    gl.linkProgram(pr);
    this.a = gl.getAttribLocation(pr, 'a_p'); this.b = gl.getAttribLocation(pr, 'a_uv'); this.u = gl.getUniformLocation(pr, 'u_t');
    this.buf = gl.createBuffer(); this.tex = gl.createTexture(); this.dirty = true;
  },
  onRemove() { this.gl = null; },
  atlas(gl) { // Bild mit allen Namen + X (nur neu, wenn sich Seile oder offen/zu ändern)
    const d = this.d = Math.min(3, Math.max(2, devicePixelRatio || 1)), W = 2048, P = 3 * d, H = 20 * d, c = document.createElement('canvas'), g = c.getContext('2d');
    const F = `700 ${13.5 * d}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    g.font = F; let x = 0, y = 0;
    const put = w => { if (x + w > W) { x = 0; y += H; } const r = [x, y, w, H]; x += w; return r; };
    const xr = put(H), items = [];
    Object.keys(CABLE).forEach(k => {
      const s = G && G.segs[+k]; if (!s || !s.name) return;
      const zu = !!(G.closed && G.closed.has(+k)), txt = (zu ? '× ' : '') + s.name;
      items.push({ si: +k, zu, txt, r: put(Math.min(W, Math.ceil(g.measureText(txt).width) + 2 * P)) });
    });
    c.width = W; c.height = y + H;
    g.font = F; g.textBaseline = 'middle'; g.lineJoin = g.lineCap = 'round';
    items.forEach(o => { const X = o.r[0] + P, Y = o.r[1] + H / 2; g.lineWidth = 4 * d; g.strokeStyle = '#fff'; g.strokeText(o.txt, X, Y); g.fillStyle = o.zu ? '#c5221f' : '#1f2a33'; g.fillText(o.txt, X, Y); });
    [['#fff', 7.5], ['#d5121e', 4]].forEach(([col, w]) => { g.strokeStyle = col; g.lineWidth = w * d; g.beginPath(); const a = xr[0] + 5 * d, b = xr[0] + H - 5 * d, q = xr[1] + 5 * d, z = xr[1] + H - 5 * d; g.moveTo(a, q); g.lineTo(b, z); g.moveTo(b, q); g.lineTo(a, z); g.stroke(); });
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([a, b]) => gl.texParameteri(gl.TEXTURE_2D, a, b));
    this.items = items; this.xr = xr; this.W = W; this.Hh = c.height; this.dirty = false;
  },
  // Punkt am Seil bei Anteil f (0 = Tal) → [x, y in CSS-Pixeln, Clip-z, Clip-w], null = hinter der Kamera
  at(C, f, M, ws, flat, w, h) {
    const L = C.cum[C.cum.length - 1] * f; let i = 1; while (i < C.cum.length - 1 && C.cum[i] < L) i++;
    const t = (L - C.cum[i - 1]) / ((C.cum[i] - C.cum[i - 1]) || 1), A = C.pts[i - 1], B = C.pts[i];
    const m = maplibregl.MercatorCoordinate.fromLngLat([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]), X = m.x * ws, Y = m.y * ws, Z = flat ? 0 : C.top[i - 1] + (C.top[i] - C.top[i - 1]) * t;
    const q = r => M[r] * X + M[4 + r] * Y + M[8 + r] * Z + M[12 + r], W = q(3);
    return W > 0 ? [(q(0) / W + 1) / 2 * w, (1 - q(1) / W) / 2 * h, q(2), W] : null;
  },
  render(gl) {
    const z = map.getZoom(), flat = !map.getTerrain(), names = !flat && z >= 12.5;
    if (!G || (!names && !this.shut.size) || z < 10) return;
    if (this.dirty) this.atlas(gl);
    const tr = map.transform, M = tr.modelViewProjectionMatrix, ws = tr.worldSize, w = tr.width, h = tr.height, V = [], boxes = [], cut = flat || typeof Cut === 'undefined' ? 0 : Cut.px(), tilt = cut ? Cut.tilt() : [0, 0];
    const hit = b => boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    const quad = (p, r, cw, ch, ux, uy, off) => { // Mitte p, Richtung (ux, uy), off = Pixel quer zum Seil nach oben
      const cx = p[0] + uy * off, cy = p[1] - ux * off, W = p[3], Z = p[2] - 0.0008 * W;
      const v = (a, b) => { const X = cx + ux * a * cw / 2 - uy * b * ch / 2, Y = cy + uy * a * cw / 2 + ux * b * ch / 2; V.push((X / w * 2 - 1) * W, (1 - Y / h * 2) * W, Z, W, (r[0] + (a + 1) / 2 * r[2]) / this.W, (r[1] + (b + 1) / 2 * r[3]) / this.Hh); };
      v(-1, -1); v(1, -1); v(-1, 1); v(1, -1); v(1, 1); v(-1, 1);
    };
    const inside = p => p && (!cut || p[3] * (1 + tilt[0] * (p[0] / w * 2 - 1) + tilt[1] * (1 - p[1] / h * 2)) > cut) && p[0] > -40 && p[1] > -40 && p[0] < w + 40 && p[1] < h + 40;
    this.shut.forEach(si => { // X zuerst: sie haben Vorrang vor Namen
      const C = CABLE[si]; if (!C) return;
      [0.2, 0.8].forEach(f => { const p = this.at(C, f, M, ws, flat, w, h); if (!inside(p)) return; const q = this.X / 2; const b = [p[0] - q, p[1] - q, p[0] + q, p[1] + q]; if (hit(b)) return; boxes.push(b); quad(p, this.xr, this.X, this.X, 1, 0, 0); });
    });
    if (names) {
      const k = Math.min(1, 0.82 + (z - 12.5) * 0.06), next = new Set();
      // Reihenfolge: Lifte der Route, dann was schon zu sehen war (kein Flackern), dann der Rest
      const rank = o => CableLayer.hl.has(o.si) ? 0 : this.shown.has(o.si) ? 1 : 2;
      this.items.slice().sort((a, b) => rank(a) - rank(b)).forEach(o => {
        const C = CABLE[o.si], a = this.at(C, 0, M, ws, flat, w, h), b = this.at(C, 1, M, ws, flat, w, h), cw = o.r[2] / this.d * k, ch = o.r[3] / this.d * k;
        if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < cw * 0.8) return; // Seil auf dem Bild zu kurz für den Namen
        for (const f of [0.5, 0.35, 0.65]) {
          const p = this.at(C, f, M, ws, flat, w, h); if (!inside(p)) continue;
          const p1 = this.at(C, f - 0.04, M, ws, flat, w, h), p2 = this.at(C, f + 0.04, M, ws, flat, w, h); if (!p1 || !p2) continue;
          let ux = p2[0] - p1[0], uy = p2[1] - p1[1]; const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l; if (ux < 0) { ux = -ux; uy = -uy; }
          const off = ch / 2 + 2, cx = p[0] + uy * off, cy = p[1] - ux * off, B = [];
          for (let i = 0; i <= 4; i++) { const e = (i / 4 - 0.5) * (cw - ch), s = ch * 0.42; B.push([cx + ux * e - s, cy + uy * e - s, cx + ux * e + s, cy + uy * e + s]); }
          if (B.some(hit)) continue;
          boxes.push(...B); next.add(o.si); quad(p, o.r, cw, ch, ux, uy, off); break;
        }
      });
      this.shown = next;
    }
    this.n = V.length / 6; if (!this.n) return;
    gl.useProgram(this.pr); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(this.u, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.a); gl.vertexAttribPointer(this.a, 4, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(this.b); gl.vertexAttribPointer(this.b, 2, gl.FLOAT, false, 24, 16);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, this.n);
    gl.disableVertexAttribArray(this.a); gl.disableVertexAttribArray(this.b);
  }
};
function liftCables(segs) {
  const F = [], M = 111320;
  const box = (a, b, w, props) => {
    const cos = Math.cos(a[1] * Math.PI / 180), dx = (b[0] - a[0]) * cos * M, dy = (b[1] - a[1]) * M, L = Math.hypot(dx, dy) || 1;
    const ox = -dy / L * w / 2 / (cos * M), oy = dx / L * w / 2 / M;
    F.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [[[a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy], [b[0] - ox, b[1] - oy], [a[0] - ox, a[1] - oy], [a[0] + ox, a[1] + oy]]] } });
  };
  segs.forEach((s, si) => {
    if (s.kind !== 'lift') return;
    const big = /gondola|cable_car|mixed_lift|funicular/.test(s.liftType || '');
    const H = liftHeight(s), C = CABLE[si], w = big ? 1.4 : 0.9;
    if (C) { // gerade Seillinie in der Luft; Stützen nur dort, wo das Seil nah am Gelände ist (wie echte Masten)
      let next = 0;
      for (let i = 1; i < C.pts.length; i++) {
        const h = (C.dh[i - 1] + C.dh[i]) / 2;
        if (C.cum[i] >= next && h < H * 3.5) { box(C.pts[i], [C.pts[i][0] + 0.000014, C.pts[i][1]], 1.2, { t: 'p', s: si, h }); next = C.cum[i] + (big ? 250 : 120); }
      }
      return;
    }
    let walked = 0, nextPylon = 0;
    for (let i = 1; i < s.coords.length; i++) {
      const A = s.coords[i - 1], B = s.coords[i], L = SkiGraph.dist(A, B), n = Math.max(1, Math.ceil(L / 15));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        const a = [A[0] + (B[0] - A[0]) * t0, A[1] + (B[1] - A[1]) * t0], b = [A[0] + (B[0] - A[0]) * t1, A[1] + (B[1] - A[1]) * t1];
        box(a, b, big ? 1.4 : 0.9, { t: 'c', s: si, b: H, h: H + (big ? 1.4 : 0.9) });
        walked += L / n;
        if (walked >= nextPylon) { box(a, [a[0] + 0.000014, a[1]], 1.2, { t: 'p', s: si, h: H }); nextPylon = walked + (big ? 250 : 120); }
      }
    }
  });
  return { type: 'FeatureCollection', features: F };
}

// ---------- Marker ----------
const markers = {};
function setMarker(name, c) {
  if (markers[name]) { markers[name].remove(); markers[name] = null; }
  if (!c) return;
  let m;
  if (name === 'goal') m = new maplibregl.Marker({ color: '#ea4335' });
  else { const el = document.createElement('div'); el.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#fff;border:4px solid #1a73e8;box-shadow:0 1px 4px #0006'; m = new maplibregl.Marker({ element: el }); }
  markers[name] = m.setLngLat(c).addTo(map);
}

// ---------- GPS ----------
let meMarker = null, gpsWatch = null, meHeading = null;
const GPS_ERR = {
  1: (navigator.standalone || matchMedia('(display-mode: standalone)').matches)
    ? 'Standort blockiert. iPhone: Einstellungen › Datenschutz & Sicherheit › Ortungsdienste › an, und „Safari-Websites“ › „Beim Verwenden“. Dann die App ganz schließen, neu öffnen und auf ◎ tippen, „Erlauben“ wählen.'
    : 'Standort blockiert. iPhone: Einstellungen › Datenschutz & Sicherheit › Ortungsdienste › Safari-Websites › „Beim Verwenden“, dann Seite neu laden.',
  2: 'Kein GPS-Signal. Kurz ins Freie gehen und nochmal tippen.',
  3: 'Standort braucht zu lange. Nochmal auf ◎ tippen.'
};
// Pisten-Raster für snapMe: Zelle ≈ 150 m → Liste [Segment, Punkt-Index]
const FREERIDE = () => localStorage.getItem('skinavi.freeride') === '1'; // „Ich will Skirouten fahren“
let snapGrid = null;
function snapMe(c, acc, noRoutes) { // noRoutes: Skirouten nicht mitzählen
  if (!G || !G.segs || (acc && acc > 35)) return c;
  const CX = 0.002, CY = 0.0013, key = (x, y) => Math.floor(x / CX) + ':' + Math.floor(y / CY);
  if (!snapGrid) {
    snapGrid = new Map();
    G.segs.forEach((sg, si) => { if (sg.kind !== 'piste' || sg.area || !sg.coords) return; for (let i = 1; i < sg.coords.length; i++) { const a = sg.coords[i - 1], b = sg.coords[i]; const n = Math.max(1, Math.ceil(SkiGraph.dist(a, b) / 60)); for (let t = 0; t <= n; t++) { const k = key(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n); let l = snapGrid.get(k); if (!l) snapGrid.set(k, l = []); if (l[l.length - 1] !== si * 1e5 + i) l.push(si * 1e5 + i); } } });
  }
  const R = 20, kx = Math.cos(c[1] * Math.PI / 180) * 111320, ky = 110540, gx = Math.floor(c[0] / CX), gy = Math.floor(c[1] / CY);
  let best = null, bd = R;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const v of snapGrid.get((gx + dx) + ':' + (gy + dy)) || []) {
    const sg = G.segs[Math.floor(v / 1e5)]; if (noRoutes && sg.diff === 4) continue;
    const i = v % 1e5, a = sg.coords[i - 1], b = sg.coords[i];
    const ax = (a[0] - c[0]) * kx, ay = (a[1] - c[1]) * ky, bx = (b[0] - c[0]) * kx, by = (b[1] - c[1]) * ky, vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / L)), px = ax + t * vx, py = ay + t * vy, d = Math.hypot(px, py);
    if (d < bd) { bd = d; best = [c[0] + px / kx, c[1] + py / ky]; }
  }
  return best || c;
}
// ---------- Im Lift? ----------
// Letzte GPS-Punkte merken; daraus erkennt SkiGraph.liftAt, ob man gerade in einem Lift sitzt.
const TRACK = [];
let liftSeen = null, liftSay = null; // zuletzt sicher erkannter Lift / Antwort des Nutzers („Ja“/„Nein“)
function trackAdd(c, fx, ts) {
  const last = TRACK[TRACK.length - 1], now = Date.now(), t = ts && Math.abs(ts - now) < 600000 ? ts : now;
  if (last && ((last.c[0] === c[0] && last.c[1] === c[1] && Math.abs(t - last.t) < 1500) || t < last.t)) return;
  if (fx && fx.acc > 120) return;
  TRACK.push({ c, t, acc: fx && fx.acc, hd: fx && fx.heading, sp: fx && fx.speed });
  while (TRACK.length > 90 || t - TRACK[0].t > 180000) TRACK.shift();
}
// ride:true = damit rechnen; ride:false = nur nachfragen (man könnte auch auf der Piste unter dem Seil stehen)
function myLift(pos = me) {
  if (!G || !TRACK.length) return null;
  const p = TRACK[TRACK.length - 1].c; if (!pos || SkiGraph.dist(p, pos) > 50) return null; // Spur gehört nicht zu diesem Standort
  const L = SkiGraph.liftAt(G, TRACK); if (!L) return null;
  const now = Date.now(), fresh = x => x && x.key === L.key && now - x.t < 600000;
  if (fresh(liftSay) && !(L.track && !liftSay.yes && now - liftSay.t > 60000)) { L.ride = liftSay.yes; if (!L.ride) L.denied = true; }
  else if (L.sure || (fresh(liftSeen) && L.at > liftSeen.at - 25)) L.ride = true; // Lift steht kurz: bleibt erkannt
  else { // nur ein Punkt genau unter dem Seil: am Berg ohne Piste darunter sitzt man wohl drin, im Ort oder auf der Piste lieber fragen
    const town = L.at < 250 || (BUS.ready() && BUS.nearStops(p, 500).length > 0) || SkiPOI.all().some(o => Math.abs(o.c[1] - p[1]) < 0.0008 && Math.abs(o.c[0] - p[0]) < 0.0012);
    L.guess = L.ride = !town && snapMe(p, 0, true) === p;
  }
  if (L.sure || fresh(liftSeen)) liftSeen = { key: L.key, t: now, at: L.at };
  return L;
}
// Route offen, Start = Standort: sobald sich „im Lift“ ändert, automatisch neu rechnen
let liftFlip = 0, liftCalc = 0;
function recheckLift() {
  if (state.mode !== 'dir' || state.from || !state.to || !state.alts.length || (state.to && state.to.station)) return;
  const L = myLift(), k = L && L.ride ? L.key : null;
  if (k === (state.lift ? state.lift.key : null)) { liftFlip = 0; return; }
  if (++liftFlip < 2 && !(L && L.track)) return;
  if (performance.now() - liftCalc < 8000) return;
  computeRoute();
}
const liftName = L => { const s = G.segs[L.e.seg]; return s.name || SkiGraph.LIFT_NAMES[s.liftType] || 'Lift'; };
function rideHtml() {
  const L = state.lift || state.liftAsk; if (!L || state.from) return '';
  const nm = `<b class="notranslate">${esc(liftName(L))}</b>`;
  return state.lift ? `<div class="lifthint ride">${ico('lift')}<span><span>Du sitzt im Lift:</span> ${nm}. <span>Die Route beginnt beim Ausstieg.</span></span><button id="rideNo">Stimmt nicht</button></div>`
    : `<div class="lifthint ride">${ico('lift')}<span><span>Sitzt du gerade im Lift?</span> ${nm}</span><button id="rideYes">Ja</button></div>`;
}
function rideBind() {
  const say = yes => () => { const L = state.lift || state.liftAsk; liftSay = { key: L.key, yes, t: Date.now() }; computeRoute(); };
  if ($('rideNo')) $('rideNo').onclick = say(false);
  if ($('rideYes')) $('rideYes').onclick = say(true);
}
// Einstiege rund um einen Standort. Höhe zählt mit: bergauf stapfen und quer durchs Gelände zu einer tief
// gelegenen Talstation absteigen dauert viel länger als die Luftlinie sagt
function startSeeds(c, radii) {
  let s = [];
  for (const r of radii) { s = SkiGraph.entrySeeds(G, c, r); if (s.length) break; }
  const e0 = typeof SkiTerrain !== 'undefined' && SkiTerrain.at(c); if (!e0) return s;
  return s.map(([j, t, d]) => { const e = SkiTerrain.at(G.nodes[j]); if (!e || d < 60) return [j, t, d]; const h = e.ele - e0.ele; return [j, t + Math.max(0, h) * 6 + Math.max(0, -h - 80) * 4, d]; });
}
function onGps(p) {
  REC.gps(p);
  const first = !me; lastAcc = p.coords.accuracy;
  me = [p.coords.longitude, p.coords.latitude];
  meFix = { acc: p.coords.accuracy, t: p.timestamp || Date.now() };
  if (typeof SOS !== 'undefined') SOS.moved();
  moving = p.coords.heading != null && !isNaN(p.coords.heading) && p.coords.speed > 1.5;
  if (moving) meHeading = p.coords.heading;
  trackAdd(me, { acc: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed }, p.timestamp);
  const onLift = myLift(), shown = onLift && onLift.ride ? onLift.coords[0] : snapMe(me, p.coords.accuracy); // Anzeige: auf die Piste einrasten, wenn ganz nah (GPS streut 5–20 m)
  if (!meMarker) { meMarker = new maplibregl.Marker({ element: skierEl('me-skier'), rotationAlignment: 'viewport' }).setLngLat(shown).addTo(map); }
  else meMarker.setLngLat(shown);
  updateMeHeading();
  if (typeof Nav !== 'undefined' && Nav.active) { Nav.onPosition(me, { heading: p.coords.heading, speed: p.coords.speed, acc: p.coords.accuracy }); return; }
  if (pendingSlope) { pendingSlope = false; pendingRoute = false; goToSlope(); return; }
  if (pendingWc) { pendingWc = false; pendingRoute = false; goToWc(); return; }
  if (pendingRoute) { pendingRoute = false; if (state.mode === 'dir' || state.mode === 'pick') { state.mode = 'dir'; computeRoute(); } return; }
  recheckLift();
  if (typeof SOS !== 'undefined' && SOS.open) { areaLater = areaLater || first; return; } // Notruf offen: nie das Gebiet wechseln (Seite lädt neu), erst danach
  if (pendingArea) { // erster Start: Standort bestimmt das Gebiet, sonst selbst wählen
    pendingArea = false; if (!areaAt(me)) { wantCenter = false; chooseArea('Du bist gerade in keinem der Skigebiete.'); return; }
    hideSheet(); if (offerArea(me)) return; setArea(AREA_ID); wantCenter = true;
  }
  if ((first || areaLater) && !(areaLater = false) && offerArea(me)) return;
  if (follow || wantCenter) { wantCenter = false; centerOnMe(); }
}
// Standort verweigert: Schritt-für-Schritt-Hilfe. Homebildschirm-App hat auf dem iPhone eine EIGENE Erlaubnis,
// die nach einem „Nicht erlauben“ hängen bleibt, auch wenn Safari den Standort darf → Symbol neu hinzufügen hilft.
let gpsErrInfo = '', pendingArea = false, areaLater = false;
function showGpsHelp() {
  if (gate.on) { toast(GPS_ERR[1] || 'Standort nicht verfügbar'); return; } // Sperre: kein anderes Blatt
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), home = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const ua = navigator.userAgent, chromeIos = ios && /CriOS/.test(ua), android = /Android/.test(ua);
  const settings = chromeIos ? [
    'Einstellungen › Datenschutz & Sicherheit › Ortungsdienste: an.',
    'Einstellungen › Apps › Chrome › Standort: „Beim Verwenden der App“ und „Genauer Standort“ an.',
    'Seite neu laden und auf ◎ tippen.'
  ] : ios ? [
    'Einstellungen › Datenschutz & Sicherheit › Ortungsdienste: an.',
    'Dort ganz unten „Safari-Websites“: „Beim Verwenden der App“ und „Genauer Standort“ an.',
    'Einstellungen › Apps › Safari › Standort: „Fragen“ oder „Erlauben“.'
  ] : android ? [
    'Standort am Handy einschalten.',
    'Links neben der Adresse auf das Symbol tippen › Berechtigungen › Standort: erlauben.',
    'Seite neu laden und auf ◎ tippen.'
  ] : ['In den Browser-Einstellungen für diese Seite den Standort erlauben.', 'Seite neu laden und auf ◎ tippen.'];
  // iOS 26: Home-Bildschirm-App bekommt oft keinen Standort, obwohl Safari darf → Symbol so anlegen, dass es in Safari öffnet
  const fix = ios && home ? [
    'A2B-Symbol auf dem Home-Bildschirm gedrückt halten › „App entfernen“ › „Vom Home-Bildschirm entfernen“.',
    'Safari öffnen, a2bski.pages.dev aufrufen (Link unten kopieren) › Teilen-Knopf › „Zum Home-Bildschirm“.',
    'Den Schalter „Als Web-App öffnen“ AUSschalten › „Hinzufügen“. Fertig, der Standort geht dann.'
  ] : null;
  sheet(`<h2>${ico('locate')} Standort ist gesperrt</h2>
    ${fix ? `<div class="sm muted">Das iPhone gibt der Home-Bildschirm-App keinen Standort, auch wenn Safari ihn darf. Das ist ein iOS-Fehler. So geht es in 1 Minute:</div>
      <ol class="gpshelp">${fix.map(t => `<li>${esc(t)}</li>`).join('')}</ol>
      <button class="btn primary wide" id="gpsCopy">Link kopieren</button>
      <details class="gpsmore"><summary>Einstellungen prüfen</summary><ol class="gpshelp">${settings.map(t => `<li>${esc(t)}</li>`).join('')}</ol></details>`
    : `<div class="sm muted">${ios || android ? 'Das Handy' : 'Der Browser'} gibt A2B Ski gerade keinen Standort. So schaltest du ihn frei:</div>
      <ol class="gpshelp">${settings.concat(ios && !chromeIos ? ['In Safari links in der Adressleiste auf „aA“ › Website-Einstellungen › Standort: „Erlauben“. Dann Seite neu laden.'] : []).map(t => `<li>${esc(t)}</li>`).join('')}</ol>`}
    ${ios && home ? '' : `<div class="sm">Ohne Standort geht es auch: Ziel suchen und den Start selbst wählen.</div>`}
    <button class="btn wide" id="gpsRetry">Nochmal versuchen</button>
    <div class="sm muted notranslate">Info: ${esc(gpsErrInfo)} · ${home ? 'Home-Bildschirm' : 'Browser'} · ${esc((navigator.userAgent.match(/OS (\d+[_\d]*)/) || ['', '?'])[1].replace(/_/g, '.'))} · ${esc(window.SKINAVI_VER)}</div>`);
  if ($('gpsCopy')) $('gpsCopy').onclick = async () => { try { await navigator.clipboard.writeText('https://a2bski.pages.dev'); toast('Link kopiert. In Safari einfügen.'); } catch (e) { toast('a2bski.pages.dev in Safari eingeben'); } };
  $('gpsRetry').onclick = () => { hideSheet(); wantCenter = true; if (gpsWatch != null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; } navigator.geolocation.getCurrentPosition(onGps, onGpsErr, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }); startGps(); };
}
function onGpsErr(err) {
  gpsErrInfo = 'Fehler ' + err.code + (err.message ? ' ' + String(err.message).slice(0, 60) : '');
  REC.ev('gpserr', err.code + ' ' + (err.message || '')); // Statistik: automatische Abfrage beim Start (iPhone lehnt ohne Tippen oft still ab) getrennt von echten Ablehnungen nach Tippen zählen
  USE.x('gpserr', (['', 'GPS verweigert', 'GPS nicht verfügbar', 'GPS Zeitüberschreitung'][err.code] || 'GPS-Fehler') + (wantCenter || pendingRoute || pendingSlope || pendingWc || pendingArea ? ' (nach Tippen)' : ' (beim Start)'));
  if (gpsWatch != null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
  if (err.code === 1) $('btnLocate').classList.add('pulse');
  if (pendingArea) { pendingArea = false; wantCenter = false; chooseArea('Ich habe keinen Standort bekommen.'); return; }
  if (err.code === 1 && (wantCenter || pendingRoute || pendingSlope || pendingWc)) showGpsHelp();
  else if (wantCenter || pendingRoute) toast(GPS_ERR[err.code] || 'Standort nicht verfügbar');
  pendingSlope = false; pendingWc = false;
  if (pendingRoute) { pendingRoute = false; openPick('from', 'Standort nicht verfügbar: Start wählen'); }
  wantCenter = false;
}
let wantCenter = false, lastAcc = 20;
// Standort beim Öffnen nur automatisch holen, wenn er schon erlaubt ist. Sonst fragt das iPhone
// (v. a. als App am Homebildschirm, die eine eigene Erlaubnis hat) ohne Tippen oft gar nicht
// oder lehnt still ab → dann deutlich auf ◎ hinweisen; ein Tipp darauf fragt sauber nach.
function geoInit() {
  // Noch nicht erlaubt: beim Start gleich fragen (beim allerersten Start macht das der Knopf im Willkommen-Blatt)
  const hint = () => { $('btnLocate').classList.add('pulse'); if (!needWelcome()) startGps(); };
  if (!navigator.permissions || !navigator.permissions.query) { startGps(); return; }
  navigator.permissions.query({ name: 'geolocation' }).then(st => {
    if (st.state === 'granted') startGps();
    else if (st.state === 'denied') $('btnLocate').classList.add('pulse'); // iOS meldet hier oft „denied“, obwohl erlaubt → erst beim Tippen auf ◎ prüfen
    else hint();
    st.onchange = () => { if (st.state === 'granted') { $('btnLocate').classList.remove('pulse'); startGps(); } };
  }).catch(() => startGps());
}
function startGps() {
  if (!navigator.geolocation) { toast('Dieses Gerät liefert keinen Standort'); return; }
  if (!window.isSecureContext) { toast('Standort geht nur über https'); return; }
  if (gpsWatch == null) gpsWatch = navigator.geolocation.watchPosition(onGps, onGpsErr, { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
}
function updateMeHeading() {
  if (!meMarker) return;
  const cone = meMarker.getElement().querySelector('.cone');
  if (cone) { cone.style.opacity = meHeading == null ? '0' : '1'; if (meHeading != null) cone.style.transform = `rotate(${meHeading - map.getBearing()}deg)`; }
}
// Blickrichtung aus dem Kompass (iPhone braucht dafür eine Freigabe beim Tippen)
let compassOn = false, moving = false;
function onOrient(e) {
  let h = e.webkitCompassHeading != null ? e.webkitCompassHeading : (e.absolute && e.alpha != null ? 360 - e.alpha : null);
  if (h == null || moving) return;
  h = (h + (screen.orientation && screen.orientation.angle || 0)) % 360;
  meHeading = meHeading == null ? h : meHeading + (((h - meHeading + 540) % 360) - 180) * 0.3;
  meHeading = (meHeading + 360) % 360;
  updateMeHeading();
}
const compassAsks = () => !!window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function';
function startCompass() {
  if (compassOn) return;
  const go = () => { compassOn = true; window.addEventListener('deviceorientationabsolute', onOrient); window.addEventListener('deviceorientation', onOrient); };
  if (compassAsks()) DeviceOrientationEvent.requestPermission().then(r => { if (r === 'granted') go(); }).catch(() => {});
  else go();
}
map.on('rotate', updateMeHeading);
function meInArea() {
  if (!me || !G) return false;
  const n = SkiGraph.nearestNode(G, me, NEAR_NET_M);
  return !!n && n[1] <= NEAR_NET_M;
}
function centerOnMe() {
  map.easeTo({ center: me, zoom: Math.max(map.getZoom(), 15), duration: 600 });
  if (G && !meInArea()) {
    let best = Infinity; for (let i = 0; i < G.nodes.length; i += 25) best = Math.min(best, SkiGraph.dist(me, G.nodes[i]));
    const km = isFinite(best) ? Math.max(1, Math.round(best / 1000)) : null;
    toast(`Standort gefunden${km ? `, ${km} km vom Skigebiet entfernt` : ''}. Ziel wählen, ich führe dich zu Fuß zur Talstation.`);
  }
}
$('btnLocate').onclick = () => {
  $('btnLocate').classList.remove('pulse');
  startCompass();
  // Auf iOS Abfrage direkt aus dem Tippen heraus starten (sonst kommt die Freigabe-Frage nicht)
  if (!me) {
    wantCenter = true; toast('Suche Standort …');
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition(onGps, onGpsErr, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
    startGps(); return;
  }
  startGps();
  if (!follow) { follow = true; $('btnLocate').classList.add('on'); centerOnMe(); }
  else { follow = false; $('btnLocate').classList.remove('on'); }
};
map.on('dragstart', () => { if (follow) { follow = false; $('btnLocate').classList.remove('on'); } });

// ---------- Suche ----------
let searchTimer = null, lastQ = '';
const q = $('q');
q.addEventListener('focus', () => { suggestOpen = true; renderSuggest(); });
q.addEventListener('input', () => {
  suggestOpen = true;
  $('btnClear').classList.toggle('hidden', !q.value);
  renderSuggest();
  clearTimeout(searchTimer);
  const v = q.value.trim();
  // Online-Suche (Nominatim) nur auf Wunsch: Taste „Suchen“ oder Zeile „Online suchen“ – deren Regeln verbieten Vorschläge beim Tippen
});
q.addEventListener('keydown', e => { if (e.key === 'Enter' && state.mode !== 'pick') { const c = catFromQuery(q.value); if (c) { e.preventDefault(); clearTimeout(searchTimer); showCatQuery(c); return; } } if (e.key === 'Enter' && q.value.trim().length >= 2) { clearTimeout(searchTimer); remoteSearch(q.value.trim()); } if (e.key === 'Enter') { const first = $('suggest').querySelector('li[data-i]'); if (first) first.click(); } if (e.key === 'Escape') goBack(); });
$('btnClear').onclick = () => { q.value = ''; $('btnClear').classList.add('hidden'); renderSuggest(); q.focus(); };

let remote = [];
let searching = false;
async function remoteSearch(v) {
  USE.x('qweb', v.toLowerCase()); // in den App-Daten nicht (passend) gefunden → online gesucht
  lastQ = v; searching = true; suggestOpen = true; renderSuggest();
  try { const r = await SkiSearch.searchRemote(v); if (lastQ === v) { searching = false; remote = r; renderSuggest(); } }
  catch (e) { if (lastQ === v) searching = false; if (e.name !== 'AbortError') { remote = []; renderSuggest(); } }
}

let shown = [], suggestOpen = false;
function syncMode() { document.body.className = document.body.className.replace(/\bmode-\w+/g, '').trim() + ' mode-' + state.mode; }
// ---------- Kategorie-Suche: „Restaurant in der Nähe“, „Hütte“, „WC“ … → alle Treffer auf der Karte (eigene Daten, kein Nominatim) ----------
const CAT_WORDS = [ // [Kategorie, Icon, Titel, Online-Suchwort, Begriffe (normalisiert, DE/EN/NL/ES)]
  ['eat', '🍽️', 'Restaurants', 'Restaurant', 'restaurant|restaurants|restaurante|restaurantes|essen|gasthaus|wirtshaus|food|eat|eating|lunch|mittagessen|abendessen|dinner|eten|lunchen|comer|comida|almuerzo|cena|etwas essen|was essen|something to eat|iets eten|algo de comer|donde comer|wo essen|where to eat'],
  ['hut', '🛖', 'Hütten', 'Hütte', 'hutte|hutten|huette|huetten|berghutte|berghutten|skihutte|skihutten|alm|almen|hut|huts|mountain hut|mountain huts|mountain restaurant|bergrestaurant|hutje|berghut|berghutten|refugio|refugios'],
  ['cafe', '☕', 'Cafés', 'Café', 'cafe|cafes|kaffee|coffee|koffie|cafeteria|konditorei|bakery|backerei|bakkerij|cafeterias'],
  ['apres', '🍸', 'Après-Ski', 'Bar', 'bar|bars|apres|apres ski|apresski|pub|pubs|kneipe|lokal|bier|beer|cerveza|kroeg|disco|club|party'],
  ['ski_school', '🎿', 'Skischule', 'Skischule', 'skischule|skischulen|skilehrer|ski school|ski schools|ski instructor|ski lessons|skischool|skiles|skilessen|escuela de esqui|escuela esqui|clases de esqui|profesor de esqui'],
  ['sports', '🛒', 'Skiverleih', 'Skiverleih', 'skiverleih|verleih|skiservice|skidepot|sportgeschaft|sportshop|sport|sports|ski rental|ski hire|rental|hire|ski shop|skiverhuur|verhuur|alquiler|alquiler de esquis|tienda de esqui'],
  ['hotel', '🏨', 'Hotels', 'Hotel', 'hotel|hotels|unterkunft|unterkunfte|pension|gasthof|ubernachtung|accommodation|hostel|lodging|guesthouse|overnachten|accommodatie|alojamiento|hostal'],
  ['health', '⚕️', 'Arzt · Apotheke', 'Apotheke', 'arzt|arzte|doktor|doctor|doctors|apotheke|apotheken|pharmacy|chemist|apotheek|huisarts|dokter|farmacia|medico|medicos|zahnarzt|dentist|tandarts|dentista|physio|physiotherapie|krankenhaus|hospital|ziekenhuis|clinic|klinik'],
  ['shop', '🛍️', 'Geschäfte', 'Geschäft', 'geschaft|geschafte|shop|shops|shopping|einkaufen|supermarkt|supermarket|lebensmittel|spar|billa|adeg|boutique|winkel|winkels|supermarkt|tienda|tiendas|supermercado|souvenir|drogerie|bipa'],
  ['bank', '🏦', 'Banken', 'Bank', 'bank|banken|bankomat|geldautomat|atm|cash|geld|money|pinautomaat|geldautomaat|banco|cajero|cajero automatico'],
  ['church', '⛪', 'Kirchen', 'Kirche', 'kirche|kirchen|kapelle|church|chapel|kerk|kapel|iglesia|capilla|messe'],
  ['parking', '🅿️', 'Parken', 'Parkplatz', 'parkplatz|parkplatze|parken|parkhaus|garage|parking|car park|parkeren|parkeerplaats|aparcamiento'],
  ['bus', '🚌', 'Bus', 'Bushaltestelle', 'bus|busse|haltestelle|bushaltestelle|skibus|ortsbus|bus stop|bus stops|bushalte|halte|parada|parada de bus|autobus'],
  ['skiroute', '⛷️', 'Skirouten', '', 'skiroute|skirouten|ski route|ski routes|skiroutes|freeride|freeriden|freeride routen|routen fahren|skirouten fahren|ich will routen fahren|ich will skirouten fahren|off piste|offpiste|tiefschnee|powder|ruta de esqui|rutas de esqui|fuera pista|freeride routes'],
  ['sos', '🆘', 'Notruf und Pistenrettung', '', 'sos|notruf|notfall|notarzt|unfall|skiunfall|pistenrettung|bergrettung|rettung|erste hilfe|hilfe|140|144|112|emergency|accident|ski patrol|piste rescue|mountain rescue|rescue|first aid|help|ambulance|noodgeval|ongeval|pistehulp|bergredding|eerste hulp|ambulance|emergencia|accidente|rescate|socorro|primeros auxilios|ambulancia'],
  ['toilets', '🚻', 'WC', '', 'wc|toilette|toiletten|klo|toilet|toilets|restroom|restrooms|bathroom|wcs|aseo|aseos|bano|banos|servicios']
];
const CAT_FILL = /\b(in (der|meiner) nahe|in der umgebung|in de buurt|in der nahe|near (me|here|by)|cerca de (mi|aqui)|mas cercan[oa]s?|nahe|nachste[nrs]?|naheste[nrs]?|umgebung|hier|nearby|nearest|near|close by|closest|around me|dichtbij|dichtstbijzijnde|cerca|aqui|el|la|los|las|die|der|das|den|ein|eine|einen|the|a|an|de|het|een|un|una)\b/g;
const catNorm = v => SkiSearch.norm(v).replace(/[^a-z0-9 ]+/g, ' ').replace(CAT_FILL, ' ').replace(/\s+/g, ' ').trim();
function catFromQuery(v) {
  const n = catNorm(v);
  return n ? CAT_WORDS.find(c => c[4].split('|').some(w => catNorm(w) === n)) || null : null;
}
function showCatQuery(c) {
  if (c[0] === 'sos') { suggestOpen = false; renderSuggest(); q.blur(); SOS.show(); return; }
  const chip = document.querySelector(`#chips .chip[data-cat="${c[0]}"]`);
  if (chip) { chip.classList.remove('on'); showCategory(chip); return; }
  const el = document.createElement('button'); // Kategorie ohne eigenen Chip (Restaurants inkl. Hütten, WC, Café)
  el.dataset.cat = c[0]; el.dataset.label = c[2]; el.dataset.ic = c[1]; el.dataset.q = c[3];
  showCategory(el);
}
function renderSuggest() {
  const ul = $('suggest');
  syncMode();
  if (!suggestOpen) { ul.classList.add('hidden'); document.body.classList.remove('sugg'); return; }
  const v = q.value.trim();
  shown = [];
  let html = '';
  if (state.mode === 'pick' && !v) {
    shown.push({ special: 'me', name: 'Mein Standort', icon: '◎', sub: me ? (meInArea() ? 'GPS' : 'GPS · zu Fuß zur nächsten Talstation') : 'Antippen, um Standort zu holen' });
    shown.push({ special: 'map', name: 'Auf der Karte wählen', icon: '📍', sub: 'Danach auf die Karte tippen' });
  }
  if (!v) {
    if (state.mode !== 'pick') { ul.classList.add('hidden'); return; }
  } else {
    const loc = SkiSearch.searchLocal(INDEX, v, 8);
    // Treffer aus OSM nur weglassen, wenn derselbe Name schon lokal ganz in der Nähe vorkommt
    const dup = r => loc.some(l => (l.kind === 'lift' || l.kind === 'poi-local') && SkiSearch.norm(l.name) === SkiSearch.norm(r.name) && SkiGraph.dist(l.coord, r.coord) < 300);
    const rem = remote.filter(r => (r._chip || SkiSearch.norm(lastQ) === SkiSearch.norm(v)) && !dup(r));
    shown.push(...loc, ...rem.slice(0, 10));
  }
  const cq = v && state.mode !== 'pick' ? catFromQuery(v) : null;
  if (cq) html += `<li data-cat="1" class="catq"><span class="ic k-${EMO[cq[1]] || 'pin'}">${ico(cq[1])}</span><span><div class="t"><span>${esc(cq[2])}</span>${cq[0] === 'sos' ? '' : ' <span>in der Nähe</span>'}</div><div class="s">${cq[0] === 'sos' ? 'Nummern und dein Standort' : 'Alle auf der Karte zeigen'}</div></span></li>`;
  shown.forEach((it, i) => {
    html += `<li data-i="${i}"><span class="ic k-${EMO[it.icon] || 'pin'}">${ico(it.icon)}</span><span><div class="t">${esc(it.name)}</div><div class="s">${esc(it.sub || '')}</div></span></li>`;
  });
  if (searching && SkiSearch.norm(lastQ) === SkiSearch.norm(v)) html += '<li class="hdr">Suche online …</li>';
  else if (v.length >= 2 && SkiSearch.norm(lastQ) !== SkiSearch.norm(v)) html += `<li data-online="1"><span class="ic k-pin">${ico('web')}</span><span><div class="t">Online suchen: „${esc(v)}“</div><div class="s">Orte, Adressen, Hotels (OpenStreetMap)</div></span></li>`;
  else if (v && !shown.length) { html += '<li class="hdr">Nichts gefunden</li>'; USE.x('q0', v.toLowerCase()); }
  ul.innerHTML = html;
  ul.classList.toggle('hidden', !html);
  document.body.classList.toggle('sugg', !!html);
  ul.querySelectorAll('li[data-i]').forEach(li => li.onclick = () => choose(shown[+li.dataset.i]));
  const on = ul.querySelector('li[data-online]'); if (on) on.onclick = () => remoteSearch(v);
  const cl = ul.querySelector('li[data-cat]'); if (cl) cl.onclick = () => showCatQuery(cq);
}

function choose(it) {
  suggestOpen = false; $('suggest').classList.add('hidden');
  q.blur();
  if (state.mode === 'pick') {
    const which = state.pick;
    if (it.special === 'map') { state.pickOnMap = which; toast(which === 'from' ? 'Tippe auf den Startpunkt' : 'Tippe auf das Ziel'); showDirUi(); return; }
    const p = it.special === 'me' ? null : it;
    if (which === 'from') state.from = p; else state.to = p || (me ? { name: 'Mein Standort', coord: me, icon: '◎' } : null);
    state.mode = 'dir'; computeRoute(); return;
  }
  showPlace(it);
}

document.querySelectorAll('.chip[data-q]').forEach(ch => { const [e, ...rest] = ch.textContent.trim().split(' '); ch.dataset.label = rest.join(' '); ch.dataset.ic = e; ch.innerHTML = ico(e) + '<span>' + rest.join(' ') + '</span>'; });
$('btnLocate').innerHTML = ico('locate');
$('btnPhoto').innerHTML = ico('layers');
$('btnPhoto').onclick = () => {
  const on = !Bauten.photo; Bauten.setPhoto(on); USE.x('feat', on ? 'Luftbild an' : 'Luftbild aus');
  $('btnPhoto').classList.toggle('act', on); $('btnPhoto').setAttribute('aria-pressed', on);
  if (on) toast('Luftbild aus dem Sommer: zeigt Fels und Verbauungen, nicht den Schnee von heute');
};
// „Zur Piste“: schnellster Fußweg vom Standort zur nächsten Talstation
let pendingSlope = false;
function goToSlope() {
  if (!me) { pendingSlope = true; needGps(); return; }
  // kurze Übungs-Schlepplifte nur nehmen, wenn sonst nichts in der Nähe ist (+400 m Strafe)
  const liftOf = j => G.edges[j].find(e => e.kind === 'lift' && !e.down);
  const pen = j => { const sg = G.segs[liftOf(j).seg]; return /drag|platter|t-bar|rope|magic|j-bar/.test(sg.liftType || '') && liftOf(j).len < 400 ? 400 : 0; };
  const seeds = SkiGraph.entrySeeds(G, me, WALK_MAX_M).filter(x => liftOf(x[0])).map(x => [x[0], x[2] + pen(x[0])]).sort((x, y) => x[1] - y[1]);
  if (!seeds.length) { toast('Keine Talstation in 12 km Umkreis'); return; }
  const j = seeds[0][0], le = liftOf(j), sg = G.segs[le.seg];
  state.from = null;
  state.to = { name: 'Talstation ' + (sg.name || SkiGraph.LIFT_NAMES[sg.liftType] || 'Lift'), coord: G.nodes[j], icon: '🚡', station: true };
  computeRoute();
}
$('toSlope').innerHTML = ico('walk') + '<span>Zur Piste</span>';
// ---------- Nächstes WC: echte WCs zuerst, sonst Gasthaus/Hütte (für Gäste); gewertet nach Weg-Zeit, nicht Luftlinie ----------
let pendingWc = false;
function goToWc(tries = 0) {
  if (!me) { pendingWc = true; needGps(); return; }
  const all = SkiPOI.all();
  if (!all.length && tries < 8) { if (!tries) toast('Suche WC …'); setTimeout(() => goToWc(tries + 1), 700); return; } // Ortsdaten laden noch
  const cand = all.map((o, i) => ({ o, i })).filter(x => x.o.cat === 'toilets' || ((x.o.cat === 'hut' || x.o.cat === 'restaurant' || x.o.cat === 'cafe' || x.o.cat === 'bar') && x.o.n));
  if (!cand.length) { toast('Kein WC in den Kartendaten'); return; }
  const opt = state.alts[state.sel] || null, maxDiff = opt ? opt.maxDiff : 2;
  const L = myLift(), seeds = L && L.ride ? [[L.e.to, SkiGraph.rideSec(L)]] : startSeeds(me, [1500, 4000]);
  const dist = seeds.length ? SkiGraph.costsFrom(G, seeds.map(x => [x[0], x[1]]), Math.max(2, maxDiff)) : null;
  let best = null;
  for (const x of cand) {
    const air = SkiGraph.dist(me, x.o.c);
    let t = air < 900 && !(L && L.ride) ? air * 1.3 / WALK_MS : Infinity; // nah: einfach hingehen
    if (dist) { const nb = SkiGraph.nearestNode(G, x.o.c, 250); if (nb && isFinite(dist[nb[0]])) t = Math.min(t, dist[nb[0]] + nb[1] * 1.3 / WALK_MS); }
    if (x.o.cat !== 'toilets') t += 240; // Gasthaus-WC nur, wenn deutlich näher
    if (!best || t < best.t) best = { ...x, t };
  }
  if (!best || !isFinite(best.t)) { toast('Kein erreichbares WC gefunden'); return; }
  const pl = SkiPOI.place(best.i), real = best.o.cat === 'toilets';
  pl.name = real ? (best.o.n ? 'WC · ' + best.o.n : 'WC') : `WC im ${best.o.n}`;
  pl.sub = real ? 'Öffentliches WC' : 'WC für Gäste im Lokal';
  state.from = null; state.to = pl;
  toast(`Nächstes WC: ${pl.name}, ca. ${fmtMin(Math.max(60, best.t - (real ? 0 : 240)))}`);
  computeRoute();
}
$('wcChip').innerHTML = ico('wc') + '<span>WC</span>';
$('wcChip').onclick = () => goToWc();
// ---------- Einstellungen: Stimme, Tempo, Ansagen ----------
$('btnSettings').innerHTML = ico('sliders');
function showSettings() {
  const vs = Nav.voices(), cur = Nav.currentVoice(), want = localStorage.getItem('skinavi.voice') || '';
  const opt = v => `<option value="${esc(v.uri)}" ${v.uri === want ? 'selected' : ''}>${v.q === 3 ? '★ ' : v.q === 2 ? '☆ ' : ''}${esc(v.name)} (${esc(v.lang)})${v.q === 0 ? ' · Effekt' : ''}</option>`;
  const LR = new RegExp('^' + I18N.speech, 'i'), de = vs.filter(v => LR.test(v.lang)), other = vs.filter(v => !LR.test(v.lang));
  sheet(`<h2>Einstellungen</h2>
    <div class="set">
      <div class="setl col"><span>Sprache · Language · Taal · Idioma</span>${langButtons()}</div>
      <label class="setl rec">${ico('route')}<span>Fahrt aufzeichnen<br><span class="sm muted">${(() => { const st = REC.stats(); return `${st.pts} GPS-Punkte · ${st.min} min · ${st.kb} KB. App offen lassen, Bildschirm bleibt an.`; })()}</span></span><input type="checkbox" id="setRec" ${REC.on ? 'checked' : ''} class="sw-in"></label>
      <label class="setl">${ico('route')}<span>Fahrten anonym an A2B Ski senden<br><span class="sm muted">Hilft, Routen und Navi zu verbessern. Ohne Namen. <a href="datenschutz.html" target="_blank">Datenschutz</a></span></span><input type="checkbox" id="setShare" ${REC.consent ? 'checked' : ''} class="sw-in"></label>
      <label class="setl">${ico('info')}<span>Anonyme Nutzungszahlen<br><span class="sm muted">Zählt nur, wie oft die App benutzt wird. Ohne Kennung, ohne Standort.</span></span><input type="checkbox" id="setUse" ${USE.off ? '' : 'checked'} class="sw-in"></label>
      <div class="actions"><button class="btn primary" id="recShare">Aufzeichnung teilen</button><button class="btn" id="recClear">Löschen</button></div>
      <button class="btn primary wide" id="setFb">${ico('chat')} Feedback senden</button>
      <button class="btn wide" id="setSos">${ico('phone')} Notruf und Pistenrettung</button>
      <button class="btn wide" id="setAbout">${ico('info')} Über A2B Ski · Kontakt</button>
      <label class="setl">${ico('speaker')}<span>Ansagen</span><input type="checkbox" id="setOn" ${Nav.muted ? '' : 'checked'} class="sw-in"></label>
      <label class="setl">${ico('speaker')}<span>KI-Stimme (natürlich, braucht Netz)<br><span class="sm muted">${Nav.aiStatus() === false ? 'Noch nicht eingerichtet, es spricht die iPhone-Stimme.' : Nav.aiStatus() ? 'Aktiv. Ohne Netz spricht die iPhone-Stimme.' : 'Wird beim ersten Sprechen geprüft.'}</span></span><input type="checkbox" id="setAi" ${localStorage.getItem('skinavi.ai') === '0' ? '' : 'checked'} class="sw-in"></label>
      <div class="setl col"><span>Stimme</span>
        <select id="setVoice"><option value="">Automatisch – beste Stimme${cur && !want ? ` (${esc(cur.name)})` : ''}</option>
          ${de.length ? `<optgroup label="${I18N.LANGS[I18N.lang].name}">${de.map(opt).join('')}</optgroup>` : ''}
          ${other.length ? `<optgroup label="Andere Sprachen">${other.map(opt).join('')}</optgroup>` : ''}
        </select>
        ${vs.length ? '' : '<div class="sm">Stimmen werden geladen … Einstellungen kurz schließen und neu öffnen.</div>'}
      </div>
      <div class="setl col"><span>Tempo der Vorschau</span>
        <div class="seg notranslate" id="setSim">${Nav.SPEEDS.map(f => `<button data-f="${f}" class="${f === Nav.simSpeed ? 'on' : ''}">${String(f).replace('.', ',')}×</button>`).join('')}</div>
        <div class="sm muted">Bei 1,5× und 4× wartet der Punkt nicht auf die Ansage.</div></div>
      <button class="btn primary" id="setTest">${ico('speaker')} Probe anhören</button>
      <div class="actions"><a class="btn" href="datenschutz.html" target="_blank">Datenschutz</a><button class="btn" id="setForget">Meine Daten löschen</button></div>
      <div class="disc">★ = Premium-Stimme, klingt am echtesten. Am iPhone laden: Einstellungen › Bedienungshilfen › Gesprochene Inhalte › Stimmen › Deutsch › z. B. „Anna (Premium)“. Danach erscheint sie hier.</div>
    </div>`);
  $('setVoice').onchange = e => Nav.setVoice(e.target.value);
  bindLang(showSettings);
  $('setRec').onchange = e => { if (e.target.checked && !REC.asked) { showJoin(); return; } REC.set(e.target.checked); toast(e.target.checked ? 'Aufzeichnung läuft. App offen lassen.' : 'Aufzeichnung pausiert'); if (e.target.checked) startGps(); };
  $('setShare').onchange = e => { REC.setConsent(e.target.checked); toast(e.target.checked ? 'Danke! Fahrten werden anonym gesendet.' : 'Es wird nichts mehr gesendet.'); };
  $('setUse').onchange = e => USE.set(e.target.checked);
  $('setFb').onclick = () => showFeedback();
  $('setAbout').onclick = () => showAbout();
  $('setSos').onclick = () => SOS.show();
  $('setForget').onclick = async () => {
    if (!confirm('Alle von diesem Handy gesendeten Fahrten und Feedbacks auf dem Server löschen?')) return;
    try { const r = await REC.forget(); REC.setConsent(false); toast(`Gelöscht: ${r.rides} Fahrt-Teile, ${r.feedback} Feedbacks.`); showSettings(); } catch (e) { toast('Löschen gerade nicht möglich (offline?)'); }
  };
  $('recShare').onclick = async () => { const r = await REC.share(); if (r === 'download') toast('Datei gespeichert (Downloads)'); };
  $('recClear').onclick = () => { if (confirm('Aufzeichnung wirklich löschen?')) { REC.clear(); showSettings(); } };
  document.querySelectorAll('#setSim button').forEach(b => b.onclick = () => { Nav.setSimSpeed(+b.dataset.f); document.querySelectorAll('#setSim button').forEach(x => x.classList.toggle('on', x === b)); });
  $('setOn').onchange = e => Nav.setMuted(!e.target.checked);
  $('setAi').onchange = e => localStorage.setItem('skinavi.ai', e.target.checked ? '1' : '0');
  $('setTest').onclick = () => { Nav.unlock(); Nav.test(); setTimeout(() => { if ($('setAi')) showSettings(); }, 4000); };
}
$('btnSettings').onclick = showSettings;

// ---------- Testphase: mitmachen + Feedback ----------
window.SKINAVI_VER = 'v109';
const BETA_KEY = 'skinavi.beta1';
// Testversion-Hinweis: einmal beim ersten Start (nach der Sprachwahl), danach jederzeit über ❄ oben links bzw. Einstellungen › Über.
function showBeta(then) {
  sheet(`<h2>Willkommen bei A2B Ski</h2>
    <div class="beta">
      <div class="betabox"><b>Testversion.</b> Routen, Pistenzustand und Lawinen-Einschätzung sind <b>nur Hinweise</b>. Es gelten immer Sperren, Markierungen und der Pistendienst vor Ort.</div>
      <ul><li>Lifte und Pisten können zu sein, obwohl die App sie anbietet.</li><li>Fehler oder Ideen? Bitte über „Feedback“ melden, gern mit Screenshot.</li></ul>
      <button class="btn primary wide" id="betaOk">Verstanden</button>
    </div>`);
  $('betaOk').onclick = () => { localStorage.setItem(BETA_KEY, '1'); hideSheet(); if (then) setTimeout(then, 300); };
}
// Nutzungsbedingungen (Flo 27.12.): beim ersten Start mit Häkchen bestätigen. TERMS_VER = Fassung in nutzungsbedingungen.html; ändert sich der Text, hochzählen → alle werden neu gefragt.
const TERMS_KEY = 'skinavi.terms', TERMS_VER = '2', termsOk = () => localStorage.getItem(TERMS_KEY) === TERMS_VER;
const firstRun = () => !I18N.chosen || !localStorage.getItem(BETA_KEY) || !REC.asked;
const needWelcome = () => firstRun() || !termsOk();
// Sperre bis zum Häkchen (Flo 31.12.: Bedingungen ließen sich umgehen – Fenster wegwischen, auf Karte, Suche oder Leiste tippen).
// Karte, Suche und Leisten sind solange nicht bedienbar, das Blatt lässt sich nicht schließen oder ersetzen. Nur der Notruf geht immer:
// Weg und Arztsuche daraus heben die Sperre auf (lift), danach kommt sie zurück.
const gate = {
  on: false, lifted: false,
  set(on) { this.on = on; document.body.classList.toggle('gate', on); ['map', 'top', 'legend', 'wxBar'].forEach(id => { $(id).inert = on; }); },
  lift() { if (this.on) { this.set(false); this.lifted = true; $('sheet').classList.add('hidden'); } },
  done() { this.lifted = false; this.set(false); },
  back() { if (this.lifted && !termsOk() && state.mode !== 'dir' && !Nav.active && !SOS.open && $('sheet').classList.contains('hidden')) askTerms(); }
};
gate.set(!termsOk());
// Das Wichtigste steht sichtbar beim Häkchen, auch die Haftung: versteckte, ungewöhnliche Klauseln gelten nicht (§ 864a ABGB)
const termsKey = () => `<ul class="tmkey"><li>Karte und Routen können falsch, unvollständig oder veraltet sein.</li><li>Sperren, Schilder und die Pistenrettung vor Ort gehen immer vor.</li><li>Ein Hang ohne Farbe oder mit Verbauungen ist nicht automatisch sicher.</li><li>Bei Verletzungen haften wir nach dem Gesetz, für andere Schäden nur bei Vorsatz oder grober Fahrlässigkeit.</li></ul>`;
// Ein Tipp statt Häkchen + Knopf (Flo 1.1.: zu viel zu bestätigen): der Text steht direkt über dem Knopf, der „Bestätigen“ heißt
const termsBox = () => `<div class="tmok" id="tmOk"><span>Mit dem Knopf bestätigst du:</span> <b>Ich fahre auf eigenes Risiko und akzeptiere die</b> <a href="nutzungsbedingungen.html#${I18N.lang}" target="_blank">Nutzungsbedingungen.</a></div>`;
function takeTerms() { localStorage.setItem(TERMS_KEY, TERMS_VER); gate.done(); }
// Wer die App schon kennt, bestätigt nur die Bedingungen (Sprache und Mitmachen sind schon beantwortet)
function showTerms() {
  sheet(`<h2>${localStorage.getItem(TERMS_KEY) ? 'Neue Nutzungsbedingungen' : 'Bitte einmal bestätigen'}</h2>
    <div class="beta">
      ${termsKey()}
      ${termsBox()}
      <button class="btn primary wide" id="tmGo">Bestätigen und weiter</button>
    </div>`);
  $('sheet').classList.add('expanded');
  $('tmGo').onclick = () => { takeTerms(); hideSheet(); startGps(); routeAfterTerms(); };
}
const askTerms = () => { if (!termsOk()) gate.set(true); if (firstRun()) showWelcome(); else showTerms(); };
// Wollte jemand schon eine Route, wird sie nach dem Bestätigen gerechnet
const routeAfterTerms = () => { if (state.mode === 'dir' && state.to) computeRoute(); };
function showWelcome() {
  sheet(`<h2>Willkommen bei A2B Ski</h2>
    <div class="beta welcome">
      ${langButtons()}
      <div class="betabox"><ul class="tmkey"><li>Testversion: Karte, Routen und Hangfarben können falsch sein.</li><li>Sperren und Schilder vor Ort gehen immer vor.</li><li>Bei Verletzungen haften wir nach dem Gesetz, für andere Schäden nur bei Vorsatz oder grober Fahrlässigkeit.</li></ul></div>
      <label class="riskchk"><input type="checkbox" id="wShare"><span><b>Freiwillig:</b> <span>Fahrten anonym senden, damit die Routen besser werden. Jederzeit abschaltbar.</span> <a href="datenschutz.html" target="_blank">Datenschutz</a></span></label>
      ${termsBox()}
      <button class="btn primary wide" id="wGo">Bestätigen und los</button>
      <div class="sm muted wloc">Danach fragt das Handy nach deinem Standort: bitte „Erlauben“.</div>
    </div>`);
  $('sheet').classList.add('expanded'); // ganz offen: Knöpfe ohne Scrollen sichtbar
  bindLang(() => showWelcome()); // Sprache wechseln: Blatt bleibt offen, gleich übersetzt
  // Fahrten senden ist freiwillig und ein eigenes Häkchen (Flo 29.12.: nur ein Startknopf; kein vorab gesetztes Häkchen, DSGVO/EuGH Planet49)
  $('wGo').onclick = () => {
    takeTerms();
    const rec = $('wShare').checked;
    localStorage.setItem('skinavi.lang', I18N.lang); localStorage.setItem(BETA_KEY, '1');
    REC.setConsent(rec); if (rec) { REC.set(true); toast('Danke fürs Mitmachen!'); }
    hideSheet(); $('btnLocate').classList.remove('pulse');
    // alles aus diesem einen Tipp heraus anfragen (iOS fragt nur nach einem Tippen)
    if (!compassAsks()) startCompass(); // iPhone fragt dafür extra nach → erst beim Tippen auf ◎ (Flo 1.1.: weniger bestätigen)
    try { Nav.unlock(); } catch (e) {}
    pendingArea = !areaPinned();
    if (navigator.geolocation) { if (pendingArea) searchArea(); wantCenter = true; navigator.geolocation.getCurrentPosition(onGps, onGpsErr, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }); startGps(); } else if (pendingArea) { pendingArea = false; chooseArea('Ich habe keinen Standort bekommen.'); }
    routeAfterTerms();
  };
}
function firstRunNext() { if (!localStorage.getItem(BETA_KEY)) showBeta(() => { if (!REC.asked) showJoin(); }); else if (!REC.asked) showJoin(); }
function showAbout() {
  sheet(`<h2>Über A2B Ski</h2>
    <div class="about">
      <div class="betabox"><b id="abVer">Testversion ${esc(window.SKINAVI_VER)}.</b> Routen, Pistenzustand und Lawinen-Einschätzung sind <b>nur Hinweise</b>. Es gelten immer Sperren, Markierungen und der Pistendienst vor Ort.</div>
      <h3>App weitergeben</h3>
      <div class="qrbox"><img src="qr.svg" alt="QR-Code a2bski.pages.dev" width="180" height="180"><div class="sm muted">Freunde scannen den Code mit der Handykamera.</div><div class="notranslate"><b>a2bski.pages.dev</b></div></div>
      <button class="btn wide" id="abShare">${ico('web')} Link teilen</button>
      <h3>Kontakt</h3>
      <button class="btn primary wide" id="abFb">${ico('chat')} Feedback direkt aus der App</button>
      <div class="sm muted">Dein Feedback geht direkt und nur an den Entwickler, es ist nirgends öffentlich sichtbar. Wenn du eine Antwort möchtest, schreib dort freiwillig deinen Namen oder Kontakt dazu.</div>
      <h3>Daten</h3>
      <div class="sm muted">Pisten, Lifte, Hütten: © OpenStreetMap-Mitwirkende (ODbL), aufbereitet von OpenSkiMap. Karte: OpenFreeMap. Gelände: Mapzen/AWS Terrain Tiles. Wetter: Open-Meteo. Lawinen: avalanche.report und lawinen-warnung.eu. Weitere Orte: Overture Maps Foundation (CDLA-Permissive-2.0). A2B Ski ist ein privates Projekt und gehört nicht zu Ski Arlberg, Ski amadé oder den Liftgesellschaften.</div>
      <div class="sm muted">Fußwege: routing.openstreetmap.de (FOSSGIS). Ortssuche: Nominatim. Bus: Fahrplandaten der Mobilitätsverbünde Österreich (CC BY 4.0). Event-Fotos: Wikimedia Commons, Urheber und Lizenz beim Foto.</div>
      <div class="sm muted">Lawinenbericht Tirol: Lawinenwarndienst des Landes Tirol (CC BY 4.0).${riskOn() ? ' „Gefahr pro Hang“ und die Simulation rechnet A2B Ski selbst, sie sind nicht amtlich.' : ''}</div>
      ${riskOn() ? '<div class="sm muted notranslate">Baumhöhen: Meta und World Resources Institute, Canopy Height Maps v2 (2026), <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>, bearbeitet; Bilder © 2016 Vantor.</div>' : ''}
      <div class="sm muted notranslate">Lawinenverbauungen, Felskanten: © OpenStreetMap-Mitwirkende (ODbL)${Bauten.stand ? ', ' + Bauten.stand : ''}. Luftbild: <a href="https://basemap.at" target="_blank" rel="noopener">Datenquelle: basemap.at</a> (CC BY 4.0).</div>
      <div class="sm muted notranslate">Datenquelle: Mobilitätsverbünde Österreich OG – data.mobilitaetsverbuende.at<br>© offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich<br><a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL</a> · <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a> · <a href="https://cdla.dev/permissive-2-0/" target="_blank" rel="noopener">CDLA-Permissive-2.0</a> · <a href="https://docs.overturemaps.org/attribution" target="_blank" rel="noopener">Overture</a> · <a href="https://lawinen.report" target="_blank" rel="noopener">lawinen.report</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">OpenStreetMap: Fix the map</a></div>
      ${ownerHtml() ? `<h3>Impressum</h3><div class="sm notranslate">${ownerHtml()}</div>` : ''}
      <div class="actions"><a class="btn" href="nutzungsbedingungen.html#${I18N.lang}" target="_blank">Nutzungsbedingungen</a><a class="btn" href="datenschutz.html" target="_blank">Datenschutz</a></div>
    </div>`);
  $('abFb').onclick = () => showFeedback();
  let taps = 0; $('abVer').onclick = () => { if (++taps >= 5) { taps = 0; showUnlock(); } }; // versteckter Zugang für Flo
  $('abShare').onclick = async () => {
    const url = 'https://a2bski.pages.dev', text = 'A2B Ski – Navi für Pisten und Lifte';
    USE.x('feat', 'App geteilt');
    if (navigator.share) { try { await navigator.share({ title: 'A2B Ski', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch (e) { toast(url); }
  };
}
function showJoin() {
  sheet(`<h2>Hilf mit, A2B Ski besser zu machen</h2>
    <div class="join">
      <p>A2B Ski ist in der Testphase. Wenn du magst, zeichnet die App deine Fahrten auf und schickt sie <b>anonym</b> an uns: GPS-Spur, gewählte Routen, Ansagen und Fehler. Daraus sehen wir, wo die Navigation daneben liegt.</p>
      <ul><li>Kein Name, keine Telefonnummer, nur eine zufällige Geräte-Kennung</li><li>Jederzeit in den Einstellungen abschaltbar</li><li>„Meine Daten löschen“ entfernt alles auf dem Server</li></ul>
      <p class="sm muted">Während der Aufzeichnung bleibt der Bildschirm an (braucht etwas mehr Akku). <a href="datenschutz.html" target="_blank">Datenschutz</a></p>
      <button class="btn primary wide" id="joinYes">Ja, Fahrten anonym senden</button>
      <button class="btn wide" id="joinNo">Nein danke</button>
    </div>`);
  $('joinYes').onclick = () => { REC.setConsent(true); REC.set(true); startGps(); hideSheet(); toast('Danke! Aufzeichnung läuft.'); };
  $('joinNo').onclick = () => { REC.setConsent(false); hideSheet(); };
}
const FB_CATS = [['route', 'Route falsch'], ['nav', 'Navigation/Ansage'], ['ui', 'Bedienung'], ['data', 'Piste/Lift/Hütte fehlt'], ['idea', 'Idee'], ['other', 'Sonstiges']];
function showFeedback(cat) {
  const sel = cat || 'route';
  sheet(`<h2>Feedback</h2>
    <div class="fb">
      <p class="fbintro">Was ist passiert, was fehlt, was wäre besser? Ein Foto oder Screenshot hilft sehr. Dein Feedback sieht nur der Entwickler.</p>
      <div class="fbcats">${FB_CATS.map(([k, t]) => `<button data-c="${k}" class="chip ${k === sel ? 'on' : ''}">${t}</button>`).join('')}</div>
      <textarea id="fbText" rows="5" maxlength="4000" placeholder="Was passt, was nicht? Je genauer, desto besser (z. B. „Bei der Abzweigung unter der Galzig-Bergstation sagt sie links, es geht aber rechts“)."></textarea>
      <label class="btn wide fbphoto" id="fbPhotoBtn"><input type="file" accept="image/*" id="fbImg" hidden>📷 <span>Foto oder Screenshot anhängen</span></label>
      <div id="fbPrev" class="fbprev hidden"><img alt=""><button class="btn" id="fbImgDel">Foto entfernen</button></div>
      <label class="fbchk"><input type="checkbox" id="fbCtx" checked> Standort, aktuelle Route und letzte App-Ereignisse mitschicken</label>
      <input id="fbContact" type="text" maxlength="200" placeholder="Name oder Kontakt (freiwillig, für Rückfragen)" value="${esc(localStorage.getItem('skinavi.fbContact') || '')}">
      <button class="btn primary wide" id="fbSend">Senden</button>
      <div class="sm muted">Geht auch offline: dann wird es später gesendet. <a href="datenschutz.html" target="_blank">Datenschutz</a></div>
    </div>`);
  let c = sel, img = null;
  $('fbImg').onchange = async e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try { img = await shrinkPhoto(f); $('fbPrev').querySelector('img').src = img; $('fbPrev').classList.remove('hidden'); $('fbPhotoBtn').classList.add('hidden'); }
    catch (err) { img = null; toast('Foto konnte nicht gelesen werden'); }
  };
  $('fbImgDel').onclick = () => { img = null; $('fbImg').value = ''; $('fbPrev').classList.add('hidden'); $('fbPhotoBtn').classList.remove('hidden'); };
  document.querySelectorAll('.fbcats button').forEach(b => b.onclick = () => { c = b.dataset.c; document.querySelectorAll('.fbcats button').forEach(x => x.classList.toggle('on', x === b)); });
  $('fbSend').onclick = async () => {
    const text = $('fbText').value.trim();
    if (!text) { toast('Bitte kurz beschreiben, was los ist.'); $('fbText').focus(); return; }
    const contact = $('fbContact').value.trim(); localStorage.setItem('skinavi.fbContact', contact);
    const body = { dev: REC.dev(), cat: c, text, contact, ver: window.SKINAVI_VER, lang: I18N.lang, ua: navigator.userAgent };
    if (img) body.img = img;
    if ($('fbCtx').checked) {
      body.pos = me ? me.map(x => +x.toFixed(5)) : null;
      body.to = state.to ? { name: state.to.name, c: state.to.coord && state.to.coord.map(x => +x.toFixed(5)) } : null;
      const a = state.alts && state.alts[state.sel];
      body.route = a ? { id: a.id, min: Math.round(a.route.time / 60), steps: a.route.steps.map(st => st.label) } : null;
      body.ev = REC.recent(60);
    }
    $('fbSend').disabled = true;
    const ok = await sendFeedback(body); USE.x('feat', 'Feedback gesendet');
    toast(ok ? 'Danke, Feedback ist angekommen!' : 'Gespeichert, wird gesendet, sobald Netz da ist.');
    hideSheet();
  };
}
// Foto fürs Feedback verkleinern: längste Seite max. 1280 px, JPEG ≈ 100–300 KB (passt in die Datenbank und übers Handynetz)
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    let max = 1280, q = 0.72, out = '';
    for (let k = 0; k < 4; k++) {
      const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
      cv.width = Math.round(im.naturalWidth * s); cv.height = Math.round(im.naturalHeight * s);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      out = cv.toDataURL('image/jpeg', q); if (out.length < 600000) break; max *= 0.8; q -= 0.08;
    }
    return out;
  } finally { URL.revokeObjectURL(url); }
}
async function sendFeedback(body) {
  try { const r = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (r.ok) return true; if (r.status === 400 || r.status === 413) return true; } catch (e) {}
  const qq = JSON.parse(localStorage.getItem('skinavi.fbq') || '[]'); qq.push(body);
  try { localStorage.setItem('skinavi.fbq', JSON.stringify(qq.slice(-20))); } catch (e) { try { localStorage.setItem('skinavi.fbq', JSON.stringify(qq.slice(-20).map(b => Object.assign({}, b, { img: undefined })))); } catch (e2) {} } // Handyspeicher voll → Fotos weglassen
  return false;
}
async function flushFeedback() {
  const qq = JSON.parse(localStorage.getItem('skinavi.fbq') || '[]'); if (!qq.length || !navigator.onLine) return;
  localStorage.removeItem('skinavi.fbq');
  for (const b of qq) await sendFeedback(b);
}
window.addEventListener('online', flushFeedback); setTimeout(flushFeedback, 5000);
$('fbChip').innerHTML = ico('chat') + '<span>Feedback</span>';
$('fbChip').onclick = () => showFeedback();
$('brand').onclick = () => showAbout();
// Sprache gut sichtbar: Flagge oben in der Suchleiste, große Knöpfe; beim allerersten Start einmal fragen
function langButtons() {
  return `<div class="langs notranslate">${Object.entries(I18N.LANGS).map(([k, v]) => `<button data-l="${k}" class="${k === I18N.lang ? 'on' : ''}"><span class="fl">${v.flag}</span>${v.name}</button>`).join('')}</div>`;
}
function bindLang(after) {
  document.querySelectorAll('.langs button').forEach(b => b.onclick = () => {
    if (b.dataset.l !== I18N.lang) { I18N.set(b.dataset.l); localStorage.removeItem('skinavi.voice'); Nav.resetVoice(); }
    updLangBtn(); if (after) after(); else hideSheet();
  });
}
function updLangBtn() { const L = I18N.LANGS[I18N.lang]; $('btnLang').innerHTML = `<span class="fl">${L.flag}</span>${I18N.lang.toUpperCase()}`; }
function showLang() { sheet(`<h2 class="notranslate">Sprache · Language · Taal · Idioma</h2>${langButtons()}<div class="sm muted">Ansagen und Anzeige · voice and screen · stem en scherm · voz y pantalla</div>`); bindLang(() => { hideSheet(); if (needWelcome()) setTimeout(showWelcome, 400); }); }
updLangBtn();
$('btnLang').onclick = showLang;
// Sprechtempo ist fest (natürlich klingend); früher gespeicherte Werte zurücksetzen
localStorage.removeItem('skinavi.rate');
$('toSlope').onclick = goToSlope;
// ---------- Auswahlleiste: Kategorien sofort aus den Karten-Daten (offline), sortiert nach Entfernung ----------
const CHIP_CATS = { eat: ['hut', 'restaurant', 'fast_food', 'cafe'], cafe: ['cafe'], toilets: ['toilets'], hut: ['hut'], food: ['restaurant', 'fast_food', 'cafe'], apres: ['bar', 'pub'], ski_school: ['ski_school'], sports: ['sports'], hotel: ['hotel', 'flat'], parking: ['parking'], health: ['health'], shop: ['shop'], bank: ['bank'], church: ['church'] };
function setChip(el) { document.querySelectorAll('#chips .chip').forEach(c => c.classList.toggle('on', c === el)); if (el && !el.isConnected) el.classList.add('on'); // Kategorie aus der Suche (ohne Chip)
 if (el) el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }
function poiFocus(cats, apres) { // Karte: nur diese Kategorie zeigen, auch weiter herausgezoomt (apres: dazu die geprüften Après-Ski-Lokale)
  if (!map.getLayer('poi')) return;
  map.setFilter('poi', cats ? apres ? ['any', ['==', ['get', 'ap'], 1], ['in', ['get', 'cat'], ['literal', cats]]] : ['in', ['get', 'cat'], ['literal', cats]] : ['>=', ['zoom'], ['get', 'z']]);
  map.setLayerZoomRange('poi', cats ? 10 : 11.5, 24);
}
const fmtDist = m => m < 950 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(m < 9500 ? 1 : 0).replace('.', ',') + ' km';
function openNow(h) { // einfache OSM-Öffnungszeiten (Mo-Fr 09:00-18:00; Sa 10:00-12:00 …): true/false, null = unklar
  if (!h || /PH|SH|week|\[|"|sunrise|sunset/.test(h)) return null;
  if (h.trim() === '24/7') return true;
  const D = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], now = new Date(), wd = D[now.getDay()], hm = now.getHours() * 60 + now.getMinutes();
  let res = false, any = false;
  for (const part of h.split(';')) {
    const m = part.trim().match(/^((?:[A-Z][a-z](?:-[A-Z][a-z])?,?)+)?\s*(off|(?:\d\d:\d\d-\d\d:\d\d,?\s*)+)$/); if (!m) return null;
    const days = m[1] ? m[1].split(',').some(r => { const [a, b] = r.split('-'); const ia = D.indexOf(a), ib = D.indexOf(b || a), i = D.indexOf(wd); return ia <= ib ? i >= ia && i <= ib : i >= ia || i <= ib; }) : true;
    if (!days) continue; any = true;
    if (m[2] === 'off') { res = false; continue; }
    res = m[2].split(',').some(r => { const [s, e] = r.trim().split('-').map(t => +t.slice(0, 2) * 60 + +t.slice(3)); return e > s ? hm >= s && hm < e : hm >= s || hm < e; });
  }
  return any ? res : false;
}
async function showCategory(ch, tries = 0) {
  if (ch.classList.contains('on') && !tries) { goBack(); return; }
  if (ch.dataset.cat !== 'bus' && !SkiPOI.all().length && tries < 10) { setChip(ch); setTimeout(() => showCategory(ch, tries + 1), 600); return; } // Ortsdaten laden noch
  const cat = ch.dataset.cat, label = ch.dataset.label;
  if (cat === 'apres') { Apres.show(ch); return; }
  suggestOpen = false; $('suggest').classList.add('hidden'); q.blur();
  state.mode = 'list'; setChip(ch); $('btnBack').classList.remove('hidden');
  setMarker('goal', null); setMarker('start', null); clearRoute();
  const ref = me && meInArea() ? me : map.getCenter().toArray(), fromMe = ref === me;
  let items = [];
  if (cat === 'skiroute') { // Skirouten (gelb-schwarz): Liste nach Entfernung, Routenplanung bevorzugt sie ab jetzt
    localStorage.setItem('skinavi.freeride', '1');
    const seen = new Set();
    items = INDEX.filter(it => it.kind === 'piste' && it.diff === 4 && !seen.has(it.name) && seen.add(it.name)).map(it => ({ ...it, d: SkiGraph.dist(ref, it.coord) }));
  } else if (cat === 'bus') {
    if (!AREA.files.bus) { showSkibus(); return; }
    try { await BUS.load(); busLayer(); } catch (e) { toast('Busdaten nicht erreichbar'); }
    if (BUS.ready()) items = BUS.stopsGeo().features.map(f => ({ ...busPlace(f.properties.i), d: SkiGraph.dist(ref, f.geometry.coordinates) }));
  } else {
    const cats = CHIP_CATS[cat] || [cat];
    poiFocus(cats);
    items = SkiPOI.all().map((o, i) => ({ o, i })).filter(x => cats.includes(x.o.cat) && (x.o.n || cat === 'parking' || cat === 'toilets'))
      .map(x => ({ ...SkiPOI.place(x.i), d: SkiGraph.dist(ref, x.o.c), open: openNow(x.o.opening_hours) }));
  }
  items.sort((a, b) => a.d - b.d); items = items.slice(0, 40);
  const draw = extra => {
    if (state.mode !== 'list' || !ch.classList.contains('on')) return;
    const all = items.concat(extra || []);
    sheet(`<h2>${ico(ch.dataset.ic || 'pin')} ${esc(label)}</h2>
      <div class="sm muted lsub">${fromMe ? 'Nach Entfernung von deinem Standort' : 'Nach Entfernung von der Kartenmitte'} · ${all.length} Treffer</div>
      <ul class="clist">${all.map((it, k) => `<li data-k="${k}"><span class="ic k-${EMO[it.icon] || 'pin'}">${ico(it.icon)}</span><span class="cl"><div class="t">${esc(it.name)}</div><div class="s">${esc(it.sub || '')}${it.open === true ? ' · <b class="opn">geöffnet</b>' : it.open === false ? ' · <span class="cls">geschlossen</span>' : ''}</div></span><span class="cd">${it.d != null ? fmtDist(it.d) : ''}</span></li>`).join('')}</ul>
      ${all.length ? '' : '<div class="sm">Hier in der Nähe nichts gefunden.</div>'}${cat === 'skiroute' ? `<div class="sm frnote">⚠ Skirouten sind markiert und gesichert, aber nicht präpariert. Nur bei guter Sicht und mit Können. Deine Routen führen ab jetzt bevorzugt über Skirouten (im Routenblatt abschaltbar).</div>` : ''}`);
    document.querySelectorAll('.clist li').forEach(li => li.onclick = () => { setChip(null); poiFocus(null); showPlace(all[+li.dataset.k]); });
    // Karte so zoomen, dass die nächsten Treffer sichtbar sind
    const near = all.slice(0, 6).map(x => x.coord);
    if (near.length && !extra) { const b = new maplibregl.LngLatBounds(ref, ref); near.forEach(c => b.extend(c)); map.fitBounds(b, { padding: { top: 140, bottom: Math.round(innerHeight * 0.5), left: 40, right: 60 }, maxZoom: 15.5, duration: 700 }); }
  };
  draw();
  // Ergänzend online (OpenStreetMap-Suche): Treffer, die in den Karten-Daten fehlen
  if (cat !== 'bus' && cat !== 'skiroute' && ch.dataset.q) try {
    const r = await SkiSearch.searchRemote(ch.dataset.q);
    const extra = r.filter(x => !items.some(it => SkiGraph.dist(it.coord, x.coord) < 120) && (cat !== 'hut' || G.near(x.coord, 400).length)) // Hütten nur im Skigebiet
      .map(x => ({ ...x, d: SkiGraph.dist(ref, x.coord) })).sort((a, b) => a.d - b.d);
    if (extra.length) { items = items.concat(extra).sort((a, b) => a.d - b.d); draw([]); }
  } catch (e) {}
}
document.querySelectorAll('.chip[data-cat]').forEach(ch => ch.onclick = () => showCategory(ch));


// ---------- Skigebiet wechseln ----------
function areaButtons() {
  return `<div class="areas">${Object.entries(AREAS).map(([k, a]) => `<button class="areab ${k === AREA_ID ? 'on' : ''}" data-area="${k}"><b class="notranslate">${esc(a.name)}</b><span class="notranslate">${esc(a.sub)}</span></button>`).join('')}</div>`;
}
function bindArea(same) {
  document.querySelectorAll('[data-area]').forEach(b => b.onclick = () => { if (b.dataset.area === AREA_ID) { setArea(AREA_ID, true); if (same) same(); } else { USE.x('feat', 'Gebiet: ' + b.dataset.area); setArea(b.dataset.area, true); } });
}
function showAreas() {
  state.mode = 'place'; state.place = null; $('btnBack').classList.remove('hidden');
  sheet(`<h2>${ico('layers')} Skigebiet wählen</h2>${areaButtons()}`);
  bindArea(goBack);
}
$('areaChip').innerHTML = `${ico('layers')}<span class="notranslate">${esc(AREA.name)}</span> ▾`;
$('areaChip').onclick = showAreas;
// Erster Start: warten auf den Standort, Gebiet jederzeit selbst wählbar
function searchArea() {
  sheet(`<h2>${ico('locate')} Suche deinen Standort …</h2><div class="sub">Bitte „Erlauben“ tippen. Dein Skigebiet öffnet sich dann von selbst.</div><button class="btn wide" id="arSelf">Skigebiet selbst wählen</button>`);
  $('arSelf').onclick = () => { pendingArea = false; wantCenter = false; chooseArea(''); };
}
function chooseArea(why) {
  sheet(`<h2>Wo fährst du?</h2>${why ? `<div class="sub">${esc(why)}</div>` : ''}${areaButtons()}<div class="sm muted">Oben kannst du jederzeit umschalten.</div>`);
  bindArea(hideSheet);
}
// Nach dem automatischen Wechsel (Seite lädt neu): Standort gleich weiterverwenden und sagen, was passiert ist
function afterAreaSwitch() {
  let c = null; try { c = JSON.parse(sessionStorage.getItem('skinavi.areaPos')); sessionStorage.removeItem('skinavi.areaPos'); } catch (e) {}
  if (!c || Date.now() - c.t > 60000) return;
  wantCenter = true; onGps({ coords: { longitude: c.p[0], latitude: c.p[1], accuracy: c.a }, timestamp: c.t });
  toast(`Standort erkannt: ${AREA.name}. Oben kannst du umschalten.`);
  if (c.welcome && !compassAsks()) startCompass();
}
// Standort liegt im anderen Gebiet: gleich wechseln. Selbst umgeschaltet → bleiben. Schon mitten in einer Route → fragen (nie während der Navigation)
function offerArea(c) {
  const k = areaAt(c); if (!k || k === AREA_ID || Nav.active) return false;
  if (areaPinned()) return false;
  if (!areaChosen() || (!state.to && !state.place && state.mode !== 'dir' && state.mode !== 'pick' && $('sheet').classList.contains('hidden'))) {
    try { sessionStorage.setItem('skinavi.areaPos', JSON.stringify({ p: c, a: lastAcc, t: meFix.t, welcome: !areaChosen() })); } catch (e) {}
    setArea(k); return true;
  }
  sheet(`<h2>Du bist im Gebiet <span class="notranslate">${esc(AREAS[k].name)}</span></h2><div class="sub">Karte, Routen und Wetter dafür laden?</div>
    <div class="actions"><button class="btn primary" id="arYes">Ja, wechseln</button><button class="btn" id="arNo">Nein, hier bleiben</button></div>`);
  $('arYes').onclick = () => setArea(k); $('arNo').onclick = hideSheet;
  return true;
}
// Gebiet ohne Fahrplan in der App: offizielle Skibus-Pläne verlinken
// Langer Fußweg (z. B. Altenmarkt → Flachau, keine Pistenverbindung) → auf den Skibus hinweisen
function skibusHint(walkM) {
  if (!AREA.skibus || walkM < 2000 || (state.alts || []).some(x => x.bus)) return '';
  return `<div class="lifthint warn">${ico('bus')}<span><span>Zu Fuß ist das weit. Hier fährt ein Skibus:</span> <a href="#" onclick="showSkibus();return false">Skibus-Fahrpläne</a></span></div>`;
}
function showSkibus() {
  sheet(`<h2>${ico('bus')} Skibus</h2><div class="sub">${esc(AREA.skibus.note)}</div>
    ${AREA.skibus.links.map(([t, d, u]) => `<a class="btn wide skib" href="${esc(u)}" target="_blank" rel="noopener"><b class="notranslate">${esc(t)}</b>${d ? `<span class="notranslate">${esc(d)}</span>` : ''}</a>`).join('')}`);
}

// ---------- Events (nur offizielle Quellen, mit Link) ----------
let EVENTS = null;
const loc = (o, k) => (I18N.lang !== 'de' && (o[k + '_' + I18N.lang] || (I18N.lang === 'es' && o[k + '_en']))) || o[k]; // Spanisch: sonst Englisch // übersetztes Feld, sonst Deutsch
async function loadEvents() { if (!EVENTS) EVENTS = await (await fetch(AREA.files.events)).json(); return EVENTS; }
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function eventsOn(day) { // alle Termine an einem Tag (YYYY-MM-DD)
  const wd = new Date(day + 'T12:00').getDay();
  return EVENTS.events.filter(e => (e.d && e.d.includes(day)) || (e.frm && day >= e.frm && day <= e.to && (e.daily || e.weekly === wd || (e.wd && e.wd.includes(wd)))));
}
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], MON = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const EV_TOWNS = ['Alle', ...AREA.evTowns];
const isRegular = e => !!(e.frm && e.to && (new Date(e.to) - new Date(e.frm)) / 864e5 >= 13 && (e.daily || e.wd || (e.weekly != null && !e.d))); // laufende Angebote (jede Woche gleich)
function stillOn(e, now) { // heute schon vorbei? (Ende bekannt: Ende vorbei; nur Beginn: 3 h danach ausblenden)
  const hm = now.getHours() * 60 + now.getMinutes(), m = (e.time || '').match(/(\d\d):(\d\d)(?:–(\d\d):(\d\d))?/); if (!m) return true;
  return m[3] ? +m[3] * 60 + +m[4] > hm : +m[1] * 60 + +m[2] + 180 > hm;
}
function eventsToday() { if (!EVENTS) return []; const now = new Date(); return eventsOn(ymd(now)).filter(e => stillOn(e, now)); }
const srcName = u => /instagram\.com/.test(u) ? 'Instagram' : /skiarlberg\.at/.test(u) ? 'Ski Arlberg' : /lechzuers\.com/.test(u) ? 'Lech Zürs Tourismus' : /stantonamarlberg\.com/.test(u) ? 'St. Anton Tourismus' : /alpenregion\.at/.test(u) ? 'Klostertal Tourismus' : /arlbergerbergbahnen/.test(u) ? 'Arlberger Bergbahnen' : /snow-space\.com/.test(u) ? 'Snow Space Salzburg' : /radstadt\.com/.test(u) ? 'Radstadt Tourismus' : /montepopolo\.at/.test(u) ? 'monte popolo' : 'Quelle';
let evTown = 'Alle', evShowRegular = false;
async function showEvents(town) {
  try { await loadEvents(); } catch (e) { toast('Events nicht erreichbar (offline?)'); return; }
  if (town) evTown = town;
  suggestOpen = false; $('suggest').classList.add('hidden');
  state.mode = 'events'; setChip($('evChip')); poiFocus(null); $('btnBack').classList.remove('hidden');
  const t = evTown, now = new Date();
  const inTown = e => t === 'Alle' || e.town === t;
  const card = e => {
    const i = EVENTS.events.indexOf(e), im = EVENTS.images && EVENTS.images[e.img];
    return `<article class="evr">${im ? `<div class="evth" style="background-image:url('${esc(im.u)}')"></div>` : ''}
      <div class="evbody"><div class="evtop"><span class="evtime notranslate">${e.time ? esc(e.time) : 'ganztags'}</span><span class="evtown">${esc(e.town)}</span></div>
      <div class="evn notranslate">${esc(loc(e, 't'))}</div>
      <div class="evp">${ico('pin')} <span class="notranslate">${esc(e.place)}</span></div>${e.info ? `<div class="evi notranslate">${esc(loc(e, 'info'))}</div>` : ''}
      <div class="eva">${e.c ? `<button class="btn sm primary" data-go="${i}">➜ Hin</button>` : `<button class="btn sm" data-find="${i}">Auf Karte</button>`}<a class="btn sm" href="${esc(e.src)}" target="_blank" rel="noopener">${srcName(e.src)}</a></div>
      ${im ? `<div class="evcr">Symbolfoto: <a href="${esc(im.page)}" target="_blank" rel="noopener">${esc(im.by)}, ${esc(im.lic)}</a></div>` : ''}</div></article>`;
  };
  let html = '', n = 0;
  for (let k = 0; k < 28; k++) {
    const d = new Date(now); d.setDate(now.getDate() + k);
    let list = eventsOn(ymd(d)).filter(inTown).filter(e => !isRegular(e));
    if (k === 0) list = list.filter(e => stillOn(e, now));
    if (!list.length) continue;
    list.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    const lbl = k === 0 ? 'Heute' : k === 1 ? 'Morgen' : WD[d.getDay()] + ', ' + d.getDate() + '. ' + MON[d.getMonth()];
    html += `<div class="evday">${lbl}${k > 1 ? '' : ` <span>${WD[d.getDay()]}, ${d.getDate()}. ${MON[d.getMonth()]}</span>`}</div>` + list.map(card).join('');
    n += list.length;
  }
  // Regelmäßige Angebote (jede Woche / täglich) gesammelt, damit sie die Tagesliste nicht verstopfen
  const reg = EVENTS.events.filter(inTown).filter(isRegular).filter(e => e.to >= ymd(now));
  const when = e => e.daily ? 'täglich' : e.wd ? e.wd.length >= 5 ? 'täglich außer ' + [0, 1, 2, 3, 4, 5, 6].filter(x => !e.wd.includes(x)).map(x => WD[x]).join(' + ') : e.wd.map(x => WD[x]).join(', ') : 'jeden ' + ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'][e.weekly];
  const regHtml = reg.length ? `<button class="evreg" id="evReg">${ico('calendar')}<span><b>Jede Woche</b> · ${reg.length} regelmäßige Angebote</span><span class="gchev">${evShowRegular ? '▾' : '›'}</span></button>
    ${evShowRegular ? reg.map(e => card({ ...e, time: when(e) + (e.time ? ' · ' + e.time : '') })).join('') : ''}` : '';
  sheet(`<h2>${ico('calendar')} Events ${AREA.at}</h2>
    <div class="evtabs">${EV_TOWNS.map(x => `<button class="chip ${x === t ? 'on' : ''}" data-town="${x}">${x}</button>`).join('')}</div>
    ${regHtml}
    ${n ? html : '<div class="sm">In den nächsten 4 Wochen keine weiteren Termine in den offiziellen Kalendern gefunden.</div>'}
    <div class="disc"><span class="notranslate">${esc(loc(EVENTS, 'note'))}</span> Stand ${EVENTS.updated.split('-').reverse().join('.')}.<br>${EVENTS.links.map(l => `<a class="notranslate" href="${esc(loc(l, 'u'))}" target="_blank" rel="noopener">${esc(loc(l, 'n'))}</a>`).join(' · ')}</div>`);
  if ($('evReg')) $('evReg').onclick = () => { evShowRegular = !evShowRegular; showEvents(); };
  document.querySelectorAll('.evtabs [data-town]').forEach(b => b.onclick = () => showEvents(b.dataset.town));
  const tab = document.querySelector('.evtabs .chip.on'); if (tab) tab.scrollIntoView({ inline: 'center', block: 'nearest' });
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { const e = EVENTS.events[+b.dataset.go]; setChip(null); showPlace({ name: e.place, sub: e.t, coord: e.c, icon: '📅' }); });
  document.querySelectorAll('[data-find]').forEach(b => b.onclick = async () => {
    const e = EVENTS.events[+b.dataset.find]; toast('Suche ' + e.place + ' …');
    const townQ = AREA.evQuery[e.town] || e.town;
    try { const r = (await SkiSearch.searchRemote(e.place + (e.place.includes(e.town) ? '' : ' ' + townQ)))[0] || (await SkiSearch.searchRemote(townQ))[0];
      if (r) { setChip(null); showPlace({ ...r, name: e.place, sub: e.t + (r.name !== e.place ? ' · ungefähr: ' + r.name : '') }); } else toast('Ort nicht gefunden');
    } catch (x) { toast('Suche nicht erreichbar (offline?)'); }
  });
}
function evBadge() { const n = eventsToday().length, c = $('evChip'); c.innerHTML = ico('calendar') + '<span>Events</span>' + (n ? `<b class="badge">${n} heute</b>` : ''); }
$('evChip').innerHTML = ico('calendar') + '<span>Events</span>';
$('evChip').onclick = () => { if ($('evChip').classList.contains('on')) goBack(); else showEvents(); };
loadEvents().then(evBadge).catch(() => {});
// ---------- Ort ----------
function showPlace(p) {
  p = Apres.enrich(p);
  setChip(null); poiFocus(null);
  state.mode = 'place'; state.place = p;
  q.value = p.name; $('btnClear').classList.remove('hidden'); $('btnBack').classList.remove('hidden');
  setMarker('goal', p.coord); setMarker('start', null); clearRoute();
  map.easeTo({ center: p.coord, zoom: Math.max(map.getZoom(), 14), duration: 700 });
  const pd = p.poi || (p.kind === 'poi-local' && p.poi);
  sheet(`<div class="ptitle"><span class="pic k-${EMO[p.icon] || 'pin'}">${ico(p.icon || '📍')}</span><div><h2>${esc(p.name)}</h2><div class="sub">${esc(p.sub || '')}</div></div></div>
    <div class="actions"><button class="btn primary" id="aRoute">➜ Route</button><button class="btn" id="aStart">Als Start</button>${p.seg && p.seg.kind === 'lift' && !/Bergstation/.test(p.name) ? '<button class="btn" id="aTop">Zur Bergstation</button>' : ''}${p.seg && p.seg.kind === 'lift' ? `<a class="btn" href="${liftStatusUrl(p.coord)}" target="_blank" rel="noopener">Live-Status</a>` : ''}</div>
    ${p.bau != null ? Bauten.html(p.bau) : ''}${Apres.placeHtml(p)}${pd ? SkiPOI.detailsHtml(pd) : ''}${p.busStop != null ? '<div id="busDep" class="busdep"></div>' : ''}`);
  if (p.busStop != null) busDepartures(p);
  Apres.bindPlace(p);
  simClear();
  if (p.seg && p.seg.kind !== 'lift') slopeInfo(p); else if (!p.seg && p.hang) hangInfo(p);
  if (p.seg && p.seg.kind === 'lift') { liftLive(p); liftVis(p); }
  if (p.lookup) reverseName(p);
  if ($('aTop')) $('aTop').onclick = () => { state.to = { name: p.name + ' Bergstation', sub: 'Bergstation', icon: '🚡', coord: p.seg.coords[p.seg.coords.length - 1] }; state.from = null; computeRoute(); };
  $('aRoute').onclick = () => { state.to = p; state.from = null; computeRoute(); };
  $('aStart').onclick = () => { state.from = p; state.to = null; state.mode = 'pick'; state.pick = 'to'; showDirUi(); openPick('to'); };
}

function liftLive(p) {
  const l = LiftLive.of(G.segs.indexOf(p.seg)); if (!l) return;
  const ph = LiftLive.phase(l), txt = PH_TXT[ph];
  const el = document.createElement('div'); el.className = 'llive ' + ph;
  el.innerHTML = `<i></i><b>${txt}</b>${l.h ? `<span class="notranslate">${esc(l.h.replace('-', '–'))}</span>` : ''}<span class="muted notranslate">skiarlberg.at, ${LiftLive.time()}</span>`;
  const nt = document.createElement('div'); nt.className = 'llnote'; nt.textContent = BOARD_NOTE;
  const a = document.querySelector('#sheetBody .actions'); if (a) a.before(el, nt);
}
// ---------- Anzeigetafel: alle Lifte mit offen/zu, antippen = Lift öffnen (Flo 26.12.) ----------
const PH_TXT = { open: 'Offen', closed: 'Geschlossen', over: 'Betriebsschluss', soon: 'Öffnet heute noch' }, PH_ORD = { closed: 0, over: 1, soon: 2, open: 3 };
const BOARD_NOTE = 'Am aktuellsten ist die Anzeigetafel an der Talstation.';
function liftChip() {
  const c = $('liftChip'); if (!AREA.liftLive) { c.classList.add('hidden'); return; }
  const n = LiftLive.list().filter(x => x.ph === 'closed').length;
  c.classList.remove('hidden'); c.innerHTML = ico('lift') + '<span>Lifte</span>' + (n ? `<b class="badge zu">${n} zu</b>` : '');
  if (c.classList.contains('on') && $('lbList')) boardRows();
}
function showBoard() {
  if (state.mode === 'dir') { clearRoute(); setMarker('start', null); $('dirhead').classList.add('hidden'); $('searchbar').classList.remove('hidden'); }
  state.mode = 'place'; state.place = null; setChip($('liftChip')); poiFocus(null); setMarker('goal', null); $('btnBack').classList.remove('hidden');
  sheet(`<h2>${ico('lift')} <span>Anzeigetafel Lifte</span></h2><div class="lifthint">${ico('eye')}<span>${BOARD_NOTE}</span></div>
    <input id="lbQ" class="lbq" type="search" placeholder="Lift suchen" autocomplete="off"><div id="lbList"></div>`);
  $('lbQ').oninput = boardRows; boardRows(); LiftLive.load();
}
function boardRows() {
  const all = LiftLive.list(), f = LiftLive.norm($('lbQ').value), n = s => LiftLive.norm(s);
  if (!all.length) { $('lbList').innerHTML = `<p class="sub">Gerade kein Live-Status da.</p><a class="btn" href="${liftStatusUrl(AREA.center)}" target="_blank" rel="noopener">Live-Status ansehen</a>`; return; }
  const rows = all.filter(x => !f || n(x.l.n).includes(f)).sort((a, b) => PH_ORD[a.ph] - PH_ORD[b.ph] || a.l.n.localeCompare(b.l.n, 'de'));
  $('lbList').innerHTML = `<div class="sub"><span>Abgefragt um</span> ${LiftLive.time()} · skiarlberg.at</div>` + (rows.map(x => `<button class="lbr ${x.ph}" data-lift="${x.i}"><i></i><b class="notranslate">${esc(x.l.n)}</b><span>${PH_TXT[x.ph]}</span><small class="notranslate">${esc(x.l.h.replace('-', '–'))}</small></button>`).join('') || '<p class="sub">Kein Lift gefunden</p>');
  document.querySelectorAll('[data-lift]').forEach(b => b.onclick = () => { const s = G.segs[+b.dataset.lift]; showPlace({ name: s.name, sub: (SkiGraph.LIFT_NAMES[s.liftType] || 'Lift') + ' · Talstation', icon: '🚡', coord: s.coords[0], seg: s }); });
}
$('liftChip').onclick = () => { if ($('liftChip').classList.contains('on')) goBack(); else { USE.x('feat', 'Anzeigetafel'); showBoard(); } };
// Geschlossene Lifte auf der Karte blassgrau, Name mit × in Rot (nur mit frischem Live-Status), Routenblatt bei Änderung neu rechnen
function liftLiveMap() {
  if (!G || !map.getLayer('lifts')) return;
  const ids = G.closed ? [...G.closed] : [];
  map.setPaintProperty('lifts', 'line-color', ids.length ? ['case', ['in', ['get', 'i'], ['literal', ids]], '#9ea8b3', '#2e3640'] : '#2e3640');
  map.setPaintProperty('lift-names', 'text-color', ids.length ? ['case', ['in', ['get', 'i'], ['literal', ids]], '#c5221f', '#1f2a33'] : '#1f2a33');
  map.setLayoutProperty('lift-names', 'text-field', ids.length ? ['case', ['in', ['get', 'i'], ['literal', ids]], ['concat', '× ', ['get', 'name']], ['get', 'name']] : ['get', 'name']);
  CableLayer.rebuild(); LiftLabels.reset();
  if (Nav.active && stopEdges) setRouteStops(stopEdges);
  if (state.mode === 'dir' && !Nav.active && state.alts && state.alts.length) computeRoute();
}
function liftVis(p) {
  const s = p.seg, top = s.eles && s.eles[s.eles.length - 1] < s.eles[0] ? s.coords[0] : s.coords[s.coords.length - 1];
  loadTopVis().then(() => {
    const v = SkiWeather.visNear(top, 700);
    if (!v || state.place !== p) return;
    const el = document.createElement('div'); el.className = 'lvis'; el.innerHTML = `${ico('eye')}<span>Sicht oben (${Math.round(v.ele)} m): ${SkiWeather.visLine(v)}</span>`;
    const a = document.querySelector('#sheetBody .actions'); if (a) a.after(el);
    if (typeof I18N !== 'undefined' && I18N.apply) I18N.apply(el);
  }).catch(() => {});
}
// ---------- Wetter ----------
function refreshWx() { SkiWeather.load().then(() => { const c = $('wxChip'); c.textContent = SkiWeather.chip(); c.classList.remove('hidden'); }).catch(() => {}); }
async function showWx() {
  state.mode = 'place'; state.place = null; $('btnBack').classList.remove('hidden'); setMarker('goal', null);
  sheet(`<h2>Wetter ${AREA.at}</h2><div class="sub">Lade …</div>`);
  try { await SkiWeather.load(); } catch (e) {}
  const draw = () => {
    sheet(`<h2>Wetter ${AREA.at}</h2>` + SkiWeather.html());
    document.querySelectorAll('[data-wx]').forEach(b => b.onclick = () => { SkiWeather.select(+b.dataset.wx); const sc = $('sheetBody').scrollTop; draw(); $('sheetBody').scrollTop = sc; });
    if ($('wxMapBtn')) $('wxMapBtn').onclick = () => { hideSheet(); wxMapOn(); };
  };
  draw();
  loadTopVis().then(() => { if ($('wxVis')) $('wxVis').innerHTML = SkiWeather.visHtml(); }).catch(() => {});
}
$('wxChip').onclick = showWx;
// Bergstationen (Lift-Enden ab AREA.topMin, nahe beieinander zusammengefasst) für die Sicht-Vorhersage
let TOPS = null;
function topStations() {
  if (TOPS) return TOPS;
  const c = [];
  G.segs.forEach(s => {
    if (s.kind !== 'lift' || !s.eles || !s.eles.length) return;
    const e0 = s.eles[0], e1 = s.eles[s.eles.length - 1], up = e1 >= e0, ele = Math.max(e0, e1), at = up ? s.coords[s.coords.length - 1] : s.coords[0];
    if (!(ele >= AREA.topMin)) return;
    const len = s.coords.reduce((x, p, i) => x + (i ? SkiGraph.dist(s.coords[i - 1], p) : 0), 0);
    const near = c.find(x => SkiGraph.dist(x.c, at) < 500);
    if (near) { if (len > near.len && s.name) { near.name = s.name; near.len = len; } near.ele = Math.max(near.ele, ele); return; }
    c.push({ name: s.name || 'Bergstation', c: at, ele, len });
  });
  TOPS = c.filter(x => x.name !== 'Bergstation').map(x => ({ name: x.name, c: x.c, ele: x.ele }));
  return TOPS;
}
const loadTopVis = () => SkiWeather.loadVis(topStations());

// ---------- Wetterkarte (Wind-Pfeile + Temperatur, Zeitregler wie bei Wetter-Apps) ----------
let wxIdx = 0, wxPlay = null;
function wxArrowImg() {
  if (map.hasImage('wxarrow')) return;
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.beginPath(); g.moveTo(32, 4); g.lineTo(54, 58); g.lineTo(32, 45); g.lineTo(10, 58); g.closePath();
  g.fillStyle = '#000'; g.fill();
  map.addImage('wxarrow', g.getImageData(0, 0, S, S), { pixelRatio: 2, sdf: true });
}
async function wxMapOn() {
  toast('Lade Wetterkarte …');
  try { await SkiWeather.loadMap(); } catch (e) { toast('Wetterkarte gerade nicht erreichbar'); return; }
  wxArrowImg();
  wxIdx = SkiWeather.mapNowIdx();
  if (!map.getSource('wx')) {
    map.addSource('wx', { type: 'geojson', data: SkiWeather.mapGeo(wxIdx) });
    map.addSource('wxl', { type: 'geojson', data: SkiWeather.mapGeo(wxIdx) });
    // Pfeile und Beschriftung getrennt: Pfeile erscheinen auch, wenn die Schrift noch lädt
    map.addLayer({ id: 'wx-arrows', type: 'symbol', source: 'wx', layout: { 'icon-image': 'wxarrow', 'icon-size': ['get', 'sz'], 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
      paint: { 'icon-color': ['get', 'wc'], 'icon-halo-color': '#fff', 'icon-halo-width': 2 } });
    map.addLayer({ id: 'wx-labels', type: 'symbol', source: 'wxl', layout: { 'text-field': ['get', 'lbl'], 'text-font': FONT.b, 'text-size': 13, 'text-offset': [0, 1.7], 'text-allow-overlap': true },
      paint: { 'text-color': '#1f2a33', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
  } else { map.getSource('wx').setData(SkiWeather.mapGeo(wxIdx)); map.getSource('wxl').setData(SkiWeather.mapGeo(wxIdx)); ['wx-arrows', 'wx-labels'].forEach(id => map.setLayoutProperty(id, 'visibility', 'visible')); }
  const T = SkiWeather.mapData.times;
  $('wxRange').max = T.length - 1; $('wxRange').value = wxIdx; wxLabel();
  $('wxBar').classList.remove('hidden'); document.body.classList.add('wxmap');
  $('legend').classList.remove('mini'); $('legend').innerHTML = '<b>Wind km/h</b>' + [[0, '<15'], [20, '30'], [40, '45'], [50, '60'], [70, '80'], [90, '80+']].map(([v, t]) => `<span style="background:${SkiWeather.windCol(v)}"></span>${t}`).join('');
  $('legend').classList.remove('hidden');
  map.easeTo({ center: AREA.wxView, zoom: 11.2, pitch: Math.min(map.getPitch(), 40), duration: 700 });
}
function wxLabel() {
  const t = SkiWeather.mapData.times[wxIdx], d = new Date(t), now = SkiWeather.mapNowIdx();
  $('wxTime').textContent = (wxIdx === now ? 'Jetzt · ' : '') + d.toLocaleDateString(I18N.lang === 'de' ? 'de-AT' : I18N.lang, { weekday: 'short' }) + ' ' + t.slice(11, 16);
}
function wxSet(i) { wxIdx = Math.max(0, Math.min(SkiWeather.mapData.times.length - 1, i)); $('wxRange').value = wxIdx; wxLabel(); const g = SkiWeather.mapGeo(wxIdx); map.getSource('wx').setData(g); map.getSource('wxl').setData(g); }
function wxMapOff() {
  if (wxPlay) { clearInterval(wxPlay); wxPlay = null; $('wxPlay').textContent = '▶'; }
  ['wx-arrows', 'wx-labels'].forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', 'none'));
  $('wxBar').classList.add('hidden'); document.body.classList.remove('wxmap'); syncLegend();
}
$('wxRange').oninput = e => wxSet(+e.target.value);
$('wxClose').onclick = wxMapOff;
$('wxPlay').onclick = () => {
  if (wxPlay) { clearInterval(wxPlay); wxPlay = null; $('wxPlay').textContent = '▶'; return; }
  $('wxPlay').textContent = '❚❚';
  wxPlay = setInterval(() => wxSet(wxIdx + 1 >= SkiWeather.mapData.times.length ? SkiWeather.mapNowIdx() : wxIdx + 1), 700);
};

// ---------- Hangneigung & Lawinen ----------
function updateAvBtn() {
  const b = $('btnAv');
  let lvl = 0;
  for (const [, c] of AREA.av.spots) { const d = SkiTerrain.dangerAt(c, 2300, 0); if (d) lvl = Math.max(lvl, d.level); }
  if (!lvl) return;
  b.textContent = lvl; b.style.background = SkiTerrain.LEVEL_COL[lvl]; b.style.color = lvl >= 4 ? '#fff' : '#111'; b.classList.add('lvl');
}
const AV_SPOTS = AREA.av.spots;
const ASP_ORDER = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const aspTxt = l => l.length >= 8 ? 'alle Hangrichtungen' : ASP_ORDER.filter(x => l.includes(x)).map(x => I18N.lang === 'en' ? x : I18N.lang === 'es' ? x.replace('W', 'O') : x.replace('E', 'O')).join(', ');
// Gefahr nach Höhe als kleiner Berg: oben/unten in der Farbe der Warnstufe, Grenze beschriftet
function avPyr(rs) {
  const L = r => ({ low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 }[r.mainValue] || 0);
  const lab = v => v === 'treeline' ? 'Waldgr.' : v + ' m';
  let hi = 0, lo = 0, bound = null;
  for (const r of rs) { const e = r.elevation || {}; if (e.lowerBound) { hi = Math.max(hi, L(r)); bound = e.lowerBound; } else if (e.upperBound) { lo = Math.max(lo, L(r)); bound = e.upperBound; } else { hi = Math.max(hi, L(r)); lo = Math.max(lo, L(r)); } }
  if (!hi && !lo) return '';
  if (!bound) lo = hi = Math.max(hi, lo);
  const C = l => SkiTerrain.LEVEL_COL[l] || '#ccc';
  return `<svg class="avpyr" viewBox="0 0 84 56"><path d="M42 3 L64 30 L20 30 Z" fill="${C(hi)}"/><path d="M20 30 L64 30 L82 53 L2 53 Z" fill="${C(lo)}"/><path d="M42 3 L82 53 L2 53 Z" fill="none" stroke="#fff" stroke-width="1.5"/>
    <text x="42" y="25" text-anchor="middle" class="pv">${hi}</text><text x="42" y="48" text-anchor="middle" class="pv">${lo}</text>${bound ? `<text x="66" y="29" class="pb">${lab(bound)}</text>` : ''}</svg>`;
}
async function showAvSheet() {
  state.mode = 'place'; state.place = null; $('btnBack').classList.remove('hidden'); setMarker('goal', null);
  sheet('<h2>Lawinenlage & Hangneigung</h2><div class="sub">Lade Lawinenbericht …</div>');
  const ok = await SkiTerrain.loadAvalanche().catch(() => false);
  const seen = new Set(); let rows = '';
  if (ok) for (let [name, c] of AV_SPOTS) {
    const b = SkiTerrain.bulletinFor(c); if (!b) continue;
    if (seen.has(b)) continue; seen.add(b);
    name = AV_SPOTS.filter(x => SkiTerrain.bulletinFor(x[1]) === b).map(x => x[0]).join(' · ');
    const lv = (b.dangerRatings || []).map(r => {
      const l = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 }[r.mainValue] || 0;
      const e = r.elevation || {}; const h = e.lowerBound ? `über ${e.lowerBound === 'treeline' ? 'Waldgrenze' : e.lowerBound + ' m'}` : e.upperBound ? `unter ${e.upperBound === 'treeline' ? 'Waldgrenze' : e.upperBound + ' m'}` : 'alle Höhen';
      return `<span class="lv" style="background:${SkiTerrain.LEVEL_COL[l]};color:${l >= 4 ? '#fff' : '#111'}">${l}</span> ${SkiTerrain.LEVEL_DE[l]} <span class="muted">${h}</span>`;
    }).join('<br>');
    const pr = (b.avalancheProblems || []).filter(p => p.problemType !== 'favourable_situation').map(p => {
      const e = p.elevation || {}; const h = e.lowerBound ? ` ab ${e.lowerBound} m` : e.upperBound ? ` bis ${e.upperBound} m` : '';
      return `${SkiTerrain.PROB_DE[p.problemType] || p.problemType}${h}${p.aspects ? ' · ' + aspTxt(p.aspects) : ''}`;
    }).join('<br>');
    const aa = b.avalancheActivity || {}, sp = b.snowpackStructure || {}, td = (b.tendency || [])[0];
    const more = [aa.comment, sp.comment].filter(Boolean).map(x => `<p>${esc(x)}</p>`).join('');
    rows += `<li><div class="avn">${esc(name)}</div><div class="avtop">${avPyr(b.dangerRatings || [])}<div>${lv}</div></div>${pr ? `<div class="muted small">${pr}</div>` : ''}
      ${aa.highlights ? `<div class="avh notranslate">${esc(aa.highlights)}</div>` : ''}
      ${td && td.tendencyType ? `<div class="muted small">Tendenz danach: <b>${SkiTerrain.TEND_DE[td.tendencyType] || td.tendencyType}</b>${td.highlights ? ' · ' + esc(td.highlights) : ''}</div>` : ''}
      ${more ? `<details class="avd"><summary>Ganzer Bericht</summary><div class="notranslate">${more}</div></details>` : ''}</li>`;
  }
  const b0 = SkiTerrain.bulletins && SkiTerrain.bulletins[0];
  const until = b0 && b0.validTime ? new Date(b0.validTime.endTime) : null, pub = b0 && b0.publicationTime ? new Date(b0.publicationTime) : null;
  const fmtT = d => d.toLocaleString(I18N.lang === 'de' ? 'de-AT' : I18N.lang, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const sh = SkiTerrain.shown, me = riskOn();
  sheet(`<h2>Lawinenlage & Hangneigung</h2><div class="sub">${ok ? AREA.av.by + (pub ? ` · ausgegeben ${fmtT(pub)}` : '') + (until ? ` · gültig bis ${fmtT(until)}` : '') + ' · neuer Bericht meist um 17 Uhr' : 'Lawinenbericht gerade nicht erreichbar'}</div>
    <div class="seg3"><button class="segb ${!sh ? 'on' : ''}" data-m="">Aus</button><button class="segb ${sh === 'slope' ? 'on' : ''}" data-m="slope">Hangneigung</button>${me ? `<button class="segb ${sh === 'risk' ? 'on' : ''}" data-m="risk" ${ok ? '' : 'disabled'}>Gefahr pro Hang</button>` : ''}</div>
    <div id="slopeKey" class="${sh === 'slope' ? '' : 'hidden'}">${slopeKey()}</div>
    ${Bauten.n ? Bauten.key() : ''}
    ${me ? `<div class="nowarn"><b>„Gefahr pro Hang“ und Simulation: kein Verlass, nur zum Ausprobieren.</b> <span>Eigene Berechnung von A2B Ski, nicht amtlich. Es zählt der offizielle Lawinenbericht.</span></div>
    <div class="muted small" style="margin:-2px 0 6px">Schalte „Gefahr pro Hang“ ein und tippe auf einen Hang: Einschätzung und Lawine mit Auslauf.</div>` : ''}
    ${rows ? `<ul class="avl">${rows}</ul>` : ''}
    <div class="disc">⚠️ Nur ein Hinweis, keine Freigabe. ${me ? `Gefahr pro Hang = Warnstufe × steilste Stelle im Umkreis von 40 m × Hangrichtung und Höhe aus dem Bericht, gewichtet nach Schweizer Unfalldaten (SLF, Skitourenguru). Auslauf = grobe Simulation. Dichter Wald und eingetragene Lawinenverbauungen zählen als Schutz, gerodete Flächen und fehlende Einträge kennt die App nicht. ` : ''}Ungefärbt heißt nicht sicher. Geöffnete Pisten und Skirouten sichert der Pistendienst${me ? '; die Einstufung gilt fürs freie Gelände' : ''}. Vor Ort zählen Sperren und Lawinenwarnlampen.
    <br>Offizielle Berichte: ${AREA.av.links.map(([u, t]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join(' · ')}</div>`);
  document.querySelectorAll('.segb').forEach(b => b.onclick = async () => {
    const m = b.dataset.m;
    if (m === 'risk' && !riskOn()) return;
    if (m === 'risk' && !riskOk()) { confirmRisk(); return; }
    localStorage.setItem('skinavi.ov', m || 'off'); USE.x('feat', 'Karte: ' + (m || 'aus'));
    document.querySelectorAll('.segb').forEach(x => x.classList.toggle('on', x === b)); $('slopeKey').classList.toggle('hidden', m !== 'slope');
    if (!m) { SkiTerrain.hideOverlay(map); simClear(); legend(null); return; }
    toast(m === 'slope' ? 'Berechne Hangneigung …' : 'Berechne Gefahr pro Hang …');
    try { await SkiTerrain.load(); if (m === 'risk') await SkiTerrain.loadHang(); } catch (e) { toast('Geländedaten nicht erreichbar'); return; }
    await new Promise(r => setTimeout(r, 30));
    if (m !== 'risk') simClear();
    SkiTerrain.overlay(map, m); legend(m);
    if (map.getZoom() < 13) map.easeTo({ zoom: 13.5, duration: 600 });
  });
}
// „Gefahr pro Hang“ erst nach eigener Bestätigung (Flo 27.12.): nur beim Antippen, einmal pro Tag, Häkchen nie vorab gesetzt
const RISK_KEY = 'skinavi.riskOk', RISK_VER = '1'; // Textfassung; ändert sich der Text, neu bestätigen lassen. Gilt einmal je Gerät (bis v107 täglich als „1:Datum“)
// Gefahr pro Hang + Simulation seit v96 nur für Flo (27.12.): Freischaltung je Gerät mit dem Admin-Passwort, der Server prüft es, gespeichert wird nur „an“.
// Das blendet aus, es ist kein Tresor: der Programmcode selbst ist wie bei jeder Web-App öffentlich.
const ME_KEY = 'skinavi.riskMe', riskOn = () => localStorage.getItem(ME_KEY) === '1';
function showUnlock() {
  const on = riskOn();
  sheet(`<h2>Gefahr pro Hang (nur intern)</h2>` + (on
    ? `<p>Auf diesem Gerät freigeschaltet.</p><button class="btn wide" id="unOff">Auf diesem Gerät ausblenden</button>`
    : `<p>Zum Freischalten das Admin-Passwort eingeben.</p><input id="unKey" type="password" autocomplete="current-password" class="lbq" placeholder="Admin-Passwort"><button class="btn primary wide" id="unGo">Freischalten</button>`));
  if (on) { $('unOff').onclick = () => { localStorage.removeItem(ME_KEY); if (SkiTerrain.shown === 'risk') { simClear(); SkiTerrain.overlay(map, 'slope'); } syncLegend(); hideSheet(); toast('Ausgeblendet'); }; return; }
  $('unGo').onclick = async () => {
    const k = $('unKey').value; if (!k) return;
    $('unGo').disabled = true; let st = 0;
    try { st = (await fetch('/api/admin?what=summary', { headers: { 'X-Admin-Key': k }, cache: 'no-store' })).status; } catch (e) { /* offline oder ungültige Zeichen */ }
    if ($('unGo')) $('unGo').disabled = false;
    if (st === 200) { localStorage.setItem(ME_KEY, '1'); SkiTerrain.reload(); toast('Freigeschaltet'); showAvSheet(); }
    else toast(st === 403 ? 'Passwort falsch' : 'Server nicht erreichbar');
  };
}
const riskOk = () => (localStorage.getItem(RISK_KEY) || '').split(':')[0] === RISK_VER;
function confirmRisk() {
  sheet(`<h2>Gefahr pro Hang: bitte bestätigen</h2>
    <div class="nowarn"><b>Kein Verlass! Nur zum Ausprobieren.</b><ul><li>Farben und Simulation sind eine eigene Schätzung von A2B Ski, nicht amtlich, und können falsch sein.</li><li>Auch ein Hang ohne Farbe kann gefährlich sein.</li><li>Es zählen der offizielle Lawinenbericht, Sperren und die Fachleute vor Ort.</li></ul></div>
    <label class="riskchk"><input type="checkbox" id="riskChk"><span>Ja, ich bestätige: Ich habe das verstanden. Ich entscheide damit nicht, ob ich in einen Hang fahre. Im Gelände bin ich auf eigene Verantwortung unterwegs.</span></label>
    <button class="btn primary wide" id="riskGo" disabled>Bestätigen und einschalten</button>
    <button class="btn wide" id="riskNo" style="margin-top:8px">Abbrechen</button>`);
  $('sheet').classList.add('expanded');
  $('riskChk').onchange = e => { $('riskGo').disabled = !e.target.checked; };
  $('riskNo').onclick = () => showAvSheet();
  $('riskGo').onclick = async () => {
    if (!$('riskChk').checked) return;
    localStorage.setItem(RISK_KEY, RISK_VER); USE.x('feat', 'Gefahr bestätigt');
    await showAvSheet(); const b = document.querySelector('.segb[data-m="risk"]'); if (b && !b.disabled) b.click();
  };
}
// Neigungsklassen: gleiche Farben wie terrain.js (SL)
const SLOPE_CLS = [['#fdd835', '30–35°'], ['#f57c00', '35–40°'], ['#d50000', '40–45°'], ['#7b1fa2', 'über 45°']];
const slopeKey = () => `<div class="slk">${SLOPE_CLS.map(([c, t]) => `<i><span style="background:${c}"></span>${t}</i>`).join('')}</div><div class="muted small">Unter 30° bleibt die Karte ungefärbt. Lawinen lösen sich meist ab etwa 30° Neigung, können aber bis in flaches Gelände laufen.</div>`;
function syncLegend() { if (!document.body.classList.contains('wxmap')) legend(Bauten.photo && !SkiTerrain.full ? null : SkiTerrain.shown); }
$('legend').onclick = () => { if (!document.body.classList.contains('wxmap')) showAvSheet(); };
function legend(m) {
  const el = $('legend'); el.classList.toggle('mini', m === 'slope');
  if (!m) { el.classList.add('hidden'); return; }
  const old = m === 'risk' && SkiTerrain.bulletins && SkiTerrain.bulletins.every(SkiTerrain.isStale);
  const sw = (c, t) => `<i><span style="background:${c}"></span>${t}</i>`;
  el.innerHTML = m === 'slope'
    ? `<div class="slk mini notranslate">${SLOPE_CLS.map(([c], i) => sw(c, ['30°', '35°', '40°', '45°+'][i])).join('')}</div>`
    : '<b>Gefahr</b>' + sw('#fdd835', 'mittel') + sw('#f57c00', 'erhöht') + sw('#d50000', 'hoch') + sw('#6e001e', 'sehr hoch') + '<i><span class="ausl"></span>Auslauf im Extremfall</i><b class="nov">Kein Verlass, nur zum Ausprobieren</b>' + (old ? '<b class="old">Lawinenbericht abgelaufen</b>' : '');
  el.classList.remove('hidden');
}
$('btnAv').onclick = showAvSheet;
// Piste angetippt: steilste Stelle, Ausrichtung, Lawinen-Hinweis
const nf = n => n.toLocaleString(I18N.lang === 'de' ? 'de-AT' : I18N.lang);
// Einschätzung einer Stelle in Worten (Liste); steil = es gibt etwas zu simulieren
function riskHtml(rk) {
  const T = SkiTerrain, e = rk.eff, li = (i, h) => `<li><span class="li">${ico(i)}</span><span>${h}</span></li>`;
  const why = [];
  if (e && rk.steep >= 25) {
    if (e.share < 0.5) why.push('Hangrichtung im Bericht nicht genannt: weniger Gefahr, aber nicht null.'); else if (e.share < 1) why.push('Am Rand der im Bericht genannten Hangrichtungen.');
    else if (rk.problems.length) why.push('Hangrichtung und Höhe sind im Bericht genannt.');
  }
  return (rk.stale ? li('warn', '<b style="color:#c62828">Lawinenbericht abgelaufen</b>') : '')
    + li('mountain', `Lawinenwarnstufe <b>${rk.level} (${T.LEVEL_DE[rk.level]})</b>${rk.problems.length ? ' · ' + rk.problems.join(', ') : ''}${why.length ? `<br><span class="muted">${why.join(' ')}</span>` : ''}`)
    + li('slope', `Freies Gelände bis ${rk.steep}° steil (Umkreis 40 m): <b style="color:${T.RISK_COL[rk.cls]}">${rk.steep < 25 ? 'eher flach' : 'Lawinengefahr ' + T.RISK_DE[rk.cls]}</b>${rk.steep < 25 ? '<br><span class="muted">Hier lösen sich selten Lawinen, sie können aber von oben kommen.</span>' : ''}`)
    + (rk.prot ? li(rk.prot === 1 ? 'tree' : 'barrier', `<b>${rk.prot === 1 ? 'Dichter Wald' : 'Lawinenverbauung'}</b>${rk.less ? ': eine Klasse weniger Gefahr' : ''}<br><span class="muted">${rk.prot === 1 ? 'Schneebretter lösen sich hier seltener, in Lücken und auf Schneisen trotzdem.' : 'Hält große Lawinen meist zurück. Zwischen den Werken können sich trotzdem Schneebretter lösen.'}</span>`) : '')
    + (rk.from ? li('warn', `<b style="color:#3949c8">Im Auslauf:</b> Der Hang darüber (${rk.from.steep}°, ${nf(rk.from.ele)} m) hat Lawinengefahr ${T.RISK_DE[rk.from.cls]}.`) : '');
}
// Schneedecke (Lagebericht) und Wind (Wettermodell) an dieser Stelle, in Worten
const STAB_DE = { very_poor: 'sehr schwach', poor: 'schwach', fair: 'mittel', good: 'gut' }, FREQ_DE = { few: 'wenige', some: 'einige', many: 'viele' };
function snowHtml(rk, t, c) {
  const T = SkiTerrain, li = (i, h) => `<li><span class="li">${ico(i)}</span><span>${h}</span></li>`; if (t.steep < 25) return '';
  const ps = rk.raw.filter(p => STAB_DE[p.snowpackStability]).map(p => `<b>${T.PROB_DE[p.problemType] || esc(p.problemType)}</b>: <span>Schneedecke ${STAB_DE[p.snowpackStability]}</span>${FREQ_DE[p.frequency] ? ` · <span>${FREQ_DE[p.frequency]} Gefahrenstellen</span>` : ''}`);
  if (rk.raw.some(p => p.problemType === 'persistent_weak_layers')) ps.push('<span class="muted">Schwache Schicht tief im Schnee, von außen nicht zu sehen.</span>');
  const txt = (rk.b.snowpackStructure || {}).comment;
  let h = ps.length || txt ? li('snow', ps.join('<br>') + (txt ? `<details class="avd"><summary>Schneeschichten in der Region</summary><div class="notranslate">${esc(txt)}</div></details>` : '')) : '';
  const d = t.ele > 1800 ? T.drift(Date.now() - 48 * 36e5, c) : null;
  if (d) {
    const l = d.lee(t.dir), say = rk.raw.some(p => p.problemType === 'wind_slab') ? 'Der Bericht nennt an dieser Hangrichtung Triebschnee.' : !d.active ? 'Laut Modell kaum Schnee verfrachtet.' : l >= 0.6 ? 'Hang im Windschatten: hier lagert sich Triebschnee ab.' : l >= 0.2 ? 'Hang seitlich zum Wind: Triebschnee möglich.' : 'Hang eher auf der Windseite. Am Grat dreht der Wind oft, Triebschnee ist trotzdem möglich.';
    h += li('wind', `Höhenwind, letzte 48 Stunden: aus ${T.ASP_DE[d.from]}, bis ${Math.round(d.max)} km/h, ${Math.round(d.snow)} cm Neuschnee<br><span class="muted">${say}</span>${rk.eff && rk.eff.blown ? '<br><b>Seit dem Bericht neu verweht: Gefahr hier höher eingestuft.</b>' : ''}`);
  }
  return h;
}
async function slopeInfo(p) {
  try { await SkiTerrain.load(); await SkiTerrain.loadHang(); } catch (e) { return; }
  await SkiTerrain.loadAvalanche().catch(() => {});
  if (state.place !== p) return;
  const pr = SkiTerrain.profile(p.seg.coords);
  if (!pr) return;
  const free = p.seg.diff === 4, rk = free ? SkiTerrain.worst(p.seg.coords) : SkiTerrain.risk(pr.c, pr);
  const html = `<ul class="info"><li><span class="li">${ico('slope')}</span><span>Steilste Stelle <b>${pr.slope}°</b> · Ausrichtung ${SkiTerrain.ASP_DE[pr.asp]} · ${nf(pr.ele)} m<br><span class="muted">Durchschnitt ${pr.avg}°</span></span></li>
    ${rk ? `<li><span class="li">${ico('check')}</span><span class="muted">${free ? 'Skiroute: nicht präpariert.' : 'Piste.'} Nur wenn offen, sichert der Pistendienst sie. Ob offen ist, siehst du vor Ort.</span></li>` + (SkiTerrain.shown === 'risk' ? riskHtml(rk) + (free ? snowHtml(rk, SkiTerrain.at(rk.c), rk.c) : '') : `<li><span class="li">${ico('mountain')}</span><span>Lawinenwarnstufe <b>${rk.level} (${SkiTerrain.LEVEL_DE[rk.level]})</b></span></li>`) : ''}</ul>`;
  const el = document.createElement('div'); el.innerHTML = html; $('sheetBody').appendChild(el);
}
// Hang angetippt (bei eingeschalteter Neigung/Gefahr) oder Stecknadel im Gelände: Einschätzung + Lawine simulieren
async function hangInfo(p) {
  // Gefahr, Auslauf und Simulation nur im Modus „Gefahr pro Hang“ (Flo 27.12.); sonst nur das Gelände
  if (SkiTerrain.shown !== 'risk') {
    try { await SkiTerrain.load(); } catch (e) { return; }
    const t = (SkiTerrain.at(p.coord) && await SkiTerrain.fine(p.coord)) || SkiTerrain.at(p.coord); if (!t || state.place !== p) return;
    const el = document.createElement('div');
    el.innerHTML = `<ul class="info"><li><span class="li">${ico('slope')}</span><span>Genau hier <b>${t.slope}°</b> · Ausrichtung ${SkiTerrain.ASP_DE[t.asp]} · ${nf(t.ele)} m</span></li></ul>${riskOn() ? '<div class="muted small">Lawinengefahr und Simulation: beim Lawinen-Knopf „Gefahr pro Hang“ einschalten.</div>' : ''}`;
    $('sheetBody').appendChild(el); return;
  }
  try { await SkiTerrain.load(); await SkiTerrain.loadHang(); } catch (e) { return; }
  await SkiTerrain.loadAvalanche().catch(() => {});
  if (state.place !== p) return;
  const t = SkiTerrain.at(p.coord); if (!t) return;
  const rk = SkiTerrain.risk(p.coord, t), top = t.steep >= 30 ? t : null;
  const el = document.createElement('div'), L = SkiTerrain.layer(rk, top || t, p.coord);
  const own = +localStorage.getItem('skinavi.simCm') || 0, cm0 = own || L.cm, rep = L.rep && (L.rep.lo < L.rep.hi ? `${L.rep.lo} bis ${L.rep.hi}` : L.rep.hi); // eigener Wert bleibt für alle Hänge gespeichert (Flo 1.1.2027)
  const WHY = { new: rep ? `Laut Lawinenbericht: ${rep} cm Neuschnee.` : `Startwert: Neuschnee der letzten 3 Tage (${L.n72} cm).`, wind: rep ? `Laut Lawinenbericht: Triebschnee bei ${rep} cm Neuschnee, im Windschatten rund doppelt so dick.` : `Startwert: Triebschnee, geschätzt aus ${L.n72} cm Neuschnee und Wind.`, old: 'Startwert: mittlere Dicke bei Skifahrer-Lawinen, der Bericht nennt eine schwache Schicht.', std: 'Startwert: mittlere Dicke bei Skifahrer-Lawinen, aktuelle Daten fehlen.', none: 'Startwert: kaum Neuschnee, kein Lawinenproblem im Bericht genannt.' }[L.why];
  el.innerHTML = `<ul class="info"><li><span class="li">${ico('slope')}</span><span>Genau hier <b>${t.slope}°</b> · Ausrichtung ${SkiTerrain.ASP_DE[t.asp]} · ${nf(t.ele)} m</span></li>${rk ? riskHtml(rk) + snowHtml(rk, t, p.coord) : '<li><span class="li"></span><span class="muted">Lawinenbericht gerade nicht erreichbar</span></li>'}</ul>
    ${top || (rk && rk.from) ? `<div class="simh">Lawine simulieren</div><div class="nowarn"><b>Kein Verlass! Nur zum Ausprobieren.</b> <span>Entscheide damit nie, ob du in einen Hang fährst. Echte Lawinen laufen oft weiter als hier gezeigt.</span></div><label class="simr"><span>So viel Schnee rutscht ab: <b id="simCm" class="notranslate">${cm0} cm</b></span><input type="range" id="simIn" min="10" max="200" step="5" value="${cm0}" aria-label="Dicke der Gleitschicht"></label>
    <div class="simx small" id="simOwn"${own ? '' : ' hidden'}><span>Dein Wert, gespeichert.</span> <button class="simb" id="simRep">${rk ? 'Laut Bericht' : 'Startwert'}: ${L.cm} cm</button></div>
    <div class="muted small">${WHY} Geschätzt, nicht gemessen.${L.cut ? ` <span>Begrenzt, weil der Bericht nur Lawinen bis Größe ${L.big} nennt.</span>` : ''}${L.hs != null ? ` <span>Schneehöhe laut Wettermodell: ${L.hs} cm.</span>` : ''}</div><div id="simOut" class="small"></div>` : ''}
    <div class="disc">⚠️ Nur ein Hinweis, keine Freigabe. Wind und Neuschnee kommen aus einem Wettermodell (Open-Meteo), die Schneedecke aus dem Bericht für die Region. Genau diesen Hang kennt die App nicht.</div>`;
  $('sheetBody').appendChild(el);
  const inp = el.querySelector('#simIn'); if (!inp) return;
  let wait = 0; const box = el.querySelector('#simOwn'), show = () => { el.querySelector('#simCm').textContent = inp.value + ' cm'; };
  box.querySelector('#simRep').onclick = () => { try { localStorage.removeItem('skinavi.simCm'); } catch (e) {} box.hidden = true; inp.value = L.cm; show(); simRun(p, L.cm, el, L); };
  inp.oninput = () => { show(); box.hidden = false; try { localStorage.setItem('skinavi.simCm', inp.value); } catch (e) {} clearTimeout(wait); wait = setTimeout(() => simRun(p, +inp.value, el, L), 120); };
  simRun(p, cm0, el, L, true);
}
let simTimer = 0, simTok = 0;
// Kartenfarben während der Simulation blasser, damit die Lawine heraussticht
const ovDim = on => { if (map.getLayer('terrain-ov')) map.setPaintProperty('terrain-ov', 'raster-opacity', on ? 0.25 : SkiTerrain.opacity); };
function simClear() { simTok++; cancelAnimationFrame(simTimer); ovDim(false); if (map.getSource('sim')) map.getSource('sim').setData({ type: 'FeatureCollection', features: [] }); }
let simFar = false; // Extremfall nur auf Knopfdruck
async function simRun(p, cm, el, L, anim) {
  simClear(); const tok = simTok;
  const r = await SkiTerrain.simulate(p.coord, cm).catch(() => null), out = el.querySelector('#simOut');
  if (tok !== simTok || state.place !== p) return;
  if (!r) { out.textContent = 'Simulation hier nicht möglich.'; return; }
  // Welche Pisten und Lifte liegen in der Bahn?
  const hit = new Set(), far = new Set(); // hit = üblicher Auslauf, far = nur im Extremfall
  for (const s of G.segs) { if (s.kind === 'lift') continue; const n = s.ref || s.name; if (!n || hit.has(n)) continue; let m = 0; for (let i = 0; i < s.coords.length && m < 2; i++) m = Math.max(m, r.hits(s.coords[i])); if (m === 2) { hit.add(n); far.delete(n); } else if (m) far.add(n); }
  const WHAT = { 1: 'Kann einen Menschen mitreißen und zum Absturz bringen.', 2: 'Kann einen Menschen verschütten, verletzen oder töten.', 3: 'Kann ein Auto verschütten und zerstören, Bäume brechen.', 4: 'Kann bis ins Tal laufen und Gebäude zerstören.' }, SZ = ['', 'klein', 'mittel', 'groß', 'sehr groß'];
  const m10 = v => nf(Math.round(v / 10) * 10), vol = r.vol >= 1000 ? Math.round(r.vol / 100) * 100 : Math.round(r.vol / 10) * 10, more = r.len > r.lenT + 20;
  const guard = r.prot ? `<b>${r.prot === 1 ? 'Hier steht dichter Wald: ein Anriss ist unwahrscheinlich.' : 'Hier stehen Lawinenverbauungen: ein Anriss ist unwahrscheinlich.'}</b> <span>So sähe es aus, falls doch eine abgeht.</span><br>` : '';
  out.innerHTML = `${guard}Volumen etwa <b>${nf(vol)} m³</b> · Lawinengröße <b>${r.size} (<span>${SZ[r.size]}</span>)</b><br><i class="simk"></i>Üblicher Auslauf bis etwa <b>${m10(r.lenT)} m</b>, Höhenunterschied <b>${m10(r.dropT)} m</b>.<br><span>${WHAT[r.size]}</span>${r.wood >= 0.15 ? '<br><span>Wald in der Bahn bremst sie.</span>' : ''}${hit.size ? `<br>Pisten in der Bahn: <b class="notranslate">${esc([...hit].slice(0, 6).join(', '))}</b>` : ''}
    ${L.big > r.size ? `<br><b>Der Bericht rechnet hier mit Lawinen bis Größe ${L.big}.</b>` : ''}${more ? `<div class="simx"><button class="simb" id="simFar" aria-pressed="${simFar}">${simFar ? 'Extremfall ausblenden' : 'Extremfall zeigen'}</button> <span><i class="simk far"></i>Möglich bis etwa <b>${m10(r.len)} m</b>${r.edge ? ' (am Kartenrand abgeschnitten)' : ''}.</span></div>${simFar && far.size ? `Nur im Extremfall: <b class="notranslate">${esc([...far].slice(0, 6).join(', '))}</b><br>` : ''}` : '<br>'}<span class="muted">Grobe Schätzung aus Geländeform, Schneemenge und Wald (Luftbilder, meist 2015 bis 2019). Echte Lawinen können weiter laufen.</span>`;
  const fb = out.querySelector('#simFar'); if (fb) fb.onclick = () => { simFar = !simFar; simRun(p, cm, el, L); };
  if (!map.getSource('sim')) {
    map.addSource('sim', { type: 'geojson', data: r.geo, tolerance: 0 });
    map.addLayer({ id: 'sim', type: 'fill', source: 'sim', paint: { 'fill-antialias': false, 'fill-color': ['case', ['==', ['get', 'r'], 1], '#c2185b', ['==', ['get', 't'], 1], '#2437c9', '#5b8def'], 'fill-opacity': 0 } }, 'pistes-case');
  } else map.getSource('sim').setData(r.geo);
  ovDim(true);
  const span = simFar ? r.len : r.lenT, t0 = performance.now(), dur = anim ? Math.min(3500, 900 + span * 2) : 1;
  const step = now => {
    if (tok !== simTok) return;
    const f = Math.min(1, (now - t0) / dur), d = span * f * f * (3 - 2 * f) + 1 + (f === 1 ? 1e5 : 0);
    map.setPaintProperty('sim', 'fill-opacity', ['case', ['<=', ['get', 'd'], d], ['case', ['==', ['get', 't'], 1], 0.72, simFar ? 0.42 : 0], 0]);
    if (f < 1) simTimer = requestAnimationFrame(step);
  };
  simTimer = requestAnimationFrame(step);
}
// Skirouten einer Route bewerten (Warnung in Routenwahl und Navigation)
function rateSkiroutes(route) {
  let worst = null;
  for (const st of route.steps) {
    if (st.diff !== 4) continue;
    const seg = G.segs.find(s => s.name === st.name && s.diff === 4);
    if (!seg) continue;
    const rk = SkiTerrain.worst(seg.coords);
    if (rk) { st.risk = rk; if (!worst || rk.x > worst.x) worst = rk; }
  }
  return worst;
}

// ---------- Route ----------
function endpoint(p) { return p ? p.coord : me; }
// Standort holen (direkt aus dem Tippen heraus, sonst fragt iOS nicht) und Route danach automatisch rechnen
let pendingRoute = false;
function needGps() {
  pendingRoute = true; toast('Suche deinen Standort …');
  if (navigator.geolocation) navigator.geolocation.getCurrentPosition(onGps, onGpsErr, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
  startGps();
}
const WALK_MAX_M = 12000;
// Bus-Varianten zur Routenliste dazunehmen (sortiert, Bus zuerst, höchstens 5). Gibt die neuen Busse zurück.
function mergeBus(altsNow, a, b, nb) {
  // Bus + zu Fuß, und (wenn die Lifte noch fahren und es schneller ist) Bus + Lift/Abfahrt als zweite Variante
  const xs = [busAlt(a, b, nb, false)];
  const xk = busAlt(a, b, nb, true);
  const bo = Math.min(...altsNow.map(o => o.route.time));
  // Bus + Ski nur, wenn schneller als reiner Bus UND als die reinen Ski-Routen (sonst Umweg über halbes Skigebiet);
  // ist der reine Bus unmöglich (Ziel am Berg), reicht „nicht unsinnig langsam“
  // Vergleich ohne die Wartezeit auf den ersten Bus (abends zählt die Fahrt morgen früh, nicht die Nacht)
  const act = x => x.route.time - Math.max(0, (x.bus.dep - Date.now()) / 1000 - (x.route.edges.findIndex(e => e.kind === 'bus') > 0 ? x.route.edges.slice(0, x.route.edges.findIndex(e => e.kind === 'bus')).reduce((t, e) => t + e.cost, 0) : 0));
  if (xk && xk.skiEnd && !(act(xk) > bo) && (!xs[0] || act(xk) < act(xs[0]) - 60)) xs.push(xk);
  const add = xs.filter(x => {
    if (!x) return false;
    // nur reine Hopser (unter 3 min Busfahrt) nicht
    const ride = x.bus.legs.filter(l => l.type === 'bus').reduce((t, l) => t + (l.arr - l.dep), 0);
    if (ride < 180000) return false;
    // Unsinn (z. B. 3 min Bus nach der Abfahrt ins Tal) weglassen; Tal-Busfahrt (Ort → Ort) und abends aber immer zeigen wie Google Maps
    return !(isFinite(bo) && !x.valley && !liftsClosed() && x.route.time > 2 * bo && x.route.time > bo + 900);
  });
  if (!add.length) return null;
  const bestOther = bo;
  const selObj = altsNow[state.sel];
  add.forEach(x => altsNow.push(x));
  // höchstens 5 Vorschläge, schnellste zuerst; Busse bleiben drin (langsamste Ski-Variante fliegt raus)
  altsNow.sort((p, q) => p.route.time - q.route.time);
  while (altsNow.length > 5) { const k = altsNow.map((o, i) => [o, i]).reverse().find(([o]) => !add.includes(o) && o !== selObj); if (!k) break; altsNow.splice(k[1], 1); }
  // Bus immer zuerst in der Liste (wie der ÖV-Reiter bei Google Maps)
  add.slice().reverse().forEach(x => { altsNow.splice(altsNow.indexOf(x), 1); altsNow.unshift(x); });
  markClosed(altsNow);
  // Lifte zu: gleich den Bus vorwählen
  state.sel = selObj && selObj.closed ? 0 : Math.max(0, altsNow.indexOf(selObj));
  const fx = add.reduce((m, x) => x.route.time < m.route.time ? x : m);
  if (fx.route.time < bestOther - 60) { altsNow.forEach(o => { o.fastest = false; }); fx.fastest = true; }
  const hs = Apres.homeSel(altsNow); if (hs >= 0) state.sel = hs;
  return add;
}
// Netzpunkt am Ziel. Ist der nächste vom Start aus nicht erreichbar (z. B. Übungshang, von dem man nur wegfahren kann),
// dann den besten erreichbaren im Umkreis von 400 m nehmen. seeds: [[Knoten, Kosten], …]
function goalNode(b, seeds) {
  const nb = SkiGraph.nearestNode(G, b, NEAR_NET_M) || SkiGraph.nearestAny(G, b);
  if (!nb || !seeds.length) return nb;
  const cost = SkiGraph.costsFrom(G, seeds, 4);
  if (isFinite(cost[nb[0]])) return nb;
  let best = null;
  for (const [j, d] of G.near(b, 400)) { const t = cost[j] + d * 1.3 / WALK_MS + climbSec(G.nodes[j], b); if (isFinite(t) && (!best || t < best[0])) best = [t, j, d]; }
  return best ? [best[1], best[2]] : nb;
}
// Zwei Schritte (Flo 26.12. „schneller“): erst nur die vorgewählte Variante rechnen und sofort zeigen,
// gleich danach alle Alternativen + Bus. Die Liste wächst dann nur, die gezeigte Route bleibt.
let routeGen = 0;
function computeRoute(phase) {
  const quick = phase !== 'full', gen = quick ? ++routeGen : routeGen;
  state.mode = 'dir'; simClear();
  Apres.takeHome();
  showDirUi();
  let a = endpoint(state.from); const b = state.to && state.to.coord;
  if (!a) { if (!state.from) { needGps(); return; } openPick('from', 'Start wählen'); return; }
  if (!b) { openPick('to'); return; }
  if (!termsOk() && !state.to.sos) { askTerms(); return; } // keine Route ohne Bestätigung; der Weg aus dem Notruf geht immer
  setMarker('start', a); setMarker('goal', b);
  // Start: alle zu Fuß erreichbaren Einstiege (Talstationen, nahe Pisten) – Dijkstra wählt den schnellsten
  // Es gibt immer eine Route: notfalls die nächsten Talstationen ohne Umkreis-Grenze, sonst reiner Fußweg
  // Sitzt man im Lift, beginnt die Route beim Ausstieg (die Restfahrt wird unten vorne angehängt)
  const L = state.from || state.to.station ? null : myLift(), ride = L && L.ride ? L : null;
  state.lift = ride; state.liftAsk = L && !ride && !L.denied ? L : null; liftFlip = 0; liftCalc = performance.now();
  if (ride) a = G.nodes[ride.e.to];
  let seeds = ride ? [[ride.e.to, 0, 0]] : startSeeds(a, [1500, 4000, WALK_MAX_M]);
  if (!seeds.length) seeds = SkiGraph.farSeeds(G, a, 6);
  LiftLive.sync(G);
  const toSeeds = s => s.map(x => [x[0], x[1]]); let nb = goalNode(b, toSeeds(seeds));
  const prefOpt = localStorage.getItem('skinavi.opt') || 'black';
  const aopt = { freeride: FREERIDE(), only: quick ? (FREERIDE() ? 'freeride' : /^(blue|red|black|all|fewlifts)$/.test(prefOpt) ? prefOpt : 'black') : null };
  state.alts = nb && seeds.length ? SkiGraph.alternatives(G, toSeeds(seeds), nb[0], aopt) : [];
  // Nur über geschlossene Lifte erreichbar: Route trotzdem zeigen (statt stundenlangem Fußweg), der Hinweis im Routenblatt nennt den Lift
  if (!state.alts.length && G.closed && seeds.length) openAll(() => {
    nb = goalNode(b, toSeeds(seeds));
    if (nb) state.alts = SkiGraph.alternatives(G, toSeeds(seeds), nb[0], aopt);
  });
  if (!state.alts.length && nb && !ride) { const fs = SkiGraph.farSeeds(G, a, 40); state.alts = SkiGraph.alternatives(G, toSeeds(fs), nb[0], aopt); }
  state.alts.forEach(x => { addWalkLegs(x.route, a, b, x.route.start, nb[0], !!ride); if (ride) { SkiGraph.prependRide(G, x.route, ride); x.lifts += 1; } });
  // Erst jetzt steckt der Fußweg zum Einstieg in der Zeit → neu sortieren und die Schnellste (ohne Skirouten) neu bestimmen
  state.alts.sort((p, q) => p.route.time - q.route.time);
  const fastAlt = state.alts.find(x => x.hardest < 4);
  state.alts.forEach(x => { x.fastest = x === fastAlt; });
  if (quick && seeds.length && seeds[0][2] > WALK_MAX_M) toast(`Du bist ${fmtLen(seeds[0][2])} vom Skigebiet entfernt. Die Anreise ist hier nur grob zu Fuß gerechnet.`);
  // Ziel zu Fuß schneller als über Lifte/Pisten (z. B. beide im Ort) → reiner Fußweg als Option
  const direct = SkiGraph.dist(a, b), walkT = direct * 1.3 / WALK_MS + climbSec(a, b);
  const noGraph = !state.alts.length && !state.to.station; // Pisten/Lifte fanden keinen Weg → nur Fußweg möglich
  if (state.to.station) state.alts = [];  // „Zur Piste“: nur der Fußweg zur Talstation
  if (!state.alts.length || (direct < 2500 && walkT + (ride ? SkiGraph.rideSec(ride) : 0) < Math.min(...state.alts.map(x => x.route.time))) || (state.to.home && direct < 3500)) {
    const w = walkRoute(a, b); if (ride) SkiGraph.prependRide(G, w, ride);
    state.alts.unshift({ id: 'walk', key: 'walk', labels: ['Zu Fuß'], maxDiff: 0, hardest: -1, lifts: ride ? 1 : 0, route: w, direct: b });
    state.alts.sort((p, q) => p.route.time - q.route.time);
    if (state.alts.length > 5) state.alts.length = 5;
  }
  const altsNow = state.alts;
  if (quick) { // schnelle erste Antwort: zeigen, Rest gleich nachrechnen (nicht, wenn inzwischen etwas anderes gewählt wurde)
    state.sel = 0; state.footP = null; markClosed(state.alts); renderRoute(true);
    setTimeout(() => { if (gen === routeGen && state.alts === altsNow && state.mode === 'dir' && !Nav.active) computeRoute('full'); }, 0);
    return;
  }
  USE.hit('route'); USE.x('dest', state.to.name || 'Kartenpunkt'); USE.x('area', USE.area(a));
  if (noGraph) USE.x('noroute', (state.to.name || 'Kartenpunkt') + ' (von ' + USE.area(a) + ')');
  // Busdaten + Höhenmodell sind meist schon geladen (beim Start vorgeladen): dann Bus gleich mitrechnen,
  // damit die Liste nicht nachträglich umspringt. Sonst wie bisher nachreichen.
  let busNow = null;
  if (!state.to.station && BUS.ready() && SkiTerrain.ready()) { state.sel = -1; busNow = mergeBus(altsNow, a, b, nb); }
  else if (!state.to.station) Promise.all([BUS.load(), SkiTerrain.load().catch(() => {})]).then(() => {
    if (state.alts !== altsNow || state.mode !== 'dir' || Nav.active) return;
    const add = mergeBus(altsNow, a, b, nb);
    if (!add) return;
    renderRoute(false);
    const fp = footPaths(add, a);
    state.footP = Promise.all([state.footP, fp]).then(r => r.some(Boolean));
    fp.then(ch => { if (ch && state.alts === altsNow && state.mode === 'dir' && !Nav.active) renderRoute(false); });
  }).catch(() => {});
  // echte Gehwege holen: zuerst für die vorgewählte Route (die will man meist gleich in der Vorschau sehen)
  state.footP = null;
  const pref = localStorage.getItem('skinavi.opt') || 'black';
  let i = FREERIDE() ? state.alts.findIndex(x => x.freeride) : -1;
  if (i < 0) i = state.alts.findIndex(x => x.id === pref);
  if (i < 0) i = state.alts.findIndex(x => x.fastest);
  state.sel = i >= 0 ? i : 0;
  REC.ev('route', { a: a.map(x => +x.toFixed(5)), b: b.map(x => +x.toFixed(5)), to: state.to && state.to.name, alts: state.alts.map(x => [x.id, Math.round(x.route.time), x.route.steps.map(s => s.label).join(' > ')]) });
  // Zu Fuß schneller als über Pisten/Lifte (z. B. WC um die Ecke): Fußweg vorwählen
  if (state.alts[0] && state.alts[0].id === 'walk' && state.alts[0].route.time <= state.alts[state.sel].route.time) state.sel = 0;
  // Lifte zu: Ski-Routen grau (bleiben antippbar), offene Variante (Fußweg) vorwählen
  markClosed(state.alts);
  if (state.alts[state.sel] && state.alts[state.sel].closed) { const k = state.alts.findIndex(x => !x.closed && (x.hardest !== 4 || FREERIDE())); if (k >= 0) state.sel = k; } // Skiroute nie ungefragt vorwählen
  const hs = Apres.homeSel(state.alts); if (hs >= 0) state.sel = hs;
  const selA = state.alts[state.sel];
  state.footP = footPaths(selA ? [selA].concat(altsNow.filter(x => x !== selA)) : altsNow, a);
  state.footP.then(changed => { if (changed && state.alts === altsNow && state.mode === 'dir' && !Nav.active) renderRoute(false); });
  renderRoute(false); // Kamera wurde schon im ersten Schritt eingepasst
  // Skirouten nachträglich mit Lawinen-Hinweis versehen
  if (state.alts.some(a => a.route.steps.some(s => s.diff === 4))) {
    const alts = state.alts;
    Promise.all([SkiTerrain.load().then(SkiTerrain.loadHang), SkiTerrain.loadAvalanche().catch(() => {})]).then(() => {
      if (state.alts !== alts) return;
      alts.forEach(a => { a.avRisk = rateSkiroutes(a.route); });
      if (state.mode === 'dir') renderRoute(false);
    }).catch(() => {});
  }
}
// Fußweg vom Standort zum Pistennetz (z. B. zur Talstation) und vom Netz zum Ziel, wie Google: gepunktet
const WALK_MS = 1.1;
function addWalkLegs(r, a, b, na, nb, onSki) { // onSki: Start ist ein Liftausstieg, nicht zu Fuß zum nächsten Lift umleiten
  const lead = SkiGraph.dist(a, G.nodes[na]), tail = SkiGraph.dist(G.nodes[nb], b);
  if (tail > 15) {
    const e = { kind: 'walk', approach: true, len: tail, cost: tail / WALK_MS, coords: [G.nodes[nb], b], from: nb, to: -1 };
    r.edges.push(e); r.time += e.cost;
    r.steps.push({ key: 'walk:goal', kind: 'walk', approach: true, label: 'Zu Fuß zum Ziel', name: '', len: tail, time: e.cost, e0: r.edges.length - 1 });
  }
  if (lead > 15) {
    const e = { kind: 'walk', approach: true, len: lead, cost: lead / WALK_MS + climbSec(a, G.nodes[na]), coords: [a, G.nodes[na]], from: -1, to: na };
    r.edges.unshift(e); r.time += e.cost;
    r.steps.forEach(st => { st.e0 += 1; });
    const nx = r.steps.find(st => st.kind !== 'walk');
    let label = !nx ? `Zu Fuß ${state.to && state.to.name ? (/^WC/.test(state.to.name) ? 'zum ' : 'zur ') + state.to.name : 'zum Ziel'}` : nx.kind === 'lift' ? `Zu Fuß zur ${nx.down ? 'Bergstation' : 'Talstation'} ${nx.name || nx.label}` : `Zu Fuß zur ${nx.label}`;
    if (lead > WALK_MAX_M) label = label.replace(/^Zu Fuß/, `Anreise (${fmtLen(lead)})`);
    if (r.steps[0] && r.steps[0].kind === 'walk') { const f = r.steps[0]; f.len += lead; f.time += e.cost; f.e0 = 0; f.label = label; f.approach = true; }
    else r.steps.unshift({ key: 'walk:start', kind: 'walk', approach: true, label, name: '', len: lead, time: e.cost, e0: 0 });
  }
  if (!onSki) walkToFirstLift(r, a);
}
// Liegen vor dem ersten Lift nur kurze Pisten-/Wegstücke (z. B. im Ort), geht man direkt zur Talstation –
// auf echten Gehwegen statt über die Pistenlinie (die führt im Ort oft durch Häuser)
function walkToFirstLift(r, a) {
  const L = r.steps.findIndex(st => st.kind === 'lift');
  if (L <= 0 || r.steps[L].down) return;
  const before = r.steps.slice(0, L);
  const pisteLen = before.filter(st => st.kind !== 'walk').reduce((x, st) => x + st.len, 0);
  if (pisteLen === 0 && L === 1 && r.steps[0].kind === 'walk' && r.edges[0].from === -1 && r.edges.length && r.steps[1].e0 === 1) return; // schon direkt
  if (pisteLen > 700) return;
  const cut = r.steps[L].e0, station = G.nodes[r.edges[cut].from];
  // steht man deutlich oberhalb der Talstation (am Berg), fährt man hin statt zu gehen
  const ea = typeof SkiTerrain !== 'undefined' && SkiTerrain.at(a), es = ea && SkiTerrain.at(station);
  if (ea && es && ea.ele - es.ele > 80) return;
  const len = SkiGraph.dist(a, station) * 1.3, t = len / WALK_MS;
  const oldT = r.edges.slice(0, cut).reduce((x, e) => x + e.cost, 0);
  const e = { kind: 'walk', approach: true, len, cost: t, coords: [a, station], from: -1, to: r.edges[cut].from };
  r.edges.splice(0, cut, e);
  r.time += t - oldT;
  const st = r.steps[L];
  r.steps.splice(0, L, { key: 'walk:start', kind: 'walk', approach: true, label: `Zu Fuß zur Talstation ${st.name || st.label}`, name: '', len, time: t, e0: 0 });
  r.steps.forEach((x, i) => { if (i > 0) x.e0 = x.e0 - cut + 1; });
}
// Echter Fußweg (Straßen/Gehwege) vom Start zum Einstieg statt Luftlinie – OSRM-Fußgänger-Router (OSM)
const footCache = new Map();
async function footRoute(a, b) {
  const k = a.map(v => v.toFixed(5)).join() + ';' + b.map(v => v.toFixed(5)).join();
  if (footCache.has(k)) return footCache.get(k);
  const p = footFetch(a, b); footCache.set(k, p);
  const res = await p; if (!res) footCache.delete(k); // Fehler nicht merken, später nochmal versuchen
  return res;
}
async function footFetch(a, b) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000); // inkl. Warteschlange: der Dienst erlaubt nur 1 Anfrage pro Sekunde
  try {
    const f4 = x => x.toFixed(4); // auf ~10 m runden: mehr Treffer im Zwischenspeicher, weniger Last für den freien Server
    const j = await SkiSearch.polite(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${f4(a[0])},${f4(a[1])};${f4(b[0])},${f4(b[1])}?overview=full&geometries=geojson&steps=true`, { signal: ctl.signal, gap: 1100 });
    const ro = j.routes && j.routes[0];
    // Abbiege-Punkte für Ansagen wie beim Auto-Navi (ohne Start/Ziel und ohne „geradeaus weiter“)
    const turns = ro ? ((ro.legs && ro.legs[0] && ro.legs[0].steps) || []).map(st => ({ loc: st.maneuver.location, type: st.maneuver.type, mod: st.maneuver.modifier || '', name: st.name || '' }))
      .filter(t => t.type !== 'depart' && t.type !== 'arrive' && !(/straight/.test(t.mod) && t.type !== 'roundabout')) : [];
    return ro ? { coords: ro.geometry.coordinates, len: ro.distance, time: ro.distance / WALK_MS, turns } : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
// Alle Fußwege einer Route (zur Talstation, zwischen Pistenende und nächstem Lift, zum Ziel) auf echte Gehwege legen.
// Ohne das wären es Luftlinien – im Ort quer durch Häuser.
async function footPaths(alts, a) {
  let changed = false;
  const jobs = [];
  for (const x of alts) {
    const r = x.route;
    r.edges.forEach((e, i) => {
      if (!e || e.kind !== 'walk' || e.real || e.len < 45 || e.len > 20000) return;
      const p = e.coords ? e.coords[0] : G.nodes[e.from], q = e.coords ? e.coords[e.coords.length - 1] : G.nodes[e.to];
      if (!p || !q) return;
      jobs.push({ r, i, e, p: i === 0 && e.from === -1 ? a : p, q: e.to === -2 && x.direct ? x.direct : q });
    });
  }
  const ps = jobs.map(async j => {
    const f = await footRoute(j.p, j.q);
    if (!f || f.len > j.e.len * 4 + 300) return; // unplausibel (Router findet nur Umweg) → Luftlinie lassen
    const dLen = f.len - j.e.len, time = f.time + climbSec(j.p, j.q), dT = time - j.e.cost;
    // Kopie statt Graph-Kante verändern
    const ne = Object.assign({}, j.e, { coords: [j.p].concat(f.coords, [j.q]), turns: f.turns, len: f.len, cost: time, real: true });
    j.r.edges[j.i] = ne; j.r.time += dT;
    let st = null; for (const s of j.r.steps) if (s.e0 <= j.i) st = s;
    if (st) { st.len += dLen; st.time += dT; }
    changed = true;
  });
  // je Route merken, wann ihre Gehwege fertig sind (Start/Vorschau wartet nur auf die gewählte Route)
  for (const x of alts) { const mine = ps.filter((_, i) => jobs[i].r === x.route); x.route._fp = Promise.all(mine).then(() => true); }
  await Promise.all(ps);
  return changed;
}
// Bergauf gehen dauert: ca. 6 s je Höhenmeter zusätzlich (~600 Hm pro Stunde)
function climbSec(a, b) { const ea = typeof SkiTerrain !== 'undefined' && SkiTerrain.at(a), eb = ea && SkiTerrain.at(b); return ea && eb ? Math.max(0, eb.ele - ea.ele) * 6 : 0; }
function walkRoute(a, b) {
  const len = SkiGraph.dist(a, b) * 1.3, t = len / WALK_MS + climbSec(a, b);
  const e = { kind: 'walk', approach: true, len, cost: t, coords: [a, b], from: -1, to: -2 };
  return { time: t, edges: [e], steps: [{ key: 'walk:direct', kind: 'walk', approach: true, label: state.to && state.to.station ? `Zu Fuß zur ${state.to.name}` : `Zu Fuß ${state.to && /^WC/.test(state.to.name) ? 'zum' : 'zu'} ${(state.to && state.to.name) || 'Ziel'}`, name: '', len, time: t, e0: 0 }], start: -1 };
}
// Ein- und Ausstieg jedes Lifts der Route deutlich markieren (die Liftstationen liegen sonst unter der Routenlinie).
// Als HTML-Marker: die sitzen auch im 3D-Gelände sicher obenauf (Symbol-/Kreis-Ebenen verschwinden dort teils).
let routeStops = [];
function setRouteStops(edges) {
  stopEdges = edges;
  routeStops.forEach(m => m.remove()); routeStops = []; LiftLabels.shut.clear(); map.triggerRepaint();
  (edges || []).forEach(e => {
    if (e.kind !== 'lift') return;
    const c = edgeCoords(e); if (!c || c.length < 2) return;
    const shut = !e.riding && G.closed && G.closed.has(e.seg);
    if (shut && CABLE[e.seg]) LiftLabels.shut.add(e.seg); // rotes X oben am Seil
    else if (shut) routeStops.push(new maplibregl.Marker({ element: shutX() }).setLngLat(midOf(c)).addTo(map));
    (e.riding ? [[c[c.length - 1], true]] : [[c[0], false], [c[c.length - 1], true]]).forEach(([p, out]) => {
      const el = document.createElement('div'); el.className = 'rstop' + (out ? ' out' : '') + (shut ? ' shut' : '');
      const t = document.createElement('span'); t.textContent = I18N.tr(shut && !out ? 'Geschlossen' : out ? 'Ausstieg' : 'Einstieg'); el.appendChild(t);
      routeStops.push(new maplibregl.Marker({ element: el }).setLngLat(p).addTo(map));
    });
  });
  rstopZoom();
}
function shutX() { const el = document.createElement('div'); el.className = 'shutx'; el.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 5 19 19M19 5 5 19"/></svg>'; return el; }
function midOf(c) { // Punkt auf halber Länge
  const cum = [0]; for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + SkiGraph.dist(c[i - 1], c[i]));
  const h = cum[cum.length - 1] / 2; let i = 1; while (i < c.length - 1 && cum[i] < h) i++;
  const t = (h - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); return [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t];
}
function rstopZoom() { document.body.classList.toggle('rs-far', map.getZoom() < 13.5); }
map.on('zoomend', rstopZoom);
// Route auf die Karte legen (Linie + Ein-/Ausstiege); ohne Kanten = Route wegnehmen
function setRouteGeo(edges) {
  if (!map.getSource('route')) return;
  map.getSource('route').setData(edges ? routeFeatures(edges) : EMPTY);
  setRouteStops(edges);
}
function routeFeatures(edges) {
  return { type: 'FeatureCollection', features: edges.map(e => ({ type: 'Feature',
    properties: { walk: e.kind === 'walk', lift: e.kind === 'lift', bus: e.kind === 'bus', ref: e.seg != null && e.kind !== 'lift' && G.segs[e.seg] ? (G.segs[e.seg].ref || '').split('/')[0] : '', diff: e.diff ?? 1, color: e.kind === 'lift' ? '#ffffff' : e.kind === 'bus' ? BUS_COL : ROUTE_COL.line },
    geometry: { type: 'LineString', coordinates: edgeCoords(e) } })) };
}
// Offizielle Statusseite zum Nachsehen; am Arlberg kommt offen/zu zusätzlich live in die App (lifts.js)
const liftStatusUrl = c => AREA.liftStatus(c);
// Lifte fahren grob 8:30–16:15, andere Gebiete über AREA.liftEnd (kein offener Live-Feed). Route mit Lift, die nicht in die Betriebszeit passt = „Lifte zu“
const liftEnd = d => AREA.liftEnd ? AREA.liftEnd(d) : 16.25;
function liftsOpenAt(ms, sec) { const d = new Date(ms), h = d.getHours() + d.getMinutes() / 60; return isFinite(sec) && h >= 8.5 && h + sec / 3600 <= liftEnd(d); }
function liftsClosed(sec) { const n = new Date(), h = n.getHours() + n.getMinutes() / 60; return h < 8.5 || h + (sec || 0) / 3600 > liftEnd(n); }
function markClosed(alts) { alts.forEach(a => { a.closed = a.route.edges.some(e => e.kind === 'lift' && !e.riding) && (liftsClosed(liftSecBefore(a.route)) || shutLifts(a.route).length > 0); }); }
// Zeit bis zum letzten Lift der Route (danach nur noch Abfahrt/Fußweg/Bus)
function liftSecBefore(r) { let t = 0, last = 0; r.edges.forEach(e => { t += e.cost; if (e.kind === 'lift' && !e.riding) last = t; }); return last; }
// Rechnung ohne Rücksicht auf geschlossene Lifte (Rückfall, wenn es sonst gar keinen Weg gibt)
function openAll(fn) { const c = G.closed; G.closed = null; try { return fn(); } finally { G.closed = c; } }
// Lifte der Route, die laut Live-Status gerade nicht fahren (nur während der Betriebszeit, siehe LiftLive.sync)
function shutLifts(r) { return G.closed ? [...new Set(r.edges.filter(e => e.kind === 'lift' && !e.riding && G.closed.has(e.seg)).map(e => G.segs[e.seg].name))] : []; }
function liftLiveHint(r) {
  const segs = [...new Set(r.edges.filter(e => e.kind === 'lift' && !e.riding && e.seg != null).map(e => e.seg))], shut = shutLifts(r);
  const src = `<a href="${liftStatusUrl(G.nodes[r.edges.find(e => e.kind === 'lift' && !e.riding).from] || AREA.center)}" target="_blank" rel="noopener">skiarlberg.at</a>`;
  const note = ` <span>${BOARD_NOTE}</span> <button class="lblink" onclick="showBoard()">Alle Lifte ansehen</button>`;
  if (shut.length) return `<div class="lifthint warn">${ico('lift')}<span><span>Gerade geschlossen:</span> <b class="notranslate">${esc(shut.join(', '))}</b> · ${src}, ${LiftLive.time()}.${note}</span></div>`;
  const st = segs.map(i => LiftLive.of(i));
  if (!st.length || !st.every(x => x && LiftLive.phase(x) === 'open')) return ''; // nicht für alle Lifte bekannt → alter Hinweis mit Link
  return `<div class="lifthint">${ico('lift')}<span><span>Alle Lifte dieser Route sind offen.</span> ${src}, ${LiftLive.time()}.${note}</span></div>`;
}
function liftHint(r) {
  const lift = r.edges.find(e => e.kind === 'lift' && !e.riding); if (!lift) return '';
  const h = new Date().getHours() + new Date().getMinutes() / 60, end = h + r.time / 3600;
  const off = h < 8.5 || end > liftEnd(new Date());
  if (!off) { const live = liftLiveHint(r); if (live) return live; }
  return `<div class="lifthint ${off ? 'warn' : ''}">${ico('lift')}<span>${off ? 'Lifte fahren meist nur ca. 8:30 bis 16:00. Jetzt wohl geschlossen.' : 'Sind alle Lifte offen?'} <a href="${liftStatusUrl(G.nodes[lift.a] || G.nodes[lift.from] || AREA.center)}" target="_blank" rel="noopener">Live-Status ansehen</a></span></div>`;
}
function liftTxt(n) { return n === 0 ? 'ohne Lift' : n === 1 ? '1 Lift' : `${n} Lifte`; }
function arrival(sec) { const d = new Date(Date.now() + sec * 1000); return d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }); }
function optLabel(id) { return { blue: 'Nur blau', red: 'Bis rot', black: 'Bis schwarz', all: 'Mit Skirouten', fewlifts: 'Wenig Lifte' }[id]; }

function fmtMin(s) { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; }
function fmtLen(m) { return m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(m) + ' m'; }
function edgeCoords(e) { if (e.coords) return e.coords; return e.kind === 'lift' ? (e.down ? G.segs[e.seg].coords.slice().reverse() : G.segs[e.seg].coords) : [G.nodes[e.from], G.nodes[e.to]]; }
function routeLine(r) { const c = []; r.edges.forEach(e => { const ec = edgeCoords(e).slice(); if (c.length) ec.shift(); c.push(...ec); }); return c; }

// Kartenkacheln (Gelände + Grundkarte) entlang der gewählten Route im Hintergrund vorladen:
// Vorschau/Navigation zoomt nah heran – dann liegen die Kacheln schon im Speicher statt erst zu laden
const prefetched = new Set();
let prefetchQ = [], prefetchRun = 0;
function tileXY(c, z) { const n = 2 ** z, x = Math.floor((c[0] + 180) / 360 * n), la = c[1] * Math.PI / 180; return [x, Math.floor((1 - Math.asinh(Math.tan(la)) / Math.PI) / 2 * n)]; }
function prefetchRoute(r) {
  if (!r || (navigator.connection && navigator.connection.saveData)) return;
  const src = map.getSource('osm'), vt = src && src.tiles && src.tiles[0];
  const urls = [], add = u => { if (!prefetched.has(u)) { prefetched.add(u); urls.push(u); } };
  const line = routeLine(r);
  let last = null;
  for (const c of line) {
    if (last && SkiGraph.dist(last, c) < 250) continue; last = c;
    for (const z of [14, 13]) {
      const [x, y] = tileXY(c, z);
      add(DEM_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y));
      if (vt && z === 14) add(vt.replace('{z}', z).replace('{x}', x).replace('{y}', y));
    }
  }
  prefetchQ = urls.slice(0, 120).concat(prefetchQ).slice(0, 200);
  const pump = () => {
    while (prefetchRun < 4 && prefetchQ.length) {
      const u = prefetchQ.shift(); prefetchRun++;
      fetch(u, { priority: 'low', mode: 'cors' }).then(x => x.arrayBuffer()).catch(() => { prefetched.delete(u); }).finally(() => { prefetchRun--; pump(); });
    }
  };
  pump();
}
function renderRoute(fit) {
  const alts = state.alts;
  if (!alts.length) {
    setRouteGeo(null); map.getSource('alts').setData(EMPTY);
    sheet('<div class="none">Ziel wählen, dann zeige ich dir den Weg.</div>');
    return;
  }
  const cur = alts[state.sel];
  highlightLifts(cur.route);
  clearTimeout(renderRoute.pf); renderRoute.pf = setTimeout(() => prefetchRoute(cur.route), 600);
  // Alle anderen Routen grau mit Fahrzeit-Schild, antippen wählt sie (wie bei Google Maps)
  map.getSource('alts').setData({ type: 'FeatureCollection', features: alts.map((a, i) => i === state.sel ? null : ({ type: 'Feature', properties: { i, t: altTime(a) + (a.fastest && !a.closed ? ' ⚡' : '') }, geometry: { type: 'LineString', coordinates: routeLine(a.route) } })).filter(Boolean) });
  setRouteGeo(cur.route.edges);

  const opts = alts.map((a, i) => `<button class="opt ${i === state.sel ? 'sel' : ''}${a.closed ? ' closed' : ''}" data-i="${i}">
      <div class="time">${altTime(a)}</div>
      <div class="lbl">${a.fastest && !a.closed ? '<b class="fastb">⚡ Schnellste</b> ' : ''}${esc(a.labels.length >= 3 ? 'Beste Route' : a.labels.join(' · '))}</div>
      ${a.closed ? '<div class="closedb">Lifte zu</div>' : ''}<div class="meta">${a.bus ? `${ico('bus')} ab ${hhmm(a.bus.dep)} · ` : ''}${a.hardest >= 0 ? `<span class="sw d${a.hardest}"></span> max. ${DIFF_TXT[a.hardest]} · ` : ''}${liftTxt(a.lifts)}</div>${a.route.steps.some(s => s.diff === 4) ? `<div class="avwarn" style="color:#b26a00">⚠ Skiroute (nicht präpariert)</div>` : ''}</button>`).join('');
  const r = cur.route;
  const len = r.edges.filter(e => e.kind !== 'lift' && e.kind !== 'walk' && e.kind !== 'bus').reduce((s, e) => s + e.len, 0);
  const walkLen = r.edges.filter(e => e.kind === 'walk').reduce((s, e) => s + e.len, 0);
  const busLen = r.edges.filter(e => e.kind === 'bus').reduce((s, e) => s + e.len, 0);
  const lenTxt = [len > 30 ? fmtLen(len) + ' Abfahrt' : '', busLen ? fmtLen(busLen) + ' Bus' : '', walkLen > 30 ? fmtLen(walkLen) + ' zu Fuß' : ''].filter(Boolean).join(' · ');
  const shutNow = shutLifts(r);
  const steps = r.steps.map(s => {
    const cls = s.kind === 'lift' ? 'lift' : s.kind === 'walk' ? 'walk' : s.kind === 'bus' ? 'bus' : `d${s.diff ?? 1}`;
    const ic = ico(s.kind === 'lift' ? 'lift' : s.kind === 'walk' ? 'walk' : s.kind === 'bus' ? 'bus' : 'ski');
    const rw = s.risk ? `<div class="sm" style="color:${riskOn() ? SkiTerrain.RISK_COL[s.risk.cls] : '#b45309'};font-weight:600">⚠ Skiroute: nicht präpariert, nur gesichert wenn offen · steilste Stelle ${s.risk.steep}° · Lawinenstufe ${s.risk.level}</div>` : '';
    const zu = s.kind === 'lift' && !s.riding && shutNow.includes(s.name);
    return `<li><span class="si ${cls}${zu ? ' shut' : ''}">${ic}</span><span><div class="st">${esc(s.label)}${s.sub ? ` <span class="pname notranslate">${esc(s.sub)}</span>` : ''}</div><div class="sm">${s.kind === 'bus' ? esc(s.info) : `${fmtLen(s.len)} · ${fmtMin(s.time)}`}${zu ? ' · <b class="zu">Geschlossen</b>' : ''}</div>${rw}</span></li>`;
  }).join('');
  const hard = cur.hardest >= 0 ? `<span class="sw d${cur.hardest}"></span>max. ${DIFF_TXT[cur.hardest]}` : '';
  const late = lateBus(cur);
  sheet(`<div class="summary"><span class="big">${late ? 'an ' + arrival(r.time) : fmtMin(r.time)}</span><span class="small">${lenTxt}${cur.lifts ? ' · ' + liftTxt(cur.lifts) : ''}</span></div>
    <div class="subsum">${hard}${hard ? ' · ' : ''}${late ? `Abfahrt ${new Date(cur.bus.dep).toDateString() !== new Date().toDateString() ? 'morgen ' : ''}${hhmm(cur.bus.dep)}` : `Ankunft ca. ${arrival(r.time)}`}</div>
    <div class="actions" style="margin:10px 0 10px"><button class="btn primary" id="aGo">${ico('route')} Starten</button><button class="btn" id="aSim">Vorschau</button></div>
    ${rideHtml()}${alts.length > 1 ? `<div class="opts">${opts}</div>` : ''}
    ${cur.bus || cur.id === 'walk' ? '' : `<button class="frtog ${FREERIDE() ? 'on' : ''}" id="frTog"><span class="sw d4"></span><span>Ich will Skirouten fahren<br><small>Nur für Könner</small></span> <b>${FREERIDE() ? 'An' : 'Aus'}</b></button>`}
    ${cur.bus ? busHint(cur) + busTicket(cur) + busTimes(cur) : liftHint(r) + skibusHint(walkLen)}${Apres.routeHtml()}
    ${len > 30 ? '<div class="rnote">⚠ Gesperrte Pisten kennt die App nicht. Sperren und Schilder vor Ort gelten immer.</div>' : ''}<ul class="steps">${steps}</ul>${cur.bus ? `<div class="srcnote">${esc(busSrcTxt())}</div>` : ''}`, !fit);
  // erst starten, wenn die echten Gehwege der gewählten Route da sind (meist längst fertig; höchstens 3,5 s warten)
  // Vorschau wartet höchstens 2,5 s (sonst eben Luftlinie für den Fußweg), echte Navigation bis 3,5 s
  const ready = ms => { const fp = alts[state.sel] && alts[state.sel].route._fp; return fp ? Promise.race([fp, new Promise(r => setTimeout(r, ms))]) : Promise.resolve(); };
  const go = sim => async () => { Nav.unlock(); const b = $(sim ? 'aSim' : 'aGo'); b.classList.add('busy'); await ready(sim ? 2500 : 3500); b.classList.remove('busy'); USE.hit(sim ? 'sim' : 'nav'); if (!sim) USE.x('opt', alts[state.sel].bus ? 'bus' : alts[state.sel].id); Nav.start(alts[state.sel].route, sim); };
  if ($('frTog')) $('frTog').onclick = () => { const on = !FREERIDE(); localStorage.setItem('skinavi.freeride', on ? '1' : '0'); USE.x && USE.x('fn', on ? 'freeride an' : 'freeride aus'); computeRoute(); if (on) toast('Skirouten: markiert und gesichert, aber nicht präpariert. Nur bei guter Sicht und mit Können.'); };
  rideBind();
  $('aGo').onclick = go(false);
  $('aSim').onclick = go(true);
  document.querySelectorAll('.btrow').forEach(b => b.onclick = () => {
    const x = cur._list[+b.dataset.bi]; if (!x || x === cur) return;
    x.fastest = cur.fastest; x.closed = false; alts[state.sel] = x; markClosed(alts);
    renderRoute(false);
    footPaths([x], x.ctx.a).then(ch => { if (ch && state.alts === alts && state.mode === 'dir' && !Nav.active) renderRoute(false); });
  });
  document.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    state.sel = +b.dataset.i; if (!alts[state.sel].bus) localStorage.setItem('skinavi.opt', alts[state.sel].id); renderRoute(false);
  });
  if (fit) {
    const bb = new maplibregl.LngLatBounds(); routeLine(r).forEach(c => bb.extend(c));
    if (bb.isEmpty()) return; // Route ohne Linie → nicht einpassen (sonst Safari-Fehler „this._sw.lng“)
    const sh = $('sheet').offsetHeight || 300;
    // Kamera wie von oben berechnen (mit Neigung + Gelände rechnet MapLibre falsch), dann leicht gekippt zeigen
    const pad = { top: 140, bottom: Math.min(sh + 20, innerHeight * 0.5), left: 40, right: 60 };
    const cam = map.cameraForBounds(bb, { padding: pad, bearing: 0, pitch: 0 });
    if (cam) map.easeTo({ center: cam.center, zoom: Math.min(16, cam.zoom - (is3d ? 0.15 : 0)), bearing: 0, pitch: is3d ? 40 : 0, padding: pad, duration: 800 });
  }
}
// In 3D hängt das Seil in der Luft; die Linie am Boden ist dann nur noch ein zarter Schatten
// Am Boden steht der Name nur noch in 2D oder wenn für einen Lift das Seil (Höhendaten) fehlt – sonst schreibt ihn LiftLabels oben ans Seil
function liftNames() {
  if (!map.getLayer('lift-names')) return;
  const lift = ['==', ['get', 'kind'], 'lift'];
  map.setFilter('lift-names', is3d ? ['all', lift, ['!', ['in', ['get', 'i'], ['literal', Object.keys(CABLE).map(Number)]]]] : lift);
}
function liftGround() {
  liftNames();
  if (!map.getLayer('lifts')) return;
  const dim = CableLayer.dim;
  map.setPaintProperty('lifts', 'line-opacity', is3d ? (dim ? 0.12 : 0.28) : (dim ? 0.4 : 1));
  map.setPaintProperty('lifts-case', 'line-opacity', is3d ? 0.25 : 0.9);
}
function highlightLifts(r) {
  CableLayer.hl = new Set(r ? r.edges.filter(e => e.kind === 'lift').map(e => e.seg) : []);
  CableLayer.rebuild();
}
function clearRoute() { highlightLifts(null); if (map.getSource('route')) { setRouteGeo(null); map.getSource('alts').setData(EMPTY); } state.alts = []; }


// ---------- Bus (Fahrplan, offline) ----------
const BUS_COL = '#8e24aa';
function hhmm(ms) { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }
function busSrcTxt() { return `Fahrplan laut Plan, ohne Live-Verspätungen · gültig bis ${BUS.validTo().toLocaleDateString('de-AT')} · Daten: Mobilitätsverbünde Österreich (CC BY 4.0)`; }
function busLayer() {
  if (map.getSource('busstops')) return;
  map.addImage('bus-stop', mapIcon('bus', BUS_COL, 24), { pixelRatio: 2 });
  map.addSource('busstops', { type: 'geojson', data: BUS.stopsGeo() });
  // Buslinien dauerhaft blass auf der Karte, unter Pisten und Liften (Flo 23.12.: „übersichtlicher“); Liniennummer entlang der Linie.
  // Der Bus der gewählten Route bleibt kräftig (Ebene „route“)
  map.addSource('buslines', { type: 'geojson', data: BUS.linesGeo() });
  const below = map.getLayer('alts-case') ? 'alts-case' : undefined;
  map.addLayer({ id: 'bus-lines', type: 'line', source: 'buslines', minzoom: 10.5, layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#b98acb', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 16, 3.2], 'line-opacity': 0.5 } }, map.getLayer('piste-areas') ? 'piste-areas' : below);
  map.addLayer({ id: 'bus-lines-lbl', type: 'symbol', source: 'buslines', minzoom: 13,
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 600, 'text-field': ['get', 'ref'], 'text-size': 11, 'text-font': FONT.b, 'text-optional': true },
    paint: { 'text-color': BUS_COL, 'text-halo-color': '#fff', 'text-halo-width': 1.6, 'text-opacity': 0.6 } }, below);
  map.addLayer({ id: 'bus-stops', type: 'symbol', source: 'busstops', minzoom: 13,
    layout: { 'icon-image': 'bus-stop', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.75, 16, 1.15], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  // Name + alle Linien an der Haltestelle (wie Google Maps), Liniennummern schon ab Zoom 14,5
  map.addLayer({ id: 'bus-stops-lbl', type: 'symbol', source: 'busstops', minzoom: 14.5,
    layout: { 'text-field': ['step', ['zoom'], ['get', 'lines'], 15.5, ['format', ['get', 'name'], {}, '\n', {}, ['get', 'lines'], { 'font-scale': 0.95 }]],
      'text-size': 11, 'text-font': FONT.b, 'text-offset': [0, 1.4], 'text-anchor': 'top', 'text-optional': true },
    paint: { 'text-color': BUS_COL, 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
}
function busPlace(i) {
  const c = BUS.coord(i);
  return { name: BUS.name(i), sub: 'Bushaltestelle · Linie ' + BUS.linesAt(i).join(', '), icon: '🚌', coord: c, busStop: i };
}
function busDepartures(p) {
  const el = $('busDep'); if (!el) return;
  const list = BUS.departures(p.busStop, new Date(), 10);
  const now = Date.now();
  el.innerHTML = `<h3>Nächste Abfahrten</h3>` + (list.length ? `<ul class="deps">${list.map(x => {
    const m = Math.round((x.at - now) / 60000);
    return `<li><span class="bline">${esc(x.line)}</span><span class="bhead">${esc(x.head)}</span><span class="btime"><b>${hhmm(x.at)}</b><small>${m <= 0 ? 'jetzt' : m < 60 ? `in ${m} min` : ''}</small></span></li>`;
  }).join('')}</ul>` : '<div class="sm">Heute keine Abfahrten mehr.</div>') + `<div class="srcnote">${esc(busSrcTxt())}</div>`;
  // jede Minute auffrischen, solange die Haltestelle offen ist
  clearTimeout(busDepartures.t);
  busDepartures.t = setTimeout(() => { if (state.place === p) busDepartures(p); }, 60000);
}
// Bus erst später (> 90 min): statt „10 h 15 min“ wie Google Abfahrt–Ankunft zeigen
function lateBus(a) { return a && a.bus && a.bus.dep - Date.now() > 90 * 60000; }
function altTime(a) { return lateBus(a) ? `${hhmm(a.bus.dep)}–${arrival(a.route.time)}` : fmtMin(a.route.time); }
// Kleiner Fahrplan: die nächsten Verbindungen nach der gewählten (gleiche Variante), antippbar
function busLater(alt, n) {
  const out = [], c = alt.ctx; if (!c) return out;
  let x = alt;
  for (let it = 0; out.length < n && it < 3 * n; it++) {
    // Weg bis zum ersten Bus (zu Fuß / Zubringer) vorher abziehen, damit genau der nächste Bus gefunden wird
    const bi = x.route.edges.findIndex(e => e.kind === 'bus');
    const pre = x.route.edges.slice(0, Math.max(0, bi)).reduce((t, e) => t + e.cost, 0);
    const y = busAlt(c.a, c.b, c.nb, c.ski, new Date(x.bus.dep - pre * 1000 + 60000));
    if (!y || y.bus.dep <= x.bus.dep) break;
    x = y;
    // gleiche Ankunft wie die vorige Fahrt: nur die spätere Abfahrt zeigen (früher los bringt nichts)
    const last = out.length ? out[out.length - 1] : alt;
    if (y.bus.arr <= last.bus.arr) { if (last !== alt) out[out.length - 1] = y; continue; }
    out.push(y);
  }
  return out;
}
function busTimes(cur) {
  if (!cur.bus || !cur.ctx) return '';
  if (!cur._list) {
    // frühere Fahrten bleiben in der Liste, wenn man eine spätere antippt
    const list = [cur].concat(busLater(cur, 4));
    list.forEach(x => { x._list = list; });
  }
  const now = Date.now();
  return `<div class="bustimes"><div class="bth">Abfahrten</div>${cur._list.map((x, i) => {
    const arr = hhmm(now + x.route.time * 1000), w = Math.round((x.bus.dep - now) / 60000);
    const lines = [...new Set(x.bus.legs.filter(l => l.type === 'bus').map(l => l.line))].join(' + ');
    return `<button class="btrow ${x === cur ? 'sel' : ''}" data-bi="${i}"><b>${hhmm(x.bus.dep)}</b><span class="arr">→ ${arr}</span><span class="ln">${ico('bus')} ${esc(lines)}</span><span class="in">${w <= 0 ? 'jetzt' : w <= 90 ? `in ${w} min` : ''}</span></button>`;
  }).join('')}</div>`;
}
// Tickets je Linie (Stand Winter 2026/27, Quellen: vmobil.at/de/arlberg, lechzuers.com/de/ortsbus, skiarlberg.at Skibus)
const FAIRTIQ_URL = /iPhone|iPad|iPod|Mac/.test(navigator.userAgent) ? 'https://apps.apple.com/at/app/fairtiq/id1094360403' : 'https://play.google.com/store/apps/details?id=com.fairtiq.android&gl=AT';
function lineTicket(l) {
  const n = parseInt(l, 10);
  if (n >= 701 && n <= 711) return { free: true, txt: `Linie ${l} (blauer Ortsbus Lech Zürs): mit Skipass gratis`, url: 'https://www.lechzuers.com/de/ortsbus' };
  if (l === 'WS') return { free: true, txt: 'Skibus Warth-Schröcken: mit Skipass gratis', url: 'https://www.skiarlberg.at/en/services/local-ski-bus' };
  if (l === '750' || l === '760') return { free: false, txt: `Linie ${l}: Ticket nötig, im Bus kontaktlos mit Karte oder Handy (60 min gültig, Tageslimit) oder per FAIRTIQ-App`, url: 'https://www.vmobil.at/de/arlberg' };
  return { free: false, txt: `Linie ${l}: Ticket nötig (VMOBIL), im Bus oder per FAIRTIQ-App`, url: 'https://www.vmobil.at/de/bus-bahn/tickets-und-tarife/fahrkartentypen2' };
}
function busTicket(cur) {
  const legs = cur.bus.legs.filter(l => l.type === 'bus'), seen = new Set(), app = AREA.ticketApp;
  const info = legs.map(l => AREA.ticket ? AREA.ticket(l.line, BUS.name(l.fromStop), BUS.name(l.toStop)) : lineTicket(l.line)).filter(x => !seen.has(x.txt) && seen.add(x.txt));
  const paid = info.some(x => !x.free), ios = /iPhone|iPad|iPod|Mac/.test(navigator.userAgent);
  const buy = app ? (ios ? app.ios : app.android) : FAIRTIQ_URL, prices = app ? app.prices : 'https://www.vmobil.at/de/arlberg';
  return `<div class="busticket">${info.map(x => `<div class="btl ${x.free ? 'free' : ''}">${x.free ? '✓' : '€'} <span>${esc(x.txt)}</span> <a href="${x.url}" target="_blank" rel="noopener">Info</a></div>`).join('')}
    ${paid ? `<div class="btbtns"><a class="btn primary" href="${buy}" target="_blank" rel="noopener">${ico('bus')} Ticket kaufen (${app ? app.name : 'FAIRTIQ'})</a>${prices ? `<a class="btn" href="${prices}" target="_blank" rel="noopener">Preise</a>` : ''}</div>` : ''}</div>`;
}
function busHint(alt) {
  const w = Math.round((alt.bus.dep - Date.now()) / 60000);
  const day = new Date(alt.bus.dep).toDateString() === new Date().toDateString() ? '' : new Date(alt.bus.dep).toDateString() === new Date(Date.now() + 864e5).toDateString() ? 'morgen ' : new Date(alt.bus.dep).toLocaleDateString('de-AT', { weekday: 'long' }) + ' ';
  const when = w <= 0 ? 'jetzt' : w <= 90 ? `in ${w} min (${hhmm(alt.bus.dep)})` : `${day}um ${hhmm(alt.bus.dep)}`;
  return `<div class="lifthint ${w < 5 || w > 90 ? 'warn' : ''}">${ico('bus')}<span>${w > 90 ? 'Nächster Bus ' : 'Bus fährt '}${when} ab ${esc(BUS.name(alt.bus.legs.find(l => l.type === 'bus').fromStop))}.</span></div>`;
}
// Bus als Routen-Option: Fußweg → Bus (Umsteigen möglich) → zu Fuß oder mit Ski weiter zum Ziel
// ski=false: nur Bus + Fußweg (Pisten/Lifte nur, wenn Start am Berg liegt).
// ski=true: letzter Abschnitt darf mit Lift + Abfahrt gehen, aber nur, wenn die Lifte bei Ankunft am Bus noch fahren.
function busAlt(a, b, nb, ski, when) {
  // im Lift: ab dem Ausstieg rechnen, so spät wie man dort ankommt
  const inLift = state.lift, rideT = inLift ? SkiGraph.rideSec(inLift) : 0;
  if (inLift) { a = G.nodes[inLift.e.to]; when = new Date(+(when || Date.now()) + rideT * 1000); }
  if (SkiGraph.dist(a, b) < 1200) return null;
  const tailNb = nb ? SkiGraph.dist(G.nodes[nb[0]], b) / WALK_MS : 0;
  let toC = null;
  const skiTail = c => {
    if (!nb) return [Infinity];
    if (!toC) toC = SkiGraph.costsTo(G, nb[0], 3);
    let best = [Infinity];
    for (const s of SkiGraph.entrySeeds(G, c, 600)) if (s[1] + toC[s[0]] + tailNb < best[0]) best = [s[1] + toC[s[0]] + tailNb, s];
    return best;
  };
  // Fußwege zum/vom Bus nur im Tal: nicht vom Berg (oder aus dem Lift) zu Fuß zur Haltestelle
  const eleOf = c => { const t = SkiTerrain.at(c); return t ? t.ele : null; };
  const flat = (p, q, m) => { const e1 = eleOf(p), e2 = eleOf(q); return e1 == null || e2 == null ? m <= 500 : Math.abs(e1 - e2) <= 120; };
  const originOk = (i, m) => flat(a, BUS.coord(i), m);
  const walkOk = (c, m) => m <= 2000 && flat(c, b, m);
  // Start/Ziel im Tal (Haltestelle zu Fuß erreichbar): Bus-Option bleibt reiner Bus + Fußweg, keine Pisten/Lifte dazwischen
  // (sonst z. B. Stuben → Albonabahn → Piste zur Rauz statt Bus ab Stuben, oder Bus nur bis St. Christoph und dann abfahren)
  const valleyFrom = BUS.nearStops(a, 1500).some(([i, m]) => originOk(i, m));
  const valleyTo = BUS.nearStops(b, 2000).some(([i, m]) => walkOk(BUS.coord(i), m));
  const tail = (i, at) => {
    const c = BUS.coord(i), m = SkiGraph.dist(c, b);
    const w = walkOk(c, m) ? m * 1.3 / WALK_MS : Infinity;
    if (!ski) return w;
    const sk = skiTail(c)[0];
    if (!liftsOpenAt(at, sk)) return w;
    return sk < w - 180 ? sk : w; // Ski nur, wenn klar schneller als zu Fuß
  };
  // Zubringer: erst mit Lift/Piste ins Tal, dann zu Fuß zur Haltestelle (nur vom Berg aus)
  // (abends/früh, Lifte zu: kein Zubringer über Lift/Piste)
  const noPre = valleyFrom || liftsClosed();
  let seeds = noPre ? [] : inLift ? [[inLift.e.to, 0]] : startSeeds(a, [1500, 4000]);
  seeds = seeds.map(x => [x[0], x[1]]);
  const pre = [];
  if (seeds.length) {
    const from = SkiGraph.costsFrom(G, seeds, 3);
    BUS.stopsGeo().features.forEach(f => {
      const i = f.properties.i, c = BUS.coord(i);
      let best = null;
      for (const [n, dm] of G.near(c, 300)) { const t = from[n] + dm * 1.3 / WALK_MS; if (isFinite(t) && (!best || t < best[0])) best = [t, n]; }
      if (best && flat(G.nodes[best[1]], c, 0)) pre.push([i, best[0], { node: best[1] }]);
    });
  }
  const j = BUS.plan(a, when || new Date(), tail, { originOk, pre });
  if (!j) return null;
  const edges = [], steps = [], now = Date.now();
  let t = rideT, lifts = 0, hardest = -1;
  const lineLen = cs => cs.reduce((x, p, i) => x + (i ? SkiGraph.dist(cs[i - 1], p) : 0), 0);
  j.legs.forEach((l, li) => {
    if (l.type === 'pre') {
      const r = SkiGraph.route(G, seeds, l.meta.node, 3);
      if (!r) return;
      addWalkLegs(r, a, l.to, r.start, l.meta.node, !!inLift);
      const tl = r.steps[r.steps.length - 1];
      if (tl && tl.key === 'walk:goal') tl.label = `Zu Fuß zur Haltestelle ${BUS.name(l.toStop)}`;
      const off = edges.length;
      r.edges.forEach(e => edges.push(e));
      r.steps.forEach(st => steps.push(Object.assign({}, st, { e0: st.e0 + off })));
      lifts += r.steps.filter(st => st.kind === 'lift').length;
      hardest = Math.max(hardest, ...r.edges.filter(e => e.kind === 'piste').map(e => e.diff));
      t += r.time; return;
    }
    if (l.type === 'walk') {
      if (l.len < 15) return;
      const e = { kind: 'walk', approach: true, len: l.len, cost: l.time, coords: [l.from, l.to], from: li === 0 ? -1 : -3, to: -3 };
      steps.push({ key: 'walk:bus' + li, kind: 'walk', approach: true, label: `Zu Fuß zur Haltestelle ${BUS.name(l.toStop)}`, name: '', len: l.len, time: l.time, e0: edges.length });
      edges.push(e); t += l.time; return;
    }
    const wait = Math.max(0, (l.dep - now) / 1000 - t), ride = (l.arr - l.dep) / 1000;
    const len = lineLen(l.coords);
    const e = { kind: 'bus', len, cost: wait + ride, coords: l.coords, from: -3, to: -3 };
    steps.push({ key: 'bus:' + l.trip, kind: 'bus', label: `Bus ${l.line} Richtung ${l.head}`, name: '', board: BUS.name(l.fromStop), alight: BUS.name(l.toStop),
      dep: l.dep, arr: l.arr, depTxt: hhmm(l.dep), arrTxt: hhmm(l.arr), wait, len, time: wait + ride, e0: edges.length,
      sub: `${BUS.name(l.fromStop)} → ${BUS.name(l.toStop)}`,
      info: `ab ${hhmm(l.dep)} · an ${hhmm(l.arr)} · ${l.stops} ${l.stops === 1 ? 'Halt' : 'Halte'} · ${fmtMin(ride)}${wait > 90 ? ` · ${fmtMin(wait)} warten` : ''}` });
    edges.push(e); t += wait + ride;
  });
  // letztes Stück: zu Fuß oder mit Ski
  const c = BUS.coord(j.stop), m = SkiGraph.dist(c, b), walkT = walkOk(c, m) ? m * 1.3 / WALK_MS : Infinity;
  const [skiT, seed] = ski && liftsOpenAt(j.arrStop, skiTail(c)[0]) ? skiTail(c) : [Infinity];
  if (walkT <= skiT + 180) {
    if (m > 15) { edges.push({ kind: 'walk', approach: true, len: m * 1.3, cost: walkT, coords: [c, b], from: -3, to: -2 }); steps.push({ key: 'walk:goal', kind: 'walk', approach: true, label: `Zu Fuß ${state.to && state.to.name ? 'zu ' + state.to.name : 'zum Ziel'}`, name: '', len: m * 1.3, time: walkT, e0: edges.length - 1 }); }
  } else {
    const r = SkiGraph.route(G, [[seed[0], 0]], nb[0], 3);
    if (!r) return null;
    if (seed[2] > 15) { const wl = seed[2] * 1.3; edges.push({ kind: 'walk', approach: true, len: wl, cost: seed[1], coords: [c, G.nodes[seed[0]]], from: -3, to: seed[0] }); }
    const off = edges.length, nx = r.steps[0];
    if (seed[2] > 15 && nx) steps.push({ key: 'walk:lift', kind: 'walk', approach: true, label: nx.kind === 'lift' ? `Zu Fuß zur Talstation ${nx.name || nx.label}` : `Zu Fuß zur ${nx.label}`, name: '', len: seed[2] * 1.3, time: seed[1], e0: off - 1 });
    r.edges.forEach(e => edges.push(e));
    r.steps.forEach(s => steps.push(Object.assign({}, s, { e0: s.e0 + off })));
    lifts += r.steps.filter(s => s.kind === 'lift').length;
    hardest = Math.max(hardest, ...r.edges.filter(e => e.kind === 'piste').map(e => e.diff));
    const tl = SkiGraph.dist(G.nodes[nb[0]], b);
    if (tl > 15) { edges.push({ kind: 'walk', approach: true, len: tl, cost: tl / WALK_MS, coords: [G.nodes[nb[0]], b], from: nb[0], to: -1 }); steps.push({ key: 'walk:goal', kind: 'walk', approach: true, label: 'Zu Fuß zum Ziel', name: '', len: tl, time: tl / WALK_MS, e0: edges.length - 1 }); }
  }
  const time = edges.reduce((x, e) => x + e.cost, 0);
  const lines = [...new Set(j.legs.filter(l => l.type === 'bus').map(l => l.line))];
  const skiEnd = ski && lifts > 0 && steps.some(st => st.kind === 'lift' && st.e0 > steps.findIndex(x => x.kind === 'bus'));
  const route = { time, edges, steps, start: -1 };
  if (inLift) { SkiGraph.prependRide(G, route, inLift); lifts += 1; }
  return { id: ski ? 'busski' : 'bus', key: ski ? 'busski' : 'bus', labels: [`Bus ${lines.join(' + ')}${skiEnd ? ' + Ski' : ''}`], maxDiff: 3, hardest, lifts, bus: j, skiEnd, valley: valleyFrom && valleyTo, ctx: { a, b, nb, ski }, route };
}

// ---------- Kopfbereich ----------
function showDirUi() { syncMode();
  const inDir = state.mode === 'dir' || (state.mode === 'pick' && !$('dirhead').classList.contains('hidden') && state.pickOnMap);
  $('dirhead').classList.toggle('hidden', !(state.mode === 'dir' || state.pickOnMap));
  $('searchbar').classList.toggle('hidden', state.mode === 'dir' || !!state.pickOnMap);
  $('fromText').textContent = state.from ? state.from.name : 'Mein Standort';
  $('toText').textContent = state.to ? state.to.name : 'Ziel wählen';
  return inDir;
}
function openPick(which, hint) {
  state.mode = 'pick'; state.pick = which; state.pickOnMap = null;
  $('dirhead').classList.add('hidden'); $('searchbar').classList.remove('hidden');
  $('btnBack').classList.remove('hidden');
  q.value = ''; q.placeholder = hint || (which === 'from' ? 'Start wählen' : 'Ziel wählen');
  $('btnClear').classList.add('hidden');
  hideSheet(); suggestOpen = true; renderSuggest(); setTimeout(() => q.focus(), 50);
}
$('fromField').onclick = () => openPick('from');
$('toField').onclick = () => openPick('to');
$('btnSwap').onclick = () => {
  const f = state.from, t = state.to;
  state.from = t && t.name === 'Mein Standort' ? null : t;
  state.to = f || (me ? { name: 'Mein Standort', coord: me, icon: '◎' } : null);
  computeRoute();
};
$('btnDirBack').onclick = () => goBack();
$('btnBack').onclick = () => goBack();

function goBack() {
  suggestOpen = false; $('suggest').classList.add('hidden'); q.blur();
  if (state.mode === 'pick' || state.pickOnMap) {
    state.pickOnMap = null; q.placeholder = 'Wohin? Hütte, Lift, Piste, Ort …';
    if (state.to || state.from) { state.mode = 'dir'; computeRoute(); } else toBrowse();
    return;
  }
  if (state.mode === 'dir') {
    clearRoute(); setMarker('start', null);
    $('dirhead').classList.add('hidden'); $('searchbar').classList.remove('hidden');
    if (state.to && state.to.name !== 'Mein Standort') { showPlace(state.to); return; }
    toBrowse(); return;
  }
  toBrowse();
}
function toBrowse() {
  simClear();
  Apres.cancelPick();
  state.mode = 'browse'; state.place = null; state.from = state.to = null; state.pickOnMap = null;
  q.value = ''; q.placeholder = 'Wohin? Hütte, Lift, Piste, Ort …';
  $('btnBack').classList.add('hidden'); $('btnClear').classList.add('hidden');
  $('dirhead').classList.add('hidden'); $('searchbar').classList.remove('hidden');
  setMarker('goal', null); setMarker('start', null); clearRoute(); hideSheet(); setChip(null); poiFocus(null);
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
}

// ---------- Tippen / lange drücken auf die Karte ----------
function featureAt(pt) {
  const box = [[pt.x - 16, pt.y - 16], [pt.x + 16, pt.y + 16]];
  if (map.getLayer('bus-stops')) { const bf = map.queryRenderedFeatures(box, { layers: ['bus-stops'] }); if (bf.length) return bf[0]; }
  if (map.getLayer('poi')) { const pf = map.queryRenderedFeatures(box, { layers: ['poi'] }); if (pf.length) return pf[0]; }
  const f = map.queryRenderedFeatures(box, { layers: ['lifts', 'pistes', 'piste-areas'] }).filter(x => x.properties.kind !== 'station');
  return f.find(x => x.properties.kind === 'lift') || f.find(x => x.properties.name) || f[0];
}
function placeFromFeature(f, lngLat) {
  if (f.layer && f.layer.id === 'poi') return SkiPOI.place(f.properties.i);
  if (f.layer && f.layer.id === 'bus-stops') return busPlace(f.properties.i);
  const s = G.segs[f.properties.i];
  const name = s.kind === 'lift' ? (s.name || SkiGraph.LIFT_NAMES[s.liftType]) : (s.ref || s.name ? SkiGraph.pisteTitle(s) + (SkiGraph.pisteSub(s) ? ' · ' + SkiGraph.pisteSub(s) : '') : 'Piste ohne Namen');
  const sub = s.kind === 'lift' ? (SkiGraph.LIFT_NAMES[s.liftType] || 'Lift') : `Piste · ${DIFF_TXT[s.diff]}`;
  const coord = s.kind === 'lift' ? s.coords[0] : [lngLat.lng, lngLat.lat];
  return { name, sub: s.kind === 'lift' ? sub + ' · Talstation' : sub, icon: s.kind === 'lift' ? '🚡' : '⛷️', coord, seg: s };
}
// Lange gedrückt: Namen der Stelle zeigen (Hütte in der Nähe, Piste/Lift darunter, sonst Adresse aus OSM)
function droppedPin(lngLat, pt) {
  const c = [lngLat.lng, lngLat.lat];
  const np = SkiPOI.nearest(c, 60);
  if (np) return SkiPOI.place(np[0]);
  const f = pt && featureAt(pt);
  if (f && f.layer.id !== 'poi') { const p = placeFromFeature(f, lngLat); p.coord = c; p.sub = (p.sub || '').replace(' · Talstation', '') + ' · markierte Stelle'; p.icon = '📍'; return p; }
  const p = { name: 'Markierter Ort', sub: `${lngLat.lat.toFixed(5)}, ${lngLat.lng.toFixed(5)}`, icon: '📍', coord: c, lookup: true, hang: true };
  return p;
}
async function reverseName(p) {
  try {
    const u = 'https://nominatim.openstreetmap.org/reverse?' + new URLSearchParams({ lat: p.coord[1], lon: p.coord[0], format: 'jsonv2', zoom: '17', 'accept-language': 'de' });
    const j = await SkiSearch.polite(u);
    if (state.place !== p || !j) return;
    const a = j.address || {};
    const name = j.name || a.peak || a.hamlet || a.road || a.village || a.locality;
    if (!name) return;
    p.name = name; p.sub = [a.village || a.town || a.hamlet || a.municipality, `${p.coord[1].toFixed(5)}, ${p.coord[0].toFixed(5)}`].filter(Boolean).join(' · ');
    const h = document.querySelector('#sheetBody h2'); if (h) h.textContent = name;
    const sb = document.querySelector('#sheetBody .sub'); if (sb) sb.textContent = p.sub;
    q.value = name;
  } catch (e) {}
}

map.on('click', e => {
  if (!G) return;
  // graue Alternativroute angetippt → diese wählen
  if (state.mode === 'dir' && map.getLayer('alts-hit')) {
    const f = map.queryRenderedFeatures([[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]], { layers: ['alts-hit'] })[0];
    if (f && state.alts[f.properties.i]) { state.sel = f.properties.i; if (!state.alts[state.sel].bus) localStorage.setItem('skinavi.opt', state.alts[state.sel].id); renderRoute(false); return; }
  }
  if (suggestOpen && state.mode !== 'pick') { suggestOpen = false; renderSuggest(); q.blur(); return; }
  if (state.pickOnMap) {
    const f = featureAt(e.point);
    const p = f ? placeFromFeature(f, e.lngLat) : droppedPin(e.lngLat, e.point);
    if (state.pickOnMap === 'from') state.from = p; else state.to = p;
    state.pickOnMap = null; computeRoute(); return;
  }
  if (state.mode === 'dir') return; // Route bleibt stehen; Felder oben zum Ändern
  const f = featureAt(e.point);
  const bau = f ? -1 : Bauten.hit(e.point);
  if (f) showPlace(placeFromFeature(f, e.lngLat));
  else if (bau >= 0) showPlace(Bauten.place(bau, e.lngLat));
  else if (SkiTerrain.full && SkiTerrain.at([e.lngLat.lng, e.lngLat.lat])) showPlace({ name: 'Hang', sub: `${e.lngLat.lat.toFixed(5)}, ${e.lngLat.lng.toFixed(5)}`, icon: '📍', coord: [e.lngLat.lng, e.lngLat.lat], hang: true });
  else if (state.mode === 'place') toBrowse();
});
// Lange drücken = Stecknadel (wie Google Maps)
let lp = null;
map.on('touchstart', e => { if (e.originalEvent.touches.length !== 1) return; const ll = e.lngLat; const pt = e.point; lp = setTimeout(() => { lp = null; if (state.mode !== 'dir') showPlace(droppedPin(ll, pt)); }, 600); });
['touchend', 'touchmove', 'touchcancel', 'movestart'].forEach(ev => map.on(ev, () => { if (lp) { clearTimeout(lp); lp = null; } }));
map.on('contextmenu', e => { if (state.mode !== 'dir') showPlace(droppedPin(e.lngLat, e.point)); });

// ---------- Blatt unten ----------
// keep: gleiche Ansicht nur aktualisiert (z. B. Gehwege nachgeladen) → Größe und Scroll-Position bleiben, wie Flo sie gezogen hat
function sheet(html, keep) { if (gate.on && !html.includes('id="tmOk"')) return; syncMode(); const b = $('sheetBody'), y = b.scrollTop; b.innerHTML = html; $('sheet').classList.remove('hidden'); if (keep) b.scrollTop = y; else { $('sheet').classList.remove('mini'); b.scrollTop = 0; } adjustFabs(); }
function hideSheet() { if (gate.on) return; syncMode(); $('sheet').classList.add('hidden'); adjustFabs(); if (gate.lifted) setTimeout(() => gate.back(), 600); }
function adjustFabs() { const s = $('sheet'); $('fabs').style.bottom = (s.classList.contains('hidden') ? 46 : s.offsetHeight + 12) + 'px'; }
new ResizeObserver(adjustFabs).observe($('sheet'));
// Blatt unten wie bei Google Maps: nach oben/unten ziehen, rastet ein (klein · halb · groß); Tippen auf den Griff wechselt
(() => {
  const sh = $('sheet'), body = $('sheetBody'), grip = document.querySelector('.grip');
  const snaps = () => [Math.min(150, innerHeight * 0.2), innerHeight * 0.4, innerHeight * 0.85];
  const setLevel = i => { sh.classList.toggle('mini', i === 0); sh.classList.toggle('expanded', i === 2); };
  const level = () => sh.classList.contains('expanded') ? 2 : sh.classList.contains('mini') ? 0 : 1;
  grip.onclick = () => gate.on || setLevel(level() === 2 ? 1 : 2);
  // eingeklappt: Tippen auf Dauer/Ankunft klappt wieder auf
  body.addEventListener('click', e => { if (level() === 0 && e.target.closest('.summary, .subsum')) setLevel(1); });
  let st = null;
  sh.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || gate.on) return;
    const t = e.touches[0];
    st = { l0: level(), y0: t.clientY, h0: sh.getBoundingClientRect().height, onGrip: !body.contains(e.target), drag: false, top: body.scrollTop <= 0, hist: [[t.clientY, e.timeStamp]] };
  }, { passive: true });
  sh.addEventListener('touchmove', e => {
    if (!st) return;
    const y = e.touches[0].clientY, dy = y - st.y0;
    st.hist.push([y, e.timeStamp]); if (st.hist.length > 6) st.hist.shift();
    if (!st.drag) {
      if (Math.abs(dy) < 6) return;
      // Inhalt scrollen lassen, außer: am Griff, nach oben solange nicht ganz offen, nach unten wenn ganz oben gescrollt
      if (st.onGrip || (dy < 0 && level() < 2) || (dy > 0 && st.top && body.scrollTop <= 0)) { st.drag = true; st.y0 = y; sh.style.transition = 'none'; }
      else { st = null; return; }
    }
    e.preventDefault();
    const h = Math.max(70, Math.min(innerHeight * 0.9, st.h0 - (y - st.y0)));
    sh.style.maxHeight = h + 'px'; sh.style.height = h + 'px';
  }, { passive: false });
  const end = () => {
    if (!st || !st.drag) { st = null; return; }
    const h = sh.getBoundingClientRect().height, a = st.hist[0], b = st.hist[st.hist.length - 1];
    const v = (b[0] - a[0]) / Math.max(1, b[1] - a[1]); // px/ms, positiv = nach unten
    const S = snaps(); let i = 0; S.forEach((s, k) => { if (Math.abs(s - h) < Math.abs(S[i] - h)) i = k; });
    if (v > 0.5) i = Math.max(0, S.filter(s => s < h - 10).length - 1);   // schnell nach unten gewischt: eine Stufe kleiner
    else if (v < -0.5) i = Math.min(2, S.filter(s => s <= h + 10).length); // schnell nach oben: eine Stufe größer
    sh.style.transition = ''; sh.style.maxHeight = ''; sh.style.height = '';
    // ganz nach unten gewischt (unter die kleinste Stufe oder von klein aus nach unten): Blatt schließen (Flo 21.12.)
    // Ausnahme Routenansicht: dort bleibt eingeklappt Dauer + Ankunft stehen
    const close = state.mode !== 'dir' && !document.body.classList.contains('navigating') && (h < S[0] - 40 || (st.l0 === 0 && v > 0.3));
    if (close) { setLevel(1); hideSheet(); st = null; return; }
    setLevel(Math.max(0, Math.min(2, i)));
    st = null;
  };
  sh.addEventListener('touchend', end); sh.addEventListener('touchcancel', end);
})();

let toastT = null;
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 3500); }

// Kein Seitenzoom (iOS: Doppeltipp/Pinch auf die Oberfläche), Karte zoomt weiter normal
['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
let lastTouchEnd = 0;
document.addEventListener('touchend', e => { const now = Date.now(); if (now - lastTouchEnd < 350 && !e.target.closest('#map')) e.preventDefault(); lastTouchEnd = now; }, { passive: false });

// Offline-Fähigkeit (App + Daten + angesehene Karte)
if ('serviceWorker' in navigator) {
  // Die App startet aus dem eigenen Speicher (sofort, auch bei schlechtem Netz). Ist inzwischen eine neue Fassung da und wurde noch nichts
  // angetippt, einmal neu laden; sonst gilt sie ab dem nächsten Öffnen.
  let used = !navigator.serviceWorker.controller, t0 = performance.now(); addEventListener('pointerdown', () => { used = true; }, { capture: true, once: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!used && performance.now() - t0 < 30000) { used = true; location.reload(); } });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}));
}

// Anonyme Zählung, welche Bereiche geöffnet werden (nur Summen, siehe rec.js USE)
[['showSettings', 'Einstellungen'], ['showAbout', 'Über'], ['showFeedback', 'Feedback geöffnet'], ['showEvents', 'Events'], ['showWx', 'Wetter'], ['showAvSheet', 'Lawine'], ['showCatQuery', 'Kategorie-Suche']].forEach(([fn, label]) => {
  const f = window[fn]; if (typeof f !== 'function') return;
  window[fn] = function () { USE.x('feat', label); return f.apply(this, arguments); };
});

// Nachmittags und abends steht Après-Ski vorne in der Auswahlleiste
if (new Date().getHours() >= 14 || new Date().getHours() < 4) $('toSlope').before(document.querySelector('.chip[data-cat="apres"]'));
