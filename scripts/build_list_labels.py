#!/usr/bin/env python3
"""Build data/hotspot_list.json: a readable, data-derived label per hotspot / unworked cell for the hotspot LIST panel.
Labels come only from names present in the data (no invented place names):
  1. stream name stored on the hotspot cell (hotspots.geojson 'stream')
  2. nearest NAMED mapped watercourse within 3 km: creeks.geojson (order >= 3, private-app bundle) + GSQ hydro order-2 lines
     cached by build_transport.py in /workspace/geofossick/build-transport/o2_*.json
  3. named recorded occurrence cited in the cell's own indicators (MinOcc ... NAME ...) within 1 km
  4. nearest NAMED MinOcc occurrence within 3 km (minocc_local.geojson), shown as 'near <name>'
  5. geology unit named in the cell's indicators/chain ('unit' fallback)
  6. cell id (last resort)
Usage: python3 scripts/build_list_labels.py <site dir>"""
import json, glob, math, os, re, sys, collections
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree
PUB = sys.argv[1] if len(sys.argv) > 1 else '.'
PRIV = '/workspace/fossick-private-app/app/data'
CACHE = '/workspace/geofossick/build-transport/'
kx = 111320 * math.cos(math.radians(-26.5)); ky = 110900
xy = lambda lon, lat: (lon * kx, lat * ky)

cells = []
for f in json.load(open(PUB + '/data/hotspots.geojson'))['features']:
    r = f['geometry']['coordinates'][0]; n = len(r) - 1
    lon = sum(p[0] for p in r[:n]) / n; lat = sum(p[1] for p in r[:n]) / n
    x, y = xy(lon, lat); cells.append(dict(p=f['properties'], x=x, y=y))

lines = []
for f in json.load(open(PRIV + '/creeks.geojson'))['features']:
    g = f['geometry']
    if not g: continue
    parts = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
    for pts in parts:
        if len(pts) >= 2 and f['properties'].get('name'): lines.append((f['properties']['name'], LineString([xy(*q[:2]) for q in pts])))
seen = set()
for fn in sorted(glob.glob(CACHE + 'o2_*.json')):
    for f in json.load(open(fn)).get('features', []):
        g = f['geometry']
        if not g or not f['properties'].get('name'): continue
        parts = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
        for pts in parts:
            key = (round(pts[0][0], 5), round(pts[0][1], 5), len(pts))
            if key in seen or len(pts) < 2: continue
            seen.add(key); lines.append((f['properties']['name'], LineString([xy(*q[:2]) for q in pts])))
ltree = STRtree([l[1] for l in lines])

occ = []
for f in json.load(open(PUB + '/data/minocc_local.geojson'))['features']:
    nm = (f['properties'].get('occur_name') or '').strip()
    if not nm or nm.upper().startswith('UNNAMED'): continue
    lon, lat = f['geometry']['coordinates'][:2]; x, y = xy(lon, lat)
    occ.append((nm, x, y))

def title(s): return ' '.join(w if w.isupper() is False or len(w) > 3 or w in ('P.O.',) else w for w in s.split()).title() if s.isupper() else s
OCC_RE = re.compile(r'MinOcc \d+ (.+?) \((?:[^()]|\([^()]*\))*\) at ([\d.]+) km')

def nearest_creek(c):
    P = Point(c['x'], c['y']); best = None
    for i in ltree.query(P.buffer(3000)):
        d = lines[i][1].distance(P)
        if d <= 3000 and (best is None or d < best[0]): best = (d, lines[i][0])
    return best
def nearest_occ(c):
    best = None
    for nm, x, y in occ:
        d = math.hypot(x - c['x'], y - c['y'])
        if best is None or d < best[0]: best = (d, nm)
    return best

out = {}; how = collections.Counter()
for c in cells:
    p = c['p']; name = None; src = None
    if p.get('stream'): name, src = p['stream'], 'stream on cell'
    if not name:
        b = nearest_creek(c)
        if b: name, src = b[1].strip(), 'nearest named creek %.0f m' % b[0]
    if not name:
        for s in p.get('indicators') or []:
            m = OCC_RE.search(s)
            if m and not m.group(1).upper().startswith('UNNAMED') and float(m.group(2)) <= 1.0:
                name, src = title(m.group(1)), 'recorded occurrence cited in indicators, %s km' % m.group(2); break
    if not name:
        b = nearest_occ(c)
        if b and b[0] <= 3000: name, src = 'near ' + title(b[1]), 'nearest named MinOcc occurrence %.1f km' % (b[0] / 1000)
    if not name:
        for s in (p.get('indicators') or p.get('chain') or []):
            if s.startswith('Geology: '): name, src = s[9:].split(' (')[0].strip(), 'geology unit'; break
    if not name: name, src = p['id'], 'cell id'
    out[p['id']] = dict(name=name, src=src); how[src.split(' ')[0] + (' ' + src.split(' ')[1] if src.startswith('nearest') else '')] += 1
    print(p['id'], p['kind'], '|', name, '|', src)
json.dump(dict(meta=dict(schema='geofossick.hotspot-list/1', built='2026-12-11', note='Labels derived from names in the bundled/survey data; see scripts/build_list_labels.py'), cells=out), open(PUB + '/data/hotspot_list.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print('how', dict(how), 'bytes', os.path.getsize(PUB + '/data/hotspot_list.json'))
