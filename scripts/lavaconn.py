"""Shared lava-flow connectivity signal (spec: specs/LAVA_FLOW_CONNECTIVITY.md). Used by build_composite_signals.py (core 100 cells)
and build_hotspot_grid.py (expanded SEQ + Stanthorpe grid). The phone runs the same rules in areacore.js for opt-in Find Log lifts."""
import json, math, os
from shapely.geometry import shape, Point, LineString
from shapely.strtree import STRtree
GEM_RX = ('SAPPHIRE', 'ZIRCON', 'SPINEL', 'MEGACRYST', 'AGATE', 'CHALCEDONY')
ALLUVIAL = ('SAPPHIRE', 'ZIRCON', 'MEGACRYST', 'SPINEL')
PROTECTED = 'National park/conservation'
def is_protected(legal):
    L = [str(x) for x in (legal or [])]
    gpa = any('General Permission Area' in x or 'fossicking area' in x.lower() for x in L)
    return any(PROTECTED in x for x in L) or (any('State forest' in x for x in L) and not gpa)
def gem_class(m):
    u = str(m or '').upper(); return any(w in u for w in GEM_RX) and 'GOLD' not in u
def alluvial_class(m):
    u = str(m or '').upper(); return any(w in u for w in ALLUVIAL) and 'GOLD' not in u
class LavaConn:
    def __init__(self, root, side_path=None):
        self.root = root
        self.graph = json.load(open(os.path.join(root, 'data/lavaflow_connectivity.json')))
        lava = json.load(open(os.path.join(root, 'data/lavaflow_groups.geojson')))['features']
        self.G = [(shape(f['geometry']).buffer(0), f['properties']) for f in lava]
        self.gtree = STRtree([g for g, _ in self.G])
        self.into = {}
        for a, b, t, d, w in self.graph['edges']:
            self.into.setdefault(b, []).append((a, t, d, w))
            if t != 'down': self.into.setdefault(a, []).append((b, t, d, w))
        self.ev = {k for k, v in self.graph['nodes'].items() if v['gem5'] > 0}
        side = json.load(open(side_path or '/workspace/geofossick/rel28d/stage1/reaches.json'))
        R = []
        for r in side['reaches']:
            c = r['c']; x, y = c[0], c[1]; pts = [(x / 1e4, y / 1e4)]
            for k in range(2, len(c), 2): x += c[k]; y += c[k + 1]; pts.append((x / 1e4, y / 1e4))
            R.append(LineString(pts) if len(pts) > 1 else None)
        self.rl = []  # (line, gid, a0, a1)
        for gid, rows in side['down'].items():
            for rid, a0, a1 in rows:
                if R[rid] is not None: self.rl.append((R[rid], gid, a0, a1))
        self.rtree = STRtree([x[0] for x in self.rl])
        self.down_cells = {}
    def src(self):
        return [s['name'] + ' (' + s['licence'] + '; ' + s['data_as_of'] + ')' for s in self.graph['meta']['sources']]
    def signal(self, lon, lat, material, legal, cell_id=None, evidence=None):
        ev = self.ev if evidence is None else evidence
        pt = Point(lon, lat); inside = [self.G[int(i)][1] for i in self.gtree.query(pt) if self.G[int(i)][0].contains(pt)]
        gid = inside[0]['group_id'] if inside else None; field = inside[0].get('lava_field') if inside else None
        best = (0.0, None, None, None, None)
        for p in inside:
            g = p['group_id']
            if g in ev and 1.0 > best[0]: best = (1.0, 'inside', g, None, None)
            for a, t, d, w in self.into.get(g, []):
                if a in ev and w > best[0]: best = (w, t, a, d if t != 'down' else None, d if t == 'down' else None)
        if alluvial_class(material):
            kx = 111320 * math.cos(math.radians(lat))
            for i in self.rtree.query(pt.buffer(0.004)):
                line, g, a0, a1 = self.rl[int(i)]
                dd = line.distance(pt)
                if dd * kx > 300: continue
                f = line.project(pt) / (line.length or 1); along = max(0.0, a0 + (a1 - a0) * f)
                if along > 15: continue
                if cell_id is not None:
                    lst = self.down_cells.setdefault(g, {})
                    if cell_id not in lst or along < lst[cell_id]: lst[cell_id] = round(along, 2)
                if g in ev:
                    w = 0.7 * math.exp(-along / 5)
                    if w > best[0]: best = (w, 'down', g, None, round(along, 2))
        return {'group_id': gid, 'field': field, 'signal': round(best[0], 3), 'via': best[1], 'from_gid': best[2], 'gap_km': best[3], 'along_km': best[4]}
    def describe(self, s, nearg=None):
        n = self.graph['nodes']
        if not s['via']: return None
        f = s['from_gid']; fn = (n.get(f) or {}).get('name', f)
        if s['via'] == 'inside': return 'Lies on %s (%s), which has %d GSQ MinOcc gem record(s) within 5 km (data to July 2020, stale).' % (fn, f, n[f]['gem5'])
        if s['via'] == 'field': return 'Sibling flow of %s (%s) in the same lava field (gap %.1f km, weight %.2f); %s has %d gem record(s) within 5 km.' % (fn, f, s['gap_km'] or 0, s['signal'], f, n[f]['gem5'])
        if s['via'] == 'unit': return 'Same GSQ unit and age as %s (%s), %.1f km away (weight %.2f); %s has %d gem record(s) within 5 km.' % (fn, f, s['gap_km'] or 0, s['signal'], f, n[f]['gem5'])
        return 'Downstream of %s (%s): %.1f km along the creek from where it leaves the flow (alluvial transport proxy, weight %.2f); %s has %d gem record(s) within 5 km.' % (fn, f, s['along_km'] or 0, s['signal'], f, n[f]['gem5'])
    def save_down_cells(self, merge=True):
        p = os.path.join(self.root, 'data/lavaflow_connectivity.json'); g = json.load(open(p))
        dc = g.get('down_cells') or {} if merge else {}
        for gid, m in self.down_cells.items():
            cur = {c: a for c, a in dc.get(gid, [])}; cur.update(m)
            dc[gid] = sorted([[c, a] for c, a in cur.items()], key=lambda t: t[1])
        g['down_cells'] = dc; g['meta']['down_cells_total'] = sum(len(v) for v in dc.values())
        json.dump(g, open(p, 'w'), separators=(',', ':')); self.graph = g
