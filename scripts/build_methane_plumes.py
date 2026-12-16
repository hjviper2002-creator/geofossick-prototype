#!/usr/bin/env python3
"""Subset UNEP IMEO MARS methane plume detections to the GeoFossick focus square plus Stanthorpe.
Source (keyless direct download linked from https://methanedata.unep.org/download-dataset):
  https://unepazeconomyadlsstorage.blob.core.windows.net/public/unep_methanedata_detected_plumes_csv.zip
Licence: CC BY-NC-SA 4.0 (UNEP IMEO, Eye on Methane FAQ). Non-commercial: private build only.
Usage: python3 scripts/build_methane_plumes.py plumes_csv.zip OUT.geojson LAST_MODIFIED"""
import sys, zipfile, csv, io, json
zp, out, lm = sys.argv[1], sys.argv[2], sys.argv[3]
W, E, S, N = 151.40, 154.46, -29.15, -25.25  # 20261216d: + NSW corridor
z = zipfile.ZipFile(zp)
name = [n for n in z.namelist() if n.endswith('plumes.csv')][0]
rows = list(csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8-sig')))
cols = list(rows[0].keys()) if rows else []
def num(v):
    try: return float(v)
    except Exception: return None
la = next((c for c in cols if c.lower() in ('lat', 'latitude', 'plume_lat')), None)
lo = next((c for c in cols if c.lower() in ('lon', 'lng', 'longitude', 'plume_lon')), None)
feats = []
for r in rows:
    y, x = num(r.get(la)), num(r.get(lo))
    if y is None or x is None or not (W <= x <= E and S <= y <= N): continue
    feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [x, y]}, 'properties': {k: r[k] for k in cols}})
json.dump({'type': 'FeatureCollection', 'meta': {'source': 'UNEP IMEO MARS detected plumes', 'csv': name, 'total_rows': len(rows), 'columns': cols,
  'bbox': [W, S, E, N], 'file_last_modified': lm, 'n': len(feats)}, 'features': feats}, open(out, 'w'))
print('rows', len(rows), 'cols', cols, 'in box', len(feats))
