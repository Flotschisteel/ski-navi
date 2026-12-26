'use strict';
// Live-Liftstatus (offen/geschlossen + Betriebszeit) über unseren Server /api/lifts, Quelle: skiarlberg.at.
// Grundsatz: Was wir nicht sicher wissen, behaupten wir nicht. Alte Daten (> 20 min) und unbekannte Lifte gelten als „kein Status“.
const LiftLive = (() => {
  const MAX_AGE = 20 * 60e3, EVERY = 3 * 60e3;
  let data = null, bySeg = new Map(), graph = null, busy = null, onChange = () => {}, onData = () => {};
  // „Bergbahn Lech - Oberlech“ = „Bergbahn Lech-Oberlech“, „Zürsersee“ = „Zürserseebahn“, „Ski-Schaukel“ = „Skischaukel“
  const norm = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const core = s => norm(s).replace(/(bahn|lift|express|jet)(i{0,3})$/, '$2');
  // Schreibt die Karte (OSM) den Namen anders als skiarlberg.at: [Karte, Liste]
  const ALIAS = new Map([['Babylift', 'Babylift Zürs'], ['Flühenlift', 'Übungslift Flühen'], ['Maienseelift I', 'Maienseelift I + II'],
    ['Übungslift-Nasserein-Kinderpark', 'Nasserein-Kinderpark (Übungslift)'], ['Kitzeliftle', 'Kitzeliftle (Übungslift)'], ['Wannenkopfbahn', 'Wannenkopfbahn (Übungslift)'],
    ['Ski-Schaukel-Falken (Körbersee - Falkenkopf)', 'Ski-Schaukel-Falken (Körbersee)'], ['Ski-Schaukel-Falken (Spielboden - Falkenkopf)', 'Ski-Schaukel-Falken (Spielboden)']]);
  // Jeden Lift der Karte höchstens einem Eintrag zuordnen: erst genauer Name, dann Name ohne „bahn/lift“, nur wenn eindeutig
  function match(segs, lifts) {
    const out = new Map(), count = f => { const m = new Map(); lifts.forEach(l => { const k = f(l.n); m.set(k, m.has(k) ? null : l); }); return m; };
    const exact = count(norm), loose = count(core);
    segs.forEach((s, i) => {
      if (s.kind !== 'lift' || !s.name) return;
      const k = norm(ALIAS.get(s.name) || s.name), l = exact.has(k) ? exact.get(k) : loose.get(core(s.name));
      if (l) out.set(i, l);
    });
    return out;
  }
  const fresh = () => !!data && Date.now() - data.at < MAX_AGE;
  const enabled = () => !!AREA.liftLive;
  // skiarlberg.at meldet „open“ für den ganzen Betriebstag, auch vor 9 Uhr und am Abend → Betriebszeit selbst dazurechnen.
  const mins = t => { const [h, m] = t.split(':'); return +h * 60 + +m; };
  // 'open' fährt jetzt · 'soon' öffnet heute noch · 'over' Betriebsschluss · 'closed' heute zu
  function phase(l) {
    if (l.s !== 'open' || !l.h) return l.s;
    const n = new Date(), t = n.getHours() * 60 + n.getMinutes(); let [a, b] = l.h.split('-').map(mins);
    if (b <= a) return t >= a || t < b ? 'open' : 'soon'; // bis nach Mitternacht
    return t < a ? 'soon' : t >= b ? 'over' : 'open';
  }
  // Routensuche umfährt geschlossene Lifte nur tagsüber; abends plant man eher den nächsten Tag, dafür sagt der heutige Status nichts
  const running = () => { const h = new Date().getHours(); return h >= 8 && h < 16; };
  function sync(g) {
    if (g && g !== graph) { graph = g; bySeg = data ? match(g.segs, data.lifts) : new Map(); }
    if (!graph) return;
    const c = new Set(); if (fresh() && running()) bySeg.forEach((l, i) => { const p = phase(l); if (p === 'closed' || p === 'over') c.add(i); });
    graph.closed = c.size ? c : null;
  }
  function load() {
    if (!enabled() || busy) return busy || Promise.resolve();
    return (busy = fetch('/api/lifts?g=' + AREA_ID).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => {
      if (!d || !Array.isArray(d.lifts) || !d.lifts.length || !(d.at > 0)) return;
      const key = () => graph && graph.closed ? [...graph.closed].join() : '', old = key();
      data = d; if (graph) bySeg = match(graph.segs, d.lifts);
      sync(); if (old !== key()) onChange(); onData();
    }).catch(() => {}).finally(() => { busy = null; }));
  }
  function start(g, cb, cbData) {
    if (!enabled()) return;
    onChange = cb || onChange; onData = cbData || onData; sync(g); load();
    setInterval(() => { const k = String(graph.closed && [...graph.closed]); sync(); if (k !== String(graph.closed && [...graph.closed])) onChange(); onData(); if (!document.hidden) load(); }, EVERY);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && (!data || Date.now() - data.at > EVERY)) load(); });
  }
  const of = i => fresh() ? bySeg.get(i) || null : null; // {n, s: 'open'|'closed', h: '08:45-16:15'} oder null
  const time = () => data ? new Date(data.at).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }) : '';
  const list = () => fresh() ? [...bySeg].map(([i, l]) => ({ i, l, ph: phase(l) })) : []; // alle zugeordneten Lifte
  return { list, start, load, sync, of, phase, time, match, norm };
})();
if (typeof module !== 'undefined') module.exports = LiftLive;
