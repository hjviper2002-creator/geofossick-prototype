#!/usr/bin/env python3
"""Build the GeoFossick canopy pack: woody vegetation cover fraction per ~250 m cell.
Source: SLATS 2024 woody vegetation extent (Queensland Government, DETSI), MapServer layer 256
  https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/SLATS/MapServer/256
  Woody = stands > 0.5 ha with > 10% crown cover, nominal 1:10,000. Licence CC BY 4.0 (SLATS series on data.qld.gov.au).
Method: export the layer (woody and non-woody polygons both drawn) as 1000 x 1000 px PNG tiles of 0.25 deg (~25 m pixels),
classify each pixel woody (green > red) / non-woody / not mapped (transparent), then per 0.0025 deg cell:
woody % of mapped pixels (0-100), or 255 when under half the cell is mapped (ocean, NSW): the app then falls back to the labelled heuristic.
Output: data/safety/canopy.bin.gz (uint8 [row][col], row 0 = north) + data/safety/canopy.json
Usage: python3 scripts/build_canopy.py OUTDIR [WORKDIR]"""
import sys, os, io, json, gzip, time, urllib.request, concurrent.futures as cf, datetime
import numpy as np
from PIL import Image
OUT = sys.argv[1]; WORK = sys.argv[2] if len(sys.argv) > 2 else '/tmp/canopy_tiles'
W, E, S, N = 151.40, 154.46, -29.00, -25.25
T = 0.25; PX = 1000; CELL = 0.0025; K = int(round(CELL / (T / PX)))  # 10 px per cell
SVC = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/SLATS/MapServer/export'
os.makedirs(WORK, exist_ok=True)
nx = int(np.ceil((E - W) / T)); ny = int(np.ceil((N - S) / T))
def fetch(ij):
    i, j = ij; x0 = W + i * T; y1 = N - j * T; fn = os.path.join(WORK, 't_%d_%d.png' % (i, j))
    if os.path.exists(fn) and os.path.getsize(fn) > 0: return fn
    u = SVC + '?bbox=%.4f,%.4f,%.4f,%.4f&bboxSR=4326&imageSR=4326&size=%d,%d&layers=show:256&format=png32&transparent=true&dpi=96&f=image' % (x0, y1 - T, x0 + T, y1, PX, PX)
    for a in range(5):
        try:
            d = urllib.request.urlopen(u, timeout=180).read()
            Image.open(io.BytesIO(d)).verify(); open(fn, 'wb').write(d); return fn
        except Exception as e:
            time.sleep(3 + a * 5)
    raise SystemExit('tile failed %d %d' % (i, j))
with cf.ThreadPoolExecutor(6) as ex: files = list(ex.map(fetch, [(i, j) for j in range(ny) for i in range(nx)]))
cols = int(round((E - W) / CELL)); rows = int(round((N - S) / CELL))
G = np.full((ny * PX // K, nx * PX // K), 255, np.uint8)
for j in range(ny):
    for i in range(nx):
        a = np.asarray(Image.open(os.path.join(WORK, 't_%d_%d.png' % (i, j))).convert('RGBA')).astype(np.int16)
        mapped = a[:, :, 3] > 127; woody = mapped & (a[:, :, 1] > a[:, :, 0])
        m = mapped.reshape(PX // K, K, PX // K, K).sum(axis=(1, 3)); w = woody.reshape(PX // K, K, PX // K, K).sum(axis=(1, 3))
        cell = np.where(m >= K * K / 2, np.round(100.0 * w / np.maximum(m, 1)), 255).astype(np.uint8)
        G[j * PX // K:(j + 1) * PX // K, i * PX // K:(i + 1) * PX // K] = cell
G = G[:rows, :cols]
os.makedirs(OUT, exist_ok=True)
gz = gzip.compress(G.tobytes(), 9); open(os.path.join(OUT, 'canopy.bin.gz'), 'wb').write(gz)
cov = float((G != 255).mean())
meta = {'schema': 'geofossick.canopy/1', 'source': 'SLATS 2024 woody vegetation extent (MapServer layer 256), rasterised', 'licence': 'CC BY 4.0',
        'built': datetime.datetime.now().strftime('%Y-%m-%d %H:%M AEST'), 'imagery_year': 2024, 'west': W, 'north': N, 'east': W + cols * CELL, 'south': N - rows * CELL,
        'res': CELL, 'rows': rows, 'cols': cols, 'nodata': 255, 'units': 'woody % of mapped area in cell', 'px_m': 25, 'gz_bytes': len(gz), 'coverage': round(cov, 4),
        'mean_woody_pct': round(float(G[G != 255].mean()), 1)}
json.dump(meta, open(os.path.join(OUT, 'canopy.json'), 'w'))
print(json.dumps(meta))
