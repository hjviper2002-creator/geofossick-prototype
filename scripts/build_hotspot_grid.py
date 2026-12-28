#!/usr/bin/env python3
"""Expanded hotspot + ground-cell grid (20261228d) for the 14 SEQ LGAs (Gympie and Southern Downs incl. Stanthorpe as border seam).
Port of the GeoFossick ranked-hotspot engine (fossick-map v2 engine.py: 200 m cells, same lithology weights, indicators, caps, NMS 1.5 km,
unworked-ground cosine similarity) run per 1 degree tile, then the 20261228d composite (veg stress, lava connectivity, forum) and ground-cell join.
Cells inside the original model frame (152.15..153.10 E, 26.95..26.00 S) are NOT regenerated: the bundled 100 core cells in data/hotspots.geojson stay
authoritative there. Output: data/grid/index.json + data/grid/t_{x}_{y}.json (viewport tiles).
Inputs (all CC BY 4.0): rel28d/stage2/raw/{x}_{y}/ (GSQ geology 1:100k, QLD watercourses order>=2, GSQ MinOcc, AMP 75, GA SRTM 1 sec DEM),
raw/amp45_all.json (AMP 45 statewide), data/seq_lgas.geojson, legal queries (cadastre tenure, protected areas, resource authorities; fos_* fossicking areas).
Community finds are NOT used: none carries a confirmed licence (hidden, link only).
Usage: build_hotspot_grid.py RAWDIR [--no-legal] [--no-access]"""
import json, math, os, sys, datetime, re, time
import numpy as np
from shapely.geometry import shape, Polygon, Point, box
from shapely import STRtree, points, contains_xy
from shapely.ops import unary_union
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, HERE)
from lavaconn import LavaConn, gem_class, is_protected
RAW = sys.argv[1]; NO_LEGAL = '--no-legal' in sys.argv; NO_ACCESS = '--no-access' in sys.argv
OUTD = os.path.join(ROOT, 'data/grid'); os.makedirs(OUTD, exist_ok=True)
CORE = (152.15, -26.95, 153.10, -26.0)
TODAY = datetime.date.today().isoformat()
RETRIEVED = json.load(open(os.path.join(RAW, 'meta.json')))['retrieved']
TILES = [tuple(t) for t in json.load(open(os.path.join(RAW, 'meta.json')))['tiles']]
R = 20037508.342789244
MATS = {
 'Sapphire': dict(codes=['Sapp', 'Cn'], alluvial=True, cap=0.35, capconf='LOW', note='Sapphire is capped LOW: basalt is a permissive host only and published sapphire/corundum records in south-east Queensland are sparse.'),
 'Zircon': dict(codes=['Zir'], alluvial=True),
 'Megacrysts / spinel / garnet': dict(codes=['Gn', 'Sp', 'Perd'], alluvial=True, cap=0.4, capconf='LOW', note='Megacrysts are capped LOW: most south-east Queensland basalts show ordinary mm-scale phenocrysts, not a megacryst suite.'),
 'Topaz': dict(codes=['Tpz'], path=['Sn', 'W'], alluvial=True),
 'Quartz crystal / smoky quartz': dict(codes=['Q', 'Ame'], path=['Sn'], alluvial=True),
 'Thunder eggs / geodes': dict(codes=['Theg'], alluvial=False),
 'Agate / chalcedony': dict(codes=['Ae', 'Chdy', 'Jasp'], alluvial=False),
 'Manganese minerals': dict(codes=['Mn', 'Rhn'], alluvial=False),
 'Gold': dict(codes=['Au'], alluvial=True),
 'Rhyolite (spherulitic / rainforest jasper)': dict(codes=['Rhy'], alluvial=False),
}
def lw(m, a, frame):
    d = (a.get('dom_rock') or '').upper(); t = ((a.get('lith_summ') or '') + ' ' + (a.get('ru_name') or '')).lower()
    bas = 'BASALT' in d or ('MAFITES' in d and 'basalt' in t)
    fel = 'FELSITE' in d; rhy = 'rhyolit' in t; gran = 'GRANITOID' in d
    if m == 'Sapphire': return 0.5 if bas else 0
    if m == 'Zircon': return 0.6 if bas else (0.4 if gran and frame == 'granite' else 0)
    if m.startswith('Megacrysts'): return 0.6 if bas else (0.3 if 'ULTRAMAFIC' in d else 0)
    if m == 'Topaz':
        if gran and ('stanthorpe' in t or 'ruby creek' in t or 'leucogranite' in t): return 1.0
        return 0.6 if gran and frame == 'granite' else (0.15 if gran else 0)
    if m.startswith('Quartz'):
        if gran and ('stanthorpe' in t or 'ruby creek' in t): return 0.9
        if gran: return 0.6
        if fel: return 0.4
        if 'METAMORPH' in d or 'slate' in t: return 0.4
        return 0
    if m.startswith('Thunder'): return 1.0 if rhy else (0.7 if fel or 'ignimbrit' in t or 'tuff' in t else 0)
    if m.startswith('Agate'): return 0.8 if rhy else (0.6 if bas or fel else 0)
    if m.startswith('Manganese'):
        if 'CHERT' in d or 'jasper' in t: return 1.0
        if 'amamoor beds' in t: return 0.9
        return 0.3 if 'MUDROCK' in d or 'PELITE' in d else 0
    if m == 'Gold':
        if 'texas beds' in t or 'rammutt' in t or 'south curra' in t or 'highbury' in t or 'gympie' in t: return 0.7
        if 'METAMORPH' in d or 'ARENITE-MUDROCK' in d or 'MIXED VOLCANIC' in d: return 0.5
        return 0.3 if gran else 0
    if m.startswith('Rhyolite'): return 1.0 if rhy else (0.5 if fel else 0)
    return 0
WORK = {'MINE', 'PITS', 'PIT', 'ALLUVIAL WORKINGS', 'OPEN CUT', 'TRENCH', 'QUARRY', 'MINE DUMP'}
lg = json.load(open(os.path.join(ROOT, 'data/seq_lgas.geojson')))
LGAS = [(shape(f['geometry']).buffer(0), f['properties']['lga']) for f in lg['features']]
UNION = unary_union([g for g, _ in LGAS]); LTREE = STRtree([g for g, _ in LGAS])
def lga_of(lon, lat):
    p = Point(lon, lat)
    for i in LTREE.query(p):
        if LGAS[int(i)][0].contains(p): return LGAS[int(i)][1]
STAN = (151.45, -29.0, 152.25, -28.3)  # Stanthorpe / Granite Belt district (Southern Downs)
A45 = [f for f in json.load(open(os.path.join(RAW, 'amp45_all.json'))) if f.get('geometry') and 'x' in f['geometry']]
def collapse(rem): return 'Collapsed/Infilled' if rem == 'Remediated' else 'Open/Exposed' if rem in ('Not Remediated', 'Rehab: None') else 'Unknown'
LC = LavaConn(ROOT)
core_hs = json.load(open(os.path.join(ROOT, 'data/hotspots.geojson')))
MOD_CAP = round(min(f['properties'].get('score_base', f['properties']['score']) for f in core_hs['features'] if f['properties'].get('confidence') == 'HIGH' and 'score' in f['properties']) - 0.001, 3)
# vegetation stress (same rules as build_composite_signals.py)
an = json.load(open(os.path.join(ROOT, 'data/vegstress/anomalies.geojson')))['features']; man = json.load(open(os.path.join(ROOT, 'data/vegstress/manifest.json')))
ANS = [(shape(q['geometry']), q['properties']) for q in an]
VEG_TEXT = 'weak biogeochemical indicator, never used on its own; stress can have many causes (drought, fire, clearing, soil)'
def area_of(x, y):
    for k, v in man['areas'].items():
        b = v['bb']
        if b[0] <= x <= b[2] and b[1] <= y <= b[3]: return k
def veg_signal(poly, c):
    k = area_of(c.x, c.y); buf = poly.buffer(0.3 / (111.32 * math.cos(math.radians(c.y))))
    near = [q for g, q in ANS if k and buf.intersects(g)]
    hb = [q for q in near if q.get('cmp') == 'baseline']; hn = [q for q in near if q.get('cmp') != 'baseline' and q['ha'] >= 0.1]
    nch = sum(1 for q in hb if q['st'] == 'chronic'); ntr = sum(1 for q in hb if q['st'] == 'transient')
    if nch: dv, st = 0.03, 'chronic'
    elif ntr: dv, st = 0.01, 'transient'
    elif hn: dv, st = 0.01, 'neighbour-only fallback'
    else: dv, st = 0.0, None
    hits = hb if hb else hn
    txt = {'chronic': 'chronic canopy stress, +0.03; ' + VEG_TEXT, 'transient': 'transient canopy stress, +0.01; ' + VEG_TEXT, 'neighbour-only fallback': 'canopy stress against neighbouring canopy only, +0.01; ' + VEG_TEXT}.get(st)
    return {'covered': bool(k), 'area': k, 'n': len(hits), 'chronic': nch, 'transient': ntr, 'fallback': len(hn) if not hb else 0, 'st': st, 'ha': round(sum(q['ha'] for q in hits), 2), 'delta': dv,
            'zones': [q['id'] for q in hits][:8], 'scene': man['areas'][k]['scene'] if k else None,
            'text': txt if st else ('no canopy stress anomaly on or near this cell' if k else 'not covered by the precomputed vegetation-stress tiles')}
_ab = json.load(open(os.path.join(RAW, 'amp45_badgeom_ids.json'))) if os.path.exists(os.path.join(RAW, 'amp45_badgeom_ids.json')) else {}
_amp_note = (' [layer 45: %d of %d records have a location; %d have no geometry on the service (NaN), so they cannot be mapped]' % (_ab.get('total_ids', 0) - len(_ab.get('nan_geometry_ids', [])), _ab.get('total_ids', 0), len(_ab.get('nan_geometry_ids', [])))) if _ab else ''
SRC = {'gsq_geol': ['GSQ detailed surface geology 1:100k', 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/GeologyDetailed/MapServer/15', 'CC BY 4.0, State of Queensland', RETRIEVED],
       'hydro': ['QLD watercourses (stream order)', 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/InlandWaters/WaterCoursesAndBodies/MapServer/33', 'CC BY 4.0, State of Queensland', RETRIEVED],
       'minocc': ['GSQ Mineral occurrences (MinOcc)', 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/MiningResources/MapServer/12', 'CC BY 4.0, State of Queensland', RETRIEVED + ' (newest records July 2020, stale)'],
       'amp': ['Abandoned Mines Program openings (45) and shallow workings (75)' + _amp_note, 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/AbandonedMines/MapServer', 'CC BY 4.0, State of Queensland', RETRIEVED],
       'srtm': ['GA 1 second SRTM DEM-H (slope, elevation), QldDem raster 3428', 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer', 'CC BY 4.0, Commonwealth of Australia (Geoscience Australia)', 'SRTM Feb 2000'],
       'lava': ['GeoFossick lava-flow connectivity graph (GSQ geology + MinOcc + QLD watercourses)', 'data/lavaflow_connectivity.json', 'CC BY 4.0 inputs', LC.graph['meta']['built']],
       'veg': ['GA DEA Sentinel-2 vegetation stress (precomputed tiles)', 'data/vegstress/manifest.json', 'CC BY 4.0, Geoscience Australia', 'scene-dated'],
       'tenure': ['QLD cadastre tenure, protected areas, resource authorities, fossicking areas', 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/', 'CC BY 4.0, State of Queensland', TODAY],
       'osm': ['OpenStreetMap roads (nearest public road)', 'https://www.openstreetmap.org/copyright', 'ODbL 1.0, OpenStreetMap contributors', TODAY],
       'lidar1m': ['QLD LiDAR 1 m / 0.5 m DEM (verified CC BY 4.0 captures only), QldDem ImageServer locked raster', 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer', 'CC BY 4.0, State of Queensland / Commonwealth', 'capture dates per record']}
def run_tile(tx, ty):
    d = os.path.join(RAW, '%d_%d' % (tx, ty)); w, s, e, n = tx, ty, tx + 1, ty + 1; cs = 200
    frame = 'granite' if ty <= -29 or (ty == -29) else 'seq'
    lat0 = (s + n) / 2; kx = 111320 * math.cos(math.radians(lat0)); ky = 110540
    def to_m(lon, lat): return (np.asarray(lon) - w) * kx, (np.asarray(lat) - s) * ky
    nx = int((e - w) * kx // cs); ny = int((n - s) * ky // cs)
    gx, gy = np.meshgrid(np.arange(nx) * cs + cs / 2, np.arange(ny) * cs + cs / 2); gx = gx.ravel(); gy = gy.ravel()
    glon = w + gx / kx; glat = s + gy / ky
    inside = contains_xy(UNION, glon, glat) & ~((glon >= CORE[0]) & (glon <= CORE[2]) & (glat >= CORE[1]) & (glat <= CORE[3]))
    if not inside.any(): return [], [], {}
    geo = json.load(open(d + '/geo.json')); polys = []; attrs = []
    for f in geo:
        try:
            rr = f['geometry']['rings']; p = Polygon(rr[0], rr[1:]).buffer(0)
            if not p.is_empty: polys.append(p); attrs.append(f['attributes'])
        except Exception: pass
    gi = np.full(len(gx), -1)
    if polys:
        tree = STRtree(polys); a, b = tree.query(points(glon, glat), predicate='within'); gi[a] = b
    valid = (gi >= 0) & inside
    slope = np.full(len(gx), np.nan); elev = np.full(len(gx), np.nan)
    dem = np.load(d + '/dem.npy'); ext = json.load(open(d + '/dem.json')); dem = np.where(dem < -100, np.nan, dem)
    H, Wd = dem.shape; px = (ext['xmax'] - ext['xmin']) / Wd; py = (ext['ymax'] - ext['ymin']) / H
    pm = px * math.cos(math.radians(lat0))
    gyd, gxd = np.gradient(dem, py * math.cos(math.radians(lat0)), pm); sl = np.degrees(np.arctan(np.hypot(gxd, gyd)))
    mxv = glon * R / 180; myv = np.log(np.tan((90 + glat) * math.pi / 360)) * 6378137
    ci = ((mxv - ext['xmin']) / px).astype(int).clip(0, Wd - 1); ri = ((ext['ymax'] - myv) / py).astype(int).clip(0, H - 1)
    slope = sl[ri, ci]; elev = dem[ri, ci]
    hyd = json.load(open(d + '/hydro.json'))
    sv = []; sinfo = []
    for i, f in enumerate(hyd):
        for path in f['geometry'].get('paths', []):
            pts = np.array(path)
            for j in range(len(pts) - 1):
                seg = pts[j + 1] - pts[j]; L = math.hypot(seg[0] * kx, seg[1] * ky); k = max(1, int(L // 80))
                for t in range(k): sv.append(pts[j] + seg * t / k); sinfo.append(i)
    sv = np.array(sv); sx, sy = to_m(sv[:, 0], sv[:, 1]); stree = cKDTree(np.c_[sx, sy]); sinfo = np.array(sinfo)
    sd, si = stree.query(np.c_[gx, gy]); sfeat = sinfo[si]
    sorder = np.array([hyd[j]['attributes']['stream_order'] or 0 for j in sfeat])
    mo = [f['attributes'] for f in json.load(open(d + '/minocc.json')) if f['attributes'].get('longitude')]
    def mo_tree(codes, workonly=False):
        sel = [a for a in mo if any(c.split('(')[0] in codes for c in (a.get('all_commodities') or '').replace(' ', '').split(';')) and (not workonly or a.get('exposure_type') in WORK)]
        if not sel: return None, sel
        x, y = to_m([a['longitude'] for a in sel], [a['latitude'] for a in sel]); return cKDTree(np.c_[x, y]), sel
    a75 = [f for f in json.load(open(d + '/amp75.json')) if f.get('geometry') and 'x' in f['geometry']]
    amp = [(f['geometry']['x'], f['geometry']['y'], f['attributes'], 45) for f in A45 if w - 0.05 <= f['geometry']['x'] <= e + 0.05 and s - 0.05 <= f['geometry']['y'] <= n + 0.05]
    amp += [(f['geometry']['x'], f['geometry']['y'], f['attributes'], 75) for f in a75]
    if amp:
        ax, ay = to_m([q[0] for q in amp], [q[1] for q in amp]); atree = cKDTree(np.c_[ax, ay])
        anear = np.array([len(v) for v in atree.query_ball_point(np.c_[gx, gy], 500)]); ad, _ = atree.query(np.c_[gx, gy])
    else: anear = np.zeros(len(gx)); ad = np.full(len(gx), 1e9); atree = None
    HOT = []; UNW = []
    for m, c in MATS.items():
        LW = np.array([lw(m, attrs[g], frame) if g >= 0 else 0 for g in gi])
        mt, msel = mo_tree(c['codes']); md, mi = (mt.query(np.c_[gx, gy]) if mt else (np.full(len(gx), 1e9), None))
        pt_, psel = mo_tree(c.get('path', [])) if c.get('path') else (None, [])
        pd_ = pt_.query(np.c_[gx, gy])[0] if pt_ else np.full(len(gx), 1e9)
        wt, wsel = mo_tree(c['codes'], True); wd = wt.query(np.c_[gx, gy])[0] if wt else np.full(len(gx), 1e9)
        src = (LW >= 0.6) & valid
        srcd = cKDTree(np.c_[gx[src], gy[src]]).query(np.c_[gx, gy])[0] if src.any() else np.full(len(gx), 1e9)
        Mc = np.exp(-md / 1000) * (md < 3000); Pc = 0.5 * np.exp(-pd_ / 1000) * (pd_ < 2000)
        Wc = np.clip((wd < 1000) * 0.7 + (anear / 3 if m == 'Gold' else 0), 0, 1)
        Hf = c['alluvial'] & (sd < 150) & (sorder >= 3) & (srcd < 3000) & np.nan_to_num(slope < 4, nan=False)
        if c['alluvial']: sc = 0.35 * LW + 0.25 * np.maximum(Mc, Pc) + 0.15 * Wc + 0.15 * Hf
        else: sc = 0.45 * LW + 0.30 * np.maximum(Mc, Pc) + 0.15 * Wc
        fired = np.stack([LW >= 0.6, md <= 2000, (wd < 1000) | ((anear > 0) & (m == 'Gold')), Hf]).astype(int); nf = fired.sum(0)
        sc = sc * ((LW > 0) | Hf | (md < 500))
        if c.get('cap'): sc = np.minimum(sc, c['cap'])
        sc = sc * valid
        conf = np.where(nf >= 3, 'HIGH', np.where(nf == 2, 'MEDIUM', np.where(nf == 1, 'LOW', '')))
        if c.get('capconf'): conf = np.where(conf != '', 'LOW', '')
        order = np.argsort(-sc); hs = []; taken = []; qn = {}; lim = (6 if c.get('cap') else 12)  # NMS limits per 0.5 degree quarter of the tile
        for i in order:
            if sc[i] < (0.15 if c.get('cap') else 0.3) or len(hs) >= 4 * lim: break
            qk = (int(glon[i] - w >= 0.5), int(glat[i] - s >= 0.5))
            if qn.get(qk, 0) >= lim: continue
            if any((gx[i] - gx[j]) ** 2 + (gy[i] - gy[j]) ** 2 < 1500 ** 2 for j in taken): continue
            taken.append(i); qn[qk] = qn.get(qk, 0) + 1; g = attrs[gi[i]] if gi[i] >= 0 else {}
            ind = []
            if fired[0, i]: ind.append(f"Geology: {g.get('ru_name')} ({(g.get('dom_rock') or '').lower()}; weight {LW[i]:.2f})")
            if fired[1, i]: a_ = msel[mi[i]]; ind.append(f"MinOcc {a_['site_no']} {a_['occur_name']} ({a_['all_commodities']}; {a_.get('mine_status')}) at {md[i]/1000:.2f} km")
            if fired[2, i]: ind.append(f"Historical workings: {'MinOcc workings at %.2f km' % (wd[i]/1000) if wd[i] < 1000 else ''}{'; ' if wd[i] < 1000 and anear[i] else ''}{'%d AMP openings within 500 m' % anear[i] if anear[i] else ''}")
            if fired[3, i]: ind.append(f"Hydrology: {hyd[sfeat[i]]['attributes']['name'] or 'unnamed watercourse'} (order {sorder[i]}, {hyd[sfeat[i]]['attributes']['perenniality']}) {sd[i]:.0f} m; source lithology {srcd[i]/1000:.1f} km; slope {slope[i]:.1f}°")
            if not ind: ind.append('No indicator fired: ranked only by a permissive lithology weight below the 0.6 indicator threshold (0 indicators).')
            if pd_[i] < 2000 and not fired[1, i]: ind.append(f"Pathfinder: {', '.join(c['path'])} MinOcc record at {pd_[i]/1000:.2f} km (not counted as an indicator)")
            half = cs / 2
            hs.append({'kind': 'hotspot', 'id': f"h-t{tx}{ty}-{m[:4].lower()}-{len(hs)+1}", 'material': m, 'lon': float(glon[i]), 'lat': float(glat[i]),
                'bounds': [round(float(glon[i] - half / kx), 6), round(float(glat[i] - half / ky), 6), round(float(glon[i] + half / kx), 6), round(float(glat[i] + half / ky), 6)],
                'score': round(float(sc[i]), 3), 'confidence': str(conf[i]) or 'LOW', 'fired': int(nf[i]), 'indicators': ind,
                'stream': hyd[sfeat[i]]['attributes']['name'], 'stream_order': int(sorder[i]), 'stream_perenniality': hyd[sfeat[i]]['attributes']['perenniality'], 'stream_m': round(float(sd[i])),
                'slope_deg': None if np.isnan(slope[i]) else round(float(slope[i]), 1), 'elev_m': None if np.isnan(elev[i]) else round(float(elev[i])),
                'cap_note': c.get('note'), 'geology': {k: g.get(k) for k in ('ru_name', 'map_symbol', 'dom_rock', 'lith_summ', 'age')} if g else None,
                'mo2': int((np.hypot(*(np.array(to_m([a['longitude'] for a in mo], [a['latitude'] for a in mo])) - np.array([[gx[i]], [gy[i]]]))) <= 2000).sum()) if mo else 0,
                'wk1': int(len(atree.query_ball_point([gx[i], gy[i]], 1000))) if atree is not None else 0, 'idx': int(i)})
        HOT += hs
        feats = np.c_[LW, np.minimum(sorder, 7) / 7, np.exp(-sd / 500), np.exp(-srcd / 2000), np.nan_to_num(slope, nan=10) / 30, np.nan_to_num(elev, nan=300) / 1000]
        prod = ((md < 300) | (wd < 300)) & valid
        cand = (LW >= 0.6) & (np.nan_to_num(slope, nan=0) < 35) & (md > 1500) & (wd > 1500) & (ad > 1500) & valid
        if c['alluvial']: cand &= (sd < 200) & (sorder >= 2)
        if prod.sum() >= 2 and cand.sum() > 0:
            mu = feats[valid].mean(0); sdv = feats[valid].std(0) + 1e-6; Z = (feats - mu) / sdv
            pz = Z[prod]; pidx = np.where(prod)[0]; pn = pz / (np.linalg.norm(pz, axis=1, keepdims=True) + 1e-9)
            cidx = np.where(cand)[0]; cz = Z[cand]; cn = cz / (np.linalg.norm(cz, axis=1, keepdims=True) + 1e-9)
            best = np.zeros(len(cidx)); arg = np.zeros(len(cidx), int)
            for k0 in range(0, len(cidx), 4000):
                sims = cn[k0:k0 + 4000] @ pn.T; best[k0:k0 + 4000] = sims.max(1); arg[k0:k0 + 4000] = sims.argmax(1)
            o = np.argsort(-best); tk = []; uw = []; qu = {}
            for q in o:
                i = cidx[q]
                if best[q] < 0.5 or len(uw) >= 32: break
                qk = (int(glon[i] - w >= 0.5), int(glat[i] - s >= 0.5))
                if qu.get(qk, 0) >= 8: continue
                if any((gx[i] - gx[j]) ** 2 + (gy[i] - gy[j]) ** 2 < 2000 ** 2 for j in tk): continue
                tk.append(i); qu[qk] = qu.get(qk, 0) + 1; pi = pidx[arg[q]]
                an_ = msel[mt.query([gx[pi], gy[pi]])[1]] if mt else (wsel[wt.query([gx[pi], gy[pi]])[1]] if wt else {})
                g = attrs[gi[i]]; half = cs / 2
                uw.append({'kind': 'unworked', 'id': f"u-t{tx}{ty}-{m[:4].lower()}-{len(uw)+1}", 'material': m, 'lon': float(glon[i]), 'lat': float(glat[i]),
                  'bounds': [round(float(glon[i] - half / kx), 6), round(float(glat[i] - half / ky), 6), round(float(glon[i] + half / kx), 6), round(float(glat[i] + half / ky), 6)],
                  'similarity': round(float(best[q]), 3), 'confidence': 'MEDIUM' if best[q] >= 0.85 else 'LOW',
                  'analogue': f"{an_.get('occur_name')} (MinOcc {an_.get('site_no')}, {an_.get('all_commodities')})" if an_ else 'n/a',
                  'chain': [f"Geology: {g.get('ru_name')} ({(g.get('dom_rock') or '').lower()}), lithology weight {LW[i]:.2f} for {m}.",
                            f"Drainage: nearest watercourse {hyd[sfeat[i]]['attributes']['name'] or 'unnamed'} (order {sorder[i]}, {hyd[sfeat[i]]['attributes']['perenniality']}) at {sd[i]:.0f} m; source lithology {srcd[i]/1000:.1f} km; slope {np.nan_to_num(slope[i]):.1f}°; elevation {np.nan_to_num(elev[i]):.0f} m.",
                            f"Records: nearest MinOcc {'/'.join(c['codes'])} record {('%.1f km' % (md[i]/1000)) if md[i] < 5e5 else 'none in this view'}; nearest MinOcc workings {('%.1f km' % (wd[i]/1000)) if wd[i] < 5e5 else 'none in this view'}; nearest AMP opening {('%.1f km' % (ad[i]/1000)) if ad[i] < 5e5 else 'none in this view'}; no licensed user-reported find covers the cell.",
                            f"Similarity: cosine similarity {best[q]:.2f} on z-scored [lithology weight, stream order, stream proximity, source proximity, slope, elevation] to the productive-ground cell at {an_.get('occur_name') if an_ else 'n/a'}.",
                            "Zero recorded occurrences can reflect unreported or unrecorded activity, not absence of material."],
                  'stream': hyd[sfeat[i]]['attributes']['name'], 'stream_order': int(sorder[i]), 'stream_perenniality': hyd[sfeat[i]]['attributes']['perenniality'],
                  'slope_deg': None if np.isnan(slope[i]) else round(float(slope[i]), 1), 'elev_m': None if np.isnan(elev[i]) else round(float(elev[i])),
                  'geology': {k: g.get(k) for k in ('ru_name', 'map_symbol', 'dom_rock', 'lith_summ', 'age')}, 'idx': int(i)})
            UNW += uw
        print(tx, ty, m, 'hs', len(hs), 'valid', int(valid.sum()), flush=True)
    # nearest MinOcc / gold / workings per cell for ground cells
    mxy = np.array(to_m([a['longitude'] for a in mo], [a['latitude'] for a in mo])).T if mo else None
    info = {}
    for h in HOT + UNW:
        i = h.pop('idx'); cx, cy = gx[i], gy[i]
        near = []
        if mxy is not None:
            dd = np.hypot(mxy[:, 0] - cx, mxy[:, 1] - cy); o = np.argsort(dd)
            near = [(dd[k] / 1000, mo[k]) for k in o[:200]]
        gold = [t for t in near if 'GOLD' in str(t[1].get('main_commodity', '')).upper() or 'Au' in str(t[1].get('all_commodities', ''))]
        w1 = []
        if atree is not None:
            for k in atree.query_ball_point([cx, cy], 1000):
                q = amp[k]; w1.append((math.hypot((q[0] - h['lon']) * kx, (q[1] - h['lat']) * ky), q))
        w1.sort(key=lambda t: t[0])
        info[h['id']] = {'near': near, 'gold': gold, 'w1': w1}
    return HOT, UNW, info
CACHE = '/workspace/geofossick/rel28d/stage2/'
def legal_for(cells):
    cp = CACHE + 'cache_legal.json'; cache = json.load(open(cp)) if os.path.exists(cp) else {}
    todo = [c for c in cells if c['id'] not in cache or cache[c['id']].get('cad_ok') is False]
    if not todo: return cache
    cells = todo
    if NO_LEGAL: return {c['id']: {'labels': ['Unknown'], 'detail': ['legal query skipped']} for c in cells}
    sys.path.insert(0, '/workspace/fossick-map'); cwd = os.getcwd(); os.chdir('/workspace/fossick-map')
    import importlib.util, concurrent.futures as cf
    src = open('/workspace/fossick-map/v2/legal2.py').read().split('eng=json.load')[0]
    ns = {}; exec(src, ns); os.chdir(cwd)
    out = {}
    with cf.ThreadPoolExecutor(8) as ex:
        futs = {ex.submit(ns['legal'], c['lon'], c['lat']): c['id'] for c in cells}
        for k, f in enumerate(cf.as_completed(futs)):
            try: out[futs[f]] = f.result()
            except Exception: out[futs[f]] = {'labels': ['Unknown'], 'detail': ['query failed'], 'cad_ok': False}
            if k % 200 == 0: print('legal', k, len(cells), flush=True)
    cache.update(out); json.dump(cache, open(cp, 'w')); return cache
OKH = 'trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|trunk_link|primary_link|secondary_link|tertiary_link'
def access_for(cells):
    cp = CACHE + 'cache_access.json'; cache = json.load(open(cp)) if os.path.exists(cp) else {}
    cells = [c for c in cells if c['id'] not in cache]
    if NO_ACCESS or not cells: return cache
    import urllib.request, urllib.parse
    from shapely.geometry import LineString
    from shapely.ops import nearest_points
    URLS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']; out = {}
    from collections import defaultdict
    blocks = defaultdict(list)
    for c in cells: blocks[(math.floor(c['lon'] / 0.2), math.floor(c['lat'] / 0.2))].append(c)
    for bi, (bk, ch) in enumerate(sorted(blocks.items())):
        w_, s_ = bk[0] * 0.2 - 0.03, bk[1] * 0.2 - 0.03; e_b, n_b = w_ + 0.26, s_ + 0.26
        q = '[out:json][timeout:120];way(%.4f,%.4f,%.4f,%.4f)[highway~"^(%s)$"];out tags geom;' % (s_, w_, n_b, e_b, OKH)
        dd = None
        for att in range(6):
            try:
                req = urllib.request.Request(URLS[att % 3], data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'GeoFossick-build/1 (prototype)'})
                dd = json.load(urllib.request.urlopen(req, timeout=150)); break
            except Exception as ex_: time.sleep(3)
        if dd is None: print('access block failed', bk, flush=True); continue
        ways = [(LineString([(p['lon'], p['lat']) for p in e_['geometry']]), e_) for e_ in dd.get('elements', []) if e_.get('type') == 'way' and len(e_.get('geometry', [])) > 1 and e_.get('tags', {}).get('access') not in ('private', 'no', 'agricultural', 'forestry', 'customers', 'delivery')]
        from shapely.strtree import STRtree
        tree = STRtree([w[0] for w in ways]) if ways else None
        for c in ch:
            poly = box(*c['bounds']); best = None
            if tree is not None:
                i_ = tree.nearest(poly); ln, e_ = ways[int(i_)]; dd_ = poly.distance(ln)
                if dd_ * 111320 <= 3200: best = (dd_, ln, e_)
            if best is None: out[c['id']] = {'lat': round(c['lat'], 5), 'lon': round(c['lon'], 5), 'dist_m': None, 'highway': None, 'name': None, 'osm_way': None, 'fallback': True}; continue
            pa, pb = nearest_points(poly, best[1]); dm = best[0] * 111320 * math.cos(math.radians(c['lat']))
            out[c['id']] = {'lat': round(pb.y, 5), 'lon': round(pb.x, 5), 'dist_m': int(round(dm)), 'highway': best[2]['tags'].get('highway'), 'name': best[2]['tags'].get('name'), 'osm_way': best[2]['id'], 'fallback': False}
        print('access block', bi, len(blocks), len(ways), flush=True)
        cache.update(out); json.dump(cache, open(cp, 'w'))
    cache.update(out); json.dump(cache, open(cp, 'w')); return cache
if __name__ == '__main__':
    ALL = []; INFO = {}
    for t in TILES:
        H_, U_, I_ = run_tile(*t); ALL += H_ + U_; INFO.update(I_)
    print('cells', len(ALL), flush=True)
    json.dump([[c['id'], c['lon'], c['lat']] for c in ALL], open(CACHE + 'cell_positions.json', 'w'))
    LEG = legal_for(ALL); ACC = access_for([c for c in ALL])
    lidmeta = {}
    lb = os.environ.get('LIDAR_BACKFILL', '/workspace/geofossick/rel28d/stage3/lidar_backfill.json')
    LB = json.load(open(lb)) if os.path.exists(lb) else {}
    LB = LB.get('cells', LB)
    tiles = {}; idx = []
    for c in ALL:
        tk = '%d_%d' % (math.floor(c['lon']), math.floor(c['lat']))
        L = LEG.get(c['id'], {'labels': ['Unknown'], 'detail': []}); legal = L['labels']
        poly = box(*c['bounds']); cen = poly.centroid
        lga = lga_of(c['lon'], c['lat']); stan = STAN[0] <= c['lon'] <= STAN[2] and STAN[1] <= c['lat'] <= STAN[3]
        p = {k: c[k] for k in c if k not in ('lon', 'lat', 'bounds', 'geology', 'mo2', 'wk1')}
        p['legal'] = legal; p['legal_detail'] = L.get('detail', [])[:3]; p['lga'] = lga; p['district'] = 'Stanthorpe / Granite Belt' if stan else lga
        p['name'] = (c.get('stream') or 'Unnamed') + (' (' + lga.replace(' Regional', '').replace(' City', '').replace(' Shire', '') + ')' if lga else '')
        if c['kind'] == 'hotspot':
            base = c['score']; p['score_base'] = base
            vs = veg_signal(poly, cen); p['veg_signal'] = vs
            s = LC.signal(c['lon'], c['lat'], c['material'], legal, cell_id=c['id']); guard = is_protected(legal); gcell = gem_class(c['material'])
            dl = 0.0
            if gcell and s['signal'] > 0 and not guard:
                dl = 0.05 * s['signal']; lim = max(0.0, MOD_CAP - (base + vs['delta'])) if base + vs['delta'] < MOD_CAP else 0.0; dl = round(min(dl, lim), 3)
            why = LC.describe(s)
            txt = ('Lava connectivity is used for gem classes only; not for %s.' % c['material']) if not gcell else (why + (' No lift here: protected tenure (observe and identify only, specimen removal prohibited).' if guard else '') if why else ('On %s but no connected flow has a GSQ MinOcc gem record within 5 km.' % s['group_id'] if s['group_id'] else 'Not on or downstream of a lava flow with gem evidence.'))
            p['lava_group_id'] = s['group_id']; p['lava_field'] = s['field']
            p['lava_signal'] = {'group_id': s['group_id'], 'field': s['field'], 'gem_class': gcell, 'via': s['via'], 'from_gid': s['from_gid'], 'weight': s['signal'], 'gap_km': s['gap_km'], 'along_km': s['along_km'],
                                'tenure_guard': guard, 'delta': dl, 'text': txt, 'cap': 'capped so lava alone cannot lift a cell above moderate (max score %s); never on protected tenure' % MOD_CAP,
                                'src': LC.src(), 'licence': 'CC BY 4.0 (State of Queensland; Geoscience Australia)', 'data_as_of': LC.graph['meta']['built']}
            p['forum_signal'] = {'n': 0, 'delta': 0.0, 'zones': [], 'text': 'no licensed forum find in a stress zone on this cell'}
            p['score'] = round(base + vs['delta'] + dl, 3)
        else:
            s = LC.signal(c['lon'], c['lat'], c['material'], legal, cell_id=c['id']); p['lava_group_id'] = s['group_id']; p['lava_field'] = s['field']
        p['src'] = ['gsq_geol', 'hydro', 'minocc', 'amp', 'srtm', 'lava', 'tenure'] + (['veg'] if c['kind'] == 'hotspot' else [])
        p['licence'] = 'CC BY 4.0 (State of Queensland; Geoscience Australia)'; p['data_as_of'] = RETRIEVED; p['model'] = 'grid-20261228d'
        feat = {'type': 'Feature', 'geometry': {'type': 'Polygon', 'coordinates': [[[c['bounds'][0], c['bounds'][1]], [c['bounds'][2], c['bounds'][1]], [c['bounds'][2], c['bounds'][3]], [c['bounds'][0], c['bounds'][3]], [c['bounds'][0], c['bounds'][1]]]]}, 'properties': p}
        I = INFO[c['id']]; near = I['near']; mo2 = [t for t in near if t[0] <= 2]; gold = I['gold']; w1 = I['w1']
        lb_ = LB.get(c['id'])
        rec = {'id': c['id'], 'kind': c['kind'], 'material': c['material'], 'name': p['name'], 'c': [round(cen.x, 5), round(cen.y, 5)], 'score': p.get('score') if c['kind'] == 'hotspot' else c.get('similarity'),
               'confidence': c['confidence'], 'hydro': {'stream': c.get('stream'), 'order': c.get('stream_order'), 'perenniality': c.get('stream_perenniality')},
               'terrain': {'slope_deg': c.get('slope_deg'), 'elev_m': c.get('elev_m')}, 'legal': legal, 'geology': c.get('geology'),
               'minocc': {'within_2km': len(mo2), 'nearest': ({'name': near[0][1].get('occur_name'), 'commodity': near[0][1].get('main_commodity'), 'km': round(near[0][0], 2)} if near else None),
                          'gold_within_2km': sum(1 for t in gold if t[0] <= 2), 'nearest_gold_km': round(gold[0][0], 2) if gold else None},
               'workings': {'within_1km': len(w1), 'nearest_m': int(w1[0][0]) if w1 else None, 'open_exposed': sum(1 for t in w1 if collapse(t[1][2].get('rem_status')) == 'Open/Exposed' and t[1][3] == 45)},
               'lidar': lb_ or {'in_window': False, 'candidates_1km': None, 'coverage': False, 'note': 'no verified CC BY 4.0 1 m capture served for this cell'},
               'access': ACC.get(c['id']), 'see_more': True, 'lga': lga, 'district': p['district'], 'src': p['src'] + (['osm'] if ACC.get(c['id']) else []) + (['lidar1m'] if lb_ and lb_.get('coverage') else []),
               'licence': 'CC BY 4.0 (State of Queensland; Geoscience Australia)' + ('; access ODbL (OpenStreetMap)' if ACC.get(c['id']) else ''), 'data_as_of': RETRIEVED}
        if 'gold' in c['material'].lower():
            o_ = c.get('stream_order'); cp = {1: .4, 2: .8, 3: 1.0, 4: 1.0, 5: .8}.get(int(o_), .6) if o_ else 0.0
            if str(c.get('stream_perenniality')).lower() == 'perennial': cp = min(1, cp + .1)
            g2 = rec['minocc']['gold_within_2km']; go = min(1, g2 / 5) if g2 else (0.3 if (rec['minocc']['nearest_gold_km'] or 99) <= 5 else 0)
            wk = min(1, len(w1) / 10); parts = [cp, go, wk]
            rec['gold'] = {'rank_score': round(sum(parts) / 3, 3), 'creek_position': round(cp, 2), 'gold_occurrences': round(go, 2), 'workings_nearby': round(wk, 2), 'note': ''}
        T = tiles.setdefault(tk, {'hot': [], 'cells': {}}); T['hot'].append(feat); T['cells'][c['id']] = rec
        idx.append([c['id'], c['kind'][0], c['material'], c['confidence'], p.get('score') if c['kind'] == 'hotspot' else c.get('similarity'), round(cen.x, 5), round(cen.y, 5), tk, 1 if stan else 0, p['name'], p['district']])
    golds = sorted((r for T in tiles.values() for r in T['cells'].values() if 'gold' in r), key=lambda r: -r['gold']['rank_score'])
    for i, r in enumerate(golds): r['gold']['rank'] = i + 1
    LC.save_down_cells()
    for f_ in os.listdir(OUTD):
        if f_.startswith('t_') and f_.endswith('.json'): os.remove(os.path.join(OUTD, f_))
    tmeta = {}
    for tk, T in tiles.items():
        x, y = map(int, tk.split('_'))
        doc = {'meta': {'schema': 'geofossick.grid-tile/1', 'tile': tk, 'bbox': [x, y, x + 1, y + 1], 'built': TODAY, 'data_as_of': RETRIEVED, 'licence': 'CC BY 4.0 (State of Queensland; Geoscience Australia); access points ODbL',
                        'note': 'Model-inferred leads, not recorded finds. Every record carries src keys (see data/grid/index.json meta.sources), licence and data_as_of.'},
               'hot': {'type': 'FeatureCollection', 'features': T['hot']}, 'cells': T['cells']}
        fp = os.path.join(OUTD, 't_%s.json' % tk); json.dump(doc, open(fp, 'w'), separators=(',', ':'))
        from collections import Counter
        tmeta[tk] = {'bbox': [x, y, x + 1, y + 1], 'n': len(T['hot']), 'hot': sum(1 for f in T['hot'] if f['properties']['kind'] == 'hotspot'), 'bytes': os.path.getsize(fp),
                     'by_material': dict(Counter(f['properties']['material'] for f in T['hot'])), 'stanthorpe': sum(1 for r in idx if r[7] == tk and r[8])}
    from collections import Counter
    index = {'meta': {'schema': 'geofossick.grid-index/1', 'built': TODAY, 'data_as_of': RETRIEVED, 'model': 'GeoFossick ranked-hotspot engine (200 m cells) per 1 degree tile, 20261228d composite',
                      'footprint': '14 SEQ LGAs (seq_12 + Gympie + Southern Downs incl. Stanthorpe), data/seq_lgas.geojson; cells inside the core frame %s stay in data/hotspots.geojson' % (CORE,),
                      'core_frame': CORE, 'tile_deg': 1, 'counts': {'cells': len(idx), 'hotspot': sum(1 for r in idx if r[1] == 'h'), 'unworked': sum(1 for r in idx if r[1] == 'u'),
                      'stanthorpe': sum(1 for r in idx if r[8]), 'by_lga': dict(Counter(tiles[r[7]]['cells'][r[0]]['lga'] for r in idx))}, 'moderate_cap': MOD_CAP,
                      'sources': {k: {'name': v[0], 'url': v[1], 'licence': v[2], 'data_as_of': v[3]} for k, v in SRC.items()},
                      'cols': ['id', 'kind(h/u)', 'material', 'confidence', 'score_or_similarity', 'lon', 'lat', 'tile', 'stanthorpe', 'name', 'district']},
             'tiles': tmeta, 'cells': idx}
    json.dump(index, open(os.path.join(OUTD, 'index.json'), 'w'), separators=(',', ':'))
    print(json.dumps(index['meta']['counts']), 'bytes', sum(v['bytes'] for v in tmeta.values()) + os.path.getsize(os.path.join(OUTD, 'index.json')))
