// Ein-/Ausstieg-Marker: jeder Lift der Route bekommt an Tal- und Bergstation einen Marker (2D und 3D), z. B. Rüfikopfbahn
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    me = [10.1428, 47.2077]; state.from = null; state.to = { name: 'Zürs', coord: [10.1686, 47.1693] }; computeRoute(); await state.footP;
    await new Promise(r => setTimeout(r, 2000));
    state.sel = state.alts.findIndex(a => !a.bus && a.route.steps.some(s => /Rüfikopf/.test(s.label))); renderRoute(false);
    const rt = state.alts[state.sel].route, lifts = rt.edges.filter(e => e.kind === 'lift');
    const els = [...document.querySelectorAll('.rstop')];
    const L = lifts[0], top = edgeCoords(L).slice(-1)[0];
    const outM = routeStops.find(m => m.getElement().classList.contains('out'));
    const res = { lifts: lifts.length, markers: els.length, outs: els.filter(e => e.classList.contains('out')).length, firstOutAtTop: SkiGraph.dist(outM.getLngLat().toArray(), top) < 1 };
    res.abs = els.every(e => getComputedStyle(e).position === 'absolute'); // sonst rutscht jeder Marker unter den vorigen
    clearRoute(); res.afterClear = document.querySelectorAll('.rstop').length;
    return res;
  });
  console.log(JSON.stringify(r));
  await b.close();
  process.exit(r.lifts > 0 && r.markers === 2 * r.lifts && r.outs === r.lifts && r.firstOutAtTop && r.abs && r.afterClear === 0 ? 0 : 1);
})();
