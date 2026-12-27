'use strict';
// Durchblick (Flo 27.12.: „der Berg davor soll ausgeblendet sein, wenn man auf einen anderen Hang schaut“):
// Steht in 3D ein naher Berg zwischen Kamera und dem Hang dahinter, wird er bis zu einem Abstand ausgeblendet.
// Hier wird nur entschieden, OB und BIS WOHIN (Abstand entlang der Blickrichtung); gezeichnet wird das in der angepassten
// Kartenbibliothek (tools/patch_maplibre.py), die Seile und Liftnamen (app.js) fragen Cut.px()/Cut.tilt() ab.
// Reicht das nicht (Reste blieben stehen, Kamera klebt am Gelände), hebt sich die Kamera nach dem Loslassen sanft an (Flo 27.12.: „komplett im Berg“).
// Entscheidung nur aus Kamera + Geländeraster + Pisten/Liften, nicht aus dem Kartenbild → gleiche Ansicht, gleiches Ergebnis.
const Cut = (() => {
  const EX = 1.3; // Überhöhung wie map.setTerrain
  const STEP = 1.12, BAND = 0.16; // Raster der möglichen Abstände, weicher Rand (Anteil des Abstands)
  const CAND = []; for (let d = 60; d < 7000; d *= STEP) CAND.push(d);
  let target = null, raf = 0, last = 0, timer = 0, pts = null, ptsOf = null;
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
  // Schnittebenen: Abstand D an der Bildmitte, a/b = Neigung nach rechts/oben. Bergrücken laufen meist schräg durchs Bild,
  // ein gerader Schnitt ließe die Hälfte davon stehen (Flo 27.12.: „komplett im Berg“)
  const TILT = []; for (const b of [0, -0.35, 0.35, 0.7]) for (const a of [0, -0.35, 0.35, -0.7, 0.7]) if (Math.abs(a) + Math.abs(b) <= 0.95) TILT.push([a, b]);
  const NC = CAND.length, LOG0 = Math.log(CAND[0]), LOGS = Math.log(STEP);
  const ceilI = d => clampN(Math.ceil((Math.log(d) - LOG0) / LOGS), 0, NC); // erster Kandidat ≥ d

  // Kamera in Mercator + Metern; v = { lng, lat, z, pitch, bearing } (Grad), dazu Öffnung und Bildmitte aus der Karte
  function camera(tr, v) {
    const p = v.pitch * Math.PI / 180, b = v.bearing * Math.PI / 180, sp = Math.sin(p), co = Math.cos(p), sb = Math.sin(b), cb = Math.cos(b);
    const m = maplibregl.MercatorCoordinate.fromLngLat([v.lng, v.lat]), k = maplibregl.MercatorCoordinate.fromLngLat([v.lng, v.lat], 1).z, c = tr.centerPoint;
    const ty = tr.height / 2 / tr.cameraToCenterDistance;
    // Mercator-y zeigt nach Süden: vor = (sin b, −cos b), rechts = (cos b, sin b)
    return { mx: m.x, my: m.y, z: v.z, k, F: [sb * sp, -cb * sp, -co], R: [cb, sb, 0], U: [sb * co, -cb * co, sp],
      ty, tx: ty * tr.width / tr.height, ox: c.x / tr.width * 2 - 1, oy: 1 - c.y / tr.height * 2 };
  }
  const here = tr => { const c = tr.getCameraPosition(); return { lng: c.lngLat.lng, lat: c.lngLat.lat, z: c.altitude, pitch: tr.pitch, bearing: tr.bearing }; };

  // Eine Ansicht bewerten: beste Schnittebene und ob das Bild damit sauber ist
  function rate(tr, v, old) {
    const g = SkiTerrain.grid(); if (!g || !G) return null;
    const C = camera(tr, v), { F, R, U, k, tx, ty, ox, oy } = C;
    // 1) Pisten und Lifte im Bild: welche verdeckt ein naher Berg, welche liegen auf ihm?
    const Q = []; let W = 0, cnt = 0;
    const K = keep(g), P = points(g);
    for (let qi = 0; qi < K.length + P.length; qi++) {
      const must = qi < K.length, q = must ? K[qi] : P[qi - K.length];
      const x = (q[0] - C.mx) / k, y = (q[1] - C.my) / k, z = q[2] + 14 - C.z, w = x * F[0] + y * F[1] + z * F[2];
      if (w < 60 || w > 9000) continue;
      const sx = (x * R[0] + y * R[1]) / w / tx + ox, sy = (x * U[0] + y * U[1] + z * U[2]) / w / ty + oy;
      if (Math.abs(sx) > 0.95 || sy > 0.8 || sy < -0.95) continue;
      const L = Math.hypot(x, y, z), wt = Math.exp(-(sx * sx + sy * sy) * 1.2) / (1 + w / 1500); W += wt; // Nahes zählt mehr: es ist groß im Bild
      const e = entries(g, C, x / L, y / L, z / L, w / L, L * 0.97 - 40, 6).e;
      Q.push({ q, sx, sy, w, wt, must, rev: e.length ? e[e.length - 1] : 0 });
      if (!must && ++cnt >= 220) break;
    }
    // 2) Das Bild selbst, auch ohne Pisten: Strahlen durch 11 × 17 Bildpunkte
    const Y = []; let N = 0;
    for (let a = -5; a <= 5; a++) for (let c = -8; c <= 8; c++) {
      const nx = a / 5.4, ny = c / 8.4, sx = (nx - ox) * tx, sy = (ny - oy) * ty, L = Math.hypot(1, sx, sy), wt = Math.exp(-(nx * nx + ny * ny)); N += wt;
      const dz = (F[2] + U[2] * sy) / L, e = entries(g, C, (F[0] + R[0] * sx + U[0] * sy) / L, (F[1] + R[1] * sx + U[1] * sy) / L, dz, 1 / L, 11000, 5).e;
      if (e.length) Y.push({ sx: nx, sy: ny, wt, e, up: dz > 0 });
    }
    const nr = 11 * 17, first = Y.map(o => o.e[0]); let best = null;
    const S = new Float64Array(NC + 1), add = (i, j, v) => { if (i < j) { S[i] += v; S[j] -= v; } }; // Differenzenfeld: Beitrag auf Kandidaten i..j−1
    for (const [a, b] of TILT) {
      S.fill(0); let veto = Infinity;
      for (const o of Q) {
        const m = 1 + a * o.sx + b * o.sy, w = o.w * m, r = o.rev * m;
        if (!r) { add(ceilI(w), NC, -2.5 * o.wt / W); if (o.must) veto = Math.min(veto, w); }
        else add(ceilI(r / (1 - BAND)), ceilI(w * 0.8), o.wt / W);
      }
      for (const o of Y) {
        const m = 1 + a * o.sx + b * o.sy, e = o.e, n = e.length, u = o.wt / N;
        for (let h = 1; h <= n; h++) { // Kandidaten zwischen e[h−1] und e[h]: h Flächen weg
          const i0 = ceilI(e[h - 1] * m), i1 = h < n ? ceilI(e[h] * m) : NC; if (i0 >= i1) continue;
          if (h === n) { add(i0, i1, o.up ? -0.6 * u : -0.12 * u); continue; } // Himmel bzw. nur Lückenfüller dahinter
          const okA = Math.max(i0, ceilI(e[h - 1] * m / (1 - BAND))), okB = Math.min(i1, ceilI(e[h] * m * 0.85)), gut = e[h] > e[h - 1] * 1.6;
          if (gut && okA < okB) { add(i0, okA, -0.75 * u); add(okA, okB, 0.5 * u); add(okB, i1, -0.75 * u); } else add(i0, i1, -0.75 * u);
          if (h + 1 <= n - 0 && h < n - 1 && e[h + 1] > e[h] * 1.35) add(i0, i1, -0.9 * u); // Rest eines Rückens bliebe vor dem Hang stehen
        }
      }
      let v = 0; const pen = 0.03 * (Math.abs(a) + Math.abs(b)), V = [];
      for (let i = 0; i < NC; i++) { v += S[i]; const same = old && old.a === a && old.b === b && Math.abs(Math.log(CAND[i] / old.m)) < 0.2; V[i] = CAND[i] * 1.1 > veto ? -9 : v - pen + (same ? 0.05 : 0); }
      let top = 0; for (let i = 1; i < NC; i++) if (V[i] > V[top]) top = i;
      if (best && V[top] <= best.s) continue;
      const tol = Math.max(0.015, V[top] * 0.04); let lo = top, hi = top;
      while (lo > 0 && V[lo - 1] > V[top] - tol) lo--; while (hi < NC - 1 && V[hi + 1] > V[top] - tol) hi++;
      // Bereich, der praktisch gleich gut ist: eher weit hinten, damit auch die Rückseite des Bergs weg ist
      const m = old && old.a === a && old.b === b && old.m >= CAND[lo] && old.m <= CAND[hi] && old.m < veto ? old.m : CAND[lo] * Math.pow(CAND[hi] / CAND[lo], 0.8);
      best = { s: V[top], m, a, b };
    }
    // Wie sieht das Bild mit diesem Schnitt aus? rest = stehen gebliebene Bergreste, fill = Vorderfläche als Lückenfüller, vis = sichtbare Pisten
    const look = c => {
      let rest = 0, fill = 0, vis = 0, all = 0;
      for (const o of Y) { const m = c ? 1 + c.a * o.sx + c.b * o.sy : 1, e = o.e; let h = 0; if (c) while (h < e.length && e[h] * m < c.m) h++;
        if (!h) continue; if (h === e.length) { if (!o.up) fill++; } else if (h < e.length - 1 && e[h + 1] > e[h] * 1.35 || e[h] * m < c.m * 1.12) rest++; }
      for (const o of Q) { all += o.wt; const m = c ? 1 + c.a * o.sx + c.b * o.sy : 1; if (c ? o.rev * m < c.m && (o.rev ? o.w * m > c.m : true) && o.w * m > (o.rev ? c.m : 0) : !o.rev) vis += o.wt; }
      return { rest: rest / nr, fill: fill / nr, vis: all ? vis / all : 1 };
    };
    const want = !!best && best.s >= (old ? 0.06 : 0.1);
    return { want, cut: want ? { m: best.m, a: best.a, b: best.b } : null, s: best ? best.s : 0, first, q: look(want ? best : null), C, Q, clear: clearance(g, C) };
  }
  // Abstand zum Gelände unter und rund um die Kamera (bis 250 m, vor allem nach vorn)
  function clearance(g, C) {
    let c = Infinity; const fl = Math.hypot(C.F[0], C.F[1]) || 1, fx = C.F[0] / fl, fy = C.F[1] / fl;
    for (const [f, r] of [[0, 0], [120, 0], [250, 0], [90, 90], [90, -90], [-90, 0], [0, 120], [0, -120]]) {
      const h = ground(g, C.mx + (fx * f - fy * r) * C.k, C.my + (fy * f + fx * r) * C.k); if (h != null) c = Math.min(c, C.z - h);
    }
    return c;
  }
  const REST = 0.035, FILL = 0.3; // so viel Bergrest / Lückenfüller ist noch ein sauberes Bild; darüber hebt sich nach dem Loslassen die Kamera
  const REST_MAX = 0.08, FILL_MAX = 0.6; // darüber gar nicht erst ausblenden: es blieben Splitter stehen
  const minClear = d => clampN(d * 0.07, 150, 320);
  const clean = r => !r.cut || (r.q.rest <= REST && r.q.fill <= FILL);
  const dist = tr => tr.cameraToCenterDistance / tr._pixelPerMeter;

  // Schnitt für die jetzige Ansicht; null = nichts ausblenden. Unsaubere Schnitte werden nicht gezeigt.
  function decide(tr, old, info) {
    const r = rate(tr, here(tr), old); if (info && r) Object.assign(info, r);
    return r && r.cut && r.q.rest <= REST_MAX * (old ? 1.3 : 1) && r.q.fill <= FILL_MAX * (old ? 1.2 : 1) ? r.cut : null;
  }

  // Freier Blick von der Kamera auf T, ein Stück über dem Gelände (Karte und Raster weichen leicht voneinander ab)? Bis c.m ist ausgeblendet.
  function sight(g, C, T, c) {
    const x = (T[0] - C.mx) / C.k, y = (T[1] - C.my) / C.k, z = T[2] + 14 - C.z, L = Math.hypot(x, y, z), end = L * 0.97 - 40;
    for (let t = 30; t < end; t += clampN(t * 0.02, 20, 60)) {
      const w = t / L * (x * C.F[0] + y * C.F[1] + z * C.F[2]); if (c && w < c.m) continue;
      const h = ground(g, C.mx + x * t / L * C.k, C.my + y * t / L * C.k); if (h != null && C.z + z * t / L < h + 12) return false;
    }
    return true;
  }
  // Mitte des Bilds trotz Ausblenden noch überwiegend verdeckt (zweiter Rücken dicht vor dem Hang)?
  function midHidden(r) {
    let n = 0, hid = 0; for (const o of r.Q) if (Math.hypot(o.sx, o.sy) < 0.25) { n++; const m = 1 + r.cut.a * o.sx + r.cut.b * o.sy; if (o.rev * m >= r.cut.m) hid++; }
    return hid > n / 2;
  }

  // Lässt sich der Berg nicht sauber ausblenden oder ist die Kamera zu dicht am Gelände: Kamera um den angeschauten Hang herum
  // anheben, so wenig wie nötig, bis das Bild stimmt. Liefert { von, nach, Ziel } oder null.
  function lift(tr) {
    const v0 = here(tr), r0 = rate(tr, v0, null); if (!r0) return null;
    const g = SkiTerrain.grid(), C = r0.C, d0 = dist(tr), low = r0.clear < minClear(d0), dirty = r0.want && (!clean(r0) || midHidden(r0));
    if (!low && !dirty) return null;
    // Ziel: die verdeckte Piste nächst der Bildmitte, sonst die Stelle, auf die die Karte zentriert ist
    let T = null, bw = 0;
    if (r0.want) for (const o of r0.Q) { const u = o.rev && o.w > r0.cut.m ? Math.exp(-(o.sx * o.sx + o.sy * o.sy) * 3) * (o.must ? 50 : 1) : 0; if (u > bw) { bw = u; T = o.q; } }
    if (!T) { const m = maplibregl.MercatorCoordinate.fromLngLat(tr.center); T = [m.x, m.y, tr.elevation]; }
    const dx = (T[0] - C.mx) / C.k, dy = (T[1] - C.my) / C.k, dz = T[2] - C.z, L = Math.hypot(dx, dy, dz), hor = Math.hypot(dx, dy);
    if (!(L > 200)) return null;
    const brg = hor > 50 ? Math.atan2(dx, -dy) : v0.bearing * Math.PI / 180, p0 = Math.min(78, Math.atan2(hor, -dz) * 180 / Math.PI), to = new maplibregl.MercatorCoordinate(T[0], T[1]).toLngLat();
    let last = null;
    for (let p = p0; p >= 30; p -= 3) {
      const q = p * Math.PI / 180, x = T[0] - Math.sin(brg) * Math.sin(q) * L * C.k, y = T[1] + Math.cos(brg) * Math.sin(q) * L * C.k, ll = new maplibregl.MercatorCoordinate(x, y).toLngLat();
      const v = { lng: ll.lng, lat: ll.lat, z: T[2] + Math.cos(q) * L, pitch: p, bearing: brg * 180 / Math.PI };
      if (clearance(g, camera(tr, v)) < minClear(L)) continue;
      const r = rate(tr, v, null), big = r.first.filter(d => d < L * 0.25).length > r.first.length * 0.2; // verwaschener Boden direkt vor der Kamera
      last = { v, to, tz: T[2], cut: r.cut, q: r.q };
      if (clean(r) && !big && !(r.cut && midHidden(r)) && sight(g, r.C, T, r.cut)) return last;
    }
    return last;
  }

  const able = () => !!maplibregl.A2B_CUT && is3d && !!map.getTerrain() && map.getPitch() > 20 && typeof G !== 'undefined' && !!G &&
    SkiTerrain.ready() && !(typeof Nav !== 'undefined' && Nav.active);
  let view = null; // gerade gezeigter Schnitt {m, a, b}
  function put(c) { // an die Karte geben; Tiefen- und Koordinatenbild müssen neu gezeichnet werden
    view = c; map.painter.cut = c ? { m: c.m, band: c.m * BAND, a: c.a, b: c.b } : null;
    map.painter.terrainFacilitator.dirty = true; map.triggerRepaint();
  }
  // Der Berg weicht von der Kamera weg nach hinten zurück (~0,4 s) und kommt genauso wieder
  function anim(t) {
    raf = 0; const dt = Math.min(60, t - last || 16); last = t;
    const go = target || { m: 40, a: 0, b: 0 }, f = view || { m: 60, a: go.a, b: go.b }, u = 1 - Math.exp(-dt / 110);
    const n = { m: f.m * Math.pow(go.m / f.m, u), a: f.a + (go.a - f.a) * u, b: f.b + (go.b - f.b) * u };
    if (!target && n.m < 60) { put(null); return; }
    if (target && Math.abs(Math.log(go.m / n.m)) + Math.abs(go.a - n.a) + Math.abs(go.b - n.b) < 0.015) { put(target); return; }
    put(n); raf = requestAnimationFrame(anim);
  }
  function update() {
    timer = 0;
    let c = null; if (able()) try { c = decide(map.transform, target); } catch (e) { c = null; }
    if (target && c && c.m === target.m && c.a === target.a && c.b === target.b) return;
    if (!target && !c) return;
    target = c; if (!raf) { last = performance.now(); raf = requestAnimationFrame(anim); }
  }

  // ---------- Kamera anheben ----------
  let ride = 0, fingers = 0, mine = false; // mine = eigene Kamerafahrt, kein neuer Anlass
  const stop = () => { if (ride) { cancelAnimationFrame(ride); ride = 0; land(); } };
  function place(v, to, tz) {
    const o = map.calculateCameraOptionsFromTo(new maplibregl.LngLat(v.lng, v.lat), v.z, to, tz); if (o.zoom > map.getMaxZoom()) o.zoom = map.getMaxZoom();
    map._elevationFreeze = true; mine = true; try { map.jumpTo(o); } finally { mine = false; } map.transform.elevation = tz; // Blickpunkt schwebt unterwegs, sonst springt die Kamera
  }
  // Blickpunkt wieder auf das Gelände setzen, ohne dass sich das Bild bewegt
  function land() { if (map._elevationFreeze) { map._elevationFreeze = false; if (map.terrain) map.transform.recalculateZoom(map.terrain); } }
  // Nach einer Handbewegung prüfen; ms = 0: sofort (Tests)
  function settle(ms = 650) {
    if (ride || fingers || !able()) return null;
    const l = lift(map.transform); if (!l) return null;
    const T = map.transform, a = here(T), k = maplibregl.MercatorCoordinate.fromLngLat([a.lng, a.lat], 1).z;
    if (!ms) { place(l.v, l.to, l.tz); land(); return l; }
    const A = maplibregl.MercatorCoordinate.fromLngLat([a.lng, a.lat]), B = maplibregl.MercatorCoordinate.fromLngLat([l.v.lng, l.v.lat]);
    const p = a.pitch * Math.PI / 180, b = a.bearing * Math.PI / 180, E = maplibregl.MercatorCoordinate.fromLngLat(l.to), L = Math.hypot((E.x - A.x) / k, (E.y - A.y) / k, l.tz - a.z);
    const c0 = [A.x + Math.sin(b) * Math.sin(p) * L * k, A.y - Math.cos(b) * Math.sin(p) * L * k, a.z - Math.cos(p) * L], t0 = performance.now(); // Blickpunkt jetzt → Ziel
    const step = t => {
      ride = 0; if (fingers || !able()) { land(); return; }
      const x = clampN((t - t0) / ms, 0, 1), u = x * x * (3 - 2 * x), mix = (i, j) => i + (j - i) * u;
      const cam = new maplibregl.MercatorCoordinate(mix(A.x, B.x), mix(A.y, B.y)).toLngLat(), to = new maplibregl.MercatorCoordinate(mix(c0[0], E.x), mix(c0[1], E.y)).toLngLat();
      place({ lng: cam.lng, lat: cam.lat, z: mix(a.z, l.v.z) }, to, mix(c0[2], l.tz));
      if (x < 1) ride = requestAnimationFrame(step); else { land(); soon(); }
    };
    ride = requestAnimationFrame(step); return l;
  }
  const soon = () => { if (!timer) timer = setTimeout(update, 120); };
  let calm = 0;
  function onEnd() { soon(); if (!mine) { clearTimeout(calm); calm = setTimeout(() => { if (!map.isMoving()) settle(); }, 180); } }
  function init() {
    ['move', 'idle', 'terrain'].forEach(e => map.on(e, soon)); map.on('moveend', onEnd);
    const c = map.getCanvasContainer(), n = e => { fingers = e.touches ? e.touches.length : 0; if (fingers) { stop(); clearTimeout(calm); } };
    ['touchstart', 'touchend', 'touchcancel'].forEach(t => c.addEventListener(t, n, { passive: true }));
    c.addEventListener('mousedown', () => { stop(); clearTimeout(calm); }); c.addEventListener('wheel', stop, { passive: true });
  }
  function off() { ['move', 'idle', 'terrain'].forEach(e => map.off(e, soon)); map.off('moveend', onEnd); }
  // Für Tests: sofort entscheiden und ohne Übergang zeigen
  function snap(on = true) { clearTimeout(timer); cancelAnimationFrame(raf); timer = raf = 0; target = on && able() ? decide(map.transform, null) : null; put(target); return target; }
  const ppm = () => map.transform._pixelPerMeter;
  return { init, off, update, decide, rate, lift, settle, soon, snap, minClear, dist, get target() { return target; }, get cur() { return view; }, get riding() { return !!ride; }, get busy() { return !!(raf || ride); },
    px: () => view ? view.m * ppm() : 0, tilt: () => view ? [view.a, view.b] : [0, 0] }; // Abstand in Einheiten von gl_Position.w; Ebene: w + a·x + b·y ≥ px
})();
Cut.init();
