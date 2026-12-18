# SkiNavi Arlberg

Navigation für Skifahrer wie bei Google Maps, nur über Pisten und Lifte. Start und Ziel antippen, die App rechnet die schnellste Route mit Liften, Pisten und kurzen Gehstücken.

## Funktionen (MVP)
- Karte (OpenTopoMap) mit Pisten nach Schwierigkeit und Liften
- Route A → B, mit Fahrzeit und Liste der Lifte und Pisten
- Filter: höchste erlaubte Schwierigkeit (blau / rot / schwarz / Skiroute)
- GPS: eigener Standort als Start, Folgen-Modus
- Kabinen- und Seilbahnen auch talwärts (z. B. Flexenbahn Trittkopf → Alpe Rauz)

## Aufbau
- `app/` statische Web-App (kein Build nötig), wird von Netlify ausgeliefert
  - `graph.js` Routing-Graph + Dijkstra (läuft auch in Node)
  - `app.js` Oberfläche (MapLibre GL, in `vendor/` mitgeliefert)
  - `data/arlberg.json` Pisten und Lifte Arlberg (St. Anton, St. Christoph, Stuben, Zürs, Lech, Warth, Schröcken)
- `tools/extract.py` schneidet die Arlberg-Daten aus den OpenSkiMap-GeoJSONs
- `test/route.test.js` Plausibilitätstests mit echten Strecken: `node test/route.test.js`

## Daten aktualisieren
```
curl -O https://tiles.openskimap.org/geojson/runs.geojson
curl -O https://tiles.openskimap.org/geojson/lifts.geojson
python3 tools/build_data.py runs.geojson lifts.geojson
```

## Lokal starten
```
cd app && python3 -m http.server 8000
```

## Daten & Lizenzen
- Pisten/Lifte: © OpenStreetMap-Mitwirkende (ODbL), aufbereitet von OpenSkiMap.org
- Kartenbild: OpenTopoMap (CC-BY-SA)
- MapLibre GL JS (BSD-3)
