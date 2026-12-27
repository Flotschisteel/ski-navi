const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna' });
  const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
  await p.clock.setFixedTime(new Date(process.env.T || '2026-12-21T18:10:00+01:00'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.addInitScript(() => localStorage.setItem('skinavi.lang', 'de'));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G && BUS.ready(), null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    set3d(false); document.getElementById('splash').style.display = 'none';
    const out = ['bus-lines layer: ' + !!map.getLayer('bus-lines') + ' feats ' + BUS.linesGeo().features.length];
    const cases = [['Stuben → St. Anton', [10.1580, 47.1390], [10.2650, 47.1275]], ['Lech → Zürs', [10.1416, 47.2083], [10.1655, 47.1695]], ['St. Anton → Ulmer Hütte', [10.2650, 47.1275], [10.209241, 47.147059]]];
    for (const [n, a, c] of cases) {
      me = a; state.from = null; state.to = { name: 'Ziel', coord: c }; computeRoute();
      await new Promise(r => setTimeout(r, 1500));
      out.push(n + ':\n' + state.alts.map((x, i) => `  ${i === state.sel ? '▶' : ' '} ${x.id}${x.closed ? ' [ZU]' : ''} ${Math.round(x.route.time / 60)} min`).join('\n') + '\n  grau-Knöpfe: ' + document.querySelectorAll('.opt.closed').length);
    }
    return out;
  });
  console.log(r.join('\n'));
  await p.evaluate(async () => { me = [10.1580, 47.1390]; state.to = { name: 'St. Anton', coord: [10.2650, 47.1275] }; computeRoute(); await new Promise(r => setTimeout(r, 1500)); });
  await p.waitForTimeout(1500); await p.screenshot({ path: '/tmp/s/closed.png' });
  console.log(await p.evaluate(() => { const o = document.querySelectorAll('.opt.closed')[0]; if (!o) return 'keine'; const i = o.dataset.i; o.click(); return 'klick i=' + i + ' sel=' + state.sel; }));
  await p.waitForTimeout(800); console.log('nach Tipp auf graue Option: sel=', await p.evaluate(() => state.alts[state.sel].id + (state.alts[state.sel].closed ? ' (zu)' : '')));
  if (errs.length) console.log('ERR', errs);
  await b.close();
})();
