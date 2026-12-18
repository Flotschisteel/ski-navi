// Plausibilitätstest Routing Arlberg: node test/route.test.js
const G = require('../app/graph.js');
const osm = require('../app/data/arlberg.json');
const t0 = Date.now();
const segs = G.extractSegments(osm);
const g = G.buildGraph(segs);
console.log('Segmente', segs.length, 'Knoten', g.nodes.length, 'Kanten', g.edges.reduce((a, l) => a + l.length, 0), 'Bauzeit ms', Date.now() - t0);
// Testpunkte = Talstationen (aus den Daten, nicht geschätzt)
const bottom = name => { const s = segs.find(x => x.kind === 'lift' && x.name === name); if (!s) throw new Error('Lift fehlt: ' + name); return s.coords[0]; };
const P = {
  'St. Anton (Galzigbahn)': bottom('Galzigbahn'), 'Lech (Rüfikopfbahn)': bottom('Rüfikopfbahn I'), 'Zürs (Trittkopfbahn)': bottom('Trittkopfbahn I'),
  'Warth (Dorfbahn)': bottom('Dorfbahn Warth'), 'Stuben (Albonabahn)': bottom('Albonabahn I'), 'Rendl (Rendlbahn)': bottom('Rendlbahn')
};
let fail = 0;
function run(a, b, md, expectRoute = true) {
  const na = G.nearestNode(g, P[a]), nb = G.nearestNode(g, P[b]);
  const r = G.route(g, na[0], nb[0], md);
  const ok = !!r === expectRoute; if (!ok) fail++;
  if (!r) { console.log(`\n${ok ? 'OK ' : 'FEHLER'} ${a} -> ${b} (max ${md}): keine Route`); return; }
  let climb = 0; for (const e of r.edges) if (e.kind !== 'lift') climb += Math.max(0, (g.ele[e.to] ?? 0) - (g.ele[e.from] ?? 0));
  const maxD = Math.max(-1, ...r.edges.filter(e => e.kind === 'piste').map(e => e.diff));
  if (maxD > md) { fail++; console.log('FEHLER: Filter verletzt'); }
  console.log(`\n${ok ? 'OK ' : 'FEHLER'} ${a} -> ${b} (max ${md}): ${Math.round(r.time / 60)} min, Anstieg ohne Lift ${Math.round(climb)} m`);
  console.log('   Lifte: ' + r.steps.filter(s => s.kind === 'lift').map(s => s.label).join(' → '));
}
run('St. Anton (Galzigbahn)', 'Lech (Rüfikopfbahn)', 3);
run('St. Anton (Galzigbahn)', 'Lech (Rüfikopfbahn)', 2);
run('Lech (Rüfikopfbahn)', 'St. Anton (Galzigbahn)', 3);
run('Lech (Rüfikopfbahn)', 'Warth (Dorfbahn)', 2);
run('Warth (Dorfbahn)', 'Lech (Rüfikopfbahn)', 2);
run('Zürs (Trittkopfbahn)', 'Stuben (Albonabahn)', 3);
run('Stuben (Albonabahn)', 'St. Anton (Galzigbahn)', 3);
run('St. Anton (Galzigbahn)', 'Zürs (Trittkopfbahn)', 1);
run('St. Anton (Galzigbahn)', 'Rendl (Rendlbahn)', 3);
// Alternativen
{
  const a = G.nearestNode(g, P['St. Anton (Galzigbahn)'])[0], b = G.nearestNode(g, P['Lech (Rüfikopfbahn)'])[0];
  const alts = G.alternatives(g, a, b);
  console.log('\nAlternativen St. Anton -> Lech:');
  for (const x of alts) console.log('  ', x.labels.join(' / ').padEnd(30), Math.round(x.route.time / 60) + ' min', x.lifts + ' Lifte', 'schwerste ' + x.hardest);
  if (!alts.length) { fail++; console.log('FEHLER: keine Alternativen'); }
}
console.log(fail ? `\n${fail} Fehler` : '\nalle Tests ok');
process.exit(fail ? 1 : 0);
