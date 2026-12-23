#!/usr/bin/env python3
"""Writes data/hubs.json: the single manifest that drives every hub/subcategory card and badge (Live / Coming soon / Deferred / Shelved),
plus the 5 GB offline budget split and measured sizes of what is bundled now."""
import json, os, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def sz(*fs): return sum(os.path.getsize(os.path.join(ROOT, f)) for f in fs if os.path.exists(os.path.join(ROOT, f)))
shared = ['trails.js', 'data/trails/index.json', 'index.html', 'app.js', 'style.css', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'sw.js', 'hubs.js', 'data/hubs.json', 'data/legend.json', 'route.js', 'data/access_points.json', 'core/trail_router.js']
earth = ['search.js', 'transport.js', 'list.js', 'explain.js', 'build_reasoning.js', 'disturbance.js', 'data/hotspots.geojson', 'data/minocc_local.geojson', 'data/commodity_codes.json', 'data/lithology_minerals.json',
         'data/hotspot_list.json', 'data/hotspot_transport.json', 'data/explain.json', 'data/ground_cells.json', 'data/historic_mines.geojson', 'data/region.json', 'data/region_minocc.geojson', 'data/region_lidar_coverage.geojson', 'data/packs.json']
GB = 1024 ** 3
M = {
 'schema': 'geofossick.hubs/1', 'built': datetime.date.today().isoformat(),
 'budget': {'total_bytes': 5 * GB, 'note': 'Allocation targets, not measured sizes. Measured sizes replace these as each pack is built.',
   'split': [{'id': 'shared', 'name': 'Shared base maps and terrain', 'alloc_gb': 1.5, 'measured_bytes': sz(*shared)},
             {'id': 'earth', 'name': 'Earth', 'alloc_gb': 1.3, 'measured_bytes': sz(*earth)},
             {'id': 'trail', 'name': 'Trail', 'alloc_gb': 1.6, 'measured_bytes': sum(os.path.getsize(os.path.join(ROOT, 'data/trails', f)) for f in os.listdir(os.path.join(ROOT, 'data/trails')))},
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
  {'id': 'trail', 'name': 'Trail', 'icon': '🥾', 'badge': 'live', 'phase': 2, 'desc': 'Get there: 4WD access, trail bike routes, remote bushwalking corridors. Graded track layers and Phase 2 on-device trail routing are live: difficulty routing, Route here, and Get Me Back to a saved car pin, all offline on the phone.',
   'data': 'QLD roads (4WD), QPWS trails, OSM tracks; slope from terrain tiles on the phone; routing computed on the phone (no routing server).',
   'subs': [{'id': '4wd', 'name': '4WD access', 'badge': 'live', 'desc': '4WD tracks graded by section (slope + surface), names on zoom, access restrictions. On-device trail routing on the tracks: Shortest or Easiest, a max-grade cap, Route here from any track or hotspot, Get Me Back. Avoid zones are never routed through.', 'data': 'QLD roads and tracks (4WD), OSM highway=track tags, terrain tiles', 'gaps': ['OSM track surface tags are patchy; untagged surfaces grade on slope only', 'Routes follow mapped tracks only: gaps under 30 m in the mapped data are joined, bigger gaps are reported, never bridged', 'Freehold and lease tenure along a route is not checked offline: landholder\'s or leaseholder\'s permission needed'], 'tools': [{'id': 'trail-4wd', 'name': 'Map: graded 4WD tracks'}, {'id': 'trr-4wd', 'name': 'Trail routing: 4WD (on this phone)'}, {'id': 'trr-back', 'name': 'Get Me Back to my car pin'}]},
            {'id': 'bike', 'name': 'Trail bike routes', 'badge': 'live', 'desc': 'QPWS trail bike trails and OSM motorcycle-permitted tracks graded by section, with on-device difficulty routing (trail bike trails + 4WD tracks open to vehicles). Registration and park rules shown, not assumed.', 'data': 'QPWS trail bike trails, OSM motorcycle tags, terrain tiles', 'gaps': ['OSM motorcycle and surface tags are patchy; registration and park rules still apply on every route', 'National parks, conservation parks, reserves and State forests: observe and identify only, specimen removal prohibited'], 'tools': [{'id': 'trail-bike', 'name': 'Map: graded trail bike routes'}, {'id': 'trr-bike', 'name': 'Trail routing: trail bike (on this phone)'}, {'id': 'trr-back', 'name': 'Get Me Back to my car pin'}]},
            {'id': 'walk', 'name': 'Remote bushwalking corridors', 'badge': 'live', 'desc': 'QPWS walking tracks and great walks graded by section, with on-device track routing (walking tracks + vehicle tracks on foot), elevation profile, and Get Me Back to a car pin saved on this phone.', 'data': 'QPWS walking tracks and great walks, terrain tiles', 'gaps': ['Strict off-track DEM pathfinder (raster A* across open country) is future work: routes follow mapped tracks, and Get Me Back falls back to a labelled straight-line bearing when off the track network', 'National parks are information only: observe and identify only, specimen removal prohibited'], 'tools': [{'id': 'trail-walk', 'name': 'Map: graded bushwalking tracks'}, {'id': 'trr-walk', 'name': 'Trail routing: bushwalk (on this phone)'}, {'id': 'trr-back', 'name': 'Get Me Back to my car pin'}]}]},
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
# 20261224b: data/hubs.json carries hand-curated hubs (Find/Log app, Sky/3D Weather, heritage), the measured budget and the
# region block from later releases. This script owns the Trail hub entry: when the manifest exists it patches only the Trail
# hub (+ built date) into it, so nothing curated elsewhere is lost. With no manifest it writes the full file as before.
OUT = os.path.join(ROOT, 'data/hubs.json')
if os.path.exists(OUT):
    E = json.load(open(OUT))
    T = [h for h in M['hubs'] if h['id'] == 'trail'][0]
    E['hubs'] = [T if h['id'] == 'trail' else h for h in E['hubs']]
    E['built'] = M['built']
    M = E
json.dump(M, open(OUT, 'w'), ensure_ascii=False, indent=1)
print({s['id']: s['measured_bytes'] for s in M['budget']['split']})
