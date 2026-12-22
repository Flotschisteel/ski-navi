# Baut app/data/<gebiet>.json aus OpenSkiMap runs.geojson + lifts.geojson
# Aufruf: python3 tools/build_data.py runs.geojson lifts.geojson [arlberg|flachau]
import json, subprocess, sys, os, datetime
area = sys.argv[3] if len(sys.argv) > 3 else 'arlberg'
here = os.path.dirname(os.path.abspath(__file__))
def extract(path):
    out = subprocess.run([sys.executable, os.path.join(here, 'extract.py'), path, area], capture_output=True, check=True).stdout
    return json.loads(out)['elements']
runs, lifts = extract(sys.argv[1]), extract(sys.argv[2])
els = runs + [dict(e, id=e['id'] + 1000000) for e in lifts]
dst = os.path.join(here, '..', 'app', 'data', area + '.json')
json.dump({'source': 'OpenSkiMap.org / © OpenStreetMap-Mitwirkende (ODbL)', 'generated': datetime.date.today().isoformat(), 'elements': els},
          open(dst, 'w'), separators=(',', ':'))
print(len(runs), 'Pisten,', len(lifts), 'Lifte ->', dst)
