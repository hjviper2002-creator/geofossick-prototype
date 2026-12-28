#!/usr/bin/env python3
"""Composite probability surface: extra low-weight signals added to data/hotspots.geojson (20261216b). Idempotent: score_base keeps the pre-signal model score.
Signals (each recorded per cell for "Why this rank"):
 1. Vegetation stress (weak biogeochemical indicator), 20261216c baseline: +0.03 when a CHRONIC baseline zone lies on or within 300 m of the cell, +0.01 for a TRANSIENT one,
    +0.01 for a labelled neighbour-only fallback zone (>=0.1 ha) where the baseline does not cover. Max +0.03: below one confidence band, never used on its own.
 2. lava_proximity (GEM classes only: sapphire, zircon, spinel/megacrysts, agate/chalcedony; never gold): value 1.0 when the cell centre lies inside a lava flow group,
    weight 0.05, and weight 0 when no GSQ MinOcc gem record lies within 5 km of the group. Capped so lava alone cannot lift a cell above "moderate"
    (score after lava <= the lowest HIGH-confidence base score - 0.001, or the base score if already higher). Downstream creek decay is NOT computed (inside-group only).
    Every cell carries lava_group_id and lava_field (null when no group).
 3. Forum/member find in a stress zone (Harrison override, 20261216b only): a record from data/forum_finds.geojson counts only with a confirmed licence (CC0-1.0 or CC-BY-4.0)
    and coordinates; it must pass the vegetation masks (pixel class 'valid canopy' in the index tile: not cloud, water, non-woody, cleared or burnt) and fall inside a flagged
    stress zone; then the hotspot cell containing it gets +0.03 (cap +0.03 per cell), recorded as "forum find in stress zone, +0.03". Unlicensed records are hidden (link only).
    Harrison's private on-phone records (his personal log of finds and trips, worked ground and favourites) are NEVER read here.
Usage: build_composite_signals.py [--forum PATH] [--out PATH]
"""
import json, math, sys, os
import numpy as np
from PIL import Image
from shapely.geometry import shape, Point, box
args = sys.argv[1:]
def arg(k, d):
    return args[args.index(k) + 1] if k in args else d
os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/..')
H = 'data/hotspots.geojson'; OUT = arg('--out', H); FORUM = arg('--forum', 'data/forum_finds.geojson')
VEG_TEXT = 'weak biogeochemical indicator, never used on its own; stress can have many causes (drought, fire, clearing, soil)'
OK_LIC = {'CC0-1.0', 'CC-BY-4.0', 'CC0', 'CC BY 4.0'}
GEM_RX = ('SAPPHIRE', 'ZIRCON', 'SPINEL', 'MEGACRYST', 'AGATE', 'CHALCEDONY')
GEM_MIN = ('SAPPHIRE', 'ZIRCON', 'SPINEL', 'CORUNDUM', 'AGATE', 'CHALCEDONY', 'GEM')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lavaconn import LavaConn, gem_class as LC_gem, is_protected as LC_prot
LC = LavaConn(os.getcwd())
hs = json.load(open(H)); an = json.load(open('data/vegstress/anomalies.geojson'))['features']; man = json.load(open('data/vegstress/manifest.json'))
lava = json.load(open('data/lavaflow_groups.geojson'))['features']; mo = json.load(open('data/region_minocc.geojson'))['features']
LG = [(shape(f['geometry']), f['properties']) for f in lava]
gems = [Point(f['geometry']['coordinates']) for f in mo if any(w in (str(f['properties'].get('main_commodity')) + ' ' + str(f['properties'].get('occur_name'))).upper() for w in GEM_MIN)]
def km_deg(lat): return 1 / (111.32 * math.cos(math.radians(lat)))
gem_near = {}
for g, p in LG:
    buf = g.buffer(5 * km_deg(g.centroid.y)); gem_near[p['group_id']] = sum(1 for q in gems if buf.contains(q))
hv = [f for f in hs['features'] if 'score' in f['properties']]
HIGH_MIN = min(f['properties'].get('score_base', f['properties']['score']) for f in hv if f['properties'].get('confidence') == 'HIGH')
MOD_CAP = round(HIGH_MIN - 0.001, 3)
areas = man['areas']; tiles = {}
def area_of(x, y):
    for k, v in areas.items():
        b = v['bb']
        if b[0] <= x <= b[2] and b[1] <= y <= b[3]: return k
def pix_class(x, y):
    k = area_of(x, y)
    if not k: return None, 'outside the vegetation tiles'
    if k not in tiles: tiles[k] = np.array(Image.open(areas[k]['png']).convert('RGBA'))
    t = tiles[k]; b = areas[k]['bb']; h, w = t.shape[:2]
    px = int((x - b[0]) / (b[2] - b[0]) * w); py = int((b[3] - y) / (b[3] - b[1]) * h)
    return int(t[min(h - 1, py), min(w - 1, px), 3]), k
CLS = {255: 'valid canopy', 10: 'cloud', 20: 'water', 30: 'non-woody ground', 40: 'cleared', 50: 'burnt', 0: 'no data'}
# forum finds
ff = json.load(open(FORUM)) if os.path.exists(FORUM) else {'features': []}
used, hidden, masked = [], 0, []
for f in ff.get('features', []):
    p = f.get('properties') or {}; g = f.get('geometry') or {}
    if p.get('licence') not in OK_LIC or g.get('type') != 'Point' or not g.get('coordinates'): hidden += 1; continue
    x, y = g['coordinates'][:2]; c, k = pix_class(x, y)
    if c != 255: masked.append((p.get('id'), CLS.get(c, k))); continue
    zone = next((a for a in an if a['properties']['bb'][0] <= x <= a['properties']['bb'][2] and a['properties']['bb'][1] <= y <= a['properties']['bb'][3]), None)
    if not zone: masked.append((p.get('id'), 'not inside a flagged stress zone')); continue
    used.append({'id': p.get('id'), 'pt': Point(x, y), 'zone': zone['properties']['id'], 'licence': p['licence'], 'url': p.get('url')})
changed = {'veg': [], 'lava': [], 'forum': []}
for f in hs['features']:
    p = f['properties']; g = shape(f['geometry']); c = g.centroid
    if 'score' not in p:
        s0 = LC.signal(c.x, c.y, p.get('material'), p.get('legal'), cell_id=p['id']); p['lava_group_id'] = s0['group_id']; p['lava_field'] = s0['field']; continue
    base = p.get('score_base', p['score']); p['score_base'] = base
    # 1 veg
    k = area_of(c.x, c.y); buf = g.buffer(0.3 * km_deg(c.y))
    near = [q['properties'] for q in an if k and buf.intersects(shape(q['geometry']))]
    hb = [q for q in near if q.get('cmp') == 'baseline']; hn = [q for q in near if q.get('cmp') != 'baseline' and q['ha'] >= 0.1]
    nch = sum(1 for q in hb if q['st'] == 'chronic'); ntr = sum(1 for q in hb if q['st'] == 'transient')
    if nch: dv, st = 0.03, 'chronic'
    elif ntr: dv, st = 0.01, 'transient'
    elif hn: dv, st = 0.01, 'neighbour-only fallback'
    else: dv, st = 0.0, None
    hits = hb if hb else hn; ha = round(sum(q['ha'] for q in hits), 2)
    txt = {'chronic': 'chronic canopy stress (below the seasonal p10 now and in 2+ of the last 4 seasons), +0.03; ' + VEG_TEXT,
           'transient': 'transient canopy stress (first low season against the seasonal p10), +0.01; ' + VEG_TEXT,
           'neighbour-only fallback': 'canopy stress against neighbouring canopy only (no multi-year baseline here), +0.01; ' + VEG_TEXT}.get(st)
    p['veg_signal'] = {'covered': bool(k), 'area': k, 'n': len(hits), 'chronic': nch, 'transient': ntr, 'fallback': len(hn) if not hb else 0, 'st': st, 'ha': ha, 'delta': dv,
                       'zones': [q['id'] for q in hits][:8], 'scene': areas[k]['scene'] if k else None,
                       'text': txt if st else ('no canopy stress anomaly on or near this cell' if k else 'not covered by the precomputed vegetation-stress tiles')}
    # 2 lava (20261228d: connectivity graph, data/lavaflow_connectivity.json; spec specs/LAVA_FLOW_CONNECTIVITY.md)
    gem_cell = LC_gem(p['material'])
    s = LC.signal(c.x, c.y, p['material'], p.get('legal'), cell_id=p['id'])
    p['lava_group_id'] = s['group_id']; p['lava_field'] = s['field']
    guard = LC_prot(p.get('legal'))
    dl = 0.0
    if gem_cell and s['signal'] > 0 and not guard:
        dl = 0.05 * s['signal']
        lim = max(0.0, MOD_CAP - (base + dv)) if base + dv < MOD_CAP else 0.0
        dl = round(min(dl, lim), 3)
    why = LC.describe(s)
    if not gem_cell: txt = 'Lava connectivity is used for gem classes only (sapphire, zircon, spinel/megacrysts, agate/chalcedony); not for %s.' % p['material']
    elif why is None: txt = ('On %s (%s, field %s) but no connected flow has a GSQ MinOcc gem record within 5 km.' % (s['group_id'], (LC.graph['nodes'].get(s['group_id']) or {}).get('name'), s['field'])) if s['group_id'] else 'Not on or downstream of a lava flow with gem evidence.'
    else: txt = why + (' No lift here: protected tenure (observe and identify only, specimen removal prohibited).' if guard else '')
    p['lava_signal'] = {'group_id': s['group_id'], 'field': s['field'], 'gem_class': gem_cell, 'gem_records_5km': (LC.graph['nodes'].get(s['from_gid']) or {}).get('gem5', 0) if s['from_gid'] else 0,
                        'via': s['via'], 'from_gid': s['from_gid'], 'weight': s['signal'], 'gap_km': s['gap_km'], 'along_km': s['along_km'], 'tenure_guard': guard,
                        'delta': dl, 'text': txt, 'cap': 'capped so lava alone cannot lift a cell above moderate (max score %s); never on protected tenure' % MOD_CAP,
                        'src': LC.src(), 'licence': 'CC BY 4.0 (State of Queensland; Geoscience Australia)', 'data_as_of': LC.graph['meta']['built']}
    # 3 forum
    fh = [u for u in used if g.contains(u['pt'])]
    dfz = 0.03 if fh else 0.0
    p['forum_signal'] = {'n': len(fh), 'delta': dfz, 'zones': sorted(set(u['zone'] for u in fh)), 'text': ('forum find in stress zone, +%.2f' % dfz) if fh else 'no licensed forum find in a stress zone on this cell'}
    ind = [i for i in (p.get('indicators') or []) if not str(i).startswith('forum find in stress zone')]
    if fh: ind.append('forum find in stress zone, +%.2f' % dfz)
    p['indicators'] = ind
    p['score'] = round(base + dv + dl + dfz, 3)
    if dv: changed['veg'].append((p['id'], base, round(base + dv, 3)))
    if dl: changed['lava'].append((p['id'], dl))
    if dfz: changed['forum'].append((p['id'], dfz))
hs.setdefault('meta', {})['composite_signals'] = {'built': '2026-12-28', 'veg': 'max +0.02', 'lava': 'gem classes only, 0.05 x connectivity signal (inside 1.0 / field / unit / downstream, data/lavaflow_connectivity.json), 0 without a connected MinOcc gem record within 5 km; moderate cap %s; no lift on protected tenure' % MOD_CAP,
                                                 'forum': 'licensed records only, +0.03 cap; inputs used %d, hidden (licence/coords) %d, masked or outside zones %d' % (len(used), hidden, len(masked))}
json.dump(hs, open(OUT, 'w'), separators=(',', ':'))
LC.save_down_cells()
print(json.dumps({'cells': len(hv), 'veg_changed': len(changed['veg']), 'lava_changed': changed['lava'], 'forum_changed': changed['forum'], 'forum_used': len(used), 'forum_hidden': hidden, 'forum_masked': masked,
                  'lava_cells': sum(1 for f in hs['features'] if f['properties'].get('lava_group_id')), 'gem_records_5km_by_group': {k: v for k, v in gem_near.items() if v}, 'moderate_cap': MOD_CAP}))
