'use strict';
// Lawinenverbauungen, Schneezäune, Schutzdämme und Felskanten auf der Karte (Daten: tools/bauten.py, OpenStreetMap) + Luftbild (basemap.at).
// Von weiter weg als feine Linien, aus der Nähe stehen die Werke in 3D am Hang. Die Daten haben Lücken: nie als „sicher“ darstellen.
const Bauten = (() => {
  const NEAR = 14.3; // ab hier stehen die Werke in 3D
  const ART = [
    ['Lawinenverbauung', 'Stützwerke halten den Schnee oben am Hang fest. Zwischen den Werken können sich trotzdem Schneebretter lösen.', '#8a3d12', 3.5, 0.9],
    ['Schneezaun', 'Lenkt verwehten Schnee. Er hält keine Lawine auf.', '#0f766e', 3, 0.6],
    ['Lawinenmauer oder Damm', 'Mauer oder Damm gegen Lawinen: soll Schnee halten oder Lawinen ablenken und bremsen.', '#5b4636', 3, 2]
  ];
  const W = (...s) => ['interpolate', ['linear'], ['zoom'], ...s], WIDTH = W(12.3, 0.7, 14, 1.4, 16, 2.6);
  const COL = ['match', ['get', 'a'], 0, ART[0][2], 1, ART[1][2], 2, ART[2][2], '#4b5563'];
  let list = [], stand = '';
  const LA = 111320, k = lat => LA * Math.cos(lat * Math.PI / 180);
  const line = (a, c) => ({ type: 'Feature', properties: { a }, geometry: { type: 'LineString', coordinates: c } });
  function decode(j) {
    stand = j.stand;
    return j.l.map(r => { let x = r[1], y = r[2]; const c = [[x / 1e5, y / 1e5]]; for (let i = 3; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; c.push([x / 1e5, y / 1e5]); } return { a: r[0], c }; });
  }
  // Linie in kurze Stücke teilen: jedes Stück steht auf seiner eigenen Geländehöhe, sonst schwebt ein langes Werk am schrägen Hang
  function pieces(c, step) {
    const out = [];
    for (let i = 1; i < c.length; i++) {
      const [ax, ay] = c[i - 1], [bx, by] = c[i], kx = k(ay), L = Math.hypot((bx - ax) * kx, (by - ay) * LA), n = Math.max(1, Math.round(L / step)); if (!L) continue;
      for (let j = 0; j < n; j++) out.push({ p: [ax + (bx - ax) * j / n, ay + (by - ay) * j / n], q: [ax + (bx - ax) * (j + 1) / n, ay + (by - ay) * (j + 1) / n], nx: -(by - ay) * LA / L, ny: (bx - ax) * kx / L, kx });
    }
    return out;
  }
  function solids() {
    const f = [];
    for (const { a, c } of list) {
      if (a === 3) continue;
      const [, , , h, w] = ART[a];
      for (const { p, q, nx, ny, kx } of pieces(c, 9)) {
        const dx = nx * w / 2 / kx, dy = ny * w / 2 / LA;
        f.push({ type: 'Feature', properties: { a, h }, geometry: { type: 'Polygon', coordinates: [[[p[0] + dx, p[1] + dy], [q[0] + dx, q[1] + dy], [q[0] - dx, q[1] - dy], [p[0] - dx, p[1] - dy], [p[0] + dx, p[1] + dy]]] } });
      }
    }
    return { type: 'FeatureCollection', features: f };
  }
  function flat() {
    const f = list.map(({ a, c }) => line(a, c));
    // Felskante: kurze Striche zur tiefen Seite (in Zeichenrichtung rechts), wie auf Wanderkarten
    for (const { a, c } of list) if (a === 3) for (const { p, nx, ny, kx } of pieces(c, 14)) f.push(line(4, [p, [p[0] - nx * 6 / kx, p[1] - ny * 6 / LA]]));
    return { type: 'FeatureCollection', features: f };
  }
  async function init(map, file) {
    if (!file) return;
    const r = await fetch(file); if (!r.ok) throw new Error('Bauten ' + r.status);
    list = decode(await r.json());
    const col = COL, man = ['<', ['get', 'a'], 3], z = W;
    map.addSource('bauten', { type: 'geojson', data: flat(), tolerance: 0.2 });
    map.addLayer({ id: 'felskanten', type: 'line', source: 'bauten', minzoom: 13.5, filter: ['>=', ['get', 'a'], 3], paint: { 'line-color': col, 'line-opacity': z(13.5, 0.35, 15, 0.8), 'line-width': z(13.5, 0.8, 16, 2) } }, 'pistes-case');
    map.addLayer({ id: 'bauten-case', type: 'line', source: 'bauten', minzoom: 13, filter: man, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#fff', 'line-opacity': 0.85, 'line-width': z(13, 1.8, 16, 5) } }, 'pistes-case');
    map.addLayer({ id: 'bauten', type: 'line', source: 'bauten', minzoom: 12.3, filter: man, layout: { 'line-cap': 'round' }, paint: { 'line-color': col, 'line-opacity': z(12.3, 0.5, 13.5, 1), 'line-width': WIDTH } }, 'pistes-case');
    map.addSource('bauten3d', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0, buffer: 8 });
    map.addLayer({ id: 'bauten3d', type: 'fill-extrusion', source: 'bauten3d', minzoom: NEAR, paint: { 'fill-extrusion-color': col, 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.95 } }, 'stations');
    // 3D-Stücke (~1 Mio. Zeichen) erst beim ersten Heranzoomen bauen, der Start bleibt schnell
    const fill = () => { if (map.getZoom() < NEAR - 0.6) return; map.off('zoom', fill); map.getSource('bauten3d').setData(solids()); };
    map.on('zoom', fill); fill();
    lines();
  }
  // In der Navigation und in 2D nur Linien (Klötze schweben dort, siehe Häuser in basemap.js)
  let solid = true;
  function show(on) { if (on !== undefined) solid = on; if (map.getLayer('bauten3d')) map.setLayoutProperty('bauten3d', 'visibility', solid && is3d && !photo ? 'visible' : 'none'); }
  // Nächstes Bauwerk am Finger (nur Bauten, keine Felskanten): Art oder -1
  function hit(pt) {
    if (!map.getLayer('bauten') || map.getZoom() < 13) return -1;
    const b = [[pt.x - 10, pt.y - 10], [pt.x + 10, pt.y + 10]], f = map.queryRenderedFeatures(b, { layers: ['bauten3d', 'bauten'] })[0];
    return f ? f.properties.a : -1;
  }
  const place = (a, ll) => ({ name: ART[a][0], sub: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`, icon: 'barrier', coord: [ll.lng, ll.lat], hang: true, bau: a });
  const html = a => `<ul class="info"><li><span class="li">${ico('barrier')}</span><span>${ART[a][1]}</span></li><li><span class="li">${ico('warn')}</span><span><b>Heißt nicht, dass der Hang sicher ist.</b> <span class="muted">Eingezeichnet ist nur, was in OpenStreetMap steht. Es können Bauten fehlen.</span></span></li></ul>`;
  const key = () => `<div class="bkey">${ART.map(r => `<i><span style="background:${r[2]}"></span><em>${r[0]}</em></i>`).join('')}</div><div class="muted small">Zum Erkennen nah heranzoomen und antippen. Eingezeichnet ist nur, was in OpenStreetMap steht. Es können Bauten fehlen.</div>`;

  // ---------- Luftbild ----------
  const PHOTO = 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg';
  let photo = false;
  function setPhoto(on) {
    photo = on;
    if (on && !map.getSource('luft')) {
      map.addSource('luft', { type: 'raster', tiles: [PHOTO], tileSize: 128 /* eine Stufe feiner, sonst am Handy unscharf */, minzoom: 8, maxzoom: 19, bounds: [9.4, 46.3, 17.2, 49.1], attribution: 'Luftbild: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a>' });
      map.addLayer({ id: 'luft', type: 'raster', source: 'luft', paint: { 'raster-fade-duration': 150 } }, 'road-case');
    }
    if (map.getLayer('luft')) map.setLayoutProperty('luft', 'visibility', on ? 'visible' : 'none');
    document.body.classList.toggle('photo', on);
    houses(); tint(); lines();
  }
  // Die zarte Neigungsfarbe verdeckt das Luftbild: ausblenden, solange man die Hangneigung nicht selbst eingeschaltet hat
  function tint() {
    if (!map.getLayer('terrain-ov') || SkiTerrain.full || !SkiTerrain.shown) return;
    map.setPaintProperty('terrain-ov', 'raster-opacity', photo ? 0 : SkiTerrain.opacity); syncLegend();
  }
  // Auf dem Luftbild sind die Häuser schon zu sehen
  const houses = () => { if (map.getLayer('building')) map.setPaintProperty('building', 'fill-extrusion-opacity', photo ? 0 : 0.9); if (map.getLayer('building-flat')) map.setPaintProperty('building-flat', 'fill-opacity', photo ? 0 : 0.95); };
  // Auf dem Luftbild sieht man die Werke selbst: nur feine, helle Linien als Hinweis statt Klötzen
  const lines = () => {
    show(); if (!map.getLayer('bauten')) return;
    map.setLayoutProperty('bauten-case', 'visibility', photo ? 'none' : 'visible');
    map.setPaintProperty('bauten', 'line-color', photo ? ['match', ['get', 'a'], 0, '#ff9d2e', 1, '#3fe0cf', '#ffe08a'] : COL);
    map.setPaintProperty('bauten', 'line-width', photo ? W(12.3, 0.8, 14, 1.2, 16, 1.6) : WIDTH);
    map.setPaintProperty('felskanten', 'line-color', photo ? '#ffffff' : COL);
  };
  return { init, tint, show, hit, place, html, key, setPhoto, get photo() { return photo; }, get n() { return list.length; }, get stand() { return stand; } };
})();
