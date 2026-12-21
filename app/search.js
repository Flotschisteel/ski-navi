// SkiNavi Suche: lokale Lifte/Pisten/Stationen + Orte, Hütten, Restaurants usw. über Nominatim (OSM)
(function (root) {
  'use strict';
  const BBOX = [10.03, 47.08, 10.34, 47.28]; // W, S, E, N

  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');

  const POI_TYPES = {
    'tourism:alpine_hut': ['🛖', 'Hütte'], 'tourism:wilderness_hut': ['🛖', 'Hütte'], 'amenity:restaurant': ['🍽️', 'Restaurant'],
    'amenity:cafe': ['☕', 'Café'], 'amenity:bar': ['🍸', 'Bar'], 'amenity:pub': ['🍺', 'Lokal'], 'amenity:fast_food': ['🍔', 'Imbiss'],
    'amenity:ski_school': ['🎿', 'Skischule'], 'amenity:school': ['🏫', 'Schule'], 'amenity:parking': ['🅿️', 'Parkplatz'],
    'amenity:toilets': ['🚻', 'WC'], 'amenity:pharmacy': ['💊', 'Apotheke'], 'amenity:doctors': ['⚕️', 'Arzt'],
    'tourism:hotel': ['🏨', 'Hotel'], 'tourism:guest_house': ['🏠', 'Pension'], 'tourism:information': ['ℹ️', 'Info'],
    'shop:sports': ['🛒', 'Sportgeschäft'], 'shop:ski': ['🛒', 'Skiverleih'], 'highway:bus_stop': ['🚌', 'Bushaltestelle'],
    'natural:peak': ['⛰️', 'Gipfel'], 'aerialway:station': ['🚡', 'Liftstation'], 'place:village': ['🏘️', 'Ort'],
    'place:hamlet': ['🏘️', 'Ort'], 'place:town': ['🏘️', 'Ort'], 'place:locality': ['📍', 'Gebiet'], 'building:hut': ['🛖', 'Hütte']
  };
  const DIFF_TXT = ['Anfänger', 'blau', 'rot', 'schwarz', 'Skiroute'];

  // Lokaler Index aus dem Graphen
  function buildIndex(G) {
    const items = [];
    const seenPiste = new Map();
    for (const s of G.segs) {
      if (!s.name && !(s.kind === 'piste' && s.ref)) continue;
      if (s.kind === 'lift') {
        const type = G.LIFT_NAMES ? G.LIFT_NAMES[s.liftType] : 'Lift';
        items.push({ name: s.name, sub: (type || 'Lift') + ' · Talstation', icon: '🚡', coord: s.coords[0], kind: 'lift', seg: s });
        items.push({ name: s.name + ' Bergstation', sub: (type || 'Lift') + ' · Bergstation', icon: '🚡', coord: s.coords[s.coords.length - 1], kind: 'lift', seg: s });
      } else if (s.kind === 'piste' && !s.area) {
        const k = (s.ref || norm(s.name).replace(/[^a-z0-9]+/g, '')) + '|' + s.diff;
        if (seenPiste.has(k)) continue; // gleiche Piste in mehreren Stücken: Anfang des ersten Stücks
        // Nummer zuerst (wie Pistenplan), Name dahinter; Suche nach „53“ oder „Seichböden“ findet beide
        const sub = root.SkiGraph ? root.SkiGraph.pisteSub(s) : '';
        const title = root.SkiGraph ? root.SkiGraph.pisteTitle(s) : s.name;
        const it = { name: title + (sub ? ' · ' + sub : ''), sub: (/^Skiroute/.test(title) ? 'Skiroute' : 'Piste · ' + DIFF_TXT[s.diff]), icon: '⛷️', coord: s.coords[0], kind: 'piste', diff: s.diff, seg: s };
        seenPiste.set(k, it); items.push(it);
      }
    }
    // Orte zuerst (Flo 21.12.: „Stuben“ eintippen → zuerst der Ort, dann Lifte/Hütten/Hotels)
    PLACES.forEach(([name, x, y, alias]) => items.push({ name, sub: 'Ort', icon: '🏘️', coord: [x, y], kind: 'place', alias }));
    items.forEach(i => { i.n = norm(i.name) + (i.alias ? ' ' + norm(i.alias) : ''); });
    return items;
  }

  const PLACES = [ // Ortsmitte (ungefähr), [Name, Länge, Breite, Suchwörter]
    ['St. Anton am Arlberg', 10.2645, 47.1290, 'sankt anton st anton'], ['Nasserein', 10.2780, 47.1315], ['St. Jakob am Arlberg', 10.2950, 47.1360, 'sankt jakob'],
    ['Pettneu am Arlberg', 10.3420, 47.1465], ['St. Christoph am Arlberg', 10.2134, 47.1279, 'sankt christoph'], ['Stuben am Arlberg', 10.1583, 47.1395],
    ['Alpe Rauz', 10.1860, 47.1410, 'rauz'], ['Zürs', 10.1640, 47.1705, 'zuers zurs'], ['Lech', 10.1420, 47.2095, 'lech am arlberg'], ['Oberlech', 10.1420, 47.2200],
    ['Zug (Lech)', 10.1050, 47.2000], ['Warth', 10.1832, 47.2575], ['Schröcken', 10.0923, 47.2581, 'schroecken'], ['Hochkrumbach', 10.1340, 47.2706],
    ['Klösterle', 10.0920, 47.1312, 'kloesterle'], ['Langen am Arlberg', 10.1210, 47.1318]
  ];
  // Tippfehler-tolerant: doppelte Buchstaben, ie/i, ph/f, ck/k, th/t, tz/z, y/i gleich behandeln; sonst 1 Fehler je Wort (ab 5 Zeichen)
  const loose = s => s.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/th/g, 't').replace(/tz/g, 'z').replace(/ie/g, 'i').replace(/y/g, 'i').replace(/(.)\1+/g, '$1');
  function lev1(a, b) { // höchstens 1 Einfügen/Löschen/Ersetzen/Vertauschen?
    if (a === b) return true; const la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
    let i = 0; while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  function fuzzyWord(w, it) {
    if (!it.l) { it.l = loose(it.n); it.lt = it.l.split(/[\s\-–,.()]+/).filter(Boolean); }
    const lw = loose(w);
    if (it.l.includes(lw)) return 1; // gleich bis auf Schreibweise → vor reinen Tippfehler-Treffern
    if (lw.length < 5) return 0;
    return it.lt.some(t => lev1(lw, t) || (t.length > lw.length && lev1(lw, t.slice(0, lw.length)))) ? 2 : 0;
  }
  function searchLocal(index, q, max) {
    const nq = norm(q).trim();
    if (!nq) return [];
    const words = nq.split(/\s+/);
    const scored = [];
    for (const it of index) {
      let sc;
      if (words.every(w => it.n.includes(w))) sc = it.n.startsWith(nq) ? 0 : (it.n.split(/[\s\-–]+/).some(t => t.startsWith(words[0])) ? 1 : 2);
      else { const f = words.map(w => fuzzyWord(w, it)); if (f.includes(0)) continue; sc = f.includes(2) ? 3.6 : 3; }
      if (it.kind === 'lift') sc += /Bergstation/.test(it.name) ? 0.5 : -0.3;
      if (it.kind === 'place') sc -= 3; // Orte immer oben
      scored.push([sc, it.name.length, it]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return scored.slice(0, max || 8).map(x => x[2]);
  }

  // Orte, Hütten, Restaurants … über Nominatim (OpenStreetMap). Sparsam: Cache + längere Pause beim Tippen.
  const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
  const cache = new Map();
  let ctrl = null;
  // Freie Dienste schonen (Nominatim-Regel: höchstens 1 Anfrage pro Sekunde, Ergebnisse zwischenspeichern):
  // Antworten 7 Tage im Handy merken, Anfragen pro Dienst mindestens 1,1 s auseinander
  const last = {};
  async function polite(url, opt) {
    const ck = 'skinavi.c:' + url;
    try { const c = JSON.parse(localStorage.getItem(ck) || 'null'); if (c && Date.now() - c.t < 7 * 864e5) return c.v; } catch (e) {}
    const host = new URL(url).host, gap = (opt && opt.gap) || 1100;
    const wait = Math.max(0, (last[host] || 0) + gap - Date.now()); last[host] = Date.now() + wait;
    if (wait) await new Promise(r => setTimeout(r, wait));
    if (opt && opt.signal && opt.signal.aborted) throw new DOMException('abort', 'AbortError');
    const r = await fetch(url, { signal: opt && opt.signal });
    if (!r.ok) throw new Error(host + ' ' + r.status);
    const v = await r.json();
    try {
      localStorage.setItem(ck, JSON.stringify({ t: Date.now(), v }));
      const keys = Object.keys(localStorage).filter(k => k.startsWith('skinavi.c:'));
      if (keys.length > 300) keys.slice(0, keys.length - 250).forEach(k => localStorage.removeItem(k));
    } catch (e) {}
    return v;
  }
  async function searchRemote(q) {
    const key = norm(q).trim();
    if (cache.has(key)) return cache.get(key);
    if (ctrl) ctrl.abort();
    ctrl = new AbortController();
    const p = new URLSearchParams({ q, format: 'jsonv2', limit: '15', viewbox: [BBOX[0], BBOX[3], BBOX[2], BBOX[1]].join(','), bounded: '1', 'accept-language': 'de', addressdetails: '1' });
    const j = await polite(NOMINATIM + '?' + p, { signal: ctrl.signal });
    const out = [], seen = new Set();
    for (const f of j) {
      const c = [+f.lon, +f.lat];
      const t = POI_TYPES[f.category + ':' + f.type] || ['📍', (f.type || 'Ort').replace(/_/g, ' ')];
      const a = f.address || {};
      const name = f.name || [a.road, a.house_number].filter(Boolean).join(' ') || f.display_name.split(',')[0];
      if (!name) continue;
      const k = name + '|' + c[0].toFixed(3) + c[1].toFixed(3);
      if (seen.has(k)) continue; seen.add(k);
      const where = a.village || a.town || a.hamlet || a.city || a.municipality || '';
      out.push({ name, sub: t[1] + (where && where !== name ? ' · ' + where : ''), icon: t[0], coord: c, kind: 'poi' });
    }
    cache.set(key, out);
    return out;
  }

  root.SkiSearch = { buildIndex, searchLocal, searchRemote, norm, polite };
})(this);
