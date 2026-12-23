'use strict';
// A2B Ski Gebiete: alles, was je Skigebiet verschieden ist (Daten-Dateien, Orte, Wetterpunkte, Lawinenregionen, Links).
// Neues Gebiet: hier eintragen + Daten bauen (README „Neues Gebiet“). Der Rest der App ist für alle Gebiete gleich.
// Immer nur EIN Gebiet ist geladen (schnell, wenig Daten); Wechsel = merken und neu laden.
const AREAS = {
  arlberg: {
    name: 'Arlberg', sub: 'St. Anton · Lech · Zürs · Stuben · Warth', at: 'am Arlberg',
    box: [10.03, 47.08, 10.34, 47.28], center: [10.2, 47.17], wxView: [10.19, 47.19],
    files: { ski: 'data/arlberg.json', poi: 'data/poi.json', bus: 'data/bus.json', terrain: 'data/terrain', events: 'data/events.json', apres: 'data/apres.json' },
    places: [ // Ortsmitte (ungefähr), [Name, Länge, Breite, Suchwörter]
      ['St. Anton am Arlberg', 10.2645, 47.1290, 'sankt anton st anton'], ['Nasserein', 10.2780, 47.1315], ['St. Jakob am Arlberg', 10.2950, 47.1360, 'sankt jakob'],
      ['Pettneu am Arlberg', 10.3420, 47.1465], ['St. Christoph am Arlberg', 10.2134, 47.1279, 'sankt christoph'], ['Stuben am Arlberg', 10.1583, 47.1395],
      ['Alpe Rauz', 10.1860, 47.1410, 'rauz'], ['Zürs', 10.1640, 47.1705, 'zuers zurs'], ['Lech', 10.1420, 47.2095, 'lech am arlberg'], ['Oberlech', 10.1420, 47.2200],
      ['Zug (Lech)', 10.1050, 47.2000], ['Warth', 10.1832, 47.2575], ['Schröcken', 10.0923, 47.2581, 'schroecken'], ['Hochkrumbach', 10.1340, 47.2706],
      ['Klösterle', 10.0920, 47.1312, 'kloesterle'], ['Langen am Arlberg', 10.1210, 47.1318]
    ],
    // Statistik (grober Ortsname) – [Name, Länge, Breite]
    stat: [['St. Anton', 10.264, 47.129], ['St. Christoph', 10.207, 47.131], ['Stuben', 10.159, 47.135], ['Zürs', 10.168, 47.170], ['Lech', 10.141, 47.208], ['Oberlech', 10.130, 47.215], ['Zug', 10.115, 47.222], ['Warth', 10.183, 47.256], ['Schröcken', 10.093, 47.257], ['Pettneu', 10.338, 47.146], ['Klösterle', 10.062, 47.130]],
    // Wetter: 4 Orte, der erste = Tal und der letzte = Gipfel (Wetter-Knopf, Sturmwarnung)
    spots: [
      { name: 'St. Anton', sub: 'Tal 1.300 m', lat: 47.129, lon: 10.268, ele: 1300 },
      { name: 'Lech', sub: 'Tal 1.450 m', lat: 47.208, lon: 10.142, ele: 1450 },
      { name: 'Galzig', sub: 'Mitte 2.100 m', lat: 47.141, lon: 10.234, ele: 2100 },
      { name: 'Valluga', sub: 'Gipfel 2.800 m', lat: 47.157, lon: 10.213, ele: 2800 }
    ],
    wxPts: [
      ['Valluga', 10.213, 47.157], ['Galzig', 10.234, 47.141], ['St. Anton', 10.268, 47.129], ['Rendl', 10.243, 47.112], ['Kapall', 10.292, 47.150],
      ['St. Christoph', 10.193, 47.130], ['Stuben', 10.164, 47.129], ['Albona', 10.140, 47.118], ['Zürs', 10.168, 47.170], ['Trittkopf', 10.188, 47.164],
      ['Rüfikopf', 10.150, 47.195], ['Lech', 10.142, 47.208], ['Kriegerhorn', 10.115, 47.212], ['Warth', 10.183, 47.257], ['Schröcken', 10.093, 47.258], ['Steffisalp', 10.200, 47.262]
    ],
    topMin: 1900, // Bergstationen ab dieser Höhe in der Sicht-Vorhersage
    av: {
      states: ['AT-07', 'AT-08'],
      urls: lg => [`https://static.avalanche.report/bulletins/latest/AT-07_${lg}_CAAMLv6.json`, `https://static.lawinen-warnung.eu/bulletins/latest/AT-08_${lg}_CAAMLv6.json`],
      // grobe Zuordnung → Warnregion (Grenze Tirol/Vorarlberg am Arlbergpass)
      region(c) {
        if (c[0] < 10.205) return c[1] < 47.15 ? 'AT-08-04' : (c[1] > 47.235 ? 'AT-08-03-01' : 'AT-08-03-02');
        return c[1] < 47.122 ? 'AT-07-10' : 'AT-07-07';
      },
      names: { 'AT-08-04': 'Verwall West (Stuben, Sonnenkopf)', 'AT-08-03-02': 'Lechquellengebirge (Lech, Zürs)', 'AT-08-03-01': 'Lechtaler Alpen Vbg. (Warth, Schröcken)', 'AT-07-10': 'Verwall Mitte (Rendl)', 'AT-07-07': 'Lechtaler Alpen West (St. Anton, St. Christoph)' },
      spots: [['St. Anton · St. Christoph', [10.24, 47.14]], ['Rendl', [10.27, 47.11]], ['Lech · Zürs', [10.15, 47.19]], ['Warth · Schröcken', [10.17, 47.26]], ['Stuben · Sonnenkopf', [10.13, 47.12]]],
      by: 'Lawinenwarndienste Tirol & Vorarlberg',
      links: [['https://lawinen.report', 'Tirol (St. Anton, Rendl)'], ['https://lawinen.at', 'Vorarlberg über lawinen.at (Lech, Zürs, Stuben, Warth)']]
    },
    liftStatus(c) {
      const reg = c[1] > 47.235 ? 'warth-schroecken' : (c[0] < 10.205 && c[1] >= 47.15) ? 'lech-zuers' : 'st-anton';
      return `https://www.skiarlberg.at/en/${reg}/live-info/cable-cars-lifts`;
    },
    // Taxi: [Name, Nummer, Ort, Standort] – Quelle: arlberg.com (Anreise je Ort)
    taxis: [['Taxi Harry', '+43 5446 2368', 'St. Anton', [10.2645, 47.1290]], ['Taxi Isepponi', '+43 5446 2275', 'St. Anton', [10.2645, 47.1290]], ['Der Lecher', '+43 5583 2501', 'Lech', [10.1420, 47.2095]], ['Taxi Zürs', '+43 5583 3110', 'Zürs', [10.1640, 47.1705]]],
    evTowns: ['St. Anton', 'Lech', 'Zürs', 'Klostertal', 'Warth'],
    evQuery: { 'St. Anton': 'St. Anton am Arlberg', Klostertal: 'Klösterle' },
    skibus: null
  },
  flachau: {
    name: 'Flachau · Zauchensee', sub: 'Flachau · Wagrain · Alpendorf · Flachauwinkl · Kleinarl · Zauchensee · Altenmarkt · Radstadt · Eben', at: 'in Flachau · Zauchensee',
    box: [13.18, 47.255, 13.50, 47.41], center: [13.36, 47.33], wxView: [13.36, 47.33],
    hutByHeight: true,
    // Liftzeiten offiziell: 8:30–16:00, ab 1. Februar bis 16:15 (snow-space.com/operationhours, shuttleberg.com opening-hours, Winter 2026/27)
    liftEnd: d => d.getMonth() >= 1 && d.getMonth() <= 4 ? 16.25 : 16,
    files: { ski: 'data/flachau.json', poi: 'data/poi-flachau.json', bus: 'data/bus-flachau.json', terrain: 'data/terrain-flachau', events: 'data/events-flachau.json', apres: 'data/apres-flachau.json' },
    places: [
      ['Flachau', 13.3923, 47.3439], ['Reitdorf', 13.3859, 47.3724], ['Flachauwinkl', 13.3925, 47.2970, 'flachauwinkel'], ['Zauchensee', 13.4569, 47.2933],
      ['Altenmarkt im Pongau', 13.4234, 47.3784, 'altenmarkt-zauchensee'], ['Radstadt', 13.4628, 47.3847], ['Wagrain', 13.3032, 47.3336], ['Kleinarl', 13.3194, 47.2780],
      ['St. Johann im Pongau', 13.2025, 47.3479, 'sankt johann st johann'], ['Alpendorf (St. Johann)', 13.1954, 47.3225], ['Eben im Pongau', 13.3937, 47.4108], ['Untertauern', 13.5075, 47.3042]
    ],
    stat: [['Flachau', 13.392, 47.344], ['Flachauwinkl', 13.397, 47.301], ['Zauchensee', 13.457, 47.293], ['Altenmarkt', 13.423, 47.378], ['Radstadt', 13.463, 47.385], ['Wagrain', 13.303, 47.334], ['Kleinarl', 13.319, 47.278], ['St. Johann', 13.203, 47.348], ['Alpendorf', 13.195, 47.322], ['Eben', 13.394, 47.411]],
    spots: [
      { name: 'Flachau', sub: 'Tal 930 m', lat: 47.344, lon: 13.392, ele: 930 },
      { name: 'Zauchensee', sub: 'Ort 1.350 m', lat: 47.292, lon: 13.457, ele: 1350 },
      { name: 'Grießenkar', sub: 'Berg 1.980 m', lat: 47.324, lon: 13.345, ele: 1980 },
      { name: 'Gamskogel', sub: 'Gipfel 2.180 m', lat: 47.273, lon: 13.437, ele: 2180 }
    ],
    wxPts: [
      ['Flachau', 13.392, 47.344], ['Grießenkar', 13.345, 47.324], ['Wagrain', 13.303, 47.334], ['Grafenberg', 13.274, 47.310], ['Sonntagskogel', 13.255, 47.302], ['Gernkogel', 13.230, 47.306], ['Alpendorf', 13.195, 47.322],
      ['Kleinarl', 13.319, 47.278], ['Mooskopf', 13.357, 47.301], ['Flachauwinkl', 13.397, 47.300], ['Rosskopf', 13.433, 47.303], ['Zauchensee', 13.457, 47.292], ['Gamskogel', 13.437, 47.273],
      ['Altenmarkt', 13.423, 47.378], ['Kemahdhöhe', 13.445, 47.352], ['Radstadt', 13.463, 47.385], ['Eben', 13.394, 47.411]
    ],
    topMin: 1500,
    av: {
      states: ['AT-05'],
      urls: lg => [`https://static.lawinen-warnung.eu/bulletins/latest/AT-05_${lg}_CAAMLv6.json`],
      // Warnregionen des EAWS (gitlab.com/eaws/eaws-regions, CC0) als grobes Raster: 0,005° je Zeichen, ab Nordwest-Ecke
      region(c) {
        const g = AREAS.flachau.av.grid, y = Math.max(0, Math.min(g.length - 1, Math.floor((47.42 - c[1]) / 0.005))), x = Math.max(0, Math.min(g[0].length - 1, Math.floor((c[0] - 13.17) / 0.005)));
        return { a: 'AT-05-12', b: 'AT-05-08', c: 'AT-05-13', d: 'AT-05-09', e: 'AT-05-04', f: 'AT-05-16', g: 'AT-05-17' }[g[y][x]];
      },
      grid: [
        'ggggggggggaaaaaaaaaaaaaaaaaffffaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'ccccccggccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'ccccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'cccccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'cccccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'ccccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'cccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbaaaaaaaaaaaaaaaaaaaa',
        'cccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbaaaaaaaaaaaaaaaaa',
        'cccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbaaaaaaaa',
        'ccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbaaaaab',
        'ccccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbb',
        'cccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbb',
        'cccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'ccccccaaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'cccccaaaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'cccccaaaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'cccccaaaaaaaaaaaaaaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'ccccaaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'cccaaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'cccaaaaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'ddddaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'ddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'dddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'ddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'dddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'dddddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'dddddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        'ddddddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbe',
        'dddddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbee',
        'ddddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbee',
        'dddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbeebbbbbbbbbbeee',
        'ddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbebbbbbeeeeeeeeeeeeeeeee',
        'ddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbeeeeeeeeeeeeeeeeeeeeeeeee',
        'ddddddbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbeeeeeeeeeeeeeeeeeeeeeeeee'
      ],
      names: { 'AT-05-08': 'Niedere Tauern Nord (Flachau, Wagrain, Zauchensee)', 'AT-05-12': 'Pongauer Grasberge (Alpendorf, Eben)', 'AT-05-13': 'Dientner Grasberge', 'AT-05-09': 'Goldberggruppe Nord', 'AT-05-04': 'Niedere Tauern Alpenhauptkamm', 'AT-05-16': 'Tennengebirge, Gosaukamm', 'AT-05-17': 'Hochkönig, Hagengebirge' },
      spots: [['Flachau · Wagrain', [13.345, 47.324]], ['Zauchensee · Flachauwinkl · Kleinarl', [13.437, 47.28]], ['Altenmarkt · Radstadt', [13.44, 47.352]], ['Alpendorf · Eben', [13.20, 47.32]]],
      by: 'Lawinenwarndienst Salzburg',
      links: [['https://lawinen.at', 'Salzburg über lawinen.at']]
    },
    liftStatus(c) {
      const near = [['flachau', 13.37, 47.345], ['wagrain', 13.29, 47.32], ['stjohann', 13.215, 47.315], ['flachauwinkl-kleinarl', 13.35, 47.295], ['zauchensee-flachauwinkl', 13.44, 47.29], ['radstadt-altenmarkt', 13.45, 47.362], ['eben', 13.41, 47.40]]
        .map(([k, x, y]) => [k, Math.hypot((c[0] - x) * 0.68, c[1] - y)]).sort((a, b) => a[1] - b[1])[0][0];
      return `https://www.skiamade.com/en/ski-areas/12-peaks-ski-region/${near}`;
    },
    taxis: [['StarTaxi Flachau', '+43 664 99916555', 'Flachau', [13.3923, 47.3439]]], // Quelle: herold.at (24 h)
    evTowns: ['Flachau', 'Radstadt', 'Eben'],
    evQuery: { Radstadt: 'Radstadt', Eben: 'Eben im Pongau' },
    // Im amtlichen Fahrplan (GTFS Salzburg) fehlen die Skibusse Monte Popolo und Snow Space St. Johann (Linie 1–6) → Link
    skibus: {
      note: 'Diese Skibusse stehen nicht im Fahrplan der App. Hier sind die offiziellen Pläne:',
      links: [['Alle Skibusse in Ski amadé (auch Eben und St. Johann)', '', 'https://skiamade.com/en/Winter/Stay/Ski-bus']]
    },
    // Tickets (Stand Winter 2026/27, Quellen: shuttleberg.com Skibus-Aushang, skiamade.com Ski-bus, salzburg-verkehr.at)
    ticket: (l, from, to) => {
      const info = 'https://skiamade.com/en/Winter/Stay/Ski-bus', in530 = n => /^(Wagrain|Kleinarl)/.test(n);
      if (l === 'SAZ') return { free: true, txt: 'Skibus Zauchensee: mit Skipass gratis', url: info };
      if (l === '522' || (l === '530' && in530(from) && in530(to))) return { free: true, txt: `Linie ${l}: in der Skisaison als Skibus gratis (mit Skiausrüstung)`, url: 'https://www.shuttleberg.com/en/info-service/free-ski-bus/' };
      return { free: false, txt: `Linie ${l}: Ticket nötig (Salzburg Verkehr)`, url: 'https://salzburg-verkehr.at/en/timetables/salzburg-verkehr-app/' };
    },
    ticketApp: { name: 'Salzburg Verkehr', ios: 'https://apps.apple.com/at/app/salzburg-verkehr/id484532993', android: 'https://play.google.com/store/apps/details?id=de.hafas.android.svv', prices: null }
  }
};
const AREA_KEY = 'skinavi.area';
const AREA_ID = (() => {
  try {
    const u = new URLSearchParams(location.search).get('gebiet'); // Link direkt ins Gebiet: …/?gebiet=flachau
    if (u && AREAS[u]) { localStorage.setItem(AREA_KEY, u); localStorage.setItem('skinavi.areaPin', String(Date.now())); return u; }
    const s = localStorage.getItem(AREA_KEY); if (s && AREAS[s]) return s;
  } catch (e) {}
  return 'arlberg';
})();
const AREA = AREAS[AREA_ID];
const areaChosen = () => !!localStorage.getItem(AREA_KEY);
function areaAt(c) { return Object.keys(AREAS).find(k => { const b = AREAS[k].box; return c[0] > b[0] - 0.05 && c[0] < b[2] + 0.05 && c[1] > b[1] - 0.04 && c[1] < b[3] + 0.04; }) || null; }
// Selbst gewähltes Gebiet (oben umgeschaltet oder per Link) gilt 12 Stunden, erst danach entscheidet wieder der Standort
const areaPinned = () => Date.now() - (+localStorage.getItem('skinavi.areaPin') || 0) < 12 * 3600e3;
function setArea(id, own) {
  if (!AREAS[id]) return;
  if (own) localStorage.setItem('skinavi.areaPin', String(Date.now()));
  localStorage.setItem(AREA_KEY, id);
  if (id === AREA_ID) return;
  localStorage.removeItem('skinavi.wxspot');
  location.replace(location.pathname); // ohne ?gebiet=, sonst käme das alte Gebiet zurück
}
document.title = 'A2B Ski · ' + AREA.name;
