// Gefahr pro Hang im Browser: Karte färben, Hang antippen, Lawine simulieren, Skiroute, Sprachen. Lokal: python3 -m http.server 8765 in app/
// SHOTS=<Ordner> macht Bilder (lädt dafür Geländekacheln über curl)
const { chromium } = require('playwright'), { execFile } = require('child_process');
const OUT = process.env.SHOTS;
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const now = Date.now(), P = (t, lo, asp, sz) => ({ problemType: t, elevation: { lowerBound: lo }, aspects: asp, validTimePeriod: 'all_day', avalancheSize: sz, snowpackStability: 'poor', frequency: 'some' });
const bul = (ids, hi, sz) => ({ bulletinID: ids.join(), publicationTime: new Date(now - 36e5).toISOString(), validTime: { startTime: new Date(now - 72e5).toISOString(), endTime: new Date(now + 72e5).toISOString() }, regions: ids.map(regionID => ({ regionID })),
  dangerRatings: [{ mainValue: 'moderate', elevation: { upperBound: 'treeline' }, validTimePeriod: 'all_day' }, { mainValue: hi, elevation: { lowerBound: 'treeline' }, validTimePeriod: 'all_day' }],
  avalancheProblems: [P('wind_slab', 'treeline', ['N', 'NE', 'E', 'SE', 'NW'], sz), P('persistent_weak_layers', '2200', ['N', 'NE', 'NW'], sz)] });
const B = lvl => ({ bulletins: [bul(['AT-07-07', 'AT-07-10', 'AT-07-11', 'AT-07-01'], lvl, 3), bul(['AT-08-03-01', 'AT-08-03-02', 'AT-08-04', 'AT-08-02'], lvl, 3)] });
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errs = [];
  const open = async (lang, lvl) => {
    const cx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: OUT ? 2 : 1, timezoneId: 'Europe/Vienna', serviceWorkers: 'block' });
    const p = await cx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2')); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(l => { localStorage.setItem('skinavi.lang', l); localStorage.setItem('skinavi.riskMe', '1'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); localStorage.setItem('skinavi.area', 'arlberg'); }, lang);
    await p.route(/^https?:\/\/(?!localhost)/, r => {
      const u = r.request().url();
      if (/CAAMLv6/.test(u)) return r.fulfill({ json: B(lvl), headers: { 'access-control-allow-origin': '*' } });
      if (/open-meteo/.test(u) && /700hPa/.test(u)) { const h0 = Math.floor(now / 36e5) * 3600, time = Array.from({ length: 145 }, (_, i) => h0 + (i - 121) * 3600), f = v => time.map(() => v); const o = { hourly: { time, wind_speed_700hPa: f(62), wind_direction_700hPa: f(180), snowfall: f(0.3), temperature_2m: f(-8), snow_depth: f(1) } }, n = decodeURIComponent(u).match(/latitude=([^&]*)/)[1].split(',').length; return r.fulfill({ json: n > 1 ? Array(n).fill(o) : o, headers: { 'access-control-allow-origin': '*' } }); }
      if (OUT && /elevation-tiles-prod/.test(u)) return execFile('curl', ['-s', '-m', '20', u], { encoding: 'buffer', maxBuffer: 1e7 }, (e, o) => e ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ body: o, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }));
      return r.fulfill({ status: 404, body: '' });
    });
    await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(2500); await p.evaluate(() => { if (!G) map.fire('load'); });
    await p.waitForFunction(() => typeof G !== 'undefined' && G && SkiPOI.all().length, null, { timeout: 40000 });
    await p.evaluate(async () => { set3d(false); hideSheet(); $('splash').classList.add('hidden'); await SkiTerrain.load(); await SkiTerrain.loadHang(); await SkiTerrain.loadAvalanche(); });
    return p;
  };
  const tap = (p, c) => p.evaluate(async c => { showPlace({ name: 'Hang', sub: 'x', icon: '📍', coord: c, hang: true }); for (let i = 0; i < 60 && !($('simOut') && $('simOut').textContent); i++) await new Promise(r => setTimeout(r, 100)); return $('sheetBody').innerText; }, c);
  const VAL = [10.2085, 47.1605]; // Nordseite Valluga
  await Promise.all([(async () => {
    const p = await open('de', 'considerable');
    ok(await p.evaluate(() => SkiTerrain.shown === 'slope' && !SkiTerrain.full), 'Start: Hangneigung zart, Gefahr aus');
    for (const m of ['slope-subtle', 'slope', null]) { const q = await p.evaluate(async ([c, m]) => { if (m) SkiTerrain.overlay(map, m); else SkiTerrain.hideOverlay(map); showPlace({ name: 'Hang', sub: 'x', icon: '📍', coord: c, hang: true }); await new Promise(r => setTimeout(r, 1500)); return { t: $('sheetBody').innerText, n: map.getSource('sim') ? 1 : 0, b: document.querySelectorAll('#simIn').length }; }, [VAL, m]); ok(/Genau hier/.test(q.t) && !q.n && !q.b && !/Auslauf|Warnstufe|Simulieren/i.test(q.t.replace(/Simulation: /, '')), 'Modus ' + (m || 'aus') + ': nur Neigung, keine Simulation'); }
    const r = await p.evaluate(() => { const t0 = performance.now(); SkiTerrain.overlay(map, 'risk'); const ms = performance.now() - t0; legend('risk'); return { ms: Math.round(ms), full: SkiTerrain.full, mem: SkiTerrain.at([10.2085, 47.1605]) }; });
    ok(r.full && r.ms < 4000, 'Karte gefärbt in ' + r.ms + ' ms'); console.log(JSON.stringify(r.mem));
    const s = await tap(p, VAL); console.log(s.replace(/\n+/g, ' | ')); ok(/Lawinengefahr (hoch|sehr hoch)/.test(s) && /Üblicher Auslauf bis etwa/.test(s), 'Hang antippen: Einschätzung + Simulation'); ok(/Schneedecke schwach/.test(s) && /aus Süd, bis 62 km\/h/.test(s) && /Bericht nennt an dieser Hangrichtung Triebschnee/.test(s), 'Schneedecke und Wind angezeigt'); ok(/rutscht ab: 45 cm/.test(s) && /Schneehöhe laut Wettermodell: 100 cm/.test(s) && /Lawinen bis Größe 3/.test(s), 'Startwert der Gleitschicht aus der Schneelage');
    const sl = await p.evaluate(async () => { const o = [], I = $('simIn'); for (const v of [10, 20, 45, 100, 200]) { I.value = v; I.oninput(); await new Promise(r => setTimeout(r, 500)); const x = $('simOut').innerText; o.push([v, +/Volumen etwa ([\d\s.]+) m³/.exec(x)[1].replace(/\D/g, ''), +/Lawinengröße (\d)/.exec(x)[1], +/bis etwa ([\d\s.]+) m/.exec(x)[1].replace(/\D/g, '')]); } const farOff = JSON.stringify(map.getPaintProperty('sim', 'fill-opacity')); $('simFar').click(); await new Promise(r => setTimeout(r, 500)); const farOn = JSON.stringify(map.getPaintProperty('sim', 'fill-opacity')); $('simFar').click(); I.value = 45; I.oninput(); await new Promise(r => setTimeout(r, 500)); return { o, farOff, farOn }; });
    console.log('Regler: ' + JSON.stringify(sl.o)); ok(sl.o.every((x, i, a) => !i || (x[1] > a[i - 1][1] && x[2] >= a[i - 1][2] && x[3] >= a[i - 1][3])), 'Regler: mehr Schnee = mehr Volumen und nie kürzerer Auslauf'); ok(!/0\.42/.test(sl.farOff) && /0\.42/.test(sl.farOn), 'Extremfall nur auf Knopfdruck');
    // eigener Wert bleibt gespeichert (auch an anderen Hängen), ein Tipp setzt auf den Bericht zurück
    const V2 = [10.2105, 47.1612], sv = { ls: await p.evaluate(() => localStorage.getItem('skinavi.simCm')) }; await p.evaluate(() => { $('simIn').value = 85; $('simIn').oninput(); }); await tap(p, V2);
    if (OUT) { await p.evaluate(() => { $('sheet').classList.add('full'); document.querySelector('.simh').scrollIntoView(); }); await p.waitForTimeout(700); await p.screenshot({ path: OUT + '/eigener-wert.png' }); }
    Object.assign(sv, await p.evaluate(async () => { const o = { v: $('simIn').value, t: $('simCm').textContent, vis: $('simOwn').offsetHeight > 0, rep: $('simRep').textContent }; $('simRep').click(); await new Promise(r => setTimeout(r, 300)); return Object.assign(o, { v2: $('simIn').value, gone: $('simOwn').offsetHeight === 0, ls2: localStorage.getItem('skinavi.simCm') }); }));
    const s3 = await tap(p, V2); ok(+sv.ls >= 10 && sv.v === '85' && sv.t === '85 cm' && sv.vis && sv.rep === `Laut Bericht: ${sv.v2} cm` && sv.gone && sv.ls2 === null && s3.includes(sv.v2 + ' cm'), 'eigener Wert gespeichert, zurück auf Bericht ' + JSON.stringify(sv));
    if (OUT) { await p.evaluate(() => { $('sheet').classList.add('full'); $('sheetBody').scrollTop = 430; }); await p.waitForTimeout(700); await p.screenshot({ path: OUT + '/wind.png' }); }
    const sim = await p.evaluate(async c => { const o = []; for (const k of [45, 80, 170]) { const t = performance.now(), r = await SkiTerrain.simulate(c, k); o.push(r && { k, len: r.len, drop: r.drop, n: r.geo.features.length, ang: Math.round(Math.atan(r.drop / r.len) * 57.3), ms: Math.round(performance.now() - t) }); } return o; }, VAL);
    console.log(JSON.stringify(sim)); ok(sim[0].len <= sim[1].len && sim[1].len <= sim[2].len && sim[2].len < 8000, 'größere Lawine läuft weiter');
    if (OUT) { await p.evaluate(c => { hideSheet(); map.jumpTo({ center: c, zoom: 13.4 }); }, VAL); await p.waitForTimeout(6000); await p.screenshot({ path: OUT + '/gefahr.png' });
      await p.evaluate(c => { map.jumpTo({ center: [c[0] + 0.003, c[1] - 0.003], zoom: 13.8 }); showPlace({ name: 'Hang', sub: '47.16050, 10.20850', icon: '📍', coord: c, hang: true }); }, VAL); await p.waitForTimeout(8000); await p.evaluate(() => map.jumpTo({ center: [10.2115, 47.158], zoom: 13.8 })); await p.waitForTimeout(3000); await p.screenshot({ path: OUT + '/simulation.png' }); }
    const st = await p.evaluate(async () => { toBrowse(); const left = map.getSource('sim')._data.features.length; const s = G.segs.find(s => s.diff === 4 && s.name); showPlace({ name: s.name, icon: '⛷️', coord: s.coords[0], seg: s }); await new Promise(r => setTimeout(r, 1500)); return { left, t: $('sheetBody').innerText }; });
    ok(st.left === 0, 'Simulation weg nach Schließen'); console.log(st.t.replace(/\n+/g, ' | ')); ok(/Skiroute: nicht präpariert/.test(st.t) && /Lawinengefahr|eher flach/.test(st.t), 'Skiroute bewertet');
  })(), (async () => {
    const p = await open('de', 'high');
    // Bestätigung: nur beim Antippen von „Gefahr pro Hang“, Häkchen leer, ohne Häkchen kein Einschalten
    const cf = await p.evaluate(async () => { const w = ms => new Promise(r => setTimeout(r, ms)), o = {}; await showAvSheet(); document.querySelector('.segb[data-m="slope"]').click(); await w(800); o.slope = !$('riskChk') && SkiTerrain.shown === 'slope';
      document.querySelector('.segb[data-m="risk"]').click(); await w(200); o.ask = !!$('riskChk') && !$('riskChk').checked && $('riskGo').disabled && SkiTerrain.shown !== 'risk'; $('riskGo').click(); await w(200); o.block = SkiTerrain.shown !== 'risk';
      $('riskNo').click(); await w(500); o.no = SkiTerrain.shown !== 'risk' && !riskOk(); document.querySelector('.segb[data-m="risk"]').click(); await w(200); $('riskChk').click(); $('riskGo').click(); for (let i = 0; i < 60 && SkiTerrain.shown !== 'risk'; i++) await w(100); o.on = SkiTerrain.shown === 'risk';
      document.querySelector('.segb[data-m=""]').click(); await w(200); document.querySelector('.segb[data-m="risk"]').click(); await w(1500); o.again = !$('riskChk') && SkiTerrain.shown === 'risk'; return o; });
    ok(Object.values(cf).every(Boolean), 'Bestätigung vor Gefahr pro Hang ' + JSON.stringify(cf));
    if (OUT) { await p.evaluate(c => { SkiTerrain.overlay(map, 'slope'); legend('slope'); map.jumpTo({ center: c, zoom: 13.4 }); }, VAL); await p.waitForTimeout(6000); await p.screenshot({ path: OUT + '/steigung.png' });
      await p.evaluate(() => { SkiTerrain.overlay(map, 'risk'); legend('risk'); }); await p.waitForTimeout(5000); await p.screenshot({ path: OUT + '/gefahr4.png' }); }
    await p.evaluate(() => SkiTerrain.overlay(map, 'risk')); const s = await tap(p, VAL); ok(/sehr hoch/.test(s), 'Stufe 4 Nordhang: sehr hoch'); ok(s.indexOf('Kein Verlass!') >= 0 && s.indexOf('Kein Verlass!') < s.indexOf('Volumen etwa') && !/so riskant/.test(s), 'Warnung steht vor der Simulation'); await p.evaluate(() => showAvSheet()); await p.waitForTimeout(800); ok(/tippe auf einen Hang/.test(await p.evaluate(() => $('sheetBody').innerText)), 'Lawinenblatt');
    // Straße im Tal nicht als steiler Hang
    ok(await p.evaluate(() => SkiTerrain.risk([10.2645, 47.1290], SkiTerrain.at([10.2645, 47.1290])).cls === 0), 'St. Anton Ort: kein eigener Lawinenhang');
  })(), (async () => {
    for (const l of ['en', 'nl', 'es']) { const p = await open(l, 'considerable'); await p.evaluate(() => { SkiTerrain.overlay(map, 'risk'); legend('risk'); }); let s = await tap(p, VAL) + ' ' + await p.evaluate(() => $('legend').innerText); s += await p.evaluate(async () => { confirmRisk(); await new Promise(r => setTimeout(r, 300)); return $('sheetBody').innerText; }); console.log(l + ': ' + s.replace(/\n+/g, ' | ')); ok(!/[äöüß]|\b(Hang|Lawine|Auslauf|und|nicht|Gefahr)\b/.test(s.replace(/ä?Lawine(gevaar)?/g, l === 'nl' ? '' : '$&')), l + ' vollständig übersetzt'); }
  })()]);
  ok(!errs.length, 'keine Skriptfehler ' + [...new Set(errs)].join(' / '));
  await b.close(); process.exit(fail ? 1 : 0);
})();
