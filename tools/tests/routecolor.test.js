// Routenlinie: eigene Farbe, die sich von Pisten- und Busfarben abhebt (Flo 23.12.: „wenn sie blau ist, sieht man die nicht so gut“)
const { chromium } = require('playwright');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Vienna', serviceWorkers: 'block' })).newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (/line-color|line-width|expression/i.test(m.text())) errs.push(m.text()); });
  await p.addInitScript(() => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.terms', '2'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); });
  await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(2500); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G && BUS.ready() && map.getLayer('route'), null, { timeout: 60000 });
  const r = await p.evaluate(() => {
    const at = n => SkiSearch.searchLocal(INDEX, n, 1)[0]; state.from = at('Lech'); state.to = at('Ulmer Hütte'); computeRoute();
    const all = state.alts.flatMap(a => routeFeatures(a.route.edges).features.map(f => f.properties)), col = f => [...new Set(all.filter(f).map(x => x.color))].join();
    return { layers: ['route', 'route-casing', 'route-walk'].map(l => !!map.getLayer(l)), piste: col(x => !x.walk && !x.lift && !x.bus), bus: col(x => x.bus), line: ROUTE_COL.line, BUS_COL, COLORS, zoom: map.getPaintProperty('route', 'line-width') };
  });
  ok(r.layers.every(Boolean), 'Ebenen angelegt'); ok(r.piste === r.line && ![...r.COLORS, r.BUS_COL].includes(r.line), 'Pisten der Route einheitlich in Routenfarbe ' + r.piste);
  ok(!r.bus || r.bus === r.BUS_COL, 'Busabschnitt innen lila'); ok(!errs.length, 'keine Fehler ' + errs.slice(0, 3).join(' | '));
  await b.close(); console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
})();
