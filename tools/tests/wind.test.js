// Wind und Schneeverfrachtung (ohne Browser): Leerichtung, Schwellen, nie harmloser, nie über der Stufe im Bericht. Aufruf: node tools/tests/wind.test.js
process.env.TZ = 'Europe/Vienna';
const fs = require('fs'), vm = require('vm'), path = require('path');
const app = f => fs.readFileSync(path.join(__dirname, '../../app', f), 'utf8');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const NOW = Date.UTC(2026, 11, 27, 9);
class D extends Date { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return NOW; } }
const ctx = vm.createContext({ Date: D, URLSearchParams, AbortController, setTimeout, clearTimeout, location: { search: '' }, localStorage: { getItem: () => null, setItem() {} }, document: {}, I18N: { lang: 'de' }, maplibregl: { addProtocol() {} }, console, fetch: async () => { throw 0; } });
vm.runInContext(app('areas.js') + app('terrain.js') + '\nglobalThis.T = SkiTerrain;', ctx);
const T = ctx.T, H = 36e5, time = Array.from({ length: 145 }, (_, i) => NOW / 1000 + (i - 121) * 3600), f = v => time.map(typeof v === 'function' ? v : () => v);
const set = (v, d, s, t = -8) => T.setWind({ time, wind_speed_700hPa: f(v), wind_direction_700hPa: f(d), snowfall: f(s), temperature_2m: f(t) });
const from = NOW - 17 * H, dr = () => T.drift(from), O = 16, W = 48, S = 32, N = 0;
const B = (asp, v = 'considerable', type = 'persistent_weak_layers') => ({ publicationTime: new Date(from).toISOString(), dangerRatings: [{ mainValue: v }], avalancheProblems: [{ problemType: type, aspects: asp }] });
(async () => {
  ok(T.drift(from) === null && !T.effective(B(['N']), 2300, S).blown && await T.loadWind() === false, 'ohne Wetterdaten: Rechnung läuft weiter wie bisher');
  set(50, 270, 0.3); let d = dr();
  ok(d.active && T.ASP_DE[d.from] === 'West' && d.lee(O) === 1 && d.lee(W) === 0 && d.lee(N) < 0.01, 'Westwind: Osthang im Windschatten, Westhang nicht');
  set((t, i) => 40, (t, i) => (i % 2 ? 350 : 10), 0.3); d = dr(); ok(T.ASP_DE[d.from] === 'Nord' && d.lee(S) === 1 && d.lee(N) === 0, 'Wind um 350°/10° gemittelt ergibt Nord');
  set(20, 270, 0.3); ok(!dr().active, 'schwacher Wind: keine Verfrachtung'); set(50, 270, 0); ok(!dr().active, 'kein Neuschnee: keine Verfrachtung'); set(50, 270, 0.3, 2); ok(!dr().active, 'Tauwetter: keine Verfrachtung');
  set(50, 270, 0.3); const n = B(['N']), a = T.effective(n, 2300, O), b = T.effective(n, 2300, W);
  ok(a.blown && a.red === 0 && !b.blown && b.red > 0.8, 'nicht genannter Osthang nach Westwind ohne Abzug, Westhang wie im Bericht');
  ok(!T.effective(n, 1500, O).blown, 'unter 1800 m keine Wirkung');
  // nie harmloser und nie mehr als der volle Wert der Stufe
  let bad = 0; const cases = []; for (const v of ['low', 'moderate', 'considerable', 'high']) for (const as of [['N'], ['N', 'NE', 'E'], ['S', 'W']]) for (const lo of [undefined, 2200]) for (const e of [1700, 1900, 2100, 2300, 2800]) for (let k = 0; k < 64; k += 4) { const x = B(as, v); if (lo) x.avalancheProblems[0].elevation = { lowerBound: lo }; cases.push([x, e, k]); }
  const sc = ([x, e, k]) => T.score(T.effective(x, e, k), 38), full = ([x, e]) => T.score(Object.assign({}, T.effective(x, e, 0), { red: 0, up: 0 }), 38);
  T.setWind({ time: [], wind_speed_700hPa: [], wind_direction_700hPa: [], snowfall: [], temperature_2m: [] }); const base = cases.map(sc);
  for (const w of [0, 45, 135, 270]) { set(60, w, 0.5); cases.forEach((c, i) => { const q = sc(c); if (q < base[i] - 1e-9 || q > Math.max(base[i], full(c)) + 1e-9) bad++; }); }
  ok(!bad, cases.length * 4 + ' Fälle: nie harmloser, nie über der Stufe im Bericht');
  // mehrere Wetterpunkte: jeder Hang nimmt den nächsten
  const hr = (d, sn) => ({ time, wind_speed_700hPa: f(50), wind_direction_700hPa: f(d), snowfall: f(sn), temperature_2m: f(-8), snow_depth: f(2) }), P1 = [10.213, 47.157], P2 = [10.183, 47.257];
  T.setWind([{ c: P1, h: hr(270, 0.1) }, { c: P2, h: hr(180, 0.4) }]);
  ok(T.ASP_DE[T.drift(from, [10.22, 47.15]).from] === 'West' && T.ASP_DE[T.drift(from, [10.18, 47.25]).from] === 'Süd' && T.layer(null, {}, P1).n72 === 7 && T.layer(null, {}, P2).n72 === 29, 'zwei Wetterpunkte: jeder Hang nimmt Wind und Neuschnee vom nächsten');
  { const n = B(['S']), a = T.effective(n, 2300, O, P1), b = T.effective(n, 2300, O, P2); ok(a.blown && !b.blown, 'derselbe Osthang: bei Westwind verweht, am anderen Punkt nicht'); }
  // Neuschnee aus dem Berichtstext (echte Sätze vom 27.12.2026 bis 1.1.2027)
  const S_ = x => { const r = T.snowText({ snowpackStructure: { comment: x } }); return r && [r.cm, r.lo, r.hi].join(); };
  for (const [x, w] of [['In den letzten Tagen fielen verbreitet 50 bis 90 cm Schnee, lokal auch mehr.', '70,50,90'], ['Bis am Freitagmorgen fallen mit starkem bis stürmischem Südwestwind bis zu 20 cm Schnee.', '20,20,20'],
    ['Am Silvestertag fielen etwa 10 cm Neuschnee, weitere 5 cm kommen noch hinzu.', '15,15,15'], ['Oberhalb rund 1000 m fielen lokal bis 15 cm Neuschnee, der vom Wind verfrachtet wurde. Es kommen weitere 5 cm hinzu.', '20,20,20'],
    ['Over the last few days 15 to 25 cm of snow fell.', '20,15,25'], ['Die Schneehöhe beträgt auf 2000 m 120 cm. Schwachschichten liegen 40 cm tief.', null], ['Die Altschneedecke ist störanfällig.', null], ['', null]])
    ok(S_(x) === w, `Bericht „${x.slice(0, 60)}“ → ${w}`);
  ok(T.snowText(null) === null && T.snowText({}) === null, 'Bericht ohne Text: kein Wert');
  { T.setWind(hr(270, 0.1)); const rk = (x, size, pt) => ({ raw: [{ problemType: pt, avalancheSize: size }], b: { snowpackStructure: { comment: x } } }), N9 = 'In den letzten Tagen fielen 50 bis 90 cm Schnee.';
    const a = T.layer(rk(N9, 3, 'new_snow'), {}), b = T.layer(rk('', 3, 'new_snow'), {}), c = T.layer(rk(N9, 2, 'wind_slab'), {});
    ok(a.cm === 70 && a.rep && b.cm === 10 && !b.rep && c.cm === 50 && c.cut, 'Zahl im Bericht geht vor Wettermodell, Lawinengröße begrenzt'); }
  // Startwert der Gleitschicht und Volumen
  const L = (types, size, s, hs) => { const h = { time, wind_speed_700hPa: f(20), wind_direction_700hPa: f(270), snowfall: f(s), temperature_2m: f(-8) }; if (hs != null) h.snow_depth = f(hs / 100); T.setWind(h); return T.layer(types && { raw: types.map(problemType => ({ problemType, avalancheSize: size })) }, {}); };
  ok(L(['new_snow'], 2, 0.5).cm === 35 && L(['wind_slab'], 3, 0.5).cm === 70, 'Startwert: 36 cm Neuschnee → 35 cm, als Triebschnee das Doppelte');
  ok(L(['persistent_weak_layers'], 2, 0).cm === 45 && L(['persistent_weak_layers'], 3, 1).cm === 70, 'Startwert Altschnee: mindestens 45 cm');
  ok(L(['wind_slab'], 2, 1).cm === 50 && L(['new_snow'], 3, 1, 40).cm === 40, 'Startwert nie dicker als Lawinengröße im Bericht und Schneehöhe erlauben');
  ok(L([], 0, 0).why === 'none' && L(null, 0, 0).why === 'std', 'Startwert ohne Problem / ohne Bericht');
  ok(Math.round(T.slab(20).vol) === 160 && T.slab(20).size === 1 && T.slab(45).size === 2 && T.slab(80).size === 3 && T.slab(170).size === 4, 'Volumen und Größe aus der Schichtdicke');
  console.log(fail ? fail + ' FEHLER' : 'alles ok'); process.exit(fail ? 1 : 0);
})();
