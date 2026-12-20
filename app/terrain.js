'use strict';
// SkiNavi: Hangneigung, Ausrichtung, Höhe aus vorberechnetem Gelände-Raster + Lawinenlage (EAWS/avalanche.report) + Risiko-Hinweis
const SkiTerrain = (() => {
  const ASP = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const ASP_DE = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];
  let meta = null, px = null, loading = null;
  const merc = (lon, lat) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2];

  function load() {
    if (loading) return loading;
    loading = (async () => {
      meta = await (await fetch('data/terrain.json')).json();
      const img = new Image(); img.src = 'data/terrain.png'; await img.decode();
      const cv = document.createElement('canvas'); cv.width = meta.w; cv.height = meta.h;
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
      px = cx.getImageData(0, 0, meta.w, meta.h).data;
      const [a, b] = [merc(...meta.corners[0]), merc(...meta.corners[2])];
      meta.mx0 = a[0]; meta.my0 = a[1]; meta.mx1 = b[0]; meta.my1 = b[1];
      return true;
    })();
    return loading;
  }
  // Wert an einer Stelle: Neigung (°), Ausrichtung (0..7), Höhe (m)
  const ready = () => !!px;
  function at(c) {
    if (!px) return null;
    const [mx, my] = merc(c[0], c[1]);
    const x = Math.floor((mx - meta.mx0) / (meta.mx1 - meta.mx0) * meta.w), y = Math.floor((my - meta.my0) / (meta.my1 - meta.my0) * meta.h);
    if (x < 0 || y < 0 || x >= meta.w || y >= meta.h) return null;
    const i = (y * meta.w + x) * 4;
    return { slope: px[i], asp: Math.round(px[i + 1] / 32) % 8, ele: px[i + 2] * 20 };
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
  let bulletins = null, avLoading = null;
  // grobe Zuordnung Arlberg → Warnregion (Grenze Tirol/Vorarlberg am Arlbergpass)
  function regionOf(c) {
    if (c[0] < 10.205) return c[1] < 47.15 ? 'AT-08-04' : (c[1] > 47.235 ? 'AT-08-03-01' : 'AT-08-03-02');
    return c[1] < 47.122 ? 'AT-07-10' : 'AT-07-07';
  }
  const REGION_DE = { 'AT-08-04': 'Verwall West (Stuben, Sonnenkopf)', 'AT-08-03-02': 'Lechquellengebirge (Lech, Zürs)', 'AT-08-03-01': 'Lechtaler Alpen Vbg. (Warth, Schröcken)', 'AT-07-10': 'Verwall Mitte (Rendl)', 'AT-07-07': 'Lechtaler Alpen West (St. Anton, St. Christoph)' };
  function loadAvalanche() {
    if (avLoading) return avLoading;
    avLoading = (async () => {
      const day = o => { const t = new Date(Date.now() + o * 864e5); return t.toISOString().slice(0, 10); };
      const all = [];
      // zuerst die deutschen Original-Berichte der Warndienste (Tirol über avalanche.report, Vorarlberg über lawinen-warnung.eu)
      const lg = I18N.lang === 'de' ? 'de' : 'en'; // Originaltext gibt es auf Deutsch und Englisch
      for (const u of [`https://static.avalanche.report/bulletins/latest/AT-07_${lg}_CAAMLv6.json`, `https://static.lawinen-warnung.eu/bulletins/latest/AT-08_${lg}_CAAMLv6.json`]) {
        try { const j = await (await fetch(u)).json(); all.push(...(j.bulletins || [])); } catch (e) {}
      }
      const covered = id => all.some(b => b.regions.some(r => r.regionID.startsWith(id)) && b.validTime && Date.parse(b.validTime.startTime) <= Date.now() && Date.now() < Date.parse(b.validTime.endTime));
      if (!covered('AT-07') || !covered('AT-08')) for (const d of [day(0), day(1)]) for (const r of ['AT-07', 'AT-08']) {
        if (covered(r)) continue;
        try { const j = await (await fetch(`https://static.avalanche.report/eaws_bulletins/${d}/${d}-${r}.json`)).json(); all.push(...(j.bulletins || [])); } catch (e) {}
      }
      const now = Date.now();
      bulletins = all.filter(b => b.validTime && Date.parse(b.validTime.startTime) <= now && now < Date.parse(b.validTime.endTime));
      if (!bulletins.length) bulletins = all; // Notfall: was da ist
      return bulletins.length > 0;
    })();
    return avLoading;
  }
  const bound = v => v == null ? null : (v === 'treeline' ? 1900 : +v);
  const inElev = (e, ele) => !e || ((bound(e.lowerBound) == null || ele >= bound(e.lowerBound)) && (bound(e.upperBound) == null || ele < bound(e.upperBound)));
  function bulletinFor(c) {
    if (!bulletins) return null;
    const id = regionOf(c);
    return bulletins.find(b => b.regions.some(r => r.regionID === id)) || bulletins.find(b => b.regions.some(r => id.startsWith(r.regionID)));
  }
  function dangerAt(c, ele, asp) {
    const b = bulletinFor(c);
    if (!b) return null;
    const pm = new Date().getHours() >= 12;
    let lvl = 0;
    for (const r of b.dangerRatings || []) {
      if (r.validTimePeriod === (pm ? 'earlier' : 'later')) continue;
      if (inElev(r.elevation, ele)) lvl = Math.max(lvl, LEVEL[r.mainValue] || 0);
    }
    const probs = (b.avalancheProblems || []).filter(p => p.problemType !== 'favourable_situation' && inElev(p.elevation, ele) && (!p.aspects || p.aspects.includes(ASP[asp])));
    return { level: lvl, problems: probs.map(p => PROB_DE[p.problemType] || p.problemType), trig: probs.some(p => p.problemType !== 'gliding_snow'), region: REGION_DE[regionOf(c)] || regionOf(c), b };
  }
  // Vereinfachte Reduktionsmethode (Munter): Gefahrenpotenzial / Reduktionsfaktoren. Nur Hinweis!
  function risk(c, t) {
    if (!t) return null;
    const d = dangerAt(c, t.ele, t.asp);
    if (!d || !d.level) return null;
    const dp = Math.pow(2, d.level);
    const rfS = t.slope >= 40 ? 1 : t.slope >= 35 ? 2 : t.slope >= 30 ? 3 : 4;
    const rfA = d.trig ? 1 : 2;
    const r = dp / (rfS * rfA);
    const cls = t.slope < 28 ? 0 : r <= 0.5 ? 0 : r <= 1 ? 1 : r <= 2 ? 2 : 3;
    return Object.assign(d, { r, cls, slope: t.slope, asp: t.asp });
  }
  const RISK_DE = ['gering', 'mäßig', 'erhöht', 'hoch'];
  const RISK_COL = ['#2e7d32', '#f9a825', '#ef6c00', '#c62828'];

  // ---------- Kartenschicht (Neigung oder Risiko) ----------
  let canvas = null, shown = null;
  function overlay(map, mode) {
    if (!px) return;
    const subtle = mode === 'risk-subtle'; if (subtle) mode = 'risk'; // dauerhaft an: nur erhöhte/hohe Gefahr zeigen
    if (!canvas) { canvas = document.createElement('canvas'); canvas.width = meta.w; canvas.height = meta.h; }
    const cx = canvas.getContext('2d'), out = cx.createImageData(meta.w, meta.h), o = out.data;
    const SL = [[45, [143, 42, 156]], [40, [224, 27, 36]], [35, [240, 138, 36]], [30, [246, 211, 45]]];
    const RC = [null, [249, 168, 37], [239, 108, 0], [198, 40, 40]];
    // Risiko hängt nur von Region, Höhe, Ausrichtung und Neigung ab → je Kombination einmal rechnen, dann nachschlagen
    // (vorher ~1 Mio. Einzelrechnungen beim Start: 1 s Standbild am PC, am Handy mehrere Sekunden)
    const REG = new Map(), memo = new Int8Array(8 * 8 * 256 * 256).fill(-2);
    for (let y = 0; y < meta.h; y++) {
      // geografische Breite/Länge der Zeile/Spalte nur für Risiko nötig
      const my = meta.my0 + (y + 0.5) / meta.h * (meta.my1 - meta.my0);
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180 / Math.PI;
      for (let x = 0; x < meta.w; x++) {
        const i = (y * meta.w + x) * 4, s = px[i];
        if (s < 28) continue;
        let col = null, a = 150;
        if (mode === 'slope') { if (s >= 30) col = SL.find(z => s >= z[0])[1]; }
        else {
          const lon = (meta.mx0 + (x + 0.5) / meta.w * (meta.mx1 - meta.mx0)) * 360 - 180;
          const reg = regionOf([lon, lat]); let ri = REG.get(reg); if (ri == null) REG.set(reg, ri = REG.size);
          const asp = Math.round(px[i + 1] / 32) % 8, mk = ((ri * 8 + asp) * 256 + px[i + 2]) * 256 + s;
          let cls = memo[mk];
          if (cls === -2) { const rk = risk([lon, lat], { slope: s, asp, ele: px[i + 2] * 20 }); cls = memo[mk] = rk ? rk.cls : -1; }
          if (cls > (subtle ? 2 : 0)) { col = RC[cls]; a = 110 + cls * 35; }
        }
        if (col) { o[i] = col[0]; o[i + 1] = col[1]; o[i + 2] = col[2]; o[i + 3] = a; }
      }
    }
    cx.putImageData(out, 0, 0);
    // Als Kacheln ausliefern (Bild-/Canvas-Quellen werden im 3D-Gelände nur teilweise gezeichnet)
    ovVersion++;
    if (map.getLayer('terrain-ov')) map.removeLayer('terrain-ov');
    if (map.getSource('terrain-ov')) map.removeSource('terrain-ov');
    map.addSource('terrain-ov', { type: 'raster', tiles: [`skiov://{z}/{x}/{y}?v=${ovVersion}`], tileSize: 256, minzoom: 9, maxzoom: 16,
      bounds: [meta.corners[0][0], meta.corners[2][1], meta.corners[2][0], meta.corners[0][1]] });
    map.addLayer({ id: 'terrain-ov', type: 'raster', source: 'terrain-ov', paint: { 'raster-opacity': subtle ? 0.24 : mode === 'risk' ? 0.42 : 0.5, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'piste-areas');
    shown = mode;
  }
  let ovVersion = 0;
  // Kachel z/x/y aus dem Overlay-Canvas schneiden
  maplibregl.addProtocol('skiov', async (params) => {
    const m = /skiov:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
    const z = +m[1], x = +m[2], y = +m[3], n = Math.pow(2, z);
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
  function hideOverlay(map) { if (map.getLayer('terrain-ov')) map.setLayoutProperty('terrain-ov', 'visibility', 'none'); shown = null; }

  return { load, ready, at, profile, loadAvalanche, dangerAt, risk, bulletinFor, TEND_DE, overlay, hideOverlay, get shown() { return shown; }, get bulletins() { return bulletins; },
    ASP_DE, LEVEL_DE, LEVEL_COL, PROB_DE, RISK_DE, RISK_COL, REGION_DE, regionOf };
})();
