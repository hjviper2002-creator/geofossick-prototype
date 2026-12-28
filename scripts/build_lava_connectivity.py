#!/usr/bin/env python3
"""Build data/lavaflow_connectivity.json (spec: /workspace/geofossick/specs/LAVA_FLOW_CONNECTIVITY.md).
Nodes = the 134 lava-flow groups in data/lavaflow_groups.geojson. Edges: field siblings, unit siblings (same GSQ unit + age, gap <= 5 km),
downstream alluvial links (QLD watercourses, WaterCoursesAndBodies/33, stream_order >= 2, walked downhill using the GA 1 second SRTM DEM).
Stores compact downstream reaches (integer 1e-4 deg coordinates, ~100 m simplified) so cells can be tested on the phone.
Usage: build_lava_connectivity.py RAWDIR   (RAWDIR holds {x}_{y}/hydro.json + dem.npy/dem.json from rel28d/stage2/fetch_inputs.py)"""
import json, math, os, sys, datetime
from collections import defaultdict, deque
import numpy as np
from shapely.geometry import shape, Point, LineString
from shapely.ops import transform
import warnings; warnings.filterwarnings('ignore')
from shapely.strtree import STRtree
from pyproj import Transformer
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = sys.argv[1]
TILES = ['152_-28', '152_-27', '152_-26', '153_-28', '153_-27', '153_-26', '151_-27', '151_-26']
MAXKM = 12.0; GEM_MIN = ('SAPPHIRE', 'ZIRCON', 'SPINEL', 'CORUNDUM', 'AGATE', 'CHALCEDONY', 'GEM')
fw = Transformer.from_crs(4326, 7856, always_xy=True).transform
lava = json.load(open(os.path.join(ROOT, 'data/lavaflow_groups.geojson')))
G = []
for f in lava['features']:
    p = f['properties']; g = shape(f['geometry']).buffer(0); gm = transform(fw, g)
    G.append({'p': p, 'g': g, 'gm': gm})
mo = json.load(open(os.path.join(ROOT, 'data/region_minocc.geojson')))['features']
gems = [transform(fw, Point(f['geometry']['coordinates'])) for f in mo if any(w in (str(f['properties'].get('main_commodity')) + ' ' + str(f['properties'].get('occur_name'))).upper() for w in GEM_MIN)]
for n in G: n['gem5'] = sum(1 for q in gems if n['gm'].distance(q) <= 5000)
# ---- sibling edges
edges = []
for i in range(len(G)):
    for j in range(i + 1, len(G)):
        a, b = G[i], G[j]; pa, pb = a['p'], b['p']
        if not pa.get('lava_field') and not pa.get('unit'): continue
        same_field = pa.get('lava_field') and pa.get('lava_field') == pb.get('lava_field')
        same_unit = pa.get('unit') == pb.get('unit') and pa.get('age') == pb.get('age')
        if not (same_field or same_unit): continue
        gap = a['gm'].distance(b['gm']) / 1000
        if same_field: w = 0.6 * math.exp(-gap / 2); t = 'field'
        elif gap <= 5: w = 0.35 * math.exp(-gap / 2.5); t = 'unit'
        else: continue
        if w < 0.05: continue
        edges.append([pa['group_id'], pb['group_id'], t, round(gap, 2), round(w, 3)])
# ---- hydrography + DEM
dems = {}
for t in TILES:
    d = os.path.join(RAW, t)
    if os.path.exists(d + '/dem.npy'): dems[t] = (np.load(d + '/dem.npy'), json.load(open(d + '/dem.json')))
R = 20037508.342789244
def z_at(lon, lat):
    t = '%d_%d' % (math.floor(lon), math.floor(lat))
    if t not in dems: return None
    a, e = dems[t]; H, W = a.shape
    x = lon * R / 180; y = math.log(math.tan((90 + lat) * math.pi / 360)) * 6378137
    c = int((x - e['xmin']) / (e['xmax'] - e['xmin']) * W); r = int((e['ymax'] - y) / (e['ymax'] - e['ymin']) * H)
    if 0 <= r < H and 0 <= c < W:
        v = float(a[r, c]); return v if v > -100 else None
paths = []; seen = set(); agree = disagree = flat = 0
for t in TILES:
    fp = os.path.join(RAW, t, 'hydro.json')
    if not os.path.exists(fp): continue
    for f in json.load(open(fp)):
        at = f['attributes']
        for pth in f['geometry'].get('paths', []):
            if len(pth) < 2: continue
            key = (round(pth[0][0], 5), round(pth[0][1], 5), round(pth[-1][0], 5), round(pth[-1][1], 5))
            if key in seen or key[2:] + key[:2] in seen: continue
            seen.add(key)
            z0, z1 = z_at(*pth[0]), z_at(*pth[-1])
            if z0 is not None and z1 is not None and abs(z1 - z0) >= 2:
                if z1 > z0: pth = pth[::-1]; disagree += 1
                else: agree += 1
            else: flat += 1
            paths.append({'c': pth, 'o': at.get('stream_order') or 0, 'n': at.get('name')})
print('paths', len(paths), 'digitised-downhill', agree, 'reversed', disagree, 'flat/unknown', flat, flush=True)
def nk(p): return (round(p[0] * 1e4), round(p[1] * 1e4))
starts = defaultdict(list)
for i, p in enumerate(paths): starts[nk(p['c'][0])].append(i)
lines = [LineString(p['c']) for p in paths]; tree = STRtree(lines)
def km_len(c): 
    return sum(math.hypot((c[k + 1][0] - c[k][0]) * 111320 * math.cos(math.radians(c[k][1])), (c[k + 1][1] - c[k][1]) * 110540) for k in range(len(c) - 1)) / 1000
plen = {}
_jc = {}
def joins(i):
    """downstream continuations of path i: paths starting at its end node, else the path its end point touches (within ~30 m), joined part-way along."""
    if i in _jc: return _jc[i]
    ex, ey = nk(paths[i]['c'][-1]); out = []
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            out += [(j, 0.0) for j in starts.get((ex + dx, ey + dy), []) if j != i]
    if not out:
        pe = Point(paths[i]['c'][-1])
        for j in tree.query(pe.buffer(0.0003)):
            j = int(j)
            if j == i or lines[j].distance(pe) > 0.0003: continue
            f = lines[j].project(pe) / (lines[j].length or 1)
            if f < 0.999: out.append((j, f))
    _jc[i] = out; return out
used = {}  # path id -> reach id
reach_list = []
gtree = STRtree([n['g'] for n in G])
down = {}  # gid -> list of [rid, a0, a1]
down_edges = {}
for gi, n in enumerate(G):
    if n['p'].get('nsw') or str(n['p'].get('group_id', '')).startswith('NSW') or n['g'].centroid.y < -28.15: continue
    gb = n['g'].buffer(0.0075)  # ~750 m: streams heading on or just below a flow edge drain it
    hits = [int(i) for i in tree.query(gb) if lines[int(i)].intersects(gb)]
    q = deque(); best = {}
    for i in hits:
        ln = lines[i]; inter = ln.intersection(gb)
        if inter.is_empty: continue
        pts = []
        for gg in getattr(inter, 'geoms', [inter]):
            pts += list(gg.coords) if hasattr(gg, 'coords') else []
        last = max(ln.project(Point(c)) for c in pts) if pts else 0
        frac = last / ln.length if ln.length else 1
        L = paths[i].setdefault('km', km_len(paths[i]['c']))
        a0 = -frac * L  # along distance (km) at the path start, relative to the exit point
        if i not in best or a0 > best[i]: best[i] = a0; q.append(i)
    while q:
        i = q.popleft(); a0 = best[i]; L = paths[i].setdefault('km', km_len(paths[i]['c'])); a1 = a0 + L
        if a1 >= MAXKM: continue
        for j, off in joins(i):
            Lj = paths[j].setdefault('km', km_len(paths[j]['c']))
            aj = a1 - off * Lj  # virtual along value at path j's start
            if j == i or (j in best and best[j] >= aj - 1e-9) or j in best: continue
            best[j] = aj; q.append(j)
    rows = []
    for i, a0 in best.items():
        L = paths[i]['km']; a1 = a0 + L
        if a1 <= 0: continue  # entirely inside the group
        if i not in used:
            used[i] = len(reach_list); reach_list.append(i)
        rows.append([used[i], round(max(a0, -L), 2), round(min(a1, MAXKM + L), 2)])
        # downstream groups entered by this reach
        for k in gtree.query(lines[i]):
            k = int(k)
            if k == gi: continue
            m = G[k]
            if not lines[i].intersects(m['g']): continue
            inter = lines[i].intersection(m['g'])
            pts = []
            for gg in getattr(inter, 'geoms', [inter]): pts += list(gg.coords) if hasattr(gg, 'coords') else []
            if not pts: continue
            first = min(lines[i].project(Point(c)) for c in pts) / (lines[i].length or 1)
            along = a0 + first * L
            if along < 0 or along > MAXKM: continue
            key = (n['p']['group_id'], m['p']['group_id'])
            if key not in down_edges or along < down_edges[key]: down_edges[key] = along
    down[n['p']['group_id']] = sorted(rows, key=lambda r: r[1])
for (a, b), along in down_edges.items():
    w = 0.5 * math.exp(-along / 5)
    if w >= 0.05: edges.append([a, b, 'down', round(along, 2), round(w, 3)])
# compact reaches: simplified ~100 m, int 1e-4 deg, delta encoded
reaches = []
for i in reach_list:
    s = LineString(paths[i]['c']).simplify(0.0009)
    c = [nk(p) for p in s.coords]; enc = [c[0][0], c[0][1]]
    for k in range(1, len(c)): enc += [c[k][0] - c[k - 1][0], c[k][1] - c[k - 1][1]]
    reaches.append({'o': paths[i]['o'], 'n': paths[i]['n'], 'km': round(paths[i]['km'], 2), 'c': enc})
nodes = {n['p']['group_id']: {'field': n['p'].get('lava_field'), 'unit': n['p'].get('unit'), 'age': n['p'].get('age'), 'gem5': n['gem5'],
         'c': [round(n['g'].centroid.x, 4), round(n['g'].centroid.y, 4)], 'name': n['p'].get('name')} for n in G}
today = datetime.date.today().isoformat()
out = {'meta': {'schema': 'geofossick.lavaflow_connectivity/1', 'built': today, 'spec': 'specs/LAVA_FLOW_CONNECTIVITY.md',
    'groups': len(nodes), 'fields': len({v['field'] for v in nodes.values() if v['field']}),
    'edge_counts': {t: sum(1 for e in edges if e[2] == t) for t in ('field', 'unit', 'down')}, 'reaches': len(reaches),
    'groups_with_downstream': sum(1 for v in down.values() if v), 'groups_with_gem_evidence': sum(1 for v in nodes.values() if v['gem5']),
    'weights': {'inside': 1.0, 'field': '0.6*exp(-gap_km/2)', 'unit': '0.35*exp(-gap_km/2.5), gap<=5 km', 'down_group': '0.5*exp(-along_km/5)', 'down_cell': '0.7*exp(-along_km/5), cell centre within 300 m of a reach, alluvial gem classes only', 'scale': 0.05, 'max_km': MAXKM},
    'tenure_guard': 'no lift on National park/conservation or State forest (outside a General Permission Area): observe and identify only, specimen removal prohibited',
    'direction_check': {'digitised_downhill': agree, 'reversed_by_dem': disagree, 'flat_or_unknown': flat},
    'sources': [{'name': 'GSQ detailed surface geology 1:100k (lava-flow groups)', 'url': 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/GeologyDetailed/MapServer/15', 'licence': 'CC BY 4.0, State of Queensland', 'data_as_of': '2026-12-16'},
                {'name': 'GSQ MinOcc gem records (within 5 km)', 'url': 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/MiningResources/MapServer/12', 'licence': 'CC BY 4.0, State of Queensland', 'data_as_of': 'newest record July 2020 (stale)'},
                {'name': 'QLD watercourses (stream order >= 2)', 'url': 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/InlandWaters/WaterCoursesAndBodies/MapServer/33', 'licence': 'CC BY 4.0, State of Queensland', 'data_as_of': json.load(open(os.path.join(RAW, 'meta.json')))['retrieved'] if os.path.exists(os.path.join(RAW, 'meta.json')) else today},
                {'name': 'GA 1 second SRTM DEM (flow direction), QldDem raster 3428', 'url': 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer', 'licence': 'CC BY 4.0, Commonwealth of Australia (Geoscience Australia)', 'data_as_of': 'SRTM Feb 2000 (terrain; direction only)'}],
    'reach_encoding': 'reach geometry kept in the build sidecar; down_cells lists model cells within 300 m of a downstream reach as [cell_id, along_km] (filled by build_composite_signals.py / build_hotspot_grid.py)'},
    'nodes': nodes, 'edges': edges, 'down_cells': {}}
side = {'down': down, 'reaches': reaches}
json.dump(side, open(os.environ.get('LAVA_SIDE', '/workspace/geofossick/rel28d/stage1/reaches.json'), 'w'), separators=(',', ':'))
p = os.path.join(ROOT, 'data/lavaflow_connectivity.json')
json.dump(out, open(p, 'w'), separators=(',', ':'))
print(json.dumps(out['meta']['edge_counts']), 'reaches', len(reaches), 'bytes', os.path.getsize(p), 'with_down', out['meta']['groups_with_downstream'], 'gem groups', out['meta']['groups_with_gem_evidence'])
