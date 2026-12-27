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
  console.log(fail ? fail + ' FEHLER' : 'alles ok'); process.exit(fail ? 1 : 0);
})();
