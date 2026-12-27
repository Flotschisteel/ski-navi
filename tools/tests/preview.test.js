// Vorschau-Test: Punkt fährt gleichmäßig (keine Sprünge über Höchsttempo, keine langen Stopps).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 375, height: 812 } }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  const res = await p.evaluate(async () => {
    set3d(false); await new Promise(r => setTimeout(r, 1500));
    me = [10.2695, 47.1291]; state.mode = 'dir'; state.from = null; state.to = { name: 'Ulmer Hütte', coord: [10.209241, 47.147059] }; computeRoute();
    await state.footP; Nav.start(state.alts[state.sel].route, true);
    const mk = [...document.querySelectorAll('.maplibregl-marker')].pop();
    const S = [], t0 = performance.now();
    let last = null, lt = performance.now();
    for (let i = 0; i < 400 && performance.now() - t0 < 45000; i++) {
      await new Promise(r => setTimeout(r, 100));
      const m = [...MARKERS].find(x => x.getElement().querySelector('.skier, svg') && x.getElement().classList.length) || null;
      const ll = Nav._pos ? Nav._pos() : null;
      if (!ll) break;
      const now = performance.now(); if (last) S.push(SkiGraph.dist(last, ll) / ((now - lt) / 1000));
      last = ll; lt = now;
      if (!Nav.active) break;
    }
    return S;
  });
  const v = res.filter(x => x != null);
  const maxV = Math.max(...v), stops = []; let run = 0;
  v.forEach((x, i) => { if (x < 0.5) run++; else { if (run >= 15 && i > 15) stops.push(run / 10); run = 0; } });
  console.log(`Samples ${v.length}, max ${maxV.toFixed(0)} m/s, Stopps >1,5 s nach Start: ${stops.length ? stops.join(', ') + ' s' : 'keine'}`);
  console.log('Tempo-Verlauf:', v.filter((_, i) => i % 5 === 0).map(x => Math.round(x)).join(' '));
  await b.close(); process.exit(maxV > 300 || stops.length ? 1 : 0);
})();
