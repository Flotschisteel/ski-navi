// Durchblick (cut.js): naher Berg vor dem angeschauten Hang wird ausgeblendet, sonst bleibt alles wie es war.
// Braucht Internet für Höhenkacheln (s3). App unter localhost:PORT (8765). AREA=flachau für das zweite Gebiet, N = Ansichten je Art, FROM = erste (zum Aufteilen).
const { chromium } = require('playwright');
const N = +(process.env.N || 6), SEED = +(process.env.SEED || 77), FROM = +(process.env.FROM || 0);
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 300, height: 600 }, serviceWorkers: 'block' }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load/.test(m.text())) errs.push(m.text().slice(0, 300)); });
  await p.addInitScript(a => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.terms', '1'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); if (a) localStorage.setItem('skinavi.area', a); }, process.env.AREA || '');
  await p.route(/^https?:\/\/(?!localhost)/, r => /elevation-tiles-prod/.test(r.request().url()) ? r.continue() : r.fulfill({ status: 404, body: '' }));
  await p.goto(`http://localhost:${process.env.PORT || 8765}/index.html`);
  await p.waitForFunction(() => typeof G !== 'undefined' && G && map.getLayer('route') && Object.keys(CABLE).length > 20 && SkiTerrain.ready(), null, { timeout: 60000 });
  ok(await p.evaluate(() => maplibregl.A2B_CUT === 1), 'angepasste Kartenbibliothek geladen (' + await p.evaluate(() => AREA.name) + ')');
  await p.evaluate(() => {
    ['move', 'moveend', 'idle', 'terrain'].forEach(e => map.off(e, Cut.soon)); // hier wird von Hand entschieden
    const MC = maplibregl.MercatorCoordinate, g = SkiTerrain.grid();
    const H = (x, y) => { const i = Math.floor((x - g.mx0) / (g.mx1 - g.mx0) * g.w), j = Math.floor((y - g.my0) / (g.my1 - g.my0) * g.h); return i < 0 || j < 0 || i >= g.w || j >= g.h ? null : g.px[(j * g.w + i) * 4 + 2] * 26; };
    // Zufällige Blicke auf eine Piste: hidden = ein Berg in der vorderen Hälfte verdeckt sie, sonst freie Sicht
    window.views = (n, hidden, s) => {
      const R = () => (s = (s * 16807) % 2147483647) / 2147483647, segs = G.segs.filter(x => x.kind !== 'lift' && x.coords.length > 3), out = [];
      for (let k0 = 0; k0 < 40000 && out.length < n; k0++) {
        const sg = segs[Math.floor(R() * segs.length)], c = sg.coords[Math.floor(R() * sg.coords.length)], m = MC.fromLngLat(c), k = MC.fromLngLat(c, 1).z, z = H(m.x, m.y);
        const br = R() * 2 * Math.PI, q = (58 + R() * 21) * Math.PI / 180, L = 1500 + R() * 3500; if (z == null) continue;
        const dx = -Math.sin(br) * Math.sin(q), dy = Math.cos(br) * Math.sin(q), dz = Math.cos(q), x = m.x + dx * L * k, y = m.y + dy * L * k, a = z + dz * L, hc = H(x, y);
        if (hc == null || a < hc + 125) continue;
        let nb = 0, bad = false; for (let t = 100; t < L - 60 && !bad; t += 20) { const h = H(m.x + dx * t * k, m.y + dy * t * k); if (h == null) bad = true; else if (h > z + dz * t + (hidden ? 100 : -40)) { nb++; if (L - t > L / 2 || !hidden) bad = true; } }
        if (bad || (hidden && nb < 5)) continue;
        const f = new MC(x, y).toLngLat(); out.push({ from: [f.lng, f.lat], alt: a, to: c, ta: z, name: sg.name || sg.ref || '' });
      }
      return out;
    };
    window.go = async v => { // Höhenkacheln laden, ohne dabei zu zeichnen (Software-Grafik ist langsam)
      const look = () => map.jumpTo(map.calculateCameraOptionsFromTo(new maplibregl.LngLat(...v.from), v.alt, new maplibregl.LngLat(...v.to), v.ta));
      Cut.snap(false); map._elevationFreeze = false; const r = map.painter.render; map.painter.render = () => {}; look(); const t0 = performance.now();
      for (;;) { await new Promise(r => setTimeout(r, 120)); const T = Object.values(map.style.sourceCaches.dem._tiles).concat(Object.values(map.terrain.sourceCache.sourceCache._tiles)); if ((T.length && T.every(t => !/loading/.test(t.state))) || performance.now() - t0 > 12000) break; }
      map.painter.render = r; look(); map._elevationFreeze = true;
    };
    const pts = G.segs.flatMap(s => s.coords.filter((c, i) => i % 6 === 0));
    window.seen = () => { // welche Pistenpunkte sind im Koordinatenbild wirklich zu sehen?
      const pa = map.painter, te = map.terrain, gl = pa.context.gl, w = map.transform.width, h = map.transform.height, d = new Uint8Array(w * h * 4), T = map.transform, M = T.modelViewProjectionMatrix, ws = T.worldSize;
      pa.terrainFacilitator.dirty = true; pa.maybeDrawDepthAndCoords(false); pa.context.bindFramebuffer.set(te.getFramebuffer('coords').framebuffer); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d); pa.context.bindFramebuffer.set(null);
      let v = 0, n = 0, hole = 0, all = 0; const S = te._coordsTextureSize;
      const at = (x, y) => { const i = ((h - 1 - Math.round(y)) * w + Math.round(x)) * 4, tl = d[i + 3] && te.sourceCache.getTileByID(te.coordsIndex[255 - d[i + 3]]); if (!tl) return null; const c = tl.tileID.canonical, k = (1 << c.z) * S; return [(c.x * S + d[i] + (d[i + 2] >> 4 << 8)) / k, (c.y * S + d[i + 1] + ((d[i + 2] & 15) << 8)) / k]; };
      for (const c of pts) { const m = MC.fromLngLat(c), W = (M[3] * m.x * ws + M[7] * m.y * ws + M[11] * te.getElevationForLngLatZoom(new maplibregl.LngLat(...c), T.tileZoom) + M[15]) / T._pixelPerMeter; if (W < 50 || W > 9000) continue;
        const q = map.project(c); if (q.x < 4 || q.y < 100 || q.x > w - 5 || q.y > h - 5) continue; n++;
        if ([0, -3, 3].some(o => { const r = at(q.x, q.y + o); return r && Math.hypot(r[0] - m.x, r[1] - m.y) / MC.fromLngLat(c, 1).z < Math.max(80, W * 0.05); })) v++; }
      for (let y = Math.round(h * 0.6); y < h; y += 3) for (let x = 0; x < w; x += 3) { all++; if (!d[((h - 1 - y) * w + x) * 4 + 3]) hole++; }
      return { v, n, hole: hole / all };
    };
  });
  const run = v => p.evaluate(async v => { await go(v); const a = seen(), D = Math.round(Cut.snap()), b = seen(); return { D, a, b }; }, v);
  for (const v of (await p.evaluate(([n, s]) => views(n, true, s), [FROM + N, SEED])).slice(FROM)) { const r = await run(v);
    ok(r.D > 0 && r.b.v > r.a.v && r.b.hole <= r.a.hole + 0.03, `verdeckt: ${v.name || 'Piste'} · weg bis ${r.D} m · Pistenpunkte sichtbar ${r.a.v} → ${r.b.v} von ${r.b.n}`); }
  for (const v of (await p.evaluate(([n, s]) => views(n, false, s), [FROM + N, SEED])).slice(FROM)) { const r = await run(v);
    ok(r.D === 0 || r.b.v > r.a.v, `freie Sicht: ${v.name || 'Piste'} · ${r.D ? 'weg bis ' + r.D + ' m, Pistenpunkte ' + r.a.v + ' → ' + r.b.v : 'nichts ausgeblendet'}`); }
  // Gewählter Ort auf dem nahen Berg darf nicht verschwinden
  const v0 = (await p.evaluate(([n, s]) => views(n, true, s), [1, SEED]))[0]; await run(v0);
  const kp = await p.evaluate(() => { const D = Cut.snap(); Cut.snap(false); const c = map.transform, q = c.pointCoordinate(new maplibregl.Point(c.width / 2, c.height * 0.55), map.terrain).toLngLat(); state.place = { coord: [q.lng, q.lat] }; const E = Cut.snap(); state.place = null; return [Math.round(D), Math.round(E)]; });
  ok(kp[0] > 0 && kp[1] < kp[0], 'gewählter Ort auf dem nahen Berg: bleibt sichtbar ' + JSON.stringify(kp));
  // Von selbst nach einer Bewegung, mit Übergang; Navigation und 2D ohne Ausblenden
  await p.evaluate(() => { Cut.snap(false); ['move', 'moveend', 'idle', 'terrain'].forEach(e => map.on(e, Cut.soon)); map.fire('moveend'); });
  ok(await p.waitForFunction(() => Cut.target > 0 && Cut.cur === Cut.target, null, { timeout: 30000 }).then(() => 1, () => 0), 'nach einer Bewegung von selbst ausgeblendet');
  ok(await p.evaluate(() => { const o = Object.getOwnPropertyDescriptor(Nav, 'active'); Object.defineProperty(Nav, 'active', { configurable: true, get: () => true, set() {} }); const D = Cut.snap(); if (o) Object.defineProperty(Nav, 'active', o); return D; }) === 0, 'in der Navigation nichts ausgeblendet');
  await p.evaluate(() => { map._elevationFreeze = false; set3d(false); });
  ok(await p.waitForFunction(() => !Cut.cur && !map.painter.cut, null, { timeout: 30000 }).then(() => 1, () => 0), '2D: nichts ausgeblendet');
  ok(!errs.length, 'keine Fehler ' + errs.slice(0, 3).join(' | '));
  await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
