#!/usr/bin/env python3
"""Offline area packs (v=20261211q). Each pack = (1) AWS Terrain Tiles (Terrarium PNG, open data) z8-z12 over the sub-area,
used on the phone for 3D terrain, hillshade and slope shading, and (2) a vector JSON slice (MinOcc, AMP mines, LiDAR candidates,
ground cells) hosted on GitHub Pages. Sizes are measured with HTTP HEAD (Content-Length) at build time.
z12 = ~34 m/px here, which matches the ~30 m source (SRTM/GA) under the Terrarium tiles; higher zooms add bytes, not detail."""
import json, math, os, subprocess, datetime
import numpy as np
from PIL import Image
from shapely.geometry import box, Point, shape
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
R = json.load(open(os.path.join(ROOT, 'data/region.json'))); SQ = R['bounds']; ST = R['stanthorpe']['bounds']
DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
Z0, Z1 = 8, 12
A = np.array(Image.open(os.path.join(HERE, '.region_cache/qlddem_land.tif'))).astype('float64'); N = A.shape[0]
def land_frac(b):
    j0 = max(0, int((b[0] - SQ[0]) / (SQ[2] - SQ[0]) * N)); j1 = min(N, int(math.ceil((b[2] - SQ[0]) / (SQ[2] - SQ[0]) * N)))
    i0 = max(0, int((SQ[3] - b[3]) / (SQ[3] - SQ[1]) * N)); i1 = min(N, int(math.ceil((SQ[3] - b[1]) / (SQ[3] - SQ[1]) * N)))
    w = A[i0:i1, j0:j1]
    return float((w > 0).mean()) if w.size else 0.0
def t2lon(x, z): return x / 2 ** z * 360 - 180
def t2lat(y, z): n = math.pi - 2 * math.pi * y / 2 ** z; return math.degrees(math.atan(math.sinh(n)))
def lon2t(lon, z): return int((lon + 180) / 360 * 2 ** z)
def lat2t(lat, z): r = math.radians(lat); return int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z)
NAMES = [['North Burnett', 'Gympie / Wide Bay / Maryborough', 'Fraser Coast (Hervey Bay)'], ['South Burnett', 'Mary Valley / Sunshine Coast / Noosa', 'Noosa coast'], ['Toowoomba / Lockyer', 'Brisbane / Moreton', 'Moreton Bay islands']]
areas = []
for i in range(3):      # rows north->south
    for j in range(3):
        b = [SQ[0] + j * (SQ[2] - SQ[0]) / 3, SQ[3] - (i + 1) * (SQ[3] - SQ[1]) / 3, SQ[0] + (j + 1) * (SQ[2] - SQ[0]) / 3, SQ[3] - i * (SQ[3] - SQ[1]) / 3]
        lf = land_frac(b)
        if lf < 0.03: continue
        areas.append({'id': 'r%d%d' % (i, j), 'name': NAMES[i][j], 'bbox': [round(v, 4) for v in b], 'land_frac': round(lf, 2), 'in_square': True})
areas.append({'id': 'stanthorpe', 'name': 'Stanthorpe / Granite Belt (outside the square)', 'bbox': ST, 'land_frac': 1.0, 'in_square': False})
NC = (R.get('nsw_corridor') or {}).get('bounds')  # 20261216d: NSW corridor, Tenterfield Shire LGA module
if NC: areas.append({'id': 'nsw_tenterfield', 'name': 'Tenterfield / NSW corridor (NSW)', 'bbox': NC, 'land_frac': 1.0, 'in_square': False})
def tiles(b, use_mask):
    out = []
    for z in range(Z0, Z1 + 1):
        for x in range(lon2t(b[0], z), lon2t(b[2], z) + 1):
            for y in range(lat2t(b[3], z), lat2t(b[1], z) + 1):
                tb = [t2lon(x, z), t2lat(y + 1, z), t2lon(x + 1, z), t2lat(y, z)]
                if use_mask and z >= 10 and land_frac(tb) == 0: continue
                out.append((z, x, y))
    return out
allt = {}
for a in areas:
    a['_t'] = tiles(a['bbox'], a['in_square'])
    for t in a['_t']: allt[t] = None
urls = [DEM_URL.format(z=z, x=x, y=y) for (z, x, y) in allt]
cache = os.path.join(HERE, '.region_cache/tile_sizes.json')
sizes = json.load(open(cache)) if os.path.exists(cache) else {}
todo = [u for u in urls if u not in sizes]
if todo:
    p = subprocess.run(['bash', '-c', 'xargs -P 48 -n 1 curl -sI -m 30 -o /dev/null -w "%{url_effective} %{http_code} %header{content-length}\\n"'], input='\n'.join(todo), capture_output=True, text=True)
    for line in p.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 3 and parts[1] == '200': sizes[parts[0]] = int(parts[2])
        elif len(parts) >= 2: sizes[parts[0]] = -1
    json.dump(sizes, open(cache, 'w'))
HM = json.load(open(os.path.join(ROOT, 'data/historic_mines.geojson')))['features']
MO = json.load(open(os.path.join(ROOT, 'data/region_minocc.geojson')))['features']
GC = json.load(open(os.path.join(ROOT, 'data/ground_cells.json')))['cells']
os.makedirs(os.path.join(ROOT, 'data/packs'), exist_ok=True)
def inb(c, b): return b[0] <= c[0] <= b[2] and b[1] <= c[1] <= b[3]
out = []
for a in areas:
    ts = [t for t in a['_t'] if sizes.get(DEM_URL.format(z=t[0], x=t[1], y=t[2]), -1) > 0]
    miss = len(a['_t']) - len(ts)
    vec = {'type': 'FeatureCollection', 'meta': {'pack': a['id'], 'bbox': a['bbox']},
           'features': [f for f in HM if inb(f['geometry']['coordinates'], a['bbox'])] + [dict(f, properties=dict(f['properties'], k='minocc')) for f in MO if inb(f['geometry']['coordinates'], a['bbox'])],
           'cells': {k: v for k, v in GC.items() if inb(v['c'], a['bbox'])}}
    vp = 'data/packs/%s.json' % a['id']
    json.dump(vec, open(os.path.join(ROOT, vp), 'w'), separators=(',', ':'))
    vb = os.path.getsize(os.path.join(ROOT, vp))
    db = sum(sizes[DEM_URL.format(z=t[0], x=t[1], y=t[2])] for t in ts)
    out.append({'id': a['id'], 'name': a['name'], 'bbox': a['bbox'], 'in_square': a['in_square'], 'land_frac': a['land_frac'], 'hub': 'earth',
                'dem': {'url': DEM_URL, 'zooms': [Z0, Z1], 'tiles': [list(t) for t in ts], 'bytes': db, 'missing_tiles': miss},
                'vector': {'url': vp, 'bytes': vb, 'mines': sum(1 for f in vec['features'] if f['properties']['k'] == 'amp'), 'lidar': sum(1 for f in vec['features'] if f['properties']['k'] == 'lidar'),
                           'minocc': sum(1 for f in vec['features'] if f['properties']['k'] == 'minocc'), 'cells': len(vec['cells'])},
                'bytes': db + vb})
# 20261216d: keep the trail and heritage entries other builders add (build_trails index, build_heritage), and count trails in the pack bytes
try:
    OLD = {q['id']: q for q in json.load(open(os.path.join(ROOT, 'data/packs.json')))['packs']}
except Exception:
    OLD = {}
try:
    TI = {q['id']: q for q in json.load(open(os.path.join(ROOT, 'data/trails/index.json')))['packs']}
except Exception:
    TI = {}
for p in out:
    t = TI.get(p['id'])
    if t and os.path.exists(os.path.join(ROOT, t['url'])):
        p['trails'] = {'url': t['url'], 'bytes': os.path.getsize(os.path.join(ROOT, t['url'])), 'counts': t['counts']}
        p['bytes'] += p['trails']['bytes']
    if OLD.get(p['id'], {}).get('heritage'): p['heritage'] = OLD[p['id']]['heritage']
M = {'schema': 'geofossick.packs/1', 'built': datetime.date.today().isoformat(), 'cache_name': 'gf-packs-v1',
     'dem_source': {'name': 'AWS Terrain Tiles (Terrarium), Registry of Open Data on AWS', 'url': 'https://registry.opendata.aws/terrain-tiles/', 'licence': 'Open data; attribution per source (SRTM/NASA public domain, Geoscience Australia CC BY 4.0, etc.)'},
     'note': 'DEM ~30 m (z8-z12). Hillshade, slope shading and 3D terrain are rendered on the phone from these tiles. 1 m LiDAR rasters are not packed (too large for GitHub Pages; see report).',
     'packs': out, 'total_bytes': sum(p['bytes'] for p in out)}
json.dump(M, open(os.path.join(ROOT, 'data/packs.json'), 'w'), separators=(',', ':'))
for p in out: print(p['id'], p['name'], len(p['dem']['tiles']), 'tiles', round(p['dem']['bytes'] / 1e6, 1), 'MB dem', round(p['vector']['bytes'] / 1e3), 'KB vec', 'miss', p['dem']['missing_tiles'], p['vector'])
print('TOTAL MB', round(M['total_bytes'] / 1e6, 1), 'packs.json KB', round(os.path.getsize(os.path.join(ROOT, 'data/packs.json')) / 1e3))
