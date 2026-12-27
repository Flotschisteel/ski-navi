// Verfahren-Test: falscher Lift (sofort ab dessen Bergstation neu) + von der Piste abgekommen (schnell neu)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2')); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    set3d(false); await SkiTerrain.load().catch(() => {});
    const said = []; speechSynthesis.speak = u => said.push(u.text);
    const banner = () => document.getElementById('navDist').textContent + ' | ' + document.getElementById('navText').textContent;
    const brgOf = (A, B) => (Math.atan2((B[0] - A[0]) * Math.cos(A[1] * Math.PI / 180), B[1] - A[1]) * 180 / Math.PI + 360) % 360;
    const out = [];
    const tests = [['St. Anton → Ulmer Hütte, statt Galzig in die Gampen/Nasserein-Bahn', [10.2695, 47.1291], [10.209241, 47.147059], /Gampen|Nasserein|Fang/],
      ['Lech → Zürs, statt Rüfikopf in Schlegelkopf', [10.1416, 47.2083], [10.1655, 47.1695], /Schlegelkopf/]];
    for (const [name, a, goal, rx] of tests) {
      Nav.stop && Nav.stop();
      me = a; state.from = null; state.to = { name: 'Ziel', coord: goal }; computeRoute(); await state.footP;
      const rt = state.alts[state.sel].route; Nav.start(rt, false); said.length = 0; window.NAVDBG = [];
      const inRoute = new Set(rt.edges.filter(e => e.kind === 'lift').map(e => e.seg));
      let L = null; G.edges.forEach(es => es.forEach(e => { if (!L && e.kind === 'lift' && !e.down && !inRoute.has(e.seg) && rx.test(G.segs[e.seg].name || '')) L = e; }));
      if (!L) { out.push(name + ': Lift nicht gefunden'); continue; }
      const cs = G.segs[L.seg].coords, A = cs[0], B = cs[cs.length - 1], h = brgOf(A, B), lerp = f => [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f];
      for (const f of [0.15, 0.2, 0.25]) { Nav.onPosition(lerp(f), { heading: h, speed: 4, acc: 15 }); await new Promise(r => setTimeout(r, 400)); }
      out.push(`${name} (${G.segs[L.seg].name}): ${banner()} || ${said.join(' / ')}`);
      const ev = Nav._events(); out.push('   Schritte: ' + [...new Set(ev.filter(e => e.step).map(e => e.step.label))].slice(0, 6).join(' → '));
    }
    // von der Piste abgekommen: 2 Messungen 90 m neben der Route
    Nav.stop && Nav.stop();
    me = [10.2695, 47.1291]; state.from = null; state.to = { name: 'Ziel', coord: [10.209241, 47.147059] }; computeRoute(); await state.footP;
    const rt = state.alts[state.sel].route; Nav.start(rt, false); said.length = 0;
    const pe = rt.edges.find(e => e.kind === 'piste'), q = G.nodes[pe.from];
    const t0 = performance.now();
    const qi = rt.edges.indexOf(pe), q2 = G.nodes[rt.edges[qi + 2] ? rt.edges[qi + 2].from : pe.to];
    for (const c of [q, q2]) { Nav.onPosition(c, { heading: null, speed: 8, acc: 10 }); await new Promise(r => setTimeout(r, 300)); }
    said.length = 0; window.NAVDBG = [];
    for (let i = 0; i < 3; i++) { Nav.onPosition([q2[0] + 0.0013 + i * 0.0002, q2[1]], { heading: 90, speed: 8, acc: 10 }); await new Promise(r => setTimeout(r, 300)); }
    out.push('Piste verlassen: ' + said.join(' / '));
    return out;
  });
  console.log(r.join('\n')); if (errs.length) console.log('ERR', errs);
  await b.close();
})();
