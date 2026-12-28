#!/usr/bin/env python3
"""1 m LiDAR depression-candidate backfill for ground cells (20261228d).
For each cell (core data/ground_cells.json + expanded grid cell positions) find a verified CC BY 4.0 capture served by the QldDem ImageServer
(registry footprint + getSamples with esriMosaicLockRaster), fetch ONE 1024 x 1024 px LERC window (~1 m ground, ~1 km square) locked to that
raster, and run the GeoFossick depression detector (same thresholds as fossick-map/lidar.py and core/lidar_worker.js):
LRM = z - gaussian(10 m); depression LRM < -0.4 m; opening; 4-250 m2; elongation <= 2.2;
score = min(1,depth/2)*.45 + circ*.25 + min(1,max(0,rim)/.5)*.2 + (.1 if 6<=area<=80); keep score >= .45.
Candidates are landform hints only (old shafts, collapses, dams, sinkholes, tree throws), never confirmed workings.
Nothing raster is stored; only counts + top-5 points per cell.
Usage: build_lidar_backfill.py CELLS_JSON [CELLS_JSON...] OUT_JSON   (each CELLS_JSON: list of [id, lon, lat] or ground_cells.json)"""
import json, math, os, sys, datetime, requests, concurrent.futures as cf
import numpy as np, lerc
from scipy import ndimage as ndi
from shapely.geometry import shape, Point
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
U = 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer'
SERVED = {'qld-mary-river-2018-0p5m': [3359], 'qld-dumaresq-river-catchment-2023': [4216], 'qld-ipswich-2023-1m': [4185], 'qld-logan-2023-1m': [4189],
          'qld-brisbane-2019-1m': [3380], 'qld-ipswich-2019-1m': [3450], 'qld-noosa-gympie-2015-1m': [3937], 'qld-logan-2017-1m': [3709], 'qld-moreton-bay-2018-1m': [3508]}
reg = json.load(open(os.path.join(ROOT, 'core/elvis_lidar_registry.json'))); CAP = {c['id']: c for c in reg['open']}
FP = {k: shape({'type': 'MultiPolygon', 'coordinates': CAP[k]['fp']}) for k in SERVED if CAP[k].get('fp')}
S = requests.Session(); S.headers['User-Agent'] = 'GeoFossick-build/1'
R = 20037508.342789244
def fwd(lon, lat): return lon * R / 180, math.log(math.tan((90 + lat) * math.pi / 360)) * 6378137
def inv(x, y): return x / R * 180, math.degrees(2 * math.atan(math.exp(y / 6378137)) - math.pi / 2)
def mrule(rid): return json.dumps({'mosaicMethod': 'esriMosaicLockRaster', 'lockRasterIds': [rid]}, separators=(',', ':'))
def sample(lon, lat, rid):
    p = dict(geometry=json.dumps({'x': lon, 'y': lat, 'spatialReference': {'wkid': 4326}}), geometryType='esriGeometryPoint', returnFirstValueOnly='true', mosaicRule=mrule(rid), f='json')
    for a in range(3):
        try:
            s = S.get(U + '/getSamples', params=p, timeout=60).json().get('samples', [])
            v = s[0].get('value') if s else None
            return v not in (None, 'NoData', '') and float(v) > -100
        except Exception: pass
    return False
def detect(z, gpx, x0, y1, px):
    H, Wd = z.shape; sig = 10 / gpx
    valid = np.isfinite(z); zf = np.where(valid, z, np.nanmean(z[valid]))
    lrm = zf - ndi.gaussian_filter(zf, sig); lrm[~valid] = 0
    dep = ndi.binary_opening(lrm < -0.4, iterations=1); lab, nl = ndi.label(dep); feats = []
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        m = lab[sl] == i; area = m.sum() * gpx * gpx
        if area < 4 or area > 250: continue
        h = (sl[0].stop - sl[0].start) * gpx; w = (sl[1].stop - sl[1].start) * gpx
        if max(h, w) / max(min(h, w), 0.1) > 2.2: continue
        fill = m.sum() * gpx * gpx / (h * w); depth = -lrm[sl][m].min()
        cy, cx = ndi.center_of_mass(m); cy += sl[0].start; cx += sl[1].start
        r = int(max(h, w) / gpx) + 3; yy, xx = np.ogrid[-r:r + 1, -r:r + 1]; ann = (xx * xx + yy * yy <= r * r) & (xx * xx + yy * yy >= (r - 3) ** 2)
        a0, b0 = int(cy) - r, int(cx) - r; rim = 0
        if a0 >= 0 and b0 >= 0 and a0 + 2 * r + 1 <= H and b0 + 2 * r + 1 <= Wd: rim = float(np.percentile(lrm[a0:a0 + 2 * r + 1, b0:b0 + 2 * r + 1][ann], 75))
        circ = min(1, fill / 0.785); score = min(1, depth / 2.0) * 0.45 + circ * 0.25 + min(1, max(0, rim) / 0.5) * 0.2 + (0.1 if 6 <= area <= 80 else 0)
        if score < 0.45: continue
        lon, lat = inv(x0 + (cx + 0.5) * px, y1 - (cy + 0.5) * px)
        feats.append(dict(lon=round(lon, 6), lat=round(lat, 6), area_m2=round(float(area), 1), depth_m=round(float(depth), 2), rim_m=round(rim, 2), circ=round(float(circ), 2), score=round(float(score), 2)))
    feats.sort(key=lambda f: -f['score']); return feats
def one(c):
    cid, lon, lat = c; pt = Point(lon, lat)
    for cap in sorted(FP, key=lambda k: CAP[k]['rank']):
        if not FP[cap].contains(pt): continue
        for rid in SERVED[cap]:
            if not sample(lon, lat, rid): continue
            half = 512 / math.cos(math.radians(lat)); X, Y = fwd(lon, lat); x0, y0, x1, y1 = X - half, Y - half, X + half, Y + half; px = 2 * half / 1024
            p = dict(bbox='%.2f,%.2f,%.2f,%.2f' % (x0, y0, x1, y1), bboxSR=3857, imageSR=3857, size='1024,1024', format='lerc', pixelType='F32', noData=-9999,
                     compressionTolerance=0.01, interpolation='RSP_BilinearInterpolation', mosaicRule=mrule(rid), f='image')
            for a in range(3):
                try:
                    r = S.get(U + '/exportImage', params=p, timeout=120)
                    if r.status_code == 200 and not r.content[:20].lstrip().startswith(b'{'): break
                except Exception: r = None
            else: return cid, {'coverage': 'error', 'capture': cap, 'note': 'window fetch failed'}
            res = lerc.decode(r.content); z = np.asarray(res[1], dtype='float32')
            if z.ndim == 3: z = z[:, :, 0] if z.shape[2] < z.shape[0] else z[0]
            z[z < -100] = np.nan
            if np.isfinite(z).mean() < 0.2: return cid, {'coverage': 'partial', 'capture': cap, 'raster': rid, 'note': 'under 20% of the window has data'}
            f = detect(z, px * math.cos(math.radians(lat)), x0, y1, px)
            d = lambda q: math.hypot((q['lon'] - lon) * 111320 * math.cos(math.radians(lat)), (q['lat'] - lat) * 110540)
            near = [q for q in f if d(q) <= 500]
            return cid, {'coverage': True, 'capture': cap, 'raster': rid, 'gridM': CAP[cap]['gridM'], 'dates': CAP[cap].get('dates'), 'licence': CAP[cap]['licence'],
                         'valid_frac': round(float(np.isfinite(z).mean()), 2), 'candidates_500m': len(near), 'strong_500m': sum(1 for q in near if q['score'] >= 0.7),
                         'top': [dict(q, dist_m=int(d(q))) for q in near[:5]]}
    return cid, {'coverage': False, 'note': 'No verified CC BY 4.0 capture served by QldDem here (link-only or ELVIS-order-only captures are never used)'}
if __name__ == '__main__':
    *ins, outp = sys.argv[1:]; cells = []; seen = set()
    for p in ins:
        d = json.load(open(p))
        if isinstance(d, dict) and 'cells' in d:
            for k, v in d['cells'].items(): cells.append((k, v['c'][0], v['c'][1]))
        else: cells += [tuple(x[:3]) for x in d]
    cells = [c for c in cells if not (c[0] in seen or seen.add(c[0]))]
    prev = json.load(open(outp))['cells'] if os.path.exists(outp) else {}
    todo = [c for c in cells if c[0] not in prev or prev[c[0]].get('coverage') == 'error']; out = dict(prev)
    print('cells', len(cells), 'todo', len(todo), flush=True)
    def dump():
        meta = {'schema': 'geofossick.lidar_backfill/1', 'built': datetime.date.today().isoformat(), 'service': U, 'window': '1024 x 1024 px, ~1 m ground, ~1 km square centred on the cell, LERC F32, esriMosaicLockRaster',
                'detector': __doc__.split('\n')[4:7], 'licence': 'CC BY 4.0 (each capture per core/elvis_lidar_registry.json)', 'attribution': 'Elevation data (c) State of Queensland (Department of Resources) / ELVIS, CC BY 4.0',
                'n': len(out), 'covered': sum(1 for v in out.values() if v.get('coverage') is True)}
        json.dump({'meta': meta, 'cells': out}, open(outp, 'w'), separators=(',', ':'))
    with cf.ThreadPoolExecutor(6) as ex:
        for k, (cid, v) in enumerate(ex.map(one, todo)):
            out[cid] = v
            if k % 50 == 0: print(k, len(todo), sum(1 for x in out.values() if x.get('coverage') is True), flush=True); dump()
    dump(); print('DONE', len(out), 'covered', sum(1 for v in out.values() if v.get('coverage') is True))
