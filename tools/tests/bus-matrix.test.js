// Arlberg-weite Bus-Testrouten zu mehreren Uhrzeiten; prüft Regeln automatisch
const { chromium } = require('playwright');
const P = { 'St. Anton': [10.2650, 47.1290], 'Taps': [10.25611, 47.12944], 'Stuben': [10.1580, 47.1390], 'Lech': [10.1416, 47.2083], 'Zürs': [10.1655, 47.1695],
  'St. Christoph': [10.2134, 47.1279], 'Langen': [10.1220, 47.1310], 'Warth': [10.1828, 47.2565], 'Rauz': [10.1800, 47.1380], 'Galzig oben': [10.2370, 47.1370], 'Rüfikopf oben': [10.1435, 47.1960], 'Albona oben': [10.1750, 47.1199] };
const PAIRS = process.env.PAIRS ? JSON.parse(process.env.PAIRS) : [['Stuben', 'St. Anton'], ['Stuben', 'Taps'], ['Lech', 'St. Anton'], ['Lech', 'Taps'], ['St. Anton', 'Lech'], ['St. Anton', 'Stuben'], ['Zürs', 'St. Anton'], ['Warth', 'Lech'], ['Lech', 'Warth'], ['Langen', 'St. Anton'],
  ['St. Christoph', 'Lech'], ['Rauz', 'Zürs'], ['Galzig oben', 'Lech'], ['St. Anton', 'Albona oben'], ['Lech', 'Galzig oben'], ['Taps', 'Stuben'], ['Zürs', 'Taps']];
const TIMES = (process.env.TIMES || '10:00,15:45,22:45').split(',');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let fails = 0;
  for (const tm of TIMES) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna' });
    const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1'));
    await p.clock.setFixedTime(new Date(`2026-12-21T${tm}:00+01:00`));
    await p.addInitScript(() => localStorage.setItem('skinavi.lang', 'de'));
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://localhost:8765/index.html');
    await p.waitForTimeout(5000); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G && BUS.ready(), null, { timeout: 60000 });
    const r = await p.evaluate(async ({ P, PAIRS }) => {
      set3d(false); document.getElementById('splash').style.display = 'none';
      const out = [];
      for (const [f, t] of PAIRS) {
        me = P[f]; state.from = null; state.to = { name: t, coord: P[t] }; computeRoute();
        await new Promise(r => setTimeout(r, 1300));
        const bs = state.alts.filter(x => x.bus);
        const bad = [];
        const VAL = ['St. Anton', 'Taps', 'Stuben', 'Lech', 'Zürs', 'St. Christoph', 'Langen', 'Rauz'];
        if (!bs.length && VAL.includes(f) && VAL.includes(t)) bad.push('KEIN BUS (Tal → Tal)');
        for (const x of bs) {
          const st = x.route.steps, bi = st.findIndex(s => s.kind === 'bus');
          const liftAfter = st.some((s, i) => i > bi && s.kind === 'lift');
          const skiBefore = st.some((s, i) => i < bi && (s.kind === 'lift' || s.kind === 'piste'));
          if (x.id === 'bus' && liftAfter) bad.push('bus-Variante mit Lift nach Bus');
          if (x.valley && skiBefore) bad.push('Tal-Start mit Ski vor Bus');
          if (liftAfter && !liftsOpenAt(x.bus.legs.filter(l => l.type === 'bus').pop().arr, 0)) bad.push('Lift nach Bus, aber Lifte zu');
          if (state.alts[0] !== bs[0]) bad.push('Bus nicht zuerst');
          const bo = Math.min(...state.alts.filter(o => !o.bus).map(o => o.route.time));
          const wait0 = Math.max(0, (x.bus.dep - Date.now()) / 1000 - st.slice(0, bi).reduce((t, s) => t + s.time, 0));
          if (x.id === 'busski' && x.route.time - wait0 > bo + 5) bad.push('Bus+Ski langsamer als Ski');
          if (skiBefore && liftsClosed()) bad.push('Zubringer über Lift, obwohl Lifte zu');
        }
        out.push({ line: `${f} → ${t}: ` + (bs.length ? bs.map(x => `\n    ${x.id} ${fmtMin(x.route.time)} ab ${new Date(x.bus.dep).toLocaleString('de-AT', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}: ` + x.route.steps.map(s => s.kind === 'bus' ? s.label.replace(' Richtung', ' →') + ` (${s.board}→${s.alight})` : s.kind === 'walk' ? `zu Fuß ${Math.round(s.len)}m` : s.label).join(' › ')).join('') : '') + (bad.length ? '\n    ❌ ' + bad.join(', ') : '') + `\n    sonst: ${state.alts.filter(x => !x.bus).map(x => x.id + (x.closed ? '[zu]' : '') + ' ' + fmtMin(x.route.time)).join(', ')}`, bad: bad.length });
      }
      return out;
    }, { P, PAIRS });
    console.log(`\n===== ${tm} Uhr =====`);
    r.forEach(x => { console.log(x.line); fails += x.bad; });
    if (errs.length) console.log('ERR', errs);
    await ctx.close();
  }
  console.log(`\nProbleme: ${fails}`);
  await b.close();
})();
