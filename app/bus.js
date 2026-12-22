// Busse: amtliche Soll-Fahrplandaten (GTFS, Mobilitätsverbünde Österreich, CC BY 4.0),
// offline aus data/bus*.json. Keine Live-Verspätungen.
// Abfahrten je Haltestelle + Verbindungssuche (Connection Scan) mit Fußwegen und Umstiegen.
const BUS = (() => {
  const WALK = 1.1, DETOUR = 1.3;      // Gehtempo m/s, Umwegfaktor Luftlinie → Gehweg
  const ORIGIN_M = 1500, XFER_M = 300; // max. Fußweg zur ersten Haltestelle / zum Umsteigen
  const SLACK = 60;                     // Umsteigezeit Bus → Bus
  let D = null, P = null, day0 = 0, foot = [];
  const days = new Map();

  function dist(a, b) {
    const R = 6371000, t = Math.PI / 180, dLa = (b[1] - a[1]) * t, dLo = (b[0] - a[0]) * t;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const coord = i => [D.stops[i][1], D.stops[i][2]];
  function load() {
    if (D) return Promise.resolve(D);
    if (!AREA.files.bus) return Promise.reject(new Error('kein Busfahrplan für dieses Gebiet'));
    return P || (P = fetch(AREA.files.bus).then(r => { if (!r.ok) throw new Error('bus ' + r.status); return r.json(); }).then(d => {
      D = d;
      const s = d.day0; day0 = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6)).getTime();
      foot = d.stops.map(() => []);
      for (let i = 0; i < d.stops.length; i++) for (let j = i + 1; j < d.stops.length; j++) {
        const m = dist(coord(i), coord(j));
        if (m <= XFER_M) { const t = m * DETOUR / WALK; foot[i].push([j, t]); foot[j].push([i, t]); }
      }
      return d;
    }).catch(e => { P = null; throw e; }));
  }
  const ready = () => !!D;
  function dayIdx(date) { const m = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(); return Math.round((m - day0) / 864e5); }
  function midnight(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(); }
  // Alle Teilfahrten (Halt i → Halt i+1) eines Tages, nach Abfahrt sortiert; Zeiten in Sekunden ab Mitternacht
  function conns(k) {
    if (days.has(k)) return days.get(k);
    const out = [];
    D.trips.forEach((t, ti) => {
      const sv = D.services[t[2]];
      if (!sv || sv[k] !== '1') return;
      const st = t[3];
      for (let i = 0; i + 1 < st.length; i++) out.push([st[i][1], st[i + 1][1], ti, i]);
    });
    out.sort((a, b) => a[0] - b[0]);
    days.set(k, out);
    return out;
  }
  const inData = date => { const k = dayIdx(date); return k >= 0 && D.services[0] && k < D.services[0].length; };
  const line = ti => D.routes[D.trips[ti][0]][0];
  const head = ti => D.trips[ti][1] || D.stops[D.trips[ti][3][D.trips[ti][3].length - 1][0]][0];
  function nearStops(c, maxM) {
    return D.stops.map((s, i) => [i, dist(c, [s[1], s[2]])]).filter(x => x[1] <= maxM).sort((a, b) => a[1] - b[1]);
  }
  // Nächste Abfahrten an einer Haltestelle (heute, bei Bedarf auch morgen früh)
  function departures(stop, when, n) {
    when = when || new Date(); n = n || 8;
    const res = [];
    for (let off = 0; off < 2 && res.length < n; off++) {
      const date = new Date(when.getTime() + off * 864e5);
      if (!inData(date)) continue;
      const base = midnight(date), now = (when.getTime() - base) / 1000;
      for (const c of conns(dayIdx(date))) {
        if (c[0] < now - 30) continue;
        const t = D.trips[c[2]];
        if (t[3][c[3]][0] !== stop) continue;
        res.push({ at: base + c[0] * 1000, line: line(c[2]), head: head(c[2]), trip: c[2] });
        if (res.length >= n) break;
      }
    }
    return res;
  }
  // Linien, die an einer Haltestelle halten (für die Kopfzeile)
  function linesAt(stop) {
    const s = new Set();
    D.trips.forEach(t => { if (t[3].some((x, i) => x[0] === stop && i < t[3].length - 1)) s.add(D.routes[t[0]][0]); });
    return [...s].sort((a, b) => (parseInt(a) || 999) - (parseInt(b) || 999) || a.localeCompare(b));
  }
  // Verbindung von a nach b ab „when“. tail(stop) = Sekunden von der Haltestelle bis zum Ziel (Fußweg, Piste …) oder Infinity.
  // Ergebnis: { legs: [{type:'walk'|'bus', …}], dep, arr, stop } mit Zeiten in ms, oder null.
  // Fährt bald nichts (z. B. abends), die nächste Verbindung suchen: erst den Rest des Tages, dann ab dem nächsten Morgen (bis 2 Tage)
  function plan(a, when, tail, opts) {
    if (!D) return null;
    when = when || new Date(); opts = opts || {};
    let r = planOnce(a, when, tail, opts);
    if (r) return r;
    r = planOnce(a, when, tail, Object.assign({}, opts, { maxWait: 86400 }));
    for (let d = 1; !r && d <= 2; d++) {
      const m = new Date(when.getFullYear(), when.getMonth(), when.getDate() + d, 4, 0);
      r = planOnce(a, m, tail, Object.assign({}, opts, { maxWait: 86400 }));
      if (r) r.when = when.getTime();
    }
    return r;
  }
  function planOnce(a, when, tail, opts) {
    if (!inData(when)) return null;
    const k = dayIdx(when), base = midnight(when), t0 = (when.getTime() - base) / 1000;
    const maxWait = opts.maxWait || 5400;
    const n = D.stops.length, T = new Float64Array(n).fill(Infinity), J = new Array(n), board = new Map();
    for (const [i, m] of nearStops(a, opts.originM || ORIGIN_M)) { if (opts.originOk && !opts.originOk(i, m)) continue; T[i] = t0 + m * DETOUR / WALK; J[i] = { t: 'walk', m }; }
    // Zubringer über Pisten/Lifte (vom Berg ins Tal): [Haltestelle, Sekunden, Info]
    for (const [i, sec, meta] of opts.pre || []) if (t0 + sec < T[i]) { T[i] = t0 + sec; J[i] = { t: 'pre', sec, meta }; }
    const relaxFoot = i => { for (const [j, w] of foot[i]) if (T[i] + w < T[j]) { T[j] = T[i] + w; J[j] = { t: 'foot', from: i, w }; } };
    for (const c of conns(k)) {
      if (c[0] < t0) continue;
      if (c[0] > t0 + maxWait + 3 * 3600) break;
      const tr = D.trips[c[2]], s0 = tr[3][c[3]][0], s1 = tr[3][c[3] + 1][0];
      if (!board.has(c[2])) {
        const slack = J[s0] && J[s0].t === 'bus' ? SLACK : 0;
        if (T[s0] + slack <= c[0] && c[0] <= t0 + maxWait) board.set(c[2], c[3]);
      }
      if (board.has(c[2]) && c[1] < T[s1]) {
        T[s1] = c[1]; J[s1] = { t: 'bus', trip: c[2], bi: board.get(c[2]), ai: c[3] + 1 };
        relaxFoot(s1);
      }
    }
    // beste Ausstiegs-Haltestelle (nur mit echter Busfahrt)
    let best = -1, bestT = Infinity;
    const usedBus = i => { for (let g = 0, x = i; g < 20 && J[x]; g++) { if (J[x].t === 'bus') return true; if (J[x].t === 'walk' || J[x].t === 'pre') return false; x = J[x].from; } return false; };
    for (let i = 0; i < n; i++) {
      if (!isFinite(T[i]) || !usedBus(i)) continue;
      const tt = tail(i, base + T[i] * 1000);
      if (isFinite(tt) && T[i] + tt < bestT) { bestT = T[i] + tt; best = i; }
    }
    if (best < 0) return null;
    // Weg rückwärts aufbauen
    const legs = [];
    for (let x = best, g = 0; g < 40; g++) {
      const j = J[x];
      if (j.t === 'pre') { legs.unshift({ type: 'pre', toStop: x, to: coord(x), time: j.sec, meta: j.meta }); break; }
      if (j.t === 'walk') { legs.unshift({ type: 'walk', from: a, to: coord(x), toStop: x, len: j.m * DETOUR, time: j.m * DETOUR / WALK }); break; }
      if (j.t === 'foot') { legs.unshift({ type: 'walk', from: coord(j.from), to: coord(x), fromStop: j.from, toStop: x, len: j.w * WALK, time: j.w }); x = j.from; continue; }
      const tr = D.trips[j.trip], st = tr[3];
      const s0 = st[j.bi][0];
      legs.unshift({ type: 'bus', trip: j.trip, bi: j.bi, ai: j.ai, line: line(j.trip), head: head(j.trip), from: coord(s0), to: coord(st[j.ai][0]), fromStop: s0, toStop: st[j.ai][0],
        dep: base + st[j.bi][1] * 1000, arr: base + st[j.ai][1] * 1000, stops: j.ai - j.bi,
        coords: shapeCoords(tr, j.bi, j.ai) });
      x = s0;
    }
    // Umweg vermeiden: fährt ein späterer Bus auch an einer früheren Einstiegs-Haltestelle vorbei, gleich dort einsteigen
    for (let k = legs.length - 1; k > 0; k--) {
      const L = legs[k]; if (L.type !== 'bus') continue;
      const st = D.trips[L.trip][3];
      for (let jj = 0; jj < k; jj++) {
        const E = legs[jj]; if (E.type !== 'bus') continue;
        const x = st.findIndex((y, q) => q > L.bi && q < L.ai && y[0] === E.fromStop && base + y[1] * 1000 >= E.dep);
        if (x < 0) continue;
        const nl = Object.assign({}, L, { bi: x, from: coord(E.fromStop), fromStop: E.fromStop, dep: base + st[x][1] * 1000, stops: L.ai - x, coords: shapeCoords(D.trips[L.trip], x, L.ai) });
        legs.splice(jj, k - jj + 1, nl); k = jj; break;
      }
    }
    // Umsteigen so früh wie möglich: fährt der Anschlussbus schon an einer früheren Haltestelle des ersten Busses vorbei
    // (z. B. Stuben → Rauz → St. Anton statt erst bis Lech und wieder zurück), dort aussteigen und umsteigen
    for (let k = 1; k < legs.length; k++) {
      const E = legs[k - 1], L = legs[k];
      if (E.type !== 'bus' || L.type !== 'bus') continue;
      const se = D.trips[E.trip][3], sl = D.trips[L.trip][3];
      let done = false;
      for (let q = E.bi + 1; q < E.ai && !done; q++) {
        const x = sl.findIndex((y, r) => r > L.bi && r < L.ai && y[0] === se[q][0] && y[1] >= se[q][1] + SLACK);
        if (x < 0) continue;
        legs[k - 1] = Object.assign({}, E, { ai: q, to: coord(se[q][0]), toStop: se[q][0], arr: base + se[q][1] * 1000, stops: q - E.bi, coords: shapeCoords(D.trips[E.trip], E.bi, q) });
        legs[k] = Object.assign({}, L, { bi: x, from: coord(sl[x][0]), fromStop: sl[x][0], dep: base + sl[x][1] * 1000, stops: L.ai - x, coords: shapeCoords(D.trips[L.trip], x, L.ai) });
        done = true;
      }
    }
    // kurzer Hopser (1 Halt, ≤ 2,5 min) zum Umsteigen: lieber gleich zur Umsteige-Haltestelle gehen, wenn der Anschluss reicht
    const b0 = legs.findIndex(l => l.type === 'bus'), b1 = legs.findIndex((l, i) => i > b0 && l.type === 'bus');
    if (b0 >= 0 && b1 > 0 && legs[0].type !== 'pre' && legs[b0].stops <= 2 && legs[b0].arr - legs[b0].dep <= 150000) {
      const m = dist(a, legs[b1].from), wt = m * DETOUR / WALK;
      if (m <= (opts.originM || ORIGIN_M) && (!opts.originOk || opts.originOk(legs[b1].fromStop, m)) && when.getTime() + wt * 1000 + 30000 <= legs[b1].dep) legs.splice(0, b1, { type: 'walk', from: a, to: legs[b1].from, toStop: legs[b1].fromStop, len: m * DETOUR, time: wt });
    }
    const firstBus = legs.find(l => l.type === 'bus');
    return { legs, stop: best, arrStop: base + T[best] * 1000, arr: base + bestT * 1000, dep: firstBus.dep, when: when.getTime() };
  }
  // Linienverlauf zwischen zwei Halten: Stück der Form (shape) zwischen den nächstgelegenen Punkten
  function shapeCoords(tr, bi, ai) {
    const pts = tr[3].slice(bi, ai + 1).map(x => coord(x[0]));
    const sh = tr[4] >= 0 ? D.shapes[tr[4]] : null;
    if (!sh || sh.length < 2) return pts;
    const near = (c, from) => { let bi_ = from, bd = Infinity; for (let i = from; i < sh.length; i++) { const d = dist(c, sh[i]); if (d < bd) { bd = d; bi_ = i; } } return [bi_, bd]; };
    const [i0, d0] = near(pts[0], 0), [i1, d1] = near(pts[pts.length - 1], i0);
    if (d0 > 250 || d1 > 250 || i1 <= i0) return pts;
    return [pts[0]].concat(sh.slice(i0, i1 + 1), [pts[pts.length - 1]]);
  }
  function stopsGeo() {
    const sl = stopLines();
    return { type: 'FeatureCollection', features: D.stops.map((s, i) => ({ type: 'Feature', id: i, properties: { i, name: s[0], lines: sl[i] }, geometry: { type: 'Point', coordinates: [s[1], s[2]] } })) };
  }
  // Linienverläufe für die Karte (wie Google Maps die ÖV-Linien zeigt), je Form mit Liniennummern
  // Je Abschnitt zwischen zwei Haltestellen eine Linie mit ALLEN Linien, die dort fahren (statt übereinanderliegender
  // Formen je Fahrt – sonst sieht man z. B. in Lech nur „703“, obwohl auch 750/760 dort fahren)
  function linesGeo() {
    const seg = new Map();
    D.trips.forEach(t => {
      const st = t[3], ref = D.routes[t[0]][0];
      for (let i = 0; i + 1 < st.length; i++) {
        const u = st[i][0], v = st[i + 1][0]; if (u === v) continue;
        const k = u < v ? u + '-' + v : v + '-' + u;
        let g = seg.get(k);
        if (!g) { g = { c: shapeCoords(t, i, i + 1), r: new Set() }; seg.set(k, g); }
        g.r.add(ref);
      }
    });
    const ord = (a, b) => (parseInt(a) || 999) - (parseInt(b) || 999) || a.localeCompare(b);
    return { type: 'FeatureCollection', features: [...seg.values()].map(g => ({ type: 'Feature', properties: { ref: [...g.r].sort(ord).join(' · ') }, geometry: { type: 'LineString', coordinates: g.c } })) };
  }
  // Linien je Haltestelle für die Beschriftung an der Haltestelle
  function stopLines() {
    const m = D.stops.map(() => new Set());
    D.trips.forEach(t => t[3].forEach(x => m[x[0]].add(D.routes[t[0]][0])));
    return m.map(x => [...x].sort((a, b) => (parseInt(a) || 999) - (parseInt(b) || 999) || a.localeCompare(b)).join(' '));
  }
  // Datenstand für die Fußzeile
  function validTo() { const s = D.services[0] ? D.services[0].length : 0; const d = new Date(day0 + (s - 1) * 864e5); return d; }
  return { load, ready, departures, linesAt, plan, nearStops, stopsGeo, linesGeo, validTo, coord, name: i => D.stops[i][0], get src() { return D && D.src; }, dist };
})();
