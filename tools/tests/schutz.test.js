// Wald und Lawinenverbauung (v97): dieselben Hänge einmal mit, einmal ohne hang-schutz.png rechnen. Lokal: python3 -m http.server 8765 in app/
const { chromium } = require('playwright'); const N = +process.env.N || 500;
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const now = Date.now(), bul = (ids, lvl) => ({ bulletinID: ids.join() + lvl, publicationTime: new Date(now - 36e5).toISOString(), validTime: { startTime: new Date(now - 72e5).toISOString(), endTime: new Date(now + 72e5).toISOString() }, regions: ids.map(regionID => ({ regionID })), dangerRatings: [{ mainValue: lvl, validTimePeriod: 'all_day' }], avalancheProblems: [{ problemType: 'new_snow', validTimePeriod: 'all_day', avalancheSize: 3 }] });
(async () => {
  const b = await chromium.launch(), errs = [];
  const run = async (area, mit, lvl) => {
    const p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(a => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.terms', '1'); localStorage.setItem('skinavi.riskMe', '1'); localStorage.setItem('skinavi.area', a); }, area);
    await p.route(/^https?:\/\/(?!localhost)/, r => /CAAMLv6/.test(r.request().url()) ? r.fulfill({ json: { bulletins: [bul(['AT-07-07', 'AT-07-10', 'AT-07-11', 'AT-07-01', 'AT-08-03-01', 'AT-08-03-02', 'AT-08-04', 'AT-08-02'], lvl)] }, headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ status: 404, body: '' }));
    if (!mit) await p.route(/-schutz\.png/, r => r.fulfill({ status: 404, body: '' }));
    await p.goto('http://localhost:8765/index.html', { timeout: 90000 }); await p.waitForTimeout(800);
    return p.evaluate(async n => {
      await SkiTerrain.loadHang(); await SkiTerrain.loadAvalanche().catch(() => {}); let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, B = AREA.box, o = [];
      for (let i = 0; o.length < n && i < n * 80; i++) { const c = [B[0] + rnd() * (B[2] - B[0]), B[1] + rnd() * (B[3] - B[1])], t = SkiTerrain.at(c); if (!t || t.steep < 32 || t.slope < 28) continue;
        const k = SkiTerrain.risk(c, t), r = await SkiTerrain.simulate(c, 60); o.push({ c, prot: t.prot, cls: k && k.cls, less: k && k.less, from: k && k.from ? k.from.cls : 0, len: r && r.len, lenT: r && r.lenT, wood: r && r.wood, n: r && r.geo.features.length }); }
      return o; }, N);
  };
  const med = z => z.sort((x, y) => x - y)[z.length >> 1];
  await Promise.all([['arlberg', 'considerable'], ['arlberg', 'high'], ['flachau', 'considerable']].map(async ([area, lvl]) => {
    const [m, o] = await Promise.all([run(area, true, lvl), run(area, false, lvl)]), T = `${area} ${lvl}: `; ok(m.length === o.length && m.every((x, i) => x.c[0] === o[i].c[0]), T + m.length + ' gleiche Hänge');
    const w = m.map((x, i) => [x, o[i]]).filter(([x]) => x.len), wald = w.filter(([x]) => x.wood >= 0.5), frei = w.filter(([x, y]) => !x.prot && x.wood === 0);
    ok(o.every(x => !x.prot && !x.wood), T + 'ohne Datei: rechnet wie bisher weiter');
    console.log(`     geschützt: Wald ${m.filter(x => x.prot === 1).length}, Verbauung ${m.filter(x => x.prot === 2).length} · Bahn im Wald ${wald.length}: üblich im Mittel ${med(wald.map(x => x[1].lenT))} → ${med(wald.map(x => x[0].lenT))} m, weit ${med(wald.map(x => x[1].len))} → ${med(wald.map(x => x[0].len))} m`);
    const lang = w.filter(([x, y]) => x.lenT > y.lenT + 60 || x.len > y.len + 60); ok(lang.length <= w.length * 0.01, T + `Schutz verlängert die Bahn nicht (${lang.length} von ${w.length} mehr als 60 m)`); if (lang[0]) console.log('     ' + JSON.stringify(lang[0]));
    ok(wald.length > 5 && med(wald.map(([x, y]) => x.lenT / y.lenT)) < 0.95, T + 'im Wald kürzer');
    if (area === 'arlberg') { const c = m.map((x, i) => [x, o[i]]).filter(([x]) => x.cls != null); ok(c.length > 100, T + 'Gefahr gerechnet');
      ok(c.every(([x, y]) => x.cls <= y.cls && x.cls >= y.cls - 1 && (y.cls < 1 || x.cls >= 1) && (x.prot || x.cls === y.cls)), T + 'höchstens eine Klasse weniger, nie „gering“, ohne Schutz unverändert');
      if (lvl === 'high') ok(c.every(([x, y]) => y.cls < 2 || x.cls >= 2), T + 'ab Stufe 4 mindestens „erhöht“'); ok(c.some(([x]) => x.less && x.prot === 1) && c.some(([x]) => x.less && x.prot === 2), T + 'Wald und Verbauung kommen beide vor'); }
  }));
  ok(!errs.length, 'keine JS-Fehler ' + errs.slice(0, 3)); await b.close(); process.exit(fail ? 1 : 0);
})();
