# Filtert OpenSkiMap-GeoJSON auf die Arlberg-BBox und wandelt in Overpass-ähnliches JSON.
import json, sys
S, W, N, E = 47.08, 10.03, 47.28, 10.34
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
    for coords, area in lines_of(ft['geometry']):
        n += 1
        tags = {'name': p.get('name') or '', 'ref': p.get('ref') or '', 'osa_id': p['id']}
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
        out.append({'type': 'way', 'id': n, 'tags': {k: v for k, v in tags.items() if v != ''},
                    'geometry': [{'lon': round(c[0], 6), 'lat': round(c[1], 6), 'ele': round(c[2]) if len(c) > 2 and c[2] is not None else None} for c in coords]})
json.dump({'elements': out}, sys.stdout, separators=(',', ':'))
