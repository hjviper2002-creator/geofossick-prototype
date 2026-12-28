#!/usr/bin/env python3
"""Tree Canopy Height tiles (20261228d): data/canopy/{z}/{x}/{y}.png (z12-z14, XYZ, 256 px) + data/canopy/meta.json.
Source: High Resolution Canopy Height Maps by WRI and Meta (Tolan et al. 2024), alsgedi_global_v6_float CHM, 1.19 m EPSG:3857 COGs on AWS Open Data
(s3://dataforgood-fb-data/forests/v1/alsgedi_global_v6_float/chm/{quadkey}.tif). Licence CC BY 4.0 (AWS Open Data Registry dataforgood-fb-forests).
Model output from Maxar imagery (dates per pixel in CHM_acquisition_date.tif), NOT LiDAR: flagged as modelled and dated.
Each z14 pixel (~8.6 m) = MAX canopy height (m) of the 8 x 8 source pixels (canopy top height); z13/z12 = max of children.
Encoding: 8-bit palette PNG, palette index = height in whole metres (0..63, 63 = 63 m or more); index 0-1 m is transparent (no canopy).
Colours are unique per index so the phone reads exact metres back from the pixel colour (core/canopy.js).
Usage: build_canopy_height.py"""
import json, math, os, sys, datetime, concurrent.futures as cf
import numpy as np, rasterio
from rasterio.windows import Window
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'data/canopy')
BASE = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/'
AREAS = [('gympie', [152.58, -26.28, 152.74, -26.10]), ('mary_valley', [152.60, -26.52, 152.76, -26.28]), ('sc_hinterland', [152.62, -26.62, 152.98, -26.30]),
         ('sc_hinterland_south', [152.80, -26.80, 153.00, -26.60]), ('stanthorpe', [151.85, -28.75, 152.02, -28.55])]
def pal():
    p = []
    for h in range(256):
        t = min(h, 63) / 63.0
        # light yellow-green (low) -> deep green -> dark blue-green (tall); r,g,b unique per h
        r = int(round(230 - 215 * t)); g = int(round(240 - 150 * t)); b = int(round(150 - 70 * t + (h % 2)))
        p += [r, g, b]
    return p
PAL = pal()
def tile_xy(lon, lat, z):
    n = 2 ** z; x = int((lon + 180) / 360 * n); y = int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n); return x, y
def quadkey(x, y, z):
    q = ''
    for i in range(z, 0, -1):
        d = 0; m = 1 << (i - 1)
        if x & m: d += 1
        if y & m: d += 2
        q += str(d)
    return q
SRC = {}
def src(qk):
    if qk not in SRC: SRC[qk] = rasterio.open('/vsicurl/' + BASE + 'chm/' + qk + '.tif')
    return SRC[qk]
def z14(xy):
    x, y = xy; qk = quadkey(x >> 5, y >> 5, 9)
    fp = os.path.join(OUT, '14', str(x), '%d.png' % y)
    try:
        s = rasterio.open('/vsicurl/' + BASE + 'chm/' + qk + '.tif')
        col = (x - ((x >> 5) << 5)) * 2048; row = (y - ((y >> 5) << 5)) * 2048
        a = s.read(1, window=Window(col, row, 2048, 2048)); s.close()
    except Exception as e:
        return xy, None
    m = a.reshape(256, 8, 256, 8).max(axis=(1, 3)).astype(np.uint8)
    return xy, m
def save(z, x, y, m):
    d = os.path.join(OUT, str(z), str(x)); os.makedirs(d, exist_ok=True)
    v = np.minimum(m, 63).astype(np.uint8)
    im = Image.fromarray(v, 'P'); im.putpalette(PAL)
    im.save(os.path.join(d, '%d.png' % y), optimize=True, transparency=bytes([0, 0] + [255] * 254))
if __name__ == '__main__':
    os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR'); os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
    want = set()
    for _, bb in AREAS:
        x0, y1 = tile_xy(bb[0], bb[1], 14); x1, y0 = tile_xy(bb[2], bb[3], 14)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1): want.add((x, y))
    got = {}
    with cf.ThreadPoolExecutor(6) as ex:
        for k, (xy, m) in enumerate(ex.map(z14, sorted(want))):
            if m is not None and m.max() > 1: got[xy] = m; save(14, xy[0], xy[1], m)
            if k % 50 == 0: print('z14', k, len(want), len(got), flush=True)
    lev = got
    for z in (13, 12):
        par = {}
        for (x, y), m in lev.items():
            px, py = x >> 1, y >> 1; P = par.setdefault((px, py), np.zeros((512, 512), np.uint8))
            P[(y & 1) * 256:(y & 1) * 256 + 256, (x & 1) * 256:(x & 1) * 256 + 256] = m
        lev = {k: v.reshape(256, 2, 256, 2).max(axis=(1, 3)) for k, v in par.items()}
        for (x, y), m in lev.items(): save(z, x, y, m)
        print('z', z, len(lev), flush=True)
    # acquisition dates (Maxar imagery) sampled over each area
    dates = {}
    with rasterio.open('/vsicurl/' + BASE + 'CHM_acquisition_date.tif') as s:
        for name, bb in AREAS:
            vals = []
            for lon in np.linspace(bb[0], bb[2], 6):
                for lat in np.linspace(bb[1], bb[3], 6):
                    r_, c_ = s.index(lon, lat); v = s.read(1, window=Window(c_, r_, 1, 1))[0, 0]
                    if v and v > 0: vals.append(float(v))
            dates[name] = {'min': min(vals) if vals else None, 'max': max(vals) if vals else None, 'n': len(vals)}
    nbytes = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(OUT) for f in fs if f.endswith('.png'))
    meta = {'schema': 'geofossick.canopy_height/1', 'built': datetime.date.today().isoformat(), 'name': 'Tree Canopy Height',
            'source': 'High Resolution Canopy Height Maps (CHM) by WRI and Meta, alsgedi_global_v6_float (Tolan et al. 2024)', 'url': 'https://registry.opendata.aws/dataforgood-fb-forests/',
            'licence': 'CC BY 4.0', 'licence_url': 'https://creativecommons.org/licenses/by/4.0/', 'attribution': 'Meta and World Resources Institute (WRI) 2024, High Resolution Canopy Height Maps; source imagery (c) Maxar. CC BY 4.0.',
            'data_as_of': 'Maxar imagery acquisition dates sampled per area (CHM_acquisition_date.tif): ' + json.dumps(dates), 'acquisition': dates, 'stale_note': 'Modelled from satellite imagery taken years ago: trees may have grown, been cleared or burnt since.',
            'method': 'canopy top height: max of 8 x 8 source pixels (1.19 m) per z14 pixel (~8.6 m); z13/z12 max of children', 'kind': 'modelled from satellite imagery (machine learning), not LiDAR',
            'encoding': {'type': 'palette png', 'index': 'height m (0..63, 63 = 63 m or more)', 'transparent': [0, 1], 'palette': [PAL[i * 3:i * 3 + 3] for i in range(64)]},
            'zooms': [12, 14], 'areas': {k: v for k, v in AREAS}, 'tiles': {'z14': len(got)}, 'bytes': nbytes}
    json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'), separators=(',', ':'))
    print('DONE', len(got), nbytes, dates)
