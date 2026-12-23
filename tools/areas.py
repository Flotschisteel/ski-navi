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

# Namen ganzer Strecken-Relationen, die OpenSkiMap jedem Teilstück voranstellt („Gernkogel 2. Sektion, …, Gernkogel - rote Abfahrt“)
ROUTE_NAMES = {'Gernkogel 2. Sektion', 'Gipfelbahn Buchau', 'Hirschkogel', 'Stegbach', 'Sonntagskogel'}


def clean_run(tags):
    """Pistennamen aufräumen, Skitouren entfernen. False = Strecke ganz weglassen (nur Skitour, keine Piste)."""
    if 'Knappensteig' in tags.get('name', ''):
        return False  # Hochkeil bei Bischofshofen: 13 km Steig ohne Lift, weit weg vom Skigebiet
    norm = lambda x: ''.join(c for c in x.lower().replace('ß', 'ss') if c.isalnum())
    parts = [x.strip() for x in tags.get('name', '').split(',') if x.strip()]
    keep = [x for x in parts if not x.startswith('Skitour')]
    if len(keep) < len(parts):
        if not keep and not tags.get('ref'):
            return False
        # „nicht präpariert“ kommt hier von der Skitour auf demselben Stück, nicht von der Piste
        if tags.get('piste:grooming') == 'backcountry':
            tags.pop('piste:grooming')
    out = []
    for x in keep:
        if norm(x) not in map(norm, out):
            out.append(x)
    if len(out) > 1:
        out = [x for x in out if x not in ROUTE_NAMES] or out[:1]
        out = [x for x in out if not any(y != x and y.startswith(x) for y in out)]
    if out:
        tags['name'] = ' / '.join(out[:2])
    else:
        tags.pop('name', None)
    return True
