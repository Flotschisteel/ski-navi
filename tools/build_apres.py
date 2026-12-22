#!/usr/bin/env python3
"""Baut app/data/apres*.json: von Hand geprüfte Après-Ski-Lokale. Aufruf: python3 tools/build_apres.py
Jedes Lokal verweist über den genauen Namen (p) auf einen Eintrag in poi*.json (Koordinaten, Telefon, Web kommen von dort).
g = Gruppen (piste | ort | nacht), h = Zeiten im OSM-Format, ab = nur Beginn bekannt, src = Quelle. Unbekannte Zeiten weglassen, nie raten.
"""
import json, os
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'data')
SA = 'https://www.skiarlberg.at/en/st-anton/culinary-experiences/'
AP = 'https://www.skiarlberg.at/en/st-anton/winter/highlights-in-the-ski-resort/apres-ski'
ST = 'https://www.snowtrex.co.uk/magazine/apres-ski/st-anton/'
SNO = 'https://www.sno.co.uk/blog/?p=7322'
LZ = 'https://www.lechzuers.com/en/'
SS = 'https://www.snow-space.com/en/winter/information-ski-resort/service/mountain-restaurant-guide'
SR = 'https://www.skiresort.com/en/ski-resort/snow-space-salzburg-flachau-wagrain-st-johann-alpendorf/test-result/apres-ski/'
SZ = 'https://www.skiresort.com/en/best-ski-resorts/altenmarkt-zauchensee/sorted/apres-ski/'
ZH = 'https://legacy2026.skiamade.com/en/Ski-resorts/Salzburger-Sportwelt/Zauchensee-Flachauwinkl/Ski-huts'
# (POI-Name, Anzeigename, Ort, Gruppen, Text de, en, nl, Quelle, Zusatzfelder)
ARL = [
 ('Mooserwirt', 'MooserWirt', 'St. Anton', 'piste', 'Direkt an Piste 50. Party mit DJ ab 15 Uhr', 'Right on run 50. Party with DJ from 3 pm', 'Direct aan piste 50. Feest met dj vanaf 15 uur', SA+'mooserwirt_r_1585', {'h': 'Mo-Su 11:00-20:00', 'phone': '+43 5446 3588'}),
 ('Krazy Kanguruh', 'Krazy Kanguruh', 'St. Anton', 'piste', 'Kult seit den 70ern, über dem MooserWirt', 'A classic since the 70s, above MooserWirt', 'Klassieker sinds de jaren 70, boven MooserWirt', SA+'krazy-kanguruh_r_1584', {'h': 'Mo-Su 11:00-20:00', 'phone': '+43 5446 2633'}),
 ('Taps', 'Taps', 'St. Anton', 'piste', 'Zwischen Krazy Kanguruh und MooserWirt', 'Between Krazy Kanguruh and MooserWirt', 'Tussen Krazy Kanguruh en MooserWirt', SNO, {'h': 'Mo-Su 11:00-20:00'}),
 ('Griabli', 'Griabli', 'St. Anton', 'piste', 'Gemütliche Hütte, Livemusik mit Rock und Blues', 'Cosy hut, live rock and blues', 'Gezellige hut, live rock en blues', ST, {'ab': '15:30'}),
 ('Arl One', 'ARL ONE', 'St. Anton', 'piste', 'An Piste 50, DJs ab dem Nachmittag', 'On run 50, DJs from the afternoon', "Aan piste 50, dj's vanaf de middag", SA+'arl-one_r_1582', {'ab': '15:30', 'phone': '+43 5446 30297'}),
 ('Sennhütte', 'Sennhütte', 'St. Anton', 'piste', 'Hütte mit Sonnenterrasse an Piste 50', 'Hut with sun terrace on run 50', 'Hut met zonneterras aan piste 50', SA+'sennhutte_r_1586', {'h': 'Mo-Su 10:00-18:00', 'phone': '+43 5446 2048'}),
 ("Thony's", "Thony's", 'St. Anton', 'piste', 'An Piste 33 und Rodelbahn, Bar im Freien', 'On run 33 and the toboggan run, outdoor bar', 'Aan piste 33 en de rodelbaan, buitenbar', SA+'thony-s_r_2169', {}),
 ('Rendlbeach', 'Rendl Beach', 'St. Anton', 'piste', 'Bar in der Sonne bei der Rendlbahn am Berg', 'Bar in the sun at the top of the Rendl cable car', 'Bar in de zon bij het bergstation Rendl', SNO, {}),
 ('Hospiz Alm', 'Hospiz Alm', 'St. Christoph', 'piste', 'Schirmbar und Terrasse an Piste 64', 'Umbrella bar and terrace on run 64', 'Parasolbar en terras aan piste 64', SA+'hospiz-alm_r_1583', {'phone': '+43 5446 3625'}),
 ('Arlberg Thaja', 'Arlberg Thaja', 'St. Christoph', 'piste', 'Hütte direkt an Piste 64', 'Hut right on run 64', 'Hut direct aan piste 64', SA+'arlberg-thaja_r_64313', {'phone': '+43 650 3008939'}),
 ('Basecamp', 'Basecamp', 'St. Anton', 'ort', 'An der Talstation Galzig- und Gampenbahn, DJ am Abend', 'At the Galzig and Gampen valley station, DJ in the evening', 'Bij het dalstation van Galzig en Gampen, dj in de avond', SA+'basecamp_r_1961', {'phone': '+43 5446 2220', 'near': [10.26353, 47.12868]}),
 ('Anton Bar', 'Anton Bar', 'St. Anton', 'ort', 'Gegenüber der Galzigbahn, Sport auf großen Schirmen', 'Opposite the Galzig cable car, sport on big screens', 'Tegenover de Galzigbahn, sport op grote schermen', ST, {}),
 ('Sonnegg', 'Sonnegg', 'St. Anton', 'ort', 'An der Talstation der Nassereinbahn', 'At the Nasserein valley station', 'Bij het dalstation Nasserein', SA+'sonnegg_r_1587', {'phone': '+43 5446 42752'}),
 ('Pub 37', 'Pub 37', 'St. Anton', 'ort', 'Kleinstes Pub im Zentrum, Platz für 37 Leute', 'Smallest pub in the centre, room for 37', 'Kleinste pub in het centrum, plek voor 37', ST, {}),
 ('Murrmel', 'Murrmel', 'St. Anton', 'ort nacht', 'Livemusik im Zentrum, unten Club', 'Live music in the centre, club downstairs', 'Livemuziek in het centrum, club beneden', ST, {}),
 ('bar cuba', 'Bar Cuba', 'St. Anton', 'ort nacht', 'Sportbar im Zentrum, später Party', 'Sports bar in the centre, party later on', 'Sportbar in het centrum, later feest', ST, {}),
 ('Piccadilly Bar', 'Piccadilly', 'St. Anton', 'ort nacht', 'Pub mit Livemusik beim Hotel Post', 'Pub with live music at Hotel Post', 'Pub met livemuziek bij Hotel Post', ST, {'ab': '16:00'}),
 ("Bobo's", "Bobo's", 'St. Anton', 'nacht', 'Bar im Zentrum, lange offen', 'Bar in the centre, open late', 'Bar in het centrum, lang open', SNO, {'h': 'Mo-Su 17:00-03:00'}),
 ('Hotel Post', 'Postkeller', 'St. Anton', 'nacht', 'Club im Keller des Hotel Post', 'Club in the basement of Hotel Post', 'Club in de kelder van Hotel Post', SNO, {'h': 'Mo-Su 22:00-04:00', 'near': [10.26543, 47.12879], 'own': 1}),
 ('Schneggarei', 'Schneggarei', 'Lech', 'piste nacht', 'An der Schlegelkopf-Abfahrt, Musik ab 15 Uhr, DJ ab 22 Uhr', 'On the Schlegelkopf run, music from 3 pm, DJ from 10 pm', 'Aan de Schlegelkopf-afdaling, muziek vanaf 15 uur, dj vanaf 22 uur', LZ+'schneggarei-ski-hut', {'h': 'Mo-Su 11:45-01:00', 'phone': '+43 5583 39888'}),
 ('Romantikhotel Krone', 'Krone Après-Ski-Bar', 'Lech', 'piste', 'Neben der Piste mitten in Lech', 'Next to the slope in the centre of Lech', 'Naast de piste midden in Lech', LZ+'krone-apres-ski-bar', {'h': 'Mo-Su 11:00-19:00', 'phone': '+43 5583 2551', 'own': 1}),
 ('Hotel Tannbergerhof', 'Tannbergerhof Eisbar', 'Lech', 'piste', 'Eisbar im Zentrum mit Blick auf die Piste', 'Ice bar in the centre with a view of the slope', 'IJsbar in het centrum met zicht op de piste', LZ+'tannbergerhof-eis-bar-apres-ski-bar', {'h': 'Mo-Su 11:00-19:00', 'phone': '+43 5583 2202', 'own': 1}),
 ('FUX Restaurant+Bar+Kultur', 'FUX Bar', 'Lech', 'ort nacht', 'Lounge-Bar, Sonntag zu', 'Lounge bar, closed on Sunday', 'Loungebar, zondag dicht', LZ+'fux-restaurant-bar', {'h': 'Mo-Sa 16:00-00:00', 'own': 1}),
 ('The Yurt', 'The Yurt', 'Lech', 'ort', 'Jurte beim Hotel Kristiania', 'Yurt at Hotel Kristiania', 'Joert bij Hotel Kristiania', LZ+'the-yurt', {'h': 'We-Sa 16:00-23:00', 'phone': '+43 650 5511263'}),
 ('Bar Vernissage', 'Vernissage', 'Zürs', 'nacht', 'Nachtbar in Zürs', 'Late-night bar in Zürs', 'Nachtbar in Zürs', LZ+'vernissage-bar', {'ab': '22:00'}),
 ('Fuxbau', 'Fuxbau', 'Stuben', 'ort', 'Restaurant und Bar in Stuben', 'Restaurant and bar in Stuben', 'Restaurant en bar in Stuben', SNO, {}),
 ('Kelo Bar', 'KeloBar', 'Wald am Arlberg', 'ort', 'An der Talstation Sonnenkopf, öfter Livemusik', 'At the Sonnenkopf valley station, regular live music', 'Bij het dalstation Sonnenkopf, vaak livemuziek', 'https://www.vorarlberg-alpenregion.at/klostertal/en/vacation-planning/events/weekly-program', {}),
]
FL = [
 ('Hofstadl après ski temple', 'Hofstadl', 'Flachau', 'piste nacht', 'An der Talstation Starjet 1, DJ und Schirmbar', 'At the Starjet 1 valley station, DJ and umbrella bar', 'Bij het dalstation Starjet 1, dj en parasolbar', 'https://www.flachau.com/en/flachau/info/hofstadl.html', {'h': 'Mo,Th-Su 12:00-00:00', 'phone': '+43 6457 2043'}),
 ('Dampfkessel', 'Dampfkessel', 'Flachau', 'piste', 'Im Freien an der Talstation Spacejet 1, öfter Live-Acts', 'Open air at the Spacejet 1 valley station, regular live acts', 'Buiten bij het dalstation Spacejet 1, vaak live-acts', SR, {'phone': '+43 664 1312226'}),
 ('Zottl Apresski', 'Zum Zottl', 'Flachau', 'ort', 'Restaurant und Après-Ski-Bar', 'Restaurant and après-ski bar', 'Restaurant en après-skibar', 'https://www.flachau.com/en/dc/detail/POI/zum-zottl-restaurant-und-apres-ski/', {'phone': '+43 6457 32468'}),
 ('Musicstadl', 'Musistadl im Gutshof', 'Flachau', 'nacht', 'Tanz, Livemusik und DJs', 'Dancing, live music and DJs', "Dansen, livemuziek en dj's", 'https://www.flachau.com/en/flachau/info/flachauer-gutshof-musistadl.html', {'h': 'Mo-Th,Su 12:00-02:00; Fr,Sa 12:00-04:00', 'phone': '+43 6457 31980'}),
 ('Après-Ski Alm Kuhstall', 'Kuhstall', 'Wagrain', 'piste', 'An der Talstation Flying Mozart, oft Gast-DJs', 'At the Flying Mozart valley station, frequent guest DJs', "Bij het dalstation Flying Mozart, vaak gast-dj's", SR, {'phone': '+43 664 2206472'}),
 ("Aster's Mountainclub", "Aster's Mountainclub", 'Wagrain', 'piste', 'Hütte am Berg mit Après-Ski', 'Mountain hut with après-ski', 'Berghut met après-ski', 'https://www.snow-space.com/en/Region/Mountain-huts-apres-ski', {}),
 ('Starchen Stadl', 'Starchen Stadl', 'Wagrain', 'piste', 'Hütte am Berg mit Après-Ski-Bereich und Lounge', 'Mountain hut with après-ski area and lounge', 'Berghut met après-skiruimte en lounge', SS+'?page=4', {'phone': '+43 664 3569593'}),
 ('Kühberg Alm', 'Kühberg Alm', 'Wagrain', 'piste', 'An der Talstation Grafenberg', 'At the Grafenberg valley station', 'Bij het dalstation Grafenberg', SR, {}),
 ('Butz & Stingl', 'Butz & Stingl', 'Alpendorf', 'ort', 'Après-Ski in Alpendorf', 'Après-ski in Alpendorf', 'Après-ski in Alpendorf', 'https://www.snow-space.com/en/Region/Mountain-huts-apres-ski', {'phone': '+43 664 4555000'}),
 ('Apres-Skibar Eule', 'Eule', 'Alpendorf', 'ort', 'Après-Ski-Bar in Alpendorf', 'Après-ski bar in Alpendorf', 'Après-skibar in Alpendorf', SR, {}),
 ('Flawi Schirmbar Highport', 'Highport', 'Flachauwinkl', 'piste', 'Schirmbar an der Talstation in Flachauwinkl', 'Umbrella bar at the Flachauwinkl valley station', 'Parasolbar bij het dalstation Flachauwinkl', ZH, {'phone': '+43 6452 4000330'}),
 ('Arena Alm', 'Weltcup-Arena', 'Zauchensee', 'piste', 'Bars rund um die Weltcup-Arena', 'Bars around the World Cup arena', 'Bars rond de Weltcup-Arena', SZ, {'phone': '+43 6452 4000'}),
 ('Arlhofhütte Altenmarkt', 'Arlhofhütte', 'Altenmarkt', 'piste', 'Nahe der Talstation Altenmarkt', 'Near the Altenmarkt valley station', 'Vlak bij het dalstation Altenmarkt', SZ, {}),
 ('Unterberg Salettl', 'Unterberg Salettl', 'Radstadt', 'piste', 'Nahe der Talstation Radstadt', 'Near the Radstadt valley station', 'Vlak bij het dalstation Radstadt', SZ, {}),
]
# keine Bars (falsch einsortiert in Overture) oder nichts für eine Après-Ski-Liste
HIDE = {
 'poi.json': ['Skyspace Lech by James Turrell', 'Kräuterwerkstatt Lech', 'Haus Christaldo', 'Restaurant Bistro Casarole', 'Skyline Nightclub and Showdance', 'Piccadilly - Club', 'Schlegelkopf Restaurant - Bar'],
 'poi-flachau.json': ['RIO-Tabledance-BAR', 'Showtown Tabledanceclub Flachau', 'Filzmoos - Oberhofalm', 'Chillhouse - Absolutpark', 'Eule Apreski Alpendorf', 'Zwei Grosse Bier Bar, Wagrain', 'Rote 8-er Talstation'],
}
for pf, out, L in (('poi.json', 'apres.json', ARL), ('poi-flachau.json', 'apres-flachau.json', FL)):
    pois = json.load(open(os.path.join(D, pf)))
    v = []
    for p, n, town, g, de, en, nl, src, x in L:
        x = dict(x); near = x.pop('near', None)
        m = [o for o in pois if o.get('n') == p and (not near or abs(o['c'][0] - near[0]) + abs(o['c'][1] - near[1]) < 0.002)]
        assert len(m) == 1, (p, len(m))
        v.append({'p': p, 'c': m[0]['c'], 'n': n, 'town': town, 'g': g.split(), 't': de, 't_en': en, 't_nl': nl, 'src': src, **x})
    for h in HIDE[pf]: assert any(o.get('n') == h for o in pois), h
    json.dump({'updated': '2026-12-22', 'venues': v, 'hide': HIDE[pf]}, open(os.path.join(D, out), 'w'), ensure_ascii=False, indent=1)
    print(out, len(v))
