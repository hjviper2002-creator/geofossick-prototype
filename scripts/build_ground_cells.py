#!/usr/bin/env python3
"""Phase 1 shared data, built once: data/ground_cells.json (one record per hotspot/unworked cell joining
hotspot model, geology, MinOcc, hydrology, AMP workings, LiDAR candidates, access points, See more availability)
and data/historic_mines.geojson (AMP openings/workings + LiDAR depression candidates, Gympie core window).
Inputs: data/hotspots.geojson, data/minocc_local.geojson, data/access_points.json, data/hotspot_list.json,
/workspace/fossick-private-app/app/data/{geology,shafts}.geojson."""
import json, math, os, datetime
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
PRIV = '/workspace/fossick-private-app/app/data/'
STAY_BACK_M = 15   # PLACEHOLDER until a Department figure is found
LIDAR_WINDOW = [152.6538, -26.2050, 152.7367, -26.0953]  # Gympie core LiDAR window (bbox of analysed DEM)
def J(p): return json.load(open(p))
cells = J(os.path.join(ROOT, 'data/hotspots.geojson'))['features']
minocc = J(os.path.join(ROOT, 'data/minocc_local.geojson'))['features']
ap = J(os.path.join(ROOT, 'data/access_points.json'))['cells']
labels = J(os.path.join(ROOT, 'data/hotspot_list.json'))['cells']
geo = J(PRIV + 'geology.geojson')['features']
shafts = J(PRIV + 'shafts.geojson')['features']
def km(a, b):
    r = math.pi / 180; dl = (b[1] - a[1]) * r; dn = (b[0] - a[0]) * r
    x = math.sin(dl / 2) ** 2 + math.cos(a[1] * r) * math.cos(b[1] * r) * math.sin(dn / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))
gpolys = [shape(f['geometry']) for f in geo]; gtree = STRtree(gpolys)
def geology_at(pt):
    for i in gtree.query(pt):
        if gpolys[i].contains(pt):
            p = geo[i]['properties']; return {k: p.get(k) for k in ('ru_name', 'map_symbol', 'dom_rock', 'lith_summ', 'age')}
    return None
mo = [(f['geometry']['coordinates'], f['properties']) for f in minocc if f.get('geometry')]
am = [(f['geometry']['coordinates'], f['properties']) for f in shafts if f['properties'].get('kind') == 'amp']
ld = [(f['geometry']['coordinates'], f['properties']) for f in shafts if f['properties'].get('kind') == 'lidar_dep']
out = {}
for f in cells:
    p = f['properties']; poly = shape(f['geometry']); c = poly.centroid; cc = (c.x, c.y)
    near_mo = sorted(((km(cc, x), q) for x, q in mo), key=lambda t: t[0])
    mo2 = [t for t in near_mo if t[0] <= 2]
    gold = [t for t in near_mo if 'GOLD' in str(t[1].get('main_commodity', '')).upper() or 'Au' in str(t[1].get('all_commodities', ''))]
    w1 = sorted((km(cc, x), q) for x, q in am if km(cc, x) <= 1)
    l1 = [t for t in ((km(cc, x), q) for x, q in ld) if t[0] <= 1]
    inwin = LIDAR_WINDOW[0] <= cc[0] <= LIDAR_WINDOW[2] and LIDAR_WINDOW[1] <= cc[1] <= LIDAR_WINDOW[3]
    order = p.get('stream_order'); per = p.get('stream_perenniality')
    rec = {
        'id': p['id'], 'kind': p['kind'], 'material': p.get('material'), 'name': (labels.get(p['id']) or {}).get('name'),
        'c': [round(cc[0], 5), round(cc[1], 5)], 'score': p.get('score') if p.get('score') is not None else p.get('similarity'),
        'confidence': p.get('confidence'),
        'hydro': {'stream': p.get('stream'), 'order': order, 'perenniality': per},
        'terrain': {'slope_deg': p.get('slope_deg'), 'elev_m': p.get('elev_m')},
        'legal': p.get('legal'), 'geology': geology_at(c),
        'minocc': {'within_2km': len(mo2), 'nearest': ({'name': near_mo[0][1].get('occur_name'), 'commodity': near_mo[0][1].get('main_commodity'), 'km': round(near_mo[0][0], 2)} if near_mo else None),
                   'gold_within_2km': sum(1 for t in gold if t[0] <= 2), 'nearest_gold_km': round(gold[0][0], 2) if gold else None},
        'workings': {'within_1km': len(w1), 'nearest_m': int(w1[0][0] * 1000) if w1 else None,
                     'open_exposed': sum(1 for t in w1 if t[1].get('collapse') == 'Open/Exposed')},
        'lidar': {'in_window': inwin, 'candidates_1km': len(l1) if inwin else None},
        'access': ap.get(p['id']), 'see_more': True,
    }
    if 'gold' in str(p.get('material', '')).lower():
        # alluvial gold rank: creek position + gold occurrences + workings nearby (0..1 each, equal weights)
        cp = 0.0
        if order: cp = {1: .4, 2: .8, 3: 1.0, 4: 1.0, 5: .8}.get(int(order), .6)
        if per and 'perennial' == str(per).lower(): cp = min(1, cp + .1)
        go = min(1, rec['minocc']['gold_within_2km'] / 5) if rec['minocc']['gold_within_2km'] else (0.3 if (rec['minocc']['nearest_gold_km'] or 99) <= 5 else 0)
        wk = min(1, len(w1) / 10) if w1 else (None if not inwin else 0)
        parts = [cp, go] + ([wk] if wk is not None else [])
        rec['gold'] = {'rank_score': round(sum(parts) / len(parts), 3), 'creek_position': round(cp, 2), 'gold_occurrences': round(go, 2),
                       'workings_nearby': (round(wk, 2) if wk is not None else None),
                       'note': 'workings term only where AMP points are bundled (Gympie window)' if wk is None else ''}
    out[p['id']] = rec
golds = sorted((r for r in out.values() if 'gold' in r), key=lambda r: -r['gold']['rank_score'])
for i, r in enumerate(golds): r['gold']['rank'] = i + 1
meta = {'schema': 'geofossick.ground-cell/1', 'built': datetime.date.today().isoformat(),
        'sources': ['GeoFossick hotspot/unworked model (data/hotspots.geojson)', 'GSQ detailed surface geology 1:100k (CC BY 4.0, State of Queensland)',
                    'GSQ MinOcc (CC BY 4.0)', 'QLD hydrography stream order (via hotspot model)', 'Abandoned Mines Program openings/workings (CC BY 4.0, Gympie window extract)',
                    'GeoFossick LiDAR depression candidates (Gympie core window only)', 'OSM access points (data/access_points.json)'],
        'stay_back_m': STAY_BACK_M, 'stay_back_note': 'Placeholder distance until a Department figure is found',
        'lidar_window': LIDAR_WINDOW, 'gaps': ['No Stanthorpe cells yet', 'LiDAR shaft detection only in the Gympie core window', 'Stay-back distances are placeholders']}
json.dump({'meta': meta, 'cells': out}, open(os.path.join(ROOT, 'data/ground_cells.json'), 'w'), separators=(',', ':'))
feats = []
for x, q in am:
    feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(x[0], 6), round(x[1], 6)]},
                  'properties': {'k': 'amp', 'id': q.get('id'), 'type': q.get('type') or 'Unknown', 'collapse': q.get('collapse') or 'Unknown', 'rem': q.get('rem_status'), 'lidar_match': bool(q.get('lidar_match'))}})
for x, q in ld:
    feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(x[0], 6), round(x[1], 6)]},
                  'properties': {'k': 'lidar', 'score': q.get('score'), 'depth_m': q.get('depth_m'), 'area_m2': q.get('area_m2'), 'cls': q.get('cls')}})
json.dump({'type': 'FeatureCollection', 'meta': {'source': 'AMP (State of Queensland, CC BY 4.0) + GeoFossick LiDAR depression analysis, Gympie core window', 'built': meta['built'], 'stay_back_m': STAY_BACK_M, 'stay_back_note': meta['stay_back_note']}, 'features': feats},
          open(os.path.join(ROOT, 'data/historic_mines.geojson'), 'w'), separators=(',', ':'))
print('cells', len(out), 'gold', len(golds), 'with geology', sum(1 for r in out.values() if r['geology']), 'in lidar window', sum(1 for r in out.values() if r['lidar']['in_window']), 'mines', len(feats))
print('top gold', [(r['id'], r['gold']['rank_score']) for r in golds[:5]])
