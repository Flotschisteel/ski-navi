"""Wald und Lawinenverbauung für „Gefahr pro Hang“. Nach tools/dem.py und VOR tools/hang.py laufen lassen (gleiches Raster, halbe Auflösung wie hang-auslauf.png).
Aufruf: python3 tools/schutz.py arlberg|flachau      (braucht numpy, scipy, pillow, rasterio, pyarrow)

hang<suffix>-schutz.png  R = Kronendeckung der Zelle in % (Bäume ab 5 m Höhe; Sträucher wie Grünerlen zählen nicht, sie liegen im Winter unter dem Schnee)
                         G = Kronendeckung für den Anriss in %: kleinerer Wert aus Zelle und 3x3-Umgebung, damit Lücken und Waldränder nicht als geschützt gelten
                         B = Anteil der Zelle in % mit Stützverbauung im Anrissgebiet (Schneebrücken, -netze)
Quellen: Baumhöhen 1 m (CHMv2, Aufnahmen meist 2015–2019): Meta und World Resources Institute (CC BY 4.0), Bilder © Vantor. Verbauungen: OpenStreetMap (ODbL) über Overture Maps.
"""
import concurrent.futures as cf, json, math, os, struct, sys
import numpy as np, rasterio
import pyarrow.dataset as ds, pyarrow.fs as fs
from PIL import Image, ImageDraw
from rasterio.windows import Window
from scipy.ndimage import distance_transform_edt, uniform_filter
from areas import AREAS

AREA = sys.argv[1]; SUF = AREAS[AREA]['suffix']
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'data')
meta = json.load(open(f'{DATA}/terrain{SUF}.json')); hw, hh = meta['w'] // 2, meta['h'] // 2
(W, N), (E, S) = meta['corners'][0], meta['corners'][2]
merc = lambda lon, lat: ((lon + 180) / 360, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2)
F = 32                                   # Baumhöhen-Punkte je Zelle (Zoom 17 zu Zoom 12, Kacheln liegen genau auf dem Geländeraster)
ox, oy = (round(v * 2 ** 17 * 256) for v in merc(W, N))
T = 32768                                # eine Baumhöhen-Kachel = Zoom 10 mit 32768 Punkten


def qk(x, y):
    return ''.join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(9, -1, -1))


# ---------- Wald ----------
def block(a):
    """Kronendeckung für einen Block von Zellen (x0, y0, nx, ny), der ganz in einer Kachel liegt"""
    tx, ty, px, py, w, h = a
    with rasterio.open(f'/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/{qk(tx, ty)}.tif') as d:
        return a, (d.read(1, window=Window(px, py, w, h)) >= 5)


tall = np.zeros((hh * F, hw * F), bool)
jobs, B = [], 2048
for y in range(oy // B * B, oy + hh * F, B):
    for x in range(ox // B * B, ox + hw * F, B):
        jobs.append((x // T, y // T, x % T, y % T, B, B))
with cf.ThreadPoolExecutor(16) as ex:
    for (tx, ty, px, py, w, h), t in ex.map(block, jobs):
        x, y = tx * T + px - ox, ty * T + py - oy
        x0, y0, x1, y1 = max(0, x), max(0, y), min(hw * F, x + w), min(hh * F, y + h)
        if x1 > x0 and y1 > y0:
            tall[y0:y1, x0:x1] = t[y0 - y:y1 - y, x0 - x:x1 - x]
cover = tall.reshape(hh, F, hw, F).mean((1, 3)) * 100
ele = np.array(Image.open(f'{DATA}/terrain{SUF}.png').convert('RGB'))[:2 * hh:2, :2 * hw:2, 2].astype(int) * 20
cover[ele > 2100] = 0                    # über der Baumgrenze: Schatten und Felsen, keine Bäume
rel = np.minimum(cover, uniform_filter(cover, 3, mode='nearest'))

# ---------- Verbauungen ----------
s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
last = sorted(x.path for x in s3.get_file_info(fs.FileSelector('overturemaps-us-west-2/release/')))[-1]
b = lambda k: ds.field('bbox', k)
rows = ds.dataset(f'{last}/theme=base/type=infrastructure/', filesystem=s3, format='parquet').to_table(
    columns=['source_tags', 'geometry'], filter=(b('xmin') < E) & (b('xmax') > W) & (b('ymin') < N) & (b('ymax') > S)).to_pylist()


def barrier(t):
    # Schneezäune (snow_fence) lenken nur den Wind, Dämme und Galerien schützen das Tal: beide verhindern keinen Anriss
    if 'snow_fence' in t.values():
        return False
    if t.get('man_made') == 'avalanche_protection' or t.get('barrier') == 'avalanche_protection':
        return t.get('avalanche_protection', 'snow_bridge') in ('snow_bridge', 'snow_net', 'snow_rake')
    return any(k in ('fence', 'fence_type', 'fence:function', 'fence_function') and v in ('avalanche', 'avalance') for k, v in t.items())


U = 8                                    # Zeichenraster: 8 Punkte je Zelle (~3,3 m)
im = Image.new('1', (hw * U, hh * U)); dr = ImageDraw.Draw(im); n = 0
m0, m1 = merc(W, N), merc(E, S)
for r in rows:
    g = r['geometry']
    if not barrier(dict(r['source_tags'] or [])) or struct.unpack('<BI', g[:5]) != (1, 2):
        continue
    k = struct.unpack('<I', g[5:9])[0]; p = struct.unpack(f'<{2 * k}d', g[9:9 + 16 * k])
    L = [merc(p[i], p[i + 1]) for i in range(0, 2 * k, 2)]
    dr.line([((x - m0[0]) / (m1[0] - m0[0]) * meta['w'] / 2 * U, (y - m0[1]) / (m1[1] - m0[1]) * meta['h'] / 2 * U) for x, y in L], fill=1); n += 1
step = meta['res'] * 2 / U
wide = distance_transform_edt(~np.array(im)) * step <= 20      # Reihen stehen meist 15–35 m auseinander: Lücken dazwischen schließen …
zone = distance_transform_edt(wide) * step > 10                # … und außen herum nur rund 10 m gelten lassen
prot = zone.reshape(hh, U, hw, U).mean((1, 3)) * 100

out = f'{DATA}/hang{SUF}-schutz.png'
Image.fromarray(np.dstack([cover, rel, prot]).round().astype(np.uint8)).save(out, optimize=True)
st = np.array(Image.open(f'{DATA}/hang{SUF}.png').convert('RGB'))[:2 * hh, :2 * hw, 0].reshape(hh, 2, hw, 2).max((1, 3)) >= 30
print(out, os.path.getsize(out), 'Byte | Verbauungen:', n, '| Wald ≥50 %%: %.0f %% der Fläche, %.0f %% der Hänge ab 30° | verbaut: %.0f ha' % (
    (cover >= 50).mean() * 100, (rel >= 50)[st].mean() * 100, (prot >= 50).sum() * (meta['res'] * 2) ** 2 / 1e4))
