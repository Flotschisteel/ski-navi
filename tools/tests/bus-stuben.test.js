const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna' });
  const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1'));
  await p.clock.setFixedTime(new Date(process.env.T || '2026-12-21T09:40:00+01:00'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G && BUS.ready(), null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    set3d(false); document.getElementById('splash').style.display = 'none';
    const out = [];
    const cases = [['St. Anton → Stuben', [10.2650, 47.1275], [10.1580, 47.1390]], ['Stuben → St. Anton', [10.1580, 47.1390], [10.2650, 47.1275]],
      ['St. Christoph → Stuben', [10.2134, 47.1279], [10.1580, 47.1390]], ['Stuben → St. Christoph', [10.1580, 47.1390], [10.2134, 47.1279]],
      ['Lech → Stuben', [10.1416, 47.2083], [10.1580, 47.1390]], ['Stuben → Lech', [10.1580, 47.1390], [10.1416, 47.2083]],
      ['Zürs → Stuben', [10.1655, 47.1695], [10.1580, 47.1390]], ['Stuben → Zürs', [10.1580, 47.1390], [10.1655, 47.1695]],
      ['Rauz → Stuben', [10.1800, 47.1380], [10.1580, 47.1390]], ['Langen → Stuben', [10.1220, 47.1310], [10.1580, 47.1390]]];
    for (const [n, a, c] of cases) {
      me = a; state.from = null; state.to = { name: 'Ziel', coord: c }; computeRoute();
      await new Promise(r => setTimeout(r, 1500));
      const x = state.alts.find(x => x.id === 'bus');
      out.push(n + ': ' + (x ? `${Math.round(x.route.time / 60)} min: ` + x.route.steps.map(s => s.label + (s.info ? ' [' + s.info + ']' : '')).join(' → ') +
        '\n   edges: ' + x.route.edges.map(e => `${e.kind}(${Math.round(e.len)}m,${e.coords ? e.coords.length : '?'}p)`).join(' ') : 'kein Bus'));
    }
    return out;
  });
  console.log(r.join('\n')); if (errs.length) console.log('ERR', errs);
  await b.close();
})();
