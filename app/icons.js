'use strict';
// SkiNavi Symbole: eigene Linien-Icons (24×24) statt Emojis – für Oberfläche und Kartensymbole
const ICONS = {
  med: 'M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z',
  bank: 'M3 9.5 12 4l9 5.5M4.5 20h15M6 10.5v7M10 10.5v7M14 10.5v7M18 10.5v7',
  church: 'M12 2.5v4M10.3 4.3h3.4M12 6.5l-4.5 4.5V21h9V11zM4 21v-6l3.5-2.5M20 21v-6l-3.5-2.5M10.5 21v-3.5a1.5 1.5 0 0 1 3 0V21',
  bed: 'M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5M7 11.5a1.5 1.5 0 1 0 0-.01',
  calendar: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2',
  hut: 'M3 11.5 12 4l9 7.5M5.5 9.8V20h13V9.8M10 20v-5h4v5',
  food: 'M7 3v7M4.5 3v4.5a2.5 2.5 0 0 0 5 0V3M7 10v11M17 21V3c-2.2 0-3.5 3-3.5 7.5H17',
  cafe: 'M4 9h12v4.5A5.5 5.5 0 0 1 10.5 19h-1A5.5 5.5 0 0 1 4 13.5zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5v2.5M12 3.5v2.5',
  bar: 'M5 4h14l-7 8zM12 12v8M8 20h8',
  beer: 'M6 6h10v13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM16 9h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-2M6 6a2.5 2.5 0 0 1 3-3 3 3 0 0 1 5 .5A2.5 2.5 0 0 1 16 6',
  school: 'M14.5 3.5a2 2 0 1 0 .01 0M9 9l4.5 1.5-2.5 4 4 3M7 12l2-3M3.5 20.5 20.5 15',
  shop: 'M5 8h14l-1.2 13H6.2zM9 8V6.5a3 3 0 0 1 6 0V8',
  parking: 'M8 20V4h5.5a4.5 4.5 0 0 1 0 9H8',
  wc: 'M7 3.5a1.6 1.6 0 1 0 .01 0M17 3.5a1.6 1.6 0 1 0 .01 0M5 8h4l.5 6H8.5v6.5h-3V14h-1zM15 8h4l1.5 7H19v5.5h-4V15h-1.5zM12 3v18',
  lift: 'M3 6.5 21 3M12 4.8V8M7.5 8h9a2.5 2.5 0 0 1 2.5 2.5V17a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-6.5A2.5 2.5 0 0 1 7.5 8zM5 13.5h14',
  chair: 'M3 5.5 21 2.5M12 4v5M8 9h8M8.5 9v5h7v-5M7 14h10M9 14v4M15 14v4',
  ski: 'M14 3.5a2 2 0 1 0 .01 0M12.5 7.5 9 12l4 2.5-2 5M12.5 7.5l3.5 3 3-1M9 12l-3-1M4 18.5l15 3',
  sliders: 'M4 6h9M17 6h3M15 4v4M4 12h3M11 12h9M9 10v4M4 18h11M19 18h1M17 16v4',
  speaker: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  walk: 'M13 3.5a1.8 1.8 0 1 0 .01 0M10 21l2-6.5L15 17v4M8 12.5l2-5 3.5 1 2 3.5 2.5 1M12 14.5 13.5 8.5',
  pin: 'M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11zM12 7.5a2.5 2.5 0 1 0 .01 0',
  peak: 'M2.5 20 9.5 8l3.5 6 2.5-3.5L21.5 20zM7.4 11.6l2.1 1.4 1.8-1.8',
  village: 'M3 20V11l5-4 5 4v9M13 20v-6l4-3 4 3v6M2 20h20M7 20v-4h2v4',
  bus: 'M6 3.5h12A2 2 0 0 1 20 5.5V17H4V5.5a2 2 0 0 1 2-2zM4 11.5h16M7.5 20.5V17M16.5 20.5V17M7.5 14.3h.01M16.5 14.3h.01',
  locate: 'M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M12 6.5a5.5 5.5 0 1 0 .01 0M12 10.5a1.5 1.5 0 1 0 .01 0',
  chat: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1zM8 10h8M8 13h5',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  layers: 'M12 3 2.5 8 12 13l9.5-5zM2.5 12 12 17l9.5-5M2.5 16 12 21l9.5-5',
  clock: 'M12 3a9 9 0 1 0 .01 0M12 7v5l3.5 2',
  phone: 'M5 3.5h3.5l1.5 5-2.2 1.4a11 11 0 0 0 6.3 6.3l1.4-2.2 5 1.5V19a2 2 0 0 1-2 2A16.5 16.5 0 0 1 3 5.5a2 2 0 0 1 2-2z',
  web: 'M12 3a9 9 0 1 0 .01 0M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3',
  height: 'M2.5 20 9.5 8l3.5 6 2.5-3.5L21.5 20zM18 3v5M16 5l2-2 2 2',
  sun: 'M12 7.5a4.5 4.5 0 1 0 .01 0M12 1.8v2.4M12 19.8v2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M1.8 12h2.4M19.8 12h2.4M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7',
  info: 'M12 3a9 9 0 1 0 .01 0M12 11v6M12 7.5h.01',
  cuisine: 'M4 13h16a8 8 0 0 1-16 0zM2.5 13h19M9 9c0-1.5 1.5-1.5 1.5-3S9 4.5 9 3M13.5 9c0-1.5 1.5-1.5 1.5-3s-1.5-1.5-1.5-3',
  terrace: 'M12 7.5a3 3 0 1 0 .01 0M12 2v2M5 5l1.4 1.4M19 5l-1.4 1.4M3 12h2M19 12h2M4 20h16M7 20v-4h10v4',
  slope: 'M3 20h18L3 6zM8 20a6 6 0 0 0-1.5-4',
  warn: 'M12 3.5 2.5 20h19zM12 10v5M12 17.5h.01',
  snow: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.8 4.5 12 6.7l2.2-2.2M9.8 19.5l2.2-2.2 2.2 2.2',
  wind: 'M3 9h11a2.8 2.8 0 1 0-2.8-2.8M3 13h15a2.8 2.8 0 1 1-2.8 2.8M3 17h7a2.3 2.3 0 1 1-2.3 2.3',
  check: 'M12 3a9 9 0 1 0 .01 0M8 12.2l2.8 2.8L16 9.5',
  tree: 'M12 2.5 6.5 10H9l-4 6h14l-4-6h2.5zM12 16v5.5',
  barrier: 'M3 20 21 8M7 17.3V9M12 14V5.5M17 10.7V3M5 12.5l14-9',
  mountain: 'M2.5 20 9.5 8l3.5 6 2.5-3.5L21.5 20z',
  route: 'M6 19a2.5 2.5 0 1 0 .01 0M18 5a2.5 2.5 0 1 0 .01 0M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z'
};
// Emoji (aus Daten/Suche) → Symbol
const EMO = { '📅': 'calendar', '🛖': 'hut', '🍽️': 'food', '🍔': 'food', '☕': 'cafe', '🍸': 'bar', '🍺': 'beer', '🎿': 'school', '⛷️': 'ski', '🅿️': 'parking', '🚻': 'wc',
  '🚡': 'lift', '🚶': 'walk', '📍': 'pin', '⛰️': 'peak', '🏘️': 'village', '🚌': 'bus', '◎': 'locate', '🛒': 'shop', '🏨': 'bed', '🏠': 'village', 'ℹ️': 'info',
  '🆘': 'phone', '💊': 'med', '⚕️': 'med', '🏦': 'bank', '⛪': 'church', '🛍️': 'shop', '🏫': 'school', '🕑': 'clock', '📞': 'phone', '🌐': 'web', '☀️': 'terrace', '🍴': 'cuisine', '📐': 'slope', '🏔️': 'mountain', '⭐': 'star' };
function ico(name, cls) {
  const d = ICONS[EMO[name] || name] || ICONS.pin;
  return `<svg class="i ${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}
// Kartensymbol: farbige Scheibe, weißes Linien-Icon, feiner Schatten (als Bild für MapLibre)
function mapIcon(name, color, size) {
  const s = 2, W = (size || 30) * s, P = 5 * s, cv = document.createElement('canvas'); cv.width = W; cv.height = W + 4 * s;
  const x = cv.getContext('2d');
  x.shadowColor = 'rgba(10,30,60,.35)'; x.shadowBlur = 4 * s; x.shadowOffsetY = 1.5 * s;
  x.beginPath(); x.arc(W / 2, W / 2, W / 2 - 3 * s, 0, 7); x.fillStyle = color; x.fill();
  x.shadowColor = 'transparent';
  x.lineWidth = 2 * s; x.strokeStyle = '#fff'; x.stroke();
  const k = (W - 2 * P - 2 * s) / 24;
  x.save(); x.translate(P + s, P + s); x.scale(k, k);
  x.lineWidth = 2.1; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#fff';
  x.stroke(new Path2D(ICONS[name] || ICONS.pin)); x.restore();
  return { width: W, height: W + 4 * s, data: x.getImageData(0, 0, W, W + 4 * s).data };
}
