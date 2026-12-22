#!/usr/bin/env python3
"""Schneidet aus der österreichischen GTFS-Datei (Soll-Fahrplandaten, data.mobilitaetsverbuende.at, CC BY 4.0)
alle Bus-/Bahnfahrten eines Gebiets (tools/areas.py) heraus und schreibt app/data/bus[-gebiet].json (kompakt, offline nutzbar).

Aufruf: python3 tools/gtfs_bus.py <gtfs.zip> [arlberg|flachau] [ziel.json]
Arlberg: Paket Vorarlberg (VMOBIL). Flachau/Zauchensee: Paket Salzburg (SVV).
"""
import csv, io, json, sys, zipfile
from areas import AREAS

AREA = sys.argv[2] if len(sys.argv) > 2 else 'arlberg'
BBOX = AREAS[AREA]['gtfs']  # W, S, E, N


def rows(z, name):
    try:
        f = z.open(name)
    except KeyError:
        return
    yield from csv.DictReader(io.TextIOWrapper(f, encoding='utf-8-sig'))


def secs(t):
    h, m, s = (int(x) for x in t.split(':'))
    return h * 3600 + m * 60 + s


def main(src, dst):
    z = zipfile.ZipFile(src)
    inbox = lambda lon, lat: BBOX[0] <= lon <= BBOX[2] and BBOX[1] <= lat <= BBOX[3]
    stops, parent = {}, {}
    for r in rows(z, 'stops.txt'):
        try:
            lon, lat = float(r['stop_lon']), float(r['stop_lat'])
        except (ValueError, KeyError):
            continue
        if inbox(lon, lat):
            stops[r['stop_id']] = (r['stop_name'].strip(), round(lon, 6), round(lat, 6))
    print('Haltestellen im Gebiet:', len(stops))
    # Haltestellen gleichen Namens zusammenlegen (Steige/Richtungen) → eine Haltestelle pro Name+Ort (≤ 150 m)
    merged, sid = [], {}
    for k, (n, lon, lat) in stops.items():
        hit = next((i for i, m in enumerate(merged) if m[0] == n and abs(m[1] - lon) < 0.002 and abs(m[2] - lat) < 0.0014), None)
        if hit is None:
            merged.append([n, lon, lat]); hit = len(merged) - 1
        sid[k] = hit

    st_by_trip = {}
    for r in rows(z, 'stop_times.txt'):
        if r['stop_id'] in sid:
            t = r.get('departure_time') or r.get('arrival_time')
            if not t:
                continue
            st_by_trip.setdefault(r['trip_id'], []).append((int(r['stop_sequence']), sid[r['stop_id']], secs(t)))
    st_by_trip = {k: sorted(v) for k, v in st_by_trip.items() if len({s for _, s, _ in v}) >= 2}
    print('Fahrten mit ≥2 Halten im Gebiet:', len(st_by_trip))

    routes, ridx = {}, {}
    for r in rows(z, 'routes.txt'):
        routes[r['route_id']] = (r.get('route_short_name') or r.get('route_long_name') or '').strip(), r.get('route_type', '3'), (r.get('route_color') or '').strip()
    trips, services, svidx, out_routes = [], {}, {}, []
    for r in rows(z, 'trips.txt'):
        v = st_by_trip.get(r['trip_id'])
        if not v:
            continue
        rid = r['route_id']
        if rid not in ridx:
            ridx[rid] = len(out_routes); out_routes.append(list(routes.get(rid, ('', '3', ''))))
        s = r['service_id']
        if s not in svidx:
            svidx[s] = len(svidx)
        shp = r.get('shape_id') or ''
        trips.append([ridx[rid], (r.get('trip_headsign') or '').strip(), svidx[s], [[x[1], x[2]] for x in v], shp])

    cal = {}
    for r in rows(z, 'calendar.txt'):
        if r['service_id'] in svidx:
            days = ''.join(r[d] for d in ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'))
            cal[svidx[r['service_id']]] = {'d': days, 's': r['start_date'], 'e': r['end_date'], 'a': [], 'r': []}
    for r in rows(z, 'calendar_dates.txt'):
        if r['service_id'] in svidx:
            c = cal.setdefault(svidx[r['service_id']], {'d': '0000000', 's': '', 'e': '', 'a': [], 'r': []})
            (c['a'] if r['exception_type'] == '1' else c['r']).append(r['date'])
    srv0 = [cal.get(i, {'d': '0000000', 's': '', 'e': '', 'a': [], 'r': []}) for i in range(len(svidx))]
    # Kompakt: je Dienst ein Tages-String ab Basisdatum ('1' = fährt)
    import datetime as dt
    P = lambda x: dt.date(int(x[:4]), int(x[4:6]), int(x[6:]))
    alld = [P(x) for c in srv0 for x in ([c['s'], c['e']] if c['s'] else []) + c['a']]
    d0, d1 = min(alld), max(alld)
    n = (d1 - d0).days + 1
    srv = []
    for c in srv0:
        bits = ['0'] * n
        if c['s']:
            a, b = P(c['s']), P(c['e'])
            for k in range(n):
                d = d0 + dt.timedelta(k)
                if a <= d <= b and c['d'][d.weekday()] == '1': bits[k] = '1'
        for x in c['a']: bits[(P(x) - d0).days] = '1'
        for x in c['r']:
            k = (P(x) - d0).days
            if 0 <= k < n: bits[k] = '0'
        srv.append(''.join(bits))
    # gleiche Liniennummer (mehrere route_ids) zusammenlegen
    uniq, umap = [], {}
    for i, r in enumerate(out_routes):
        k = r[0]
        if k not in umap: umap[k] = len(uniq); uniq.append(r)
        out_routes[i] = umap[k]
    for t in trips: t[0] = out_routes[t[0]]
    out_routes = uniq

    # Linienverlauf (shapes) nur für benutzte Formen, auf das Gebiet zugeschnitten und vereinfacht (~2 m, sonst eckige Kehren)
    need = {t[4] for t in trips if t[4]}
    pts = {}
    for r in rows(z, 'shapes.txt'):
        if r['shape_id'] in need:
            lon, lat = float(r['shape_pt_lon']), float(r['shape_pt_lat'])
            pts.setdefault(r['shape_id'], []).append((int(r['shape_pt_sequence']), lon, lat))
    def simplify(c, tol=0.00002):
        if len(c) < 3:
            return c
        keep = [0]
        def rec(i, j):
            a, b = c[i], c[j]; dx, dy = b[0] - a[0], b[1] - a[1]; L = (dx * dx + dy * dy) or 1e-12
            k, mx = -1, tol
            for m in range(i + 1, j):
                t = max(0, min(1, ((c[m][0] - a[0]) * dx + (c[m][1] - a[1]) * dy) / L))
                d = ((a[0] + t * dx - c[m][0]) ** 2 + (a[1] + t * dy - c[m][1]) ** 2) ** 0.5
                if d > mx: k, mx = m, d
            if k >= 0: rec(i, k); keep.append(k); rec(k, j)
        rec(0, len(c) - 1); keep.append(len(c) - 1)
        return [c[i] for i in sorted(set(keep))]
    shapes, shidx, same = [], {}, {}
    for sid_, v in pts.items():
        v.sort()
        c = [(round(x[1], 5), round(x[2], 5)) for x in v if BBOX[0] - 0.02 <= x[1] <= BBOX[2] + 0.02 and BBOX[1] - 0.02 <= x[2] <= BBOX[3] + 0.02]
        if len(c) >= 2:
            k = tuple(c)  # gleiche Form (mehrere shape_ids) nur einmal speichern
            if k not in same:
                same[k] = len(shapes); shapes.append([list(p) for p in simplify(c)])
            shidx[sid_] = same[k]
    for t in trips:
        t[4] = shidx.get(t[4], -1)

    used = sorted({s for t in trips for s, _ in t[3]})
    remap = {o: i for i, o in enumerate(used)}
    for t in trips:
        t[3] = [[remap[s], d] for s, d in t[3]]
    out = {'src': 'Soll-Fahrplandaten Österreich (GTFS), Mobilitätsverbünde Österreich, CC BY 4.0', 'built': __import__('datetime').date.today().isoformat(),
           'stops': [merged[o] for o in used], 'routes': out_routes, 'day0': d0.strftime('%Y%m%d'), 'services': srv, 'trips': trips, 'shapes': shapes}
    json.dump(out, open(dst, 'w'), ensure_ascii=False, separators=(',', ':'))
    print('geschrieben', dst, len(used), 'Haltestellen', len(trips), 'Fahrten', len(out_routes), 'Linien')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[3] if len(sys.argv) > 3 else f"app/data/bus{AREAS[AREA]['suffix']}.json")
