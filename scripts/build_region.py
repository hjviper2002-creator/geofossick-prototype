#!/usr/bin/env python3
"""Focus region build (v=20261211q): 300 x 300 km square centred on -26.65, 152.95 (+ Stanthorpe extra area).
Fetches statewide official data once and writes:
  data/region.json            bounds, LiDAR coverage stats, sources
  data/region_minocc.geojson  GSQ MinOcc in square + Stanthorpe
  data/historic_mines.geojson AMP mine openings (layer 45) + shallow workings (75) in square + Stanthorpe, plus the existing
                              Gympie LiDAR depression candidates (NOT extended: no new LiDAR processing was run)
Usage: python3 scripts/build_region.py   (raw downloads cached in scripts/.region_cache/)"""
import json, math, os, sys, time, urllib.request, urllib.parse, datetime, io
from shapely.geometry import shape, box, mapping
from shapely.ops import unary_union, transform
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
CACHE = os.path.join(HERE, '.region_cache'); os.makedirs(CACHE, exist_ok=True)
C_LAT, C_LON, HALF_KM = -26.65, 152.95, 150.0
DLAT = HALF_KM / 110.574; DLON = HALF_KM / (111.320 * math.cos(math.radians(C_LAT)))
SQ = [round(C_LON - DLON, 4), round(C_LAT - DLAT, 4), round(C_LON + DLON, 4), round(C_LAT + DLAT, 4)]
STAN = [151.60, -28.95, 152.25, -28.35]   # Stanthorpe / Granite Belt extra area
STAN_TOWN = (151.9310, -28.6560)
QG = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/'
def get(url, params, name):
    p = os.path.join(CACHE, name)
    if os.path.exists(p): return json.load(open(p))
    u = url + '?' + urllib.parse.urlencode(params)
    for a in range(4):
        try:
            d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'GeoFossick-build/1'}), timeout=120))
            json.dump(d, open(p, 'w')); return d
        except Exception as e:
            print('retry', name, e, file=sys.stderr); time.sleep(5 * (a + 1))
    raise SystemExit('failed ' + name)
def page_all(layer_url, where, name, extra=None, page=1000):
    out = []; off = 0
    while True:
        prm = {'where': where, 'outFields': '*', 'outSR': 4326, 'f': 'json', 'resultOffset': off, 'resultRecordCount': page, 'orderByFields': 'objectid'}
        if extra: prm.update(extra)
        d = get(layer_url + '/query', prm, '%s_%d.json' % (name, off))
        fs = d.get('features', []); out += fs
        if not fs or not d.get('exceededTransferLimit'): break
        off += len(fs)
    return out
def inside(lon, lat, b): return b[0] <= lon <= b[2] and b[1] <= lat <= b[3]
def in_scope(lon, lat): return inside(lon, lat, SQ) or inside(lon, lat, STAN)
env = lambda b: {'geometry': '%f,%f,%f,%f' % tuple(b), 'geometryType': 'esriGeometryEnvelope', 'inSR': 4326, 'spatialRel': 'esriSpatialRelIntersects'}
# --- AMP mine openings (layer 45 rejects spatial queries -> page statewide, filter locally)
AMP = QG + 'GeoscientificInformation/AbandonedMines/MapServer'
o45 = page_all(AMP + '/45', '1=1', 'amp45')
o75 = []
for nm, b in (('sq', SQ), ('st', STAN)): o75 += page_all(AMP + '/75', '1=1', 'amp75' + nm, env(b))
def collapse(rem):
    return 'Collapsed/Infilled' if rem == 'Remediated' else 'Open/Exposed' if rem in ('Not Remediated', 'Rehab: None') else 'Unknown'
feats = []; seen = set()
for f in o45:
    g = f.get('geometry') or {}; a = f['attributes']
    if 'x' not in g or not in_scope(g['x'], g['y']): continue
    feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(g['x'], 6), round(g['y'], 6)]},
                  'properties': {'k': 'amp', 'id': a.get('feature_id'), 'type': (a.get('feature_type') or 'Unknown').strip(), 'collapse': collapse(a.get('rem_status')), 'rem': a.get('rem_status'),
                                 'commodity': a.get('commodity'), 'src': 'AMP mine openings (layer 45)'}})
for f in o75:
    g = f.get('geometry') or {}; a = f['attributes']
    if 'x' not in g or not in_scope(g['x'], g['y']): continue
    key = (round(g['x'], 5), round(g['y'], 5))
    if key in seen: continue
    seen.add(key)
    feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(g['x'], 6), round(g['y'], 6)]},
                  'properties': {'k': 'amp', 'id': a.get('feature_id') or a.get('objectid'), 'type': 'Shallow working', 'collapse': collapse(a.get('rem_status')), 'rem': a.get('rem_status'),
                                 'commodity': a.get('commodity'), 'src': 'AMP shallow workings (layer 75)'}})
# keep the Gympie LiDAR-only candidates and the lidar_match flags from the existing analysed windows
old = json.load(open('/workspace/fossick-private-app/app/data/shafts.geojson'))['features']
matched = {f['properties']['id'] for f in old if f['properties'].get('kind') == 'amp' and f['properties'].get('lidar_match')}
for f in feats:
    if f['properties']['id'] in matched: f['properties']['lidar_match'] = True
lid = [f for f in old if f['properties'].get('kind') == 'lidar_dep']
for f in lid:
    q = f['properties']
    feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(c, 6) for c in f['geometry']['coordinates']]},
                  'properties': {'k': 'lidar', 'score': q.get('score'), 'depth_m': q.get('depth_m'), 'area_m2': q.get('area_m2'), 'cls': q.get('cls')}})
# --- MinOcc
MO = QG + 'GeoscientificInformation/MiningResources/MapServer/12'
mo = []
for nm, b in (('sq', SQ), ('st', STAN)): mo += page_all(MO, '1=1', 'minocc' + nm, env(b))
mfe = []; ms = set()
for f in mo:
    g = f.get('geometry') or {}; a = f['attributes']
    if 'x' not in g or a.get('site_no') in ms: continue
    ms.add(a.get('site_no'))
    mfe.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(g['x'], 6), round(g['y'], 6)]},
                'properties': {k: a.get(k) for k in ('site_no', 'occur_name', 'main_commodity', 'all_commodities', 'mine_status', 'site_type', 'work_extent', 'deposit_size', 'loc_accuracy', 'site_locality')}})
# --- LiDAR project extents -> coverage of the square (land only, using QldDem nodata as the land mask)
EX = QG + 'Elevation/ElevationProjectExtents/MapServer'
lay = get(EX, {'f': 'json'}, 'extents_meta.json')
polys = []; lidar_layers = []
for L in lay.get('layers', []):
    if L.get('subLayerIds'): continue
    nm = L['name']
    if 'lidar' not in nm.lower(): continue
    fs = page_all(EX + '/%d' % L['id'], '1=1', 'ext%d' % L['id'], dict(env(SQ), returnGeometry='true', outFields='*'))
    n = 0
    for f in fs:
        g = f.get('geometry')
        if not g or 'rings' not in g: continue
        try:
            from shapely.geometry import Polygon
            pg = unary_union([Polygon(r) for r in g['rings'] if len(r) > 3]).buffer(0)
            polys.append(pg); n += 1
        except Exception: pass
    lidar_layers.append({'id': L['id'], 'name': nm, 'features': n})
cov = unary_union(polys).intersection(box(*SQ)) if polys else None
# land mask from QldDem (1 call, coarse)
land = None; land_note = ''
try:
    import numpy as np
    from PIL import Image
    N = 200
    u = 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer/exportImage?' + urllib.parse.urlencode({'bbox': '%f,%f,%f,%f' % tuple(SQ), 'bboxSR': 4326, 'imageSR': 4326, 'size': '%d,%d' % (N, N), 'format': 'tiff', 'pixelType': 'F32', 'noData': -9999, 'interpolation': 'RSP_NearestNeighbor', 'f': 'image'})
    p = os.path.join(CACHE, 'qlddem_land.tif')
    if not os.path.exists(p): open(p, 'wb').write(urllib.request.urlopen(u, timeout=120).read())
    A = np.array(Image.open(p)).astype('float32')
    mask = np.isfinite(A) & (A > 0)
    dx = (SQ[2] - SQ[0]) / N; dy = (SQ[3] - SQ[1]) / N
    cells = [box(SQ[0] + j * dx, SQ[3] - (i + 1) * dy, SQ[0] + (j + 1) * dx, SQ[3] - i * dy) for i in range(N) for j in range(N) if mask[i, j]]
    land = unary_union(cells)
    land_note = 'Land = QldDem ImageServer pixels with data at %dx%d over the square with elevation above 0 m (QldDem includes bathymetry, so sea is negative)' % (N, N)
except Exception as e:
    land_note = 'land mask unavailable: %s' % e
def km2(g):
    if g is None or g.is_empty: return 0.0
    lat0 = C_LAT; kx = 111.320 * math.cos(math.radians(lat0)); ky = 110.574
    return transform(lambda x, y, z=None: (x * kx, y * ky), g).area
sq_km2 = km2(box(*SQ)); land_km2 = km2(land) if land is not None else None
cov_km2 = km2(cov); cov_land_km2 = km2(cov.intersection(land)) if (cov is not None and land is not None) else None
# coarse gap description by 50 km block
gaps = []
if land is not None and cov is not None:
    for i in range(6):
        for j in range(6):
            b = box(SQ[0] + j * (SQ[2] - SQ[0]) / 6, SQ[1] + i * (SQ[3] - SQ[1]) / 6, SQ[0] + (j + 1) * (SQ[2] - SQ[0]) / 6, SQ[1] + (i + 1) * (SQ[3] - SQ[1]) / 6)
            la = km2(land.intersection(b))
            if la < 200: continue
            f = km2(cov.intersection(land).intersection(b)) / la
            if f < 0.5: c = b.centroid; gaps.append({'centre': [round(c.x, 2), round(c.y, 2)], 'land_km2': round(la), 'lidar_frac': round(f, 2)})
    json.dump({'type': 'Feature', 'properties': {}, 'geometry': mapping(cov.intersection(land).simplify(0.005))}, open(os.path.join(ROOT, 'data/region_lidar_coverage.geojson'), 'w'), separators=(',', ':'))
def hav(a, b):
    r = math.pi / 180; dl = (b[1] - a[1]) * r; dn = (b[0] - a[0]) * r
    return 2 * 6371 * math.asin(math.sqrt(math.sin(dl / 2) ** 2 + math.cos(a[1] * r) * math.cos(b[1] * r) * math.sin(dn / 2) ** 2))
today = datetime.date.today().isoformat()
src = [
 {'name': 'Abandoned Mines Program: mine openings (layer 45), shallow workings (layer 75)', 'url': AMP, 'licence': 'CC BY 4.0, State of Queensland'},
 {'name': 'GSQ Mineral occurrences (MinOcc, layer 12)', 'url': MO, 'licence': 'CC BY 4.0, State of Queensland'},
 {'name': 'Elevation project extents (LiDAR capture footprints)', 'url': EX, 'licence': 'CC BY 4.0, State of Queensland'},
 {'name': 'QldDem ImageServer (land mask only)', 'url': 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer', 'licence': 'CC BY 4.0, State of Queensland'},
 {'name': 'LiDAR depression candidates (existing Gympie 1 m windows, Noosa-Gympie 2015 LiDAR)', 'url': 'local analysis', 'licence': 'derived from CC BY 4.0 data'},
]
lidar_n = sum(1 for f in feats if f['properties']['k'] == 'lidar')
R = {'schema': 'geofossick.region/1', 'built': today, 'centre': [C_LON, C_LAT], 'half_km': HALF_KM, 'bounds': SQ, 'stanthorpe': {'bounds': STAN, 'town': STAN_TOWN, 'inside_square': inside(STAN_TOWN[0], STAN_TOWN[1], SQ),
       'km_south_of_square_edge': round((SQ[1] - STAN_TOWN[1]) * 110.574, 1), 'km_from_centre': round(hav((C_LON, C_LAT), STAN_TOWN), 1)},
     'lidar': {'square_km2': round(sq_km2), 'land_km2': round(land_km2) if land_km2 else None, 'covered_km2': round(cov_km2), 'covered_land_km2': round(cov_land_km2) if cov_land_km2 else None,
               'frac_of_square': round(cov_km2 / sq_km2, 3), 'frac_of_land': round(cov_land_km2 / land_km2, 3) if land_km2 else None, 'layers': lidar_layers, 'land_note': land_note, 'gap_blocks_50km': gaps,
               'candidates_processed_area': 'Gympie 1 m windows only (about 9 x 12 km); no depression detection run elsewhere yet', 'candidates': lidar_n},
     'counts': {'amp_points': sum(1 for f in feats if f['properties']['k'] == 'amp'), 'amp_in_square': sum(1 for f in feats if f['properties']['k'] == 'amp' and inside(*f['geometry']['coordinates'], SQ)),
                'amp_stanthorpe': sum(1 for f in feats if f['properties']['k'] == 'amp' and inside(*f['geometry']['coordinates'], STAN)), 'minocc': len(mfe), 'lidar_candidates': lidar_n},
     'sources': src}
json.dump(R, open(os.path.join(ROOT, 'data/region.json'), 'w'), indent=1)
json.dump({'type': 'FeatureCollection', 'meta': {'source': 'AMP mine openings + shallow workings (State of Queensland, CC BY 4.0) for the focus square and Stanthorpe; LiDAR depression candidates from the Gympie 1 m windows only', 'built': today, 'stay_back_m': 15,
            'stay_back_note': 'Placeholder distance until a Department figure is found', 'bounds': SQ, 'stanthorpe_bounds': STAN}, 'features': feats}, open(os.path.join(ROOT, 'data/historic_mines.geojson'), 'w'), separators=(',', ':'))
json.dump({'type': 'FeatureCollection', 'meta': {'source': MO, 'licence': 'CC BY 4.0', 'built': today}, 'features': mfe}, open(os.path.join(ROOT, 'data/region_minocc.geojson'), 'w'), separators=(',', ':'))
print(json.dumps({k: R[k] for k in ('bounds', 'stanthorpe', 'counts')}), json.dumps({k: v for k, v in R['lidar'].items() if k != 'gap_blocks_50km'}), len(gaps))
