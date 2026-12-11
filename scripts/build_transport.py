#!/usr/bin/env python3
"""Build data/hotspot_transport.json: per ranked-hotspot "Transport & matrix" inference + flow path geometry.
Offline at runtime: everything is baked here at build time. Heuristic, INFERRED (never a measurement).

Inputs (all local or fetched once at build time and baked):
  hotspots.geojson            cell box, material, stream name/order/perenniality, slope_deg, elev_m, indicators (host unit text)
  geology.geojson             GSQ detailed surface geology polygons (dom_rock class, ru_name unit name)  [private app bundle]
  creeks.geojson              QLD watercourse lines, stream order >= 3                                   [private app bundle]
  GSQ WaterCoursesAndBodies/33  stream order 2 lines, fetched at build time (the same service the app uses) to complete the network
  lava.geojson                lava-flow connectivity zones (names the flow for basalt-gem cells)           [private app bundle]
  minocc_local.geojson        GSQ MinOcc occurrences (gold / manganese source = recorded occurrences)
  AWS Terrarium DEM z14 tiles (the same DEM the app uses for 3D terrain): elevation, gradient, creek-line orientation
"""
import json, math, os, sys, io, urllib.request, urllib.parse, collections, concurrent.futures as cf
import numpy as np
from PIL import Image
from shapely.geometry import Polygon, LineString, Point, shape, MultiPolygon, box as sbox
from shapely.ops import unary_union, nearest_points
from shapely.strtree import STRtree
from shapely.prepared import prep
from shapely import make_valid

PRIV = '/workspace/fossick-private-app/app/data/'
PUB = sys.argv[1] if len(sys.argv) > 1 else '/workspace/geofossick/site-publish'
CACHE = '/workspace/geofossick/build-transport/'
os.makedirs(CACHE + 'dem', exist_ok=True)
LAT0, LON0 = -26.5, 152.7
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110574.0
def xy(lon, lat): return ((lon - LON0) * KX, (lat - LAT0) * KY)
def ll(x, y): return (LON0 + x / KX, LAT0 + y / KY)
# ---- thresholds (documented in the output meta) ----
R_CREEK = 120.0      # m: a cell is "on" a mapped creek if the nearest line is within this
SLOPE_MATRIX = 6.0   # deg: lithology-hosted cell on the source unit, off-creek: below = in matrix, at/above = shed nearby
SLOPE_MATRIX_MIN = 5.0  # deg: recorded-occurrence cells (gold/manganese)
SLOPE_ALLUV_MAX = 8.0   # deg: steeper than this beside a creek = colluvial bank, not alluvial
ORDER_ALLUV = 4      # stream order at/above which (or perennial) a creek on source rock counts as alluvial transport
TRACE_MAX = 4000.0   # m: max upstream tracing
CAP_IN_UNIT = 1500.0 # m: when the cell is on the source unit, source reach is capped at this
FAR_SRC = 3000.0
MIN_ALLUV_SRC = 150.0
CELL_SRC_FRAC = 0.30 # fraction of the 200 m cell on source-class polygons => "on the source unit"

# ---------------- DEM ----------------
Z = 14
def tile_xy(lon, lat):
    n = 2 ** Z; px = (lon + 180) / 360 * n * 256; py = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n * 256
    return px, py
_tiles = {}
def get_tile(tx, ty):
    k = (tx, ty)
    if k in _tiles: return _tiles[k]
    f = f'{CACHE}dem/{Z}_{tx}_{ty}.png'
    if not os.path.exists(f):
        u = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png'
        for a in range(3):
            try: open(f, 'wb').write(urllib.request.urlopen(u, timeout=60).read()); break
            except Exception as e:
                if a == 2: raise
    a = np.asarray(Image.open(f).convert('RGB')).astype(np.float32)
    _tiles[k] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    return _tiles[k]
def dem(lon, lat):
    px, py = tile_xy(lon, lat); px -= .5; py -= .5
    x0, y0 = int(math.floor(px)), int(math.floor(py)); fx, fy = px - x0, py - y0
    def g(ix, iy): return get_tile(ix // 256, iy // 256)[iy % 256, ix % 256]
    return float((g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy)
def demxy(x, y): return dem(*ll(x, y))
def prefetch(bboxes):
    need = set()
    for (w, s, e, n) in bboxes:
        x0, y1 = tile_xy(w, s); x1, y0 = tile_xy(e, n)
        for tx in range(int(x0 // 256), int(x1 // 256) + 1):
            for ty in range(int(y0 // 256), int(y1 // 256) + 1): need.add((tx, ty))
    print('DEM tiles needed', len(need)); sys.stdout.flush()
    with cf.ThreadPoolExecutor(8) as ex: list(ex.map(lambda k: get_tile(*k), sorted(need)))
def gradient(x, y, h=30.0):
    dzdx = (demxy(x + h, y) - demxy(x - h, y)) / (2 * h); dzdy = (demxy(x, y + h) - demxy(x, y - h)) / (2 * h)
    return dzdx, dzdy   # ascent direction = (dzdx, dzdy)

# ---------------- data ----------------
H = json.load(open(PUB + '/data/hotspots.geojson'))['features']
cells = []
for f in H:
    p = f['properties']
    if p['kind'] != 'hotspot': continue
    r = f['geometry']['coordinates'][0][:-1]
    lon = sum(q[0] for q in r) / len(r); lat = sum(q[1] for q in r) / len(r)
    cx, cy = xy(lon, lat)
    poly = Polygon([xy(*q) for q in r])
    cells.append(dict(p=p, lon=lon, lat=lat, x=cx, y=cy, box=poly))
print('hotspot cells', len(cells))
prefetch([(c['lon'] - .045, c['lat'] - .045, c['lon'] + .045, c['lat'] + .045) for c in cells])

# geology
GEO = json.load(open(PRIV + 'geology.geojson'))['features']
geo_polys, geo_props = [], []
for f in GEO:
    cs = f['geometry']['coordinates']
    try: pg = Polygon([xy(*q) for q in cs[0]], [[xy(*q) for q in h] for h in cs[1:]])
    except Exception: continue
    if not pg.is_valid: pg = make_valid(pg)
    if pg.is_empty: continue
    geo_polys.append(pg); geo_props.append(f['properties'])
geo_tree = STRtree(geo_polys)
def unit_at(pt):
    idx = geo_tree.query(pt, predicate='intersects'); best = None
    for i in idx:
        if geo_props[i]['dom_rock'] == 'WATER BODIES': continue
        if best is None or geo_polys[i].area < geo_polys[best].area: best = i
    return None if best is None else geo_props[best]
MAFIC = {'BASALT', 'MAFITES (LAVAS, CLASTICS & HIGH-LEVEL INTRUSIVES)', 'MIXED SEDIMENTARY ROCKS AND MAFITES', 'MIXED MAFITES AND FELSITES (MAINLY VOLCANICS)'}
FELSIC = {'FELSITES (LAVAS, CLASTICS & HIGH-LEVEL INTRUSIVES)', 'MIXED SEDIMENTARY ROCKS AND FELSITES', 'MIXED MAFITES AND FELSITES (MAINLY VOLCANICS)'}
MAT = {
  'Sapphire': dict(fam='lith', cls={'BASALT'}, lava=True, cap=True),
  'Zircon': dict(fam='lith', cls=MAFIC, lava=True),
  'Megacrysts / spinel / garnet': dict(fam='lith', cls=MAFIC, lava=True),
  'Quartz crystal / smoky quartz': dict(fam='lith', cls={'GRANITOID'}),
  'Thunder eggs / geodes': dict(fam='lith', cls=FELSIC), 'Agate / chalcedony': dict(fam='lith', cls=FELSIC),
  'Rhyolite (spherulitic / rainforest jasper)': dict(fam='lith', cls=FELSIC),
  'Gold': dict(fam='occ', code='Au', name='gold'), 'Manganese minerals': dict(fam='occ', code='Mn', name='manganese'),
}
SRC = {}
def src_for(mat):
    cl = frozenset(MAT[mat]['cls'])
    if cl not in SRC:
        gs = [geo_polys[i] for i, pr in enumerate(geo_props) if pr['dom_rock'] in cl]
        u = unary_union(gs); SRC[cl] = (u, prep(u), STRtree(gs), gs, [pr for pr in geo_props if pr['dom_rock'] in cl])
    return SRC[cl]
# lava zones
LAVA = json.load(open(PRIV + 'lava.geojson'))['features']
lava = []
for f in LAVA:
    g = shape(f['geometry']); gp = unary_union([make_valid(Polygon([xy(*q) for q in poly.exterior.coords])) for poly in (g.geoms if g.geom_type == 'MultiPolygon' else [g])])
    if not gp.is_valid: gp = make_valid(gp)
    lava.append((gp, f['properties']))
# MinOcc
OCC = json.load(open(PUB + '/data/minocc_local.geojson'))['features']
def codes(p): return [t.split('(')[0].strip() for t in (p.get('all_commodities') or '').split(';') if t.strip()]
occ_by = {}
for code in ('Au', 'Mn'):
    L = []
    for f in OCC:
        p = f['properties']
        if code in codes(p) or (code == 'Au' and p.get('main_commodity') == 'GOLD') or (code == 'Mn' and p.get('main_commodity') == 'MANGANESE'):
            lon, lat = f['geometry']['coordinates']; x, y = xy(lon, lat); L.append(dict(x=x, y=y, lon=lon, lat=lat, p=p))
    occ_by[code] = L

# ---------------- hydro network ----------------
lines = []   # dict(pts=[(x,y)], order, per, name)
for f in json.load(open(PRIV + 'creeks.geojson'))['features']:
    p = f['properties']; lines.append(dict(ll=f['geometry']['coordinates'], order=p.get('order') or 3, per=p.get('per'), name=p.get('name'), src='creeks.geojson'))
def fetch_o2():
    U = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/InlandWaters/WaterCoursesAndBodies/MapServer/33/query'
    tiles = set()
    for c in cells:
        for dx in (-.045, .045):
            for dy in (-.045, .045): tiles.add((math.floor((c['lon'] + dx) / .1), math.floor((c['lat'] + dy) / .1)))
    got = []
    for (tx, ty) in sorted(tiles):
        off = 0
        while True:
            q = {'f': 'geojson', 'where': 'stream_order=2', 'geometry': f'{tx*.1},{ty*.1},{tx*.1+.1},{ty*.1+.1}', 'geometryType': 'esriGeometryEnvelope', 'inSR': '4326', 'spatialRel': 'esriSpatialRelIntersects',
                 'outFields': 'name,perenniality,stream_order', 'outSR': '4326', 'maxAllowableOffset': '0.00004', 'resultOffset': str(off), 'resultRecordCount': '1000'}
            fn = CACHE + f'o2_{tx}_{ty}_{off}.json'
            if os.path.exists(fn): d = json.load(open(fn))
            else:
                try: d = json.load(urllib.request.urlopen(U + '?' + urllib.parse.urlencode(q), timeout=120)); json.dump(d, open(fn, 'w'))
                except Exception as e: print('o2 fetch failed', tx, ty, e); break
            fs = d.get('features', []); got += fs
            if len(fs) < 1000 and not d.get('exceededTransferLimit'): break
            off += len(fs)
            if not fs: break
    return got
o2 = fetch_o2(); seen = set(); n2 = 0
for f in o2:
    g = f['geometry']
    if not g: continue
    parts = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
    for pts in parts:
        key = (round(pts[0][0], 5), round(pts[0][1], 5), round(pts[-1][0], 5), round(pts[-1][1], 5), len(pts))
        if key in seen or len(pts) < 2: continue
        seen.add(key); n2 += 1
        pr = f['properties']; lines.append(dict(ll=pts, order=2, per=pr.get('perenniality'), name=pr.get('name'), src='GSQ hydro (order 2)'))
print('lines: order>=3 from creeks.geojson', len(lines) - n2, '+ order-2 from GSQ', n2); sys.stdout.flush()
# keep only lines within 6 km of any cell
cb = unary_union([Point(c['x'], c['y']).buffer(6000) for c in cells]); cbp = prep(cb)
NL = []
for l in lines:
    pts = [xy(*q[:2]) for q in l['ll']]
    ls = LineString(pts)
    if not cbp.intersects(ls): continue
    l['pts'] = pts; l['ls'] = ls; NL.append(l)
lines = NL; print('lines near cells', len(lines))
# node snapping + DEM orientation (start = upstream after orientation)
nodes = []; nhash = {}
def node_id(x, y):
    gx, gy = int(x // 15), int(y // 15)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for i in nhash.get((gx + dx, gy + dy), []):
                if math.hypot(nodes[i][0] - x, nodes[i][1] - y) <= 12: return i
    nodes.append((x, y)); nhash.setdefault((gx, gy), []).append(len(nodes) - 1); return len(nodes) - 1
def z_in(ls, from_end, d=35.0):
    L = ls.length; s = min(d, L / 2) if not from_end else L - min(d, L / 2)
    p = ls.interpolate(s); return demxy(p.x, p.y)
amb = 0
for l in lines:
    z0, z1 = z_in(l['ls'], False), z_in(l['ls'], True)
    if z1 > z0 + 1.0: l['pts'] = l['pts'][::-1]; l['ls'] = LineString(l['pts'])   # digitised upstream->? reversed so start is the high end
    elif abs(z1 - z0) <= 1.0: l['amb'] = True; amb += 1
    l['up'] = node_id(*l['pts'][0]); l['down'] = node_id(*l['pts'][-1])
print('lines with ambiguous (flat) orientation', amb, 'of', len(lines))
down_at = collections.defaultdict(list)
for i, l in enumerate(lines): down_at[l['down']].append(i)
ltree = STRtree([l['ls'] for l in lines])

def trace_up(li, s):
    """upstream path (list of (x,y)) from distance s along line li, up to TRACE_MAX; returns pts, cumulative lengths, names"""
    l = lines[li]; ls = l['ls']; sub = [ (ls.interpolate(s).x, ls.interpolate(s).y) ]
    # vertices before s, walking backwards
    acc = 0.0; vs = list(ls.coords); cum = [0.0]
    for a, b in zip(vs[:-1], vs[1:]): cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    for k in range(len(vs) - 1, -1, -1):
        if cum[k] < s - 0.01: sub.append(vs[k])
    path = sub; visited = {li}; cur = li
    names = [l['name'] or None]; orders = [l['order']]
    def plen(pp): return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pp[:-1], pp[1:]))
    while plen(path) < TRACE_MAX:
        un = lines[cur]['up']
        cand = [j for j in down_at.get(un, []) if j not in visited]
        if not cand: break
        j = max(cand, key=lambda j: (lines[j]['order'], lines[j]['ls'].length)); visited.add(j); cur = j
        pp = list(reversed(lines[j]['pts'])); path = path + pp[1:] if math.hypot(pp[0][0] - path[-1][0], pp[0][1] - path[-1][1]) < 30 else path + pp
        names.append(lines[j]['name']); orders.append(lines[j]['order'])
    return path, names, orders
def resample(path, step=50.0):
    ls = LineString(path); L = ls.length; out = []; d = 0.0
    while d < L: p = ls.interpolate(d); out.append((d, p.x, p.y)); d += step
    p = ls.interpolate(L); out.append((L, p.x, p.y)); return ls, out

def compass(dx, dy):
    b = (math.degrees(math.atan2(dx, dy)) + 360) % 360
    return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][int((b + 22.5) // 45) % 8], b
def fdist(m): return ('~%d m' % (round(m / 10) * 10)) if m < 1000 else ('~%.1f km' % (m / 1000))
def host_unit(c):
    for s in c['p']['indicators']:
        if s.startswith('Geology: '):
            t = s[9:]; return t.split(' (')[0].strip()
    return None
def simp(path, step=18.0):
    out = [path[0]]
    for q in path[1:-1]:
        if math.hypot(q[0] - out[-1][0], q[1] - out[-1][1]) >= step: out.append(q)
    out.append(path[-1]); return [[round(a, 5), round(b, 5)] for a, b in (ll(*q) for q in out)]

res = {}; diffs = []; slopes_dem = []
for c in cells:
    p = c['p']; cfg = MAT[p['material']]; P = Point(c['x'], c['y'])
    zP = demxy(c['x'], c['y']); diffs.append(zP - (p['elev_m'] or zP))
    gx, gy = gradient(c['x'], c['y']); slope_dem = math.degrees(math.atan(math.hypot(gx, gy))); slopes_dem.append((slope_dem, p['slope_deg']))
    slope = p['slope_deg'] if p['slope_deg'] is not None else slope_dem
    asc = (gx, gy); anorm = math.hypot(*asc) or 1.0
    # nearest mapped creek
    li = int(ltree.nearest(P)); dC = lines[li]['ls'].distance(P); onC = dC <= R_CREEK; L = lines[li]
    order = L['order'] if onC else None; per = (L['per'] or '') if onC else ''
    major = onC and (L['order'] >= ORDER_ALLUV or 'perennial' == per.lower())
    unit_host = host_unit(c); notes = []; srcname = None; sp = None; kind = None; path = None; label = None; conf = 'low'; dirtxt = None; along = None; ptxt = None
    tp = None; unresolved = False
    if onC:
        s = L['ls'].project(P); tp, tnames, tords = trace_up(li, s)
        if len(tp) < 2 or LineString(tp).length < 5: tp = None
        else: tls, samp = resample(tp)
    # ===================== lithology-hosted =====================
    if cfg['fam'] == 'lith':
        su, sup, stree, sgs, sprops = src_for(p['material'])
        frac = c['box'].intersection(su).area / c['box'].area; onSrc = frac >= CELL_SRC_FRAC
        # source unit name at/near cell
        def uname(pt):
            gi = stree.query(pt.buffer(1), predicate='intersects')
            if len(gi): 
                i = gi[0]; return sgs and None
            return None
        hostname = unit_host or (unit_at(P) or {}).get('ru_name')
        lz = None
        if cfg.get('lava'):
            best = None
            for gp, pr in lava:
                if 'Megacrysts / spinel / garnet' not in pr['materials']: continue
                d = gp.distance(P)
                if best is None or d < best[0]: best = (d, pr)
            if best and best[0] <= 2000: lz = best
        def lava_txt():
            if not lz: return ''
            pr = lz[1]; return ' [lava-flow zone %s: %s, %s%s]' % (pr['id'], '/'.join(pr['units']), pr['rock_class'], '' if lz[0] == 0 else ', %d m away' % lz[0])
        if onSrc:
            srcunit = hostname or 'source unit'
            if major and slope <= SLOPE_ALLUV_MAX and tp:
                # walk upstream while inside the source unit
                end = 0.0; inside_all = True; endp = (c['x'], c['y'])
                for d, xx, yy in samp:
                    if sup.contains(Point(xx, yy)) or su.distance(Point(xx, yy)) < 40: end = d; endp = (xx, yy)
                    elif d > 200: break
                end = min(end, CAP_IN_UNIT)
                if end < MIN_ALLUV_SRC and L.get('amb'):
                    label = 'alluvial'; sp = (c['x'], c['y']); unresolved = True; conf = 'low'
                    notes.append('perennial/major creek with a flat reach: the DEM cannot orient it, so the upstream source reach is not resolved (alluvial reworking assumed from stream size)')
                elif end < MIN_ALLUV_SRC: label = 'shed'; sp = (c['x'], c['y']); notes.append('creek is major but the source reach is < 150 m, so short transport')
                else:
                    label = 'alluvial'; kind = 'creek'
                    q = tls.interpolate(end); sp = (q.x, q.y); along = end
                    path = [(xx, yy) for d, xx, yy in samp if d <= end]; path = path[::-1] + [(c['x'], c['y'])]
                    conf = 'moderate'
                nm = (L['name'] or 'unnamed order-%d creek' % L['order'])
                ptxt = 'on %s (%s) in %s order-%d %s creek, %d m away, slope %.1f°' % (srcunit, 'source-class unit', nm, L['order'], (L['per'] or '').lower(), dC, slope)
            elif onC and L['order'] <= 3 and slope <= SLOPE_ALLUV_MAX and tp and slope < SLOPE_MATRIX + 4:
                end = 0.0; endp = (c['x'], c['y'])
                for d, xx, yy in samp:
                    if sup.contains(Point(xx, yy)) or su.distance(Point(xx, yy)) < 40: end = d; endp = (xx, yy)
                    elif d > 200: break
                end = min(end, 600.0)
                label = 'shed'
                if end >= 100:
                    kind = 'creek'; q = tls.interpolate(end); sp = (q.x, q.y); along = end
                    path = [(xx, yy) for d, xx, yy in samp if d <= end]; path = path[::-1] + [(c['x'], c['y'])]; conf = 'moderate'
                else: sp = (c['x'], c['y'])
                nm = (L['name'] or 'unnamed order-%d creek' % L['order'])
                ptxt = 'on %s (source-class unit), beside %s (order %d, %d m), slope %.1f°' % (srcunit, nm, L['order'], dC, slope)
            else:
                # off a (major) creek: slope decides; uphill 250 m inside the unit
                if slope < SLOPE_MATRIX:
                    label = 'matrix'; sp = (c['x'], c['y']); conf = 'moderate' if frac >= .6 and not cfg.get('cap') else 'low'
                    ptxt = 'on %s (source-class unit, %d%% of cell), slope %.1f° (gentle), no major creek within %d m' % (srcunit, round(frac * 100), slope, R_CREEK)
                else:
                    label = 'shed'; kind = 'direct'
                    up = (c['x'] + asc[0] / anorm * 250, c['y'] + asc[1] / anorm * 250); sp = up if (sup.contains(Point(*up)) and demxy(*up) >= zP + 3) else (c['x'], c['y'])
                    if sp != (c['x'], c['y']): path = [sp, (c['x'], c['y'])]; conf = 'moderate'
                    else: kind = None
                    ptxt = 'on %s (source-class unit), slope %.1f° (steep enough for downslope creep), no major creek within %d m' % (srcunit, slope, R_CREEK)
            srcname = srcunit + lava_txt()
        else:
            # not on source unit: trace upstream to the first entry into the source class, else nearest uphill source polygon
            found = None
            if onC and tp:
                for d, xx, yy in samp:
                    if sup.contains(Point(xx, yy)) or su.distance(Point(xx, yy)) < 40: found = (d, xx, yy); break
            if found:
                label = 'alluvial'; kind = 'creek'; along = found[0]; sp = (found[1], found[2]); conf = 'moderate'
                path = [(xx, yy) for d, xx, yy in samp if d <= found[0]][::-1] + [(c['x'], c['y'])]
                nm = (L['name'] or 'unnamed order-%d creek' % L['order'])
                ptxt = 'cell is not on the source class; %s (order %d, %d m) traced %s upstream to where it enters the source unit' % (nm, L['order'], dC, fdist(found[0]))
            else:
                a, b = nearest_points(P, su); sd = P.distance(su); sp = (b.x, b.y); zS = demxy(*sp)
                if sd > FAR_SRC:
                    unresolved = True; sp = (c['x'], c['y']); conf = 'low'
                    label = 'alluvial' if (major and slope <= SLOPE_ALLUV_MAX) else ('matrix' if slope < SLOPE_MATRIX else 'shed')
                    ptxt = 'no source-class unit within %s in the bundled geology (nearest is %s away), so the source is not resolved; label from slope %.1f deg%s only' % (fdist(FAR_SRC), fdist(sd), slope, ' and a major creek' if label == 'alluvial' else '')
                else:
                    label = 'shed' if (sd <= 1000) else 'alluvial' if onC else 'shed'; kind = 'direct'
                    path = [sp, (c['x'], c['y'])]; conf = 'low'
                    ptxt = 'nearest source-class unit is %s away%s; %s' % (fdist(sd), ' (%+d m elevation)' % round(zS - zP), 'no mapped creek connects it' if not onC else 'trace upstream did not reach it within %d km' % (TRACE_MAX / 1000))
            si = stree.query(Point(*sp).buffer(5), predicate='intersects'); srcname = None
            u = unit_at(Point(*sp).buffer(3)) if True else None
            srcname = ((u or {}).get('ru_name') or 'source unit') + lava_txt()
            if unresolved: srcname = 'not resolved (host unit: %s)' % (hostname or 'unknown') + lava_txt()
        if cfg.get('cap'): conf = 'low'; notes.append('sapphire cells are ranked on a permissive basalt host only (see cap note)')
    # ===================== recorded-occurrence families =====================
    else:
        cand = [o for o in occ_by[cfg['code']] if math.hypot(o['x'] - c['x'], o['y'] - c['y']) <= 3000]
        for o in cand: o['d'] = math.hypot(o['x'] - c['x'], o['y'] - c['y'])
        cand.sort(key=lambda o: o['d']); d0 = cand[0]['d'] if cand else None
        hostname = unit_host or (unit_at(P) or {}).get('ru_name'); chosen = None
        if major and slope <= SLOPE_ALLUV_MAX and tp:
            best = None
            for o in cand:
                dd = tls.distance(Point(o['x'], o['y']))
                if dd <= 250:
                    al = tls.project(Point(o['x'], o['y']))
                    if best is None or al < best[0]: best = (al, o)
            if best and best[0] >= MIN_ALLUV_SRC: chosen = best[1]; along = best[0]; label = 'alluvial'; kind = 'creek'; conf = 'moderate'
        if chosen is None:
            if d0 is not None and d0 <= 250 and slope < SLOPE_MATRIX_MIN and not major: label = 'matrix'; chosen = cand[0]; conf = 'moderate'
            elif d0 is not None:
                up = [o for o in cand if demxy(o['x'], o['y']) >= zP + 3]
                chosen = (up[0] if up and up[0]['d'] <= 1500 else cand[0]); label = 'shed' if chosen['d'] <= 1500 else 'alluvial' if major else 'shed'
                kind = 'direct'; conf = 'moderate' if chosen['d'] <= 400 else 'low'
            else: label = 'shed'; chosen = None; conf = 'low'
        if chosen:
            sp = (chosen['x'], chosen['y'])
            if kind == 'direct' and cand and chosen is not cand[0]: notes.append('the nearest occurrence (%s away) is not uphill of the cell, so the nearest occurrence that is at least 3 m higher is used as the source' % fdist(cand[0]['d']))
            if kind == 'creek':
                al = along; path = [(xx, yy) for d, xx, yy in resample(tp)[1] if d <= al][::-1] + [(c['x'], c['y'])]
            elif kind == 'direct': path = [sp, (c['x'], c['y'])]
            pr = chosen['p']
            srcname = 'recorded %s: %s (%s%s)' % (cfg['name'], (pr.get('occur_name') or 'unnamed').title(), (pr.get('mine_status') or pr.get('site_type') or '').lower(), ', ' + pr['work_extent'].lower() if pr.get('work_extent') else '')
            if hostname: srcname += ' in ' + hostname
        else: sp = (c['x'], c['y']); srcname = 'no recorded %s occurrence within 3 km' % cfg['name']
        nm = (L['name'] or 'unnamed order-%d creek' % L['order']) if onC else None
        ptxt = ('nearest recorded %s occurrence %s away' % (cfg['name'], fdist(d0)) if d0 is not None else 'no recorded occurrence in 3 km') + ', slope %.1f°' % slope + ((', %s (order %d, %s) %d m away' % (nm, L['order'], (L['per'] or '').lower(), dC)) if onC else ', no mapped creek within %d m' % R_CREEK)
    # ---------- direction text ----------
    dx, dy = sp[0] - c['x'], sp[1] - c['y']; straight = math.hypot(dx, dy)
    if unresolved: dirtxt = 'not resolved from the bundled data'
    elif label == 'matrix' and straight < 60: dirtxt = 'at this spot'
    elif straight < 60: dirtxt = 'at or within ~60 m of this cell'
    else:
        cp, bear = compass(dx, dy); zS = demxy(*sp); rel = zS - zP
        if kind == 'creek': dirtxt = 'upstream to the %s, %s along the creek' % (cp, fdist(along))
        elif rel >= 3: dirtxt = 'upslope to the %s, %s' % (cp, fdist(straight))
        else: dirtxt = 'to the %s, %s (not clearly uphill by DEM, %+d m)' % (cp, fdist(straight), round(rel))
    if kind == 'creek': pk = 'creek'; plabel = 'along ' + (L['name'] or 'unnamed order-%d creek' % L['order']) + ' (mapped drainage, flow direction from DEM)'
    elif kind == 'direct': pk = 'direct'; plabel = 'direct (no mapped drainage)'
    else: pk = None; plabel = None
    if L.get('amb') and onC: notes.append('creek orientation flat/ambiguous in the DEM')
    why = ptxt + ('; ' + '; '.join(notes) if notes else '')
    if kind and straight >= 60 and kind != 'creek': why += '; direction by DEM ascent / nearest source, no flow-direction data'
    LAB = {'matrix': 'Likely in matrix (in situ)', 'shed': 'Likely shed nearby (eluvial/colluvial, short transport)', 'alluvial': 'Likely washed downstream (alluvial)'}
    res[p['id']] = dict(label=label, text=LAB[label], conf=conf, dir=dirtxt, src=srcname, why=why, kind=pk, plabel=plabel,
        src_pt=[round(v, 5) for v in ll(*sp)] if (label != 'matrix' and straight >= 60) else None, cell_pt=[round(c['lon'], 5), round(c['lat'], 5)],
        path=simp(path) if (path and len(path) >= 2 and straight >= 60) else None, along_m=round(along) if along else None, straight_m=round(straight), slope=slope,
        dem_elev=round(zP, 1), stream=(L['name'] if onC else None), creek_order=(L['order'] if onC else None), creek_dist_m=round(dC))
    print(p['id'], label, conf, '|', dirtxt, '|', (srcname or '')[:70], '| creek', onC, round(dC)); sys.stdout.flush()

meta = dict(schema='geofossick.hotspot-transport/1', built='2026-12-11',
  basis='INFERRED per-cell heuristic from bundled data; not a measurement, no flow rates or depths.',
  signals={'geology': 'GSQ detailed surface geology polygons (dom_rock class) from the private-app bundle; source class per material in MAT table of the build script',
           'creeks': 'creeks.geojson (QLD watercourse lines, order >= 3) + GSQ hydro layer 33 order-2 lines fetched at build time', 'flow_direction': 'AWS Terrarium DEM z14 (elevation at creek line ends orients each line downstream); lines flat within 1 m keep digitised order',
           'uphill': 'DEM gradient (60 m central difference)', 'lava_flow_names': 'lava.geojson zones containing the Megacrysts material, used to name the flow for basalt-gem cells', 'occurrences': 'minocc_local.geojson (gold Au / manganese Mn) for recorded-occurrence cells'},
  thresholds=dict(R_CREEK_m=R_CREEK, SLOPE_MATRIX_deg=SLOPE_MATRIX, SLOPE_MATRIX_MIN_occ_deg=SLOPE_MATRIX_MIN, SLOPE_ALLUV_MAX_deg=SLOPE_ALLUV_MAX, ORDER_ALLUV=ORDER_ALLUV, TRACE_MAX_m=TRACE_MAX, CAP_IN_UNIT_m=CAP_IN_UNIT, CELL_SRC_FRAC=CELL_SRC_FRAC),
  scope='ranked hotspot cells only (68); unworked-ground cells not covered')
json.dump(dict(meta=meta, cells=res), open(PUB + '/data/hotspot_transport.json', 'w'), separators=(',', ':'))
print('labels', collections.Counter(v['label'] for v in res.values()), 'conf', collections.Counter(v['conf'] for v in res.values()), 'with path', sum(1 for v in res.values() if v['path']))
print('DEM vs cell elev_m: median |diff| %.1f m, max %.1f m' % (np.median(np.abs(diffs)), np.max(np.abs(diffs))))
sd = np.array([(a, b) for a, b in slopes_dem if b is not None]); print('DEM slope (60 m) vs cell slope_deg: median |diff| %.1f deg (cell slope is from a finer source; informational)' % np.median(np.abs(sd[:, 0] - sd[:, 1])))
print('bytes', os.path.getsize(PUB + '/data/hotspot_transport.json'))
