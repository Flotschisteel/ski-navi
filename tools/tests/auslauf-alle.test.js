// Auslauf über alle Hänge: Stichprobe in jedem Gebiet × vier Schichtdicken, sucht zu breite, zu lange oder leere Simulationen. Lokal: python3 -m http.server 8765 in app/
// Breiter als 3,5-mal wird es fast nur, wo sich eine Lawine auf zwei Rinnen aufteilt (nachgesehen 27.12.2026)
// N=<Hänge je Gebiet> (Standard 1500). Ohne Wald gerechnet (Eichung der Auslaufwinkel); WALD=1 rechnet mit Wald + Verbauung, dann ohne Längenvergleich (Wald kürzt gewollt, Test schutz.test.js)
const { chromium } = require('playwright'); const N = +process.env.N || 1500;
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
(async () => {
  const b = await chromium.launch(), PARTS = 2;
  const run = async (area, part) => {
    const p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); await p.addInitScript(a => { localStorage.setItem('skinavi.lang', 'de'); localStorage.setItem('skinavi.terms', '2'); localStorage.setItem('skinavi.area', a); }, area); if (process.env.WALD) await p.addInitScript(() => localStorage.setItem('skinavi.riskMe', '1'));
    await p.route(/^https?:\/\/(?!localhost)/, r => r.fulfill({ status: 404, body: '' })); await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(800);
    return p.evaluate(async ([n, part, parts]) => {
      await SkiTerrain.loadHang(); let seed = 7 + part; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, B = AREA.box, out = []; let tries = 0;
      const m = 111320, cl = Math.cos((B[1] + B[3]) / 2 * Math.PI / 180);
      while (out.length < n / parts * 4 && tries++ < n * 60) {
        const c = [B[0] + rnd() * (B[2] - B[0]), B[1] + rnd() * (B[3] - B[1])], t = SkiTerrain.at(c); if (!t || t.steep < 30 || t.slope < 28 || t.ele < 1500) continue;
        for (const k of [20, 45, 80, 170]) {
          const r = await SkiTerrain.simulate(c, k); if (!r) { out.push({ k, c, none: 1 }); continue; }
          // Breite quer zur Bahn: Anriss und Lawine auf die Achse senkrecht zur Hauptrichtung (Anriss → Schwerpunkt) legen; 10 Abschnitte entlang der Bahn
          let ha = 0, hr = 0; const pt = [];
          for (const f of r.geo.features) { const q = f.geometry.coordinates[0], x0 = (q[0][0] - c[0]) * m * cl, x1 = (q[1][0] - c[0]) * m * cl, y = ((q[0][1] + q[2][1]) / 2 - c[1]) * m, a = (x1 - x0) * Math.abs(q[2][1] - q[1][1]) * m, P = f.properties; ha += a; if (P.r) hr += a; for (let x = x0 + 3; x < x1; x += 6) pt.push([x, y, P.r, P.t]); }
          const mid = z => [0, 1].map(i => z.reduce((s, v) => s + v[i], 0) / Math.max(1, z.length)), R = pt.filter(v => v[2]), F = pt.filter(v => !v[2]); if (!F.length) { out.push({ k, c, len: r.len, lenT: r.lenT, w: 0, wt: 0, wr: 52, ratio: 1, edge: r.edge }); continue; }
          const A = mid(R), E = mid(F), L = Math.hypot(E[0] - A[0], E[1] - A[1]) || 1, u = [(E[0] - A[0]) / L, (E[1] - A[1]) / L], wide = z => { if (!z.length) return 0; const s = {}; for (const v of z) { const g = Math.floor((v[0] * u[0] + v[1] * u[1]) / 50), o = -v[0] * u[1] + v[1] * u[0]; const e = s[g] = s[g] || new Set(); e.add(Math.floor(o / 8)); } return Math.max(...Object.values(s).map(e => e.size * 8)); };
          const w = wide(F), wt = wide(F.filter(v => v[3])), wr = Math.max(52, wide(R));
          out.push({ k, c, len: r.len, lenT: r.lenT, w: Math.round(w), wt: Math.round(wt), wr: Math.round(wr), ratio: Math.round(ha / Math.max(1, hr) * 10) / 10, edge: r.edge });
        }
      }
      return out;
    }, [N, part, PARTS]);
  };
  for (const area of ['arlberg', 'flachau']) {
    const t0 = Date.now(), all = (await Promise.all([0, 1].map(i => run(area, i)))).flat(); console.log(`\n${area}: ${all.length} Simulationen, ${Math.round((Date.now() - t0) / 1000)} s`);
    for (const k of [20, 45, 80, 170]) {
      const z = all.filter(x => x.k === k && !x.none && !x.edge), Q = (f, q) => { const s = z.map(f).sort((a, b) => a - b); return Math.round(s[Math.floor(q * (s.length - 1))] * 10) / 10; }, S = f => [0.1, 0.5, 0.9, 0.99, 1].map(q => Q(f, q)).join(' / ');
      console.log(`Schicht ${k} cm (n=${z.length}, leer ${all.filter(x => x.k === k && x.none).length}) 10/50/90/99/100 %:`); console.log('  Länge weit   ' + S(x => x.len)); console.log('  Länge üblich ' + S(x => x.lenT)); console.log('  Breite max   ' + S(x => x.w)); console.log('  Breite üblich / Anrissbreite ' + S(x => x.wt / x.wr)); console.log('  Breite/Anrissbreite ' + S(x => x.w / x.wr)); console.log('  Fläche/Anriss ' + S(x => x.ratio));
      const wide = z.slice().sort((a, b) => b.w / b.wr - a.w / a.wr)[0]; console.log('  breiteste: ' + JSON.stringify(wide));
      const lim = { 20: [20, 80], 45: [90, 230], 80: [280, 650], 170: [650, 1800] }[k], med = Q(x => x.lenT, 0.5); // rund um die Mittelwerte von 13.802 Lawinen bei Davos: 37 / 144 / 430 / 1.196 m (dort ist die Klasse über die Länge festgelegt, sehr große darum eher zu lang)
      if (!process.env.WALD) ok(med >= lim[0] && med <= lim[1], `${area} Schicht ${k} cm: übliche Länge im Mittel ${med} m passt zu den gemessenen Lawinen`);
      ok(Q(x => x.wt / x.wr, 0.98) <= 4 && Q(x => x.w / x.wr, 0.5) <= 1.7, `${area} Schicht ${k} cm: üblicher Auslauf in 98 % höchstens 4-mal so breit wie der Anriss, weitester im Mittel höchstens 1,7-mal`);
      ok(z.every(x => x.lenT <= x.len), `${area} Schicht ${k} cm: üblicher Auslauf nie weiter als der weiteste`);
    }
  }
  await b.close(); process.exit(fail ? 1 : 0);
})();
