// Wetter-Test: Open-Meteo gemockt (synthetische Werte), Wetterblatt + Wetterkarte + Zeitregler rendern, Screenshots
const { chromium } = require('playwright');
// Aufruf: node weather.test.js [sprache] [uv-max] [stunde]   (Stunde = Uhrzeit in Wien, Standard: jetzt)
process.env.TZ = 'Europe/Vienna';
const LANG = process.argv[2] || 'de', UV = +(process.argv[3] || 4.2), HOUR = process.argv[4], OUT = process.env.OUT || '/tmp';
function fake(url) {
  const u = new URL(url), n = u.searchParams.get('latitude').split(',').length, past = +(u.searchParams.get('past_days') || 0), days = +(u.searchParams.get('forecast_days') || 3);
  const t0 = new Date(); t0.setHours(0, 0, 0, 0); t0.setDate(t0.getDate() - past);
  const H = (past + days) * 24, pad = x => String(x).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
  const out = [];
  for (let k = 0; k < n; k++) {
    const time = [], h = { temperature_2m: [], apparent_temperature: [], weather_code: [], wind_speed_10m: [], wind_gusts_10m: [], wind_direction_10m: [], snowfall: [], precipitation_probability: [], cloud_cover: [], visibility: [], freezing_level_height: [], snow_depth: [], is_day: [], uv_index: [] };
    for (let i = 0; i < H; i++) { const d = new Date(t0.getTime() + i * 3600e3); time.push(iso(d)); const hr = d.getHours();
      h.temperature_2m.push(-4 - k * 2.5 + 4 * Math.sin((hr - 9) / 24 * 6.28)); h.apparent_temperature.push(-10 - k * 3); h.weather_code.push(i % 30 < 10 ? 73 : i % 30 < 20 ? 2 : 0);
      h.wind_speed_10m.push(10 + k * 9 + 8 * Math.sin(i / 7)); h.wind_gusts_10m.push(25 + k * 14 + 10 * Math.sin(i / 7)); h.wind_direction_10m.push((250 + i * 3) % 360);
      h.snowfall.push(i % 30 < 10 ? 0.6 + k * 0.2 : 0); h.precipitation_probability.push(i % 30 < 12 ? 70 : 10); h.cloud_cover.push(50); h.visibility.push(k === 3 ? 800 : 20000);
      h.uv_index.push(Math.max(0, UV * Math.sin((hr - 7) / 11 * Math.PI))); h.freezing_level_height.push(1150); (h.relative_humidity_2m = h.relative_humidity_2m || []).push(85); (h.relative_humidity_850hPa = h.relative_humidity_850hPa || []).push(88); (h.relative_humidity_800hPa = h.relative_humidity_800hPa || []).push(hr < 12 ? 99 : 90); (h.relative_humidity_700hPa = h.relative_humidity_700hPa || []).push(hr >= 14 ? 99 : 80); (h.geopotential_height_850hPa = h.geopotential_height_850hPa || []).push(1480); (h.geopotential_height_800hPa = h.geopotential_height_800hPa || []).push(1950); (h.geopotential_height_700hPa = h.geopotential_height_700hPa || []).push(3010); h.snow_depth.push(0.8 + k * 0.4); h.is_day.push(hr >= 8 && hr < 17 ? 1 : 0); }
    const dt = [], D = { weather_code: [], temperature_2m_max: [], temperature_2m_min: [], snowfall_sum: [], wind_gusts_10m_max: [], sunshine_duration: [], sunrise: [], sunset: [], precipitation_probability_max: [], uv_index_max: [] };
    for (let i = 0; i < past + days; i++) { const day = time[i * 24].slice(0, 10); dt.push(day); D.weather_code.push([73, 2, 0, 3][i % 4]); D.temperature_2m_max.push(-1 - k * 2); D.temperature_2m_min.push(-9 - k * 2); D.snowfall_sum.push(i % 3 === 0 ? 12 : 0); D.wind_gusts_10m_max.push(30 + k * 15); D.sunshine_duration.push(5 * 3600); D.sunrise.push(day + 'T08:02'); D.sunset.push(day + 'T16:31'); D.precipitation_probability_max.push(50); D.uv_index_max.push(UV); }
    out.push({ elevation: 1300 + k * 300, hourly: Object.assign({ time }, h), daily: Object.assign({ time: dt }, D), current: { temperature_2m: -5 - k * 2, apparent_temperature: -12 - k * 3, weather_code: 73, wind_speed_10m: 12 + k * 10, wind_gusts_10m: 30 + k * 15, wind_direction_10m: 270, cloud_cover: 80, visibility: k === 3 ? 800 : 20000, snowfall: 0.5, is_day: 1 } });
  }
  return n === 1 ? out[0] : out;
}
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'de-DE' });
  await ctx.addInitScript(l => localStorage.setItem('skinavi.lang', l), LANG);
  const p = await ctx.newPage(); await p.addInitScript(() => localStorage.setItem('skinavi.terms', '2'));
  if (HOUR) { const t = new Date(); t.setHours(+HOUR, 20, 0, 0); await p.clock.setFixedTime(t); }
  await p.route(/^https?:\/\/(?!localhost)/, r => /open-meteo/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fake(r.request().url())) }) : r.fulfill({ status: 404, body: '' }));
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');
  await p.waitForTimeout(6000); await p.evaluate(() => { if (!G) map.fire('load'); });
  await p.waitForFunction(() => typeof G !== 'undefined' && G, null, { timeout: 60000 });
  await p.waitForTimeout(800);
  await p.evaluate(async () => { document.getElementById('splash').style.display = 'none'; set3d(false); await showWx(); $('sheet').classList.add('expanded'); });
  await p.waitForTimeout(1500); await p.screenshot({ path: OUT + '/w1.png' });
  console.log('UV:', await p.evaluate(() => (document.querySelector('.wuv') || { innerText: 'leer' }).innerText));
  console.log('Sicht:', await p.evaluate(() => ($('wxVis') && $('wxVis').innerText.slice(0, 600)) || 'leer'));
  await p.evaluate(() => { $('wxVis').scrollIntoView(); }); await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/w4.png' });
  await p.evaluate(() => { $('sheetBody').scrollTop = 520; }); await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/w2.png' });
  await p.evaluate(() => document.querySelector('[data-wx="3"]').click()); await p.waitForTimeout(300);
  const warn = await p.evaluate(() => [...document.querySelectorAll('.wwarn')].map(e => e.textContent));
  await p.evaluate(() => $('wxMapBtn').click()); await p.waitForTimeout(2500);
  await p.evaluate(() => {  $('wxRange').value = 30; $('wxRange').dispatchEvent(new Event('input')); }); await p.waitForTimeout(800);
  await p.screenshot({ path: OUT + '/w3.png' });
  const st = await p.evaluate(() => ({ z: map.getZoom(), c: map.getCenter(), rend: map.queryRenderedFeatures({ layers: ['wx-arrows'] }).length, pist: map.queryRenderedFeatures({ layers: ['pistes'] }).length, st2: map.queryRenderedFeatures({ layers: ['stations'] }).length, refs: map.queryRenderedFeatures({ layers: ['piste-refs'] }).length, poi: map.getLayer('poi') ? map.queryRenderedFeatures({ layers: ['poi'] }).length : -1, loaded: map.loaded(), styleLoaded: map.isStyleLoaded(), img: map.hasImage('wxarrow'), vis: map.getLayoutProperty('wx-arrows','visibility'), bar: !$('wxBar').classList.contains('hidden'), time: $('wxTime').textContent, feats: map.getSource('wx')._data.features.length, lbl: map.getSource('wx')._data.features[0].properties.lbl }));
  console.log(JSON.stringify({ warn, st, errs }));
  await b.close();
})();
