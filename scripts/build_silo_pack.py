#!/usr/bin/env python3
"""Build the SILO daily rainfall subset pack for GeoFossick Sky replay.
Source: SILO (Queensland Government), CC BY 4.0, annual NetCDF on AWS Open Data (no account):
  https://s3-ap-southeast-2.amazonaws.com/silo-open-data/Official/annual/daily_rain/<year>.daily_rain.nc
Box: focus square plus Stanthorpe, 151.40-154.00 E, 29.00-25.25 S, 0.05 deg (SILO grid ends at 154.0 E).
Output: data/sky/silo_rain.bin.gz (uint16 tenths of mm, 65535 = no data, [day][row][col], row 0 = north) + data/sky/silo_rain.json.
Usage: python3 scripts/build_silo_pack.py OUTDIR file1.nc [file2.nc ...]   (needs netCDF4, numpy). Pack cap about 10 MB."""
import sys, json, gzip, os, datetime
import numpy as np, netCDF4
out = sys.argv[1]; files = sorted(sys.argv[2:])
W, E, S, N = 151.40, 154.00, -29.15, -25.25  # 20261216d: + NSW corridor
days = []; grids = []
for f in files:
    ds = netCDF4.Dataset(f)
    lat = ds['lat'][:]; lon = ds['lon'][:]
    li = np.where((lat >= S - 1e-6) & (lat <= N + 1e-6))[0]; lo = np.where((lon >= W - 1e-6) & (lon <= E + 1e-6))[0]
    t = ds['time']; dates = netCDF4.num2date(t[:], t.units)
    r = ds['daily_rain'][:, li[0]:li[-1] + 1, lo[0]:lo[-1] + 1]
    a = np.ma.filled(r.astype('float32'), np.nan)
    if lat[li[0]] < lat[li[-1]]: a = a[:, ::-1, :]
    for k, d in enumerate(dates):
        g = a[k]
        if np.all(np.isnan(g)): continue
        days.append('%04d-%02d-%02d' % (d.year, d.month, d.day)); grids.append(g)
    lats = sorted(lat[li].tolist(), reverse=True); lons = lon[lo].tolist()
    ds.close()
A = np.stack(grids)
q = np.where(np.isnan(A), 65535, np.clip(np.round(A * 10), 0, 65534)).astype('<u2')
os.makedirs(out, exist_ok=True)
raw = q.tobytes(); gz = gzip.compress(raw, 9)
assert len(gz) < 10 * 1048576, 'pack over 10 MB cap'
open(os.path.join(out, 'silo_rain.bin.gz'), 'wb').write(gz)
meta = {'schema': 'geofossick.silo/1', 'source': 'SILO daily rainfall (daily_rain), Queensland Government', 'licence': 'CC BY 4.0',
        'url': 'https://www.longpaddock.qld.gov.au/silo/', 'files': [os.path.basename(f) for f in files],
        'built': datetime.datetime.now().strftime('%Y-%m-%d %H:%M AEST'), 'first_day': days[0], 'last_day': days[-1], 'ndays': len(days),
        'rows': int(q.shape[1]), 'cols': int(q.shape[2]), 'north': float(lats[0]), 'south': float(lats[-1]), 'west': float(lons[0]), 'east': float(lons[-1]),
        'res': 0.05, 'scale': 0.1, 'nodata': 65535, 'dtype': 'uint16le', 'gz_bytes': len(gz), 'raw_bytes': len(raw), 'days': days,
        'max_mm': float(np.nanmax(A))}
json.dump(meta, open(os.path.join(out, 'silo_rain.json'), 'w'))
print(meta['first_day'], meta['last_day'], meta['ndays'], q.shape, 'gz', len(gz), 'raw', len(raw))
