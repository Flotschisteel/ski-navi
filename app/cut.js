'use strict';
// Durchblick (Flo 27.12.: „der Berg davor soll ausgeblendet sein, wenn man auf einen anderen Hang schaut“):
// Steht in 3D ein naher Berg zwischen Kamera und dem Hang dahinter, wird er bis zu einem Abstand ausgeblendet.
// Hier wird nur entschieden, OB und BIS WOHIN (Abstand entlang der Blickrichtung); gezeichnet wird das in der angepassten
// Kartenbibliothek (tools/patch_maplibre.py), die Seile und Liftnamen (app.js) fragen Cut.px() ab.
// Entscheidung nur aus Kamera + Geländeraster + Pisten/Liften, nicht aus dem Kartenbild → gleiche Ansicht, gleiches Ergebnis.
const Cut = (() => {
  const EX = 1.3; // Überhöhung wie map.setTerrain
  const STEP = 1.12, BAND = 0.16; // Raster der möglichen Abstände, weicher Rand (Anteil des Abstands)
  const CAND = []; for (let d = 60; d < 7000; d *= STEP) CAND.push(d);
  let target = 0, cur = 0, raf = 0, last = 0, timer = 0, pts = null, ptsOf = null;
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

  // Höhe (gezeichnete Meter) an Mercator-Stelle, bilinear; außerhalb des Rasters null
  function ground(g, mx, my) {
    const x = (mx - g.mx0) / (g.mx1 - g.mx0) * g.w - 0.5, y = (my - g.my0) / (g.my1 - g.my0) * g.h - 0.5;
    if (!(x >= 0 && y >= 0 && x < g.w - 1 && y < g.h - 1)) return null;
    const i = x | 0, j = y | 0, u = x - i, v = y - j, k = (j * g.w + i) * 4 + 2, r = g.w * 4, p = g.px;
    return ((p[k] * (1 - u) + p[k + 4] * u) * (1 - v) + (p[k + r] * (1 - u) + p[k + r + 4] * u) * v) * 20 * EX;
  }
  // Pisten und Lifte als Punkte (~80 m), fest gemischt: so liefert „die ersten 220 im Bild“ immer eine gleichmäßige Auswahl
  function points(g) {
    if (pts && ptsOf === G) return pts;
    const P = [];
    for (const s of G.segs) {
      let acc = 80;
      for (let i = 0; i < s.coords.length; i++) {
        if (i) acc += SkiGraph.dist(s.coords[i - 1], s.coords[i]);
        if (acc < 80) continue; acc = 0;
        const m = maplibregl.MercatorCoordinate.fromLngLat(s.coords[i]), z = ground(g, m.x, m.y);
        if (z != null) P.push([m.x, m.y, z]);
      }
    }
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = P.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; }
    ptsOf = G; return pts = P;
  }
  // Was nie verschwinden darf, wenn man es gerade sieht: gezeigte Route, gewählter Ort, eigener Standort
  let keepOf = null, keepR = [];
  function keep(g) {
    const pt = c => { const m = maplibregl.MercatorCoordinate.fromLngLat(c), z = ground(g, m.x, m.y); return z == null ? null : [m.x, m.y, z]; };
    if (keepOf !== stopEdges) {
      keepOf = stopEdges; const all = stopEdges ? stopEdges.flatMap(e => edgeCoords(e)) : [], st = Math.max(1, Math.ceil(all.length / 80));
      keepR = all.filter((c, i) => i % st === 0).map(pt).filter(Boolean);
    }
    const more = []; if (state.place && state.place.coord) more.push(state.place.coord); if (meMarker) more.push(meMarker.getLngLat());
    return more.length ? keepR.concat(more.map(pt).filter(Boolean)) : keepR;
  }
  // Strahl von der Kamera: Abstände (entlang der Blickrichtung), an denen er von oben ins Gelände eintritt
  function entries(g, C, dx, dy, dz, fw, max, stop) {
    const out = []; let below = false, seen = false, t = 30;
    while (t < max) {
      const h = ground(g, C.mx + dx * t * C.k, C.my + dy * t * C.k), z = C.z + dz * t;
      if (h == null) { if (seen) break; } else {
        seen = true;
        if (!below && z < h - 12) { below = true; out.push(t * fw); if (out.length >= stop) break; } else if (below && z > h + 4) below = false;
      }
      t += clampN(t * 0.025, 22, 90);
    }
    return { e: out, below };
  }
  // Abstand in Metern, bis zu dem ausgeblendet wird; 0 = nichts
  function decide(tr, info) {
    const g = SkiTerrain.grid(); if (!g || !G) return 0;
    const cp = tr.getCameraPosition(), m = maplibregl.MercatorCoordinate.fromLngLat(cp.lngLat), k = maplibregl.MercatorCoordinate.fromLngLat(cp.lngLat, 1).z;
    const C = { mx: m.x, my: m.y, z: cp.altitude, k };
    const p = tr.pitch * Math.PI / 180, b = tr.bearing * Math.PI / 180, sp = Math.sin(p), co = Math.cos(p), sb = Math.sin(b), cb = Math.cos(b);
    // Mercator-y zeigt nach Süden: vor = (sin b, −cos b), rechts = (cos b, sin b)
    const F = [sb * sp, -cb * sp, -co], R = [cb, sb, 0], U = [sb * co, -cb * co, sp];
    const ty = tr.height / 2 / tr.cameraToCenterDistance, tx = ty * tr.width / tr.height;
    const n = CAND.length, gain = new Float64Array(n), loss = new Float64Array(n), gr = new Float64Array(n), lr = new Float64Array(n);
    // 1) Pisten und Lifte im Bild: welche verdeckt der nahe Berg, welche liegen auf ihm?
    let W = 0, cnt = 0, veto = Infinity;
    const K = keep(g), P = points(g);
    for (let qi = 0; qi < K.length + P.length; qi++) {
      const must = qi < K.length, q = must ? K[qi] : P[qi - K.length];
      const x = (q[0] - C.mx) / k, y = (q[1] - C.my) / k, z = q[2] + 14 - C.z, w = x * F[0] + y * F[1] + z * F[2];
      if (w < 60 || w > 9000) continue;
      const sx = (x * R[0] + y * R[1]) / w / tx, sy = (x * U[0] + y * U[1] + z * U[2]) / w / ty;
      if (Math.abs(sx) > 0.95 || sy > 0.8 || sy < -0.95) continue;
      const L = Math.hypot(x, y, z), wt = Math.exp(-(sx * sx + sy * sy) * 1.2) / (1 + w / 1500); W += wt; // Nahes zählt mehr: es ist groß im Bild
      const r = entries(g, C, x / L, y / L, z / L, w / L, L * 0.97 - 40, 6).e, rev = r.length ? r[r.length - 1] : 0;
      if (must && !rev) veto = Math.min(veto, w);
      for (let i = 0; i < n; i++) { const D = CAND[i]; if (!rev) { if (w < D) loss[i] += wt; } else if (rev < D * (1 - BAND) && D < w * 0.8) gain[i] += wt; }
      if (!must && ++cnt >= 220) break;
    }
    // 2) Das Bild selbst, auch ohne Pisten: Strahlen durch 9 × 13 Bildpunkte
    let N = 0;
    for (let a = -4; a <= 4; a++) for (let c = -6; c <= 6; c++) {
      const sx = a / 4.4 * tx, sy = c / 6.4 * ty, L = Math.hypot(1, sx, sy), wt = Math.exp(-(a * a / 19 + c * c / 41) * 1.2); N += wt;
      const dx = (F[0] + R[0] * sx + U[0] * sy) / L, dy = (F[1] + R[1] * sx + U[1] * sy) / L, dz = (F[2] + U[2] * sy) / L;
      const e = entries(g, C, dx, dy, dz, 1 / L, 11000, 4).e; if (!e.length) continue;
      for (let i = 0; i < n; i++) {
        const D = CAND[i]; let h = 0; while (h < e.length && e[h] < D) h++;
        if (!h) continue;
        if (h < e.length) { if (e[h - 1] < D * (1 - BAND) && e[h] > e[h - 1] * 1.8 && D < e[h] * 0.8) gr[i] += wt; else lr[i] += wt; }
        else if (dz > 0) lr[i] += wt * 0.4; // dahinter nur Himmel
      }
    }
    // Gewinn gegen Verlust; das eben Gezeigte bekommt einen kleinen Vorsprung (kein Hin und Her an der Grenze)
    let best = 0; const S = CAND.map((D, i) => {
      if (D * 1.1 > veto) return -9;
      const v = (W > 0 ? (gain[i] - 2.5 * loss[i]) / W : 0) + 0.5 * (gr[i] - 1.5 * lr[i]) / N + (target && Math.abs(Math.log(D / target)) < 0.2 ? 0.02 : 0);
      if (v > best) best = v; return v;
    });
    const need = target ? 0.06 : 0.1;
    let D = 0;
    if (best >= need) { // Bereich, der praktisch gleich gut ist: eher weit hinten, damit auch die Rückseite des Bergs weg ist
      const top = S.indexOf(best), tol = Math.max(0.015, best * 0.04); let lo = top, hi = top;
      while (lo > 0 && S[lo - 1] > best - tol) lo--; while (hi < n - 1 && S[hi + 1] > best - tol) hi++;
      D = target >= CAND[lo] && target <= CAND[hi] && target < veto ? target : CAND[lo] * Math.pow(CAND[hi] / CAND[lo], 0.8);
    }
    if (info) Object.assign(info, { best, W, N, pts: cnt, S, gain, loss, gr, lr, CAND });
    return D;
  }

  const able = () => !!maplibregl.A2B_CUT && is3d && !!map.getTerrain() && map.getPitch() > 20 && typeof G !== 'undefined' && !!G &&
    SkiTerrain.ready() && !(typeof Nav !== 'undefined' && Nav.active);
  function put(v) { // an die Karte geben; Tiefen- und Koordinatenbild müssen neu gezeichnet werden
    cur = v; map.painter.cut = v ? { m: v, band: v * BAND } : null;
    map.painter.terrainFacilitator.dirty = true; map.triggerRepaint();
  }
  // Der Berg weicht von der Kamera weg nach hinten zurück (~0,4 s) und kommt genauso wieder
  function anim(t) {
    raf = 0; const dt = Math.min(60, t - last || 16); last = t;
    const goal = target || 40, from = cur || 60, v = from * Math.pow(goal / from, 1 - Math.exp(-dt / 110));
    if (!target && v < 60) { put(0); return; }
    if (Math.abs(Math.log(goal / v)) < 0.01) { put(goal); return; }
    put(v); raf = requestAnimationFrame(anim);
  }
  function update() {
    timer = 0;
    let D = 0; if (able()) try { D = decide(map.transform); } catch (e) { D = 0; }
    if (D === target && (D === cur || raf)) return;
    target = D; if (!raf && target !== cur) { last = performance.now(); raf = requestAnimationFrame(anim); }
  }
  const soon = () => { if (!timer) timer = setTimeout(update, 120); };
  function init() { ['move', 'moveend', 'idle', 'terrain'].forEach(e => map.on(e, soon)); }
  // Für Tests: sofort entscheiden und ohne Übergang zeigen
  function snap(on = true) { clearTimeout(timer); cancelAnimationFrame(raf); timer = raf = 0; target = 0; target = on && able() ? decide(map.transform) : 0; put(target); return target; }
  return { init, update, decide, soon, snap, get target() { return target; }, get cur() { return cur; },
    px: () => cur ? cur * map.transform._pixelPerMeter : 0 }; // Abstand in Einheiten von gl_Position.w
})();
Cut.init();
