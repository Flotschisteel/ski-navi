'use strict';
// SkiNavi Arlberg – Oberfläche im Stil einer Karten-App
const COLORS = ['#2ecc71', '#1e6ff0', '#e0281e', '#111111', '#f1c40f'];
const DIFF_TXT = ['Anfänger', 'blau', 'rot', 'schwarz', 'Skiroute'];
const NEAR_NET_M = 3000; // Standort zählt als „im Skigebiet“, wenn so nah am Netz

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let G = null, INDEX = [];
let me = null;            // [lon, lat] aktueller Standort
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
const map = new maplibregl.Map({
  container: 'map',
  style: {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources: {
      topo: {
        type: 'raster', tileSize: 256, maxzoom: 17,
        tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://b.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'],
        attribution: '© OpenStreetMap-Mitwirkende, SRTM | OpenTopoMap (CC-BY-SA) | Pisten: OpenSkiMap'
      },
      dem: {
        type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14,
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        attribution: 'Höhen: Mapzen/AWS Terrain Tiles'
      }
    },
    layers: [{ id: 'topo', type: 'raster', source: 'topo' }],
    sky: { 'sky-color': '#8cc0f5', 'horizon-color': '#e8f1ff', 'fog-color': '#e8f1ff', 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.95 }
  },
  center: [10.2, 47.17], zoom: 11.3, pitch: 55, bearing: -15, maxPitch: 80,
  attributionControl: { compact: true }
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

let is3d = true;
function set3d(on) {
  is3d = on;
  if (on) { map.setTerrain({ source: 'dem', exaggeration: 1.3 }); map.easeTo({ pitch: 55, duration: 600 }); }
  else { map.setTerrain(null); map.easeTo({ pitch: 0, bearing: 0, duration: 600 }); }
  $('btn3d').textContent = on ? '2D' : '3D';
  localStorage.setItem('skinavi.3d', on ? '1' : '0');
}
$('btn3d').onclick = () => set3d(!is3d);
// MapLibre 4: nach abgebrochenen Kamerafahrten bleibt die Geländehöhe manchmal eingefroren → Kamera im Berg, Karte weiß
map.on('moveend', () => { setTimeout(() => { if (map._elevationFreeze && !map.isMoving()) { map._elevationFreeze = false; map.triggerRepaint(); } }, 50); });
// Höhendaten nicht erreichbar (z. B. kein Netz): automatisch auf 2D, damit die Karte sichtbar bleibt
let demErrors = 0;
map.on('error', e => {
  if (e.sourceId === 'dem' && is3d && ++demErrors >= 3) { set3d(false); toast('3D-Gelände nicht verfügbar, zeige 2D'); }
});

async function loadData() {
  const r = await fetch('data/arlberg.json');
  if (!r.ok) throw new Error('Daten ' + r.status);
  return r.json();
}

function toGeoJSON(segs) {
  const features = [];
  segs.forEach((s, i) => {
    const props = { i, kind: s.kind, diff: s.diff ?? -1, name: s.name || '', area: !!s.area };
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

map.on('load', async () => {
  set3d(localStorage.getItem('skinavi.3d') !== '0');
  let osm;
  try { osm = await loadData(); } catch (e) { toast('Daten konnten nicht geladen werden: ' + e.message); return; }
  const segs = SkiGraph.extractSegments(osm);
  G = SkiGraph.buildGraph(segs);
  G.LIFT_NAMES = SkiGraph.LIFT_NAMES;
  INDEX = SkiSearch.buildIndex(G);

  map.addSource('ski', { type: 'geojson', data: toGeoJSON(segs) });
  const pisteColor = ['match', ['get', 'diff'], 0, COLORS[0], 1, COLORS[1], 2, COLORS[2], 3, COLORS[3], 4, COLORS[4], '#888'];
  map.addLayer({ id: 'piste-areas', type: 'fill', source: 'ski', filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': pisteColor, 'fill-opacity': 0.18 } });
  map.addLayer({ id: 'pistes', type: 'line', source: 'ski', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'kind'], 'lift']],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': pisteColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 13, 3, 16, 6], 'line-opacity': 0.95 } });
  map.addLayer({ id: 'skiroutes', type: 'line', source: 'ski', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'kind'], 'lift'], ['==', ['get', 'diff'], 4]],
    paint: { 'line-color': '#111', 'line-width': 1, 'line-dasharray': [2, 2] } });
  map.addLayer({ id: 'lifts', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    paint: { 'line-color': '#3c4043', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 15, 3] } });
  map.addLayer({ id: 'stations', type: 'circle', source: 'ski', filter: ['==', ['get', 'kind'], 'station'], minzoom: 12,
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 5], 'circle-color': '#fff', 'circle-stroke-color': '#3c4043', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'lift-names', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'], minzoom: 12.5,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-size': 12, 'text-font': ['Open Sans Semibold'] },
    paint: { 'text-color': '#202124', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
  map.addLayer({ id: 'piste-names', type: 'symbol', source: 'ski', filter: ['all', ['==', ['get', 'kind'], 'piste'], ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'name'], '']], minzoom: 14,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': ['Open Sans Semibold'] },
    paint: { 'text-color': pisteColor, 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });

  map.addSource('alts', { type: 'geojson', data: EMPTY });
  map.addSource('route', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'alts', type: 'line', source: 'alts', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#9aa0a6', 'line-width': 6, 'line-opacity': 0.8 } });
  // Route wie bei Google: kräftiger blauer Rand, innen Farbe der Piste (Lift weiß)
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1a56db', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 7, 16, 14] } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 16, 7] } });

  const bb = new maplibregl.LngLatBounds();
  segs.forEach(s => { if (s.kind === 'lift') s.coords.forEach(c => bb.extend(c)); });
  // Erst von oben einpassen, dann kippen (gekippt eingepasst wäre zu weit weg)
  map.jumpTo({ pitch: 0, bearing: 0 });
  map.fitBounds(bb, { padding: 20, duration: 0 });
  if (is3d) map.jumpTo({ pitch: 50, bearing: -15, zoom: map.getZoom() + 0.9 });
  startGps();
  // Quellenangabe eingeklappt starten (Platz am Handy)
  document.querySelectorAll('.maplibregl-ctrl-attrib').forEach(el => el.classList.remove('maplibregl-compact-show'));
});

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
let meMarker = null, gpsAsked = false;
function startGps() {
  if (!navigator.geolocation || gpsAsked) return;
  gpsAsked = true;
  navigator.geolocation.watchPosition(p => {
    me = [p.coords.longitude, p.coords.latitude];
    if (!meMarker) { const el = document.createElement('div'); el.className = 'me-dot'; meMarker = new maplibregl.Marker({ element: el }).setLngLat(me).addTo(map); }
    else meMarker.setLngLat(me);
    if (typeof Nav !== 'undefined' && Nav.active) { Nav.onPosition(me); return; }
    if (follow) map.easeTo({ center: me, duration: 500 });
  }, err => { if (err.code === 1) toast('Standort nicht freigegeben. Start dann bitte suchen.'); },
  { enableHighAccuracy: true, maximumAge: 5000 });
}
function meInArea() {
  if (!me || !G) return false;
  const n = SkiGraph.nearestNode(G, me, NEAR_NET_M);
  return !!n && n[1] <= NEAR_NET_M;
}
$('btnLocate').onclick = () => {
  if (!me) { startGps(); toast('Suche Standort …'); return; }
  if (!follow) { follow = true; $('btnLocate').classList.add('on'); map.easeTo({ center: me, zoom: Math.max(map.getZoom(), 15), duration: 600 }); }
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
  if (v.length >= 3) searchTimer = setTimeout(() => remoteSearch(v), 900);
});
q.addEventListener('keydown', e => { if (e.key === 'Enter' && q.value.trim().length >= 2) { clearTimeout(searchTimer); remoteSearch(q.value.trim()); } if (e.key === 'Enter') { const first = $('suggest').querySelector('li[data-i]'); if (first) first.click(); } if (e.key === 'Escape') goBack(); });
$('btnClear').onclick = () => { q.value = ''; $('btnClear').classList.add('hidden'); renderSuggest(); q.focus(); };

let remote = [];
async function remoteSearch(v) {
  lastQ = v;
  try { const r = await SkiSearch.searchRemote(v); if (lastQ === v) { remote = r; renderSuggest(); } }
  catch (e) { if (e.name !== 'AbortError') { remote = []; renderSuggest(); } }
}

let shown = [], suggestOpen = false;
function syncMode() { document.body.className = document.body.className.replace(/\bmode-\w+/g, '').trim() + ' mode-' + state.mode; }
function renderSuggest() {
  const ul = $('suggest');
  syncMode();
  if (!suggestOpen) { ul.classList.add('hidden'); document.body.classList.remove('sugg'); return; }
  const v = q.value.trim();
  shown = [];
  let html = '';
  if (state.mode === 'pick' && !v) {
    shown.push({ special: 'me', name: 'Mein Standort', icon: '◎', sub: me ? (meInArea() ? 'GPS' : 'GPS · außerhalb des Skigebiets') : 'GPS noch nicht verfügbar' });
    shown.push({ special: 'map', name: 'Auf der Karte wählen', icon: '📍', sub: 'Danach auf die Karte tippen' });
  }
  if (!v) {
    if (state.mode !== 'pick') { ul.classList.add('hidden'); return; }
  } else {
    const loc = SkiSearch.searchLocal(INDEX, v, 8);
    // Treffer aus OSM nur weglassen, wenn derselbe Name schon lokal ganz in der Nähe vorkommt
    const dup = r => loc.some(l => l.kind === 'lift' && SkiSearch.norm(l.name) === SkiSearch.norm(r.name) && SkiGraph.dist(l.coord, r.coord) < 300);
    const rem = remote.filter(r => (r._chip || SkiSearch.norm(lastQ) === SkiSearch.norm(v)) && !dup(r));
    shown.push(...loc, ...rem.slice(0, 10));
  }
  shown.forEach((it, i) => {
    html += `<li data-i="${i}"><span class="ic">${it.icon}</span><span><div class="t">${esc(it.name)}</div><div class="s">${esc(it.sub || '')}</div></span></li>`;
  });
  if (v && !shown.length) html += '<li class="hdr">Nichts gefunden</li>';
  ul.innerHTML = html;
  ul.classList.toggle('hidden', !html);
  document.body.classList.toggle('sugg', !!html);
  ul.querySelectorAll('li[data-i]').forEach(li => li.onclick = () => choose(shown[+li.dataset.i]));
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

document.querySelectorAll('.chip').forEach(ch => ch.onclick = async () => {
  q.value = ch.textContent.replace(/^\S+\s/, ''); suggestOpen = true; $('btnClear').classList.remove('hidden'); $('btnBack').classList.remove('hidden');
  remote = []; lastQ = ch.dataset.q; renderSuggest();
  try { remote = await SkiSearch.searchRemote(ch.dataset.q); lastQ = q.value; remote.forEach(r => r._chip = true); } catch (e) { toast('Suche nicht erreichbar (offline?)'); }
  renderSuggest();
});

// ---------- Ort ----------
function showPlace(p) {
  state.mode = 'place'; state.place = p;
  q.value = p.name; $('btnClear').classList.remove('hidden'); $('btnBack').classList.remove('hidden');
  setMarker('goal', p.coord); setMarker('start', null); clearRoute();
  map.easeTo({ center: p.coord, zoom: Math.max(map.getZoom(), 14), duration: 700 });
  sheet(`<h2>${esc(p.name)}</h2><div class="sub">${esc(p.sub || '')}</div>
    <div class="actions"><button class="btn primary" id="aRoute">➜ Route</button><button class="btn" id="aStart">Als Start</button>${p.seg && p.seg.kind === 'lift' && !/Bergstation/.test(p.name) ? '<button class="btn" id="aTop">Zur Bergstation</button>' : ''}</div>`);
  if ($('aTop')) $('aTop').onclick = () => { state.to = { name: p.name + ' Bergstation', sub: 'Bergstation', icon: '🚡', coord: p.seg.coords[p.seg.coords.length - 1] }; state.from = null; computeRoute(); };
  $('aRoute').onclick = () => { state.to = p; state.from = null; computeRoute(); };
  $('aStart').onclick = () => { state.from = p; state.to = null; state.mode = 'pick'; state.pick = 'to'; showDirUi(); openPick('to'); };
}

// ---------- Route ----------
function endpoint(p) { return p ? p.coord : (meInArea() ? me : null); }
function computeRoute() {
  state.mode = 'dir';
  showDirUi();
  const a = endpoint(state.from), b = state.to && state.to.coord;
  if (!a) { openPick('from', me ? 'Du bist außerhalb des Skigebiets: Start wählen' : 'Start wählen'); return; }
  if (!b) { openPick('to'); return; }
  setMarker('start', a); setMarker('goal', b);
  const na = SkiGraph.nearestNode(G, a), nb = SkiGraph.nearestNode(G, b);
  state.alts = (na && nb) ? SkiGraph.alternatives(G, na[0], nb[0]) : [];
  const pref = localStorage.getItem('skinavi.opt') || 'black';
  let i = state.alts.findIndex(x => x.id === pref || x.labels.some(l => l === optLabel(pref)));
  state.sel = i >= 0 ? i : 0;
  renderRoute(true);
}
function optLabel(id) { return { blue: 'Nur blau', red: 'Bis rot', black: 'Bis schwarz', all: 'Mit Skirouten', fewlifts: 'Wenig Lifte' }[id]; }

function fmtMin(s) { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; }
function fmtLen(m) { return m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(m) + ' m'; }
function edgeCoords(e) { return e.kind === 'lift' ? (e.down ? G.segs[e.seg].coords.slice().reverse() : G.segs[e.seg].coords) : [G.nodes[e.from], G.nodes[e.to]]; }
function routeLine(r) { const c = []; r.edges.forEach(e => { const ec = edgeCoords(e); if (c.length) ec.shift(); c.push(...ec); }); return c; }

function renderRoute(fit) {
  const alts = state.alts;
  if (!alts.length) {
    map.getSource('route').setData(EMPTY); map.getSource('alts').setData(EMPTY);
    sheet('<div class="none">Keine Route gefunden. Liegt Start oder Ziel außerhalb des Pistennetzes?</div>');
    return;
  }
  const cur = alts[state.sel];
  map.getSource('alts').setData({ type: 'FeatureCollection', features: alts.filter((_, i) => i !== state.sel).map(a => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: routeLine(a.route) } })) });
  map.getSource('route').setData({ type: 'FeatureCollection', features: cur.route.edges.map(e => ({ type: 'Feature',
    properties: { color: e.kind === 'lift' ? '#ffffff' : e.kind === 'walk' ? '#c39bd3' : (e.kind === 'connection' ? '#1e6ff0' : (e.diff === 1 ? '#6ea8ff' : COLORS[e.diff])) },
    geometry: { type: 'LineString', coordinates: edgeCoords(e) } })) });

  const opts = alts.map((a, i) => `<button class="opt ${i === state.sel ? 'sel' : ''}" data-i="${i}">
      <div class="time">${fmtMin(a.route.time)}</div>
      <div class="lbl">${esc(a.labels.join(' · '))}</div>
      <div class="meta">${a.hardest >= 0 ? `<span class="sw d${a.hardest}"></span> max. ${DIFF_TXT[a.hardest]}` : ''} · ${a.lifts} Lifte</div></button>`).join('');
  const r = cur.route;
  const len = r.edges.filter(e => e.kind !== 'lift').reduce((s, e) => s + e.len, 0);
  const steps = r.steps.map(s => {
    const cls = s.kind === 'lift' ? 'lift' : s.kind === 'walk' ? 'walk' : `d${s.diff ?? 1}`;
    const ic = s.kind === 'lift' ? '↑' : s.kind === 'walk' ? '🚶' : '↘';
    return `<li><span class="si ${cls}">${ic}</span><span><div class="st">${esc(s.label)}</div><div class="sm">${fmtLen(s.len)} · ${fmtMin(s.time)}</div></span></li>`;
  }).join('');
  sheet(`<div class="actions" style="margin:2px 0 8px"><button class="btn primary" id="aGo">▲ Starten</button><button class="btn" id="aSim">Vorschau</button></div>
    <div class="opts">${opts}</div>
    <div class="summary"><span class="big">${fmtMin(r.time)}</span><span class="small">${fmtLen(len)} Abfahrt · ${cur.lifts} Lifte</span></div>
    <ul class="steps">${steps}</ul>`);
  $('aGo').onclick = () => Nav.start(cur.route, false);
  $('aSim').onclick = () => Nav.start(cur.route, true);
  document.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    state.sel = +b.dataset.i; localStorage.setItem('skinavi.opt', alts[state.sel].id); renderRoute(false);
  });
  if (fit) {
    const bb = new maplibregl.LngLatBounds(); routeLine(r).forEach(c => bb.extend(c));
    const sh = $('sheet').offsetHeight || 300;
    map.fitBounds(bb, { padding: { top: 150, bottom: sh + 20, left: 40, right: 60 }, duration: 800 });
  }
}
function clearRoute() { if (map.getSource('route')) { map.getSource('route').setData(EMPTY); map.getSource('alts').setData(EMPTY); } state.alts = []; }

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
    state.pickOnMap = null; q.placeholder = 'Wohin? Lift, Piste, Hütte, Ort …';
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
  state.mode = 'browse'; state.place = null; state.from = state.to = null; state.pickOnMap = null;
  q.value = ''; q.placeholder = 'Wohin? Lift, Piste, Hütte, Ort …';
  $('btnBack').classList.add('hidden'); $('btnClear').classList.add('hidden');
  $('dirhead').classList.add('hidden'); $('searchbar').classList.remove('hidden');
  setMarker('goal', null); setMarker('start', null); clearRoute(); hideSheet();
}

// ---------- Tippen / lange drücken auf die Karte ----------
function featureAt(pt) {
  const box = [[pt.x - 10, pt.y - 10], [pt.x + 10, pt.y + 10]];
  const f = map.queryRenderedFeatures(box, { layers: ['lifts', 'pistes', 'piste-areas'] }).filter(x => x.properties.kind !== 'station');
  return f.find(x => x.properties.kind === 'lift') || f.find(x => x.properties.name) || f[0];
}
function placeFromFeature(f, lngLat) {
  const s = G.segs[f.properties.i];
  const name = s.name || (s.kind === 'lift' ? SkiGraph.LIFT_NAMES[s.liftType] : 'Piste ohne Namen');
  const sub = s.kind === 'lift' ? (SkiGraph.LIFT_NAMES[s.liftType] || 'Lift') : `Piste · ${DIFF_TXT[s.diff]}`;
  const coord = s.kind === 'lift' ? s.coords[0] : [lngLat.lng, lngLat.lat];
  return { name, sub: s.kind === 'lift' ? sub + ' · Talstation' : sub, icon: s.kind === 'lift' ? '🚡' : '⛷️', coord, seg: s };
}
function droppedPin(lngLat) { return { name: 'Markierter Ort', sub: `${lngLat.lat.toFixed(5)}, ${lngLat.lng.toFixed(5)}`, icon: '📍', coord: [lngLat.lng, lngLat.lat] }; }

map.on('click', e => {
  if (!G) return;
  if (suggestOpen && state.mode !== 'pick') { suggestOpen = false; renderSuggest(); q.blur(); return; }
  if (state.pickOnMap) {
    const f = featureAt(e.point);
    const p = f ? placeFromFeature(f, e.lngLat) : droppedPin(e.lngLat);
    if (state.pickOnMap === 'from') state.from = p; else state.to = p;
    state.pickOnMap = null; computeRoute(); return;
  }
  if (state.mode === 'dir') return; // Route bleibt stehen; Felder oben zum Ändern
  const f = featureAt(e.point);
  if (f) showPlace(placeFromFeature(f, e.lngLat));
  else if (state.mode === 'place') toBrowse();
});
// Lange drücken = Stecknadel (wie Google Maps)
let lp = null;
map.on('touchstart', e => { if (e.originalEvent.touches.length !== 1) return; const ll = e.lngLat; lp = setTimeout(() => { lp = null; if (state.mode !== 'dir') showPlace(droppedPin(ll)); }, 600); });
['touchend', 'touchmove', 'touchcancel', 'movestart'].forEach(ev => map.on(ev, () => { if (lp) { clearTimeout(lp); lp = null; } }));
map.on('contextmenu', e => { if (state.mode !== 'dir') showPlace(droppedPin(e.lngLat)); });

// ---------- Blatt unten ----------
function sheet(html) { syncMode(); $('sheetBody').innerHTML = html; $('sheet').classList.remove('hidden'); $('sheetBody').scrollTop = 0; adjustFabs(); }
function hideSheet() { syncMode(); $('sheet').classList.add('hidden'); adjustFabs(); }
function adjustFabs() { const s = $('sheet'); $('fabs').style.bottom = (s.classList.contains('hidden') ? 24 : s.offsetHeight + 12) + 'px'; }
new ResizeObserver(adjustFabs).observe($('sheet'));
document.querySelector('.grip').onclick = () => { $('sheet').classList.toggle('expanded'); };

let toastT = null;
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 3500); }

// Offline-Fähigkeit (App + Daten + angesehene Karte)
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
