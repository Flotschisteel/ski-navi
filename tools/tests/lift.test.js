// Live-Lift-Test: GPS-Punkte entlang der Galzigbahn (selten, wie in der Gondel), prüft schnelles Erkennen und Weiterfahren bergauf
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2')); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    set3d(false);
    me = [10.2695, 47.1291]; state.from = null; state.to = { name: 'Ulmer Hütte', coord: [10.209241, 47.147059] }; computeRoute(); await state.footP;
    const rt = state.alts[state.sel].route; Nav.start(rt, false);
    const L = rt.edges.find(e => e.kind === 'lift'), c = edgeCoords(L), A = c[0], B = c[c.length - 1];
    const brg = (Math.atan2((B[0] - A[0]) * Math.cos(A[1] * Math.PI / 180), B[1] - A[1]) * 180 / Math.PI + 360) % 360;
    const lerp = f => [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f];
    const said = []; const os = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => said.push(u.text);
    const log = [];
    const banner = () => document.getElementById('navDist').textContent + ' | ' + document.getElementById('navText').textContent;
    // an der Talstation stehen (Warteschlange)
    Nav.onPosition(lerp(-0.01), { heading: null, speed: 0, acc: 10 }); await new Promise(r => setTimeout(r, 300)); log.push('Station: ' + banner());
    // einsteigen, 4 m/s in Liftrichtung, GPS nur alle 8 s
    for (const f of [0.02, 0.1, 0.2]) { Nav.onPosition(lerp(f), { heading: brg, speed: 4.5, acc: 25 }); await new Promise(r => setTimeout(r, 1500)); const pp = Nav._pos(); log.push(`f=${f}: ${banner()} · Punkt bei ${(Math.hypot((pp[0]-A[0])*Math.cos(A[1]*Math.PI/180),pp[1]-A[1])/Math.hypot((B[0]-A[0])*Math.cos(A[1]*Math.PI/180),B[1]-A[1])).toFixed(2)}`); }
    return { log, said, reroute: said.filter(t => /neu berechnet|Recalc/.test(t)).length };
  });
  console.log(JSON.stringify(r, null, 1)); if (errs.length) console.log('ERR', errs);
  await b.close();
})();
