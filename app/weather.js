'use strict';
// SkiNavi: Live-Wetter Tal + Berg (Open-Meteo, frei, ohne Schlüssel)
const SkiWeather = (() => {
  const SPOTS = [{ name: 'Tal (St. Anton, 1.300 m)', lat: 47.13, lon: 10.27, ele: 1300 }, { name: 'Berg (Valluga-Gebiet, 2.650 m)', lat: 47.15, lon: 10.21, ele: 2650 }];
  const WMO = { 0: ['☀️', 'sonnig'], 1: ['🌤️', 'meist sonnig'], 2: ['⛅', 'teils bewölkt'], 3: ['☁️', 'bedeckt'], 45: ['🌫️', 'Nebel'], 48: ['🌫️', 'Raureif-Nebel'],
    51: ['🌦️', 'leichter Niesel'], 53: ['🌦️', 'Niesel'], 55: ['🌧️', 'starker Niesel'], 56: ['🌧️', 'gefrierender Niesel'], 57: ['🌧️', 'gefrierender Niesel'],
    61: ['🌧️', 'leichter Regen'], 63: ['🌧️', 'Regen'], 65: ['🌧️', 'starker Regen'], 66: ['🌧️', 'gefrierender Regen'], 67: ['🌧️', 'gefrierender Regen'],
    71: ['🌨️', 'leichter Schneefall'], 73: ['🌨️', 'Schneefall'], 75: ['❄️', 'starker Schneefall'], 77: ['🌨️', 'Schneegriesel'],
    80: ['🌦️', 'Regenschauer'], 81: ['🌧️', 'Regenschauer'], 82: ['⛈️', 'heftige Schauer'], 85: ['🌨️', 'Schneeschauer'], 86: ['❄️', 'starke Schneeschauer'],
    95: ['⛈️', 'Gewitter'], 96: ['⛈️', 'Gewitter mit Hagel'], 99: ['⛈️', 'Gewitter mit Hagel'] };
  const wmo = c => WMO[c] || ['🌡️', '–'];
  let data = null, at = 0;
  async function load(force) {
    if (data && !force && Date.now() - at < 15 * 60e3) return data;
    const p = new URLSearchParams({
      latitude: SPOTS.map(s => s.lat).join(','), longitude: SPOTS.map(s => s.lon).join(','), elevation: SPOTS.map(s => s.ele).join(','),
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,visibility,snowfall',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,wind_gusts_10m_max,sunshine_duration',
      hourly: 'freezing_level_height,snow_depth', forecast_days: '3', timezone: 'Europe/Vienna'
    });
    const j = await (await fetch('https://api.open-meteo.com/v1/forecast?' + p)).json();
    data = Array.isArray(j) ? j : [j]; at = Date.now();
    return data;
  }
  const dir = d => ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8];
  const hourIdx = d => { const h = new Date().toISOString().slice(0, 13); const i = d.hourly.time.findIndex(t => t.startsWith(h.slice(0, 11)) && +t.slice(11, 13) === new Date().getHours()); return i < 0 ? 0 : i; };
  function chip() {
    if (!data) return '';
    const [t, b] = data;
    return `${wmo(b.current.weather_code)[0]} ${Math.round(t.current.temperature_2m)}° / ${Math.round(b.current.temperature_2m)}°`;
  }
  function html() {
    if (!data) return '<div class="sub">Wetter nicht erreichbar</div>';
    const now = data.map((d, i) => {
      const c = d.current, w = wmo(c.weather_code);
      return `<li><div class="wn">${SPOTS[i].name}</div><div class="wrow"><span class="wbig">${w[0]} ${Math.round(c.temperature_2m)}°</span><span>${w[1]}<br><span class="muted">gefühlt ${Math.round(c.apparent_temperature)}° · Wind ${dir(c.wind_direction_10m)} ${Math.round(c.wind_speed_10m)} km/h, Böen ${Math.round(c.wind_gusts_10m)} · Sicht ${c.visibility >= 10000 ? 'gut' : (c.visibility / 1000).toFixed(1).replace('.', ',') + ' km'}</span></span></div></li>`;
    }).join('');
    const hi = hourIdx(data[0]);
    const fl = data[0].hourly.freezing_level_height[hi], sd = data[1].hourly.snow_depth[hi];
    const days = data[1].daily.time.map((t, i) => {
      const wd = i === 0 ? 'Heute' : i === 1 ? 'Morgen' : new Date(t).toLocaleDateString((I18N.lang === 'de' ? 'de-AT' : I18N.lang), { weekday: 'long' });
      const w = wmo(data[1].daily.weather_code[i]);
      const sun = Math.round(data[1].daily.sunshine_duration[i] / 3600);
      const snow = data[1].daily.snowfall_sum[i];
      return `<div class="day"><div class="dn">${wd}</div><div class="di">${w[0]}</div><div>${Math.round(data[1].daily.temperature_2m_max[i])}° / ${Math.round(data[1].daily.temperature_2m_min[i])}°</div><div class="muted small">${snow >= 1 ? `❄ ${Math.round(snow)} cm` : `☀ ${sun} h`} · Böen ${Math.round(data[1].daily.wind_gusts_10m_max[i])}</div><div class="muted small">Tal ${Math.round(data[0].daily.temperature_2m_max[i])}°</div></div>`;
    }).join('');
    return `<ul class="wl">${now}</ul>
      <div class="wfacts"><span>🧊 Nullgradgrenze ${fl != null ? Math.round(fl / 50) * 50 + ' m' : '–'}</span><span>📏 Schneehöhe Berg ${sd != null ? Math.round(sd * 100) + ' cm' : '–'}</span></div>
      <div class="days">${days}</div>
      <div class="muted small" style="margin-top:8px">Modellwerte von Open-Meteo, Stand ${new Date(at).toLocaleTimeString((I18N.lang === 'de' ? 'de-AT' : I18N.lang), { hour: '2-digit', minute: '2-digit' })}. Schneehöhe ist modelliert, nicht gemessen.</div>`;
  }
  return { load, chip, html };
})();
