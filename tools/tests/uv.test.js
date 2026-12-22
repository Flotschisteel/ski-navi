// UV-Zeile im Wetter (ohne Browser): Tageszeiten, Stufen, fehlende Werte. Aufruf: node tools/tests/uv.test.js
process.env.TZ = 'Europe/Vienna';
const fs = require('fs'), vm = require('vm'), path = require('path');
const src = ['areas.js', 'weather.js'].map(f => path.join(__dirname, '../../app', f)).filter(fs.existsSync).map(f => fs.readFileSync(f, 'utf8')).join('\n');
const DAY = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'];
// Stundenwert gilt für die Stunde davor: höchster Wert bei 12:00 = 11–12 Uhr
async function run(hour, max, noUv) {
  const now = new Date(2026, 11, 22, hour, 20).getTime();
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } }
  const time = DAY.flatMap(d => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`)), z = () => time.map(() => 0);
  const hourly = { time }; for (const k of ['temperature_2m', 'apparent_temperature', 'weather_code', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m', 'snowfall', 'precipitation_probability', 'cloud_cover', 'visibility', 'freezing_level_height', 'snow_depth', 'is_day']) hourly[k] = z();
  const daily = { time: DAY }; for (const k of ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'snowfall_sum', 'wind_gusts_10m_max', 'sunshine_duration']) daily[k] = DAY.map(() => 0);
  daily.sunrise = daily.sunset = DAY.map(d => d + 'T08:00');
  if (!noUv) { hourly.uv_index = time.map(t => Math.max(0, max * (1 - Math.abs(+t.slice(11, 13) - 12) / 4))); daily.uv_index_max = DAY.map((d, i) => i === 4 ? 1.2 : max); }
  const d = { hourly, daily, current: { temperature_2m: 0, apparent_temperature: 0, weather_code: 0, wind_speed_10m: 0, wind_gusts_10m: 0, wind_direction_10m: 0, visibility: 20000, is_day: 1 } };
  const c = vm.createContext({ Date: D, URLSearchParams, localStorage: { getItem: () => null, setItem() {} }, I18N: { lang: 'de' }, location: { search: '' }, document: {}, navigator: {}, console, fetch: async () => ({ json: async () => [d, d, d, d] }) });
  vm.runInContext(src + '\nglobalThis.W = SkiWeather;', c);
  await c.W.load();
  const m = c.W.html().match(/<div class="wuv">[\s\S]*?<\/div><\/div><\/div>/);
  return m ? m[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
}
(async () => {
  const T = [
    ['morgens', [9, 4.2], /^UV 4 · mäßig UV-Index Höchstwert 11–12 Uhr · jetzt 2 Sonnencreme/],
    ['am Höchstwert', [11, 4.2], /^UV 4 · mäßig UV-Index jetzt am stärksten Sonnencreme/],
    ['abends → morgen', [18, 4.2], /^UV 1 · niedrig UV-Index Höchstwert morgen Höhe/],
    ['kurz vor Mitternacht', [23, 4.2], /^UV 1 · niedrig UV-Index Höchstwert morgen/],
    ['nach Mitternacht', [0, 4.2], /^UV 4 · mäßig UV-Index Höchstwert 11–12 Uhr · jetzt 0/],
    ['2,4 → 2 niedrig', [9, 2.4], /^UV 2 · niedrig .*Uhr · jetzt 1 Höhe/],
    ['hoch', [9, 6.6], /^UV 7 · hoch/], ['sehr hoch', [9, 8], /^UV 8 · sehr hoch/], ['extrem', [9, 11], /^UV 11 · extrem/],
    ['keine UV-Daten', [9, 4, true], /^$/]
  ];
  let bad = 0;
  for (const [n, a, re] of T) { const s = await run(...a), ok = re.test(s); if (!ok) bad++; console.log(ok ? 'OK  ' : 'FAIL', n, '|', s); }
  process.exit(bad ? 1 : 0);
})();
