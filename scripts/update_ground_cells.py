#!/usr/bin/env python3
"""20261228d: refresh data/ground_cells.json meta + core cell LiDAR fields after the expanded grid and the 1 m LiDAR backfill.
- 'No Stanthorpe cells yet' gap resolved: Stanthorpe / Granite Belt cells now live in the expansion grid (data/grid/t_151_-29.json etc.).
- Core cells get the 1 m depression backfill (verified CC BY 4.0 captures via QldDem only) next to their old Gympie-window fields.
- Every core record carries src, licence and data_as_of.
Usage: update_ground_cells.py LIDAR_BACKFILL.json"""
import json, os, sys, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
p = os.path.join(ROOT, 'data/ground_cells.json'); d = json.load(open(p)); LB = json.load(open(sys.argv[1]))['cells']
IX = json.load(open(os.path.join(ROOT, 'data/grid/index.json'))); C = IX['meta']['counts']
m = d['meta']; m['built'] = datetime.date.today().isoformat(); m['schema'] = 'geofossick.ground-cell/1'
srcs = [s for s in m.get('sources', []) if 'Gympie core window only' not in s]
for s in ['GeoFossick 1 m LiDAR depression backfill (QldDem ImageServer locked to verified CC BY 4.0 captures; scripts/build_lidar_backfill.py), (c) State of Queensland, CC BY 4.0',
          'Expansion grid for the 14 SEQ LGAs + Stanthorpe: data/grid/index.json + data/grid/t_{lon}_{lat}.json (same ground-cell schema)']:
    if s not in srcs: srcs.append(s)
m['sources'] = srcs
cov = sum(1 for k in d['cells'] if (LB.get(k) or {}).get('coverage') is True)
m['gaps'] = [g for g in m.get('gaps', []) if not g.startswith('No Stanthorpe cells yet') and not g.startswith('LiDAR shaft detection only')]
m['gaps'] += ['1 m LiDAR depression candidates only where a verified CC BY 4.0 capture is served by QldDem (core: %d of %d cells; expansion: see each cell lidar.coverage). Ten verified captures (2022/2023 LGA projects) are ELVIS-order-only and not used.' % (cov, len(d['cells']))]
m['resolved'] = ['Stanthorpe: %d expansion cells (Stanthorpe / Granite Belt district) in data/grid, built 20261228d' % C['stanthorpe']]
m['expansion'] = {'index': 'data/grid/index.json', 'tiles': len(IX['tiles']), 'cells': C['cells'], 'hotspot': C['hotspot'], 'unworked': C['unworked'], 'stanthorpe': C['stanthorpe']}
m['licence'] = 'CC BY 4.0 (State of Queensland; Geoscience Australia); access points ODbL (OpenStreetMap)'; m['data_as_of'] = IX['meta']['data_as_of']
for k, c in d['cells'].items():
    b = LB.get(k)
    if b:
        L = c.get('lidar') or {}; L.update({'coverage_1m': b.get('coverage'), 'capture': b.get('capture'), 'candidates_500m': b.get('candidates_500m'), 'strong_500m': b.get('strong_500m'), 'top': b.get('top', []),
                                            'licence': b.get('licence'), 'dates': b.get('dates'), 'note': b.get('note', 'landform hints only, never confirmed workings')})
        c['lidar'] = L
    c.setdefault('src', ['gsq_geol', 'hydro', 'minocc', 'amp', 'tenure'] + (['lidar1m'] if b and b.get('coverage') is True else []))
    c.setdefault('licence', 'CC BY 4.0 (State of Queensland)' + ('; access ODbL (OpenStreetMap)' if c.get('access') else ''))
    c.setdefault('data_as_of', m.get('built_inputs', '2026-12-11'))
json.dump(d, open(p, 'w'), separators=(',', ':'))
print('core covered', cov, 'of', len(d['cells']), 'gaps', m['gaps'])
