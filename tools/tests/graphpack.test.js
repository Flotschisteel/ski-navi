// Vorab gerechnetes Routennetz (data/*.pack) passt zu den Daten und ergibt denselben Graphen. Ohne Browser.
const { execFileSync } = require('child_process'), path = require('path');
console.log(execFileSync('node', [path.join(__dirname, '../graphpack.js'), '--check'], { encoding: 'utf8' }).trim());
const fs = require('fs'), S = require('../../app/graph.js'), src = fs.readFileSync(path.join(__dirname, '../../app/app.js'), 'utf8'), a = src.indexOf('function readPack'), readPack = new Function(src.slice(a, src.indexOf('\n}', a) + 2) + ';return readPack')();
let fail = 0;
for (const f of ['arlberg', 'flachau']) {
  const p = path.join(__dirname, '../../app/data', f), txt = fs.readFileSync(p + '.json', 'utf8'), b = fs.readFileSync(p + '.pack'), buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), h = new Int32Array(buf, 0, 5);
  const segs = () => S.extractSegments(JSON.parse(txt)), t0 = Date.now(), x = S.buildGraph(segs()), t1 = Date.now(), y = S.buildGraph(segs(), readPack(buf, [txt.length, h[4]])), t2 = Date.now();
  const same = JSON.stringify(x.edges) === JSON.stringify(y.edges), used = y.walkPack !== x.walkPack && !y.walkPack.d, stale = readPack(buf, [txt.length + 1, h[4]]) === null;
  console.log((same && used && stale ? 'OK   ' : 'FAIL ') + `${f}: gleicher Graph, ${t1 - t0} → ${t2 - t1} ms, veraltete Datei wird verworfen`); if (!(same && used && stale)) fail++;
}
console.log(fail ? fail + ' Fehler' : 'alle ok'); process.exit(fail ? 1 : 0);
