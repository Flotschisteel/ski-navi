'use strict';
// A2B Ski Sprachen: Deutsch ist die Quelle. Englisch und Niederländisch werden beim Anzeigen (Text im Bildschirm)
// und beim Sprechen (Ansagen) übersetzt. Eigennamen (Hütten, Pisten, Lifte) bleiben wie sie sind.
const I18N = (() => {
  const LANGS = { de: { name: 'Deutsch', speech: 'de', flag: '🇩🇪' }, en: { name: 'English', speech: 'en', flag: '🇬🇧' }, nl: { name: 'Nederlands', speech: 'nl', flag: '🇳🇱' } };
  const chosen = !!localStorage.getItem('skinavi.lang');
  const auto = () => { const l = (navigator.language || 'de').slice(0, 2).toLowerCase(); return LANGS[l] ? l : 'de'; };
  let lang = localStorage.getItem('skinavi.lang') || auto();
  if (!LANGS[lang]) lang = 'de';

  // [deutsches Muster, Englisch, Niederländisch] – längere Muster zuerst. $1 … = eingesetzte Teile (z. B. Namen, Zahlen).
  const R = [
    ['★ = Premium-Stimme, klingt am echtesten\\..*Danach erscheint sie hier\\.', '★ = premium voice, sounds most natural. On iPhone: Settings › Accessibility › Spoken Content › Voices › English › e.g. “Serena (Premium)”. It then appears here.', '★ = premium-stem, klinkt het meest echt. Op iPhone: Instellingen › Toegankelijkheid › Gesproken materiaal › Stemmen › Nederlands › bijv. „Xander (Premium)”. Daarna verschijnt hij hier.'],
    // ---------- Navigation: Ansagen & Banner ----------
    ['Tempo der Vorschau', 'Preview speed', 'Snelheid voorbeeld'],
    ['Bei 1,5× und 4× wartet der Punkt nicht auf die Ansage\\.', 'At 1.5× and 4× the dot does not wait for the announcement.', 'Bij 1,5× en 4× wacht de stip niet op de aankondiging.'],
    ['Tippe auf ◎ und erlaube den Standort\\.', 'Tap ◎ and allow your location.', 'Tik op ◎ en sta uw locatie toe.'],
    ['Vorschau-Tempo ', 'Preview speed ', 'Voorbeeldsnelheid '],
    [' \\(fährt ohne auf die Ansage zu warten\\)', ' (does not wait for announcements)', ' (wacht niet op aankondigingen)'],
    ['Skiroute (\\d+)', 'Ski route $1', 'Skiroute $1'],
    ['Du hast dein Ziel erreicht\\.', 'You have reached your destination.', 'U hebt uw bestemming bereikt.'],
    ['dein Ziel erreicht', 'your destination', 'uw bestemming'],
    ['Ziel erreicht', 'Arrived', 'Aangekomen'],
    ['Danach bist du am Ziel\\.', 'Then you have arrived.', 'Daarna bent u er.'],
    ['Route wird neu berechnet\\.', 'Recalculating route.', 'Route wordt opnieuw berekend.'],
    ['Route gestartet\\.', 'Route started.', 'Route gestart.'],
    ['Keine neue Route gefunden', 'No new route found', 'Geen nieuwe route gevonden'],
    ['Nur fahren, wenn sie geöffnet ist\\.', 'Only ski it when it is open.', 'Alleen skiën als deze open is.'],
    ['nicht präpariert', 'not groomed', 'niet geprepareerd'],
    ['steilste Stelle (\\d+) Grad', 'steepest part $1 degrees', 'steilste stuk $1 graden'],
    ['Achtung: ', 'Caution: ', 'Let op: '],
    ['Vorschau\\. ', 'Preview. ', 'Voorbeeld. '],
    ['Fahrzeit (\\d+) h (\\d+) Minuten', 'Ride time $1 h $2 minutes', 'Rittijd $1 u $2 minuten'],
    ['Fahrzeit (\\d+) Minuten', 'Ride time $1 minutes', 'Rittijd $1 minuten'],
    ['In (\\d+(?:,\\d)?) km ', 'In $1 kilometers ', 'Over $1 kilometer '],
    ['In (\\d+) m ', 'In $1 meters ', 'Over $1 meter '],
    ['In (\\d+) Metern ', 'In $1 meters ', 'Over $1 meter '],
    // ---------- Bus ----------
    ['an der Haltestelle (.+?) Bus (\\S+) Richtung (.+?) nehmen, Abfahrt (\\d+) Uhr (\\d+)', 'at stop $1 take bus $2 towards $3, departing $4:$5', 'bij halte $1 bus $2 richting $3 nemen, vertrek $4:$5'],
    ['Aussteigen bei (.+?), Ankunft (\\d+) Uhr (\\d+)', 'Get off at $1, arriving $2:$3', 'Uitstappen bij $1, aankomst $2:$3'],
    ['Aussteigen bei ', 'Get off at ', 'Uitstappen bij '], ['Aussteigen in ', 'Get off in ', 'Uitstappen over '],
    ['Abfahrt (\\d+:\\d+) · in ', 'Departs $1 · in ', 'Vertrek $1 · over '],
    ['[Zz]u Fuß zur Haltestelle ', 'Walk to bus stop ', 'Loop naar bushalte '],
    ['^Bus (\\S+) Richtung ', 'Bus $1 towards ', 'Bus $1 richting '], [' Richtung ', ' towards ', ' richting '],
    ['^Zu Fuß weiter$', 'Continue on foot', 'Te voet verder'],
    ['Alle (\\d+) Bergstationen', 'All $1 top stations', 'Alle $1 bergstations'],
    // ---------- Testphase / Feedback ----------
    // ---------- Testversion / Über / Kontakt ----------
    ['^Willkommen bei A2B Ski$', 'Welcome to A2B Ski', 'Welkom bij A2B Ski'],
    ['^Testversion (v\\d+)\\.$', 'Test version $1.', 'Testversie $1.'], ['^Testversion\\.$', 'Test version.', 'Testversie.'],
    ['^ Routen, Pistenzustand und Lawinen-Einschätzung sind $', ' Routes, slope conditions and avalanche rating are ', ' Routes, pisteconditie en lawine-inschatting zijn '],
    ['^nur Hinweise$', 'only hints', 'alleen hints'],
    ['^\\. Es gelten immer Sperren, Markierungen und der Pistendienst vor Ort\\.$', '. Closures, markings and ski patrol on site always take priority.', '. Afsluitingen, markeringen en de pistedienst ter plaatse gaan altijd voor.'],
    ['Lifte und Pisten können zu sein, obwohl die App sie anbietet\\.', 'Lifts and runs may be closed even if the app suggests them.', 'Liften en pistes kunnen dicht zijn, ook als de app ze voorstelt.'],
    ['Fehler oder Ideen\\? Bitte über „Feedback“ melden, gern mit Screenshot\\.', 'Bugs or ideas? Please report them via “Feedback”, ideally with a screenshot.', 'Fouten of ideeën? Meld ze via “Feedback”, graag met screenshot.'],
    ['^Verstanden$', 'Got it', 'Begrepen'],
    ['Über A2B Ski · Kontakt', 'About A2B Ski · Contact', 'Over A2B Ski · Contact'], ['Über A2B Ski · Testversion', 'About A2B Ski · test version', 'Over A2B Ski · testversie'],
    ['^Über A2B Ski$', 'About A2B Ski', 'Over A2B Ski'], ['^Kontakt$', 'Contact', 'Contact'], ['^Daten$', 'Data', 'Gegevens'],
    ['Feedback direkt aus der App', 'Feedback right from the app', 'Feedback direct vanuit de app'],
    ['Dein Feedback geht direkt und nur an den Entwickler, es ist nirgends öffentlich sichtbar\\. Wenn du eine Antwort möchtest, schreib dort freiwillig deinen Namen oder Kontakt dazu\\.', 'Your feedback goes only to the developer and is not public anywhere. If you would like a reply, optionally add your name or contact.', 'Je feedback gaat alleen naar de ontwikkelaar en is nergens openbaar. Wil je antwoord, vul dan vrijwillig je naam of contact in.'],
    ['Pisten, Lifte, Hütten: © OpenStreetMap-Mitwirkende \\(ODbL\\), aufbereitet von OpenSkiMap\\. Karte: OpenFreeMap\\. Gelände: Mapzen/AWS Terrain Tiles\\. Wetter: Open-Meteo\\. Lawinen: avalanche\\.report und lawinen-warnung\\.eu\\. A2B Ski ist ein privates Projekt und gehört nicht zu Ski Arlberg oder den Liftgesellschaften\\.', 'Runs, lifts, huts: © OpenStreetMap contributors (ODbL), prepared by OpenSkiMap. Map: OpenFreeMap. Terrain: Mapzen/AWS Terrain Tiles. Weather: Open-Meteo. Avalanches: avalanche.report and lawinen-warnung.eu. A2B Ski is a private project and not part of Ski Arlberg or the lift companies.', 'Pistes, liften, hutten: © OpenStreetMap-bijdragers (ODbL), verwerkt door OpenSkiMap. Kaart: OpenFreeMap. Terrein: Mapzen/AWS Terrain Tiles. Weer: Open-Meteo. Lawines: avalanche.report en lawinen-warnung.eu. A2B Ski is een privéproject en hoort niet bij Ski Arlberg of de liftmaatschappijen.'],
    ['Hilf mit, A2B Ski besser zu machen', 'Help make A2B Ski better', 'Help A2B Ski beter te maken'],
    ['A2B Ski ist in der Testphase\\. Wenn du magst, zeichnet die App deine Fahrten auf und schickt sie ', 'A2B Ski is in testing. If you like, the app records your rides and sends them ', 'A2B Ski is in de testfase. Als je wilt, neemt de app je ritten op en stuurt ze '],
    ['^anonym$', 'anonymously', 'anoniem'], ['^ an uns: GPS-Spur, gewählte Routen, Ansagen und Fehler\\. Daraus sehen wir, wo die Navigation daneben liegt\\.$', ' to us: GPS track, chosen routes, voice prompts and errors. That shows us where navigation goes wrong.', ' naar ons: GPS-spoor, gekozen routes, aanwijzingen en fouten. Zo zien we waar de navigatie fout gaat.'],
    ['Kein Name, keine Telefonnummer, nur eine zufällige Geräte-Kennung', 'No name, no phone number, just a random device ID', 'Geen naam, geen telefoonnummer, alleen een willekeurige apparaat-ID'],
    ['Jederzeit in den Einstellungen abschaltbar', 'Switch off any time in settings', 'Altijd uit te zetten in de instellingen'],
    ['„Meine Daten löschen“ entfernt alles auf dem Server', '“Delete my data” removes everything on the server', '“Mijn gegevens wissen” verwijdert alles op de server'],
    ['Während der Aufzeichnung bleibt der Bildschirm an \\(braucht etwas mehr Akku\\)\\. ', 'While recording, the screen stays on (uses a bit more battery). ', 'Tijdens het opnemen blijft het scherm aan (kost wat meer batterij). '],
    ['Ja, Fahrten anonym senden', 'Yes, send rides anonymously', 'Ja, ritten anoniem versturen'], ['Nein danke', 'No thanks', 'Nee bedankt'],
    ['Danke! Aufzeichnung läuft\\.', 'Thanks! Recording.', 'Bedankt! Opname loopt.'], ['Danke! Fahrten werden anonym gesendet\\.', 'Thanks! Rides are sent anonymously.', 'Bedankt! Ritten worden anoniem verstuurd.'], ['Es wird nichts mehr gesendet\\.', 'Nothing will be sent anymore.', 'Er wordt niets meer verstuurd.'],
    ['Fahrten anonym an A2B Ski senden', 'Send rides anonymously to A2B Ski', 'Ritten anoniem naar A2B Ski sturen'], ['Hilft, Routen und Navi zu verbessern\\. Ohne Namen\\. ', 'Helps improve routes and navigation. No name. ', 'Helpt routes en navigatie te verbeteren. Zonder naam. '],
    ['Datenschutz', 'Privacy', 'Privacy'], ['Meine Daten löschen', 'Delete my data', 'Mijn gegevens wissen'], ['Feedback senden', 'Send feedback', 'Feedback sturen'],
    ['Alle von diesem Handy gesendeten Fahrten und Feedbacks auf dem Server löschen\\?', 'Delete all rides and feedback sent from this phone on the server?', 'Alle vanaf deze telefoon verstuurde ritten en feedback op de server wissen?'],
    ['Gelöscht: (\\d+) Fahrt-Teile, (\\d+) Feedbacks\\.', 'Deleted: $1 ride parts, $2 feedbacks.', 'Gewist: $1 ritdelen, $2 feedbacks.'], ['Löschen gerade nicht möglich \\(offline\\?\\)', 'Deleting not possible right now (offline?)', 'Wissen nu niet mogelijk (offline?)'],
    ['^Route falsch$', 'Wrong route', 'Route fout'], ['^Navigation/Ansage$', 'Navigation/voice', 'Navigatie/stem'], ['^Bedienung$', 'Usability', 'Bediening'], ['^Piste/Lift/Hütte fehlt$', 'Missing run/lift/hut', 'Piste/lift/hut ontbreekt'], ['^Idee$', 'Idea', 'Idee'], ['^Sonstiges$', 'Other', 'Overig'],
    ['Standort, aktuelle Route und letzte App-Ereignisse mitschicken', 'Include location, current route and recent app events', 'Locatie, huidige route en recente app-gebeurtenissen meesturen'],
    ['^Was passt, was nicht\\?.*', 'What works, what doesn’t? The more precise, the better (e.g. “At the fork below the Galzig top station it says left, but it’s right”).', 'Wat klopt, wat niet? Hoe preciezer, hoe beter (bijv. “Bij de splitsing onder het Galzig-bergstation zegt ze links, maar het is rechts”).'],
    ['^Name oder Kontakt \\(freiwillig, für Rückfragen\\)$', 'Name or contact (optional, for questions)', 'Naam of contact (optioneel, voor vragen)'],
    ['^Senden$', 'Send', 'Versturen'], ['Geht auch offline: dann wird es später gesendet\\. ', 'Works offline too: it is sent later. ', 'Werkt ook offline: dan wordt het later verstuurd. '],
    ['Bitte kurz beschreiben, was los ist\\.', 'Please briefly describe what happened.', 'Beschrijf kort wat er aan de hand is.'], ['Danke, Feedback ist angekommen!', 'Thanks, feedback received!', 'Bedankt, feedback ontvangen!'],
    ['Gespeichert, wird gesendet, sobald Netz da ist\\.', 'Saved, will be sent when online.', 'Opgeslagen, wordt verstuurd zodra er netwerk is.'],
    ['Sicht an den Bergstationen', 'Visibility at the top stations', 'Zicht bij de bergstations'], ['Nächste 12 Stunden', 'Next 12 hours', 'Komende 12 uur'],
    ['Sicht oben \\((\\d+) m\\): ', 'Visibility at the top ($1 m): ', 'Zicht boven ($1 m): '], [' · ab (\\d+) Uhr ', ' · from $1:00 ', ' · vanaf $1:00 '], [' · bleibt so', ' · no change', ' · blijft zo'],
    ['Nebel / in Wolken', 'fog / in cloud', 'mist / in de wolken'], ['Nebel/Schneefall', 'fog/snowfall', 'mist/sneeuwval'], ['starker Schneefall', 'heavy snowfall', 'zware sneeuwval'], ['kaum Sicht', 'almost no visibility', 'nauwelijks zicht'],
    ['diesig, Wolken nah', 'hazy, clouds close', 'nevelig, wolken dichtbij'], ['^diesig$', 'hazy', 'nevelig'], ['Flachlicht', 'flat light', 'diffuus licht'], ['gute Sicht', 'good visibility', 'goed zicht'],
    ['^gut$', 'good', 'goed'], ['^mäßig$', 'moderate', 'matig'], ['^schlecht$', 'poor', 'slecht'], [' gut ', ' good ', ' goed '], [' mäßig ', ' moderate ', ' matig '],
    ['Berechnet aus Luftfeuchte in Stationshöhe, Schneefall und Bewölkung \\(Modell, keine Webcam\\)\\.', 'Calculated from humidity at station height, snowfall and cloud cover (model, no webcam).', 'Berekend uit luchtvochtigheid op stationshoogte, sneeuwval en bewolking (model, geen webcam).'],
    ['Neue Route ab der Bergstation', 'New route from the top station', 'Nieuwe route vanaf het bergstation'],
    [' · bis ', ' · to ', ' · tot '], ['\\) ab ', ') from ', ') vanaf '], [' km Bus', ' km bus', ' km bus'], ['Nächste Abfahrten', 'Next departures', 'Volgende vertrekken'], ['Heute keine Abfahrten mehr\\.', 'No more departures today.', 'Vandaag geen vertrekken meer.'],
    ['Bushaltestelle · Linie ', 'Bus stop · Line ', 'Bushalte · Lijn '],
    ['^Abfahrten$', 'Departures', 'Vertrektijden'],
    ['Nächster Bus morgen um ', 'Next bus tomorrow at ', 'Volgende bus morgen om '], ['Nächster Bus um ', 'Next bus at ', 'Volgende bus om '], ['Nächster Bus ', 'Next bus ', 'Volgende bus '],
    ['Bus fährt jetzt ab', 'Bus leaves now from', 'Bus vertrekt nu vanaf'],
    ['Bus fährt jetzt \\(', 'Bus leaves now (', 'Bus vertrekt nu ('], ['Bus fährt in (\\d+) min \\(', 'Bus leaves in $1 min (', 'Bus vertrekt over $1 min ('],
    ['^ab (\\d+:\\d+) · an (\\d+:\\d+) · (\\d+) Halte?', 'dep. $1 · arr. $2 · $3 stops', 'vertrek $1 · aankomst $2 · $3 haltes'],
    [' (\\d+) min warten', ' $1 min wait', ' $1 min wachten'], ['^\\s*ab (\\d+:\\d+) · ', ' dep. $1 · ', ' vertrek $1 · '],
    ['^jetzt$', 'now', 'nu'], ['^in (\\d+) min$', 'in $1 min', 'over $1 min'],
    ['Fahrplan laut Plan, ohne Live-Verspätungen · gültig bis ', 'Scheduled timetable, no live delays · valid until ', 'Dienstregeling volgens plan, zonder live-vertragingen · geldig tot '],
    ['Daten: Mobilitätsverbünde', 'Data: Mobilitätsverbünde', 'Gegevens: Mobilitätsverbünde'],
    ['nach dem Ausstieg ', 'after getting off, ', 'na het uitstappen '],
    ['Ausstieg: ', 'Get off: ', 'Uitstappen: '],
    ['geradeaus weiter auf ', 'continue straight onto ', 'rechtdoor verder op '],
    ['Weiter auf ', 'Continue on ', 'Verder op '],
    ['(links|rechts) halten, weiter auf ', (m, s) => `keep ${s === 'links' ? 'left' : 'right'}, continue onto `, (m, s) => `${s === 'links' ? 'links' : 'rechts'} aanhouden, verder op `],
    ['(Links|Rechts) halten', (m, s) => `Keep ${s === 'Links' ? 'left' : 'right'}`, (m, s) => `${s} aanhouden`],
    ['im Kreisverkehr weiter', 'continue at the roundabout', 'verder op de rotonde'],
    ['Im Kreisverkehr', 'At the roundabout', 'Op de rotonde'],
    ['(links|rechts) abbiegen', (m, s) => `turn ${s === 'links' ? 'left' : 'right'}`, (m, s) => `${s === 'links' ? 'links' : 'rechts'}af`],
    ['(Links|Rechts) abbiegen', (m, s) => `Turn ${s === 'Links' ? 'left' : 'right'}`, (m, s) => `${s === 'Links' ? 'Links' : 'Rechts'}af`],
    ['([Ll])eicht (links|rechts)', (m, c, s) => `${c === 'L' ? 'S' : 's'}light ${s === 'links' ? 'left' : 'right'}`, (m, c, s) => `${c === 'L' ? 'F' : 'f'}lauw ${s}`],
    ['([Ss])charf (links|rechts)', (m, c, s) => `${c === 'S' ? 'S' : 's'}harp ${s === 'links' ? 'left' : 'right'}`, (m, c, s) => `${c === 'S' ? 'S' : 's'}cherp ${s}`],
    ['Geradeaus', 'Straight on', 'Rechtdoor'], ['geradeaus', 'straight on', 'rechtdoor'],
    ['Wenden', 'Turn around', 'Omkeren'], ['umdrehen', 'turn around', 'omkeren'],
    ['^Links$', 'Left', 'Links'], ['^Rechts$', 'Right', 'Rechts'],
    ['^(Links|Rechts) in ', (m, s) => `${s === 'Links' ? 'Left' : 'Right'} onto `, (m, s) => `${s} naar `],
    ['^(Links|Rechts) auf ', (m, s) => `${s === 'Links' ? 'Left' : 'Right'} onto `, (m, s) => `${s} naar `],
    [' auf (Piste|Verbindungsweg|Seilbahn|Gondel|Sessellift|Schlepplift)', ' onto $1', ' naar $1'],
    ['^(Gondel|Seilbahn|Sessellift|Schlepplift|Kombibahn|Tellerlift|Standseilbahn|Förderband|Seillift|Lift)(.*?) nehmen', 'Take $1$2', 'Neem $1$2'],
    [' nehmen', '', ' nemen'],
    ['zum (Gondel|Seilbahn|Sessellift|Schlepplift|Kombibahn|Tellerlift|Standseilbahn)', 'to the $1', 'naar de $1'],
    ['Danach ', 'Then ', 'Daarna '],
    ['Dann: ', 'Then: ', 'Daarna: '],
    ['(Talstation|Bergstation) in ', (m, s) => `${s === 'Talstation' ? 'Bottom station' : 'Top station'} in `, (m, s) => `${s === 'Talstation' ? 'Dalstation' : 'Bergstation'} over `],
    ['Gleich da', 'Almost there', 'Bijna er'],
    ['Ankunft ca\\. ', 'Arrival approx. ', 'Aankomst ca. '], ['^an (\\d+:\\d+)$', 'arr. $1', 'aank. $1'], ['Abfahrt morgen (\\d+:\\d+)', 'Departs tomorrow $1', 'Vertrek morgen $1'], ['^Abfahrt (\\d+:\\d+)$', 'Departs $1', 'Vertrek $1'],
    ['Ankunft ', 'Arrival ', 'Aankomst '],
    ['zu Fuß weiter', 'continue on foot', 'te voet verder'],
    ['Zu Fuß zur (Talstation|Bergstation) ', (m, s) => `Walk to the ${s === 'Talstation' ? 'bottom station' : 'top station'} `, (m, s) => `Loop naar de ${s === 'Talstation' ? 'dalstation' : 'bergstation'} `],
    ['zu Fuß zur (Talstation|Bergstation) ', (m, s) => `walk to the ${s === 'Talstation' ? 'bottom station' : 'top station'} `, (m, s) => `loop naar de ${s === 'Talstation' ? 'dalstation' : 'bergstation'} `],
    ['[Zz]u Fuß zum Ziel', 'Walk to destination', 'Te voet naar bestemming'],
    ['[Zz]u Fuß zur ', 'Walk to ', 'Loop naar '], ['[Zz]u Fuß zum ', 'Walk to ', 'Loop naar '], ['[Zz]u Fuß zu ', 'Walk to ', 'Loop naar '],
    ['Anreise \\(', 'Getting there (', 'Aanreis ('],
    ['Schieben/Gehen', 'Walk/push', 'Lopen/duwen'],
    ['Verbindungsweg', 'Link path', 'Verbindingsweg'],
    ['\\(Talfahrt\\)', '(ride down)', '(afdaling)'],
    ['(\\d+) Lifte', '$1 lifts', '$1 liften'], ['1 Lift\\b', '1 lift', '1 lift'], ['ohne Lift', 'no lift', 'zonder lift'],
    [' zu Fuß', ' on foot', ' te voet'], [' Abfahrt', ' skiing', ' afdaling'],
    // Lifttypen und Schwierigkeit (in Satzteilen)
    ['\\bSessellift\\b', 'chairlift', 'stoeltjeslift'], ['\\bSchlepplift\\b', 'T-bar', 'sleeplift'], ['\\bTellerlift\\b', 'button lift', 'schotellift'],
    ['\\bSeilbahn\\b', 'cable car', 'kabelbaan'], ['\\bStandseilbahn\\b', 'funicular', 'kabelspoorbaan'], ['\\bKombibahn\\b', 'combined lift', 'combilift'],
    ['\\bGondel\\b', 'gondola', 'gondel'], ['\\bFörderband\\b', 'magic carpet', 'loopband'], ['\\bSeillift\\b', 'rope tow', 'touwlift'],
    ['\\(Anfänger\\)', '(beginner)', '(beginners)'], ['\\(blau\\)', '(blue)', '(blauw)'], ['\\(rot\\)', '(red)', '(rood)'], ['\\(schwarz\\)', '(black)', '(zwart)'], ['\\(Skiroute\\)', '(ski route)', '(skiroute)'],
    ['\\bPiste ', 'run ', 'piste '], ['^Piste$', 'Run', 'Piste'],
    // ---------- Routenblatt ----------
    ['max\\. (blau|rot|schwarz|Anfänger|Skiroute)', (m, d) => 'max. ' + ({ blau: 'blue', rot: 'red', schwarz: 'black', 'Anfänger': 'beginner', Skiroute: 'ski route' })[d], (m, d) => 'max. ' + ({ blau: 'blauw', rot: 'rood', schwarz: 'zwart', 'Anfänger': 'beginners', Skiroute: 'skiroute' })[d]],
    ['Nur blau', 'Blue only', 'Alleen blauw'], ['Bis rot', 'Up to red', 'Tot rood'], ['Bis schwarz', 'Up to black', 'Tot zwart'],
    ['Mit Skirouten', 'With ski routes', 'Met skiroutes'], ['Wenig Lifte', 'Fewer lifts', 'Minder liften'], ['Beste Route', 'Best route', 'Beste route'],
    ['Starten', 'Start', 'Starten'], ['Vorschau', 'Preview', 'Voorbeeld'],
    ['⚠ Skiroute \\(nicht präpariert\\)', '⚠ Ski route (not groomed)', '⚠ Skiroute (niet geprepareerd)'],
    ['Skiroute: markiert und gesichert, nicht präpariert', 'Ski route: marked and secured, not groomed', 'Skiroute: gemarkeerd en beveiligd, niet geprepareerd'],
    ['Skiroute: markiert und gesichert, aber nicht präpariert\\.', 'Ski route: marked and secured, but not groomed.', 'Skiroute: gemarkeerd en beveiligd, maar niet geprepareerd.'],
    ['Lifte fahren meist nur ca\\. 8:30 bis 16:00\\. Jetzt wohl geschlossen\\.', 'Lifts usually run about 8:30 to 16:00. Probably closed now.', 'Liften draaien meestal ca. 8:30 tot 16:00. Nu waarschijnlijk dicht.'],
    ['Sind alle Lifte offen\\?', 'Are all lifts open?', 'Zijn alle liften open?'],
    ['Live-Status ansehen', 'See live status', 'Live-status bekijken'], ['Live-Status', 'Live status', 'Live-status'],
    ['Lawinenstufe', 'avalanche level', 'lawinegevaar'],
    ['Ziel wählen, ich führe dich zu Fuß zur Talstation\\.', 'Choose a destination, I will walk you to the bottom station.', 'Kies een bestemming, ik loop met u naar de dalstation.'],
    ['Ziel wählen, dann zeige ich dir den Weg\\.', 'Choose a destination and I will show you the way.', 'Kies een bestemming, dan wijs ik u de weg.'],
    ['Ziel wählen', 'Choose destination', 'Bestemming kiezen'],
    // ---------- Suche, Kopf, Knöpfe ----------
    ['Wohin\\? Hütte, Lift, Piste, Ort …', 'Where to? Hut, lift, run, place …', 'Waarheen? Hut, lift, piste, plaats …'],
    ['Mein Standort', 'My location', 'Mijn locatie'], ['^Ziel$', 'Destination', 'Bestemming'],
    ['Zur Piste', 'To the slopes', 'Naar de piste'], ['^Hütten$', 'Huts', 'Hutten'], ['^Essen$', 'Food', 'Eten'],
    ['^Skischule$', 'Ski school', 'Skischool'], ['^Parken$', 'Parking', 'Parkeren'], ['^Bus$', 'Bus', 'Bus'],
    ['Ski-Navigation & Live-Bedingungen', 'Ski navigation & live conditions', 'Skinavigatie & live-omstandigheden'],
    ['Zentrieren', 'Re-center', 'Centreren'],
    ['Als Start', 'As start', 'Als start'], ['➜ Route', '➜ Route', '➜ Route'], ['Zur Bergstation', 'To top station', 'Naar bergstation'],
    ['Auf der Karte wählen', 'Choose on map', 'Op kaart kiezen'], ['Tippe auf das Ziel', 'Tap the destination', 'Tik op de bestemming'], ['Tippe auf den Startpunkt', 'Tap the starting point', 'Tik op het startpunt'],
    ['Markierter Ort', 'Dropped pin', 'Gemarkeerde plek'], ['markierte Stelle', 'dropped pin', 'gemarkeerde plek'],
    ['Piste ohne Namen', 'Unnamed run', 'Piste zonder naam'],
    ['Talstation', 'Bottom station', 'Dalstation'], ['Bergstation', 'Top station', 'Bergstation'],
    ['Suche Standort …', 'Finding your location …', 'Locatie zoeken …'], ['Standort nicht verfügbar: Start wählen', 'Location unavailable: choose start', 'Locatie niet beschikbaar: kies start'],
    ['Standort nicht verfügbar', 'Location unavailable', 'Locatie niet beschikbaar'], ['Standort geht nur über https', 'Location only works over https', 'Locatie werkt alleen via https'],
    ['Dieses Gerät liefert keinen Standort', 'This device provides no location', 'Dit apparaat geeft geen locatie'],
    ['Standort braucht zu lange\\. Nochmal auf ◎ tippen\\.', 'Location is taking too long. Tap ◎ again.', 'Locatie duurt te lang. Tik nogmaals op ◎.'],
    ['Kein GPS-Signal\\. Kurz ins Freie gehen und nochmal tippen\\.', 'No GPS signal. Step outside and tap again.', 'Geen gps-signaal. Ga even naar buiten en tik opnieuw.'],
    ['Keine Talstation in 12 km Umkreis', 'No bottom station within 12 km', 'Geen dalstation binnen 12 km'],
    ['3D-Gelände nicht verfügbar, zeige 2D', '3D terrain unavailable, showing 2D', '3D-terrein niet beschikbaar, toon 2D'],
    ['Suche nicht erreichbar \\(offline\\?\\)', 'Search unavailable (offline?)', 'Zoeken niet bereikbaar (offline?)'],
    ['Ort nicht gefunden', 'Place not found', 'Plaats niet gevonden'], ['Suche ', 'Searching ', 'Zoeken '],
    // ---------- Ort-Details ----------
    ['Bewertungen auf Google', 'Reviews on Google', 'Beoordelingen op Google'],
    ['Sterne, Fotos und Rezensionen öffnen', 'Open stars, photos and reviews', 'Sterren, foto’s en recensies openen'],
    ['(\\d+) m Seehöhe', '$1 m altitude', '$1 m hoogte'],
    ['Hütte · Bergrestaurant', 'Hut · mountain restaurant', 'Hut · bergrestaurant'], ['Bergrestaurant', 'Mountain restaurant', 'Bergrestaurant'],
    ['^Hütte$', 'Hut', 'Hut'], ['^Restaurant$', 'Restaurant', 'Restaurant'], ['^Café$', 'Café', 'Café'], ['^Imbiss$', 'Snack bar', 'Snackbar'],
    ['^Lokal$', 'Pub', 'Kroeg'], ['^Parkplatz$', 'Parking', 'Parkeerplaats'], ['^Bushaltestelle$', 'Bus stop', 'Bushalte'], ['^Gipfel$', 'Peak', 'Top'],
    ['^Liftstation$', 'Lift station', 'Liftstation'], ['^Ort$', 'Place', 'Plaats'], ['^Sportgeschäft$', 'Sports shop', 'Sportwinkel'], ['^Skiverleih$', 'Ski rental', 'Skiverhuur'],
    ['Steilste Stelle', 'Steepest part', 'Steilste stuk'], ['Ausrichtung', 'Facing', 'Ligging'], ['Durchschnitt', 'Average', 'Gemiddeld'],
    ['Lawinenwarnstufe', 'Avalanche danger level', 'Lawinegevarenniveau'],
    ['Geöffnete Piste: vom Pistendienst gesichert\\.', 'Open run: secured by ski patrol.', 'Open piste: beveiligd door de pistedienst.'],
    ['Gilt nur bei Öffnung\\.', 'Only applies when open.', 'Geldt alleen als open.'],
    ['Freies Gelände (\\d+)° steil: ', (m, g) => `Off-piste ${g}° steep: `, (m, g) => `Vrij terrein ${g}° steil: `],
    ['Lawinengefahr (gering|mäßig|erhöht|hoch)', (m, g) => 'avalanche danger ' + { gering: 'low', 'mäßig': 'moderate', 'erhöht': 'elevated', hoch: 'high' }[g], (m, g) => 'lawinegevaar ' + { gering: 'laag', 'mäßig': 'matig', 'erhöht': 'verhoogd', hoch: 'hoog' }[g]],
    ['Gefahr (gering|mäßig|erhöht|hoch)', (m, g) => 'danger ' + { gering: 'low', 'mäßig': 'moderate', 'erhöht': 'elevated', hoch: 'high' }[g], (m, g) => 'gevaar ' + { gering: 'laag', 'mäßig': 'matig', 'erhöht': 'verhoogd', hoch: 'hoog' }[g]],
    ['\\bNordost\\b', 'northeast', 'noordoost'], ['\\bNordwest\\b', 'northwest', 'noordwest'], ['\\bSüdost\\b', 'southeast', 'zuidoost'], ['\\bSüdwest\\b', 'southwest', 'zuidwest'],
    ['\\bNord\\b', 'north', 'noord'], ['\\bSüd\\b', 'south', 'zuid'], ['\\bOst\\b', 'east', 'oost'], ['\\bWest\\b', 'west', 'west'],
    // ---------- Lawinen ----------
    ['Lawinenlage & Hangneigung', 'Avalanche situation & slope angle', 'Lawinesituatie & hellingshoek'],
    ['Lade Lawinenbericht …', 'Loading avalanche report …', 'Lawinebericht laden …'],
    ['Lawinenwarndienste Tirol & Vorarlberg', 'Avalanche warning services Tyrol & Vorarlberg', 'Lawinewaarschuwingsdiensten Tirol & Vorarlberg'],
    ['Lawinenbericht gerade nicht erreichbar', 'Avalanche report not reachable right now', 'Lawinebericht nu niet bereikbaar'],
    ['gültig bis ', 'valid until ', 'geldig tot '], ['Gefahr pro Hang', 'Danger per slope', 'Gevaar per helling'], ['Hangneigung', 'Slope angle', 'Hellingshoek'], ['^Aus$', 'Off', 'Uit'],
    ['alle Höhen', 'all elevations', 'alle hoogtes'], ['alle Hangrichtungen', 'all aspects', 'alle hellingrichtingen'], ['über Waldgrenze', 'above treeline', 'boven boomgrens'], ['unter Waldgrenze', 'below treeline', 'onder boomgrens'],
    ['über (\\d+) m', 'above $1 m', 'boven $1 m'], ['unter (\\d+) m', 'below $1 m', 'onder $1 m'], [' ab (\\d+) m', ' above $1 m', ' boven $1 m'], [' bis (\\d+) m', ' below $1 m', ' onder $1 m'],
    ['sehr groß', 'very high', 'zeer groot'], ['(^|\\s|\\()groß(?=$|[\\s,.)])', '$1high', '$1groot'], ['\\berheblich\\b', 'considerable', 'aanzienlijk'], ['\\bmäßig\\b', 'moderate', 'matig'], ['\\bgering\\b', 'low', 'gering'],
    ['Neuschnee', 'New snow', 'Nieuwe sneeuw'], ['Triebschnee', 'Wind slab', 'Ophopingen'], ['Altschnee', 'Persistent weak layers', 'Oude sneeuw'],
    ['Nassschnee', 'Wet snow', 'Natte sneeuw'], ['Gleitschnee', 'Gliding snow', 'Glijsneeuw'],
    ['Tendenz danach: ', 'Trend afterwards: ', 'Tendens daarna: '], ['bleibt gleich', 'steady', 'gelijkblijvend'], ['\\bsteigt\\b', 'increasing', 'stijgend'], ['\\bsinkt\\b', 'decreasing', 'dalend'],
    ['Ganzer Bericht', 'Full report', 'Volledig bericht (Engels)'],
    ['⚠️ Nur ein Hinweis, keine Freigabe\\..*Lawinenwarnlampen\\.', '⚠️ Only a hint, not a clearance. Danger per slope = danger level × slope angle × aspect/elevation (simplified reduction method). Open runs and ski routes are secured by ski patrol; the rating applies to off-piste terrain. On site, closures and avalanche warning lights count.', '⚠️ Alleen een hint, geen vrijgave. Gevaar per helling = gevarenniveau × hellingshoek × ligging/hoogte (vereenvoudigde reductiemethode). Open pistes en skiroutes worden door de pistedienst beveiligd; de inschatting geldt voor vrij terrein. Ter plaatse gelden afsluitingen en lawinewaarschuwingslampen.'],
    ['Offizielle Berichte: ', 'Official reports: ', 'Officiële berichten: '],
    ['Vorarlberg über lawinen\\.at', 'Vorarlberg via lawinen.at', 'Vorarlberg via lawinen.at'],
    ['^Neigung$', 'Slope', 'Helling'], ['^Gefahr$', 'Danger', 'Gevaar'], ['^erhöht$', 'elevated', 'verhoogd'], ['^hoch$', 'high', 'hoog'],
    ['Berechne Hangneigung …', 'Calculating slope angle …', 'Hellingshoek berekenen …'], ['Berechne Gefahr pro Hang …', 'Calculating danger per slope …', 'Gevaar per helling berekenen …'],
    // ---------- Wetter ----------
    ['^WC im (.+)$', 'Toilet at $1', 'WC in $1'], ['WC für Gäste im Lokal', 'Toilet for guests', 'Toilet voor gasten'], ['Öffentliches WC', 'Public toilet', 'Openbaar toilet'],
    ['Nächstes WC: ', 'Nearest toilet: ', 'Dichtstbijzijnde WC: '], ['Kein WC in den Kartendaten', 'No toilet in the map data', 'Geen toilet in de kaartgegevens'], ['Kein erreichbares WC gefunden', 'No reachable toilet found', 'Geen bereikbaar toilet gevonden'],
    ['^Mit schwarz$', 'Incl. black', 'Met zwart'], ['^Leicht$', 'Easy', 'Makkelijk'],
    ['Andere Strecke', 'Other way', 'Andere route'], ['⚡ Schnellste', '⚡ Fastest', '⚡ Snelste'], ['Lifte zu', 'Lifts closed', 'Liften dicht'],
    ['Fahrt aufzeichnen', 'Record ride', 'Rit opnemen'], ['Aufzeichnung teilen', 'Share recording', 'Opname delen'], ['^Löschen$', 'Delete', 'Verwijderen'],
    ['(\\d+) GPS-Punkte · (\\d+) min · (\\d+) KB\\. App offen lassen, Bildschirm bleibt an\\.', '$1 GPS points · $2 min · $3 KB. Keep the app open, screen stays on.', '$1 GPS-punten · $2 min · $3 KB. App open laten, scherm blijft aan.'],
    ['Aufzeichnung läuft\\. App offen lassen\\.', 'Recording. Keep the app open.', 'Opname loopt. App open laten.'], ['Aufzeichnung pausiert', 'Recording paused', 'Opname gepauzeerd'],
    ['Datei gespeichert \\(Downloads\\)', 'File saved (Downloads)', 'Bestand opgeslagen (Downloads)'], ['Aufzeichnung wirklich löschen\\?', 'Really delete the recording?', 'Opname echt verwijderen?'],
    ['Wetterkarte mit Wind & Temperatur', 'Weather map: wind & temperature', 'Weerkaart: wind & temperatuur'],
    ['Lade Wetterkarte …', 'Loading weather map …', 'Weerkaart laden …'], ['Wetterkarte gerade nicht erreichbar', 'Weather map not available right now', 'Weerkaart nu niet bereikbaar'],
    ['Wind km/h', 'Wind km/h', 'Wind km/u'], ['^Jetzt · ', 'Now · ', 'Nu · '], ['^Jetzt$', 'Now', 'Nu'],
    ['km/h, gestrichelt = Böen', 'km/h, dashed = gusts', 'km/u, gestreept = windstoten'], ['& Neuschnee', '& new snow', '& verse sneeuw'], ['^Temperatur$', 'Temperature', 'Temperatuur'],
    ['Neuschnee 24 h', 'New snow 24 h', 'Verse sneeuw 24 u'], ['Neuschnee 72 h', 'New snow 72 h', 'Verse sneeuw 72 u'], ['kommende 24 h', 'next 24 h', 'komende 24 u'],
    ['^Schneehöhe\\*$', 'Snow depth*', 'Sneeuwhoogte*'], ['^Sonne$', 'Sun', 'Zon'],
    ['Modellwerte von', 'Model values from', 'Modelwaarden van'], ['\\(u\\. a\\. ICON, ECMWF\\), Stand (\\d+:\\d+), Höhe (\\d+) m\\.', '(incl. ICON, ECMWF), as of $1, elevation $2 m.', '(o.a. ICON, ECMWF), stand $1, hoogte $2 m.'],
    ['\\*Schneehöhe ist modelliert, nicht gemessen\\.', '*Snow depth is modelled, not measured.', '*Sneeuwhoogte is gemodelleerd, niet gemeten.'],
    ['Böen über ~60 km/h: Lifte können stehen\\.', 'Gusts above ~60 km/h: lifts may stop.', 'Windstoten boven ~60 km/u: liften kunnen stilstaan.'],
    ['Sturm am Berg \\(Böen bis (\\d+) km/h\\): exponierte Lifte können stehen\\.', 'Storm on the mountain (gusts up to $1 km/h): exposed lifts may stop.', 'Storm op de berg (windstoten tot $1 km/u): blootgestelde liften kunnen stilstaan.'],
    ['Starker Wind am Berg \\(Böen bis (\\d+) km/h\\): einzelne Lifte können stehen\\.', 'Strong wind on the mountain (gusts up to $1 km/h): some lifts may stop.', 'Harde wind op de berg (windstoten tot $1 km/u): sommige liften kunnen stilstaan.'],
    ['Schlechte Sicht \\((\\d+) m\\): Flachlicht, langsam fahren\\.', 'Poor visibility ($1 m): flat light, ski slowly.', 'Slecht zicht ($1 m): vlak licht, rustig skiën.'],
    ['(\\d+) cm Neuschnee in 24 h: Lawinenbericht beachten\\.', '$1 cm new snow in 24 h: check the avalanche report.', '$1 cm verse sneeuw in 24 u: let op het lawinebericht.'],
    ['Gefühlt (-?\\d+)°: Erfrierungsgefahr, Gesicht schützen\\.', 'Feels like $1°: frostbite risk, protect your face.', 'Voelt als $1°: kans op bevriezing, bescherm je gezicht.'],
    ['Tal (\\d\\.\\d+) m', 'Valley $1 m', 'Dal $1 m'], ['Mitte (\\d\\.\\d+) m', 'Mid $1 m', 'Midden $1 m'], ['Gipfel (\\d\\.\\d+) m', 'Summit $1 m', 'Top $1 m'],
    ['ausgegeben ', 'issued ', 'uitgegeven '], ['neuer Bericht meist um 17 Uhr', 'new report usually at 5 pm', 'nieuw bericht meestal om 17 uur'], ['Waldgr\\.', 'treeline', 'boomgr.'],
    ['max (\\d+(?:,\\d)?) cm/h', 'max $1 cm/h', 'max $1 cm/u'], ['^Böen (\\d+)$', 'Gusts $1', 'Windstoten $1'],
    ['\\bklar\\b', 'clear', 'helder'],
    ['Wetter am Arlberg', 'Weather at the Arlberg', 'Weer aan de Arlberg'],
    ['Modellwerte von Open-Meteo, Stand (\\d+:\\d+)\\. Schneehöhe ist modelliert, nicht gemessen\\.', 'Model values from Open-Meteo, as of $1. Snow depth is modelled, not measured.', 'Modelwaarden van Open-Meteo, stand $1. Sneeuwhoogte is gemodelleerd, niet gemeten.'],
    ['^Tal ', 'Valley ', 'Dal '], ['^Berg ', 'Mountain ', 'Berg '],
    ['Wetter nicht erreichbar', 'Weather unavailable', 'Weer niet bereikbaar'],
    ['Berg \\(Valluga-Gebiet, 2\\.650 m\\)', 'Mountain (Valluga area, 2,650 m)', 'Berg (Valluga-gebied, 2.650 m)'],
    ['Tal \\(St\\. Anton, 1\\.300 m\\)', 'Valley (St. Anton, 1,300 m)', 'Dal (St. Anton, 1.300 m)'],
    ['Nullgradgrenze', 'Freezing level', 'Nulgradengrens'], ['Schneehöhe Berg', 'Snow depth mountain', 'Sneeuwhoogte berg'], ['Neuschnee', 'New snow', 'Verse sneeuw'],
    ['gefühlt', 'feels like', 'voelt als'], ['Böen', 'gusts', 'windstoten'], ['Sicht', 'visibility', 'zicht'], ['^Heute$', 'Today', 'Vandaag'], ['^Morgen$', 'Tomorrow', 'Morgen'],
    ['meist sonnig', 'mostly sunny', 'overwegend zonnig'], ['teils bewölkt', 'partly cloudy', 'half bewolkt'], ['\\bsonnig\\b', 'sunny', 'zonnig'], ['\\bbedeckt\\b', 'overcast', 'bewolkt'],
    ['Raureif-Nebel', 'freezing fog', 'rijpmist'], ['\\bNebel\\b', 'fog', 'mist'], ['starker Schneefall', 'heavy snowfall', 'zware sneeuwval'], ['leichter Schneefall', 'light snowfall', 'lichte sneeuwval'],
    ['\\bSchneefall\\b', 'snowfall', 'sneeuwval'], ['starke Schneeschauer', 'heavy snow showers', 'zware sneeuwbuien'], ['\\bSchneeschauer\\b', 'snow showers', 'sneeuwbuien'], ['Schneegriesel', 'snow grains', 'motsneeuw'],
    ['gefrierender Regen', 'freezing rain', 'ijzel'], ['gefrierender Niesel', 'freezing drizzle', 'aanvriezende motregen'], ['leichter Regen', 'light rain', 'lichte regen'], ['starker Regen', 'heavy rain', 'zware regen'],
    ['Regenschauer', 'rain showers', 'regenbuien'], ['heftige Schauer', 'violent showers', 'hevige buien'], ['\\bRegen\\b', 'rain', 'regen'], ['leichter Niesel', 'light drizzle', 'lichte motregen'], ['starker Niesel', 'heavy drizzle', 'zware motregen'], ['\\bNiesel\\b', 'drizzle', 'motregen'],
    ['Gewitter mit Hagel', 'thunderstorm with hail', 'onweer met hagel'], ['\\bGewitter\\b', 'thunderstorm', 'onweer'],
    // ---------- Events ----------
    ['^Skiverleih$', 'Ski hire', 'Skiverhuur'], ['^Hotels$', 'Hotels', 'Hotels'], ['Skiverleih · Skiservice · Sport', 'Ski hire · ski service · sports', 'Skiverhuur · skiservice · sport'], ['Hotel · Gasthof', 'Hotel · inn', 'Hotel · herberg'], [' Superior Hotel', ' Superior hotel', ' Superior hotel'], ['Nach Entfernung von deinem Standort', 'By distance from your location', 'Op afstand van uw locatie'], ['Nach Entfernung von der Kartenmitte', 'By distance from the map centre', 'Op afstand van het kaartmidden'],
    [' · (\\d+) Treffer', ' · $1 results', ' · $1 resultaten'], ['^geöffnet$', 'open', 'open'], ['^geschlossen$', 'closed', 'gesloten'], ['Hier in der Nähe nichts gefunden\\.', 'Nothing found nearby.', 'Niets gevonden in de buurt.'],
    ['^(\\d+) heute$', '$1 today', '$1 vandaag'], ['^Jede Woche$', 'Every week', 'Elke week'], [' · (\\d+) regelmäßige Angebote', ' · $1 regular offers', ' · $1 vaste activiteiten'], ['^ganztags$', 'all day', 'hele dag'],
    ['täglich außer ', 'daily except ', 'dagelijks behalve '], ['^täglich', 'daily', 'dagelijks'], ['jeden Montag', 'every Monday', 'elke maandag'], ['jeden Dienstag', 'every Tuesday', 'elke dinsdag'], ['jeden Mittwoch', 'every Wednesday', 'elke woensdag'],
    ['jeden Donnerstag', 'every Thursday', 'elke donderdag'], ['jeden Freitag', 'every Friday', 'elke vrijdag'], ['jeden Samstag', 'every Saturday', 'elke zaterdag'], ['jeden Sonntag', 'every Sunday', 'elke zondag'],
    ['In den nächsten 4 Wochen keine weiteren Termine in den offiziellen Kalendern gefunden\\.', 'No further dates in the official calendars for the next 4 weeks.', 'Geen verdere data in de officiële agenda’s voor de komende 4 weken.'],
    ['^Lech Zürs Tourismus$', 'Lech Zürs Tourism', 'Lech Zürs Toerisme'], ['^St\\. Anton Tourismus$', 'St. Anton Tourism', 'St. Anton Toerisme'], ['^Klostertal Tourismus$', 'Klostertal Tourism', 'Klostertal Toerisme'],
    ['Events am Arlberg', 'Events at the Arlberg', 'Evenementen aan de Arlberg'], ['^Alle$', 'All', 'Alle'], ['ganztags / Zeit s\\. Quelle', 'all day / see source', 'hele dag / zie bron'],
    ['Auf Karte', 'On map', 'Op kaart'], ['Symbolfoto: ', 'Illustrative photo: ', 'Sfeerfoto: '], ['^Quelle$', 'Source', 'Bron'], ['➜ Hin', '➜ Go', '➜ Erheen'],
    ['In den nächsten 3 Wochen keine Termine in den offiziellen Kalendern gefunden\\.', 'No dates in the official calendars for the next 3 weeks.', 'Geen data in de officiële agenda’s voor de komende 3 weken.'],
    ['Nur offizielle Quellen\\. Termine können sich ändern – im Zweifel beim Veranstalter prüfen\\.', 'Official sources only. Dates can change – check with the organiser if in doubt.', 'Alleen officiële bronnen. Data kunnen wijzigen – controleer bij twijfel bij de organisator.'],
    ['Stand (\\d+\\.\\d+\\.\\d+)', 'As of $1', 'Stand $1'],
    ['^Heute', 'Today', 'Vandaag'], ['^Morgen', 'Tomorrow', 'Morgen'],
    ['\\bMo, ', 'Mon, ', 'ma, '], ['\\bDi, ', 'Tue, ', 'di, '], ['\\bMi, ', 'Wed, ', 'wo, '], ['\\bDo, ', 'Thu, ', 'do, '], ['\\bFr, ', 'Fri, ', 'vr, '], ['\\bSa, ', 'Sat, ', 'za, '], ['\\bSo, ', 'Sun, ', 'zo, '],
    ['(\\d+)\\. (Jän|Feb|Mär|Apr|Mai|Dez)\\b', (m, d, mo) => `${d} ${{ 'Jän': 'Jan', Feb: 'Feb', 'Mär': 'Mar', Apr: 'Apr', Mai: 'May', Dez: 'Dec' }[mo]}`, (m, d, mo) => `${d} ${{ 'Jän': 'jan', Feb: 'feb', 'Mär': 'mrt', Apr: 'apr', Mai: 'mei', Dez: 'dec' }[mo]}`],
    // ---------- Einstellungen ----------
    ['^Einstellungen$', 'Settings', 'Instellingen'], ['^Ansagen$', 'Voice guidance', 'Gesproken aanwijzingen'], ['^Stimme$', 'Voice', 'Stem'], ['^Sprache$', 'Language', 'Taal'],
    ['Automatisch – beste Stimme', 'Automatic – best voice', 'Automatisch – beste stem'], ['Sprechtempo', 'Speaking rate', 'Spreektempo'], ['Probe anhören', 'Play sample', 'Voorbeeld afspelen'],
    ['KI-Stimme \\(natürlich, braucht Netz\\)', 'AI voice (natural, needs internet)', 'AI-stem (natuurlijk, internet nodig)'],
    ['Noch nicht eingerichtet, es spricht die iPhone-Stimme\\.', 'Not set up yet, the iPhone voice speaks.', 'Nog niet ingesteld, de iPhone-stem spreekt.'],
    ['Aktiv\\. Ohne Netz spricht die iPhone-Stimme\\.', 'Active. Without internet the iPhone voice speaks.', 'Actief. Zonder internet spreekt de iPhone-stem.'],
    ['Wird beim ersten Sprechen geprüft\\.', 'Checked the first time it speaks.', 'Wordt bij het eerste spreken gecontroleerd.'],
    ['Andere Sprachen', 'Other languages', 'Andere talen'],
    ['Stimmen werden geladen … Einstellungen kurz schließen und neu öffnen\\.', 'Loading voices … close and reopen settings.', 'Stemmen laden … sluit en open instellingen opnieuw.'],
    ['Daten konnten nicht geladen werden:', 'Data could not be loaded:', 'Gegevens konden niet worden geladen:'],
    ['Anreise', 'Getting there', 'Aanreis'],
    ['\\bSkirouten\\b', 'ski routes', 'skiroutes'], ['\\bSkiroute\\b', 'Ski route', 'Skiroute'],
  ];
  const RX = R.map(([de, en, nl]) => [new RegExp(de, 'g'), en, nl]);
  const PROBE = /[A-Za-zÄÖÜäöüß]/;
  function tr(s) {
    if (lang === 'de' || !s || !PROBE.test(s)) return s;
    const k = lang === 'en' ? 1 : 2;
    let out = s;
    for (const r of RX) { r[0].lastIndex = 0; if (r[0].test(out)) { r[0].lastIndex = 0; out = out.replace(r[0], r[k]); } }
    // Groß am Anfang (auch nach Satzende) wie im Original
    // (ohne Lookbehind, damit es auch auf älteren iPhones läuft)
    out = out.replace(/(^\s*|([\s\S]{0,6})[.!?]\s+)([a-z])/g, (m, p, pre, c) => (pre != null && /\b(max|ca|approx|bijv|z\. B)$/.test(pre)) ? m : p + c.toUpperCase());
    if (/^\s*[a-zäöü]/.test(s)) out = out.replace(/^(\s*)([A-Z])/, (m, p, c) => p + c.toLowerCase());
    return out;
  }
  // Bildschirmtexte übersetzen (Original merken, damit ein Sprachwechsel sauber zurückgeht)
  const ORIG = new WeakMap();
  const SKIP = 'script,style,.notranslate,[translate="no"],.maplibregl-ctrl-attrib';
  function doText(n) {
    const p = n.parentElement; if (!p || p.closest(SKIP)) return;
    let o = ORIG.get(n);
    if (o == null || (n.nodeValue !== o.out)) { o = { de: n.nodeValue, out: null }; }
    const t = tr(o.de); o.out = t; ORIG.set(n, o);
    if (n.nodeValue !== t) n.nodeValue = t;
  }
  function doAttr(el) {
    for (const a of ['placeholder', 'aria-label', 'title']) {
      if (!el.hasAttribute || !el.hasAttribute(a)) continue;
      const key = 'data-de-' + a;
      if (!el.hasAttribute(key)) el.setAttribute(key, el.getAttribute(a));
      const t = tr(el.getAttribute(key)); if (el.getAttribute(a) !== t) el.setAttribute(a, t);
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || root.closest && root.closest(SKIP)) return;
    doAttr(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n; while ((n = tw.nextNode())) { if (n.nodeType === 3) doText(n); else doAttr(n); }
  }
  let busy = false;
  const mo = new MutationObserver(list => {
    if (busy) return; busy = true;
    try { for (const m of list) { if (m.type === 'characterData') doText(m.target); else m.addedNodes.forEach(walk); } }
    finally { mo.takeRecords(); busy = false; }
  });
  function start() { walk(document.body); mo.observe(document.body, { subtree: true, childList: true, characterData: true }); document.documentElement.lang = lang; }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  function set(l) { if (!LANGS[l]) return; lang = l; localStorage.setItem('skinavi.lang', l); document.documentElement.lang = l; busy = true; try { walk(document.body); } finally { mo.takeRecords(); busy = false; } }
  const LOCALE = { de: 'de-DE', en: 'en-GB', nl: 'nl-NL' };
  return { tr, set, chosen, get lang() { return lang; }, LANGS, get speech() { return LANGS[lang].speech; }, get speechLocale() { return LOCALE[lang]; } };
})();
