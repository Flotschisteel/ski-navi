# A2B Ski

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
- `app/areas.js` alles, was je Skigebiet verschieden ist (Arlberg, Flachau · Zauchensee)
- `test/route.test.js` Plausibilitätstests mit echten Strecken: `node test/route.test.js`

## Daten aktualisieren
```
curl -O https://tiles.openskimap.org/geojson/runs.geojson
curl -O https://tiles.openskimap.org/geojson/lifts.geojson
python3 tools/build_data.py runs.geojson lifts.geojson
```

## Neues Gebiet
1. Kasten (W, S, E, N) in `tools/areas.py` eintragen
2. `python3 tools/build_data.py runs.geojson lifts.geojson <gebiet>` (Pisten, Lifte)
3. `python3 tools/dem.py W S E N app/data/terrain-<gebiet>` (Hangneigung, Höhe; Kasten etwas größer)
   Danach `python3 tools/hang.py app/data/terrain-<gebiet>` (Lawinengelände: steilste Stelle im Umkreis, Auslauf, Höhe für die Simulation; braucht numba, scipy)
- Wind + Schneedecke (v93, `terrain.js` loadWind/drift): Kammwind 700 hPa und Neuschnee von Open-Meteo, nur geladen, wenn die Gefahr gebraucht wird. Hat der Wind seit dem Bericht Schnee in einen Hang geblasen, entfällt dort der Abzug für „Hangrichtung nicht genannt“; Wind senkt die Gefahr nie. Stabilität und Schichttext kommen aus dem Lagebericht der Region. Simulation nur im Modus „Gefahr pro Hang“. Tests: `wind.test.js`, `saison-2026.test.js` (Winddaten NOAA GFS).
- Auslauf-Simulation (v94, `terrain.js` simulate): Schneemenge wird nach Flow-Py verteilt und endet, wo sie zu dünn wird; dunkelblau = üblicher Auslauf, hellblau (auf Knopfdruck) = Extremfall. Regler = Dicke der abrutschenden Schicht; Fläche, Volumen, Größe und Auslaufwinkel folgen daraus (`slab`, `angle`), Startwert aus Neuschnee/Wind/Bericht (`layer`). Test über alle Hänge: `auslauf-alle.test.js` (N=Hänge je Gebiet).
4. `python3 tools/overture.py <gebiet>` (Hütten, Orte, Parkplätze, WCs)
5. `python3 tools/gtfs_bus.py <gtfs.zip> <gebiet>` (Fahrplan, Paket des jeweiligen Verkehrsverbunds), dann `files.bus` setzen
6. Eintrag in `app/areas.js` (Orte, Wetterpunkte, Lawinenregionen, Pistenrettung, Links) und Datei in `app/sw.js` (Datencache)

Direktlink in ein Gebiet: `…/?gebiet=flachau`

## Lokal starten
```
cd app && python3 -m http.server 8000
```

## Daten & Lizenzen
- Fußwege (routing.openstreetmap.de) höchstens 1 Anfrage pro Sekunde (`gap: 1100` in `footFetch`). „Gefahr pro Hang“ erst nach eigener Bestätigung (`confirmRisk`), einmal pro Tag; ändert sich der Text, die Nummer in `riskDay` erhöhen.
- Pisten/Lifte: © OpenStreetMap-Mitwirkende (ODbL), aufbereitet von OpenSkiMap.org
- Kartenbild: OpenTopoMap (CC-BY-SA)
- MapLibre GL JS (BSD-3)
- v96: „Gefahr pro Hang“ + Simulation nur nach Freischaltung je Gerät (`riskOn`/`showUnlock` in `app.js`: Über A2B Ski → 5× auf „Testversion“ tippen → Admin-Passwort, geprüft über `/api/admin`). Nur ausgeblendet, der Code ist öffentlich. Legende Hangneigung für alle (`SLOPE_CLS`, Farben wie `SL` in `terrain.js`). Test `nur-flo.test.js`.
- v98: Wald + Lawinenverbauung bei „Gefahr pro Hang“ (`tools/schutz.py` → `data/hang<gebiet>-schutz.png`, danach `tools/hang.py` neu laufen lassen). Baumhöhen CHMv2 (Meta/WRI, CC BY 4.0, Bilder © 2016 Vantor), Verbauungen OSM über Overture. Dichter Wald (≥ 50 % Kronendeckung, Bäume ab 5 m) oder Stützwerke: höchstens eine Gefahrenklasse weniger (`shield`), kein Anriss für fremde Lawinen; Wald bremst in der Simulation wie Flow-Py forestFriction (+10° bis +2°). Datei lädt nur mit Freischaltung. Test `schutz.test.js`, `auslauf-alle.test.js` mit `WALD=1`.
- v102: Lawinenverbauungen, Schneezäune, Dämme und Felskanten auf der Karte (`tools/bauten.py <gebiet>` → `data/bauten<gebiet>.json`, `app/bauten.js`): Linien ab Zoom 12,3, ab 14,3 in 3D (nicht in Navigation/2D). Dazu Luftbild-Knopf (basemap.at Orthofoto, CC BY 4.0, lädt erst beim Einschalten). Nie als „sicher“ beschriften, OSM hat Lücken. Test `bauten.test.js`.

## Impressum und Nutzungsbedingungen (v100)

- Name, Ort und App-E-Mail stehen nur in `app/impressum.js` (speist Über-Blatt, Datenschutz und Nutzungsbedingungen).
- `app/nutzungsbedingungen.html`: vier Sprachen. Ändert sich der Inhalt, `TERMS_VER` in `app/app.js` hochzählen, dann bestätigen alle neu.
- Ohne Bestätigung rechnet die App keine Route, außer dem Weg aus dem Notruf. Test: `tools/tests/terms.test.js`.
