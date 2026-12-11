#!/usr/bin/env python3
"""Writes data/hubs.json: the single manifest that drives every hub/subcategory card and badge (Live / Coming soon / Deferred / Shelved),
plus the 5 GB offline budget split and measured sizes of what is bundled now."""
import json, os, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def sz(*fs): return sum(os.path.getsize(os.path.join(ROOT, f)) for f in fs if os.path.exists(os.path.join(ROOT, f)))
shared = ['index.html', 'app.js', 'style.css', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'sw.js', 'hubs.js', 'data/hubs.json', 'data/legend.json', 'route.js', 'data/access_points.json']
earth = ['search.js', 'transport.js', 'list.js', 'explain.js', 'build_reasoning.js', 'disturbance.js', 'data/hotspots.geojson', 'data/minocc_local.geojson', 'data/commodity_codes.json', 'data/lithology_minerals.json',
         'data/hotspot_list.json', 'data/hotspot_transport.json', 'data/explain.json', 'data/ground_cells.json', 'data/historic_mines.geojson', 'data/region.json', 'data/region_minocc.geojson', 'data/region_lidar_coverage.geojson', 'data/packs.json']
GB = 1024 ** 3
M = {
 'schema': 'geofossick.hubs/1', 'built': datetime.date.today().isoformat(),
 'budget': {'total_bytes': 5 * GB, 'note': 'Allocation targets, not measured sizes. Measured sizes replace these as each pack is built.',
   'split': [{'id': 'shared', 'name': 'Shared base maps and terrain', 'alloc_gb': 1.5, 'measured_bytes': sz(*shared)},
             {'id': 'earth', 'name': 'Earth', 'alloc_gb': 1.3, 'measured_bytes': sz(*earth)},
             {'id': 'trail', 'name': 'Trail', 'alloc_gb': 1.6, 'measured_bytes': 0},
             {'id': 'find', 'name': 'Find', 'alloc_gb': 0.2, 'measured_bytes': 0},
             {'id': 'headroom', 'name': 'Headroom (incl. Sky replay frames later)', 'alloc_gb': 0.4, 'measured_bytes': 0}]},
 'areas': [{'id': p['id'], 'name': p['name']} for p in json.load(open(os.path.join(ROOT, 'data/packs.json')))['packs']],
 'region': {k: v for k, v in json.load(open(os.path.join(ROOT, 'data/region.json'))).items() if k in ('bounds', 'centre', 'half_km', 'stanthorpe')},
 'hubs': [
  {'id': 'earth', 'name': 'Earth', 'icon': '⛰', 'badge': 'live', 'phase': 1, 'desc': 'Read the ground: gem and mineral sites, alluvial gold, historic mines.',
   'data': 'GSQ geology, MinOcc, hotspot and unworked cells, hydrology, LiDAR windows, tenure and fossicking areas, Abandoned Mines.',
   'subs': [
    {'id': 'gems', 'name': 'Gems and minerals sites', 'badge': 'live', 'desc': 'Hotspot and unworked cells, mineral search, hotspot list, See more, transport and flow path.',
     'data': 'Ground cell record, MinOcc, GSQ geology, hydrology (bundled)', 'gaps': ['No Stanthorpe cells yet'],
     'tools': [{'id': 'map', 'name': 'Map: hotspots and unworked ground'}, {'id': 'list', 'name': 'Hotspot list'}, {'id': 'search', 'name': 'Mineral search'}, {'id': 'route', 'name': 'Route planner'}]},
    {'id': 'gold', 'name': 'Alluvial gold and detector targets', 'badge': 'live', 'desc': 'Gold cells ranked from the ground cell record, a detector search grid, and a find log with weight and material tags.',
     'data': 'Ground cell record (creek position, gold occurrences, workings nearby)', 'gaps': ['No Stanthorpe cells yet; no new cells added outside the original 100'],
     'tools': [{'id': 'goldrank', 'name': 'Ranked gold cells'}, {'id': 'grid', 'name': 'Detector search grid'}, {'id': 'findlog', 'name': 'Find log (weight and material)'}]},
    {'id': 'mines', 'name': 'Historic mines and workings', 'badge': 'live', 'desc': 'Openings and workings with collapse status, LiDAR shaft candidates, stay-back buffers.',
     'data': 'Abandoned Mines openings and shallow workings (focus square + Stanthorpe), LiDAR depressions (Gympie 1 m windows)', 'gaps': ['Mine points: whole focus square + Stanthorpe', 'LiDAR shaft candidates only in the Gympie 1 m windows; LiDAR exists on about 86% of the square\'s land but has not been processed elsewhere', 'Stay-back distances are placeholders until a Department figure is found'],
     'tools': [{'id': 'minesmap', 'name': 'Map: mines, workings and candidates'}, {'id': 'minesafety', 'name': 'Collapse status and stay-back guide'}]}]},
  {'id': 'trail', 'name': 'Trail', 'icon': '🥾', 'badge': 'soon', 'phase': 2, 'desc': 'Get there: 4WD access, trail bike routes, remote bushwalking corridors.',
   'data': 'QLD roads plus OSM tracks, park and state-forest rules, tenure, terrain cost rasters, water and campsites.',
   'subs': [{'id': '4wd', 'name': '4WD access', 'badge': 'soon', 'desc': 'Vehicle-permitted road classes and difficulty ratings with Route here into Trips.', 'data': 'QLD roads, OSM tracks, park/forest road rules'},
            {'id': 'bike', 'name': 'Trail bike routes', 'badge': 'soon', 'desc': 'The same network filtered by track type and where motorbikes are permitted.', 'data': 'Network above, registration and park rules'},
            {'id': 'walk', 'name': 'Remote bushwalking corridors', 'badge': 'soon', 'desc': 'Off-track pathfinding on the Strict default, water and campsites, hand-off to Get Me Back.', 'data': 'Terrain cost rasters, hydrology, springs, camping areas'}]},
  {'id': 'find', 'name': 'Find', 'icon': '💎', 'badge': 'soon', 'phase': 3, 'desc': 'Log what you find: specimen and crystal records with QR labels.',
   'data': 'Phase 1 ground cell record, existing find log.',
   'subs': [{'id': 'specimen', 'name': 'Specimen and crystal logging', 'badge': 'soon', 'desc': 'Museum-style fields, auto geology from GPS, photos, printable QR label, Move to inventory.', 'data': 'Ground cell record, find log'},
            {'id': 'plants', 'name': 'Plant and fungi ID', 'badge': 'deferred', 'desc': 'Deferred. Not implemented.', 'data': 'None'},
            {'id': 'invasive', 'name': 'Invasive species capture', 'badge': 'deferred', 'desc': 'Deferred. Not implemented. If ever built: local-only, no agency reporting.', 'data': 'None'}]},
  {'id': 'sky', 'name': 'Sky', 'icon': '⛅', 'badge': 'soon', 'phase': 4, 'desc': 'Weather, fire and flood in 3D, snapshot export, local threshold alerts.',
   'data': 'BoM rainfall and wind, stream gauges (3 h staleness), fire danger ratings with 4-day forecasts.',
   'subs': [{'id': 'viewer', 'name': '3D weather, fire and flood viewer', 'badge': 'soon', 'desc': 'Base Sky view: rainfall, wind, gauges, fire danger layers. Needs its own spec.', 'data': 'BoM, gauges, fire danger'},
            {'id': 'snapshot', 'name': 'Snapshot export', 'badge': 'soon', 'desc': 'PNG frame or short MP4 replay with data times burned in. Saved to the phone only.', 'data': 'Cached weather frames'},
            {'id': 'alerts', 'name': 'Local threshold alerts', 'badge': 'soon', 'desc': 'River height and fire danger thresholds checked on the phone; wakes on cache refresh and one alarm per forecast fire-danger day. Native app only.', 'data': 'Gauge and fire danger caches'}]},
  {'id': 'connect', 'name': 'Connect', 'icon': '👥', 'badge': 'shelved', 'phase': None, 'desc': 'Shelved placeholder. Nothing implemented.', 'data': 'None', 'subs': []}]}
json.dump(M, open(os.path.join(ROOT, 'data/hubs.json'), 'w'), ensure_ascii=False, indent=1)
print({s['id']: s['measured_bytes'] for s in M['budget']['split']})
