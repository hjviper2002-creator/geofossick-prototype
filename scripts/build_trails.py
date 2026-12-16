#!/usr/bin/env python3
"""Trail layers (v=20261211s): 4WD, trail bike and bushwalking track geometry + tags, split per offline area pack.
Slope is NOT precomputed: the phone samples it from the cached Terrarium DEM tiles (trails.js). This script only bakes
geometry and official/OSM tags, because the phone cannot query Overpass/ArcGIS offline.
Sources (fetched fresh at build time):
  QPWS Terrestrial protected areas MapServer layers 5 (walking track), 6 (great walk), 9 (trail bike trail)  CC BY 4.0
  Queensland Roads and tracks MapServer layer 10, sub_class = '4WD'                                         CC BY 4.0
  OpenStreetMap highway=track (+ motorcycle tags; + paths/tracks with motorcycle=yes/designated/permissive)  ODbL"""
import json, os, sys, time, math, urllib.request, urllib.parse, datetime
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
CACHE = os.path.join(HERE, '.region_cache'); os.makedirs(CACHE, exist_ok=True)
REG = json.load(open(os.path.join(ROOT, 'data/region.json'))); PK = json.load(open(os.path.join(ROOT, 'data/packs.json')))
SQ = REG['bounds']; ST = REG['stanthorpe']['bounds']
QG = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/'
PARKS = QG + 'Environment/ParksTerrestrialProtectedAreas/MapServer'; RT = QG + 'Transportation/RoadsAndTracks/MapServer/10'
OVP = os.environ.get('GF_OVP', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter')  # 20261216d: mirror selectable (maps.mail.ru timed out)
def http(u, data=None, name=None):
    p = os.path.join(CACHE, name) if name else None
    if p and os.path.exists(p) and '--fresh' not in sys.argv: return json.load(open(p))
    for a in range(4):
        try:
            d = json.load(urllib.request.urlopen(urllib.request.Request(u, data=data, headers={'User-Agent': 'GeoFossick-build/1'}), timeout=240))
            if p: json.dump(d, open(p, 'w'))
            return d
        except Exception as e:
            print('retry', name, e, file=sys.stderr); time.sleep(8 * (a + 1))
    raise SystemExit('failed ' + str(name))
def arc_all(url, where, b, name, fields='*'):
    out = []; off = 0
    while True:
        prm = {'where': where, 'outFields': fields, 'outSR': 4326, 'f': 'json', 'resultOffset': off, 'resultRecordCount': 1000, 'returnGeometry': 'true', 'maxAllowableOffset': 0.00004,
               'geometry': '%f,%f,%f,%f' % tuple(b), 'geometryType': 'esriGeometryEnvelope', 'inSR': 4326, 'spatialRel': 'esriSpatialRelIntersects', 'orderByFields': 'objectid'}
        d = http(url + '/query?' + urllib.parse.urlencode(prm), name='%s_%d.json' % (name, off))
        fs = d.get('features', []); out += fs
        if not fs or not d.get('exceededTransferLimit'): break
        off += len(fs)
    return out
R5 = lambda c: [round(c[0], 5), round(c[1], 5)]
feats = []
def add(t, src, name, tags, paths):
    for p in paths:
        if len(p) < 2: continue
        feats.append({'type': 'Feature', 'properties': dict(t=t, src=src, name=(name or '').strip() or None, **{k: v for k, v in tags.items() if v not in (None, '', 'Unknown')}), 'geometry': {'type': 'LineString', 'coordinates': [R5(c) for c in p]}})
QF = ['name', 'access_', 'subcat', 'material', 'status', 'ped', 'horse', 'tb', 'mtb', 'traffic', 'class', 'wheelchair']
counts = {}
for lid, t, nm in ((5, 'walk', 'QPWS walking track'), (6, 'walk', 'QPWS great walk'), (9, 'bike', 'QPWS trail bike trail')):
    for bn, b in (('sq', SQ), ('st', ST)):
        for f in arc_all(PARKS + '/%d' % lid, '1=1', b, 'qpws%d%s' % (lid, bn)):
            a = f['attributes']; g = f.get('geometry') or {}
            add(t, nm, a.get('name'), {'qp_' + k: a.get(k) for k in QF if k != 'name'} | {'park': 1}, g.get('paths') or g.get('rings') or [])
rt_dates = []
for bn, b in (('sq', SQ), ('st', ST)):
    for f in arc_all(RT, "sub_class='4WD'", b, 'rt4wd' + bn, 'road_name_full,class,sub_class,surface_type,user_access,trafficability,seasonality,op_status_ind,last_edited_date,objectid'):
        a = f['attributes']; g = f.get('geometry') or {}
        if a.get('last_edited_date'): rt_dates.append(a['last_edited_date'])
        add('4wd', 'QLD roads and tracks (4WD)', a.get('road_name_full'), {'surface': (a.get('surface_type') or '').lower() or None, 'access': a.get('user_access'), 'trafficability': a.get('trafficability'), 'seasonality': a.get('seasonality'), 'op_status': a.get('op_status_ind')}, g.get('paths') or [])
osm_stamp = None
def overpass(b, name):
    q = '[out:json][timeout:200];(way[highway=track](%f,%f,%f,%f);way[highway~"^(path|bridleway)$"][motorcycle~"^(yes|designated|permissive)$"](%f,%f,%f,%f););out tags geom;' % (b[1], b[0], b[3], b[2], b[1], b[0], b[3], b[2])
    return http(OVP, data=urllib.parse.urlencode({'data': q}).encode(), name=name)
OT = ['name', 'ref', 'tracktype', 'smoothness', 'surface', 'access', 'motor_vehicle', 'motorcar', 'motorcycle', '4wd_only', 'foot', 'bicycle', 'horse', 'seasonal', 'mtb:scale', 'sac_scale', 'trail_visibility']
seen = set()
tiles = []
for p in PK['packs']:
    bb = p['bbox']
    # split into 2x2 to keep Overpass responses small
    for i in range(2):
        for j in range(2):
            tiles.append(('%s_%d%d' % (p['id'], i, j), [bb[0] + j * (bb[2] - bb[0]) / 2, bb[1] + i * (bb[3] - bb[1]) / 2, bb[0] + (j + 1) * (bb[2] - bb[0]) / 2, bb[1] + (i + 1) * (bb[3] - bb[1]) / 2]))
for nm, b in tiles:
    d = overpass(b, 'osm_tracks_%s.json' % nm); osm_stamp = d.get('osm3s', {}).get('timestamp_osm_base') or osm_stamp
    for e in d.get('elements', []):
        if e['id'] in seen or not e.get('geometry'): continue
        seen.add(e['id']); tg = e.get('tags', {})
        moto = tg.get('motorcycle'); mv = tg.get('motor_vehicle') or tg.get('access')
        t = 'bike' if tg.get('highway') != 'track' else '4wd'
        tags = {k.replace(':', '_'): tg.get(k) for k in OT if k != 'name'}
        tags['osm'] = e['id']; tags['highway'] = tg.get('highway')
        add(t, 'OpenStreetMap', tg.get('name') or tg.get('ref'), tags, [[(n['lon'], n['lat']) for n in e['geometry']]])
        # a track that explicitly allows motorcycles also counts as a trail bike route
        if t == '4wd' and moto in ('yes', 'designated', 'permissive'):
            add('bike', 'OpenStreetMap', tg.get('name') or tg.get('ref'), tags, [[(n['lon'], n['lat']) for n in e['geometry']]])
def bbox(c):
    xs = [p[0] for p in c]; ys = [p[1] for p in c]; return min(xs), min(ys), max(xs), max(ys)
def km(c):
    L = 0
    for a, b in zip(c, c[1:]):
        L += math.hypot((b[0] - a[0]) * 111.32 * math.cos(math.radians(a[1])), (b[1] - a[1]) * 110.574)
    return L
os.makedirs(os.path.join(ROOT, 'data/trails'), exist_ok=True)
today = datetime.date.today().isoformat()
rt_date = datetime.datetime.utcfromtimestamp(max(rt_dates) / 1000).date().isoformat() if rt_dates else None
meta_src = [
 {'id': 'qpws', 'name': 'QPWS Terrestrial protected areas: walking track (5), great walk (6), trail bike trail (9)', 'url': PARKS, 'licence': 'CC BY 4.0, State of Queensland', 'as_of': today, 'as_of_basis': 'fetched (service has no edit date)'},
 {'id': 'qroads', 'name': 'Queensland roads and tracks, sub_class 4WD (layer 10)', 'url': RT, 'licence': 'CC BY 4.0, State of Queensland', 'as_of': rt_date, 'as_of_basis': 'latest last_edited_date in the fetched features'},
 {'id': 'osm', 'name': 'OpenStreetMap highway=track and motorcycle-permitted paths', 'url': OVP, 'licence': 'ODbL, OpenStreetMap contributors', 'as_of': (osm_stamp or '')[:10], 'as_of_basis': 'Overpass timestamp_osm_base'}]
index = {'schema': 'geofossick.trails/1', 'built': today, 'sources': meta_src, 'stale_days': {'qpws': 90, 'qroads': 180, 'osm': 60}, 'packs': []}
tot = {}
for p in PK['packs']:
    b = p['bbox']
    sel = []
    for f in feats:
        x0, y0, x1, y1 = bbox(f['geometry']['coordinates'])
        if x1 < b[0] or x0 > b[2] or y1 < b[1] or y0 > b[3]: continue
        sel.append(f)
    path = 'data/trails/%s.json' % p['id']
    json.dump({'type': 'FeatureCollection', 'meta': {'pack': p['id'], 'bbox': b, 'built': today}, 'features': sel}, open(os.path.join(ROOT, path), 'w'), separators=(',', ':'))
    c = {}
    for f in sel:
        t = f['properties']['t']; c.setdefault(t, {'tracks': 0, 'named': 0, 'km': 0.0}); c[t]['tracks'] += 1; c[t]['named'] += 1 if f['properties'].get('name') else 0; c[t]['km'] += km(f['geometry']['coordinates'])
    for t in c: c[t]['km'] = round(c[t]['km'], 1)
    index['packs'].append({'id': p['id'], 'bbox': b, 'url': path, 'bytes': os.path.getsize(os.path.join(ROOT, path)), 'counts': c})
for f in feats:
    t = f['properties']['t']; tot.setdefault(t, {'tracks': 0, 'named': 0, 'km': 0.0, 'by_src': {}}); tot[t]['tracks'] += 1; tot[t]['named'] += 1 if f['properties'].get('name') else 0
    tot[t]['km'] += km(f['geometry']['coordinates']); s = f['properties']['src']; tot[t]['by_src'][s] = tot[t]['by_src'].get(s, 0) + 1
for t in tot: tot[t]['km'] = round(tot[t]['km'], 1)
index['totals'] = tot
json.dump(index, open(os.path.join(ROOT, 'data/trails/index.json'), 'w'), indent=1)
print(json.dumps(tot, indent=0)); print([(x['id'], round(x['bytes'] / 1e6, 2)) for x in index['packs']], meta_src[1]['as_of'], meta_src[2]['as_of'])
