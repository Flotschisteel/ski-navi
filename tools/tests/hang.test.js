// Gefahr pro Hang (ohne Browser): Rechenregeln, Höhen-/Richtungsgrenzen, Tageszeit, Ablauf, Warnregionen, Auslauf. Aufruf: node tools/tests/hang.test.js
process.env.TZ = 'Europe/Vienna';
const fs = require('fs'), vm = require('vm'), path = require('path');
const app = f => fs.readFileSync(path.join(__dirname, '../../app', f), 'utf8');
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
let hour = 10;
class D extends Date { constructor(...a) { a.length ? super(...a) : super(D.now()); } static now() { return new Date(2026, 0, 31, hour, 0).getTime(); } }
const ctx = vm.createContext({ Date: D, URLSearchParams, location: { search: '' }, localStorage: { getItem: () => null, setItem() {} }, document: {}, I18N: { lang: 'de' }, maplibregl: { addProtocol() {} }, console, fetch: async () => { throw 0; } });
vm.runInContext(app('areas.js') + app('terrain.js') + '\nglobalThis.T = SkiTerrain; globalThis.A = AREAS;', ctx);
const { T, A } = ctx, N = 0, S = 32, all = undefined;
const R = (v, lo, hi, per) => ({ mainValue: v, elevation: lo || hi ? { lowerBound: lo, upperBound: hi } : undefined, validTimePeriod: per || 'all_day' });
const P = (t, lo, asp, x) => Object.assign({ problemType: t, elevation: lo ? { lowerBound: lo } : undefined, aspects: asp, validTimePeriod: 'all_day', avalancheSize: 2 }, x);
const cls = (b, ele, dir, deg) => { const e = T.effective(b, ele, dir); return T.clsOf(T.score(e, deg), deg); };
const flat = v => ({ dangerRatings: [R(v)], avalancheProblems: [P('new_snow', null, all)] });
const first = (b, k, ele, dir) => { for (let d = 25; d < 60; d++) if (cls(b, ele || 2300, dir || N, d) >= k) return d; return 99; };
// Ergebnis muss die bekannte Reduktionsmethode treffen: Verzicht ab 40° / 35° / 30° bei Stufe 2 / 3 / 4
ok(first(flat('moderate'), 3) === 40, 'Stufe 2: hoch ab ' + first(flat('moderate'), 3) + '°');
ok(Math.abs(first(flat('considerable'), 3) - 35) <= 1, 'Stufe 3: hoch ab ' + first(flat('considerable'), 3) + '°');
ok(first(flat('high'), 3) === 30, 'Stufe 4: hoch ab ' + first(flat('high'), 3) + '°');
ok(first(flat('low'), 3) === 99 && first(flat('low'), 2) === 40, 'Stufe 1: nie hoch, erhöht ab 40°');
// steiler / höhere Stufe darf nie weniger Gefahr ergeben
let mono = true; for (const [a, b] of [['low', 'moderate'], ['moderate', 'considerable'], ['considerable', 'high'], ['high', 'very_high']]) for (let d = 20; d < 90; d++) { if (cls(flat(b), 2300, N, d) < cls(flat(a), 2300, N, d) || (d >= 21 && cls(flat(b), 2300, N, d) < cls(flat(b), 2300, N, d - 1))) mono = false; }
ok(mono, 'steiler oder höhere Stufe nie harmloser');
// Tirol 31.01.2026 (Verwall): unter der Waldgrenze gering, darüber erheblich, Altschnee NO–N–W–NW–O
const real = { dangerRatings: [R('low', null, 'treeline'), R('considerable', 'treeline')], avalancheProblems: [P('persistent_weak_layers', 'treeline', ['NE', 'N', 'W', 'NW', 'E'])] };
ok(cls(real, 2300, N, 36) === 3 && cls(real, 2300, S, 36) === 2, 'Nord hoch, Süd eine Klasse weniger');
ok(cls(real, 2300, S, 40) >= 2, 'Süd 40° nicht harmlos');
ok(cls(real, 1500, N, 36) === 1, 'tief unten: Stufe 1 gilt, kein doppelter Abzug');
const e = [1700, 1800, 1890, 1900].map(h => T.effective(real, h, N).lvl);
ok(e[0] === 1 && e[1] > 1.9 && e[2] > e[1] && e[3] === 3, 'Übergang an der Höhengrenze weich: ' + e.map(x => x.toFixed(1)).join(' '));
ok(T.effective(real, 2300, 20).share > 0 && T.effective(real, 2300, 20).share < 1, 'Rand der Hangrichtung weich');
// Problem höher als die Stufengrenze: darunter höchstens eine Stufe weniger
const hi = { dangerRatings: [R('moderate')], avalancheProblems: [P('wind_slab', 2200, ['N'])] };
ok(T.effective(hi, 1500, N).red === 1 && T.effective(hi, 2300, N).red === 0, 'unterhalb des Problems eine Stufe Abzug');
ok(T.effective({ dangerRatings: [R('high')], avalancheProblems: [P('wind_slab', 2200, ['N'])] }, 1500, S).red === 1, 'ab Stufe 4 höchstens eine Stufe Abzug');
ok(T.effective({ dangerRatings: [R('moderate')] }, 2300, S).red === 0, 'kein Problem genannt: kein Abzug');
const gl = { dangerRatings: [R('considerable')], avalancheProblems: [P('gliding_snow', null, ['S']), P('wind_slab', null, ['N'])] };
ok(cls(gl, 2300, S, 36) < cls(gl, 2300, N, 36), 'Gleitschnee neben Triebschnee zählt nicht als Auslöse-Zone');
const sbg = { dangerRatings: [R('considerable')], avalancheProblems: [P('persistent_weak_layers', 2000, ['N', 'NE', 'E', 'NW', 'W']), { problemType: 'gliding_snow', elevation: { upperBound: 2000 }, validTimePeriod: 'all_day' }] };
ok(cls(sbg, 1500, S, 38) >= 2, 'Salzburg 27.12.2026: Stufe 3 überall, Südhang unten nicht harmlos');
// Tagesverlauf
const day = { dangerRatings: [R('low', null, null, 'earlier'), R('considerable', null, null, 'later')], avalancheProblems: [P('wet_snow', null, all, { validTimePeriod: 'later' })] };
hour = 9; const am = T.effective(day, 2000, S).lvl; hour = 14; const pm = T.effective(day, 2000, S).lvl; ok(am === 1 && pm === 3, 'Vormittag Stufe 1, Nachmittag Stufe 3');
ok(!T.isStale({ validTime: { startTime: '2026-01-30T16:00:00Z', endTime: '2026-01-31T16:00:00Z' } }) && T.isStale({ validTime: { startTime: '2026-01-29T16:00:00Z', endTime: '2026-01-30T16:00:00Z' } }), 'abgelaufener Bericht erkannt');
// Warnregionen (Grenzen: EAWS)
const reg = (k, c) => A[k].av.region(c);
for (const [n, c, r] of [['St. Anton', [10.2645, 47.129], 'AT-07-07'], ['Rendl', [10.27, 47.11], 'AT-07-10'], ['Lech', [10.142, 47.2095], 'AT-08-03-02'], ['Trittkopf', [10.18, 47.163], 'AT-08-03-01'], ['Warth', [10.183, 47.2575], 'AT-08-03-02'], ['Schröcken', [10.092, 47.262], 'AT-08-02'], ['Albona', [10.16, 47.125], 'AT-08-04']]) ok(reg('arlberg', c) === r, n + ' → ' + reg('arlberg', c));
for (const k in A) { const v = A[k].av, w = new Set(v.grid.map(z => z.length)); let bad = 0; const b = A[k].box; for (let x = b[0] - 0.02; x < b[2] + 0.05; x += 0.01) for (let y = b[1] - 0.03; y < b[3] + 0.02; y += 0.01) if (!v.names[v.region([x, y])]) bad++; ok(w.size === 1 && !bad, k + ': jede Stelle hat eine benannte Warnregion'); }
console.log(fail ? fail + ' FEHLER' : 'alles ok'); process.exit(fail ? 1 : 0);
