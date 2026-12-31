"""Lawinengelände eines Gebiets für „Gefahr pro Hang“ (app/terrain.js). Nach tools/dem.py laufen lassen (gleiches Raster).
Aufruf: python3 tools/hang.py app/data/terrain<suffix> [app/data/hang<suffix>]      (braucht numpy, numba, scipy, pillow)

hang.png    R = maßgebliche Neigung: 85. Perzentil im Umkreis 40 m ohne Gegenhang (MSA40 nach SLABS, Schmudlach u. a. ISSW 2024), aus z14 (~6,5 m)
            G = Ausrichtung in 64 Schritten * 4 (0 = Nord, im Uhrzeigersinn), Mittel der steilen Flächen (> 25°) im selben Umkreis
hang-auslauf.png (halbe Auflösung)  B = Winkel zum oberen Rand des Anrissgebiets darüber (Fahrböschung, 0 = kein Auslauf)
            Hat das Gebiet hang-schutz.png (tools/schutz.py, vorher laufen lassen), ist die Bremswirkung des Waldes schon im Winkel; aus dichtem Wald und Verbauungen startet nichts
            R, G = Versatz (+128 Zellen) zur steilsten Stelle dieses Anrissgebiets; dessen Gefahr entscheidet in der App
hang-fein.png     (volle Auflösung, ~13 m)  Höhe in 1/4 m = R * 256 + G, nur für die Auslauf-Simulation (wird erst beim Antippen geladen)
"""
import io, json, math, os, sys, urllib.request, concurrent.futures as cf
import numpy as np
from numba import njit, prange
from PIL import Image
from scipy.ndimage import gaussian_filter

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else src.replace('terrain', 'hang')
meta = json.load(open(src + '.json'))
w, h, res13 = meta['w'], meta['h'], meta['res']
Z = 14
N = 2 ** Z
lon, lat = meta['corners'][0]
# linke obere Ecke in z13-Pixeln ist ganzzahlig → in z14 genau das Doppelte
x0 = round((lon + 180) / 360 * N * 256)
y0 = round((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * N * 256)
PAD = 16
X0, Y0, W2, H2 = x0 - PAD, y0 - PAD, 2 * w + 2 * PAD, 2 * h + 2 * PAD


def tile(a):
    x, y = a
    for _ in range(4):
        try:
            u = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png'
            return a, np.array(Image.open(io.BytesIO(urllib.request.urlopen(u, timeout=30).read())).convert('RGB')).astype(np.float32)
        except Exception as e:
            err = e
    raise err


xs, ys = range(X0 // 256, (X0 + W2 - 1) // 256 + 1), range(Y0 // 256, (Y0 + H2 - 1) // 256 + 1)
D = np.zeros((len(ys) * 256, len(xs) * 256), np.float32)
with cf.ThreadPoolExecutor(12) as ex:
    for (x, y), t in ex.map(tile, [(x, y) for x in xs for y in ys]):
        D[(y - ys[0]) * 256:(y - ys[0] + 1) * 256, (x - xs[0]) * 256:(x - xs[0] + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
D = D[Y0 - ys[0] * 256:, X0 - xs[0] * 256:][:H2, :W2]
res = res13 / 2
gy, gx = np.gradient(gaussian_filter(D, 0.7), res)  # leichte Glättung: das Ausgangsmodell hat ~10 m
S = np.degrees(np.arctan(np.hypot(gx, gy))).astype(np.float32)


@njit(parallel=True)
def relevant(S, gx, gy, w, h, pad, r):
    R = int(math.ceil(r))
    off = [(dy, dx) for dy in range(-R, R + 1) for dx in range(-R, R + 1) if dx * dx + dy * dy <= r * r]
    o = np.zeros((h, w, 2), np.uint8)
    for y in prange(h):
        hist = np.zeros(91, np.int32)
        for x in range(w):
            cy, cx = 2 * y + pad, 2 * x + pad
            hist[:] = 0
            n = 0; vx = 0.0; vy = 0.0; ax = 0.0; ay = 0.0
            for dy, dx in off:
                yy, xx = cy + dy, cx + dx
                if yy < 0 or xx < 0 or yy >= S.shape[0] or xx >= S.shape[1]:
                    continue
                s = S[yy, xx]
                if S[cy, cx] > 10 and s > 10 and gx[yy, xx] * gx[cy, cx] + gy[yy, xx] * gy[cy, cx] < 0:
                    continue  # Gegenhang (anderer Hang hinter Grat oder Rinne) zählt nicht mit
                hist[min(90, int(s + 0.5))] += 1
                n += 1
                g = math.hypot(gx[yy, xx], gy[yy, xx]) + 1e-9
                ax -= gx[yy, xx]; ay += gy[yy, xx]
                if s > 25:
                    vx -= gx[yy, xx] / g; vy += gy[yy, xx] / g
            k = 90; c = 0
            while k > 0:
                c += hist[k]
                if c > 0.15 * n:
                    break
                k -= 1
            if vx == 0 and vy == 0:
                vx, vy = ax, ay
            a = math.degrees(math.atan2(vx, vy)) % 360
            o[y, x, 0] = k
            o[y, x, 1] = (int(round(a / 5.625)) % 64) * 4
    return o


o = relevant(S, gx.astype(np.float32), gy.astype(np.float32), w, h, PAD, 40 / res)
Image.fromarray(np.dstack([o, np.zeros((h, w), np.uint8)])).save(out + '.png', optimize=True)

# ---------- Auslauf ----------
hw, hh, rh = w // 2, h // 2, res13 * 2
core = gaussian_filter(D, 1.5)[PAD:PAD + 4 * hh, PAD:PAD + 4 * hw]
E = core.reshape(hh, 4, hw, 4).mean((1, 3)).astype(np.float64)
M = o[:2 * hh, :2 * hw, 0].reshape(hh, 2, hw, 2).max((1, 3)).astype(np.int32)
Ef = gaussian_filter(D, 1.0)[PAD:PAD + 2 * h, PAD:PAD + 2 * w].reshape(h, 2, w, 2).mean((1, 3))
He = np.clip((Ef * 4).round(), 0, 65535).astype(np.uint16)
Image.fromarray(np.dstack([(He >> 8).astype(np.uint8), (He & 255).astype(np.uint8), np.zeros((h, w), np.uint8)])).save(out + '-fein.png', optimize=True)
TAN_MIN = math.tan(math.radians(22))  # flachste Fahrböschung, die die App je braucht (sehr große Lawinen)


# Wald wie in Flow-Py (D'Amboise u. a.; AvaFrame com4FlowPy, Modul forestFriction): 10° mehr Reibung für langsame Lawinen, abnehmend auf 2° bei 30 m/s (= 46 m Energiehöhe).
# Wirkung 0 bis 20 % Kronendeckung, voll ab 60 % (eigene Annahme um die Grenze 50 % „dichter Wald“); gleiche Zahlen in app/terrain.js
if os.path.exists(out + '-schutz.png'):
    P = np.array(Image.open(out + '-schutz.png').convert('RGB'))
    FOR = np.clip((P[..., 0] - 20.0) / 40, 0, 1); SAFE = (P[..., 1] >= 50) | (P[..., 2] >= 50)
else:
    FOR = np.zeros((hh, hw)); SAFE = np.zeros((hh, hw), bool)


@njit
def runout(E, M, FOR, SAFE, order, rh, tmin):
    H, W = E.shape
    head = np.full((H, W), -1e9)      # Energielinie: bis zu welcher Höhe kommt die Lawine hier noch
    top = np.zeros((H, W)); path = np.zeros((H, W))
    sy = np.zeros((H, W), np.int32); sx = np.zeros((H, W), np.int32)
    ang = np.zeros((H, W), np.uint8)
    loss = np.zeros((H, W)); a0 = math.atan(tmin)  # Höhe, die der Wald zusätzlich gekostet hat
    for i in order:
        y, x = i // W, i % W
        z = E[y, x]
        rel = 30 <= M[y, x] <= 60 and not SAFE[y, x]
        if head[y, x] < z:
            if not rel:
                continue
            head[y, x] = z; top[y, x] = z; path[y, x] = 0; loss[y, x] = 0; sy[y, x] = y; sx[y, x] = x
        elif path[y, x] > 0:
            ang[y, x] = min(90, int(math.degrees(math.atan(max(0.0, top[y, x] - z - loss[y, x]) / path[y, x])) + 0.5))
            if rel and M[y, x] > M[sy[y, x], sx[y, x]]:
                sy[y, x] = y; sx[y, x] = x
        best = 0.0
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                yy, xx = y + dy, x + dx
                if (dy or dx) and 0 <= yy < H and 0 <= xx < W:
                    best = max(best, (z - E[yy, xx]) / math.hypot(dy, dx))
        if best <= 0:
            continue
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                yy, xx = y + dy, x + dx
                if not (dy or dx) or not (0 <= yy < H and 0 <= xx < W):
                    continue
                d = math.hypot(dy, dx)
                if (z - E[yy, xx]) / d < 0.72 * best:
                    continue
                L = d * rh * 0.95     # Zickzack des Rasters macht Wege etwas zu lang
                f = FOR[yy, xx]
                add = 0.0 if f <= 0 else (math.tan(a0 + math.radians(f * max(2.0, 10 - 8 * (head[y, x] - z) / 45.9))) - tmin) * L
                e = head[y, x] - tmin * L - add
                if e > E[yy, xx] and e > head[yy, xx]:
                    head[yy, xx] = e; top[yy, xx] = top[y, x]; path[yy, xx] = path[y, x] + L; loss[yy, xx] = loss[y, x] + add
                    sy[yy, xx] = sy[y, x]; sx[yy, xx] = sx[y, x]
    r = np.zeros((H, W, 3), np.uint8)
    for y in range(H):
        for x in range(W):
            if ang[y, x]:
                dx, dy = sx[y, x] - x, sy[y, x] - y
                if abs(dx) < 128 and abs(dy) < 128:
                    r[y, x, 0] = dx + 128; r[y, x, 1] = dy + 128; r[y, x, 2] = ang[y, x]
    return r


a = runout(E, M, FOR, SAFE, np.argsort(-E, axis=None), rh, TAN_MIN)
Image.fromarray(a).save(out + '-auslauf.png', optimize=True)
m = o[..., 0]
print(out, m.shape, 'Neigung ≥30°: %.0f %%, ≥35°: %.0f %%, ≥40°: %.0f %%' % tuple((m >= t).mean() * 100 for t in (30, 35, 40)),
      '| Auslauf außerhalb Steilhang: %.0f %%' % (((a[..., 2] > 0) & (M < 30)).mean() * 100))
t = np.array(Image.open(src + '.png').convert('RGB'))
print('alt (z13, Einzelpunkt) ≥30°: %.0f %%, ≥35°: %.0f %%, ≥40°: %.0f %%' % tuple((t[..., 0] >= k).mean() * 100 for k in (30, 35, 40)))
