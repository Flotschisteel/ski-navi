// Bus-Test: Abfahrten an Haltestellen + Bus als Routen-Option (Fahrplan offline, Uhrzeit fest)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna' });
  const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
  await p.clock.setFixedTime(new Date(process.env.T || '2026-12-21T09:40:00+01:00'));
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G && BUS.ready(), null, { timeout: 60000 });
  const r = await p.evaluate(async () => {
    set3d(false); document.getElementById('splash').style.display = 'none';
    const out = [];
    const find = n => BUS.stopsGeo().features.find(f => f.properties.name === n).properties.i;
    for (const n of ['Lech Rüfiplatz', 'Zürs Trittkopfbahn', 'Stuben Hotel Post', 'Warth Dorfplatz']) {
      const d = BUS.departures(find(n), new Date(), 5);
      out.push(`${n}: ${d.map(x => `${new Date(x.at).toTimeString().slice(0, 5)} ${x.line}→${x.head}`).join(' | ')}`);
    }
    const cases = [['Lech Ort → Zürs', [10.1416, 47.2083], [10.1655, 47.1695]], ['Lech → Warth', [10.1416, 47.2083], [10.1828, 47.2565]],
      ['Stuben → Zürs', [10.1580, 47.1390], [10.1655, 47.1695]], ['Lech → Oberlech', [10.1416, 47.2083], [10.1318, 47.2177]], ['Langen Bhf → Stuben', [10.1220, 47.1310], [10.1580, 47.1390]], ['St. Anton → Lech', [10.2650, 47.1275], [10.1416, 47.2083]], ['Lech → St. Anton', [10.1416, 47.2083], [10.2650, 47.1275]], ['Rüfikopf Berg → Zürs', [10.1435, 47.1960], [10.1655, 47.1695]], ['Galzig Berg → St. Anton Bhf', [10.2370, 47.1370], [10.2650, 47.1275]], ['Galzig Berg → Lech', [10.2370, 47.1400], [10.1416, 47.2083]], ['Valluga → Langen Bhf', [10.2130, 47.1570], [10.1220, 47.1310]], ['Lech → Trittkopf oben', [10.1416, 47.2083], [10.1830, 47.1640]], ['St. Anton Bhf → Ulmer Hütte', [10.2650, 47.1275], [10.209241, 47.147059]], ['Langen → Albona oben', [10.1220, 47.1310], [10.1750, 47.1199]], ['Lech → Seekopf oben', [10.1416, 47.2083], [10.1780, 47.1830]]];
    for (const [n, a, c] of cases) {
      me = a; state.from = null; state.to = { name: 'Ziel', coord: c }; computeRoute();
      await new Promise(r => setTimeout(r, 1200));
      out.push(n + ':\n' + state.alts.map(x => `  ${x.id}${x.fastest ? '⚡' : ''} ${Math.round(x.route.time / 60)} min: ${x.route.steps.map(s => s.label + (s.info ? ' [' + s.info + ']' : '')).join(' → ')}`).join('\n'));
    }
    return out;
  });
  console.log(r.join('\n'));
  // Haltestelle antippen → Abfahrten-Blatt; Bus-Route anzeigen
  await p.evaluate(() => { toBrowse(); const i = BUS.stopsGeo().features.find(f => f.properties.name === 'Lech Rüfiplatz').properties.i; showPlace(busPlace(i)); });
  await p.waitForTimeout(1500); await p.screenshot({ path: '/tmp/bus1.png' });
  await p.evaluate(async () => { me = [10.1416, 47.2083]; state.from = null; state.to = { name: 'Zürs', coord: [10.1655, 47.1695] }; computeRoute(); await new Promise(r => setTimeout(r, 1200)); const i = state.alts.findIndex(x => x.id === 'bus'); if (i >= 0) { state.sel = i; renderRoute(true); } });
  await p.waitForTimeout(1500); await p.screenshot({ path: '/tmp/bus2.png' });
  // Vorschau mit Bus
  const nav = await p.evaluate(async () => { const a = state.alts.find(x => x.id === 'bus'); if (!a) return 'kein Bus'; Nav.setSimSpeed && Nav.setSimSpeed(4); Nav.start(a.route, true); await new Promise(r => setTimeout(r, 2500)); return document.getElementById('navText').textContent + ' | ' + document.getElementById('navDist').textContent; });
  console.log('Nav:', nav);
  await p.screenshot({ path: '/tmp/bus3.png' });
  if (errs.length) console.log('ERR', errs);
  await b.close();
})();
