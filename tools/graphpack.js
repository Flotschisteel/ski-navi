// Fußweg-Lücken des Routennetzes vorab rechnen (am Handy ~1 s beim ersten Start) → app/data/<gebiet>.pack
// Nach jeder Änderung an app/data/arlberg.json, flachau.json oder GRAPH_VER neu laufen lassen: node tools/graphpack.js
// Vergisst man es, passt der Fingerabdruck nicht und die App rechnet selbst (nur langsamer). Mit --check nur prüfen.
const fs = require('fs'), path = require('path'), SkiGraph = require('../app/graph.js'), check = process.argv.includes('--check');
let bad = 0;
for (const a of ['arlberg', 'flachau']) {
  const f = path.join(__dirname, '../app/data', a), txt = fs.readFileSync(f + '.json', 'utf8');
  let h = txt.length; for (let i = 0; i < txt.length; i += 61) h = (h * 31 + txt.charCodeAt(i)) | 0; // wie loadData() in app.js
  const p = SkiGraph.buildGraph(SkiGraph.extractSegments(JSON.parse(txt))).walkPack;
  // Kopf [Fassung, Knoten, Anzahl, Textlänge, Fingerabdruck], dann je Lücke zwei kurze Zahlen: Sprung zum vorigen Start, Abstand zum Ziel
  const o = [], put = x => { x = x < 0 ? -2 * x - 1 : 2 * x; while (x > 127) { o.push(x & 127 | 128); x >>>= 7; } o.push(x); };
  let last = 0; for (let k = 0; k < p.a.length; k++) { put(p.a[k] - last); put(p.b[k] - p.a[k]); last = p.a[k]; }
  const buf = Buffer.concat([Buffer.from(new Int32Array([p.v, p.n, p.a.length, txt.length, h]).buffer), Buffer.from(o)]);
  if (check) { const same = fs.existsSync(f + '.pack') && fs.readFileSync(f + '.pack').equals(buf); console.log((same ? 'OK   ' : 'FAIL ') + a + '.pack passt zu den Pistendaten'); if (!same) bad++; } else { fs.writeFileSync(f + '.pack', buf); console.log(a, p.n, 'Knoten', p.a.length, 'Lücken', buf.length, 'Bytes'); }
}
process.exit(bad ? 1 : 0);
