// Simulation gegen echte Lawinen am Arlberg (ohne Browser). Aufruf: node tools/tests/echte-lawinen.test.js   (REF=<commit> rechnet mit dem alten Stand von terrain.js und den alten Daten)
// Quellen: Winterberichte Lawinenwarndienst Tirol 1999/2000 und 2004–2007, Vorarlberg 2004/05, alpinesicherheit.at (Törli 4.2.2023), Seekopf 12.12.2026.
// Die Berichte nennen Ort, Höhe, Richtung, Neigung, Länge × Breite und Anrisshöhe, aber keine Koordinaten: gerechnet wird an bis zu 30 passenden Hangstellen im Umkreis, verglichen wird der Mittelwert.
// cm: bei „bis x cm“ rund zwei Drittel davon (mittlere Dicke). Länge = ganze Bahn entlang des Hangs, Breite = Anriss.
const fs = require('fs'), vm = require('vm'), path = require('path'), cp = require('child_process');
const REF = process.env.REF, root = path.join(__dirname, '../..');
const file = (f, enc) => { const b = REF && !/areas|dem\.js/.test(f) ? cp.execFileSync('git', ['show', REF + ':app/' + f], { cwd: root, maxBuffer: 1 << 27 }) : fs.readFileSync(path.join(root, 'app', f)); return enc ? b.toString('utf8') : b; };
let fail = 0; const ok = (c, t) => { console.log((c ? 'OK   ' : 'FAIL ') + t); if (!c) fail++; };
const fetchF = async u => { u = String(u); if (!u.startsWith('http://x/')) throw new Error('offline'); const b = file(u.slice(9)); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length), json: async () => JSON.parse(b) }; };
const ctx = vm.createContext({ fetch: u => fetchF(String(u).startsWith('http') ? u : 'http://x/' + u), URL, URLSearchParams, AbortController, setTimeout, clearTimeout, DecompressionStream, Response, Blob, console, location: { search: '', href: 'http://x/' }, localStorage: { getItem: k => k === 'skinavi.riskMe' ? '1' : null, setItem() {} }, document: {}, I18N: { lang: 'de' }, riskOn: () => true, maplibregl: { addProtocol() {} } });
vm.runInContext(file('areas.js', 1) + file('dem.js', 1) + (process.env.SP ? file('terrain.js', 1).replace(/SPREAD = [0-9.]+/, 'SPREAD = ' + process.env.SP).replace(/LONG = [0-9.]+/, 'LONG = ' + (process.env.LO || 1.26)) : file('terrain.js', 1)) + '\nglobalThis.T = SkiTerrain; globalThis.A = AREA;', ctx);
const T = ctx.T;
// Name, Ort, Umkreis m, Höhe, Richtung (0–63), Neigung, Länge, Breite, cm
const C = [
  ['Hinterer Rendl ONO', [10.2909, 47.1040], 900, 2200, 12, 35, 500, 400, 130],
  ['Hinterer Rendl W', [10.2909, 47.1040], 900, 2200, 48, 35, 500, 200, 65],
  ['Schindlerkar O', [10.2240, 47.1510], 700, 2500, 16, 40, 250, 30, 50],
  ['Rossfallalpe W', [10.2670, 47.0935], 900, 2100, 48, 35, 150, 30, 50],
  ['Wildebene SO', [10.1803, 47.0958], 900, 2550, 24, 40, 600, 40, 50],
  ['Gampberg NO', [10.2720, 47.1080], 1000, 2380, 8, 45, 400, 20, 140],
  ['Gampberg SW', [10.2720, 47.1080], 1000, 2400, 40, 34, 500, 100, 105],
  ['Törli/Kapall O', [10.2478, 47.1491], 900, 2060, 16, 37, 550, 57, 65],
  ['Kapall O (klein)', [10.2478, 47.1491], 900, 2130, 16, 37, 40, 30, 40],
  ['Auenfeldmulde SW', [10.1368, 47.2393], 1200, 1960, 40, 35, 170, 15, 120],
  ['Seekopf (Zürs)', [10.1440, 47.1754], 200, 0, 16, 37, 400, 80, 70] // Höhe nicht genannt, 12.12.2026, Dicke angenommen
];
const M = 111320, cl = Math.cos(47.15 * Math.PI / 180), med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
// Breite quer zur Hauptrichtung: größte Ausdehnung in 25-m-Abschnitten entlang der Bahn
function width(r, c, rel) {
  const P = r.geo.features.filter(f => f.properties.t || f.properties.r).map(f => { const q = f.geometry.coordinates[0]; return { x0: (q[0][0] - c[0]) * M * cl, x1: (q[1][0] - c[0]) * M * cl, y: ((q[0][1] + q[2][1]) / 2 - c[1]) * M, r: f.properties.r }; });
  const mid = z => { let a = 0, x = 0, y = 0; for (const v of z) { const w = v.x1 - v.x0; a += w; x += w * (v.x0 + v.x1) / 2; y += w * v.y; } return [x / a, y / a]; };
  const R = P.filter(v => v.r), F = P.filter(v => !v.r), a = mid(R), b = F.length ? mid(F) : [a[0], a[1] - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], s = {};
  for (const v of rel ? R : P) for (const x of [v.x0, v.x1]) { const k = Math.floor((x * u[0] + v.y * u[1]) / 25), n = x * u[1] - v.y * u[0]; (s[k] = s[k] || [1e9, -1e9]); s[k][0] = Math.min(s[k][0], n); s[k][1] = Math.max(s[k][1], n); }
  return Math.max(...Object.values(s).map(v => v[1] - v[0]));
}
(async () => {
  await T.load(); await T.loadHang(); const t0 = Date.now(), len = [], wid = [];
  console.log('Lawine                 echt L×B      üblich   weitester  Anriss  Lawine breit  (Stellen)');
  for (const [n, c, rad, ele, dir, st, L, B, cm] of C) {
    let pts = []; { for (let y = -rad; y <= rad; y += 30) for (let x = -rad; x <= rad; x += 30) { if (x * x + y * y > rad * rad) continue; const p = [c[0] + x / M / cl, c[1] + y / M], t = T.at(p); if (t && (!ele || Math.abs(t.ele - ele) <= 80) && Math.abs(((t.dir - dir + 96) % 64) - 32) <= (ele ? 6 : 10) && Math.abs(t.steep - st) <= (ele ? 4 : 7) && t.slope >= 28) pts.push(p); } const k = Math.max(1, pts.length / 30); pts = Array.from({ length: Math.min(30, pts.length) }, (_, i) => pts[Math.floor(i * k)]); }

    const R = []; for (const p of pts) { const r = await T.simulate(p, cm); if (r) R.push({ t: r.wayT || r.lenT, f: r.way || r.len, a: width(r, p, 1), w: width(r, p, 0) }); }
    if (!R.length) { console.log(n.padEnd(22) + ' keine passende Stelle gefunden'); continue; }
    const q = k => Math.round(med(R.map(x => x[k])));
    console.log(`${n.padEnd(22)} ${(L + '×' + B).padEnd(12)} ${String(q('t')).padStart(6)} ${String(q('f')).padStart(10)} ${String(q('a')).padStart(8)} ${String(q('w')).padStart(10)}      (${R.length}, ${cm} cm)`);
    len.push([q('t') / L, q('f') / L]); wid.push(q('w') / B);
  }
  const g = a => Math.exp(a.reduce((s, x) => s + Math.log(x), 0) / a.length), inR = len.filter(([a, b]) => b >= 0.8 && a <= 1.25).length;
  console.log(`Mittel (geometrisch): üblich ${g(len.map(x => x[0])).toFixed(2)}× echt · weitester ${g(len.map(x => x[1])).toFixed(2)}× echt · Breite ${g(wid).toFixed(2)}× echt · Länge zwischen üblich und weitestem (±25 %): ${inR} von ${len.length} · ${Date.now() - t0} ms`);
  if (!REF) ok(len.length >= 9 && g(len.map(x => x[0])) < 1.3 && g(len.map(x => x[1])) > 0.8, 'Länge passt im Mittel zu den echten Lawinen');
  process.exit(fail ? 1 : 0);
})();
