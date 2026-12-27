// Navigation: Karte mit dem Finger verschieben/zoomen, Kamera bleibt dort; „Zentrieren“ holt sie zurück.
// Server: python3 -m http.server 8765 in app/
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  let bad = 0; const ok = (n, c, x = '') => { console.log(c ? 'OK  ' : 'FAIL', n, x); if (!c) bad++; };
  p.on('pageerror', e => { console.log('PAGEERR', e.message); bad++; });
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  const cdp = await p.context().newCDPSession(p);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const swipe = async (from, to) => { // from/to: je Finger ein Punkt
    await touch('touchStart', from);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', from.map((f, k) => [f[0] + (to[k][0] - f[0]) * i / 12, f[1] + (to[k][1] - f[1]) * i / 12])); await p.waitForTimeout(40); }
    await touch('touchEnd', []);
  };
  // Abstand Punkt ↔ Kartenmitte in Metern, Zoom, Knopf sichtbar
  const st = () => p.evaluate(() => { const c = map.getCenter(); return { off: Math.round(SkiGraph.dist([c.lng, c.lat], Nav._pos())), c: [c.lng, c.lat], z: map.getZoom(), btn: !document.getElementById('navRecenter').classList.contains('hidden') }; });
  const start = sim => p.evaluate(async sim => {
    document.querySelectorAll('#sheet,#splash').forEach(x => x.classList.add('hidden'));
    me = [10.2695, 47.1291]; state.mode = 'dir'; state.from = null; state.to = { name: 'Ulmer Hütte', coord: [10.209241, 47.147059] }; computeRoute();
    await state.footP; Nav.start(state.alts[state.sel].route, sim);
  }, sim);
  // Software-Grafik ist langsam: warten, bis die Kamera angekommen ist (max. 12 s)
  const settle = async () => { let s; for (let i = 0; i < 24; i++) { await p.waitForTimeout(500); s = await st(); if (s.off < 150 && s.z > 14.5) break; } return s; };
  const recenter = async n => { await p.tap('#navRecenter', { timeout: 3000 }); const s = await settle(); ok(n + ': Zentrieren folgt wieder', !s.btn && s.off < 150, JSON.stringify(s)); };

  // „live“ oder „vorschau“ als Argument: nur diesen Teil prüfen
  for (const sim of [false, true].filter(x => !process.argv[2] || x === (process.argv[2] === 'vorschau'))) {
    const n = sim ? 'Vorschau' : 'Live';
    await start(sim);
    let s = await settle(); ok(n + ': folgt am Anfang, Knopf weg', !s.btn && s.off < 150, JSON.stringify(s));
    await touch('touchStart', [[180, 450]]); await touch('touchEnd', []); await p.waitForTimeout(400);
    s = await st(); ok(n + ': bloßes Antippen löst nichts aus', !s.btn, JSON.stringify(s));
    await swipe([[180, 350]], [[180, 600]]); await p.waitForTimeout(1500);
    // Verschiebung der Karte messen, nicht den Abstand zum Punkt: in der Vorschau fährt der Punkt der Ansicht nach
    const s1 = await st(), shift = await p.evaluate(([a, b]) => Math.round(SkiGraph.dist(a, b)), [s.c, s1.c]);
    ok(n + ': Wischen verschiebt, Knopf da', s1.btn && shift > 100, shift + ' m ' + JSON.stringify(s1));
    if (!sim) await p.evaluate(() => { const q = Nav._pos(); Nav.onPosition([q[0], q[1]], { acc: 10, speed: 3 }); });
    await p.waitForTimeout(1500);
    const s2 = await st(); ok(n + ': Ansicht bleibt stehen', s2.btn && s2.c[0] === s1.c[0] && s2.c[1] === s1.c[1], JSON.stringify(s2));
    if (!sim) { // Neuberechnung darf die Ansicht nicht zurückreißen
      await p.evaluate(() => { Nav._reroute(Nav._pos()); }); await p.waitForTimeout(1500);
      const s3 = await st(); ok(n + ': Ansicht bleibt bei neuer Route', s3.btn && s3.c[0] === s1.c[0], JSON.stringify(s3));
      if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    }
    await recenter(n);
    const z0 = (await st()).z;
    await swipe([[170, 450], [205, 450]], [[60, 450], [315, 450]]); await p.waitForTimeout(1500);
    s = await st(); ok(n + ': Zwei-Finger-Zoom bleibt', s.btn && s.z > z0 + 0.5, z0.toFixed(1) + ' → ' + s.z.toFixed(1));
    await recenter(n + ' nach Zoom');
    await p.evaluate(() => Nav.stop()); await p.waitForTimeout(800);
  }
  await b.close(); console.log(bad ? bad + ' Fehler' : 'alles ok'); process.exit(bad ? 1 : 0);
})();
