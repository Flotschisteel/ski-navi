# Filtert OpenSkiMap-GeoJSON auf ein Gebiet (tools/areas.py) und wandelt in Overpass-ähnliches JSON.
# Aufruf: python3 tools/extract.py datei.geojson [gebiet]
import json, sys
from areas import AREAS, NAME_FIX, NOT_BUILT, STATUS_FIX, clean_run
AREA = sys.argv[2] if len(sys.argv) > 2 else 'arlberg'
W, S, E, N = AREAS[AREA]['bbox']
def inside(coords):
    def walk(c):
        if isinstance(c[0], (int, float)):
            yield c
        else:
            for x in c: yield from walk(x)
    return any(W <= p[0] <= E and S <= p[1] <= N for p in walk(coords))
def feats(path):
    with open(path) as f:
        for line in f:
            line = line.strip().rstrip(',')
            if not line.startswith('{"geometry"') and not line.startswith('{"type": "Feature"') and '"geometry"' not in line[:40]:
                continue
            if '"Austria"' not in line: continue
            try: yield json.loads(line)
            except Exception: continue
out = []
def lines_of(geom):
    t = geom['type']; c = geom['coordinates']
    if t == 'LineString': return [(c, False)]
    if t == 'MultiLineString': return [(x, False) for x in c]
    if t == 'Polygon': return [(c[0], True)]
    if t == 'MultiPolygon': return [(p[0], True) for p in c]
    return []
n = 0
for ft in feats(sys.argv[1]):
    p = ft['properties']
    if not inside(ft['geometry']['coordinates']): continue
    if p.get('name') in STATUS_FIX: p['status'] = STATUS_FIX[p['name']][0]
    if p.get('status') in NOT_BUILT: continue  # nur geplante / nicht mehr vorhandene Lifte und Pisten nie anbieten
    for coords, area in lines_of(ft['geometry']):
        n += 1
        tags = {'name': p.get('name') or '', 'ref': p.get('ref') or '', 'osa_id': p['id']}
        # „51, 51b, 50, 50a, 30“ (mehrere Pisten auf einem Stück): höchstens zwei Nummern, sonst unlesbar
        if tags['ref'].count(',') > 1: tags['ref'] = ','.join(x.strip() for x in tags['ref'].split(',')[:2])
        tags['name'] = NAME_FIX.get(tags['name'], tags['name'])
        if p.get('liftType') and tags['name'][:1].islower(): tags['name'] = tags['name'][0].upper() + tags['name'][1:]
        if p.get('liftType'):
            tags['aerialway'] = p['liftType']
            if p.get('duration'): tags['duration'] = 'PT%dS' % round(float(p['duration']))  # OpenSkiMap: Sekunden
            if p.get('status'): tags['status'] = p['status']
        else:
            uses = p.get('uses') or []
            pt = 'downhill' if 'downhill' in uses else ('connection' if 'connection' in uses else (uses[0] if uses else ''))
            if pt not in ('downhill', 'connection'): continue
            tags['piste:type'] = pt
            if p.get('difficulty'): tags['piste:difficulty'] = p['difficulty']
            if p.get('grooming'): tags['piste:grooming'] = p['grooming']
            if area: tags['area'] = 'yes'
            if p.get('oneway') is False: tags['piste:oneway'] = 'no'
            if AREA != 'arlberg' and not clean_run(tags): continue
        out.append({'type': 'way', 'id': n, 'tags': {k: v for k, v in tags.items() if v != ''},
                    'geometry': [{'lon': round(c[0], 6), 'lat': round(c[1], 6), 'ele': round(c[2]) if len(c) > 2 and c[2] is not None else None} for c in coords]})
json.dump({'elements': out}, sys.stdout, separators=(',', ':'))
