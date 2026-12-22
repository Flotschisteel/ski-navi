'use strict';
// SkiNavi Wetter (Open-Meteo, frei, ohne Schlüssel): Stunden, Diagramme, 7 Tage, Neuschnee, Wetterkarte mit Zeitregler
const SkiWeather = (() => {
  const SPOTS = [
    { name: 'St. Anton', sub: 'Tal 1.300 m', lat: 47.129, lon: 10.268, ele: 1300 },
    { name: 'Lech', sub: 'Tal 1.450 m', lat: 47.208, lon: 10.142, ele: 1450 },
    { name: 'Galzig', sub: 'Mitte 2.100 m', lat: 47.141, lon: 10.234, ele: 2100 },
    { name: 'Valluga', sub: 'Gipfel 2.800 m', lat: 47.157, lon: 10.213, ele: 2800 }
  ];
  // Punkte der Wetterkarte (Höhe nimmt Open-Meteo aus dem eigenen Geländemodell)
  const MAP_PTS = [
    ['Valluga', 10.213, 47.157], ['Galzig', 10.234, 47.141], ['St. Anton', 10.268, 47.129], ['Rendl', 10.243, 47.112], ['Kapall', 10.292, 47.150],
    ['St. Christoph', 10.193, 47.130], ['Stuben', 10.164, 47.129], ['Albona', 10.140, 47.118], ['Zürs', 10.168, 47.170], ['Trittkopf', 10.188, 47.164],
    ['Rüfikopf', 10.150, 47.195], ['Lech', 10.142, 47.208], ['Kriegerhorn', 10.115, 47.212], ['Warth', 10.183, 47.257], ['Schröcken', 10.093, 47.258], ['Steffisalp', 10.200, 47.262]
  ];
  const WMO = { 0: ['☀️', 'sonnig'], 1: ['🌤️', 'meist sonnig'], 2: ['⛅', 'teils bewölkt'], 3: ['☁️', 'bedeckt'], 45: ['🌫️', 'Nebel'], 48: ['🌫️', 'Raureif-Nebel'],
    51: ['🌦️', 'leichter Niesel'], 53: ['🌦️', 'Niesel'], 55: ['🌧️', 'starker Niesel'], 56: ['🌧️', 'gefrierender Niesel'], 57: ['🌧️', 'gefrierender Niesel'],
    61: ['🌧️', 'leichter Regen'], 63: ['🌧️', 'Regen'], 65: ['🌧️', 'starker Regen'], 66: ['🌧️', 'gefrierender Regen'], 67: ['🌧️', 'gefrierender Regen'],
    71: ['🌨️', 'leichter Schneefall'], 73: ['🌨️', 'Schneefall'], 75: ['❄️', 'starker Schneefall'], 77: ['🌨️', 'Schneegriesel'],
    80: ['🌦️', 'Regenschauer'], 81: ['🌧️', 'Regenschauer'], 82: ['⛈️', 'heftige Schauer'], 85: ['🌨️', 'Schneeschauer'], 86: ['❄️', 'starke Schneeschauer'],
    95: ['⛈️', 'Gewitter'], 96: ['⛈️', 'Gewitter mit Hagel'], 99: ['⛈️', 'Gewitter mit Hagel'] };
  const wmo = (c, day = 1) => { const w = WMO[c] || ['🌡️', '–']; return !day && c <= 2 ? [c === 0 ? '🌙' : '☁️', w[1].replace('sonnig', 'klar')] : w; };
  const API = 'https://api.open-meteo.com/v1/forecast?';
  const HOURLY = 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,snowfall,precipitation_probability,cloud_cover,visibility,freezing_level_height,snow_depth,is_day,uv_index';
  let data = null, at = 0, mapData = null, mapAt = 0, sel = +(localStorage.getItem('skinavi.wxspot') || 0);
  const locale = () => (I18N.lang === 'de' ? 'de-AT' : I18N.lang);

  async function load(force) {
    if (data && !force && Date.now() - at < 15 * 60e3) return data;
    const p = new URLSearchParams({
      latitude: SPOTS.map(s => s.lat).join(','), longitude: SPOTS.map(s => s.lon).join(','), elevation: SPOTS.map(s => s.ele).join(','),
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,visibility,snowfall,is_day',
      hourly: HOURLY,
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,wind_gusts_10m_max,sunshine_duration,sunrise,sunset,precipitation_probability_max,uv_index_max',
      past_days: '3', forecast_days: '7', timezone: 'Europe/Vienna'
    });
    const j = await (await fetch(API + p)).json();
    if (j.error) throw new Error(j.reason);
    data = Array.isArray(j) ? j : [j]; at = Date.now();
    return data;
  }
  async function loadMap(force) {
    if (mapData && !force && Date.now() - mapAt < 30 * 60e3) return mapData;
    const p = new URLSearchParams({
      latitude: MAP_PTS.map(x => x[2]).join(','), longitude: MAP_PTS.map(x => x[1]).join(','),
      hourly: 'temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,snowfall,weather_code', forecast_days: '3', timezone: 'Europe/Vienna'
    });
    const j = await (await fetch(API + p)).json();
    if (j.error) throw new Error(j.reason);
    const arr = Array.isArray(j) ? j : [j];
    mapData = { times: arr[0].hourly.time, pts: arr.map((d, i) => ({ name: MAP_PTS[i][0], c: [MAP_PTS[i][1], MAP_PTS[i][2]], ele: Math.round(d.elevation), h: d.hourly })) };
    mapAt = Date.now();
    return mapData;
  }

  const dir = d => ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8];
  // Index der aktuellen Stunde (Zeiten sind Ortszeit Wien ohne Zone)
  const nowKey = () => { const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Vienna' })); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + 'T' + String(d.getHours()).padStart(2, '0'); };
  const hourIdx = times => { const k = nowKey(); const i = times.findIndex(t => t.startsWith(k)); return i < 0 ? 0 : i; };
  const sum = (a, i0, i1) => { let s = 0; for (let i = Math.max(0, i0); i < Math.min(a.length, i1); i++) s += a[i] || 0; return s; };
  const r = Math.round;
  // Windstärke-Farbe wie auf Wetterkarten
  const windCol = v => v < 15 ? '#2e9d5b' : v < 30 ? '#8bbf2f' : v < 45 ? '#f2b705' : v < 60 ? '#f07c00' : v < 80 ? '#d93025' : '#8e24aa';
  const tempCol = t => t <= -15 ? '#5b3cc4' : t <= -8 ? '#2f6fde' : t <= -3 ? '#2aa1d6' : t < 0 ? '#45c1c9' : t < 5 ? '#58b86b' : t < 12 ? '#e0b520' : '#e0602a';
  const arrow = (deg, col, s = 18) => `<svg class="warr" width="${s}" height="${s}" viewBox="0 0 24 24" style="transform:rotate(${(deg + 180) % 360}deg)"><path d="M12 2 L19 20 L12 15.5 L5 20 Z" fill="${col}"/></svg>`;

  function chip() {
    if (!data) return '';
    const t = data[0].current, b = data[3].current;
    return `${wmo(b.weather_code, b.is_day)[0]} ${r(t.temperature_2m)}° / ${r(b.temperature_2m)}°`;
  }

  // kleine Diagramme als SVG (48 h): Temperatur + Nullgradlinie + Neuschnee, Wind + Böen
  function chart(h, i0, n) {
    const W = 340, H = 92, pad = 4, xs = i => pad + (i / (n - 1)) * (W - 2 * pad);
    const T = h.temperature_2m.slice(i0, i0 + n), S = h.snowfall.slice(i0, i0 + n), V = h.wind_speed_10m.slice(i0, i0 + n), G = h.wind_gusts_10m.slice(i0, i0 + n);
    const tmin = Math.min(...T, 0) - 1, tmax = Math.max(...T, 0) + 1, ty = t => H - 14 - ((t - tmin) / (tmax - tmin)) * (H - 26);
    const smax = Math.max(1, ...S), gmax = Math.max(30, ...G);
    const line = (A, f) => A.map((v, i) => (i ? 'L' : 'M') + xs(i).toFixed(1) + ' ' + f(v).toFixed(1)).join('');
    const bw = (W - 2 * pad) / n;
    const ticks = []; for (let i = 0; i < n; i++) { const hh = +h.time[i0 + i].slice(11, 13); if (hh === 0) ticks.push(`<line x1="${xs(i)}" x2="${xs(i)}" y1="0" y2="${H}" stroke="#dfe6ee" stroke-dasharray="2 3"/><text x="${xs(i) + 3}" y="10" class="ct">${new Date(h.time[i0 + i]).toLocaleDateString(locale(), { weekday: 'short' })}</text>`); }
    const t1 = `<svg viewBox="0 0 ${W} ${H}" class="wchart">${ticks.join('')}
      ${S.map((s, i) => s > 0 ? `<rect x="${(xs(i) - bw / 2).toFixed(1)}" y="${(H - 12 - (s / smax) * (H * 0.45)).toFixed(1)}" width="${(bw * 0.8).toFixed(1)}" height="${((s / smax) * (H * 0.45)).toFixed(1)}" fill="#7fb3ff" opacity=".75"/>` : '').join('')}
      <line x1="0" x2="${W}" y1="${ty(0)}" y2="${ty(0)}" stroke="#9aa7b4" stroke-width=".8"/>
      <path d="${line(T, ty)}" fill="none" stroke="#e0602a" stroke-width="2.2" stroke-linejoin="round"/>
      <text x="${W - 2}" y="${ty(Math.max(...T)) - 3}" text-anchor="end" class="ct b">${r(Math.max(...T))}°</text><text x="${W - 2}" y="${Math.min(H - 2, ty(Math.min(...T)) + 11)}" text-anchor="end" class="ct b">${r(Math.min(...T))}°</text>
      ${smax > 1 || S.some(s => s > 0) ? `<text x="4" y="${H - 2}" class="ct" fill="#3b7de0">❄ max ${smax.toFixed(1).replace('.', ',')} cm/h</text>` : ''}</svg>`;
    const gy = v => H - 12 - (v / gmax) * (H - 24);
    const t2 = `<svg viewBox="0 0 ${W} ${H}" class="wchart">${ticks.join('')}
      <path d="${line(G, gy)}L${xs(n - 1)} ${H - 12}L${xs(0)} ${H - 12}Z" fill="#f07c00" opacity=".18"/>
      <path d="${line(G, gy)}" fill="none" stroke="#f07c00" stroke-width="1.4" stroke-dasharray="3 2"/>
      <path d="${line(V, gy)}" fill="none" stroke="#2e9d5b" stroke-width="2.2"/>
      ${gmax >= 60 ? `<line x1="0" x2="${W}" y1="${gy(60)}" y2="${gy(60)}" stroke="#d93025" stroke-width=".8" stroke-dasharray="4 3"/><text x="4" y="${gy(60) - 3}" class="ct" fill="#d93025">60 km/h</text>` : ''}
      <text x="${W - 2}" y="${gy(Math.max(...G)) - 3}" text-anchor="end" class="ct b">Böen ${r(Math.max(...G))}</text></svg>`;
    return `<div class="wcl"><b>Temperatur</b> <span class="muted">& Neuschnee</span></div>${t1}<div class="wcl"><b>Wind</b> <span class="muted">km/h, gestrichelt = Böen</span></div>${t2}`;
  }

  // UV-Index: Stufen und Farben nach WHO (Sonnenschutz ab 3). Stundenwert = Mittel der Stunde DAVOR (Open-Meteo)
  const UV_ST = [[2, 'niedrig', '#2e9d5b', '#fff'], [5, 'mäßig', '#f7c600', '#202124'], [7, 'hoch', '#d95f00', '#fff'], [10, 'sehr hoch', '#d93025', '#fff'], [99, 'extrem', '#8e24aa', '#fff']];
  const uvSt = v => UV_ST.find(x => r(v) <= x[0]);
  function uvHtml(h, D, hi, di0) {
    const uv = h.uv_index, dm = D.uv_index_max;
    if (!uv || !dm || di0 < 0) return '';
    const day = D.time[di0];
    // Rest des Tages: Werte ab der laufenden Stunde (Eintrag hi + 1), 0 Uhr zählt noch zum Vortag
    let pk = -1;
    for (let i = hi + 1; i < h.time.length && h.time[i - 1].startsWith(day); i++) if (uv[i] != null && (pk < 0 || uv[i] > uv[pk])) pk = i;
    let when, v;
    if (pk >= 0 && uv[pk] >= 0.5) { v = uv[pk]; when = pk === hi + 1 ? 'jetzt am stärksten' : `Höchstwert ${+h.time[pk - 1].slice(11, 13)}–${+h.time[pk].slice(11, 13) || 24} Uhr`; }
    else if (dm[di0 + 1] != null) { v = dm[di0 + 1]; when = 'Höchstwert morgen'; }
    else return '';
    const st = uvSt(v), now = uv[hi + 1];
    return `<div class="wuv"><span class="uvp" style="background:${st[2]};color:${st[3]}">UV ${r(v)} · ${st[1]}</span><div><b>UV-Index</b> <span class="muted">${when}${pk > hi + 1 && uv[pk] >= 0.5 && now != null ? ` · jetzt ${r(now)}` : ''}</span>
      <div class="muted small">${r(v) >= 3 ? 'Sonnencreme und Sonnenbrille nötig. ' : ''}Höhe und Schnee verstärken die Strahlung.</div></div></div>`;
  }

  function html() {
    if (!data) return '<div class="sub">Wetter nicht erreichbar</div>';
    const d = data[sel] || data[0], s = SPOTS[sel] || SPOTS[0], h = d.hourly, c = d.current, w = wmo(c.weather_code, c.is_day);
    const hi = hourIdx(h.time);
    const snow24 = sum(h.snowfall, hi - 24, hi), snow72 = sum(h.snowfall, hi - 72, hi), next24 = sum(h.snowfall, hi, hi + 24);
    const sd = h.snow_depth[hi], fl = h.freezing_level_height[hi];
    const gMax24 = Math.max(...h.wind_gusts_10m.slice(hi, hi + 24)), top = data[3].hourly, gTop = Math.max(...top.wind_gusts_10m.slice(hi, hi + 12));
    const warn = [];
    if (gTop >= 70) warn.push(['🌬️', `Sturm am Berg (Böen bis ${r(gTop)} km/h): exponierte Lifte können stehen.`]);
    else if (gTop >= 55) warn.push(['🌬️', `Starker Wind am Berg (Böen bis ${r(gTop)} km/h): einzelne Lifte können stehen.`]);
    if (c.visibility < 1000) warn.push(['🌫️', `Schlechte Sicht (${r(c.visibility)} m): Flachlicht, langsam fahren.`]);
    if (snow24 >= 20) warn.push(['❄️', `${r(snow24)} cm Neuschnee in 24 h: Lawinenbericht beachten.`]);
    if (c.apparent_temperature <= -20) warn.push(['🥶', `Gefühlt ${r(c.apparent_temperature)}°: Erfrierungsgefahr, Gesicht schützen.`]);
    const tabs = SPOTS.map((x, i) => `<button class="chip ${i === sel ? 'on' : ''}" data-wx="${i}"><b class="notranslate">${x.name}</b>&nbsp;<span class="muted">${x.sub}</span></button>`).join('');
    const hours = []; for (let i = hi; i < Math.min(h.time.length, hi + 48); i++) {
      const hw = wmo(h.weather_code[i], h.is_day[i]), hh = h.time[i].slice(11, 13);
      hours.push(`<div class="wh ${hh === '00' ? 'mid' : ''}"><div class="whh">${i === hi ? 'Jetzt' : hh === '00' ? new Date(h.time[i]).toLocaleDateString(locale(), { weekday: 'short' }) : hh + ' h'}</div><div class="whi">${hw[0]}</div>
        <div class="wht" style="color:${tempCol(h.temperature_2m[i])}">${r(h.temperature_2m[i])}°</div>
        <div class="whw">${arrow(h.wind_direction_10m[i], windCol(h.wind_speed_10m[i]), 15)}<span>${r(h.wind_speed_10m[i])}</span></div>
        <div class="whs">${h.snowfall[i] >= 0.1 ? '❄' + h.snowfall[i].toFixed(1).replace('.', ',') : (h.precipitation_probability[i] >= 30 ? h.precipitation_probability[i] + '%' : '')}</div></div>`);
    }
    const di0 = d.daily.time.findIndex(t => t === nowKey().slice(0, 10)), D = d.daily;
    const days = D.time.map((t, i) => {
      if (i < di0) return '';
      const wd = i === di0 ? 'Heute' : i === di0 + 1 ? 'Morgen' : new Date(t).toLocaleDateString(locale(), { weekday: 'short' });
      const sn = D.snowfall_sum[i];
      return `<div class="day"><div class="dn">${wd}</div><div class="di">${wmo(D.weather_code[i])[0]}</div><div><b>${r(D.temperature_2m_max[i])}°</b> <span class="muted">${r(D.temperature_2m_min[i])}°</span></div>
        <div class="small ${sn >= 1 ? 'snow' : 'muted'}">${sn >= 1 ? `❄ ${r(sn)} cm` : `☀ ${r(D.sunshine_duration[i] / 3600)} h`}</div><div class="small" style="color:${windCol(D.wind_gusts_10m_max[i])}">💨 ${r(D.wind_gusts_10m_max[i])}</div>${D.uv_index_max && D.uv_index_max[i] != null ? `<div class="small muted notranslate">UV ${r(D.uv_index_max[i])}</div>` : ''}</div>`;
    }).join('');
    const sr = D.sunrise[di0] ? D.sunrise[di0].slice(11, 16) : '–', ss = D.sunset[di0] ? D.sunset[di0].slice(11, 16) : '–';
    return `<div class="wtabs">${tabs}</div>
      <div class="wnow"><div class="wbig">${w[0]} ${r(c.temperature_2m)}°</div><div><b>${w[1]}</b><br><span class="muted">gefühlt ${r(c.apparent_temperature)}° · Wind ${dir(c.wind_direction_10m)} ${r(c.wind_speed_10m)} km/h, Böen ${r(c.wind_gusts_10m)} · Sicht ${c.visibility >= 10000 ? 'gut' : (c.visibility / 1000).toFixed(1).replace('.', ',') + ' km'}</span></div></div>
      ${warn.map(x => `<div class="wwarn">${x[0]} ${x[1]}</div>`).join('')}
      <div class="wfacts">
        <span><b>${r(snow24)} cm</b><br>Neuschnee 24 h</span><span><b>${r(snow72)} cm</b><br>Neuschnee 72 h</span><span><b>${r(next24)} cm</b><br>kommende 24 h</span>
        <span><b>${sd != null ? r(sd * 100) + ' cm' : '–'}</b><br>Schneehöhe*</span><span><b>${fl != null ? r(fl / 50) * 50 + ' m' : '–'}</b><br>Nullgradgrenze</span><span><b>${sr}–${ss}</b><br>Sonne</span>
      </div>
      ${uvHtml(h, D, hi, di0)}
      <div id="wxVis">${visHtml()}</div>
      <div class="whours">${hours.join('')}</div>
      ${chart(h, hi, Math.min(48, h.time.length - hi))}
      <div class="days">${days}</div>
      <button class="btn primary wide" id="wxMapBtn">${typeof ico === 'function' ? ico('layers') : '🗺'} Wetterkarte mit Wind & Temperatur</button>
      <div class="muted small" style="margin-top:8px">Modellwerte von <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> (u. a. ICON, ECMWF), Stand ${new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}, Höhe ${s.ele} m. *Schneehöhe ist modelliert, nicht gemessen. Böen über ~60 km/h: Lifte können stehen.</div>`;
  }
  function select(i) { sel = i; localStorage.setItem('skinavi.wxspot', i); }

  // Wetterkarte: GeoJSON für eine Stunde (Index in mapData.times)
  function mapGeo(i) {
    if (!mapData) return { type: 'FeatureCollection', features: [] };
    return { type: 'FeatureCollection', features: mapData.pts.map(p => {
      const t = p.h.temperature_2m[i], v = p.h.wind_speed_10m[i], g = p.h.wind_gusts_10m[i], sn = p.h.snowfall[i];
      return { type: 'Feature', geometry: { type: 'Point', coordinates: p.c }, properties: {
        rot: (p.h.wind_direction_10m[i] + 180) % 360, wc: windCol(v), tc: tempCol(t), sz: Math.min(1.25, 0.6 + v / 70),
        lbl: `${r(t)}°  ${r(v)}${g - v >= 15 ? '–' + r(g) : ''}${sn >= 0.2 ? '  ❄' + sn.toFixed(1).replace('.', ',') : ''}`, name: p.name + ' ' + p.ele + ' m' } };
    }) };
  }
  const mapNowIdx = () => mapData ? hourIdx(mapData.times) : 0;

  // ---------- Sicht an den Bergstationen ----------
  // Nebel/Wolken in Stationshöhe: Luftfeuchte der Druckflächen (850/800/700 hPa) auf die Höhe der Station gerechnet,
  // dazu Schneefall, Modell-Sichtweite und geschlossene Bewölkung (Flachlicht)
  let vis = null, visAt = 0, visKey = '';
  const VIS_H = 'visibility,weather_code,snowfall,cloud_cover,relative_humidity_2m,relative_humidity_850hPa,relative_humidity_800hPa,relative_humidity_700hPa,geopotential_height_850hPa,geopotential_height_800hPa,geopotential_height_700hPa';
  async function loadVis(pts, force) {
    const key = pts.map(p => p.name).join('|');
    if (vis && key === visKey && !force && Date.now() - visAt < 30 * 60e3) return vis;
    const P = new URLSearchParams({ latitude: pts.map(p => p.c[1].toFixed(4)).join(','), longitude: pts.map(p => p.c[0].toFixed(4)).join(','), elevation: pts.map(p => Math.round(p.ele)).join(','),
      hourly: VIS_H, forecast_days: '2', timezone: 'Europe/Vienna' });
    const j = await (await fetch(API + P)).json();
    if (j.error) throw new Error(j.reason);
    const arr = Array.isArray(j) ? j : [j];
    vis = pts.map((p, i) => Object.assign({}, p, { h: arr[i].hourly }));
    visAt = Date.now(); visKey = key;
    return vis;
  }
  function rhAt(h, i, ele) {
    const lv = [[h.geopotential_height_850hPa, h.relative_humidity_850hPa], [h.geopotential_height_800hPa, h.relative_humidity_800hPa], [h.geopotential_height_700hPa, h.relative_humidity_700hPa]]
      .map(([g, r]) => g && r ? [g[i], r[i]] : null).filter(x => x && x[0] != null && x[1] != null).sort((a, b) => a[0] - b[0]);
    if (!lv.length) return h.relative_humidity_2m ? h.relative_humidity_2m[i] : null;
    if (ele <= lv[0][0]) return Math.max(lv[0][1], h.relative_humidity_2m ? h.relative_humidity_2m[i] ?? 0 : 0);
    for (let k = 1; k < lv.length; k++) if (ele <= lv[k][0]) { const t = (ele - lv[k - 1][0]) / (lv[k][0] - lv[k - 1][0]); return lv[k - 1][1] + t * (lv[k][1] - lv[k - 1][1]); }
    return lv[lv.length - 1][1];
  }
  // 0 gut, 1 mäßig, 2 schlecht
  function visClass(p, i) {
    const h = p.h, rh = rhAt(h, i, p.ele), sn = h.snowfall[i] || 0, v = h.visibility ? h.visibility[i] : null, wc = h.weather_code[i], cc = h.cloud_cover ? h.cloud_cover[i] : 0;
    if (wc === 45 || wc === 48 || (rh != null && rh >= 97)) return [2, 'Nebel / in Wolken'];
    if (sn >= 1) return [2, 'starker Schneefall'];
    if (v != null && v < 1000) return [2, 'kaum Sicht'];
    if (sn >= 0.3) return [1, 'Schneefall'];
    if (rh != null && rh >= 92) return [1, 'diesig, Wolken nah'];
    if (v != null && v < 5000) return [1, 'diesig'];
    if (cc >= 95) return [1, 'Flachlicht'];
    return [0, 'gute Sicht'];
  }
  const VCOL = ['#2e9d5b', '#f2b705', '#d93025'], VTXT = ['gut', 'mäßig', 'schlecht'];
  // Kurzfassung: jetzt + wann es sich ändert (bis 18 Uhr bzw. 10 h)
  function visSummary(p) {
    const hi = hourIdx(p.h.time), now = visClass(p, hi);
    let ch = null;
    for (let i = hi + 1; i < Math.min(p.h.time.length, hi + 10); i++) { const c = visClass(p, i); if (c[0] !== now[0]) { ch = { t: p.h.time[i].slice(11, 13), c }; break; } }
    return { now, ch, hi };
  }
  function visNear(c, maxM) {
    if (!vis) return null;
    let best = null, bd = maxM || 700;
    for (const p of vis) { const dx = (p.c[0] - c[0]) * 75500, dy = (p.c[1] - c[1]) * 111320, d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = p; } }
    return best;
  }
  function visLine(p) {
    const { now, ch } = visSummary(p);
    return `<span class="vpill" style="background:${VCOL[now[0]]}">${VTXT[now[0]]}</span>${now[0] ? ' ' + now[1] : ''}${ch ? ` · ab ${+ch.t} Uhr ${ch.c[1]}` : ' · bleibt so'}`;
  }
  function visHtml() {
    if (!vis) return '';
    const list = vis.slice().sort((a, b) => b.ele - a.ele).map(p => {
      const { hi } = visSummary(p);
      const bars = []; for (let i = hi; i < Math.min(p.h.time.length, hi + 12); i++) { const c = visClass(p, i), hh = p.h.time[i].slice(11, 13); bars.push(`<span class="vb" style="background:${VCOL[c[0]]}" title="${hh} h: ${c[1]}">${(+hh) % 3 === 0 ? `<i>${+hh}</i>` : ''}</span>`); }
      return `<div class="vrow"><div class="vname"><b class="notranslate">${p.name}</b> <span class="muted">${Math.round(p.ele)} m</span><div class="vtxt">${visLine(p)}</div></div><div class="vbars">${bars.join('')}</div></div>`;
    });
    const rows = list.slice(0, 6).join('') + (list.length > 6 ? `<details class="vmore"><summary>Alle ${list.length} Bergstationen</summary>${list.slice(6).join('')}</details>` : '');
    return `<h3 class="vh">Sicht an den Bergstationen</h3><div class="muted small">Nächste 12 Stunden · <span style="color:${VCOL[0]}">■</span> gut <span style="color:${VCOL[1]}">■</span> mäßig <span style="color:${VCOL[2]}">■</span> Nebel/Schneefall</div>${rows}
      <div class="muted small" style="margin-top:4px">Berechnet aus Luftfeuchte in Stationshöhe, Schneefall und Bewölkung (Modell, keine Webcam).</div>`;
  }
  return { load, loadMap, loadVis, visHtml, visNear, visLine, chip, html, select, mapGeo, mapNowIdx, get mapData() { return mapData; }, windCol, tempCol, SPOTS };
})();
