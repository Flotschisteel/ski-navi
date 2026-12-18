'use strict';
// SkiNavi Arlberg – Oberfläche
const BBOX = [47.08, 10.03, 47.28, 10.34]; // S, W, N, E
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const QUERY = `[out:json][timeout:120];(
way["piste:type"~"downhill|connection|skitour"](${BBOX});
relation["piste:type"="downhill"](${BBOX});
way["aerialway"](${BBOX}););out body geom;`;
const COLORS = ['#2ecc71', '#1e6ff0', '#e0281e', '#111111', '#f1c40f'];
const DIFF_TXT = ['Anfänger', 'blau', 'rot', 'schwarz', 'Skiroute'];

const $ = id => document.getElementById(id);
let G = null, start = null, goal = null, me = null, follow = false, lastRoute = null;
const markers = {};

const map = new maplibregl.Map({
  container: 'map',
  style: {
    version: 8,
    sources: {
      topo: {
        type: 'raster', tileSize: 256, maxzoom: 17,
        tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://b.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'],
        attribution: 'Karte: © OpenStreetMap-Mitwirkende, SRTM | Stil: © OpenTopoMap (CC-BY-SA)'
      }
    },
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    layers: [{ id: 'topo', type: 'raster', source: 'topo' }]
  },
  center: [10.2, 47.17], zoom: 11.5
});
map.addControl(new maplibregl.NavigationControl(), 'top-right');

async function loadData() {
  // 1. vorbereitete Datei (schnell, später offline), 2. Fallback: live von OpenStreetMap
  try {
    const r = await fetch('data/arlberg.json');
    if (r.ok) return await r.json();
  } catch (e) { /* weiter */ }
  $('status').textContent = 'Lade live von OpenStreetMap (dauert ~20 s) …';
  const r = await fetch(OVERPASS, { method: 'POST', body: 'data=' + encodeURIComponent(QUERY) });
  if (!r.ok) throw new Error('Overpass ' + r.status);
  return await r.json();
}

function toGeoJSON(segs) {
  return {
    type: 'FeatureCollection',
    features: segs.map(s => ({
      type: 'Feature',
      properties: { kind: s.kind, diff: s.diff ?? -1, name: s.name, area: !!s.area, lift: s.liftType || '' },
      geometry: { type: 'LineString', coordinates: s.coords }
    }))
  };
}

map.on('load', async () => {
  let osm;
  try { osm = await loadData(); }
  catch (e) { $('status').textContent = 'Daten konnten nicht geladen werden: ' + e.message; return; }
  const segs = SkiGraph.extractSegments(osm);
  G = SkiGraph.buildGraph(segs);
  const nP = segs.filter(s => s.kind === 'piste').length, nL = segs.filter(s => s.kind === 'lift').length;
  $('status').textContent = `${nP} Pistenstücke, ${nL} Lifte geladen`;
  const bb = new maplibregl.LngLatBounds();
  segs.forEach(s => { if (s.kind === 'lift') s.coords.forEach(c => bb.extend(c)); });
  map.fitBounds(bb, { padding: 20, duration: 0 });

  map.addSource('ski', { type: 'geojson', data: toGeoJSON(segs) });
  map.addLayer({
    id: 'pistes', type: 'line', source: 'ski', filter: ['!=', ['get', 'kind'], 'lift'],
    paint: {
      'line-color': ['match', ['get', 'diff'], 0, COLORS[0], 1, COLORS[1], 2, COLORS[2], 3, COLORS[3], 4, COLORS[4], '#888'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 15, 4],
      'line-opacity': ['case', ['get', 'area'], 0.4, 0.9]
    }
  });
  // Skirouten zusätzlich gestrichelt (Datenausdrücke gehen bei line-dasharray nicht)
  map.addLayer({
    id: 'skiroutes', type: 'line', source: 'ski', filter: ['all', ['!=', ['get', 'kind'], 'lift'], ['==', ['get', 'diff'], 4]],
    paint: { 'line-color': '#111', 'line-width': 1, 'line-dasharray': [2, 2] }
  });
  map.addLayer({
    id: 'lifts', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    paint: { 'line-color': '#444', 'line-width': 2, 'line-dasharray': [3, 1] }
  });
  map.addLayer({
    id: 'lift-names', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'], minzoom: 13,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': ['Open Sans Semibold'] },
    paint: { 'text-halo-color': '#fff', 'text-halo-width': 1.5 }
  });
  map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#fff', 'line-width': 9, 'line-opacity': 0.9 } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': ['get', 'color'], 'line-width': 5 } });
});

function setMarker(name, c, color) {
  if (markers[name]) markers[name].remove();
  markers[name] = c ? new maplibregl.Marker({ color }).setLngLat(c).addTo(map) : null;
}

map.on('click', e => {
  if (!G) return;
  const c = [e.lngLat.lng, e.lngLat.lat];
  if (!start || (start && goal)) { start = c; goal = null; setMarker('goal', null); setMarker('start', c, '#27ae60'); $('hint').textContent = 'Jetzt Ziel antippen.'; clearRoute(); }
  else { goal = c; setMarker('goal', c, '#c0392b'); compute(); }
});

function maxDiff() { return +document.querySelector('input[name=maxd]:checked').value; }
document.querySelectorAll('input[name=maxd]').forEach(r => r.addEventListener('change', () => { if (start && goal) compute(); }));

function clearRoute() {
  $('steps').innerHTML = '';
  lastRoute = null;
  const src = map.getSource('route'); if (src) src.setData({ type: 'FeatureCollection', features: [] });
}

function fmtMin(s) { return Math.max(1, Math.round(s / 60)) + ' min'; }
function fmtLen(m) { return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m'; }

function compute() {
  const a = SkiGraph.nearestNode(G, start), b = SkiGraph.nearestNode(G, goal);
  if (!a || !b) { $('hint').textContent = 'Keine Piste/kein Lift in der Nähe gefunden.'; return; }
  const r = SkiGraph.route(G, a[0], b[0], maxDiff());
  if (!r) { $('hint').textContent = 'Keine Route gefunden. Schwierigkeit erhöhen oder andere Punkte wählen.'; clearRoute(); return; }
  lastRoute = r;
  const feats = r.edges.map(e => ({
    type: 'Feature',
    properties: { color: e.kind === 'lift' ? '#555' : e.kind === 'walk' ? '#9b59b6' : COLORS[e.diff] || '#888' },
    geometry: { type: 'LineString', coordinates: edgeCoords(e) }
  }));
  map.getSource('route').setData({ type: 'FeatureCollection', features: feats });
  const hardest = Math.max(-1, ...r.steps.filter(s => s.kind === 'piste').map(s => s.diff));
  $('hint').textContent = `≈ ${fmtMin(r.time)} · schwerste Piste: ${hardest >= 0 ? DIFF_TXT[hardest] : '–'}`;
  $('steps').innerHTML = r.steps.map(s => {
    const dot = s.kind === 'lift' ? '<i class="lift"></i>' : s.kind === 'piste' ? `<i class="d${s.diff}"></i>` : '';
    return `<li>${dot} ${s.label} <small>${fmtLen(s.len)}, ${fmtMin(s.time)}</small></li>`;
  }).join('');
}

function edgeCoords(e) {
  // Lift: ganze Seillinie zeichnen, sonst Knoten -> Knoten
  return e.kind === 'lift' ? (e.down ? G.segs[e.seg].coords.slice().reverse() : G.segs[e.seg].coords) : [G.nodes[e.from], G.nodes[e.to]];
}

// GPS
$('btnStartGps').onclick = () => {
  if (!me) { locate(true); return; }
  useMeAsStart();
};
function useMeAsStart() {
  start = me; goal = null; setMarker('start', me, '#27ae60'); setMarker('goal', null); clearRoute();
  $('hint').textContent = 'Start = dein Standort. Jetzt Ziel antippen.';
}
$('btnReset').onclick = () => { start = goal = null; setMarker('start', null); setMarker('goal', null); clearRoute(); $('hint').textContent = 'Tippe auf die Karte: 1. Start, 2. Ziel.'; };
$('btnFollow').onclick = () => { follow = !follow; $('btnFollow').classList.toggle('on', follow); if (follow && me) map.easeTo({ center: me, zoom: 15 }); if (!me) locate(false); };

let watchId = null, meMarker = null;
function locate(thenStart) {
  if (!navigator.geolocation) { $('hint').textContent = 'GPS nicht verfügbar.'; return; }
  if (watchId == null) {
    watchId = navigator.geolocation.watchPosition(p => {
      const first = !me;
      me = [p.coords.longitude, p.coords.latitude];
      if (!meMarker) {
        const el = document.createElement('div');
        el.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#1e90ff;border:3px solid #fff;box-shadow:0 0 6px #0008';
        meMarker = new maplibregl.Marker({ element: el }).setLngLat(me).addTo(map);
      } else meMarker.setLngLat(me);
      if (follow) map.easeTo({ center: me });
      if (first && thenStart) useMeAsStart();
    }, err => { $('hint').textContent = 'GPS-Fehler: ' + err.message; }, { enableHighAccuracy: true, maximumAge: 5000 });
  }
}
