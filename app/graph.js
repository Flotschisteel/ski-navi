// SkiNavi: Routing-Graph aus OpenStreetMap (Overpass JSON mit "out body geom").
// Läuft im Browser und in Node (für Tests).
(function (root) {
  'use strict';

  // Schwierigkeitsstufen: 0 Anfänger, 1 blau, 2 rot, 3 schwarz, 4 Skiroute/Freeride
  const DIFF = { novice: 0, easy: 1, intermediate: 2, advanced: 3, expert: 4, freeride: 4, extreme: 4 };
  // Fahrgeschwindigkeit in m/s je Stufe (konservativ, inkl. Pausen)
  const SKI_SPEED = [5, 6, 7, 7, 6];
  const WALK_SPEED = 1.0;      // Schieben/Gehen zwischen Pisten und Liften
  const LIFT_WAIT = 120;       // Sekunden Anstehen/Einsteigen pro Lift
  const LIFT_SPEED = {         // m/s entlang der Seillänge
    cable_car: 10, gondola: 5, mixed_lift: 5, chair_lift: 4, funicular: 8,
    drag_lift: 3, 't-bar': 3, 'j-bar': 3, platter: 3, rope_tow: 2, magic_carpet: 1
  };
  const DOWNHILL_OK = { cable_car: true, gondola: true, funicular: true, mixed_lift: true };
  const LIFT_NAMES = {
    cable_car: 'Seilbahn', gondola: 'Gondel', mixed_lift: 'Kombibahn', chair_lift: 'Sessellift',
    funicular: 'Standseilbahn', drag_lift: 'Schlepplift', 't-bar': 'Schlepplift', 'j-bar': 'Schlepplift',
    platter: 'Tellerlift', rope_tow: 'Seillift', magic_carpet: 'Förderband'
  };
  const CLIMB_S_PER_M = 30;   // Strafzeit pro Höhenmeter bergauf ohne Lift
  const ONEWAY_CLIMB_S_PER_M = 5;
  const MAX_SKI_CLIMB = 4;    // max. Anstieg pro Pistenabschnitt (Höhenmodell ist ungenau)
  const GRAPH_VER = 1;         // bei Änderung an buildGraph/SNAP-Werten hochzählen → gespeicherte Fußweg-Lücken werden neu berechnet
  const SNAP_M = 35;           // Knoten verschiedener Wege näher als das werden verbunden
  const LIFT_SNAP_M = 90;      // Liftstationen suchen Pisten in diesem Umkreis

  function dist(a, b) { // Haversine, Meter
    const R = 6371000, toR = Math.PI / 180;
    const dLat = (b[1] - a[1]) * toR, dLon = (b[0] - a[0]) * toR;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  function diffOf(tags) {
    const d = tags && tags['piste:difficulty'];
    if (d != null && DIFF[d] != null) return DIFF[d];
    if (tags && tags['piste:grooming'] === 'backcountry') return 4;
    return null;
  }

  function refOf(tags) {
    const r = tags && (tags['piste:ref'] || tags.ref);
    if (!r) return '';
    return [...new Set(String(r).split(/[,;]/).map(x => x.trim()).filter(Boolean))].join('/');
  }
  // Anzeigename einer Piste: Nummer zuerst (wie auf dem Pistenplan), Name nur als Zusatz
  function pisteTitle(s) {
    if (!s) return 'Piste';
    if (s.kind === 'connection') return s.ref ? `Verbindungsweg ${s.ref}` : (s.name ? `Verbindungsweg ${s.name}` : 'Verbindungsweg');
    const sk = s.diff === 4 || /skiroute/i.test(s.name || '');
    if (s.ref) return `${sk ? 'Skiroute' : 'Piste'} ${s.ref}`;
    return s.name ? (sk && /skiroute/i.test(s.name) ? s.name : /^piste\b/i.test(s.name) ? s.name : `Piste ${s.name}`) : (sk ? 'Skiroute' : 'Piste');
  }
  // Name ohne Nummer/„Skiroute“-Vorsatz, nur wenn er etwas Neues sagt
  function pisteSub(s) {
    if (!s || !s.ref || !s.name) return '';
    const n = s.name.replace(/^skiroute\s*/i, '').replace(new RegExp('^' + s.ref + '\\b\\s*[-–:]?\\s*'), '').replace(/^[-–:]\s*/, '').trim();
    return n && n !== s.ref ? n : '';
  }
  function nameOf(tags) {
    if (!tags) return '';
    return tags['piste:name'] || tags.name || tags['piste:ref'] || tags.ref || '';
  }

  // Wandelt Overpass-Elemente in "Segmente" (Pisten/Lifte mit Koordinaten) um.
  function extractSegments(osm) {
    const segs = [];
    const seenWays = new Map();
    const relTags = new Map(); // wayId -> Tags der Piste-Relation
    for (const el of osm.elements) {
      if (el.type === 'relation' && el.tags && el.tags['piste:type'] === 'downhill') {
        for (const m of el.members || []) {
          if (m.type !== 'way' || !m.geometry) continue;
          relTags.set(m.ref, el.tags);
          if (!seenWays.has(m.ref)) seenWays.set(m.ref, { id: m.ref, geometry: m.geometry, tags: {} });
        }
      }
    }
    for (const el of osm.elements) {
      if (el.type === 'way' && el.geometry) seenWays.set(el.id, el);
    }
    for (const w of seenWays.values()) {
      const tags = Object.assign({}, relTags.get(w.id) || {}, w.tags || {});
      let geom = w.geometry;
      if (geom.length < 2) continue;
      // Mit Höhendaten: Lifte bergauf, Pisten bergab ausrichten
      const e0 = geom[0].ele, e1 = geom[geom.length - 1].ele;
      let nodes = w.nodes || null;
      const closedRing = geom[0].lon === geom[geom.length - 1].lon && geom[0].lat === geom[geom.length - 1].lat;
      if (e0 != null && e1 != null && !closedRing) {
        const up = !!tags.aerialway;
        if ((up && e1 < e0 - 5) || (!up && tags['piste:type'] === 'downhill' && e1 > e0 + 5)) {
          geom = geom.slice().reverse();
          if (nodes) nodes = nodes.slice().reverse();
        }
      }
      const coords = geom.map(p => [p.lon, p.lat]);
      const eles = geom.map(p => (p.ele == null ? null : p.ele));
      if (tags.aerialway) {
        const t = tags.aerialway;
        if (!LIFT_SPEED[t]) continue; // station, pylon, zip_line, goods …
        if (tags.status === 'proposed') continue; // nur geplant, steht noch nicht
        segs.push({ kind: 'lift', id: w.id, liftType: t, name: nameOf(tags), coords, eles, nodes, tags });
        continue;
      }
      const pt = tags['piste:type'];
      if (!pt) continue;
      if (pt !== 'downhill' && pt !== 'connection') continue; // Skitouren (Aufstiege) nicht für Liftnavigation
      const closed = coords.length > 3 && coords[0][0] === coords[coords.length - 1][0] && coords[0][1] === coords[coords.length - 1][1];
      const area = closed && (tags.area === 'yes' || !tags['piste:oneway']);
      let d = diffOf(tags);
      // Skirouten (Arlberg: markiert, aber nicht präpariert) gehören in die eigene Stufe
      const skiroute = /skiroute/i.test(tags.name || '') || tags['piste:grooming'] === 'backcountry';
      if (pt === 'downhill' && skiroute) d = 4;
      if (d == null) d = pt === 'connection' ? 1 : 2;
      segs.push({
        kind: pt === 'connection' ? 'connection' : 'piste',
        id: w.id, name: nameOf(tags), ref: refOf(tags), diff: d, coords, eles, nodes, area,
        oneway: !(area || tags['piste:oneway'] === 'no'), tags
      });
    }
    return segs;
  }

  // Baut den gerichteten Graphen.
  // pack (optional): vorab berechnete Fußweg-Lücken {n, a: Int32Array, b: Int32Array, d: Float32Array} aus einem früheren Start.
  // Passt pack zur Knotenzahl, entfällt die teure Nachbarsuche (am Handy ~1 s). Ergebnis-Graph ist identisch.
  function buildGraph(segs, pack) {
    const nodes = [];        // [lon, lat]
    const ele = [];          // Höhe je Knoten (m) oder null
    const keyToId = new Map();
    const edges = [];        // je Knoten: Liste von {to, cost, seg, kind, diff, len}
    const nodeSegs = [];     // je Knoten: Set der Segment-Indizes
    function nid(c, osmId, h) {
      const k = osmId != null ? 'n' + osmId : c[0].toFixed(7) + ',' + c[1].toFixed(7);
      let id = keyToId.get(k);
      if (id == null) { id = nodes.length; nodes.push(c); ele.push(h == null ? null : h); edges.push([]); nodeSegs.push(new Set()); keyToId.set(k, id); }
      return id;
    }
    // alle Kanten mit gleicher Form (gleiche Felder, gleiche Reihenfolge) → der JS-Motor rechnet die Routensuche viel schneller
    function add(a, b, e) { edges[a].push({ cost: e.cost, seg: e.seg, kind: e.kind, diff: e.diff, len: e.len, down: e.down, from: a, to: b }); }

    segs.forEach((s, si) => {
      const ids = s.coords.map((c, i) => nid(c, s.nodes ? s.nodes[i] : null, s.eles ? s.eles[i] : null));
      s.nodeIds = ids;
      ids.forEach(id => nodeSegs[id].add(si));
      if (s.kind === 'lift') {
        // Lift nur als ganze Fahrt Tal -> Berg (Zwischenstationen ignoriert)
        let len = 0;
        for (let i = 1; i < s.coords.length; i++) len += dist(s.coords[i - 1], s.coords[i]);
        const dur = s.tags.duration ? parseDuration(s.tags.duration) : null;
        const cost = LIFT_WAIT + (dur || len / LIFT_SPEED[s.liftType]);
        add(ids[0], ids[ids.length - 1], { cost, seg: si, kind: 'lift', len });
        // Kabinenbahnen nehmen auch talwärts mit (z. B. Flexenbahn Trittkopf -> Alpe Rauz)
        if (DOWNHILL_OK[s.liftType]) add(ids[ids.length - 1], ids[0], { cost: cost + 60, seg: si, kind: 'lift', len, down: true });
        return;
      }
      const speed = s.kind === 'connection' ? WALK_SPEED * 2 : SKI_SPEED[s.diff];
      const penalty = s.area ? 1.5 : 1;
      for (let i = 1; i < ids.length; i++) {
        const len = dist(s.coords[i - 1], s.coords[i]);
        const base = penalty * len / speed;
        // Bergauf ohne Lift: auf Pisten nur kurze Gegenanstiege (Skaten), sonst Kante weglassen
        const fwd = climb(ids[i - 1], ids[i]), back = climb(ids[i], ids[i - 1]);
        // Einbahn-Pisten sind schon bergab ausgerichtet: kleine Gegenanstiege (auch DEM-Rauschen) nur verteuern
        if (s.oneway) add(ids[i - 1], ids[i], { cost: base + fwd * ONEWAY_CLIMB_S_PER_M, seg: si, kind: s.kind, diff: s.diff, len });
        else if (fwd <= MAX_SKI_CLIMB) add(ids[i - 1], ids[i], { cost: base + fwd * CLIMB_S_PER_M, seg: si, kind: s.kind, diff: s.diff, len });
        if (!s.oneway && back <= MAX_SKI_CLIMB) add(ids[i], ids[i - 1], { cost: base + back * CLIMB_S_PER_M, seg: si, kind: s.kind, diff: s.diff, len });
      }
    });

    // Bergauf auf Ski ist teuer: kleine Wellen (<3 m) frei, darüber 20 s pro Höhenmeter (Aufsteigen/Skaten)
    function climb(a, b) {
      if (ele[a] == null || ele[b] == null) return 0;
      return Math.max(0, ele[b] - ele[a]);
    }
    function climbCost(a, b) { return climb(a, b) * CLIMB_S_PER_M; }

    // Räumliches Gitter für Nachbarsuche
    const CELL = 0.001; // ~75-110 m
    const grid = new Map();
    const gk = (x, y) => x * 1048576 + y; // Zahl statt Text: schneller
    nodes.forEach((c, i) => {
      const k = gk(Math.floor(c[0] / CELL), Math.floor(c[1] / CELL));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    });
    function near(c, r) {
      const out = [], cx = Math.floor(c[0] / CELL), cy = Math.floor(c[1] / CELL);
      const span = Math.ceil(r / 70), kx = 111320 * Math.cos(c[1] * Math.PI / 180), rr = (r * 1.02 + 1) ** 2;
      for (let dx = -span; dx <= span; dx++) for (let dy = -span; dy <= span; dy++) {
        const l = grid.get(gk(cx + dx, cy + dy));
        // schnelle Vorprüfung (flache Näherung), nur Kandidaten bekommen die genaue Haversine-Distanz
        if (l) for (const j of l) { const n = nodes[j], ex = (n[0] - c[0]) * kx, ey = (n[1] - c[1]) * 110574; if (ex * ex + ey * ey > rr) continue; const d = dist(c, n); if (d <= r) out.push([j, d]); }
      }
      return out;
    }

    // Lücken schließen: kurze Geh-/Schiebe-Verbindungen zwischen verschiedenen Wegen
    const isLiftEnd = new Set();
    segs.forEach(s => { if (s.kind === 'lift') { isLiftEnd.add(s.nodeIds[0]); isLiftEnd.add(s.nodeIds[s.nodeIds.length - 1]); } });
    const walk = (i, j, d) => add(i, j, { cost: 10 + d / WALK_SPEED + climbCost(i, j), kind: 'walk', len: d });
    if (pack && pack.v === GRAPH_VER && pack.n === nodes.length) {
      for (let k = 0; k < pack.a.length; k++) walk(pack.a[k], pack.b[k], dist(nodes[pack.a[k]], nodes[pack.b[k]]));
      return { nodes, ele, edges, segs, near, walkPack: pack };
    }
    const PA = [], PB = [], PD = [];
    const walkRec = (i, j, d) => { PA.push(i); PB.push(j); PD.push(d); walk(i, j, d); };
    // Pro Knoten nur zum jeweils nächsten Knoten jedes anderen Wegs verbinden (hält den Graphen klein)
    for (let i = 0; i < nodes.length; i++) {
      if (isOnlyLiftMiddle(i)) continue;
      const r = isLiftEnd.has(i) ? LIFT_SNAP_M : SNAP_M;
      const best = new Map(); // seg -> [j, d]
      for (const [j, d] of near(nodes[i], r)) {
        if (j === i || isOnlyLiftMiddle(j)) continue;
        let shared = false;
        for (const s of nodeSegs[i]) if (nodeSegs[j].has(s)) { shared = true; break; }
        if (shared) continue;
        for (const s of nodeSegs[j]) { const b = best.get(s); if (!b || d < b[1]) best.set(s, [j, d]); }
      }
      const done = new Set();
      for (const [j, d] of best.values()) {
        if (done.has(j)) continue; done.add(j);
        walkRec(i, j, d);
        // Liftstationen haben den größeren Radius: auch den Weg zur Station anlegen
        if (isLiftEnd.has(i) && d > SNAP_M) walkRec(j, i, d);
      }
    }
    function isOnlyLiftMiddle(n) {
      for (const s of nodeSegs[n]) if (segs[s].kind !== 'lift') return false;
      return !isLiftEnd.has(n);
    }

    return { nodes, ele, edges, segs, near, walkPack: { v: GRAPH_VER, n: nodes.length, a: Int32Array.from(PA), b: Int32Array.from(PB), d: Float64Array.from(PD) } };
  }

  function parseDuration(v) {
    // "8" (Minuten), "00:08", "PT8M"
    if (/^\d+(\.\d+)?$/.test(v)) return parseFloat(v) * 60;
    let m = /^(\d+):(\d+)(?::(\d+))?$/.exec(v);
    if (m) return m[3] ? (+m[1] * 3600 + +m[2] * 60 + +m[3]) : (+m[1] * 60 + +m[2]);
    m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(v);
    if (m) return (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
    return null;
  }

  // Binär-Heap auf festen Zahlen-Arrays (viel schneller und ohne Müll als [d, v]-Paare)
  function makeHeap() {
    let K = new Float64Array(1024), V = new Int32Array(1024), n = 0;
    return {
      get size() { return n; },
      push(d, v) {
        if (n === K.length) { const K2 = new Float64Array(n * 2), V2 = new Int32Array(n * 2); K2.set(K); V2.set(V); K = K2; V = V2; }
        let i = n++;
        while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= d) break; K[i] = K[p]; V[i] = V[p]; i = p; }
        K[i] = d; V[i] = v;
      },
      // gibt den Knoten zurück, Kosten danach in .key
      pop() {
        const v0 = V[0]; this.key = K[0]; n--;
        if (n > 0) {
          const d = K[n], v = V[n]; let i = 0;
          for (;;) { let m = 2 * i + 1; if (m >= n) break; if (m + 1 < n && K[m + 1] < K[m]) m++; if (K[m] >= d) break; K[i] = K[m]; V[i] = V[m]; i = m; }
          K[i] = d; V[i] = v;
        }
        return v0;
      },
      key: 0
    };
  }

  // Kleinste Kosten je Meter Luftlinie über alle Kanten (einmal pro Graph) – Grundlage für A*
  function minSecPerM(g) {
    if (g._spm != null) return g._spm;
    let m = Infinity;
    g.edges.forEach((l, i) => l.forEach(e => { const d = dist(g.nodes[i], g.nodes[e.to]); if (d > 0.5) m = Math.min(m, e.cost / d); }));
    return (g._spm = isFinite(m) ? m * 0.98 : 0);
  }

  // Dijkstra mit Binär-Heap. maxDiff: höchste erlaubte Schwierigkeit.
  // opts.liftPenalty: Zusatzkosten (s) pro Liftfahrt, z. B. für „wenig Lifte“
  function route(g, from, to, maxDiff, opts) {
    const shut = g.closed; // laut Live-Status geschlossene Lifte
    const liftPenalty = (opts && opts.liftPenalty) || 0, segPen = opts && opts.segPen, segPenF = opts && opts.segPenF, pref4 = (opts && opts.prefer4) || 1;
    const n = g.nodes.length;
    const distA = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const prevE = new Array(n);
    const H = makeHeap(), push = (d, v) => H.push(d, v);
    // from: Knotennummer oder Liste [[Knoten, Startkosten], …] (mehrere Einstiege, z. B. Talstationen zu Fuß erreichbar)
    // A*: Luftlinie zum Ziel × kleinste Sekunden pro Meter im ganzen Netz – unterschätzt nie, findet also
    // dieselbe Route wie Dijkstra, schaut sich aber nur einen Bruchteil der Knoten an (deutlich schneller)
    const k = minSecPerM(g), T = g.nodes[to], kx = 111320 * Math.cos(T[1] * Math.PI / 180) * 0.999, ky = 110574 * 0.999;
    const nodes = g.nodes, h = v => { const c = nodes[v], ex = (c[0] - T[0]) * kx, ey = (c[1] - T[1]) * ky; return k * Math.sqrt(ex * ex + ey * ey); };
    if (Array.isArray(from)) for (const [v, c] of from) { if (c < distA[v]) { distA[v] = c; push(c + h(v), v); } }
    else { distA[from] = 0; push(h(from), from); }
    while (H.size) {
      const v = H.pop(), d = distA[v];
      if (H.key > d + h(v) + 1e-6) continue;
      if (v === to) break;
      const out = g.edges[v];
      for (let ei = 0; ei < out.length; ei++) {
        const e = out[ei];
        if (e.kind === 'piste' && e.diff != null && e.diff > maxDiff) continue;
        if (shut && e.kind === 'lift' && shut.has(e.seg)) continue;
        const sp = segPen && e.seg != null && segPen.has(e.seg) ? segPenF : 1; // „andere Strecke“: schon benutzte Pisten/Lifte teurer
        const nd = d + e.cost * sp * (pref4 !== 1 && e.diff === 4 && e.kind === 'piste' ? pref4 : 1) + (liftPenalty && e.kind === 'lift' ? liftPenalty : 0);
        if (nd < distA[e.to]) { distA[e.to] = nd; prev[e.to] = v; prevE[e.to] = e; push(nd + h(e.to), e.to); }
      }
    }
    if (!isFinite(distA[to])) return null;
    const path = [], es = [];
    for (let v = to; v !== -1; v = prev[v]) { path.push(v); if (prevE[v]) es.push(prevE[v]); }
    path.reverse(); es.reverse();
    const time = es.reduce((a, e) => a + e.cost, 0);
    // lead: Startkosten (Fußweg bis zum Einstieg), stecken nicht in time
    return { time, path, edges: es, steps: summarize(g, es), start: path[0], lead: distA[path[0]] };
  }

  // Fahrzeit von den Startknoten zu allen Knoten (für „nächstes WC“ u. ä.)
  function costsFrom(g, from, maxDiff) {
    const shut = g.closed, n = g.nodes.length, dist = new Float64Array(n).fill(Infinity);
    const H = makeHeap(), push = (d, v) => H.push(d, v);
    for (const [v, c] of from) if (c < dist[v]) { dist[v] = c; push(c, v); }
    while (H.size) {
      const v = H.pop(), d = H.key; if (d > dist[v]) continue;
      for (const e of g.edges[v]) {
        if (e.kind === 'piste' && e.diff != null && e.diff > maxDiff) continue;
        if (shut && e.kind === 'lift' && shut.has(e.seg)) continue;
        const nd = d + e.cost; if (nd < dist[e.to]) { dist[e.to] = nd; push(nd, e.to); }
      }
    }
    return dist;
  }
  // Fahrzeit von allen Knoten zum Ziel (rückwärts), z. B. für „Bus bis zur Talstation, dann Ski“
  function costsTo(g, to, maxDiff) {
    const shut = g.closed;
    if (!g._rev) { g._rev = g.nodes.map(() => []); g.edges.forEach((es, v) => es.forEach(e => g._rev[e.to].push([v, e]))); }
    const n = g.nodes.length, dist = new Float64Array(n).fill(Infinity);
    const H = makeHeap(), push = (d, v) => H.push(d, v);
    dist[to] = 0; push(0, to);
    while (H.size) {
      const v = H.pop(), d = H.key; if (d > dist[v]) continue;
      for (const [u, e] of g._rev[v]) {
        if (e.kind === 'piste' && e.diff != null && e.diff > maxDiff) continue;
        if (shut && e.kind === 'lift' && shut.has(e.seg)) continue;
        const nd = d + e.cost; if (nd < dist[u]) { dist[u] = nd; push(nd, u); }
      }
    }
    return dist;
  }
  // Fasst Kanten zu Anweisungen zusammen ("Sessellift X", "Piste 12 rot" …)
  function summarize(g, es) {
    const steps = [];
    for (let ei = 0; ei < es.length; ei++) {
      const e = es[ei];
      const s = e.seg != null ? g.segs[e.seg] : null;
      const kind = e.kind;
      const key = kind + ':' + (s ? (s.kind === 'lift' ? (s.name || s.id) : (s.ref || s.name || s.id)) : '') + (e.down ? ':down' : '');
      const last = steps[steps.length - 1];
      if (last && last.key === key) { last.len += e.len; last.time += e.cost; continue; }
      let label;
      if (kind === 'lift') label = (LIFT_NAMES[s.liftType] || 'Lift') + (s.name ? ' ' + s.name : '') + (e.down ? ' (Talfahrt)' : '');
      else if (kind === 'walk') label = 'Schieben/Gehen';
      else label = pisteTitle(s);
      steps.push({ key, kind, label, name: s ? s.name : '', ref: s && kind !== 'lift' ? s.ref || '' : '', sub: s && kind !== 'lift' ? pisteSub(s) : '', liftType: s ? s.liftType : null, down: !!e.down, diff: kind === 'piste' ? s.diff : null, len: e.len, time: e.cost, segId: s ? s.id : null, e0: ei });
    }
    // Aufräumen wie bei einer Navi-Ansage: Mini-Stücke in Nachbarn aufgehen lassen
    const out = [];
    for (const st of steps) {
      const prev = out[out.length - 1];
      const tiny = (st.kind === 'walk' && st.len < 40) || ((st.kind === 'piste' || st.kind === 'connection') && st.len < 80);
      if (tiny && prev && prev.kind !== 'lift') { prev.len += st.len; prev.time += st.time; continue; }
      if (prev && prev.kind !== 'lift' && st.kind !== 'lift' && (prev.label === st.label || /^(Piste|Skiroute|Verbindungsweg)$/.test(prev.label) || (prev.kind === 'walk' && prev.len < 40))) {
        // gleiche Piste mehrfach hintereinander oder namenloses Stück: zusammenfassen, Name des benannten Teils behalten
        if (/^(Piste|Skiroute|Verbindungsweg)$/.test(prev.label) || prev.kind === 'walk') { prev.label = st.label; prev.kind = st.kind; prev.key = st.key; prev.name = st.name; prev.ref = st.ref; prev.sub = st.sub; }
        prev.len += st.len; prev.time += st.time;
        if (st.diff != null) prev.diff = Math.max(prev.diff ?? 0, st.diff);
        continue;
      }
      out.push(Object.assign({}, st));
    }
    // kleines Stück am Anfang (vor dem ersten Lift) behalten, aber winzige Geh-Stücke am Anfang weglassen
    // Mini-Stücke direkt nach einem Lift in das folgende Stück einrechnen
    for (let i = out.length - 2; i >= 0; i--) {
      const st = out[i], nx = out[i + 1];
      if (st.kind !== 'lift' && nx.kind !== 'lift' && st.len < 80) { nx.len += st.len; nx.time += st.time; nx.e0 = st.e0; out.splice(i, 1); }
    }
    return out.filter(st => !(st.kind === 'walk' && st.len < 25));
  }

  // ---------- Lifterkennung ----------
  // Sitzt man gerade in einem Lift? tr = letzte GPS-Punkte [{c, t (ms), acc, hd, sp}], neuester zuletzt.
  // Beweis ist die Bewegung: mehrere Punkte nahe am Seil, die mit Liftgeschwindigkeit bergauf wandern (Pisten gehen nie bergauf).
  // Fehlt die Spur noch, zählt der GPS-Kurs. Ohne beides (erster Punkt, Lift steht) kommt sure:false zurück = „vielleicht“.
  // Kabinenbahnen auch talwärts, aber nur mit langer Spur dicht am Seil (sonst fährt man bloß die Piste darunter).
  const RIDE_MIN = 1.3, RIDE_MAX = 14, TRACK_MS = 120000;
  function projectLift(l, p) {
    const M = 111320, kx = Math.cos(p[1] * Math.PI / 180) * M, cs = l.cs;
    let best = null;
    for (let i = 1; i < cs.length; i++) {
      const ax = (cs[i - 1][0] - p[0]) * kx, ay = (cs[i - 1][1] - p[1]) * M, dx = (cs[i][0] - p[0]) * kx - ax, dy = (cs[i][1] - p[1]) * M - ay;
      const L2 = dx * dx + dy * dy || 1e-9, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)), off = Math.hypot(ax + t * dx, ay + t * dy);
      if (!best || off < best.off) best = { off, i, t, at: l.cum[i - 1] + t * (l.cum[i] - l.cum[i - 1]), brg: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360 };
    }
    return best;
  }
  function liftList(g) {
    if (g._lifts) return g._lifts;
    const out = [];
    g.edges.forEach(es => es.forEach(e => {
      if (e.kind !== 'lift' || e.seg == null) return;
      const cs = e.down ? g.segs[e.seg].coords.slice().reverse() : g.segs[e.seg].coords, cum = [0];
      for (let i = 1; i < cs.length; i++) cum.push(cum[i - 1] + dist(cs[i - 1], cs[i]));
      const xs = cs.map(c => c[0]), ys = cs.map(c => c[1]);
      out.push({ e, cs, cum, total: cum[cum.length - 1], box: [Math.min(...xs) - 0.001, Math.min(...ys) - 0.0007, Math.max(...xs) + 0.001, Math.max(...ys) + 0.0007] });
    }));
    return (g._lifts = out);
  }
  function liftAt(g, tr) {
    const now = tr[tr.length - 1]; if (!now) return null;
    const tolOf = f => Math.min(60, Math.max(30, f.acc || 30)), p = now.c;
    // Spur bis zum letzten Aussetzer (GPS-Sprung oder lange Pause)
    let from = tr.length - 1;
    while (from > 0) { const a = tr[from - 1], b = tr[from], d = dist(a.c, b.c); if (now.t - a.t > TRACK_MS || (d > 60 && d / Math.max(0.3, (b.t - a.t) / 1000) > 20)) break; from--; }
    const run0 = tr.slice(from);
    let best = null;
    for (const l of liftList(g)) {
      const b = l.box; if (p[0] < b[0] || p[1] < b[1] || p[0] > b[2] || p[1] > b[3]) continue;
      const q = projectLift(l, p), down = !!l.e.down;
      if (q.off > tolOf(now) || q.at < 40 || l.total - q.at < 60) continue; // an Tal-/Bergstation: normale Logik
      // zusammenhängendes Stück der Spur, das am Seil entlang vorwärts geht (12 m GPS-Zittern erlaubt)
      let i = run0.length - 1, prev = q, sum = q.off, n = 1, against = false;
      for (; i > 0; i--) {
        const f = run0[i - 1], x = projectLift(l, f.c);
        if (x.off > tolOf(f) || x.at > prev.at + 12) break;
        sum += x.off; n++; prev = x;
      }
      // davor in den letzten 30 s woanders gewesen = man bewegt sich, aber nicht mit dem Lift
      for (let j = i - 1; j >= 0 && now.t - run0[j].t < 30000; j--) if (dist(run0[j].c, p) > 30) { against = true; break; }
      const dt = (now.t - run0[i].t) / 1000, prog = q.at - prev.at, v = prog / Math.max(1, dt), mean = sum / n;
      let sure = false, trk = false;
      if (down) trk = sure = prog >= 120 && dt >= 40 && n >= 3 && mean < 15 && v >= 2 && v <= 1.3 * LIFT_SPEED[g.segs[l.e.seg].liftType];
      else {
        trk = sure = prog >= 35 && v >= RIDE_MIN && v <= RIDE_MAX;
        const hd = now.hd != null && !isNaN(now.hd) && now.sp > 1.5 && now.sp < RIDE_MAX ? Math.abs(((now.hd - q.brg + 540) % 360) - 180) : null;
        if (!sure && !against && hd != null) { if (hd > 45) continue; sure = dt < 8; }
      }
      if (!sure && (down || against || q.off > 20)) continue;
      const cand = { e: l.e, key: l.e.seg + (down ? 'd' : ''), sure, track: trk, off: q.off, mean, at: q.at, rem: l.total - q.at, total: l.total };
      if (best && (best.track - cand.track || best.sure - cand.sure || cand.mean - best.mean) >= 0) continue;
      const a = l.cs[q.i - 1], c = l.cs[q.i];
      cand.coords = [[a[0] + (c[0] - a[0]) * q.t, a[1] + (c[1] - a[1]) * q.t]].concat(l.cs.slice(q.i));
      best = cand;
    }
    return best;
  }
  // Restfahrt im Lift vorne an eine Route hängen, die an dessen Ausstieg beginnt
  function prependRide(g, r, L) {
    const s = g.segs[L.e.seg], cost = rideSec(L);
    r.edges.unshift({ kind: 'lift', seg: L.e.seg, coords: L.coords, len: L.rem, cost, down: !!L.e.down, from: -1, to: L.e.to, riding: true, at0: L.at });
    r.time += cost;
    r.steps.forEach(st => { st.e0 += 1; });
    const label = (LIFT_NAMES[s.liftType] || 'Lift') + (s.name ? ' ' + s.name : '') + (L.e.down ? ' (Talfahrt)' : '');
    r.steps.unshift({ key: 'lift:' + (s.name || s.id) + (L.e.down ? ':down' : ''), kind: 'lift', label, name: s.name || '', liftType: s.liftType, down: !!L.e.down, riding: true, len: L.rem, time: cost, segId: s.id, e0: 0 });
    return r;
  }
  function rideSec(L) { return Math.max(20, (L.e.cost - LIFT_WAIT - (L.e.down ? 60 : 0)) * L.rem / Math.max(1, L.total)); } // Fahrt ohne Anstehen

  // Schwach zusammenhängende Komponenten, damit Klicks nicht auf isolierten Pistenschnipseln landen
  function components(g) {
    if (g._comp) return g._comp;
    const n = g.nodes.length, comp = new Int32Array(n).fill(-1), und = Array.from({ length: n }, () => []);
    g.edges.forEach((l, i) => l.forEach(e => { und[i].push(e.to); und[e.to].push(i); }));
    const size = [];
    for (let i = 0; i < n; i++) {
      if (comp[i] !== -1 || und[i].length === 0) continue;
      const id = size.length; let cnt = 0; const st = [i]; comp[i] = id;
      while (st.length) { const v = st.pop(); cnt++; for (const w of und[v]) if (comp[w] === -1) { comp[w] = id; st.push(w); } }
      size.push(cnt);
    }
    g._comp = { comp, size };
    return g._comp;
  }

  // Nächster sinnvoller Knoten: bevorzugt das große zusammenhängende Netz
  function nearestNode(g, c, maxR) {
    const { comp, size } = components(g);
    const big = j => comp[j] !== -1 && size[comp[j]] > 500;
    let any = null;
    for (const r of [50, 150, 400, maxR || 1500]) {
      let best = null;
      for (const [j, d] of g.near(c, r)) {
        if (comp[j] === -1) continue;
        if (!any || d < any[1]) any = [j, d];
        if (big(j) && (!best || d < best[1])) best = [j, d];
      }
      if (best) return best;
    }
    return any;
  }

  // Einstiegspunkte zu Fuß: Talstationen (Lift bergauf) im Umkreis, Pisten/Wege nur ganz nah.
  // Kosten = geschätzte Gehzeit (Luftlinie × 1,3 Umwegfaktor / 1,1 m/s)
  function entrySeeds(g, c, maxR) {
    const { comp, size } = components(g);
    const out = [];
    for (const [j, d] of g.near(c, maxR)) {
      if (comp[j] === -1 || size[comp[j]] < 50) continue;
      const isLiftBottom = g.edges[j].some(e => e.kind === 'lift' && !e.down);
      if (!isLiftBottom && d > 250) continue;
      out.push([j, d * 1.3 / 1.1, d]);
    }
    return out;
  }

  // Fallback ohne Umkreis-Grenze: die n nächsten Talstationen im großen Netz (Start weit weg vom Skigebiet)
  function farSeeds(g, c, n) {
    const { comp, size } = components(g);
    const out = [];
    for (let j = 0; j < g.nodes.length; j++) {
      if (comp[j] === -1 || size[comp[j]] < 500) continue;
      if (!g.edges[j].some(e => e.kind === 'lift' && !e.down)) continue;
      const d = dist(c, g.nodes[j]); out.push([j, d * 1.3 / 1.1, d]);
    }
    return out.sort((x, y) => x[2] - y[2]).slice(0, n || 6);
  }
  function nearestAny(g, c) {
    const { comp, size } = components(g);
    let best = null;
    for (let j = 0; j < g.nodes.length; j++) {
      if (comp[j] === -1 || size[comp[j]] < 500) continue;
      const d = dist(c, g.nodes[j]); if (!best || d < best[1]) best = [j, d];
    }
    return best;
  }

  // Routenvorschläge wie bei Google Maps: je Schwierigkeit + „wenig Lifte“; doppelte werden zusammengefasst
  const OPTIONS = [
    { id: 'blue', label: 'Nur blau', maxDiff: 1 },
    { id: 'red', label: 'Bis rot', maxDiff: 2 },
    { id: 'black', label: 'Bis schwarz', maxDiff: 3 },
    { id: 'all', label: 'Mit Skirouten', maxDiff: 4 },
    { id: 'fewlifts', label: 'Wenig Lifte', maxDiff: 3, liftPenalty: 600 }
  ];
  // aopts.freeride: „Ich will Skirouten fahren“ → zusätzliche Variante, die Skirouten bevorzugt (Kosten ×0,4) und immer angezeigt wird
  function alternatives(g, from, to, aopts) {
    const full = x => x.route.time + (x.route.lead || 0); // samt Fußweg zum Einstieg, sonst gewinnt eine weit entfernte Piste
    const out = [], fr = aopts && aopts.freeride;
    const meta = (r, o, id, label) => ({ id, key: r.path.join(','), labels: [label], maxDiff: o.maxDiff, hardest: Math.max(-1, ...r.edges.filter(e => e.kind === 'piste').map(e => e.diff)), lifts: r.steps.filter(s => s.kind === 'lift').length, route: r });
    const only = aopts && aopts.only; // schnelle erste Antwort: nur diese eine Variante, Rest kommt gleich danach
    for (const o of only ? OPTIONS.filter(o => o.id === only).concat(OPTIONS.some(o => o.id === only) ? [] : [OPTIONS[2]]) : OPTIONS) {
      const r = route(g, from, to, o.maxDiff, o);
      if (!r) continue;
      const m = meta(r, o, o.id, o.label), same = out.find(x => x.key === m.key);
      if (same) { same.labels.push(o.label); continue; }
      out.push(m);
    }
    if (fr && (!only || only === 'freeride')) { const r = route(g, from, to, 4, { prefer4: 0.4 }); if (r && r.edges.some(e => e.diff === 4 && e.kind === 'piste')) { const m = meta(r, { maxDiff: 4 }, 'freeride', 'Skirouten'); m.freeride = true; const same = out.find(x => x.key === m.key); if (same) { same.freeride = true; } else out.push(m); } }
    // Wie bei Google: echte Alternativstrecken (andere Pisten/Lifte), nicht nur andere Schwierigkeit
    const base = out.find(x => x.id === 'black') || out[0];
    if (base && !only) {
      const segLen = r => { const m = new Map(); r.edges.forEach(e => { if (e.seg != null && e.kind !== 'walk') m.set(e.seg, (m.get(e.seg) || 0) + e.len); }); return m; };
      const pen = new Set(segLen(base.route).keys());
      for (let k = 0; k < 4; k++) {
        const r = route(g, from, to, base.maxDiff, { segPen: pen, segPenF: 2.2 });
        if (!r) break;
        const L = segLen(r), tot = [...L.values()].reduce((a, b) => a + b, 0) || 1;
        let shared = 0; for (const [sg, l] of L) if (segLen(base.route).has(sg)) shared += l;
        const key = r.path.join(',');
        if (shared / tot < 0.7 && r.time + r.lead <= full(base) * 1.5 + 300 && !out.some(x => x.key === key)) out.push(meta(r, base, 'other' + k, 'Andere Strecke'));
        L.forEach((_, sg) => pen.add(sg));
      }
    }
    // Gleiche Lifte = gleiche Strecke für den Skifahrer: zusammenfassen (leichtere Variante bevorzugen, wenn kaum langsamer)
    const liftKey = x => x.route.steps.filter(s => s.kind === 'lift').map(s => s.key).join('|') + (x.hardest === 4 ? '|sk' : '');
    const groups = new Map();
    for (const x of out) { const k = liftKey(x); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
    const res = [];
    for (const gr of groups.values()) {
      const tmin = Math.min(...gr.map(full));
      const pick = gr.filter(x => full(x) <= tmin * 1.1 + 60).sort((a, b) => a.hardest - b.hardest || full(a) - full(b))[0];
      const DL = ['Leicht', 'Nur blau', 'Bis rot', 'Mit schwarz', 'Mit Skirouten'];
      if (gr.some(x => x.freeride)) pick.freeride = true;
      pick.labels = [pick.freeride ? 'Skirouten · nur für Könner' : DL[Math.max(0, pick.hardest)] || 'Zu Fuß'].concat(gr.some(x => /^other/.test(x.id)) && gr.every(x => /^other/.test(x.id)) ? ['Andere Strecke'] : []);
      pick.maxDiff = Math.min(...gr.filter(x => x === pick || x.route.time <= pick.route.time).map(x => x.maxDiff).concat(pick.maxDiff));
      res.push(pick);
    }
    // Skirouten-Variante nur, wenn sie spürbar schneller ist
    const nosk = res.filter(x => x.hardest < 4), bestNo = nosk.length ? Math.min(...nosk.map(full)) : Infinity;
    const fin = res.filter(x => x.hardest < 4 || x.freeride || full(x) < bestNo * 0.9 - 60);
    // Schnellste (ohne Skirouten) markieren
    let fast = null; fin.forEach(x => { if (x.hardest < 4 && (!fast || full(x) < full(fast))) fast = x; }); if (fast) fast.fastest = true;
    fin.sort((a, b) => full(a) - full(b));
    if (fr) { const k = fin.findIndex(x => x.freeride); if (k > 4) fin.splice(4, 0, fin.splice(k, 1)[0]); } // Skirouten-Variante nie abschneiden
    return fin.slice(0, 5); // bis zu 5 Vorschläge, schnellste zuerst
  }

  const api = { liftAt, prependRide, rideSec, costsFrom, costsTo, pisteTitle, pisteSub, extractSegments, buildGraph, route, alternatives, nearestNode, entrySeeds, farSeeds, nearestAny, dist, DIFF, LIFT_NAMES };
  if (typeof module !== 'undefined') module.exports = api; else root.SkiGraph = api;
})(this);
