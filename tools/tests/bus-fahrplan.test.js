// Bus-Fahrplan unter der Busroute: nächste Abfahrten, antippbar
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const tm of ['10:00', '22:45']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna', deviceScaleFactor: 2 });
    const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1')); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.clock.setFixedTime(new Date(`2026-12-21T${tm}:00+01:00`));
    await p.addInitScript(() => localStorage.setItem('skinavi.lang', 'de'));
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    await p.goto('http://localhost:8765/index.html');
    await p.waitForTimeout(5000); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G && BUS.ready(), null, { timeout: 60000 });
    const out = await p.evaluate(async () => {
      set3d(false); document.getElementById('splash').style.display = 'none';
      const res = [];
      for (const [n, a, c] of [['St. Anton → Lech', [10.2650, 47.1290], [10.1416, 47.2083]], ['Stuben → St. Anton', [10.1580, 47.1390], [10.2650, 47.1290]], ['Lech → Taps', [10.1416, 47.2083], [10.25611, 47.12944]]]) {
        me = a; state.from = null; state.to = { name: n.split(' → ')[1], coord: c }; computeRoute();
        await new Promise(r => setTimeout(r, 1800));
        for (const x of state.alts.filter(x => x.bus)) { state.sel = state.alts.indexOf(x); renderRoute(false);
          res.push(`${n} [${x.id}]: ` + [...document.querySelectorAll('.btrow')].map(r => r.textContent.replace(/\s+/g, ' ').trim()).join(' | ')); }
      }
      return res;
    });
    console.log(`== ${tm}\n` + out.join('\n'));
    await p.evaluate(async () => { me = [10.2650, 47.1290]; state.to = { name: 'Lech', coord: [10.1416, 47.2083] }; computeRoute(); await new Promise(r => setTimeout(r, 1800)); state.sel = 0; renderRoute(false); });
    await p.waitForTimeout(500);
    await p.evaluate(() => document.querySelectorAll('.btrow')[2] && document.querySelectorAll('.btrow')[2].click());
    await p.waitForTimeout(800);
    console.log('nach Tipp: ' + await p.evaluate(() => hhmm(state.alts[state.sel].bus.dep) + ' | ' + document.querySelector('.lifthint').textContent + ' | Liste: ' + document.querySelectorAll('.btrow').length));
    await p.evaluate(() => { const el = document.querySelector('.bustimes'); el && el.scrollIntoView(); });
    await p.waitForTimeout(500); await p.screenshot({ path: `/tmp/s/fahrplan-${tm.replace(':', '')}.png` });
    if (errs.length) console.log('ERR', errs);
    await ctx.close();
  }
  await b.close();
})();
