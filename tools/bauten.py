"""Lawinenverbauungen, Schneezäune, Schutzdämme und Felskanten zum Einzeichnen in die Karte (app/bauten.js).
Aufruf: python3 tools/bauten.py arlberg|flachau      (braucht numpy, pyarrow)

data/bauten<suffix>.json  {"stand": Overture-Ausgabe, "l": [[Art, Länge, Breite, dLänge, dBreite, …], …]} in 1e-5 Grad (~1 m), ab dem 2. Punkt als Differenz
Art: 0 = Stützwerk (Schneebrücken, -netze), 1 = Schneezaun, 2 = Damm oder Mauer gegen Lawinen, 3 = Felskante (tiefe Seite in Zeichenrichtung rechts)
Quelle: OpenStreetMap (ODbL) über Overture Maps. Nur was dort eingetragen ist: Lücken sind normal.
"""
import json, os, struct, sys
import pyarrow.dataset as ds, pyarrow.fs as fs
from areas import AREAS

AREA = sys.argv[1]; SUF = AREAS[AREA]['suffix']; W, S, E, N = AREAS[AREA]['bbox']
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'data', f'bauten{SUF}.json')


def kind(t):
    v = set(t.values())
    if t.get('natural') == 'cliff' and t.get('cliff') != 'no':
        return 3
    if 'snow_fence' in v:
        return 1
    aval = any('avalanche' in x for k, x in t.items() if k in ('man_made', 'barrier')) or any(
        k in ('fence', 'fence_type', 'fence:function', 'fence_function') and x in ('avalanche', 'avalance') for k, x in t.items())
    if t.get('barrier') in ('wall', 'retaining_wall') and (aval or 'lawin' in t.get('description', '').lower()) or t.get('avalanche_protection') in ('dam', 'wall', 'deflecting_dam'):
        return 2
    return 0 if aval else None


def lines(g):
    """Linien und Außenringe aus WKB"""
    o, ty = 5, struct.unpack('<BI', g[:5])
    if ty[0] != 1 or ty[1] not in (2, 3):
        return
    if ty[1] == 3:
        o = 9                            # Anzahl Ringe überspringen, der erste ist der Außenring
    n = struct.unpack('<I', g[o:o + 4])[0]; p = struct.unpack(f'<{2 * n}d', g[o + 4:o + 4 + 16 * n])
    yield [(round(p[i] * 1e5), round(p[i + 1] * 1e5)) for i in range(0, 2 * n, 2)]


s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
last = sorted(x.path for x in s3.get_file_info(fs.FileSelector('overturemaps-us-west-2/release/')))[-1]
b = lambda k: ds.field('bbox', k)
out, cnt = [], [0] * 4
for theme in ('infrastructure', 'land'):
    for r in ds.dataset(f'{last}/theme=base/type={theme}/', filesystem=s3, format='parquet').to_table(
            columns=['source_tags', 'geometry'], filter=(b('xmin') < E) & (b('xmax') > W) & (b('ymin') < N) & (b('ymax') > S)).to_pylist():
        k = kind(dict(r['source_tags'] or []))
        if k is None:
            continue
        for L in lines(r['geometry']):
            L = [q for i, q in enumerate(L) if not i or q != L[i - 1]]
            if len(L) < 2:
                continue
            out.append([k, *L[0], *(d for i in range(1, len(L)) for d in (L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]))]); cnt[k] += 1
out.sort()
json.dump({'stand': last.split('/')[-1], 'l': out}, open(OUT, 'w'), separators=(',', ':'))
print(OUT, os.path.getsize(OUT), 'Byte | Stützwerke, Schneezäune, Dämme/Mauern, Felskanten:', cnt)
