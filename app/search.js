// SkiNavi Suche: lokale Lifte/Pisten/Stationen + Orte, Hütten, Restaurants usw. über Photon (OSM)
(function (root) {
  'use strict';
  const BBOX = [10.03, 47.08, 10.34, 47.28]; // W, S, E, N
  const PHOTON = 'https://photon.komoot.io/api/';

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
      if (!s.name) continue;
      if (s.kind === 'lift') {
        const type = G.LIFT_NAMES ? G.LIFT_NAMES[s.liftType] : 'Lift';
        items.push({ name: s.name, sub: (type || 'Lift') + ' · Talstation', icon: '🚡', coord: s.coords[0], kind: 'lift', seg: s });
        items.push({ name: s.name + ' Bergstation', sub: (type || 'Lift') + ' · Bergstation', icon: '🚡', coord: s.coords[s.coords.length - 1], kind: 'lift', seg: s });
      } else if (s.kind === 'piste' && !s.area) {
        const k = norm(s.name).replace(/[^a-z0-9]+/g, '') + '|' + s.diff;
        if (seenPiste.has(k)) continue; // gleiche Piste in mehreren Stücken: Anfang des ersten Stücks
        const it = { name: s.name, sub: 'Piste · ' + DIFF_TXT[s.diff], icon: '⛷️', coord: s.coords[0], kind: 'piste', diff: s.diff, seg: s };
        seenPiste.set(k, it); items.push(it);
      }
    }
    items.forEach(i => { i.n = norm(i.name); });
    return items;
  }

  function searchLocal(index, q, max) {
    const nq = norm(q).trim();
    if (!nq) return [];
    const words = nq.split(/\s+/);
    const scored = [];
    for (const it of index) {
      if (!words.every(w => it.n.includes(w))) continue;
      let sc = it.n.startsWith(nq) ? 0 : (it.n.split(/[\s\-–]+/).some(t => t.startsWith(words[0])) ? 1 : 2);
      if (it.kind === 'lift') sc += /Bergstation/.test(it.name) ? 0.5 : -0.3;
      scored.push([sc, it.name.length, it]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return scored.slice(0, max || 8).map(x => x[2]);
  }

  let ctrl = null;
  async function searchPhoton(q, near) {
    if (ctrl) ctrl.abort();
    ctrl = new AbortController();
    const p = new URLSearchParams({ q, limit: '15', lang: 'de', bbox: BBOX.join(',') });
    if (near) { p.set('lat', near[1]); p.set('lon', near[0]); }
    const r = await fetch(PHOTON + '?' + p, { signal: ctrl.signal });
    if (!r.ok) throw new Error('Suche ' + r.status);
    const j = await r.json();
    const out = [], seen = new Set();
    for (const f of j.features) {
      const pr = f.properties, c = f.geometry.coordinates;
      if (c[0] < BBOX[0] || c[0] > BBOX[2] || c[1] < BBOX[1] || c[1] > BBOX[3]) continue;
      const t = POI_TYPES[pr.osm_key + ':' + pr.osm_value] || ['📍', pr.osm_value ? pr.osm_value.replace(/_/g, ' ') : 'Ort'];
      const name = pr.name || [pr.street, pr.housenumber].filter(Boolean).join(' ');
      if (!name) continue;
      const key = name + '|' + c[0].toFixed(3) + c[1].toFixed(3);
      if (seen.has(key)) continue; seen.add(key);
      const where = pr.city || pr.locality || pr.district || '';
      out.push({ name, sub: t[1] + (where && where !== name ? ' · ' + where : ''), icon: t[0], coord: c, kind: 'poi' });
    }
    return out;
  }

  root.SkiSearch = { buildIndex, searchLocal, searchPhoton, norm };
})(this);
