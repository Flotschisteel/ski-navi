'use strict';
// SkiNavi: Hangneigung, Ausrichtung, Höhe aus vorberechnetem Gelände-Raster + Lawinenlage (EAWS/avalanche.report) + Risiko-Hinweis
const SkiTerrain = (() => {
  const ASP = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const ASP_DE = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];
  let meta = null, px = null, loading = null;
  let hang = null, aus = null, hoehe = null, sch = null, hw = 0, hh = 0; // Lawinengelände (tools/hang.py): Neigung im Umkreis, Auslauf, Höhe für die Simulation; sch = Wald und Verbauung (tools/schutz.py)
  // PNG → Uint8 (n Kanäle je Punkt), Zwischen-Canvas gleich wieder frei (iPhone-Speicher)
  async function pngData(url, n) {
    const img = new Image(); img.src = url; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
    const d = cx.getImageData(0, 0, cv.width, cv.height).data, o = new Uint8Array(cv.width * cv.height * n);
    for (let i = 0, j = 0; i < d.length; i += 4) for (let k = 0; k < n; k++) o[j++] = d[i + k];
    cv.width = cv.height = 0;
    return o;
  }
  const merc = (lon, lat) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2];

  function load() {
    if (loading) return loading;
    loading = (async () => {
      meta = await (await fetch(AREA.files.terrain + '.json')).json();
      const img = new Image(); img.src = AREA.files.terrain + '.png'; await img.decode();
      const cv = document.createElement('canvas'); cv.width = meta.w; cv.height = meta.h;
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
      px = cx.getImageData(0, 0, meta.w, meta.h).data;
      const [a, b] = [merc(...meta.corners[0]), merc(...meta.corners[2])];
      hw = meta.w >> 1; hh = meta.h >> 1;
      meta.mx0 = a[0]; meta.my0 = a[1]; meta.mx1 = b[0]; meta.my1 = b[1];
      return true;
    })();
    return loading;
  }
  // Lawinengelände extra laden: Bus und Fußwege brauchen nur die Höhe und sollen darauf nicht warten.
  // Fehlt es (offline, alter Speicher): Rechnung läuft mit der einfachen Neigung weiter, ohne Auslauf; nächster Aufruf versucht es neu
  // hang-schutz.png (~1 MB) nur, wenn „Gefahr pro Hang“ freigeschaltet ist
  let hangP = null;
  const loadHang = () => Promise.all([hangOnly(), loadWind()]).then(r => r[0]); // Wind darf fehlen (offline): dann rechnet nur der Bericht
  const reload = () => { hangP = null; };
  function hangOnly() {
    if (!hangP) hangP = load().then(() => Promise.all([pngData(AREA.files.hang + '.png', 2), pngData(AREA.files.hang + '-auslauf.png', 3), localStorage.getItem('skinavi.riskMe') === '1' ? pngData(AREA.files.hang + '-schutz.png', 3).catch(() => null) : null])).then(r => { [hang, aus, sch] = r; return true; }).catch(() => { hangP = null; return !!px; });
    return hangP;
  }
  // Wert an einer Stelle: Neigung (°), Ausrichtung (0..7), Höhe (m)
  const ready = () => !!px;
  const grid = () => px && { px, w: meta.w, h: meta.h, mx0: meta.mx0, my0: meta.my0, mx1: meta.mx1, my1: meta.my1 }; // Rohraster für cut.js
  function at(c) {
    if (!px) return null;
    const [mx, my] = merc(c[0], c[1]);
    const x = Math.floor((mx - meta.mx0) / (meta.mx1 - meta.mx0) * meta.w), y = Math.floor((my - meta.my0) / (meta.my1 - meta.my0) * meta.h);
    if (x < 0 || y < 0 || x >= meta.w || y >= meta.h) return null;
    return cell(x, y);
  }
  // Schutz am Anriss: 1 = dichter Wald (Kronendeckung ≥ 50 % samt Umgebung), 2 = Stützverbauung, 0 = keiner oder unbekannt
  const prot = i => !sch ? 0 : sch[i * 3 + 2] >= 50 ? 2 : sch[i * 3 + 1] >= 50 ? 1 : 0;
  const half = (x, y) => Math.min(hh - 1, y >> 1) * hw + Math.min(hw - 1, x >> 1);
  // steep = maßgebliche Neigung (steilste Stelle im Umkreis 40 m), dir = Ausrichtung in 64 Schritten
  function cell(x, y) {
    const k = y * meta.w + x, i = k * 4;
    return { slope: px[i], asp: Math.round(px[i + 1] / 32) % 8, ele: px[i + 2] * 20, steep: hang ? hang[k * 2] : px[i], dir: hang ? hang[k * 2 + 1] >> 2 : (Math.round(px[i + 1] / 32) % 8) * 8, prot: prot(half(x, y)), x, y };
  }
  // Steilste Stelle entlang einer Linie (alle ~10 m abtasten)
  function profile(coords) {
    let best = null, sum = 0, n = 0;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1], b = coords[i], L = SkiGraph.dist(a, b), k = Math.max(1, Math.ceil(L / 10));
      for (let j = 0; j <= k; j++) {
        const t = at([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]);
        if (!t) continue; sum += t.slope; n++;
        if (!best || t.slope > best.slope) best = Object.assign({ c: [a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k] }, t);
      }
    }
    return best ? Object.assign(best, { avg: Math.round(sum / n) }) : null;
  }

  // ---------- Lawinenlage ----------
  const LEVEL = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };
  const LEVEL_DE = ['', 'gering', 'mäßig', 'erheblich', 'groß', 'sehr groß'];
  const LEVEL_COL = ['#9e9e9e', '#a6d96a', '#ffe100', '#ff9900', '#ff1a1a', '#7a0000'];
  const TEND_DE = { increasing: 'steigt', steady: 'bleibt gleich', decreasing: 'sinkt' };
  const PROB_DE = { new_snow: 'Neuschnee', wind_slab: 'Triebschnee', persistent_weak_layers: 'Altschnee', wet_snow: 'Nassschnee', gliding_snow: 'Gleitschnee', favourable_situation: 'günstige Situation' };
  let bulletins = null, avLoading = null, avAt = 0;
  const regionOf = AREA.av.region, REGION_DE = AREA.av.names; // Warnregionen je Gebiet (areas.js)
  const isNow = b => !!b.validTime && Date.parse(b.validTime.startTime) <= Date.now() && Date.now() < Date.parse(b.validTime.endTime);
  function loadAvalanche() {
    // Neuer Bericht kommt um 17 Uhr: nach 30 min oder wenn der gezeigte abgelaufen ist, neu holen
    const age = Date.now() - avAt;
    if (avLoading && (age < 60e3 || (age < 30 * 60e3 && bulletins && bulletins.every(isNow)))) return avLoading;
    avAt = Date.now();
    avLoading = (async () => {
      const day = o => { const t = new Date(Date.now() + o * 864e5); return t.toISOString().slice(0, 10); };
      const all = [];
      // zuerst die deutschen Original-Berichte der Warndienste (Tirol über avalanche.report, Vorarlberg/Salzburg über lawinen-warnung.eu)
      const lg = I18N.lang === 'de' ? 'de' : 'en'; // Originaltext gibt es auf Deutsch und Englisch
      for (const u of AREA.av.urls(lg)) {
        try { const j = await (await fetch(u)).json(); all.push(...(j.bulletins || [])); } catch (e) {}
      }
      const covered = id => all.some(b => b.regions.some(r => r.regionID.startsWith(id)) && b.validTime && Date.parse(b.validTime.startTime) <= Date.now() && Date.now() < Date.parse(b.validTime.endTime));
      if (AREA.av.states.some(r => !covered(r))) for (const d of [day(0), day(1)]) for (const r of AREA.av.states) {
        if (covered(r)) continue;
        try { const j = await (await fetch(`https://static.avalanche.report/eaws_bulletins/${d}/${d}-${r}.json`)).json(); all.push(...(j.bulletins || [])); } catch (e) {}
      }
      const cur = all.filter(isNow);
      if (cur.length) bulletins = cur;
      else if (all.length) bulletins = all; // Notfall: was da ist (isStale meldet es)
      return !!bulletins && bulletins.length > 0;
    })();
    return avLoading;
  }
  const isStale = b => !isNow(b);
  const bound = v => v == null ? null : (v === 'treeline' ? 1900 : +v);
  const inElev = (e, ele) => !e || ((bound(e.lowerBound) == null || ele >= bound(e.lowerBound)) && (bound(e.upperBound) == null || ele < bound(e.upperBound)));
  function bulletinFor(c) {
    if (!bulletins) return null;
    const id = regionOf(c);
    return bulletins.find(b => b.regions.some(r => r.regionID === id)) || bulletins.find(b => b.regions.some(r => id.startsWith(r.regionID)));
  }
  const inPeriod = r => r.validTimePeriod !== (new Date().getHours() >= 12 ? 'earlier' : 'later');
  function dangerAt(c, ele, asp) {
    const b = bulletinFor(c);
    if (!b) return null;
    let lvl = 0;
    for (const r of b.dangerRatings || []) if (inPeriod(r) && inElev(r.elevation, ele)) lvl = Math.max(lvl, LEVEL[r.mainValue] || 0);
    const probs = realProblems(b).filter(p => inElev(p.elevation, ele) && (!p.aspects || p.aspects.includes(ASP[asp])));
    return { level: lvl, problems: probs.map(p => PROB_DE[p.problemType] || p.problemType), raw: probs, region: REGION_DE[regionOf(c)] || regionOf(c), b };
  }
  const realProblems = b => (b.avalancheProblems || []).filter(p => p.problemType !== 'favourable_situation' && inPeriod(p));

  // ---------- Wind und Schneeverfrachtung ----------
  // Wind in 700 hPa (rund 3000 m, Kammhöhe) und Neuschnee aus dem Wettermodell, ein Punkt je Skigebiet. Tiefere Schichten bremst das Modellgelände aus.
  // Verfrachtung: lockerer Schnee wandert ab rund 15 km/h am Boden, die Menge wächst etwa mit der dritten Potenz des Windes. Der freie
  // Höhenwind ist stärker als der Wind am Boden → hier erst ab 25 km/h (eigene, vorsichtige Annahme), nur mit ≥ 5 cm Neuschnee in 72 h und unter 0 °C.
  let wind = null, windAt = 0, windTry = 0, windP = null;
  function loadWind() {
    if (windP && Date.now() - windTry < (wind && windAt === windTry ? 60 : 5) * 60e3) return windP;
    const at = windTry = Date.now(), ctl = new AbortController(), stop = setTimeout(() => ctl.abort(), 4000);
    return windP = (async () => {
      try {
        const q = new URLSearchParams({ latitude: AREA.center[1], longitude: AREA.center[0], elevation: '2400', hourly: 'wind_speed_700hPa,wind_direction_700hPa,snowfall,temperature_2m,snow_depth', past_days: '5', forecast_days: '1', timeformat: 'unixtime', timezone: 'GMT' });
        const j = await (await fetch('https://api.open-meteo.com/v1/forecast?' + q, { signal: ctl.signal })).json();
        if (j.hourly && j.hourly.time) { setWind(j.hourly); windAt = at; }
      } catch (e) {} finally { clearTimeout(stop); }
      return !!wind;
    })();
  }
  function setWind(h) {
    drKey = '';
    wind = h.time.map((t, i) => {
      if (h.wind_speed_700hPa[i] == null || h.wind_direction_700hPa[i] == null) return null;
      let sn = 0; for (let k = Math.max(0, i - 71); k <= i; k++) sn += h.snowfall[k] || 0;
      return { t: t * 1000, v: h.wind_speed_700hPa[i], d: h.wind_direction_700hPa[i], sn, s: h.snowfall[i] || 0, T: h.temperature_2m[i], hs: h.snow_depth && h.snow_depth[i] != null ? h.snow_depth[i] * 100 : null };
    }).filter(Boolean);
  }
  // Was der Wind seit „from“ getan hat. lee(dir): 1 = Windschatten (bis 45° neben der Leerichtung), 0 = ab 90° daneben (Windseite)
  function drift(from) {
    const now = Date.now();
    if (!wind || !wind.length || wind[wind.length - 1].t < now - 3 * 36e5) return null; // kein oder alter Wind
    const hs = wind.filter(h => h.t >= from && h.t <= now); if (!hs.length) return null;
    const w = hs.map(h => h.v >= 25 && h.sn >= 5 && h.T != null && h.T < 0 ? h.v ** 3 : 0), sum = w.reduce((a, b) => a + b, 0);
    let x = 0, y = 0; hs.forEach((h, i) => { const g = sum ? w[i] : h.v; x += g * Math.sin(h.d * Math.PI / 180); y += g * Math.cos(h.d * Math.PI / 180); });
    return { active: w.filter(Boolean).length >= 3, max: Math.max(...hs.map(h => h.v)), snow: hs.reduce((a, h) => a + h.s, 0), from: Math.round(((Math.atan2(x, y) * 180 / Math.PI + 360) % 360) / 45) % 8,
      lee: dir => { let o = 0; if (sum) hs.forEach((h, i) => { const k = Math.abs(((dir * 5.625 - h.d - 180) % 360 + 540) % 360 - 180); o += w[i] * Math.max(0, Math.min(1, (90 - k) / 45)); }); return sum ? o / sum : 0; } };
  }

  // ---------- Gefahr pro Hang ----------
  // Risiko-Verhältnisse aus Schweizer Unfall- und Tourendaten: SLABS (Schmudlach u. a., ISSW 2024 P12.2, Tab. 1) und Winkler u. a. 2021.
  //   Neigung im Umkreis 40 m: 20→25° ×2,9 · 25→30° ×3,3 · 30→35° ×4,9 · 35→40° ×3,2 · 40→45° ×1,4 · darüber gleich
  //   je Gefahrenstufe ×4,3 · in den genannten Hangrichtungen ×3,4 · 500 m über der genannten Höhe ×2,7
  // Die Studie nennt keine absoluten Grenzen. „Hoch“ ist deshalb an der Reduktionsmethode geeicht (Stufe 2 ab 40°); die Zahlen oben
  // ergeben daraus von selbst Stufe 3 ab etwa 34–35° und Stufe 4 ab etwa 30°. Jede Klasse darunter/darüber = eine Gefahrenstufe (×4,3).
  const STEP = Math.log(4.3), LN_ASP = Math.log(3.4), LN_ELE = Math.log(2.7);
  const S_AT = [[20, 0], [25, Math.log(2.9)], [30, Math.log(3.3)], [35, Math.log(4.9)], [40, Math.log(3.2)], [45, Math.log(1.4)]];
  const S_LN = (() => { let sum = 0; const k = S_AT.map(([d, v]) => [d, sum += v]), o = new Float32Array(91); for (let d = 0; d <= 90; d++) { const i = Math.max(1, Math.min(5, k.findIndex(z => z[0] >= d))), [a, b] = [k[d > 45 ? 5 : i - 1], k[d > 45 ? 5 : i]]; o[d] = a === b ? a[1] : a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0]); } const r = o[40]; return o.map(v => v - r); })();
  const inBand = (e, ele) => { const lo = e && bound(e.lowerBound), hi = e && bound(e.upperBound); return Math.max(0, lo != null ? lo - ele : 0, hi != null ? ele - hi : 0); }; // m außerhalb des Höhenbands
  // Anteil der genannten Hangrichtungen; Übergang weich über ein Achtel der Windrose (so meint es das SLF)
  function aspShare(list, dir) { if (!list || !list.length || list.length >= 8) return 1; let s = 0; for (let k = -3; k <= 3; k++) if (list.includes(ASP[Math.round(((dir + k + 64) % 64) / 8) % 8])) s++; return s / 7; }
  // je Bericht und Windstand nur einmal rechnen (die Karte fragt tausendfach)
  let drMemo = new Map(), drKey = '';
  function sinceReport(b) { const k = windAt + ':' + Math.floor(Date.now() / 6e5); if (k !== drKey) { drKey = k; drMemo = new Map(); } if (!drMemo.has(b)) drMemo.set(b, drift(Date.parse(b.publicationTime))); return drMemo.get(b); }
  // Wirksame Gefahrenstufe an einem Hang (Kommastufe) + Grund
  function effective(b, ele, dir) {
    const rs = (b.dangerRatings || []).filter(inPeriod).map(r => ({ l: LEVEL[r.mainValue] || 0, e: r.elevation })).filter(r => r.l);
    if (!rs.length) return null;
    const top = Math.max(...rs.map(r => r.l)), base = Math.max(0, ...rs.filter(r => !inBand(r.e, ele)).map(r => r.l)) || top;
    // Höhengrenzen im Bericht sind ±200 m unscharf: bis 200 m außerhalb zählt die höhere Stufe anteilig mit
    const lvl = Math.max(base, ...rs.map(r => base + (r.l - base) * (1 - Math.min(1, inBand(r.e, ele) / 200))));
    let ps = realProblems(b); const trig = ps.filter(p => p.problemType !== 'gliding_snow'); if (trig.length) ps = trig; // Gleitschnee löst kaum ein Skifahrer aus
    let red = 0, share = 1, up = 0, out = 0, blown = false;
    if (ps.length) {
      red = Infinity;
      for (const p of ps) {
        const sh = aspShare(p.aspects, dir), m = inBand(p.elevation, ele), lo = p.elevation && bound(p.elevation.lowerBound);
        const r = (1 - sh) * LN_ASP / STEP + Math.max(0, Math.min(1, m / 200) - (top - lvl)); // Höhenabzug nur, wenn die Stufe dort nicht schon niedriger angegeben ist
        if (r < red) { red = r; share = sh; out = m; up = lo != null && !m ? Math.max(0, LN_ELE / 500 * (Math.min(500, ele - lo) - 250)) : 0; }
      }
      // Im Gleitschnee-Bereich gilt die Stufe auch dort, wo kein Skifahrer-Problem genannt ist (z. B. Salzburg 27.12.2026: Stufe 3 auf allen Höhen) → höchstens knapp eine Stufe Abzug
      if (realProblems(b).some(p => p.problemType === 'gliding_snow' && !inBand(p.elevation, ele) && aspShare(p.aspects, dir) > 0)) red = Math.min(red, LN_ASP / STEP);
      // Hat der Wind SEIT dem Bericht Schnee in diesen Hang geblasen, gilt der Abzug für „Hangrichtung nicht genannt“ nicht mehr.
      // Nur in diese Richtung: Wind macht einen Hang nie harmloser und nie gefährlicher als die Stufe im Bericht (der Warndienst hat den Wind davor schon eingerechnet)
      const dr = red > 0 && ele > 1800 && b.publicationTime ? sinceReport(b) : null;
      if (dr && dr.active) { const r = (1 - dr.lee(dir)) * LN_ASP / STEP + Math.min(1, Math.max(0, 2000 - ele) / 200); if (red * STEP - up > r * STEP + 0.05) { red = r; up = 0; blown = true; } }
      if (lvl > 3) red = Math.min(red, 1); // ab Stufe 4 höchstens eine Stufe Abzug
    }
    const size = Math.max(0, ...realProblems(b).map(p => +p.avalancheSize || 0));
    return { lvl, base, red, share, out, up, blown, size: Math.max(base >= 4 ? 3 : 1, size || (base >= 4 ? 4 : base === 3 ? 3 : 2)) };
  }
  // Wert auf der Log-Skala: 0 = Grenze „hoch“
  function score(e, steep) { return e ? STEP * (e.lvl - e.red - 2) + e.up + S_LN[Math.min(90, steep)] : null; }
  const REF = -(Math.log(4.9) + Math.log(3.2)); // Vergleichshang: 30°, Stufe 2, in den genannten Hangrichtungen
  // here = Neigung genau an der Stelle: selbst unter 25° (Kante, Hangfuß) höchstens „erhöht“, auch wenn es im Umkreis steil ist
  function clsOf(x, steep, here = 90) {
    if (x == null) return -1;
    if (steep < 25) return 0;
    const k = x >= STEP - 0.01 ? 4 : x >= -0.01 ? 3 : x >= -STEP - 0.01 ? 2 : x >= -2 * STEP - 0.01 ? 1 : 0;
    return steep < 30 || here < 25 ? Math.min(2, k) : k; // unter 30° lösen Skifahrer nur rund 3 % der tödlichen Lawinen aus (SLF)
  }
  // Wald und Verbauung senken die Gefahr höchstens um eine Klasse und nie auf „gering“: Skifahrer lösen auch zwischen Bäumen und Werken Schneebretter aus, die Daten können alt sein.
  // Ab Stufe 4 bleibt es mindestens „erhöht“ (viel Schnee kann Werke überdecken).
  const shield = (cls, prot, lvl) => prot && cls > 1 ? Math.min(cls, Math.max(lvl >= 3.5 ? 2 : 1, cls - 1)) : cls;
  // Wie weit läuft sie aus: Winkel vom oberen Anrissrand bis zum Ende. Gemessen im Mittel 32°, bei Größe 3 24–38°, Minimum 20° (88 Lawinen); Flow-Py 26°
  const REACH = [30, 34, 30, 26, 22, 22];
  // Liegt die Stelle im Auslauf eines steilen Hangs darüber? → dessen Zelle
  function above(x, y) {
    if (!aus) return null;
    const hx = Math.min(hw - 1, x >> 1), hy = Math.min(hh - 1, y >> 1), i = (hy * hw + hx) * 3, ang = aus[i + 2];
    if (!ang) return null;
    const sx = (hx + aus[i] - 128) * 2, sy = (hy + aus[i + 1] - 128) * 2;
    let best = null; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = cell(sx + a, sy + b); if (!best || k.steep > best.steep) best = k; }
    return Object.assign(best, { ang });
  }
  const coordOf = (x, y) => { const my = meta.my0 + (y + 0.5) / meta.h * (meta.my1 - meta.my0); return [(meta.mx0 + (x + 0.5) / meta.w * (meta.mx1 - meta.mx0)) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180 / Math.PI]; };
  // Alles zu einer Stelle: Gefahr am Hang selbst und aus dem Hang darüber. Nur Hinweis!
  function risk(c, t) {
    if (!t) return null;
    const d = dangerAt(c, t.ele, t.asp);
    if (!d || !d.level) return null;
    const e = effective(d.b, t.ele, t.dir), x = score(e, t.steep), raw0 = clsOf(x, t.steep, t.slope), cls = shield(raw0, t.prot, e ? e.lvl : 0);
    let from = null;
    const a = t.x == null ? null : above(t.x, t.y);
    if (a) { const ca = coordOf(a.x, a.y), ba = bulletinFor(ca), ea = ba && effective(ba, a.ele, a.dir), k = ea ? shield(clsOf(score(ea, a.steep), a.steep, a.slope), a.prot, ea.lvl) : 0; if (k >= 3 && a.ang >= REACH[ea.size]) from = { cls: k, steep: a.steep, ele: a.ele, c: ca }; }
    return Object.assign(d, { x, cls, prot: raw0 >= 0 && t.steep >= 25 ? t.prot : 0, less: cls < raw0, eff: e, times: Math.exp(x - REF), slope: t.slope, steep: t.steep, asp: t.asp, from, stale: isStale(d.b) });
  }
  // Gefährlichste Stelle entlang einer Linie (Skiroute)
  function worst(coords) {
    let w = null;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1], b = coords[i], k = Math.max(1, Math.ceil(SkiGraph.dist(a, b) / 15));
      for (let j = 0; j <= k; j++) { const c = [a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k], r = risk(c, at(c)); if (r && (!w || Math.max(r.cls, r.from ? r.from.cls : 0) > Math.max(w.cls, w.from ? w.from.cls : 0) || (r.cls === w.cls && !r.from === !w.from && r.x > w.x))) w = Object.assign(r, { c }); }
    }
    return w;
  }
  const RISK_DE = ['gering, aber nicht null', 'mittel', 'erhöht', 'hoch', 'sehr hoch'];
  const RISK_COL = ['#5f6b7a', '#b58900', '#e65100', '#c62828', '#7a0019'];

  // ---------- Lawine simulieren ----------
  // Energielinie über das Gelände: Schnee folgt der Falllinie, bis die Linie mit dem Auslaufwinkel den Boden trifft. Die Schneemenge bleibt gleich und wird
  // zur Seite hin dünner (sonst wird jede Lawine zum 90°-Fächer, Fehler bis v93). Keine Dynamik.
  // Wald bremst wie in Flow-Py (Modul forestFriction): bis 10° mehr Reibung, bei schnellen Lawinen (ab 30 m/s = 46 m Energiehöhe) nur noch 2°. Verbauungen verhindern nur den Anriss, sie bremsen hier nicht.
  // Alles folgt aus der Dicke der abrutschenden Schicht (Gleitschicht, D in m): Schneebretter sind sich ähnlich, Breite und Länge des Anrisses wachsen mit der Dicke.
  //   Anrissfläche ≈ 20.000 · D² m² (Schweizer Daten: 45 cm → 50 × 80 m, Schweizer/Lütschg; McClung 2009: 10.000–20.000 · D²), Volumen = Fläche × Dicke
  const slab = cm => { const D = cm / 100, area = 2e4 * D * D, vol = area * D; return { area, vol, size: vol < 316 ? 1 : vol < 3162 ? 2 : vol < 31623 ? 3 : 4 }; }; // EAWS-Größen: rund 100 / 1.000 / 10.000 / 100.000 m³
  // Auslaufwinkel nach Volumen (log10): üblich = geeicht an den mittleren Längen von 13.802 Lawinen bei Davos (Schweizer u. a. 2020: 37 / 144 / 430 / 1.196 m); weit = flachste gemessene Bereiche
  const ANG_T = [38, 34, 31, 27], ANG_F = [34, 30, 26, 22];
  const angle = (A, vol) => { const x = Math.max(0, Math.min(3, Math.log10(vol) - 2)), i = Math.min(2, Math.floor(x)); return A[i] + (A[i + 1] - A[i]) * (x - i); };
  const SPREAD = 13; // Verteilung nach Flow-Py (D'Amboise u. a. 2022): dort Exponent 8 bei 10-m-Raster; 13 gibt im 26-m-Raster dieselbe Streuung je Meter
  // Startwert für die Gleitschicht an einer Stelle: geschätzt, nicht gemessen!
  const CAP = [0, 25, 50, 110, 160]; // dicker nur, wenn der Bericht so große Lawinen nennt
  function layer(rk, t) {
    const w = wind && wind.length ? wind.filter(h => h.t <= Date.now()).pop() : null, n72 = w ? Math.round(w.sn) : null, hs = w && w.hs != null ? Math.round(w.hs) : null;
    const ps = rk ? rk.raw.map(p => p.problemType) : [], big = rk ? Math.max(0, ...rk.raw.map(p => +p.avalancheSize || 0)) : 0, o = [];
    if (n72 != null && ps.includes('new_snow')) o.push([n72, 'new']);
    if (n72 != null && ps.includes('wind_slab')) o.push([n72 * 2, 'wind']); // Faustregel: im Windschatten rund das Doppelte des Neuschnees
    if (ps.includes('persistent_weak_layers')) o.push([Math.max(45, n72 || 0), 'old']); // 45 cm = mittlere Anrissdicke bei Skifahrer-Lawinen
    if (!o.length) o.push(!rk || n72 == null ? [45, 'std'] : n72 >= 10 ? [n72, 'new'] : ps.length ? [45, 'old'] : [20, 'none']);
    let [cm, why] = o.sort((a, b) => b[0] - a[0])[0]; cm = Math.min(cm, CAP[Math.min(4, big || 2)]); if (hs >= 20) cm = Math.min(cm, hs);
    return { cm: Math.max(10, Math.min(200, Math.round(cm / 5) * 5)), why, n72, hs, big };
  }
  const FOR = i => sch ? Math.max(0, Math.min(1, (sch[i * 3] - 20) / 40)) : 0; // Bremswirkung: 0 bis 20 % Kronendeckung, voll ab 60 % (wie tools/hang.py)
  const brems = (tan, f, e) => f > 0 ? Math.tan(Math.atan(tan) + f * Math.max(2, 10 - 8 * e / 45.9) * Math.PI / 180) : tan;
  async function simulate(c, cm) {
    const S = slab(cm), size = S.size;
    await loadHang();
    if (!aus) return null;
    if (!hoehe) hoehe = await pngData(AREA.files.hang + '-hoehe.png', 2);
    const p = at(c); if (!p) return null;
    const Z = i => hoehe[i * 2] * 256 + hoehe[i * 2 + 1], steepH = (x, y) => { let m = null; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = cell(x * 2 + a, y * 2 + b); if (!m || k.steep > m.steep) m = k; } return m; };
    let x0 = Math.min(hw - 1, p.x >> 1), y0 = Math.min(hh - 1, p.y >> 1), s0 = steepH(x0, y0);
    if (s0.steep < 30) { const a = above(p.x, p.y); if (!a) return null; x0 = a.x >> 1; y0 = a.y >> 1; s0 = steepH(x0, y0); } // unten im Auslauf getippt → Hang darüber
    if (s0.steep < 30) return null;
    // Anriss: zusammenhängend ≥ 30°, ähnliche Ausrichtung, vom getippten Punkt nach außen
    // Aus dichtem Wald und Verbauungen startet nichts mit; steht der angetippte Hang selbst darin, wird trotzdem gerechnet („falls doch“)
    const res = meta.res * 2, own = prot(y0 * hw + x0), rel = new Set([y0 * hw + x0]), q = [y0 * hw + x0], nRel = Math.max(1, Math.round(S.area / (res * res)));
    for (let h = 0; h < q.length && rel.size < nRel; h++) {
      const x = q[h] % hw, y = (q[h] - x) / hw;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + a, yy = y + b, i = yy * hw + xx; if (xx < 1 || yy < 1 || xx >= hw - 1 || yy >= hh - 1 || rel.has(i) || rel.size >= nRel) continue;
        const k = steepH(xx, yy), dd = Math.abs(((k.dir - s0.dir + 96) % 64) - 32);
        if (k.steep >= 30 && k.steep <= 60 && dd <= 9 && (own || !prot(i))) { rel.add(i); q.push(i); }
      }
    }
    const th = s0.dir * 5.625 * Math.PI / 180, vx = Math.sin(th), vy = -Math.cos(th);
    const thin = Math.max(0.2, Math.min(0.6, 10 / cm)); // wo weniger als rund 10 cm ankommen, endet die Lawine
    const tan = Math.tan(angle(ANG_F, S.vol) * Math.PI / 180), tanT = Math.tan(angle(ANG_T, S.vol) * Math.PI / 180), cells = new Map(), heap = [], done = new Set();
    const push = i => { let k = heap.push(i) - 1; while (k) { const u = (k - 1) >> 1; if (Z(heap[u]) >= Z(heap[k])) break; [heap[u], heap[k]] = [heap[k], heap[u]]; k = u; } };
    const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let k = 0; for (;;) { let m = k; for (const u of [2 * k + 1, 2 * k + 2]) if (u < heap.length && Z(heap[u]) > Z(heap[m])) m = u; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return r; };
    // Je Zelle: Schneemenge q (Anriss = 1), Bewegungsrichtung mx/my, Energiehöhe für den weitesten (head) und den üblichen (typ) Auslauf
    const open = new Map(); rel.forEach(i => { open.set(i, { q: 1, mx: vx, my: vy, head: Z(i) + 1, typ: Z(i) + 1, path: 0 }); push(i); });
    const N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]; let edge = false;
    while (heap.length) {
      const i = pop(), x = i % hw, y = (i - x) / hw, z = Z(i), me = open.get(i); done.add(i);
      if (me.q < thin && !rel.has(i)) continue;
      cells.set(i, me);
      if (x < 1 || y < 1 || x >= hw - 1 || y >= hh - 1) { edge = true; continue; }
      // Menge auf die Nachbarn verteilen: steilste Richtung zuerst (tan^8), und nur dorthin, wohin der Schnee schon fließt
      const ml = Math.hypot(me.mx, me.my) || 1, w = []; let sum = 0;
      for (const [a, b] of N8) {
        const d = Math.hypot(a, b), j = (y + b) * hw + x + a, dz = z - Z(j); if (dz < 0 || done.has(j)) { w.push(0); continue; }
        const dir = Math.max(0, (a * me.mx + b * me.my) / d / ml), t = Math.tan((Math.atan(dz / (d * res)) + Math.PI / 2) / 2) ** SPREAD * dir;
        w.push(t); sum += t;
      }
      if (!sum) continue;
      N8.forEach(([a, b], n) => {
        const q = me.q * w[n] / sum; if (q < 1e-3) return;
        const d = Math.hypot(a, b), j = (y + b) * hw + x + a, zj = Z(j), L = d * res * 0.95, f = FOR(j), head = me.head - brems(tan, f, me.head - z) * L; if (head <= zj) return;
        const o = open.get(j), e = Math.max(0.1, head - zj) * q;
        const typ = me.typ > z ? me.typ - brems(tanT, f, me.typ - z) * L : -1;
        if (o) { o.q += q; o.mx += a / d * e; o.my += b / d * e; if (head > o.head) { o.head = head; o.path = me.path + L; } o.typ = Math.max(o.typ, typ); }
        else { open.set(j, { q, mx: a / d * e, my: b / d * e, head, typ, path: me.path + L }); push(j); }
      });
    }
    let zt = -1, zb = 1e9, len = 0, zbT = 1e9, lenT = 0, wood = 0, nT = 0; const usual = (v, i) => rel.has(i) || v.typ > Z(i);
    cells.forEach((v, i) => { const z = Z(i); v.path += res; if (rel.has(i)) zt = Math.max(zt, z); zb = Math.min(zb, z); len = Math.max(len, v.path); v.t = usual(v, i) ? 1 : 0; if (v.t && !rel.has(i)) { nT++; if (FOR(i) >= 0.5) wood++; } if (v.t) { lenT = Math.max(lenT, v.path); zbT = Math.min(zbT, z); } });
    // Fläche als Streifen in Viertel-Zellgröße (glatterer Rand); d = Weg ab Anriss für die Animation
    const F = [], xy = (x, y) => { const my = meta.my0 + y * 2 / meta.h * (meta.my1 - meta.my0); return [(meta.mx0 + x * 2 / meta.w * (meta.mx1 - meta.mx0)) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180 / Math.PI]; };
    const has = (x, y) => cells.get(y * hw + x), M = (x, y) => has(x, y) ? 1 : 0;
    const xs = [], ys = []; cells.forEach((v, i) => { xs.push(i % hw); ys.push(Math.floor(i / hw)); });
    const X0 = Math.min(...xs) - 1, X1 = Math.max(...xs) + 1, Y0 = Math.min(...ys) - 1, Y1 = Math.max(...ys) + 1;
    const U = 4;
    for (let Y = Y0 * U; Y < (Y1 + 1) * U; Y++) {
      let run = null; const end = X => { if (run) { const a = xy(run.x / U, Y / U), b = xy(X / U, (Y + 1) / U); F.push({ type: 'Feature', properties: { d: run.d, r: run.r, t: run.t }, geometry: { type: 'Polygon', coordinates: [[a, [b[0], a[1]], b, [a[0], b[1]], a]] } }); run = null; } };
      const v = (Y + 0.5) / U - 0.5, y = Math.floor(v), fy = v - y;
      for (let X = X0 * U; X <= (X1 + 1) * U; X++) {
        const u = (X + 0.5) / U - 0.5, x = Math.floor(u), fx = u - x, nx = fx < 0.5 ? x : x + 1, ny = fy < 0.5 ? y : y + 1;
        const m = (M(x, y) * (1 - fx) + M(x + 1, y) * fx) * (1 - fy) + (M(x, y + 1) * (1 - fx) + M(x + 1, y + 1) * fx) * fy;
        const k = X < (X1 + 1) * U && m >= 0.45 ? has(nx, ny) || has(x, y) || has(x + 1, y) || has(x, y + 1) || has(x + 1, y + 1) : null;
        const d = k ? Math.round(k.path / 40) * 40 : 0, r = k && rel.has(ny * hw + nx) ? 1 : 0, t = k ? k.t : 0;
        if (run && (!k || run.d !== d || run.r !== r || run.t !== t)) end(X);
        if (k && !run) run = { x: X, d, r, t };
      }
    }
    return { geo: { type: 'FeatureCollection', features: F }, len: Math.round(len), drop: Math.round(zt - zb), lenT: Math.round(lenT), dropT: Math.round(zt - zbT), cm, size, vol: S.vol, steep: s0.steep, edge, prot: own, wood: nT ? wood / nT : 0,
      from: coordOf(x0 * 2, y0 * 2), hits: c => { const t = at(c), k = t && cells.get(Math.min(hh - 1, t.y >> 1) * hw + Math.min(hw - 1, t.x >> 1)); return k ? (k.t ? 2 : 1) : 0; } };
  }

  // ---------- Kartenschicht (Neigung oder Risiko) ----------
  let canvas = null, shown = null, full = false, opacity = 0.6;
  function overlay(map, mode) {
    if (!px) return;
    const subtle = mode === 'slope-subtle'; if (subtle) mode = 'slope'; // Normalzustand der Karte: Neigung nur zart
    if (!canvas) { canvas = document.createElement('canvas'); canvas.width = meta.w; canvas.height = meta.h; }
    const cx = canvas.getContext('2d'), out = cx.createImageData(meta.w, meta.h), o = out.data, W = meta.w, H = meta.h;
    const put = (i, c, a) => { o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = a; };
    if (mode === 'slope') {
      const SL = [[45, [123, 31, 162]], [40, [213, 0, 0]], [35, [245, 124, 0]], [30, [253, 216, 53]]];
      for (let i = 0; i < px.length; i += 4) if (px[i] >= 30) put(i, SL.find(z => px[i] >= z[0])[1], 190);
    } else {
      const RC = [null, [253, 216, 53], [245, 124, 0], [213, 0, 0], [110, 0, 30]];
      // Gefahr hängt nur von Region, Höhe, Ausrichtung und Neigung ab → wirksame Stufe je Kombination einmal rechnen, dann nachschlagen
      const REG = new Map(), effs = [], clsA = new Int8Array(W * H), sizeA = [], regA = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) {
        let last = -1, ri = 0;
        for (let x = 0; x < W; x++) {
          const k = y * W + x, s = hang ? hang[k * 2] : px[k * 4];
          if ((x >> 3) !== last) { last = x >> 3; const c = coordOf(x, y), id = regionOf(c); if (!REG.has(id)) { REG.set(id, REG.size); effs.push({ b: bulletinFor(c), m: new Array(64 * 256) }); } ri = REG.get(id); }
          regA[k] = ri;
          if (s < 25 || !effs[ri].b) continue;
          const ez = px[k * 4 + 2], dir = hang ? hang[k * 2 + 1] >> 2 : (Math.round(px[k * 4 + 1] / 32) % 8) * 8, mk = dir * 256 + ez;
          let e = effs[ri].m[mk]; if (e === undefined) { e = effective(effs[ri].b, ez * 20, dir); effs[ri].m[mk] = e; if (e) sizeA[ri] = e.size; }
          const cls = shield(clsOf(score(e, s), s, px[k * 4]), prot(half(x, y)), e ? e.lvl : 0); clsA[k] = cls;
          if (cls > 0) put(k * 4, RC[cls], 130 + cls * 25);
        }
      }
      // Auslauf unter Hängen mit hoher Gefahr: blau gestreift, nur wo der Hang selbst nicht schon gefärbt ist
      if (aus) for (let y = 0; y < hh * 2; y++) for (let x = 0; x < hw * 2; x++) {
        const k = y * W + x; if (clsA[k] >= 2) continue;
        const i = ((y >> 1) * hw + (x >> 1)) * 3, ang = aus[i + 2]; if (!ang) continue;
        const sx = ((x >> 1) + aus[i] - 128) * 2, sy = ((y >> 1) + aus[i + 1] - 128) * 2, q = sy * W + sx;
        if (Math.max(clsA[q], clsA[q + 1], clsA[q + W], clsA[q + W + 1]) >= 3 && ang >= REACH[sizeA[regA[q]] || 2]) put(k * 4, [57, 73, 200], (x + y) % 8 < 4 ? 190 : 80);
      }
    }
    cx.putImageData(out, 0, 0);
    // Als Kacheln ausliefern (Bild-/Canvas-Quellen werden im 3D-Gelände nur teilweise gezeichnet)
    ovVersion++;
    if (map.getLayer('terrain-ov')) map.removeLayer('terrain-ov');
    if (map.getSource('terrain-ov')) map.removeSource('terrain-ov');
    map.addSource('terrain-ov', { type: 'raster', tiles: [`skiov://{z}/{x}/{y}?v=${ovVersion}`], tileSize: 256, minzoom: 9, maxzoom: 16,
      bounds: [meta.corners[0][0], meta.corners[2][1], meta.corners[2][0], meta.corners[0][1]] });
    map.addLayer({ id: 'terrain-ov', type: 'raster', source: 'terrain-ov', paint: { 'raster-opacity': opacity = subtle ? 0.22 : 0.6, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'piste-areas');
    shown = mode; full = !subtle;
  }
  let ovVersion = 0;
  // Aus der Nähe (ab Zoom 14) wird die Neigung direkt aus den Höhenkacheln gerechnet, die das 3D-Gelände ohnehin lädt: 6,5 statt 13 m je
  // Bildpunkt und scharfe Grenzen statt verwaschener Flecken (Flo 27.12.: „überarbeite auch die Genauigkeit“). Gefahr bleibt am Raster.
  async function slopeFine(url, z, x, y, pt) {
    const mk = n => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), { width: n, height: n });
    const C = self.a2bSlope || (self.a2bSlope = { h: new Map(), s: new Map() }), k = Math.pow(2, z - 14), tx = Math.floor(x / k), ty = Math.floor(y / k), key = tx + '/' + ty;
    const memo = (m, id, max, f) => { let p = m.get(id); if (!p) { p = f(); m.set(id, p); p.catch(() => m.delete(id)); if (m.size > max) m.delete(m.keys().next().value); } return p; };
    const load = (X, Y) => memo(C.h, X + '/' + Y, 30, async () => {
      const res = await fetch(url.replace('{x}', X).replace('{y}', Y)); if (!res.ok) throw new Error('dem ' + res.status);
      const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), g = mk(256).getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, 256, 256).data, H = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) H[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      return H;
    });
    // Höhen mit 2 und Neigung mit 1 Bildpunkt Rand aus den Nachbarkacheln (lädt das Gelände auch), sonst sieht man die Kachelkanten
    const { S, H } = await memo(C.s, key, 16, async () => {
      const soft = p => p.catch(() => null), [M, w, e, n, u] = await Promise.all([load(tx, ty), soft(load(tx - 1, ty)), soft(load(tx + 1, ty)), soft(load(tx, ty - 1)), soft(load(tx, ty + 1))]);
      const H = new Float32Array(260 * 260), S = new Float32Array(258 * 258), mpp = 40075016.7 / Math.cosh(Math.PI * (1 - 2 * (ty + 0.5) / 16384)) / (256 * 16384);
      const cl = v => Math.max(0, Math.min(255, v)), get = (i, j) => { // fehlt der Nachbar: Gefälle am Rand fortsetzen
        const N = i < 0 ? w : i > 255 ? e : j < 0 ? n : j > 255 ? u : M, out = (i < 0 || i > 255) && (j < 0 || j > 255);
        if (N && !out) return N[((j + 256) % 256) * 256 + (i + 256) % 256];
        const a = cl(i), b = cl(j); return 2 * M[b * 256 + a] - M[cl(2 * b - j) * 256 + cl(2 * a - i)];
      };
      for (let j = -2; j < 258; j++) for (let i = -2; i < 258; i++) H[(j + 2) * 260 + i + 2] = i >= 0 && j >= 0 && i < 256 && j < 256 ? M[j * 256 + i] : get(i, j);
      for (let j = 0; j < 258; j++) for (let i = 0; i < 258; i++) { const q = (j + 1) * 260 + i + 1; S[j * 258 + i] = Math.atan(Math.hypot(H[q + 1] - H[q - 1], H[q + 260] - H[q - 260]) / 2 / mpp) * 57.29578; }
      return { S, H };
    });
    const at = (A, u, v) => { // bilinear zwischen den Messpunkten; r = Rand des Feldes
      const r = A === H ? 2 : 1, W = 256 + 2 * r; u = Math.max(0, Math.min(W - 1.001, u - 0.5 + r)); v = Math.max(0, Math.min(W - 1.001, v - 0.5 + r)); const i = u | 0, j = v | 0, a = u - i, b = v - j, q = j * W + i;
      return (A[q] * (1 - a) + A[q + 1] * a) * (1 - b) + (A[q + W] * (1 - a) + A[q + W + 1] * a) * b;
    };
    if (pt) { const w = at(H, pt[0] + 1, pt[1]) - at(H, pt[0] - 1, pt[1]), n = at(H, pt[0], pt[1] + 1) - at(H, pt[0], pt[1] - 1); return { slope: Math.round(at(S, pt[0], pt[1])), ele: Math.round(at(H, pt[0], pt[1])), dir: (Math.atan2(-w, n) * 57.29578 + 360) % 360 }; }
    const cv = mk(256), g = cv.getContext('2d'), out = g.createImageData(256, 256), o = out.data, x0 = (x % k) * 256 / k, y0 = (y % k) * 256 / k;
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
      const s = at(S, x0 + (i + 0.5) / k, y0 + (j + 0.5) / k); if (s < 29.5) continue;
      const c = s >= 45 ? [123, 31, 162] : s >= 40 ? [213, 0, 0] : s >= 35 ? [245, 124, 0] : [253, 216, 53], q = (j * 256 + i) * 4;
      o[q] = c[0]; o[q + 1] = c[1]; o[q + 2] = c[2]; o[q + 3] = 190 * Math.min(1, s - 29.5); // unterste Grenze weich
    }
    g.putImageData(out, 0, 0);
    const b = cv.convertToBlob ? await cv.convertToBlob({ type: 'image/png' }) : await new Promise(r => cv.toBlob(r, 'image/png'));
    return b.arrayBuffer();
  }
  let fineW = null, fineN = 0; const fineQ = new Map();
  try {
    if (typeof OffscreenCanvas !== 'undefined' && new OffscreenCanvas(1, 1).getContext('2d')) {
      fineW = new Worker(URL.createObjectURL(new Blob([slopeFine.toString() + '\nonmessage = async e => { const { id, url, z, x, y } = e.data; try { const buf = await slopeFine(url, z, x, y); postMessage({ id, buf }, [buf]); } catch (err) { postMessage({ id, err: String(err) }); } };'], { type: 'text/javascript' })));
      fineW.onmessage = e => { const w = fineQ.get(e.data.id); if (!w) return; fineQ.delete(e.data.id); e.data.err ? w.rej(new Error(e.data.err)) : w.res(e.data.buf); };
      fineW.onerror = () => { fineW = null; fineQ.forEach(w => w.rej(new Error('worker'))); fineQ.clear(); };
    }
  } catch (e) { fineW = null; }
  function slopeTile(z, x, y) {
    const url = DEM_URL.replace('{z}', 14);
    return fineW ? new Promise((res, rej) => { const id = ++fineN; fineQ.set(id, { res, rej }); fineW.postMessage({ id, url, z, x, y }); }) : slopeFine(url, z, x, y);
  }
  // Neigung, Ausrichtung, Höhe an einer Stelle aus den feinen Höhendaten; null = nicht erreichbar
  async function fine(c) {
    const m = maplibregl.MercatorCoordinate.fromLngLat(c), u = m.x * 16384, v = m.y * 16384, x = Math.floor(u), y = Math.floor(v);
    try { const r = await Promise.race([slopeFine(DEM_URL.replace('{z}', 14), 14, x, y, [(u - x) * 256, (v - y) * 256]), new Promise((a, b) => setTimeout(b, 3000))]); return { slope: r.slope, ele: r.ele, asp: Math.round(r.dir / 45) % 8 }; } catch (e) { return null; }
  }
  // Kachel z/x/y aus dem Overlay-Canvas schneiden
  maplibregl.addProtocol('skiov', async (params) => {
    const m = /skiov:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
    const z = +m[1], x = +m[2], y = +m[3], n = Math.pow(2, z);
    if (z >= 14 && shown === 'slope') try { return { data: await slopeTile(z, x, y) }; } catch (e) { /* kein Netz: Raster unten */ }
    const tx0 = x / n, tx1 = (x + 1) / n, ty0 = y / n, ty1 = (y + 1) / n;
    const sx = (tx0 - meta.mx0) / (meta.mx1 - meta.mx0) * meta.w, sw = (tx1 - tx0) / (meta.mx1 - meta.mx0) * meta.w;
    const sy = (ty0 - meta.my0) / (meta.my1 - meta.my0) * meta.h, sh = (ty1 - ty0) / (meta.my1 - meta.my0) * meta.h;
    const t = document.createElement('canvas'); t.width = t.height = 256;
    const g = t.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    // Quellbereich auf das Bild begrenzen (Safari zeichnet sonst nichts)
    const cx0 = Math.max(0, sx), cy0 = Math.max(0, sy), cx1 = Math.min(meta.w, sx + sw), cy1 = Math.min(meta.h, sy + sh);
    if (cx1 > cx0 && cy1 > cy0) g.drawImage(canvas, cx0, cy0, cx1 - cx0, cy1 - cy0, (cx0 - sx) / sw * 256, (cy0 - sy) / sh * 256, (cx1 - cx0) / sw * 256, (cy1 - cy0) / sh * 256);
    const blob = await new Promise(r => t.toBlob(r, 'image/png'));
    return { data: await blob.arrayBuffer() };
  });
  function hideOverlay(map) { if (map.getLayer('terrain-ov')) map.setLayoutProperty('terrain-ov', 'visibility', 'none'); shown = null; full = false; }

  return { fine, load, reload, loadHang, loadWind, setWind, drift, get windAt() { return windAt; }, ready, grid, at, profile, loadAvalanche, dangerAt, risk, worst, simulate, slab, layer, effective, score, clsOf, shield, REACH, isStale, bulletinFor, TEND_DE, overlay, hideOverlay, get shown() { return shown; }, get opacity() { return opacity; }, get full() { return full; }, get bulletins() { return bulletins; },
    ASP_DE, LEVEL_DE, LEVEL_COL, PROB_DE, RISK_DE, RISK_COL, REGION_DE, regionOf };
})();
