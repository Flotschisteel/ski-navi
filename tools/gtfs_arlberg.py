#!/usr/bin/env python3
"""Schneidet aus der österreichischen GTFS-Datei (Soll-Fahrplandaten, data.mobilitaetsverbuende.at, CC BY 4.0)
alle Bus-/Bahnfahrten rund um den Arlberg heraus und schreibt app/data/bus.json (kompakt, offline nutzbar).

Aufruf: python3 tools/gtfs_arlberg.py <gtfs.zip> [app/data/bus.json]
"""
import csv, io, json, sys, zipfile

BBOX = (10.00, 47.07, 10.36, 47.29)  # W, S, E, N (St. Anton/Lech/Zürs/Stuben/Warth/Schröcken + Zufahrt)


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
        trips.append([ridx[rid], (r.get('trip_headsign') or '').strip(), svidx[s], [[x[1], x[2]] for x in v]])

    cal = {}
    for r in rows(z, 'calendar.txt'):
        if r['service_id'] in svidx:
            days = ''.join(r[d] for d in ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'))
            cal[svidx[r['service_id']]] = {'d': days, 's': r['start_date'], 'e': r['end_date'], 'a': [], 'r': []}
    for r in rows(z, 'calendar_dates.txt'):
        if r['service_id'] in svidx:
            c = cal.setdefault(svidx[r['service_id']], {'d': '0000000', 's': '', 'e': '', 'a': [], 'r': []})
            (c['a'] if r['exception_type'] == '1' else c['r']).append(r['date'])
    srv = [cal.get(i, {'d': '0000000', 's': '', 'e': '', 'a': [], 'r': []}) for i in range(len(svidx))]

    used = sorted({s for t in trips for s, _ in t[3]})
    remap = {o: i for i, o in enumerate(used)}
    for t in trips:
        t[3] = [[remap[s], d] for s, d in t[3]]
    out = {'src': 'Soll-Fahrplandaten Österreich (GTFS), Mobilitätsverbünde Österreich, CC BY 4.0', 'built': __import__('datetime').date.today().isoformat(),
           'stops': [merged[o] for o in used], 'routes': out_routes, 'services': srv, 'trips': trips}
    json.dump(out, open(dst, 'w'), ensure_ascii=False, separators=(',', ':'))
    print('geschrieben', dst, len(used), 'Haltestellen', len(trips), 'Fahrten', len(out_routes), 'Linien')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'app/data/bus.json')
