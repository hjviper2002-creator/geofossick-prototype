
# 20261216d NSW corridor current-scene vegetation stress (Tenterfield area), derived from build_veg.py.
# NSW differences: woody canopy = NSW SVTM Extant formations (CC BY 4.0) instead of SLATS; no NSW clearing series (class 40 never set);
# z-scores grouped by NSW Seamless Geology units (bundled data/nsw/geology_nsw.geojson, CC BY 4.0); pixels outside the Tenterfield LGA (NSW) are no-data (class 0),
# so the QLD 'stanthorpe' area is never double counted. Merges into data/vegstress/manifest.json and anomalies.geojson (other areas untouched).
# Vegetation stress (biogeochemical indicator) precompute for GeoFossick focus areas (v=20261216b).
# Source: GA DEA Sentinel-2 ARD (ga_s2am/bm/cm_ard_3, CC BY 4.0) raw NBART bands read as COGs from the public S3 bucket.
# Masks: DEA fmask (cloud, shadow, water, snow, nodata), SLATS 2024 woody extent (non-woody masked), SLATS 2023-2024 woody change (cleared masked),
# dNBR (burnt ground) from a pre-season scene. Anomaly = z-score low of NDRE (and NDVI) against surrounding woody canopy in the same GSQ geology unit.
import json, math, urllib.request, urllib.parse, datetime, os, sys, io
import numpy as np, rasterio
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage
from PIL import Image
OUT = '/workspace/geofossick/site-publish/data/vegstress/'; os.makedirs(OUT, exist_ok=True)
TODAY = datetime.date(2026, 12, 16)
AREAS = {'tenterfield': [151.90, -29.10, 152.30, -28.65]}
sys.path.insert(0, '/workspace/geofossick/data-gaps/vegbaseline/scripts'); import masks_nsw
from shapely.geometry import shape as _shape
LGA = [f['geometry'] for f in json.load(open('/workspace/geofossick/site-publish/data/nsw/tenterfield_lga.geojson'))['features']]
NGEO = json.load(open('/workspace/geofossick/site-publish/data/nsw/geology_nsw.geojson'))['features']
if len(sys.argv) > 1: AREAS = {k: v for k, v in AREAS.items() if k in sys.argv[1:]}
RES = 0.0002  # ~20 m
S3 = 'https://dea-public-data.s3.ap-southeast-2.amazonaws.com/'
QS = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/'
def jget(u, data=None):
    r = urllib.request.Request(u, data=data, headers={'User-Agent': 'GeoFossick-build/1.0'})
    with urllib.request.urlopen(r, timeout=180) as f: return json.loads(f.read().decode())
def stac(bb, t0, t1):
    u = 'https://explorer.dea.ga.gov.au/stac/search?' + urllib.parse.urlencode({'collections': 'ga_s2am_ard_3,ga_s2bm_ard_3,ga_s2cm_ard_3', 'bbox': ','.join(map(str, bb)), 'datetime': t0 + '/' + t1, 'limit': '200'})
    return jget(u)['features']
def href(a): return a['href'].replace('s3://dea-public-data/', S3)
def read(items, asset, bb, shape, rs=Resampling.bilinear):
    W, H = shape; dst = np.full((H, W), np.nan, np.float32)
    tr = from_origin(bb[0], bb[3], RES, RES)
    for it in items:
        with rasterio.open(href(it['assets'][asset])) as src:
            with WarpedVRT(src, crs='EPSG:4326', transform=tr, width=W, height=H, resampling=rs, src_nodata=src.nodata, nodata=np.nan, dtype='float32') as v:
                a = v.read(1)
        m = np.isnan(dst) & ~np.isnan(a); dst[m] = a[m]
    return dst
def arc(layer, bb, fields, off=0.0002, where='1=1'):
    out, o = [], 0
    while True:
        p = {'f': 'geojson', 'where': where, 'geometry': ','.join(map(str, bb)), 'geometryType': 'esriGeometryEnvelope', 'inSR': '4326', 'spatialRel': 'esriSpatialRelIntersects',
             'outFields': fields, 'returnGeometry': 'true', 'outSR': '4326', 'maxAllowableOffset': str(off), 'resultOffset': str(o), 'resultRecordCount': '1000'}
        j = jget(QS + layer + '/query', urllib.parse.urlencode(p).encode())
        f = j.get('features', []); out += f; o += len(f)
        if not f or not (j.get('exceededTransferLimit') or j.get('properties', {}).get('exceededTransferLimit')): break
    return out
def boxsum(a, r):
    c = np.cumsum(np.cumsum(np.pad(a, ((1, 0), (1, 0))), 0), 1)
    H, W = a.shape; y0 = np.clip(np.arange(H) - r, 0, H); y1 = np.clip(np.arange(H) + r + 1, 0, H); x0 = np.clip(np.arange(W) - r, 0, W); x1 = np.clip(np.arange(W) + r + 1, 0, W)
    return c[y1][:, x1] - c[y0][:, x1] - c[y1][:, x0] + c[y0][:, x0]
def local_z(x, valid, unit, r):
    z = np.full(x.shape, np.nan, np.float32)
    for u in np.unique(unit[valid]):
        m = valid & (unit == u)
        if m.sum() < 30: continue
        xm = np.where(m, x, 0).astype(np.float64)
        n = boxsum(m.astype(np.float64), r); s = boxsum(xm, r); s2 = boxsum(xm * xm, r)
        mu = s / np.maximum(n, 1); sd = np.sqrt(np.maximum(s2 / np.maximum(n, 1) - mu * mu, 1e-6))
        ok = m & (n >= 25)
        z[ok] = ((x - mu) / np.maximum(sd, 0.02))[ok]
    return z
MAN = {'schema': 'gf-vegstress-1', 'built': TODAY.isoformat(), 'res_deg': RES, 'encoding': {'png': 'R=NDVI*127+128, G=NDRE*127+128, B=clip(z_NDRE,-6,6)*20+128, A=class (255 valid woody canopy, 10 cloud/shadow, 20 water, 30 non-woody (SLATS), 40 cleared (SLATS change), 50 burnt (dNBR>0.27 vs same season a year earlier and NBR<0.25), 0 no data)'},
       'method': {'ndvi': '(B08-B04)/(B08+B04)', 'ndre': '(B8A-B05)/(B8A+B05)', 'cire': 'B8A/B05-1', 'z': 'NDRE z-score against woody canopy within ~1 km (51x51 px) in the same GSQ geology unit; anomaly where z_NDRE <= -2 and z_NDVI <= -1.5, clusters >= 6 px (0.24 ha)',
                  'comparison': 'neighbour-only (no multi-year baseline yet)'},
       'sources': {'s2': {'name': 'GA DEA Sentinel-2 ARD (NBART) ga_s2am/ga_s2bm/ga_s2cm_ard_3', 'licence': 'CC BY 4.0, Geoscience Australia', 'url': 'https://explorer.dea.ga.gov.au/stac'},
                   'woody': {'name': 'SLATS 2024 woody vegetation extent (Environment/SLATS layer 256, class Woody)', 'licence': 'CC BY 4.0, © State of Queensland', 'url': QS + 'Environment/SLATS/MapServer/256'},
                   'change': {'name': 'SLATS 2023-2024 woody vegetation change (layer 257, clearing classes)', 'licence': 'CC BY 4.0, © State of Queensland', 'url': QS + 'Environment/SLATS/MapServer/257'},
                   'geology': {'name': 'GSQ Detailed geology (GeologyDetailed layer 15)', 'licence': 'CC BY 4.0, © State of Queensland'}}, 'areas': {}}
ANOM = []
for name, bb in AREAS.items():
    W = int(round((bb[2] - bb[0]) / RES)); H = int(round((bb[3] - bb[1]) / RES))
    its = stac(bb, (TODAY - datetime.timedelta(days=90)).isoformat(), TODAY.isoformat())
    bydate = {}
    for f in its: bydate.setdefault(f['properties']['datetime'][:10], []).append(f)
    cand = sorted(bydate.items(), key=lambda kv: -np.mean([f['properties'].get('fmask:clear', 0) for f in kv[1]]))[:4]
    best = None
    for d, fs in cand:
        fm = read(fs, 'oa_fmask', bb, (W, H), Resampling.nearest)
        clear = np.mean(fm == 1)
        print(name, d, 'clear in area %.3f' % clear, flush=True)
        if best is None or clear > best[2]: best = (d, fs, clear, fm)
        if clear > 0.97: break
    d, fs, clear, fm = best
    b04 = read(fs, 'nbart_red', bb, (W, H)); b08 = read(fs, 'nbart_nir_1', bb, (W, H)); b05 = read(fs, 'nbart_red_edge_1', bb, (W, H)); b8a = read(fs, 'nbart_nir_2', bb, (W, H)); b12 = read(fs, 'nbart_swir_3', bb, (W, H))
    ndvi = (b08 - b04) / (b08 + b04 + 1e-6); ndre = (b8a - b05) / (b8a + b05 + 1e-6); nbr = (b8a - b12) / (b8a + b12 + 1e-6)
    # pre-season scene for dNBR: clearest 6-12 months earlier
    sd = datetime.date.fromisoformat(d); pre = stac(bb, (sd - datetime.timedelta(days=365 + 45)).isoformat(), (sd - datetime.timedelta(days=365 - 45)).isoformat()); pbd = {}  # same season one year earlier, so dry-season browning is not read as fire
    for f in pre: pbd.setdefault(f['properties']['datetime'][:10], []).append(f)
    dnbr = None; pre_d = None
    if pbd:
        pre_d, pfs = max(pbd.items(), key=lambda kv: np.mean([f['properties'].get('fmask:clear', 0) for f in kv[1]]))
        pfm = read(pfs, 'oa_fmask', bb, (W, H), Resampling.nearest); p8a = read(pfs, 'nbart_nir_2', bb, (W, H)); p12 = read(pfs, 'nbart_swir_3', bb, (W, H))
        pnbr = (p8a - p12) / (p8a + p12 + 1e-6); dnbr = np.where(pfm == 1, pnbr - nbr, np.nan)
    tr = from_origin(bb[0], bb[3], RES, RES)
    woody = masks_nsw.woody(bb, W, H)[0].astype('uint8'); woody_f = []; chg_f = []
    cleared = np.zeros((H, W), 'uint8')
    inl = rasterize([(g, 1) for g in LGA], out_shape=(H, W), transform=tr, fill=0, dtype='uint8').astype(bool)
    from shapely.geometry import box as _box
    _bx = _box(*bb); geo_f = [f for f in NGEO if f.get('geometry') and _shape(f['geometry']).intersects(_bx)]
    syms = sorted({f['properties'].get('map_symbol') or '?' for f in geo_f}); si = {s: i + 1 for i, s in enumerate(syms)}
    unit = rasterize([(f['geometry'], si[f['properties'].get('map_symbol') or '?']) for f in geo_f], out_shape=(H, W), transform=tr, fill=0, dtype='uint16') if geo_f else np.zeros((H, W), 'uint16')
    cls = np.full((H, W), 255, np.uint8)
    nod = np.isnan(b04) | np.isnan(b08) | np.isnan(b05) | (fm == 0)
    cls[woody == 0] = 30; cls[cleared == 1] = 40
    if dnbr is not None: cls[(np.nan_to_num(dnbr) > 0.27) & (nbr < 0.25)] = 50
    cls[(fm == 5) | (ndvi < 0)] = 20; cls[(fm == 2) | (fm == 3) | (fm == 4)] = 10; cls[nod] = 0
    cls[~inl] = 0  # NSW side only
    valid = cls == 255
    zr = local_z(ndre, valid, unit, 25); zv = local_z(ndvi, valid, unit, 25)
    an = valid & (zr <= -2) & (zv <= -1.5)
    lab, nl = ndimage.label(an, structure=np.ones((3, 3)))
    objs = ndimage.find_objects(lab); na = 0
    for i, sl in enumerate(objs):
        m = lab[sl] == i + 1; npx = int(m.sum())
        if npx < 6: continue
        ys, xs = np.nonzero(m); ys = ys + sl[0].start; xs = xs + sl[1].start
        zz = zr[ys, xs]; k = int(np.argmin(zz))
        u = int(np.bincount(unit[ys, xs]).argmax()); sym = syms[u - 1] if u else None
        ANOM.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(bb[0] + (xs.mean() + .5) * RES, 6), round(bb[3] - (ys.mean() + .5) * RES, 6)]},
                     'properties': {'id': 'vs-%s-%d' % (name, i + 1), 'area': name, 'px': npx, 'ha': round(npx * 0.04 * (math.cos(math.radians((bb[1] + bb[3]) / 2))), 2),
                                    'zmin': round(float(zz[k]), 2), 'zmean': round(float(zz.mean()), 2), 'zndvi': round(float(np.nanmean(zv[ys, xs])), 2),
                                    'ndvi': round(float(np.nanmean(ndvi[ys, xs])), 3), 'ndre': round(float(np.nanmean(ndre[ys, xs])), 3), 'cire': round(float(np.nanmean((b8a / (b05 + 1e-6) - 1)[ys, xs])), 2),
                                    'unit': sym, 'bb': [round(bb[0] + xs.min() * RES, 6), round(bb[3] - (ys.max() + 1) * RES, 6), round(bb[0] + (xs.max() + 1) * RES, 6), round(bb[3] - ys.min() * RES, 6)],
                                    'scene': d, 'cmp': 'neighbour'}}); na += 1
    def enc(x, s, o): return np.clip(np.nan_to_num(x, nan=0) * s + o, 0, 255).astype(np.uint8)
    rgba = np.dstack([enc(ndvi, 127, 128), enc(ndre, 127, 128), enc(np.clip(np.nan_to_num(zr, nan=0), -6, 6), 20, 128), cls])
    pth = OUT + name + '.png'; Image.fromarray(rgba, 'RGBA').save(pth, optimize=True)
    cnt = {int(k): int(v) for k, v in zip(*np.unique(cls, return_counts=True))}
    MAN['areas'][name] = {'bb': bb, 'w': W, 'h': H, 'png': 'data/vegstress/' + name + '.png', 'bytes': os.path.getsize(pth), 'scene': d, 'scene_ids': [f['id'] for f in fs],
                          'collections': sorted({f['collection'] for f in fs}), 'clear_frac': round(float(clear), 4), 'pre_scene': pre_d, 'dnbr': dnbr is not None,
                          'woody_polys': None, 'woody_px': int(woody.sum()), 'woody_src': 'nsw_svtm', 'change_polys': None, 'clearing_masked': False, 'geology_src': 'nsw_geol', 'state': 'NSW', 'geology_units': len(syms), 'classes': cnt, 'anomalies': na,
                          'age_days': (TODAY - datetime.date.fromisoformat(d)).days}
    print(name, MAN['areas'][name], flush=True)
VM = json.load(open(OUT + 'manifest.json'))
VM['areas'].update(MAN['areas'])
VM['sources']['woody_nsw'] = {'name': 'NSW State Vegetation Type Map (SVTM Extant) vegetation formations, 5 m (woody: rainforests, wet/dry sclerophyll forests, grassy and semi-arid woodlands, forested wetlands)', 'licence': 'CC BY 4.0, © State of New South Wales (DCCEEW)', 'url': 'https://datasets.seed.nsw.gov.au/dataset/nsw-state-vegetation-type-map', 'asof': '2026-10-01'}
VM['sources']['geology_nsw'] = {'name': 'NSW Seamless Geology rock units (bundled copy, fetched 2026-12-16)', 'licence': 'CC BY 4.0, © State of New South Wales (NSW Resources)'}
VM['sources']['clearing_nsw'] = {'name': 'No NSW clearing series is wired: cleared land is not masked in the NSW corridor (SVTM non-woody classes still drop out as non-woody)', 'licence': None}
json.dump(VM, open(OUT + 'manifest.json', 'w'), indent=1)
# neighbour-only zones feed build_vegbase.py: 16b file (QLD areas, unchanged) + the NSW area -> anomalies.neighbour16d.geojson
NB16 = '/workspace/geofossick/areasearch-work/anomalies.neighbour16b.geojson'; NB16D = '/workspace/geofossick/areasearch-work/anomalies.neighbour16d.geojson'
A = json.load(open(NB16))
A['features'] = [f for f in A['features'] if f['properties'].get('area') not in MAN['areas']] + ANOM
json.dump(A, open(NB16D, 'w'), separators=(',', ':'))
print('neighbour anomalies added', len(ANOM), 'total', len(A['features']), '->', NB16D)
