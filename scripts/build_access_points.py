#!/usr/bin/env python3
"""Build data/access_points.json: nearest public road point for each hotspot/unworked cell.
Source: OpenStreetMap contributors (ODbL) via the Overpass API (maps.mail.ru mirror), queried once at build time.
Road classes accepted: trunk, primary, secondary, tertiary, unclassified, residential, living_street, road
(and their _link variants except motorway). Excluded: motorway, service, track, path, any access=private/no/agricultural/forestry.
Distance measured from the cell polygon (not the centroid). No road within MAX_M -> fallback (site centre, no mapped access).
"""
import json, math, sys, time, urllib.request, urllib.parse, datetime, os
from shapely.geometry import shape, LineString, Point
from shapely.ops import nearest_points, transform

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MAX_M = 5000
URL = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
OK = 'trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|trunk_link|primary_link|secondary_link|tertiary_link'
BAD_ACCESS = {'private', 'no', 'agricultural', 'forestry', 'customers', 'delivery'}

cells = [f for f in json.load(open(os.path.join(ROOT, 'data/hotspots.geojson')))['features']]
def cen(f):
    g = shape(f['geometry']); c = g.centroid; return c.y, c.x
parts = []
for f in cells:
    la, lo = cen(f)
    parts.append('way(around:%d,%.5f,%.5f)[highway~"^(%s)$"];' % (MAX_M, la, lo, OK))
def fetch(q):
    for attempt in range(4):
        try:
            req = urllib.request.Request(URL, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'GeoFossick-build/1 (prototype)'})
            return json.load(urllib.request.urlopen(req, timeout=200))
        except Exception as ex:
            print('retry', attempt, ex, file=sys.stderr); time.sleep(10 * (attempt + 1))
    raise SystemExit('Overpass failed')
cache = os.path.join(ROOT, 'scripts', '.overpass_access_cache.json') if '--cache' in sys.argv else None
if cache and os.path.exists(cache):
    data = json.load(open(cache))
else:
    els = {}; stamp = None
    CH = 5
    for i in range(0, len(parts), CH):
        d = fetch('[out:json][timeout:120];(' + ''.join(parts[i:i + CH]) + ');out tags geom;')
        stamp = d.get('osm3s', {}).get('timestamp_osm_base') or stamp
        for e in d['elements']: els[e['id']] = e
        print('chunk', i // CH, len(d['elements']), file=sys.stderr); time.sleep(2)
    data = {'osm3s': {'timestamp_osm_base': stamp}, 'elements': list(els.values())}
    if cache: json.dump(data, open(cache, 'w'))
ways = []
for e in data['elements']:
    t = e.get('tags', {})
    if t.get('access') in BAD_ACCESS or t.get('motor_vehicle') in BAD_ACCESS or t.get('motorcar') in BAD_ACCESS: continue
    g = e.get('geometry') or []
    if len(g) < 2: continue
    ways.append((e['id'], t, [(p['lon'], p['lat']) for p in g]))
print('ways', len(ways), file=sys.stderr)

out = {}
for f in cells:
    p = f['properties']; poly = shape(f['geometry']); la0, lo0 = cen(f)
    kx = 111320 * math.cos(math.radians(la0)); ky = 110540
    prj = lambda x, y, z=None: ((x - lo0) * kx, (y - la0) * ky)
    P = transform(prj, poly)
    best = None
    for wid, t, coords in ways:
        # cheap bbox reject
        if min(abs(c[1] - la0) for c in coords) * ky > MAX_M + 400 and False: pass
        L = transform(prj, LineString(coords))
        d = P.distance(L)
        if d <= MAX_M and (best is None or d < best[0]):
            best = (d, wid, t, L)
    if best is None:
        out[p['id']] = {'fallback': True, 'label': 'site centre, no mapped access', 'lat': round(la0, 5), 'lon': round(lo0, 5)}
        continue
    d, wid, t, L = best
    a, b = nearest_points(P, L)
    x, y = b.x, b.y
    out[p['id']] = {
        'lat': round(la0 + y / ky, 5), 'lon': round(lo0 + x / kx, 5),
        'dist_m': int(round(d)), 'highway': t.get('highway'), 'name': t.get('name') or t.get('ref') or '',
        'osm_way': wid, 'fallback': False,
    }
meta = {
    'method': 'Nearest point on the nearest public road (OSM highway=' + OK.replace('|', '/') + '; access not private/no) to the 200 m cell polygon, within %d m' % MAX_M,
    'source': 'OpenStreetMap contributors (ODbL), via Overpass API mirror ' + URL,
    'osm_timestamp': data.get('osm3s', {}).get('timestamp_osm_base'),
    'built': datetime.date.today().isoformat(),
    'note': 'A public road point is not permission to enter adjoining land. Check tenure and access before leaving the road.',
    'fallback_label': 'site centre, no mapped access',
}
json.dump({'meta': meta, 'cells': out}, open(os.path.join(ROOT, 'data/access_points.json'), 'w'), separators=(',', ':'))
fb = [k for k, v in out.items() if v['fallback']]
ds = sorted(v['dist_m'] for v in out.values() if not v['fallback'])
print('cells', len(out), 'fallback', len(fb), fb, 'median_m', ds[len(ds)//2] if ds else None, 'max_m', ds[-1] if ds else None)
