// Prüft functions/api/lifts.js gegen die echte Seite und die Zuordnung zu den Liften der Karte. node tools/tests/lifts-api.test.mjs
import { readFileSync } from 'node:fs'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), root = new URL('../../', import.meta.url);
const { onRequestGet } = await import(new URL('functions/api/lifts.js', root));
const SkiGraph = require('../../app/graph.js'), Live = require('../../app/lifts.js');
const r = await onRequestGet({ request: new Request('http://localhost/api/lifts?g=arlberg'), env: {} }), d = await r.json();
if (r.status !== 200) { console.log('FAIL', r.status, d); process.exit(1); }
const segs = SkiGraph.extractSegments(JSON.parse(readFileSync(new URL('app/data/arlberg.json', root))));
const m = Live.match(segs, d.lifts), used = new Set([...m.values()].map(l => l.n));
console.log('Lifte live:', d.lifts.length, '· zu:', d.lifts.filter(l => l.s === 'closed').length, '· zugeordnet:', m.size);
console.log('Live ohne Karte:', d.lifts.filter(l => !used.has(l.n)).map(l => l.n));
console.log('Karte ohne Live:', segs.filter((s, i) => s.kind === 'lift' && s.name && !m.has(i)).map(s => s.name));
console.log('anderer Name:', [...m].filter(([i, l]) => Live.norm(segs[i].name) !== Live.norm(l.n)).map(([i, l]) => segs[i].name + ' = ' + l.n));
if (process.argv[2]) (await import('node:fs')).writeFileSync(process.argv[2], JSON.stringify(d));
