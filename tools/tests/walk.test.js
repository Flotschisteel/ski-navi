// Regressionstest Fußwege: in allen Orten darf der Weg zum ersten Lift nicht über Pisten-/Verbindungslinien
// durch den Ort gehen, und jeder Fußweg ab 45 m muss auf einem (hier simulierten) echten Gehweg liegen.
// Start: python3 -m http.server 8765 (im Ordner app), dann: node tools/tests/walk.test.js
const { chromium } = require('playwright');
const ORTE = {
  'St. Anton': [10.2695, 47.1291], 'St. Christoph': [10.2134, 47.1280], 'Stuben': [10.1568, 47.1352], 'Zürs': [10.1690, 47.1700],
  'Lech': [10.1415, 47.2085], 'Oberlech': [10.1376, 47.2184], 'Warth': [10.1830, 47.2550], 'Schröcken': [10.0930, 47.2580]
};
const ZIELE = { 'Ulmer Hütte': [10.209241, 47.147059], 'Rüfikopf': [10.16627, 47.20226] };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 375, height: 812 }, serviceWorkers: 'block' }); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '1'));
  let osrm = 0;
  await p.route(/routing\.openstreetmap\.de/, r => { // Gehweg-Router simulieren: Weg mit Knick (wie Straße)
    osrm++;
    const m = /foot\/([\d.]+),([\d.]+);([\d.]+),([\d.]+)/.exec(r.request().url()); const [x1, y1, x2, y2] = m.slice(1).map(Number);
    const c = [[x1, y1], [x1 + (x2 - x1) * 0.5 + 0.0004, y1 + (y2 - y1) * 0.5], [x2, y2]];
    const d = Math.hypot((x2 - x1) * 75000, (y2 - y1) * 111000) * 1.25;
    r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ routes: [{ distance: d, geometry: { coordinates: c }, legs: [{ steps: [] }] }] }) });
  });
  await p.route(/^https?:\/\/(?!localhost)(?!routing\.openstreetmap)/, r => r.fulfill({ status: 404, body: '' }));
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  let fail = 0;
  for (const [ort, c] of Object.entries(ORTE)) for (const [ziel, g] of Object.entries(ZIELE)) {
    const r = await p.evaluate(async ([c, g, ziel]) => {
      me = c; state.mode = 'dir'; state.from = null; state.to = { name: ziel, coord: g }; computeRoute();
      // Route kommt in mehreren Schritten, Gehwege höchstens einer pro Sekunde: bis zu 12 s warten
      for (let i = 0; i < 120; i++) { await new Promise(r => setTimeout(r, 100)); const x = state.alts[state.sel]; if (i > 8 && x && x.route.edges.every(e => e.kind !== 'walk' || e.len < 45 || e.real)) break; }
      const R = state.alts[state.sel].route, E = R.edges;
      const firstLift = E.findIndex(e => e.kind === 'lift');
      const before = firstLift < 0 ? [] : E.slice(0, firstLift);
      const dist = before.reduce((s, e) => s + (e.len || 0), 0);
      const villagePiste = dist < 700 && before.some(e => e.kind === 'piste' || e.kind === 'connection');
      const straight = E.filter(e => e.kind === 'walk' && e.len >= 45 && !e.real).map(e => Math.round(e.len));
      return { villagePiste, straight, steps: R.steps.slice(0, 2).map(s => s.label + ' ' + Math.round(s.len) + ' m') };
    }, [c, g, ziel]);
    const ok = !r.villagePiste && !r.straight.length;
    if (!ok) fail++;
    console.log((ok ? 'OK  ' : 'FAIL') + ` ${ort} → ${ziel}: ${r.steps.join(' → ')}${r.villagePiste ? ' | Piste im Ort vor dem Lift' : ''}${r.straight.length ? ' | Luftlinie: ' + r.straight.join(', ') + ' m' : ''}`);
  }
  console.log(fail ? `${fail} Fehler` : 'Alle Fußwege ok', `(Gehweg-Anfragen: ${osrm})`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
