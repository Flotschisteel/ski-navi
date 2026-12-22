"""Skigebiete der App: Kasten (W, S, E, N) und Dateinamen. Oberflächen-Angaben je Gebiet stehen in app/areas.js."""
AREAS = {
    'arlberg': {'bbox': (10.03, 47.08, 10.34, 47.28), 'suffix': '', 'gtfs': (10.00, 47.07, 10.36, 47.29)},
    # Flachau, Wagrain, St. Johann-Alpendorf, Flachauwinkl, Kleinarl, Zauchensee, Altenmarkt, Radstadt, Eben
    # (Großarl, Obertauern und Fageralm liegen knapp außerhalb – keine Pistenverbindung)
    'flachau': {'bbox': (13.18, 47.255, 13.50, 47.41), 'suffix': '-flachau', 'gtfs': (13.16, 47.24, 13.52, 47.43)},
}
# Lifte, deren Status in OpenStreetMap dem echten Stand hinterherhinkt: Name → (Status, Quelle)
STATUS_FIX = {
    'Monte Popolo 1': ('operating', 'montepopolo.at: Eröffnung 19.12.2026'),
}
NOT_BUILT = {'proposed', 'planned', 'construction', 'disused', 'abandoned'}

NAME_FIX = {'Busverbindung': 'Pendelbus Highliner – Sunshine Shuttle'}  # Flachauwinkl, quer über das Tal
