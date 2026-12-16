#!/usr/bin/env python3
"""20261216d NSW corridor (Wallangarra-Tenterfield, about 50 km south of Stanthorpe) data merge.
Reads raw NSW layers fetched by /workspace/geofossick/nsw-corridor/fetch_nsw.py (official NSW services, CC BY) and writes:
  data/nsw/region_nsw.json      corridor bounds, Tenterfield Shire LGA module (separate from the mineral-region selector), source register
  data/nsw/tenterfield_lga.geojson
  data/nsw/tenure_nsw.geojson   NPWS estate + State forests (protected land: amber, observe and identify only)
  data/nsw/geology_nsw.geojson  NSW Seamless Geology rock units (for Search this area, offline)
  data/nsw/heritage_nsw.json    NSW State Heritage Register items in the corridor
  data/nsw/poi_nsw.geojson      NSW Spatial Services POIs useful in the field (lookouts, camping, picnic, rest areas, waterfalls, historic sites, quarries)
and appends NSW records (idempotent: old NSW records are dropped first) to minocc_local, boreholes, historic_mines, avoid, lavaflow_groups.
Never invents data: every NSW record keeps its source id, licence and as-of date. Find log / favourites are never read."""
import json, os, re, math, datetime
from shapely.geometry import shape, mapping, Point, box
from shapely.ops import unary_union
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); D = os.path.join(ROOT, 'data')
RAW = '/workspace/geofossick/nsw-corridor/raw/'
C = [151.60, -29.12, 152.30, -28.60]
TODAY = datetime.date.today().isoformat()
def J(p): return json.load(open(p))
def W(p, o): json.dump(o, open(p, 'w'), separators=(',', ':'))
def R(n): j = J(RAW + n + '.geojson'); return j['features'], j['meta']['fetched'][:10]
def ms(v):
    try: return datetime.datetime.fromtimestamp(int(v) / 1000, datetime.UTC).date().isoformat()
    except Exception: return None
def rnd(g, n=5):
    def r(c): return [round(c[0], n), round(c[1], n)] if isinstance(c[0], (int, float)) else [r(x) for x in c]
    g = dict(g); g['coordinates'] = r(g['coordinates']); return g
os.makedirs(os.path.join(D, 'nsw'), exist_ok=True)
NSWBY = 'CC BY 4.0 (data.nsw.gov.au catalogue: Creative Commons Attribution; GSNSW services: CC-BY-4.0)'
SRC = {
 'nsw_minocc': {'n': 'NSW Mineral Occurrences (GSNSW, MetIndEx-derived), WFS mineral-occurrence:mineral_occurrence', 'c': '© State of New South Wales (NSW Resources, Geological Survey of NSW)', 'l': 'CC BY 4.0', 'u': 'https://data.nsw.gov.au/data/dataset/nsw-mineral-occurrences', 'lic_check': 'GSNSW WMS GetCapabilities AccessConstraints: CC-BY-4.0 International Attribution; data.nsw: Creative Commons Attribution'},
 'nsw_geol': {'n': 'NSW Seamless Geology (rock units, faults), GSNSW', 'c': '© State of New South Wales (Geological Survey of NSW)', 'l': 'CC BY 4.0', 'u': 'https://data.nsw.gov.au/data/dataset/nsw-seamless-geology'},
 'nsw_titles': {'n': 'NSW exploration and mining titles (granted, applications), GSNSW', 'c': '© State of New South Wales (NSW Resources)', 'l': 'CC BY 4.0', 'u': 'https://data.nsw.gov.au/data/dataset/nsw-mining-titles'},
 'nsw_drill': {'n': 'NSW Drillholes - Mineral and Core Library, GSNSW', 'c': '© State of New South Wales (Geological Survey of NSW)', 'l': 'CC BY 4.0', 'u': 'https://data.nsw.gov.au/data/dataset/nsw-drillholes-mineral'},
 'nsw_npws': {'n': 'NPWS managed land / NPWS Estate (DCCEEW)', 'c': '© State of New South Wales (Department of Climate Change, Energy, the Environment and Water)', 'l': 'CC BY (data.nsw catalogue: Creative Commons Attribution)', 'u': 'https://data.nsw.gov.au/data/dataset/npws-all-managed-land'},
 'nsw_sf': {'n': 'NSW Dedicated State Forests (Forestry Corporation of NSW)', 'c': '© Forestry Corporation of NSW', 'l': 'CC BY (data.nsw catalogue: Creative Commons Attribution)', 'u': 'https://data.nsw.gov.au/data/dataset/state-forest'},
 'nsw_shr': {'n': 'NSW State Heritage Register centroids and curtilages (Heritage NSW, DCCEEW)', 'c': '© State of New South Wales (Heritage NSW)', 'l': 'CC BY (data.nsw catalogue: Creative Commons Attribution)', 'u': 'https://data.nsw.gov.au/data/dataset/state-heritage-register-centroids9b5f6'},
 'nsw_lga': {'n': 'NSW Administrative Boundaries: Local Government Area (Spatial Services)', 'c': '© Spatial Services, NSW Department of Customer Service', 'l': 'CC BY 4.0', 'u': 'https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Administrative_Boundaries/MapServer/1'},
 'nsw_hydro': {'n': 'NSW Hydrography (hydrolines, waterfalls), Spatial Services', 'c': '© Spatial Services, NSW Department of Customer Service', 'l': 'CC BY 4.0', 'u': 'https://data.nsw.gov.au/data/dataset/nsw-hydrography'},
 'nsw_poi': {'n': 'NSW Points of Interest, Spatial Services', 'c': '© Spatial Services, NSW Department of Customer Service', 'l': 'CC BY 4.0', 'u': 'https://data.nsw.gov.au/data/dataset/nsw-points-of-interest-poi'},
 'nsw_fossdist': {'n': 'NSW Fossicking Districts (official record only; GeoFossick quotes no NSW rules)', 'c': '© State of New South Wales (NSW Resources)', 'l': 'CC BY 4.0', 'u': 'https://data.nsw.gov.au/data/dataset/nsw-fossicking-districts'},
 'avoid_ga': {'n': 'Geoscience Australia Topographic Base Map layer 443 (Defence / prohibited areas)', 'c': 'Geoscience Australia', 'l': 'CC BY 4.0', 'u': 'https://services.ga.gov.au/gis/rest/services/Topographic_Base_Map/MapServer/443'},
}
reg = {'schema': 'geofossick.nsw-region/1', 'built': TODAY, 'name': 'Tenterfield / NSW corridor', 'state': 'NSW',
       'corridor_bounds': C, 'note': 'About 50 km south of Stanthorpe into NSW (Wallangarra-Tenterfield). Data layers use the corridor box; the download region module is the Tenterfield Shire LGA, kept separate from the mineral-region selector.',
       'sources': SRC, 'asof': {}, 'stale': {}}
# --- LGA module
lga, d = R('lga'); g = shape(lga[0]['geometry']).simplify(0.001, preserve_topology=True); p = lga[0]['properties']
W(os.path.join(D, 'nsw/tenterfield_lga.geojson'), {'type': 'FeatureCollection', 'meta': {'src': 'nsw_lga', 'asof': ms(p.get('lastupdate')) or d, 'fetched': d}, 'features': [{'type': 'Feature', 'geometry': rnd(mapping(g), 4), 'properties': {'lga': p['lganame'].title(), 'council': p['councilname'].title(), 'src': 'nsw_lga'}}]})
reg['lga'] = {'id': 'nsw_tenterfield', 'name': 'Tenterfield Shire (NSW)', 'bbox': [round(v, 4) for v in g.bounds], 'km2': None, 'url': 'data/nsw/tenterfield_lga.geojson', 'asof': ms(p.get('lastupdate')) or d}
reg['asof']['nsw_lga'] = reg['lga']['asof']
# --- tenure (protected land: amber, observe and identify only; routing may pass)
T = []
npws, d1 = R('npws_managed'); est, _ = R('npws_estate')
names_est = {f['properties']['NAME']: f['properties'] for f in est}
for f in npws:
    q = f['properties']; nm = q.get('NAME') or 'NPWS managed land'; typ = q.get('TYPE') or q.get('TENURETYPE') or 'NPWS managed other'
    if not f.get('geometry'): continue
    T.append({'type': 'Feature', 'geometry': rnd(f['geometry'], 5), 'properties': {'n': nm, 't': typ.title(), 'cls': 'protected', 'src': 'nsw_npws', 'asof': ms(q.get('VERDATE')) or d1, 'gaz': (q.get('GAZ_DATE') and ms(q['GAZ_DATE'])) or None}})
sf, d2 = R('state_forest')
by = {}
for f in sf:
    if f.get('geometry'): by.setdefault(f['properties']['SFName'], []).append(shape(f['geometry']))
for nm, gs in by.items():
    T.append({'type': 'Feature', 'geometry': rnd(mapping(unary_union(gs)), 5), 'properties': {'n': nm.title() + ' State Forest', 't': 'State forest', 'cls': 'protected', 'src': 'nsw_sf', 'asof': d2}})
W(os.path.join(D, 'nsw/tenure_nsw.geojson'), {'type': 'FeatureCollection', 'meta': {'rule': 'Protected land: always visible, tenure labelled, drawn amber (never green). Routing may enter or pass. Observe and identify only, specimen removal prohibited (non-dismissible).', 'bbox': C, 'fetched': d1}, 'features': T})
reg['asof']['nsw_npws'] = max([t['properties']['asof'] for t in T if t['properties']['src'] == 'nsw_npws'] or [d1]); reg['asof']['nsw_sf'] = d2
# --- geology
geo, d3 = R('geology'); G = []
for f in geo:
    q = f['properties']
    if not f.get('geometry'): continue
    G.append({'type': 'Feature', 'geometry': rnd(mapping(shape(f['geometry']).simplify(0.0001, preserve_topology=True)), 5), 'properties': {'ru_name': q.get('unit_name'), 'map_symbol': q.get('nsw_code'), 'dom_rock': (q.get('dominant_lithology') or '').upper(), 'rock_type': q.get('igneous_type'), 'age': q.get('age_range'), 'lith_summ': q.get('descriptn'), 'province': q.get('province'), 'src': 'nsw_geol'}})
W(os.path.join(D, 'nsw/geology_nsw.geojson'), {'type': 'FeatureCollection', 'meta': {'src': 'nsw_geol', 'fetched': d3, 'bbox': C, 'note': 'NSW Seamless Geology rock_units_nsw (GSNSW), mapped units, attribute names mapped to the GSQ field names used by Search this area'}, 'features': G})
reg['asof']['nsw_geol'] = d3
# --- heritage (State Heritage Register)
shr, d4 = R('shr_centroids'); H = []
for f in shr:
    q = f['properties']; c = f['geometry']['coordinates']
    H.append({'id': 'nsw-shr-%s' % q['LISTINGNO'], 'name': q['ITEMNAME'], 'kind': 'heritage_register', 'place': (q.get('LGA') or '').title(), 'lat': round(c[1], 6), 'lon': round(c[0], 6), 'state': 'NSW',
              'listing': 'State Heritage Register no. %s' % q['LISTINGNO'], 'listed': ms(q.get('LISTING_DATE')), 'address': q.get('ADDRESS'),
              'url': 'https://www.hms.heritage.nsw.gov.au/App/Item/ViewItem?itemId=%s' % q['HOITEMID'], 'src': 'nsw_shr', 'asof': ms(q.get('VerDate')) or d4})
W(os.path.join(D, 'nsw/heritage_nsw.json'), {'schema': 'geofossick.heritage-nsw/1', 'built': TODAY, 'src': 'nsw_shr', 'sites': H})
reg['asof']['nsw_shr'] = max([h['asof'] for h in H] or [d4])
# --- POIs
poi, d5 = R('poi'); KEEP = {'Lookout', 'Camping Ground', 'Picnic Area', 'Roadside Rest Area', 'Waterfall', 'Historic Site', 'Quarry - Open Cut', 'Park', 'Mountain Like', 'Gap / Pass / Saddle'}
P = [{'type': 'Feature', 'geometry': rnd(f['geometry'], 5), 'properties': {'n': (f['properties'].get('poiname') or f['properties']['poitype']).title(), 't': f['properties']['poitype'], 'src': 'nsw_poi', 'asof': ms(f['properties'].get('lastupdate')) or d5}} for f in poi if f['properties']['poitype'] in KEEP and f.get('geometry')]
W(os.path.join(D, 'nsw/poi_nsw.geojson'), {'type': 'FeatureCollection', 'meta': {'src': 'nsw_poi', 'fetched': d5, 'bbox': C}, 'features': P})
reg['asof']['nsw_poi'] = max([p['properties']['asof'] for p in P] or [d5])
# --- MinOcc (append)
CODES = J(os.path.join(D, 'commodity_codes.json'))['codes']
mo, d6 = R('minocc'); SIZE = {'OCC': 'OCCURRENCE', 'SML': 'SMALL', 'MED': 'MEDIUM', 'LGE': 'LARGE', 'UNK': 'UNKNOWN'}
def cname(code):
    code = (code or '').strip()
    if not code: return ''
    return (CODES.get(code) or code).upper()
GEMRX = re.compile(r'sapphire|corundum|ruby|zircon|spinel|garnet|topaz|beryl|aquamarine|emerald|diamond|opal|agate|chalcedony|jasper|amethyst|peridot|chrysoprase|gem|thunder', re.I)
NSWMO = []
for f in mo:
    q = f['properties']
    if not f.get('geometry'): continue
    major = [s.strip() for s in (q.get('major_comm') or '').split(',') if s.strip()]; minor = [s.strip() for s in (q.get('minor_comm') or '').split(',') if s.strip()]
    gem = q.get('comm_type') == 'GEM' or bool(GEMRX.search(' '.join([q.get('major_comm') or '', q.get('minor_comm') or '', q.get('ore_min') or '', q.get('nsw_class') or ''])))
    NSWMO.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(q['longda94'], 6), round(q['latgda94'], 6)]},
                  'properties': {'site_no': 'NSW%s' % q['occurrence_id'], 'occur_name': (q.get('deposit_name') or q.get('all_names') or '').strip() or None,
                                 'main_commodity': cname(major[0]) if major else None, 'all_commodities': ';'.join(major + minor) or None, 'mine_status': None,
                                 'work_extent': (q.get('work_desc') or '')[:120] or None, 'deposit_size': SIZE.get(q.get('size_code'), q.get('size_code')),
                                 'loc_accuracy': q.get('accuracy'), 'site_locality': q.get('metal_dist'), 'src': 'GSNSW MinOcc WFS %s (NSW corridor)' % d6, 'srcid': 'nsw_minocc', 'state': 'NSW',
                                 'nsw_class': q.get('nsw_class'), 'comm_type': q.get('comm_type'), 'gem': gem, 'asof': d6}})
mf = os.path.join(D, 'minocc_local.geojson'); M = J(mf)
M['features'] = [f for f in M['features'] if f['properties'].get('state') != 'NSW'] + NSWMO
M.setdefault('meta', {})['nsw'] = {'n': len(NSWMO), 'src': 'nsw_minocc', 'asof': d6, 'bbox': C, 'note': 'NSW Mineral Occurrences mapped to the GSQ MinOcc field names; NSW has no mine_status field (left empty) and its newest-record date is not published per record.'}
W(mf, M); reg['asof']['nsw_minocc'] = d6
# --- boreholes (append)
dr, d7 = R('drill_min'); core, _ = R('drill_core'); coreids = {f['properties']['gsnsw_drill_id'] for f in core}
B = []
for f in dr:
    q = f['properties']
    if not f.get('geometry'): continue
    c = f['geometry']['coordinates']
    held = 'core' if (q.get('core_library') or q['gsnsw_drill_id'] in coreids) else None
    B.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(c[0], 6), round(c[1], 6)]},
              'properties': {'bore_no': 'NSW%s' % q['gsnsw_drill_id'], 'bore_name': q.get('hole_name'), 'bore_type': q.get('gsnsw_drilltype'), 'bore_subtype': q.get('hole_purpose') or q.get('business_purpose'),
                             'operator_name': q.get('operator') or q.get('licence_holder'), 'status': q.get('well_status'), 'rig_release_date': str(q['year_drilled']) if q.get('year_drilled') else None,
                             'total_depth_driller': q.get('end_depth'), 'total_depth_logger': None, 'held': held, 'hold_location': q.get('location_in_library'),
                             'qdex_data_link': 'https://minview.geoscience.nsw.gov.au/', 'company_report_no': q.get('reports') or '', 'company_report_link': None,
                             'borehole_pid': 'GSNSW-%s' % q['gsnsw_drill_id'], 'tenure_type': None, 'tenure_no': q.get('title'), 'region': 'tenterfield_nsw', 'state': 'NSW', 'srcid': 'nsw_drill', 'target': q.get('target'), 'asof': d7}})
bf = os.path.join(D, 'boreholes.geojson'); BH = J(bf)
BH['features'] = [f for f in BH['features'] if f['properties'].get('state') != 'NSW'] + B
BH['meta']['regions']['tenterfield_nsw'] = len(B)
BH['meta']['nsw'] = {'src': 'nsw_drill', 'licence': 'CC BY 4.0', 'data_as_of': d7, 'n': len(B), 'core_library': len(coreids), 'note': 'GSNSW drillholes (minerals) in the NSW corridor. No lithology, assay, dip or azimuth in the open WFS; reports are listed by number (DIGS).'}
W(bf, BH); reg['asof']['nsw_drill'] = d7
# --- historic mines: recorded NSW workings (no collapse status published)
HW = []
for f in NSWMO:
    w = (f['properties'].get('work_extent') or '').lower()
    m = re.search(r'shaft|adit|tunnel|open cut|costean|trench|pit|sluic|dredg|alluvial', w)
    if not m: continue
    typ = {'shaft': 'Shaft (recorded)', 'adit': 'Adit (recorded)', 'tunnel': 'Tunnel (recorded)', 'open cut': 'Open cut (recorded)'}.get(m.group(0), 'Workings (recorded)')
    HW.append({'type': 'Feature', 'geometry': f['geometry'], 'properties': {'k': 'nsw_work', 'id': f['properties']['site_no'], 'type': typ, 'collapse': 'Not recorded', 'rem': None,
                                                                          'commodity': (f['properties'].get('main_commodity') or '').lower() or None, 'src': 'NSW MinOcc work description (GSNSW)', 'srcid': 'nsw_minocc', 'state': 'NSW', 'desc': f['properties'].get('work_extent')}})
hf = os.path.join(D, 'historic_mines.geojson'); HM = J(hf)
HM['features'] = [f for f in HM['features'] if f['properties'].get('state') != 'NSW'] + HW
HM['meta']['nsw_bounds'] = C; HM['meta']['nsw_note'] = 'NSW: workings recorded in NSW MinOcc work descriptions (%d). NSW publishes no open mine-opening layer with collapse or remediation status, so collapse is "Not recorded" and none are added to Avoid.' % len(HW)
W(hf, HM)
# --- Avoid (official only): GA prohibited/defence areas in the corridor
ga, d8 = R('ga_prohibited'); af = os.path.join(D, 'avoid/avoid.geojson'); AV = J(af)
have = {f['properties'].get('id') for f in AV['features']}; add = 0
for f in ga:
    q = f['properties']
    if q.get('ufi') in have or not f.get('geometry'): continue
    AV['features'].append({'type': 'Feature', 'geometry': rnd(f['geometry'], 5), 'properties': {'k': 'defence_ga', 'n': (q.get('name') or 'Prohibited area').title(), 'cat': 'Defence / prohibited area', 'auth': q.get('authority'), 'src': 'avoid_ga', 'asof': ms(q.get('featurereliability')), 'id': q.get('ufi'), 'state': 'NSW'}}); add += 1
AV['meta']['nsw_bounds'] = C; AV['meta']['nsw_note'] = 'NSW corridor: Geoscience Australia prohibited/defence areas queried %s (%d returned, %d new). No official NSW open-shaft or collapse layer exists in open data, so no NSW mine openings are Avoid zones.' % (d8, len(ga), add)
W(af, AV)
# --- lava (gem classes only, weight 0.05, never gold, capped at moderate; 0 with no gem MinOcc record within 5 km), NSW MinOcc applied equivalently
LV = J(os.path.join(D, 'lavaflow_groups.geojson'))
LV['features'] = [f for f in LV['features'] if f['properties'].get('state') != 'NSW']
bas = [f for f in G if 'BASALT' in (f['properties']['dom_rock'] or '') or 'basalt' in (f['properties']['ru_name'] or '').lower()]
def km(a, b): return math.hypot((a[0]-b[0])*111.32*math.cos(math.radians(a[1])), (a[1]-b[1])*110.57)
gems = [f for f in NSWMO if f['properties']['gem']]
for i, f in enumerate(bas):
    s = shape(f['geometry']); c = list(s.representative_point().coords)[0]
    near5 = [g for g in gems if s.distance(Point(g['geometry']['coordinates'])) * 111 <= 5]
    inside = [g for g in NSWMO if s.contains(Point(g['geometry']['coordinates']))]
    w2 = [g for g in NSWMO if s.distance(Point(g['geometry']['coordinates'])) * 111 <= 2]
    cnt = lambda L: {k: sum(1 for g in L if g['properties']['main_commodity'] == k) for k in {g['properties']['main_commodity'] for g in L}}
    LV['features'].append({'type': 'Feature', 'geometry': rnd(f['geometry'], 5), 'properties': {
        'unit': f['properties']['map_symbol'] or f['properties']['ru_name'], 'age': f['properties']['age'], 'dom_rock': 'BASALT', 'lith_summ': [f['properties']['lith_summ'] or f['properties']['ru_name']],
        'polygons': 1, 'area_km2': round(s.area * 111.32 * 110.57 * math.cos(math.radians(c[1])), 3), 'nearest_town': 'Tenterfield' if km(c, [152.016, -29.049]) < 60 else None, 'town_dist_km': round(km(c, [152.016, -29.049]), 1),
        'centroid': [round(c[0], 5), round(c[1], 5)], 'vents_or_plugs_mapped': [], 'minocc_inside': len(inside), 'minocc_inside_by_commodity': cnt(inside), 'minocc_within_2km': len(w2), 'minocc_within_2km_by_commodity': cnt(w2),
        'minocc_gem_records': [g['properties']['site_no'] for g in near5], 'minocc_site_nos': [g['properties']['site_no'] for g in w2],
        'inferred_minerals_lithology': 'sapphire/corundum, zircon, spinel, garnet and anorthoclase megacrysts (eastern Australian basalt gem fields); agate/chalcedony amygdales; olivine (peridot)',
        'group_id': 'LFN%02d' % (i + 1), 'name': 'NSW corridor Cenozoic basalt %d' % (i + 1), 'lava_field': 'NSWFIELD01', 'state': 'NSW', 'srcid': 'nsw_geol',
        'gem_weight': 0.05 if near5 else 0, 'gem_rule': 'gem classes only, weight 0.05, never gold, capped at moderate; 0 because no gem MinOcc record (GSQ or NSW) within 5 km' if not near5 else 'gem classes only, weight 0.05, never gold, capped at moderate; gem MinOcc record within 5 km'}})
LV['meta']['nsw'] = 'NSW corridor basalts from NSW Seamless Geology (inferred flow groups, %d); the 5 km gem MinOcc gate uses NSW Mineral Occurrences equivalently (%d NSW gem records in the corridor).' % (len(bas), len(gems))
W(os.path.join(D, 'lavaflow_groups.geojson'), LV)
# --- stale flags
reg['stale']['nsw_hydro'] = 'NSW hydrolines: newest lastupdate in the corridor 2020-04-21 (flag: older than 2 years)'
reg['stale']['nsw_titles'] = 'Titles layer still lists EL9619 with expiry 2026-11-29 (expired before this build): treat title status as possibly out of date and confirm in MinView'
reg['counts'] = {'minocc': len(NSWMO), 'gem_minocc': len(gems), 'drillholes': len(B), 'core_library': len(coreids), 'workings': len(HW), 'tenure_polys': len(T), 'geology_units': len(G), 'shr': len(H), 'poi': len(P), 'avoid_new': add, 'basalt_groups': len(bas)}
W(os.path.join(D, 'nsw/region_nsw.json'), reg)
# region.json companion block (existing fields untouched)
rf = os.path.join(D, 'region.json'); RG = J(rf)
RG['nsw_corridor'] = {'bounds': C, 'lga': reg['lga'], 'town': [152.016, -29.049], 'module': 'data/nsw/region_nsw.json', 'built': TODAY}
json.dump(RG, open(rf, 'w'), indent=1)
print(json.dumps(reg['counts']), reg['asof'])
