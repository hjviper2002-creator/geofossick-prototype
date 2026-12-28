#!/usr/bin/env python3
"""data/lidar_corridors.json: optional on-device 1 m LiDAR corridor packs (20261228d).
The phone fetches 1024 x 1024 px (about 1 km) Float32 LERC chunks straight from the State of Queensland QldDem ImageServer (CORS enabled for the
GeoFossick origin) with mosaicRule esriMosaicLockRaster, so every pixel comes from ONE verified CC BY 4.0 capture in core/elvis_lidar_registry.json.
The 11 link-only / restricted entries (and DEM_TimeSeries_AllUsers, CC BY-NC) are never requested.
Capture -> QldDem raster mapping was verified 2026-12-28 by getSamples at random points inside each registry footprint (raster name + year match).
Ten verified captures (2022/2023 LGA projects) are NOT in the QldDem service: ELVIS order/download only, recorded as not_served.
Each chunk is checked with getSamples (locked raster) at its centre; chunks without data are dropped. Sizes are measured from real downloads.
Usage: build_lidar_corridors.py"""
import json, math, os, random, datetime, requests, concurrent.futures as cf
from shapely.geometry import shape, Point
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
U = 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer'
R = 20037508.342789244; PX = 1024; RES = 1.12; CH = PX * RES   # 3857 metres per chunk (about 1.0 m ground at 26-29 S)
TOL = 0.01
SERVED = {'qld-mary-river-2018-0p5m': [[3359, 'Mary_River_2018_ComGov']], 'qld-dumaresq-river-catchment-2023': [[4216, 'Dumaresq_River_Catchment_2023_Prj']],
          'qld-ipswich-2023-1m': [[4185, 'Ipswich_2023_LGA']], 'qld-logan-2023-1m': [[4189, 'Logan_2023_LGA']], 'qld-brisbane-2019-1m': [[3380, 'Brisbane_2019_Prj']],
          'qld-ipswich-2019-1m': [[3450, 'Ipswich_2019_LGA']], 'qld-noosa-gympie-2015-1m': [[3937, 'Gympie_2015_Prj']], 'qld-logan-2017-1m': [[3709, 'Logan_2017_LGA']],
          'qld-moreton-bay-2018-1m': [[3508, 'Moreton_Bay_2018_LGA']]}
CORR = [('gympie', 'Gympie goldfield', [152.58, -26.28, 152.74, -26.10]),
        ('mary_valley', 'Mary Valley (Imbil - Kandanga - Amamoor)', [152.60, -26.52, 152.76, -26.28]),
        ('sc_hinterland', 'Sunshine Coast hinterland (north: Kenilworth - Cooran - Pomona)', [152.62, -26.62, 152.98, -26.30]),
        ('stanthorpe', 'Stanthorpe / Granite Belt', [151.85, -28.75, 152.02, -28.55])]
reg = json.load(open(os.path.join(ROOT, 'core/elvis_lidar_registry.json')))
CAP = {c['id']: c for c in reg['open']}
FP = {k: shape({'type': 'MultiPolygon', 'coordinates': CAP[k]['fp']}) for k in SERVED if CAP[k].get('fp')}
S = requests.Session(); S.headers['User-Agent'] = 'GeoFossick-build/1'
def fwd(lon, lat): return lon * R / 180, math.log(math.tan((90 + lat) * math.pi / 360)) * 6378137
def inv(x, y): return x / R * 180, math.degrees(2 * math.atan(math.exp(y / 6378137)) - math.pi / 2)
def sample(lon, lat, rid):
    p = dict(geometry=json.dumps({'x': lon, 'y': lat, 'spatialReference': {'wkid': 4326}}), geometryType='esriGeometryPoint', returnFirstValueOnly='true',
             mosaicRule=json.dumps({'mosaicMethod': 'esriMosaicLockRaster', 'lockRasterIds': [rid]}), f='json')
    for a in range(3):
        try:
            s = S.get(U + '/getSamples', params=p, timeout=60).json().get('samples', [])
            v = s[0].get('value') if s else None
            return v not in (None, 'NoData', '') and float(v) > -100
        except Exception: pass
    return False
def chunk_url(ix, iy, rid):
    x0 = ix * CH; y0 = iy * CH
    return U + '/exportImage?' + '&'.join('%s=%s' % kv for kv in [('bbox', '%.2f,%.2f,%.2f,%.2f' % (x0, y0, x0 + CH, y0 + CH)), ('bboxSR', 3857), ('imageSR', 3857), ('size', '%d,%d' % (PX, PX)),
        ('format', 'lerc'), ('pixelType', 'F32'), ('noData', -9999), ('compressionTolerance', TOL), ('interpolation', 'RSP_BilinearInterpolation'),
        ('mosaicRule', requests.utils.quote(json.dumps({'mosaicMethod': 'esriMosaicLockRaster', 'lockRasterIds': [rid]}, separators=(',', ':')))), ('f', 'image')])
def assign(ixy):
    ix, iy = ixy; lon, lat = inv((ix + 0.5) * CH, (iy + 0.5) * CH); pt = Point(lon, lat)
    for cid in sorted(FP, key=lambda k: CAP[k]['rank']):
        if not FP[cid].contains(pt): continue
        for rid, nm in SERVED[cid]:
            if sample(lon, lat, rid): return (ix, iy, rid, cid)
    return None
out = {'meta': {'schema': 'geofossick.lidar_corridors/1', 'built': datetime.date.today().isoformat(), 'service': U,
    'request': 'exportImage format=lerc pixelType=F32 size=1024x1024 bbox=chunk (EPSG:3857, %.2f m) mosaicRule=esriMosaicLockRaster[rasterId] compressionTolerance=%s m' % (CH, TOL),
    'chunk_m3857': CH, 'px': PX, 'ground_m_approx': '1.0 (26-29 S)', 'budget_bytes': 5368709120,
    'rule': 'Only verified CC BY 4.0 captures from core/elvis_lidar_registry.json, locked by raster id. The 11 link-only/restricted entries and DEM_TimeSeries_AllUsers (CC BY-NC) are never requested.',
    'on_device': 'Hillshade, slope and micro-relief/depression detection are computed on the phone from the cached elevation (core/lidar_worker.js); no pre-baked hillshade or slope rasters are stored.',
    'served': {k: {'rasters': v, 'name': CAP[k]['name'], 'gridM': CAP[k]['gridM'], 'dates': CAP[k].get('dates'), 'licence': CAP[k]['licence'], 'attribution': CAP[k].get('attribution'), 'metadataUrl': CAP[k].get('metadataUrl'),
                   'match': 'QldDem raster name + year matched and sampled inside the registry footprint 2026-12-28'} for k, v in SERVED.items()},
    'not_served': {k: {'name': c['name'], 'gridM': c['gridM'], 'year': c['year'], 'licence': c['licence'], 'reason': 'Verified CC BY 4.0 but not present in the QldDem ImageServer catalogue (getSamples inside the footprint returns only other projects); available through ELVIS (elevation.fsdf.org.au) order/download only, which needs an interactive request', 'elvisUrl': c.get('elvisUrl')}
                   for k, c in CAP.items() if k not in SERVED},
    'link_only_never_requested': [x['id'] for x in reg['linkOnly']]}, 'corridors': []}
allch = {}
for cid, name, bb in CORR:
    x0, y0 = fwd(bb[0], bb[1]); x1, y1 = fwd(bb[2], bb[3])
    cells = [(ix, iy) for ix in range(int(math.floor(x0 / CH)), int(math.ceil(x1 / CH))) for iy in range(int(math.floor(y0 / CH)), int(math.ceil(y1 / CH)))]
    with cf.ThreadPoolExecutor(8) as ex: got = [g for g in ex.map(assign, cells) if g]
    random.seed(7); smp = random.sample(got, min(10, len(got))); sizes = []
    for ix, iy, rid, cap in smp:
        try:
            r = S.get(chunk_url(ix, iy, rid), timeout=120)
            if r.status_code == 200 and not r.content[:20].startswith(b'{'): sizes.append(len(r.content))
        except Exception: pass
    avg = int(sum(sizes) / len(sizes)) if sizes else 900000
    caps = sorted({g[3] for g in got}, key=lambda k: CAP[k]['rank'])
    out['corridors'].append({'id': cid, 'name': name, 'bbox': bb, 'n': len(got), 'tested': len(cells), 'avg_chunk_bytes': avg, 'est_bytes': avg * len(got), 'size_sample': len(sizes),
        'captures': [{'id': k, 'name': CAP[k]['name'], 'gridM': CAP[k]['gridM'], 'dates': CAP[k].get('dates'), 'licence': CAP[k]['licence'], 'chunks': sum(1 for g in got if g[3] == k)} for k in caps],
        'chunks': [[g[0], g[1], g[2]] for g in got]})
    print(cid, 'chunks', len(got), 'of', len(cells), 'avg', avg, 'est MB', round(avg * len(got) / 1e6), caps, flush=True)
json.dump(out, open(os.path.join(ROOT, 'data/lidar_corridors.json'), 'w'), separators=(',', ':'))
print('total est MB', round(sum(c['est_bytes'] for c in out['corridors']) / 1e6), 'bytes file', os.path.getsize(os.path.join(ROOT, 'data/lidar_corridors.json')))
