'use strict';
// SkiNavi: Hütten, Restaurants, Skischulen usw. auf der Karte (Daten: OpenStreetMap) + eigene Sterne-Bewertung
const SkiPOI = (() => {
  const CAT = {
    hut:        { ic: '🛖', t: 'Hütte · Bergrestaurant', c: '#8d4f1f', z: 11.5 },
    restaurant: { ic: '🍽️', t: 'Restaurant', c: '#e8710a', z: 13 },
    fast_food:  { ic: '🍔', t: 'Imbiss · SB-Restaurant', c: '#e8710a', z: 13 },
    cafe:       { ic: '☕', t: 'Café', c: '#a0522d', z: 13 },
    bar:        { ic: '🍸', t: 'Bar · Après-Ski', c: '#c2185b', z: 13 },
    pub:        { ic: '🍺', t: 'Lokal · Après-Ski', c: '#c2185b', z: 13 },
    ski_school: { ic: '🎿', t: 'Skischule', c: '#1a73e8', z: 12.5 },
    sports:     { ic: '⛷️', t: 'Sportgeschäft · Skiverleih', c: '#1a73e8', z: 14 },
    parking:    { ic: '🅿️', t: 'Parkplatz', c: '#1a56db', z: 13.5 },
    toilets:    { ic: '🚻', t: 'WC', c: '#5f6368', z: 14.5 }
  };
  const HUT_RE = /h[üu]tte|alm\b|alpe\b|alm$|alpe$|stub|berg|panorama|bodenalpe|sb[- ]|restaurant (galzig|gampen|rendl)|valluga|sonnenkopf|himmeleck/i;
  function catOf(o) {
    if (o.k === 'alpine_hut') return 'hut';
    if ((o.k === 'restaurant' || o.k === 'fast_food' || o.k === 'cafe' || o.k === 'bar') && (HUT_RE.test(o.n) || (o.ele && +o.ele > 1450))) return 'hut';
    return CAT[o.k] ? o.k : null;
  }
  const key = o => 'skinavi.rate.' + o.n + '@' + o.c[0].toFixed(4) + ',' + o.c[1].toFixed(4);
  const getRate = o => +(localStorage.getItem(key(o)) || 0);

  let pois = [];
  function toGeo() {
    return { type: 'FeatureCollection', features: pois.map((o, i) => ({ type: 'Feature', id: i,
      properties: { i, cat: o.cat, name: o.n, r: getRate(o), z: CAT[o.cat].z },
      geometry: { type: 'Point', coordinates: o.c } })) };
  }

  // Symbol je Kategorie: weißer Kreis mit farbigem Rand und Emoji (auf Canvas gezeichnet, keine Fremd-Icons)
  function icon(cat) {
    const s = 2, W = 34 * s, cv = document.createElement('canvas'); cv.width = cv.height = W;
    const x = cv.getContext('2d');
    x.beginPath(); x.arc(W / 2, W / 2, W / 2 - 3 * s, 0, 7); x.fillStyle = '#fff'; x.shadowColor = '#0006'; x.shadowBlur = 3 * s; x.fill();
    x.shadowBlur = 0; x.lineWidth = 2.5 * s; x.strokeStyle = CAT[cat].c; x.stroke();
    x.font = `${17 * s}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(CAT[cat].ic, W / 2, W / 2 + 1.5 * s);
    return { width: W, height: W, data: x.getImageData(0, 0, W, W).data };
  }

  function addToMap(map, list) {
    pois = list.map(o => Object.assign({}, o, { cat: catOf(o) })).filter(o => o.cat && (o.n || o.cat === 'toilets' || o.cat === 'parking'));
    Object.keys(CAT).forEach(c => map.addImage('poi-' + c, icon(c), { pixelRatio: 2 }));
    for (let n = 1; n <= 5; n++) map.addImage('stars-' + n, starsImg(n), { pixelRatio: 2 });
    map.addSource('poi', { type: 'geojson', data: toGeo() });
    map.addLayer({ id: 'poi', type: 'symbol', source: 'poi', minzoom: 11.5,
      filter: ['>=', ['zoom'], ['get', 'z']],
      layout: {
        'icon-image': ['concat', 'poi-', ['get', 'cat']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, ['case', ['==', ['get', 'cat'], 'hut'], 1.0, 0.7], 16, ['case', ['==', ['get', 'cat'], 'hut'], 1.3, 0.95]],
        'icon-allow-overlap': false, 'symbol-sort-key': ['match', ['get', 'cat'], 'hut', 0, 'ski_school', 1, 2],
        'text-field': ['get', 'name'],
        'text-font': ['Open Sans Semibold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 16, 13],
        'text-offset': [0, 1.25], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9
      },
      paint: { 'text-color': ['case', ['==', ['get', 'cat'], 'hut'], '#5a2d0c', '#3b2a1a'], 'text-halo-color': '#fff', 'text-halo-width': 2 } });
    map.addLayer({ id: 'poi-stars', type: 'symbol', source: 'poi', minzoom: 12, filter: ['>', ['get', 'r'], 0],
      layout: { 'icon-image': ['concat', 'stars-', ['to-string', ['get', 'r']]], 'icon-anchor': 'bottom', 'icon-offset': [0, -17], 'icon-allow-overlap': true, 'icon-size': 0.9 } });
  }

  // Sterne-Plakette über dem Symbol (Kartenschrift hat kein ★, daher als Bild)
  function starsImg(n) {
    const s = 2, W = 5 * 13 * s + 8 * s, H = 16 * s, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.shadowColor = '#0005'; x.shadowBlur = 2 * s; x.beginPath(); if (x.roundRect) x.roundRect(1 * s, 1 * s, W - 2 * s, H - 2 * s, 7 * s); else x.rect(1 * s, 1 * s, W - 2 * s, H - 2 * s); x.fill(); x.shadowBlur = 0;
    for (let i = 0; i < 5; i++) {
      const cx = 4 * s + 6.5 * s + i * 13 * s, cy = H / 2, R = 5.6 * s, r = 2.4 * s;
      x.beginPath();
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r : R; x.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a)); }
      x.closePath(); x.fillStyle = i < n ? '#f5b301' : '#d6dde6'; x.fill();
    }
    return { width: W, height: H, data: x.getImageData(0, 0, W, H).data };
  }
  function indexItems() {
    return pois.filter(o => o.n).map(o => ({ name: o.n, sub: CAT[o.cat].t + (o['addr:city'] ? ' · ' + o['addr:city'] : ''), icon: CAT[o.cat].ic, coord: o.c, kind: 'poi-local', poi: o }));
  }
  function place(i) { const o = pois[i]; return { name: o.n || CAT[o.cat].t, sub: CAT[o.cat].t, icon: CAT[o.cat].ic, coord: o.c, poi: o }; }
  function nearest(c, maxM) {
    let best = null;
    pois.forEach((o, i) => { if (!o.n) return; const d = SkiGraph.dist(c, o.c); if (d <= maxM && (!best || d < best[1])) best = [i, d]; });
    return best;
  }

  // Öffnungszeiten aus OSM lesbar auf Deutsch
  const DAYS = { Mo: 'Mo', Tu: 'Di', We: 'Mi', Th: 'Do', Fr: 'Fr', Sa: 'Sa', Su: 'So', PH: 'Feiertag' };
  const MON = { Jan: 'Jan', Feb: 'Feb', Mar: 'Mär', Apr: 'Apr', May: 'Mai', Jun: 'Jun', Jul: 'Jul', Aug: 'Aug', Sep: 'Sep', Oct: 'Okt', Nov: 'Nov', Dec: 'Dez' };
  function hours(h) {
    return h.replace(/"/g, '').replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, m => DAYS[m]).replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, m => MON[m])
      .replace(/\boff\b/g, 'geschlossen').replace(/-/g, '–').replace(/;\s*/g, '<br>').replace(/,\s*/g, ', ');
  }
  const CUISINE = { regional: 'regional', austrian: 'österreichisch', italian: 'italienisch', pizza: 'Pizza', pasta: 'Pasta', burger: 'Burger', international: 'international', thai: 'thailändisch', spanish: 'spanisch', barbecue: 'Grill', fondue: 'Fondue', kebab: 'Kebab', mexican: 'mexikanisch', american: 'amerikanisch', coffee_shop: 'Kaffee', traditional: 'traditionell' };

  function detailsHtml(o) {
    const r = getRate(o), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rows = [];
    if (o.opening_hours) rows.push(['🕑', hours(esc(o.opening_hours))]);
    if (o.cuisine) rows.push(['🍴', o.cuisine.split(';').map(c => CUISINE[c] || c).join(', ')]);
    if (o.ele) rows.push(['⛰️', `${o.ele} m Seehöhe`]);
    if (o.outdoor_seating === 'yes' || o.outdoor_seating === 'balcony') rows.push(['☀️', 'Sonnenterrasse']);
    if (o.description) rows.push(['ℹ️', esc(o.description)]);
    if (o.phone) rows.push(['📞', `<a href="tel:${esc(o.phone.replace(/[^+\d]/g, ''))}">${esc(o.phone)}</a>`]);
    if (o.website) rows.push(['🌐', `<a href="${esc(o.website)}" target="_blank" rel="noopener">${esc(o.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`]);
    const stars = [1, 2, 3, 4, 5].map(n => `<button class="star ${n <= r ? 'on' : ''}" data-n="${n}" aria-label="${n} Sterne">★</button>`).join('');
    const gq = encodeURIComponent(o.n + ' ' + (o['addr:city'] || 'Arlberg'));
    return `<div class="rating"><span class="rl">Deine Bewertung</span><span class="stars">${stars}</span></div>
      ${rows.length ? `<ul class="info">${rows.map(([i, t]) => `<li><span>${i}</span><span>${t}</span></li>`).join('')}</ul>` : ''}
      <a class="reviews" href="https://www.google.com/maps/search/?api=1&query=${gq}" target="_blank" rel="noopener">Bewertungen & Fotos bei Google ansehen ›</a>`;
  }
  function bindStars(root, o, map) {
    root.querySelectorAll('.star').forEach(b => b.onclick = () => {
      const n = +b.dataset.n, cur = getRate(o), v = n === cur ? 0 : n;
      if (v) localStorage.setItem(key(o), v); else localStorage.removeItem(key(o));
      root.querySelectorAll('.star').forEach(x => x.classList.toggle('on', +x.dataset.n <= v));
      if (map.getSource('poi')) map.getSource('poi').setData(toGeo());
    });
  }
  return { CAT, addToMap, indexItems, place, nearest, detailsHtml, bindStars };
})();
