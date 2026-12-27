// Im Lift eine Route rechnen (Fall Kriegerhornbahn → Oberlech, 24.12.): Route muss beim Ausstieg beginnen, nicht zu Fuß quer über den Berg.
// Außerdem: Abfahrt unter dem Seil zählt nicht als Liftfahrt, Navigation erkennt den Lift auch, wenn die alte Route daneben verläuft.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna', deviceScaleFactor: 2 }), p = await ctx.newPage(), errs = []; await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1'));
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('skinavi.lang', 'de'));
  await p.clock.install({ time: new Date('2026-12-24T09:10:00+01:00') });
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  await p.evaluate(async () => {
    set3d(false); await SkiTerrain.load().catch(() => {}); await BUS.load();
    let T = Date.now(); Date.now = () => T; // eigene Uhr: Punkte im 4-Sekunden-Takt ohne Warten
    const tick = s => { T += s * 1000; liftCalc = -1e9; };
    const said = []; speechSynthesis.speak = u => said.push(u.text);
    const lift = rx => G.segs.find(x => x.kind === 'lift' && rx.test(x.name || ''));
    const along = (cs, m) => { for (let i = 1; i < cs.length; i++) { const d = SkiGraph.dist(cs[i - 1], cs[i]); if (m <= d) return [cs[i - 1][0] + (cs[i][0] - cs[i - 1][0]) * m / d, cs[i - 1][1] + (cs[i][1] - cs[i - 1][1]) * m / d]; m -= d; } return cs[cs.length - 1]; };
    const lenOf = cs => cs.reduce((x, c, i) => x + (i ? SkiGraph.dist(cs[i - 1], c) : 0), 0);
    const jit = (c, k) => [c[0] + Math.sin(k * 7) * 0.00008, c[1] + Math.cos(k * 5) * 0.00005]; // ±6 m GPS-Streuung
    const gps = (c, sp, hd, acc) => onGps({ timestamp: T, coords: { longitude: c[0], latitude: c[1], accuracy: acc || 12, speed: sp ?? null, heading: hd ?? null } });
    const reset = () => { if (Nav.active) Nav.stop(); TRACK.length = 0; liftSeen = liftSay = null; state.alts = []; state.lift = null; state.mode = 'browse'; tick(900); said.length = 0; };
    const go = (name, coord) => { state.from = null; state.to = { name, coord }; computeRoute(); };
    const sel = () => { const x = state.alts[state.sel]; return x.route.steps.map(s => s.label).join(' > ') + ` [${Math.round(x.route.time / 60)} min, ${Math.round(x.route.edges.filter(e => e.kind === 'walk').reduce((t, e) => t + e.len, 0))} m zu Fuß]`; };
    window.H = { tick, said, lift, along, lenOf, jit, gps, reset, go, sel, GB: [10.13658, 47.21863] };
  });
  const T = async (name, fn) => { const r = await p.evaluate(fn); console.log((r.ok ? 'OK   ' : 'FAIL ') + name + ' | ' + r.t); if (!r.ok) process.exitCode = 1; };

  for (const kurs of [false, true]) await T('Kriegerhornbahn fahren, dann Route' + (kurs ? ' (mit Kurs)' : ' (ohne Kurs)'), `(() => { const k = ${kurs}; H.reset(); const cs = H.lift(/Kriegerhorn/).coords, L = H.lenOf(cs);
    for (let i = 0; i < 8; i++) { H.tick(4); H.gps(H.jit(H.along(cs, L * 0.45 + i * 14), i), k ? 3.5 : null, k ? 252 : null); }
    H.go('Hotel Goldener Berg', H.GB); const s = H.sel(); return { ok: /^Sessellift Kriegerhornbahn/.test(s) && +s.match(/(\\d+) m zu/)[1] < 300 && !!document.getElementById('rideNo'), t: s }; })()`);
  await p.waitForTimeout(1500); await p.screenshot({ path: '/tmp/liftride.png' });
  await T('Route vor dem Erkennen offen → rechnet von selbst neu', () => { H.reset(); const cs = H.lift(/Kriegerhorn/).coords, L = H.lenOf(cs);
    H.gps(H.along(cs, L * 0.5), null, null, 30); state.from = null; H.go('Hotel Goldener Berg', H.GB); const a = H.sel();
    liftSay = null; state.lift = null; for (let i = 1; i < 5; i++) { H.tick(4); H.gps(H.jit(H.along(cs, L * 0.5 + i * 14), i)); }
    return { ok: /^Sessellift Kriegerhornbahn/.test(H.sel()), t: 'vorher: ' + a + ' | nachher: ' + H.sel() }; });
  await T('„Stimmt nicht“ und „Ja“ wirken', () => { H.reset(); const cs = H.lift(/Kriegerhorn/).coords, L = H.lenOf(cs);
    for (let i = 0; i < 8; i++) { H.tick(4); H.gps(H.along(cs, L * 0.45 + i * 14)); } H.go('Hotel Goldener Berg', H.GB);
    const n = document.getElementById('rideNo'); n.click(); const a = H.sel(); state.liftAsk = SkiGraph.liftAt(G, TRACK); renderRoute(false); document.getElementById('rideYes').click(); const b2 = H.sel();
    return { ok: !/^Sessellift Kriegerhornbahn/.test(a) && /^Sessellift Kriegerhornbahn/.test(b2), t: 'nein: ' + a + ' | ja: ' + b2 }; });
  await T('Lift steht 3 min: bleibt erkannt', () => { H.reset(); const cs = H.lift(/Kriegerhorn/).coords, L = H.lenOf(cs);
    for (let i = 0; i < 8; i++) { H.tick(4); H.gps(H.along(cs, L * 0.45 + i * 14)); } for (let i = 0; i < 18; i++) { H.tick(10); H.gps(H.jit(H.along(cs, L * 0.45 + 98), i), 0); }
    const l = myLift(); return { ok: !!l && l.ride, t: JSON.stringify(l && { sure: l.sure, ride: l.ride }) }; });
  await T('Alle Lifte: Fahrt erkannt, Abfahrt unter dem Seil nicht', () => { const bad = []; let n = 0;
    for (const s of G.segs) { if (s.kind !== 'lift') continue; const L = H.lenOf(s.coords); if (L < 350) continue; n++;
      const v = L / Math.max(30, (G.edges[s.nodeIds[0]].find(e => e.kind === 'lift' && G.segs[e.seg] === s).cost - 120));
      H.reset(); for (let i = 0; i < 12; i++) { H.tick(4); trackAdd(H.jit(H.along(s.coords, Math.min(L - 70, L * 0.3 + i * 4 * v)), i), { acc: 12 }, Date.now()); }
      const u = myLift(TRACK[TRACK.length - 1].c); if (!u || !u.ride || G.segs[u.e.seg].name !== s.name) bad.push('hoch ' + s.name + ' → ' + (u ? G.segs[u.e.seg].name + ' ' + u.ride : 'nichts'));
      H.reset(); for (let i = 0; i < 12; i++) { H.tick(3); trackAdd(H.jit(H.along(s.coords, Math.max(80, L * 0.75 - i * 3 * 11)), i), { acc: 12, speed: 11 }, Date.now()); }
      const d = myLift(TRACK[TRACK.length - 1].c); if (d && d.ride) bad.push('runter ' + s.name + ' → ' + G.segs[d.e.seg].name + ' ' + JSON.stringify([d.e.down, d.sure, d.guess, d.track, Math.round(d.off), Math.round(d.at), Math.round(d.total)])); }
    return { ok: bad.length === 0, t: n + ' Lifte, Fehler: ' + (bad.join('; ') || 'keine') }; });
  await T('Navigation: falsche Route läuft neben dem Seil, Lift wird erkannt', () => { H.reset(); const cs = H.lift(/Kriegerhorn/).coords, L = H.lenOf(cs);
    TRACK.length = 0; me = H.along(cs, L * 0.4); H.go('Hotel Goldener Berg', H.GB);
    const w = [me, cs[cs.length - 1], H.GB], e = { kind: 'walk', approach: true, len: 3000, cost: 3000, coords: w, from: -1, to: -2 };
    Nav.start({ time: 3000, edges: [e], steps: [{ key: 'w', kind: 'walk', label: 'Zu Fuß', name: '', len: 3000, time: 3000, e0: 0 }] }, false); H.said.length = 0;
    for (let i = 0; i < 6; i++) { H.tick(4); H.gps(H.jit(H.along(cs, L * 0.4 + i * 14), i)); }
    const t = document.getElementById('navDist').textContent + ' | ' + document.getElementById('navText').textContent;
    return { ok: /Bergstation in/.test(t) && /Kriegerhorn/.test(t), t: t + ' || ' + H.said.join(' / ') }; });
  await T('Navigation: nach dem Ausstieg geht es auf der Piste weiter, keine Schleife', () => { const cs = H.lift(/Kriegerhorn/).coords, L = H.lenOf(cs); H.said.length = 0;
    for (let m = L * 0.4 + 84; m < L; m += 14) { H.tick(4); H.gps(H.along(cs, m)); }
    const t = document.getElementById('navText').textContent; return { ok: H.said.filter(x => /Neue Route|neu berechnet/.test(x)).length === 0, t: t + ' || ' + H.said.join(' / ') }; });
  if (errs.length) { console.log('ERR', errs); process.exitCode = 1; }
  await b.close();
})();
