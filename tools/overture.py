#!/usr/bin/env python3
"""Baut app/data/poi-<gebiet>.json aus Overture Maps (Orte: CDLA-Permissive-2.0; Parkplätze/WCs: OpenStreetMap, ODbL).

Aufruf: python3 tools/overture.py flachau      (braucht: pip install pyarrow numpy pillow; vorher build_data.py + dem.py)
Der Arlberg hat eine eigene, von Hand gepflegte poi.json – dieses Skript überschreibt sie nicht.
"""
import concurrent.futures as cf, json, math, os, re, sys, unicodedata
import numpy as np
from PIL import Image
from areas import AREAS

AREA = sys.argv[1]
if AREA == 'arlberg': sys.exit('poi.json (Arlberg) ist von Hand gepflegt und wird hier nicht überschrieben')
W, S, E, N = AREAS[AREA]['bbox']
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'data')
SUF = AREAS[AREA]['suffix']


def fetch(theme, typ):
    import pyarrow.dataset as ds, pyarrow.fs as fs
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
    rel = sorted(x.path for x in s3.get_file_info(fs.FileSelector('overturemaps-us-west-2/release/')))[-1]
    d = ds.dataset(f'{rel}/theme={theme}/type={typ}/', filesystem=s3, format='parquet')
    b = lambda k: ds.field('bbox', k)
    f = (b('xmin') < E) & (b('xmax') > W) & (b('ymin') < N) & (b('ymax') > S)
    cols = [c for c in ('names', 'basic_category', 'confidence', 'websites', 'phones', 'addresses', 'operating_status', 'class', 'source_tags', 'bbox') if c in d.schema.names]
    out = []
    for r in d.to_table(columns=cols, filter=f).to_pylist():
        x = r.pop('bbox'); r['c'] = [round((x['xmin'] + x['xmax']) / 2, 5), round((x['ymin'] + x['ymax']) / 2, 5)]
        if W <= r['c'][0] <= E and S <= r['c'][1] <= N: out.append(r)
    return out


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111320 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 111320)


# ---------- Gelände + Lifte/Pisten ----------
meta = json.load(open(f'{DATA}/terrain{SUF}.json')); px = np.array(Image.open(f'{DATA}/terrain{SUF}.png').convert('RGB'))
merc = lambda c: ((c[0] + 180) / 360, (1 - math.asinh(math.tan(math.radians(c[1]))) / math.pi) / 2)
m0, m1 = merc(meta['corners'][0]), merc(meta['corners'][2])
def dem(c):
    m = merc(c); x = int((m[0] - m0[0]) / (m1[0] - m0[0]) * meta['w']); y = int((m[1] - m0[1]) / (m1[1] - m0[1]) * meta['h'])
    return int(px[min(max(y, 0), meta['h'] - 1), min(max(x, 0), meta['w'] - 1), 2]) * 20
ski = json.load(open(f'{DATA}/{AREA}.json'))['elements']
valley, ends, net = [], [], []
for e in ski:
    g = [[p['lon'], p['lat']] for p in e['geometry']]
    net += g
    if 'aerialway' in e['tags']:
        a, b = g[0], g[-1]; ends += [a, b]; valley.append(a if dem(a) <= dem(b) else b)
net = np.array(net); K = math.cos(math.radians((S + N) / 2)) * 111320
near_net = lambda c: float(np.hypot((net[:, 0] - c[0]) * K, (net[:, 1] - c[1]) * 111320).min())

# ---------- Kategorien ----------
CAT = {'restaurant': 'restaurant', 'casual_eatery': 'restaurant', 'fast_food_restaurant': 'fast_food', 'cafe': 'cafe', 'coffee_shop': 'cafe', 'bar': 'bar', 'lounge': 'bar', 'dance_club': 'bar',
       'sporting_goods_store': 'sports', 'recreational_equipment_rental': 'sports', 'bank_or_credit_union': 'bank', 'christian_place_of_worship': 'church'}
CAT.update(dict.fromkeys(['hotel', 'inn', 'private_lodging', 'lodging', 'apartment', 'condominium', 'bed_and_breakfast'], 'flat'))
CAT.update(dict.fromkeys(['pharmacy_and_drug_store', 'health_care', 'dental_clinic', 'primary_care_or_general_clinic', 'emergency_or_urgent_care_facility', 'outpatient_care_facility'], 'health'))
CAT.update(dict.fromkeys(['food_and_beverage_store', 'fashion_and_apparel_store', 'specialty_store', 'department_store', 'discount_store', 'shopping_mall', 'books_music_and_video_store', 'flowers_and_gifts_store', 'toys_and_games_store', 'kiosk', 'electronics_store'], 'shop'))
CAT.update(dict.fromkeys(['museum', 'swimming_pool', 'train_station', 'library', 'gas_station', 'fueling_station', 'campground', 'police_station', 'fire_station', 'government_office', 'cultural_center', 'amusement_park'], 'other'))
CITY = {'grossarl': 'Großarl', 'altenmarkt': 'Altenmarkt', 'sankt johann im pongau': 'St. Johann im Pongau', 'st johann im pongau': 'St. Johann im Pongau'}
norm = lambda s: re.sub(r'[^a-z0-9]+', ' ', ''.join(ch for ch in unicodedata.normalize('NFD', s.lower().replace('ß', 'ss')) if not unicodedata.combining(ch))).strip()
STOP = {'gmbh', 'og', 'kg', 'co', 'hotel', 'gasthof', 'gasthaus', 'restaurant', 'cafe', 'bar', 'pension', 'haus', 'appartements', 'appartement', 'apartments', 'ferienwohnung', 'ferienwohnungen', 'der', 'die', 'das', 'und', 'im', 'in', 'am', 'pongau', 'salzburg', 'austria',
        'flachau', 'flachauwinkl', 'zauchensee', 'altenmarkt', 'wagrain', 'kleinarl', 'radstadt', 'eben', 'st', 'johann', 'familie', 'ski', 'sport'}
core = lambda n: ' '.join(w for w in norm(n).split() if w not in STOP) or norm(n)


def cat_of(r, n):
    k = CAT.get(r['basic_category'])
    if re.search(r'(ski|snowboard)-?\s?(schule|school)|skikindergarten', n, re.I): return 'ski_school'
    if re.search(r'skiverleih|ski ?rent|skiservice|rent a ski', n, re.I): return 'sports'
    if k in ('flat', None) and re.search(r'\bhotel|hotel\b|gasthof|\blodge\b', n, re.I) and r['basic_category'] in ('hotel', 'inn', 'lodging', 'resort'): return 'hotel'
    if k is None and r['basic_category'] in ('resort', 'mountain', 'sports_and_recreation') and re.search(r'alm\b|hütte\b', n, re.I): return 'restaurant'
    return k


GASTRO = ('restaurant', 'cafe', 'bar', 'fast_food')
def tidy(out):
    # Gleiches Lokal mehrfach (z. B. Hütte am Berg + Firmenadresse im Tal): die Hütte behalten, sonst den sichersten Eintrag
    best = {}
    for o in out:
        if o['k'] in GASTRO:
            o.setdefault('_c', core(o['n'])); b = best.get(o['_c'])
            if b is None or (o.get('h') and not b.get('h')): best[o['_c']] = o
    res = [o for o in out if o['k'] not in GASTRO or best[o['_c']] is o]
    # reine Adressen ohne Namen („Radstadt, Tauernstr. 27“) sind keine Orte; Anhängsel hinter dem Namen weg
    res = [o for o in res if not re.search(r',\s\S*(str\.|strasse|straße)\s\d+$', o['n'], re.I)]
    for o in res: o['n'] = re.sub(r'\s\|\s.*$|\s*-\s*\(\s*AT-[\d-]+\s*\)|\s-\s(Günther Felber|Selma Klieber|Güllü Karaaslan|Helmut Pirnbacher|Urban Schneider)$|, Wagrain$', '', o['n'])
    for o in res: o['n'] = re.sub(r'\s+(GmbH|OG|KG|e\. ?U\.?)\b.*$', '', o['n'], flags=re.I).replace(' ́', '’')
    return res


def main():
    with cf.ThreadPoolExecutor(2) as ex:
        places, infra = ex.map(lambda a: fetch(*a), [('places', 'place'), ('base', 'infrastructure')])
    lifts = {norm(e['tags']['name']) for e in ski if 'aerialway' in e['tags'] and e['tags'].get('name')}
    out = []
    for r in sorted(places, key=lambda r: -(r['confidence'] or 0)):
        n = ((r.get('names') or {}).get('primary') or '').strip()
        if not n or r.get('operating_status') in ('permanently_closed', 'closed', 'temporarily_closed'): continue
        k = cat_of(r, n)
        if not k or (r['confidence'] or 0) < (0.6 if k in ('flat', 'other', 'shop') else 0.5): continue
        if norm(n) in lifts or re.search(r'\b(bahn|lift)$', n, re.I): continue
        cn = core(n)
        # Doppelte Einträge: gleicher Kern-Name im Umkreis (Hotels stehen oft auch als „Appartements …“ drin)
        if any(dist(o['c'], r['c']) < 600 and (o['_c'] == cn or (len(cn) > 5 and dist(o['c'], r['c']) < 150 and (cn in o['_c'] or o['_c'] in cn))) for o in out): continue
        o = {'k': k, 'n': n, 'c': r['c'], 's': 'o', '_c': cn}
        city = ((r.get('addresses') or [{}])[0] or {}).get('locality')
        if city: o['addr:city'] = CITY.get(norm(city), city.title() if city.isupper() else city)
        web = [w for w in r.get('websites') or [] if 'facebook.' not in w]
        if web: o['website'] = web[0]
        if r.get('phones'): o['phone'] = r['phones'][0]
        o['dem'] = dem(r['c'])
        # Pistenhütte = Gastro > 150 m über der tiefsten Talstation im 2,5-km-Umkreis und ≤ 400 m an Piste/Lift
        if k in ('restaurant', 'cafe', 'bar', 'fast_food'):
            lo = [dem(v) for v in valley if dist(v, r['c']) < 2500]
            if lo and o['dem'] > min(lo) + 150 and near_net(r['c']) <= 400: o['h'] = 1
        out.append(o)
    # Pistenorte und Parkplätze an den Liften, WCs: aus OpenStreetMap
    for r in infra:
        t = dict(r.get('source_tags') or []); n = ((r.get('names') or {}).get('primary') or '').strip()
        if r['class'] == 'toilets' and t.get('access') not in ('private', 'no'):
            out.append({'k': 'toilets', 'n': n, 'c': r['c'], 'dem': dem(r['c'])})
        elif r['class'] == 'parking' and t.get('access') not in ('private', 'no', 'permit'):
            if min(dist(v, r['c']) for v in valley) > (900 if n else 350): continue
            if any(o['k'] == 'parking' and dist(o['c'], r['c']) < 60 for o in out): continue
            out.append({'k': 'parking', 'n': n, 'c': r['c'], 'dem': dem(r['c'])})
    out = tidy(out)
    for o in out: o.pop('_c', None)
    json.dump(out, open(f'{DATA}/poi{SUF}.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    import collections
    print(len(out), collections.Counter(o['k'] for o in out), 'Hütten:', [o['n'] for o in out if o.get('h')])


if __name__ == '__main__':
    main()
