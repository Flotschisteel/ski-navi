// Rückblick Dezember 2026: Gefahr pro Hang mit den echten Lageberichten (Tirol/Vorarlberg) und dem Lawinenabgang Seekopf (Zürs, 12.12.2026).
// Berichte abgelesen aus avalanche.report/bulletins/<Tag> und static.at-08.lawinen-warnung.eu/bulletins/<Tag>. Lokal: python3 -m http.server 8765 in app/
const { chromium } = require('playwright');
const OUT = process.env.SHOTS; let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const ALL = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], NO = ['N', 'NE', 'E', 'NW', 'W'], SO = ['E', 'SE', 'S', 'SW', 'W'], T = 'treeline';
const p = (problemType, lo, aspects, avalancheSize, hi) => ({ problemType, elevation: { ...(lo ? { lowerBound: String(lo) } : {}), ...(hi ? { upperBound: String(hi) } : {}) }, aspects, avalancheSize, validTimePeriod: 'all_day' });
const PWL = 'persistent_weak_layers', WS = 'wind_slab', NS = 'new_snow', GL = 'gliding_snow', WET = 'wet_snow';
const r = (lo, hi, at) => at ? [{ mainValue: lo, elevation: { upperBound: String(at) }, validTimePeriod: 'all_day' }, { mainValue: hi, elevation: { lowerBound: String(at) }, validTimePeriod: 'all_day' }] : [{ mainValue: lo, validTimePeriod: 'all_day' }];
const L = 'low', M = 'moderate', C = 'considerable', H = 'high';
const W4 = [r(C, H, T), [p(PWL, T, NO, 3), p(NS, T, ALL, 2)]];
const TI = { // Lechtaler Alpen West (07) und Verwall Mitte (10); am 27. verschieden
  '02': [r(L, M, 2400), [p(PWL, 2400, NO, 2, 2900)]], '05': [r(L, M, 2400), [p(PWL, 2400, NO, 2, 2900)]], '08': [r(L, M, 2400), [p(PWL, 2400, NO, 2, 2900), p(WS, 2400, NO, 2)]],
  10: [r(C, H, T), [p(PWL, T, NO, 2), p(NS, T, ALL, 2)]], 11: W4, 12: W4,
  14: [r(M, C, 1800), [p(PWL, 1800, NO, 2), p(WS, 1800, ['N', 'NE', 'E', 'SE', 'NW'], 2)]], 17: [r(M, C, 1800), [p(PWL, 1800, NO, 2), p(GL, null, SO, 2, 2400)]],
  20: [r(M), [p(PWL, 2000, NO, 2), p(GL, null, ALL, 2, 2400)]], 23: [r(L, M, 2000), [p(PWL, 2000, NO, 2)]],
  25: [r(C, H, 1800), [p(NS, 1800, ALL, 3), p(PWL, 2000, NO, 3), p(WET, null, ALL, 2, 1800)]], 26: [r(C, H, 2000), [p(NS, 2000, ALL, 3), p(PWL, 2000, NO, 3), p(GL, null, SO, 3, 2400)]],
  27: [r(M), [p(PWL, 2200, NO, 3), p(GL, null, SO, 2, 2400)]] };
const TI10 = { 27: [r(M, C, 2200), [p(PWL, 2200, NO, 3), p(GL, null, SO, 2, 2400)]] };
const VO = { '05': [r(L, M, 2400), [p(PWL, 2400, NO, 2)]], 12: [r(C, H, T), [p(PWL, T, NO, 3), p(NS, 1400, ALL, 2)]], 17: [r(M, C, 2000), [p(PWL, 2000, NO, 2), p(GL, null, SO, 2, 2200)]],
  20: [r(M), [p(PWL, 2000, NO, 2), p(GL, null, ['N'], 2, 2200)]], 25: [r(M, C, T), [p(WS, T, ALL, 2), p(PWL, 2000, NO, 2), p(GL, null, ALL, 2)]], 27: [r(M, C, 2000), [p(WS, 2000, ALL, 3), p(PWL, 2000, NO, 3), p(GL, null, ALL, 2)]] };
const bul = (d, ids, [dangerRatings, avalancheProblems]) => ({ bulletinID: d + ids[0], validTime: { startTime: new Date(Date.UTC(2026, 11, +d - 1, 16)).toISOString(), endTime: new Date(Date.UTC(2026, 11, +d, 16)).toISOString() }, regions: ids.map(regionID => ({ regionID })), publicationTime: new Date(Date.UTC(2026, 11, +d - 1, 16)).toISOString(), dangerRatings, avalancheProblems });
// Wind im Dezember 2026 (NOAA GFS) in der Form, wie ihn Open-Meteo liefert: 6-h-Werte auf Stunden verteilt, 1 mm = 0,7 cm Schnee
const WD = require('./wind-2026-12.json').zeilen, WH = { time: [], wind_speed_700hPa: [], wind_direction_700hPa: [], snowfall: [], temperature_2m: [] };
for (const [t, v, dd, mm, T8] of WD) for (let k = 0; k < 6; k++) { WH.time.push(t + k * 3600); WH.wind_speed_700hPa.push(v); WH.wind_direction_700hPa.push(dd); WH.snowfall.push(mm * 0.7 / 6); WH.temperature_2m.push(T8 - 2.5); }
const day = d => ({ 7: { bulletins: [bul(d, ['AT-07-07', 'AT-07-01'], TI[d]), bul(d, ['AT-07-10', 'AT-07-11'], TI10[d] || TI[d])] }, 8: { bulletins: VO[d] ? [bul(d, ['AT-08-03-01', 'AT-08-03-02', 'AT-08-04', 'AT-08-02'], VO[d])] : [] } });
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const one = async d => {
    const cx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: OUT ? 2 : 1, timezoneId: 'Europe/Vienna', serviceWorkers: 'block' }), g = await cx.newPage(), D = day(d); await g.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
    await g.clock.setFixedTime(new Date(`2026-12-${d}T09:30:00+01:00`));
    await g.addInitScript(() => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.riskMe', '1'); localStorage.setItem('skinavi.beta1', '1'); localStorage.setItem('skinavi.share', '0'); localStorage.setItem('skinavi.area', 'arlberg'); });
    await g.route(/^https?:\/\/(?!localhost)/, q => { const u = q.request().url(), h = { 'access-control-allow-origin': '*' };
      if (/latest\/AT-07/.test(u)) return q.fulfill({ json: D[7], headers: h }); if (/latest\/AT-08/.test(u)) return q.fulfill({ json: D[8], headers: h });
      if (OUT && /elevation-tiles-prod/.test(u)) return require('child_process').execFile('curl', ['-s', '-m', '20', u], { encoding: 'buffer', maxBuffer: 1e7 }, (e, o) => q.fulfill(e ? { status: 404, body: '' } : { body: o, contentType: 'image/png', headers: h }));
      return q.fulfill({ status: 404, body: '' }); });
    await g.goto('http://localhost:8765/index.html'); await g.waitForTimeout(1500); await g.evaluate(() => { if (!G) map.fire('load'); });
    await g.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 40000 });
    const res = await g.evaluate(async WH => {
      set3d(false); hideSheet(); $('splash').classList.add('hidden'); await SkiTerrain.loadHang(); await SkiTerrain.loadAvalanche();
      const box = AREA.box, st = {}; // Raster ~60 m: Anteil je Klasse, getrennt nach Bundesland
      for (let x = box[0]; x < box[2]; x += 0.0008) for (let y = box[1]; y < box[3]; y += 0.00054) { const c = [x, y], id = SkiTerrain.regionOf(c), k = id.slice(0, 5); const t = SkiTerrain.at(c); if (!t || !SkiTerrain.bulletinFor(c)) continue; const z = SkiTerrain.risk(c, t); if (!z) continue; const s = st[k] = st[k] || { n: 0, c: [0, 0, 0, 0, 0], a: 0 }; s.n++; s.c[z.cls]++; if (z.from && z.cls < 2) s.a++; }
      const S = {}; for (const k in st) S[k] = st[k].c.map(v => Math.round(v / st[k].n * 100)).concat(Math.round(st[k].a / st[k].n * 100));
      const q0 = []; const pts = []; for (let x = box[0]; x < box[2]; x += 0.0016) for (let y = box[1]; y < box[3]; y += 0.00108) { const c = [x, y], t = SkiTerrain.at(c); if (t && t.steep >= 30 && t.ele > 1800) pts.push([c, t]); }
      for (const [c, t] of pts) { const z = SkiTerrain.risk(c, t); q0.push(z ? z.cls : -1); } SkiTerrain.setWind(WH); let up = 0, down = 0; pts.forEach(([c, t], i) => { const z = SkiTerrain.risk(c, t), k = z ? z.cls : -1; if (k > q0[i]) up++; if (k < q0[i]) down++; });
      const w48 = SkiTerrain.drift(Date.now() - 48 * 36e5), W = w48 && { akt: w48.active, aus: SkiTerrain.ASP_DE[w48.from], max: Math.round(w48.max), cm: Math.round(w48.snow), lee: ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'].filter((_, i) => w48.lee(i * 8) >= 0.6).join() }; const wz = { up: Math.round(up / pts.length * 1000) / 10, down, W };
      return { S, wz, lvl: $('btnAv').textContent };
    }, WH);
    return { d, g, ...res };
  };
  console.log('Tag | Tirol: unauffällig/mittel/erhöht/hoch/sehr hoch/Auslauf % | Vorarlberg');
  const days = Object.keys(TI).sort(), out = {}, WZ = {};
  for (let i = 0; i < days.length; i += 4) await Promise.all(days.slice(i, i + 4).map(async d => { const z = await one(d); out[d] = z.S; WZ[d] = z.wz; if (d !== '12' && d !== '27') await z.g.context().close(); else out['p' + d] = z.g; }));
  for (const d of days) console.log(d + '.12. | ' + (out[d]['AT-07'] || []).join('/') + ' | ' + (out[d]['AT-08'] || []).join('/'));
  console.log('Wind 48 h (GFS) und Wirkung seit Bericht:'); for (const d of days) console.log(d + '.12. ' + JSON.stringify(WZ[d]));
  ok(days.every(d => !WZ[d].down), 'Wind macht nie einen Hang harmloser');
  const hoch = (d, k) => out[d][k][3] + out[d][k][4];
  ok(hoch('05', 'AT-07') < hoch('14', 'AT-07') && hoch('14', 'AT-07') < hoch('12', 'AT-07'), 'ruhige Tage < Stufe 3 < Stufe 4');
  ok(hoch('27', 'AT-07') < hoch('26', 'AT-07'), 'heute weniger als gestern (Tirol 4 → 2/3)');
  // Seekopf, Zürs, 12.12.2026 9:30, Stufe 4: Schneebrett ~400 m lang, bis 80 m breit, lief auf die blaue Piste 157
  const g = out.p12, q = await g.evaluate(async () => {
    const top = [10.1427, 47.1754], P = G.segs.filter(s => /\b157\b/.test(s.ref || '')), dense = []; for (const s of P) for (let i = 1; i < s.coords.length; i++) for (let k = 0; k < 4; k++) dense.push([0, 1].map(j => s.coords[i - 1][j] + (s.coords[i][j] - s.coords[i - 1][j]) * k / 4));
    const o = []; for (let x = -0.004; x <= 0.012; x += 0.0006) for (let y = -0.004; y <= 0.004; y += 0.0004) { const c = [top[0] + x, top[1] + y], t = SkiTerrain.at(c); if (!t || t.steep < 30 || t.slope < 28) continue; const z = SkiTerrain.risk(c, t), e = { c: c.map(v => +v.toFixed(5)), s: t.slope, st: t.steep, asp: t.asp, ele: t.ele, cls: z.cls, def: z.eff.size }; for (const k of [2, 3, 4]) { const r = await SkiTerrain.simulate(c, { 2: 45, 3: 80, 4: 170 }[k]); if (r) e[k] = [r.len, r.drop, dense.some(r.hits) ? 1 : 0, r.lenT]; /* weitester Auslauf, dazu üblicher */ } o.push(e); }
    return o;
  });
  const n = q.length, h = k => q.filter(e => e[k] && e[k][2]);
  console.log(`Seekopf: ${n} Steilstellen, hoch/sehr hoch ${q.filter(e => e.cls >= 3).length}; weitester Auslauf erreicht Piste 157: 45 cm ${h(2).length}, 80 cm ${h(3).length}, 170 cm ${h(4).length}`);
  const like = h(3).concat(h(2)).filter(e => [2, 3].some(k => e[k] && e[k][2] && Math.abs(e[k][0] - 400) <= 100)); console.log('ähnlich wie echt (300–500 m, trifft 157): ' + like.length); like.slice(0, 6).forEach(e => console.log(JSON.stringify(e)));
  ok(q.filter(e => e.cls >= 3).length / n > 0.9, 'Hänge am Seekopf an dem Tag hoch/sehr hoch'); ok(like.length > 0, 'Simulation trifft Piste 157 mit ähnlicher Länge');
  // weitere Unglücke mit veröffentlichter Neigung (Gelände außerhalb der App, nur Rechenregel)
  const ev = await g.evaluate(W4 => { const C = (b, ele, dir, s) => { const T = SkiTerrain, e = T.effective(b, ele, dir); return T.clsOf(T.score(e, s), s); }; const b4 = { dangerRatings: W4[0], avalancheProblems: W4[1] }, b3 = { dangerRatings: [{ mainValue: 'moderate', elevation: { upperBound: 'treeline' } }, { mainValue: 'considerable', elevation: { lowerBound: 'treeline' } }], avalancheProblems: W4[1] };
    const w = (b, e, s) => Math.min(...[0, 8, 16, 24, 32, 40, 48, 56].map(d => C(b, e, d, s))); return { 'Ischgl 11.12. (40°, 2180 m, Stufe 4)': w(b4, 2180, 40), 'Ischgl Palinkopf 12.12. (35° West, Stufe 4)': C(b4, 2400, 48, 35), 'Hochzillertal 12.12. (45°, 1970 m, Stufe 3)': w(b3, 1970, 45) }; }, W4);
  for (const k in ev) ok(ev[k] >= 3, k + ' → ' + ['–', 'mittel', 'erhöht', 'hoch', 'sehr hoch'][ev[k]]);
  if (OUT) { const pick = like.sort((a, b) => Math.abs((a[3][2] ? a[3][0] : a[2][0]) - 400) - Math.abs((b[3][2] ? b[3][0] : b[2][0]) - 400))[0];
    if (pick) { await g.evaluate(p => { SkiTerrain.overlay(map, 'risk'); legend('risk'); map.jumpTo({ center: [p.c[0] + 0.002, p.c[1] - 0.003], zoom: 14.6 }); showPlace({ name: 'Seekopf, 12.12.2026', sub: 'Nachgerechnet', icon: '📍', coord: p.c, hang: true }); }, pick); await g.waitForTimeout(5000); await g.evaluate(p => map.jumpTo({ center: [p.c[0] + 0.002, p.c[1] - 0.003], zoom: 14.6 }), pick); await g.waitForTimeout(4000); await g.screenshot({ path: OUT + '/seekopf.png' }); }
    await out.p27.evaluate(() => { SkiTerrain.overlay(map, 'risk'); legend('risk'); map.jumpTo({ center: [10.215, 47.15], zoom: 12.3 }); }); await out.p27.waitForTimeout(5000); await out.p27.screenshot({ path: OUT + '/heute.png' }); }
  await b.close(); process.exit(fail ? 1 : 0);
})();
