// WC-Test: von mehreren Standorten das nächste WC suchen und Route prüfen
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    set3d(false); const out = [];
    for (const [n, c] of [['St. Anton Ort', [10.2695, 47.1291]], ['Valluga oben', [10.2132, 47.1575]], ['Zürs', [10.168, 47.170]], ['Warth', [10.183, 47.257]], ['Piste Galzig', [10.238, 47.137]]]) {
      me = c; state.alts = []; state.to = null; goToWc(); await new Promise(r => setTimeout(r, 2500)); if (!state.to) { out.push(n + ': ' + document.getElementById('toast').textContent + ' pois=' + SkiPOI.all().length); continue; }
      const a = state.alts[state.sel];
      out.push(`${n}: ${state.to && state.to.name} · ${SkiGraph.dist(c, state.to.coord).toFixed(0)} m Luft · ${a ? Math.round(a.route.time / 60) + ' min, ' + a.route.steps.map(s => s.label).join(' → ') : 'keine Route'}`);
    }
    return out;
  });
  console.log(r.join('\n')); if (errs.length) console.log('ERR', errs);
  await b.close();
})();
