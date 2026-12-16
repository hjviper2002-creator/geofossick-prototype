#!/usr/bin/env python3
"""Build the bundled fuel-station layer for GeoFossick vehicle profiles.
Source: OpenStreetMap contributors (ODbL 1.0) via the Overpass API, amenity=fuel nodes and ways (centre), focus square plus Stanthorpe.
Usage: python3 scripts/build_fuel.py RAW_OVERPASS.json OUT.geojson"""
import sys, json
raw, out = sys.argv[1], sys.argv[2]
d = json.load(open(raw)); ts = d.get('osm3s', {}).get('timestamp_osm_base', '')
F = []
for e in d['elements']:
    lat = e.get('lat') or (e.get('center') or {}).get('lat'); lon = e.get('lon') or (e.get('center') or {}).get('lon')
    if lat is None: continue
    t = e.get('tags', {})
    F.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(lon, 5), round(lat, 5)]},
              'properties': {'id': e['type'][0] + str(e['id']), 'name': t.get('name') or t.get('brand') or 'Fuel', 'brand': t.get('brand', ''),
                             'diesel': t.get('fuel:diesel', ''), 'lpg': t.get('fuel:lpg', ''), 'hours': t.get('opening_hours', '')}})
json.dump({'type': 'FeatureCollection', 'meta': {'source': 'OpenStreetMap amenity=fuel via Overpass', 'osm_base': ts, 'n': len(F), 'bbox': [151.4, -29.15, 154.46, -25.25]}, 'features': F}, open(out, 'w'), separators=(',', ':'))
print(len(F), ts)
