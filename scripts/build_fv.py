
# Builds data/fossils.geojson and data/veins.geojson for GeoFossick (v=20261216b) from real, licence-checked sources.
import string, json, urllib.request, urllib.parse, re, datetime, sys
OUT = '/workspace/geofossick/site-publish/data/'
BOXES = [[151.4424, -28.0066, 154.4576, -25.2934], [151.6, -28.95, 152.25, -28.35], [151.6, -29.12, 152.3, -28.6]]  # 20261216d: + NSW corridor
QS = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/'
TODAY = datetime.date.today().isoformat()
def get(u, data=None):
    req = urllib.request.Request(u, data=data, headers={'User-Agent': 'GeoFossick-build/1.0'})
    with urllib.request.urlopen(req, timeout=120) as r: return json.loads(r.read().decode('utf-8'))
def arc(layer, where, fields, box, geom=True):
    out, off = [], 0
    while True:
        p = {'f': 'json', 'where': where, 'geometry': ','.join(map(str, box)), 'geometryType': 'esriGeometryEnvelope', 'inSR': '4326',
             'spatialRel': 'esriSpatialRelIntersects', 'outFields': fields, 'returnGeometry': 'true' if geom else 'false', 'outSR': '4326',
             'resultOffset': str(off), 'resultRecordCount': '1000'}
        j = get(QS + layer + '/query', urllib.parse.urlencode(p).encode())
        if 'error' in j: raise Exception(layer + ' ' + str(j['error']))
        f = j.get('features', []); out += f; off += len(f)
        if not f or not j.get('exceededTransferLimit'): break
    return out
def dedup(fs, key):
    s = {}; [s.setdefault(key(f), f) for f in fs]; return list(s.values())
def tc(t): return string.capwords((t or '').lower())
def r6(x): return round(float(x), 6)
CAT = {'ammonite': 'Ammonites', 'belemnite': 'Belemnites', 'plant': 'Plant fossils', 'vert': 'Vertebrate remains', 'micro': 'Microfossils',
       'brach': 'Brachiopods', 'trace': 'Trace fossils', 'invert': 'Other invertebrates', 'other': 'Other fossils'}
AMMO = {'ceratitida', 'goniatitida', 'prolecanitida', 'ammonitida', 'clymeniida', 'phylloceratida', 'lytoceratida', 'agoniatitida', 'anarcestida', 'ammonoidea'}
PLANT_CL = {'pinopsida', 'polypodiopsida', 'equisetopsida', 'ginkgoopsida', 'cycadopsida', 'magnoliopsida', 'lycopodiopsida', 'liliopsida', 'gnetopsida',
            'bennettitopsida', 'pteridospermopsida', 'marchantiopsida', 'bryopsida', 'isoetopsida', 'lycopsida', 'progymnospermopsida', 'filicopsida', 'pteridopsida'}
PLANT_PH = {'tracheophyta', 'bryophyta', 'marchantiophyta', 'pteridophyta', 'spermatophyta', 'coniferophyta', 'cycadophyta', 'ginkgophyta', 'magnoliophyta', 'charophyta', 'chlorophyta', 'rhodophyta'}
MICRO = {'foraminifera', 'radiolaria', 'ostracoda', 'conodonta', 'dinoflagellata', 'dinophyceae', 'bacillariophyta', 'coccolithophyceae', 'acritarcha', 'chitinozoa', 'retaria', 'polycystina'}
def cat_taxon(ph, cl, od, kingdom=''):
    ph, cl, od, k = (ph or '').lower(), (cl or '').lower(), (od or '').lower(), (kingdom or '').lower()
    if od in AMMO: return 'ammonite'
    if od == 'belemnitida': return 'belemnite'
    if k == 'plantae' or cl in PLANT_CL or ph in PLANT_PH: return 'plant'
    if ph in MICRO or cl in MICRO or od in MICRO: return 'micro'
    if ph == 'chordata' or ph == 'vertebrata': return 'vert'
    if ph == 'brachiopoda': return 'brach'
    if ph or cl: return 'invert'
    return 'other'
def cat_text(t):
    t = (t or '').upper()
    if 'AMMON' in t: return 'ammonite'
    if 'BELEM' in t: return 'belemnite'
    if re.search(r'PLANT|LEAF|LEAVES|WOOD|STEM|FLORA|POLLEN|SPORE|GLOSSOPTERIS|FERN', t): return 'plant' if not re.search(r'POLLEN|SPORE', t) else 'micro'
    if re.search(r'RADIOLAR|FORAM|CONODONT|OSTRACOD|MICRO|PALYNO|ACRITARCH', t): return 'micro'
    if re.search(r'BRACHIOP|BRACHIP', t): return 'brach'
    if re.search(r'TRAIL|BURROW|TRACE|ICHNO|TRACK', t): return 'trace'
    if re.search(r'(?<!IN)VERTEBRATE|\bBONES?\b|\bFISH|\bTOOTH|\bTEETH|REPTILE|MAMMAL', t): return 'vert'
    if re.search(r'INVERTEBRATE|SHELL|SHL|CRINOID|CRIN|CORAL|BIVALVE|GASTROPOD|BRYOZO|TRILOBITE|MOLLUSC|PELECYP', t): return 'invert'
    return 'other'
F = []; SRC = {}
# 1) GSQ Fossil Sites (GeologyObservations layer 3), CC BY 4.0 confirmed on data.qld.gov.au package queensland-geology-observations-web-map-service-json
g = []
for b in BOXES: g += arc('GeoscientificInformation/GeologyObservations/MapServer/3', '1=1', 'site_no,field_id,sheet_name,type,comments', b)
g = dedup(g, lambda f: (f['attributes']['site_no'], f['attributes']['type'], f['attributes']['comments']))
for f in g:
    a = f['attributes']; c = cat_text((a.get('type') or '') + ' ' + (a.get('comments') or ''))
    if c == 'invert' and 'BRACHIOP' in (a.get('type') or ''): c = 'brach'
    F.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [r6(f['geometry']['x']), r6(f['geometry']['y'])]},
              'properties': {'src': 'gsq_fossil', 'id': 'gsqf-%s-%d' % (a['site_no'], len(F)), 'site': a['site_no'], 'cat': c, 'name': tc(a.get('type') or 'Fossil site'),
                             'what': a.get('comments') or '', 'sheet': a.get('sheet_name') or '', 'acc_m': None}})
SRC['gsq_fossil'] = {'n': len(g), 'name': 'GSQ Geology observations: Fossil Sites (layer 3)', 'licence': 'CC BY 4.0, © State of Queensland', 'asof': TODAY,
                     'url': QS + 'GeoscientificInformation/GeologyObservations/MapServer/3', 'licence_check': 'data.qld.gov.au package queensland-geology-observations-web-map-service-json: license_id CC-BY-4.0'}
# 2) Paleobiology Database occurrences
pb_n = 0; pb_lic = None
for b in BOXES:
    u = 'https://paleobiodb.org/data1.2/occs/list.json?lngmin=%s&latmin=%s&lngmax=%s&latmax=%s&show=coords,class,loc,strat,ref,prec&datainfo&limit=all' % tuple(b)
    j = get(u); pb_lic = pb_lic or (j.get('data_license'), j.get('license_url'))
    for r in j.get('records', []):
        c = cat_taxon(r.get('phl'), r.get('cll'), r.get('odl'))
        F.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [r6(r['lng']), r6(r['lat'])]},
                  'properties': {'src': 'pbdb', 'id': 'pbdb-' + r['oid'].split(':')[-1], 'cat': c, 'name': r.get('idn') or r.get('tna') or 'Fossil occurrence',
                                 'what': ' · '.join(x for x in [r.get('cll'), r.get('odl'), r.get('oei')] if x), 'fm': r.get('sfm') or r.get('fmm') or '',
                                 'place': r.get('ggc') or '', 'ref': (r.get('ref') or '')[:220], 'prec': r.get('prc') or '', 'coll': r.get('cid')}}); pb_n += 1
SRC['pbdb'] = {'n': pb_n, 'name': 'Paleobiology Database occurrences', 'licence': (pb_lic[0] or '?') + ((' (' + pb_lic[1] + ')') if pb_lic and pb_lic[1] else ''), 'asof': TODAY, 'url': 'https://paleobiodb.org/data1.2/occs/list.json'}
# 3) GBIF fossil specimens: keep CC0 and CC BY only; NC/unknown licence records stay hidden (counted, link only)
gb_n = 0; gb_hidden = 0
for b in BOXES:
    off = 0
    while True:
        u = 'https://api.gbif.org/v1/occurrence/search?basisOfRecord=FOSSIL_SPECIMEN&hasCoordinate=true&decimalLatitude=%s,%s&decimalLongitude=%s,%s&limit=300&offset=%d' % (b[1], b[3], b[0], b[2], off)
        j = get(u)
        for r in j['results']:
            lic = r.get('license') or ''
            if not re.search(r'publicdomain/zero|licenses/by/4\.0', lic): gb_hidden += 1; continue
            c = cat_taxon(r.get('phylum'), r.get('class'), r.get('order'), r.get('kingdom'))
            F.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [r6(r['decimalLongitude']), r6(r['decimalLatitude'])]},
                      'properties': {'src': 'gbif', 'id': 'gbif-%s' % r['key'], 'cat': c, 'name': r.get('scientificName') or 'Fossil specimen',
                                     'what': ' · '.join(x for x in [r.get('class'), r.get('order')] if x), 'inst': r.get('institutionCode') or '', 'ds': r.get('datasetName') or '',
                                     'lic': 'CC0' if 'zero' in lic else 'CC BY 4.0', 'acc_m': r.get('coordinateUncertaintyInMeters'), 'fm': r.get('formation') or '', 'url': 'https://www.gbif.org/occurrence/%s' % r['key']}}); gb_n += 1
        off += len(j['results'])
        if j.get('endOfRecords') or not j['results']: break
SRC['gbif'] = {'n': gb_n, 'hidden_licence': gb_hidden, 'name': 'GBIF fossil specimens (per-record licence)', 'licence': 'per record: CC0 or CC BY 4.0 kept; others hidden', 'asof': TODAY, 'url': 'https://api.gbif.org/v1/occurrence/search?basisOfRecord=FOSSIL_SPECIMEN'}
# MinOcc fossil commodity (if any)
mo = []
for b in BOXES: mo += arc('GeoscientificInformation/MiningResources/MapServer/12', "upper(all_commodities) like '%FOSS%' or upper(main_commodity) like '%FOSSIL%'", 'site_no,occur_name,main_commodity,all_commodities,date_current', b)
SRC['minocc_fossil'] = {'n': len(mo), 'name': 'GSQ MinOcc records with a fossil commodity', 'licence': 'CC BY 4.0, © State of Queensland', 'asof': TODAY}
for f in mo:
    a = f['attributes']
    F.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [r6(f['geometry']['x']), r6(f['geometry']['y'])]},
              'properties': {'src': 'minocc_fossil', 'id': 'mof-%s' % a['site_no'], 'cat': cat_text(a.get('all_commodities')), 'name': a.get('occur_name') or 'MinOcc fossil record', 'what': a.get('all_commodities') or ''}})
json.dump({'type': 'FeatureCollection', 'meta': {'built': TODAY, 'cats': CAT, 'sources': SRC, 'boxes': BOXES,
           'note': 'Recorded fossil localities only. Trove/SLQ references are not included (no confirmed open-data licence in the spec); link only.'}, 'features': F},
          open(OUT + 'fossils.geojson', 'w'), separators=(',', ':'))
print('fossils', len(F), {k: v['n'] for k, v in SRC.items()}, 'gbif hidden', gb_hidden, 'pbdb licence', pb_lic)
# ---------------- veins ----------------
V = []; VS = {}
l6 = []
for b in BOXES: l6 += arc('GeoscientificInformation/GeologyDetailed/MapServer/6', '1=1', 'objectid,type,id_desc,name,methods,source,scale', b)
l6 = dedup(l6, lambda f: f['attributes']['objectid'])
kinds = {}
for f in l6:
    a = f['attributes']; d = (a.get('id_desc') or ''); kinds[d] = kinds.get(d, 0) + 1
    q = bool(re.search(r'containing quartz$', d, re.I))
    if not (q or d.strip().lower() == 'dyke or vein'): continue   # stated non-quartz compositions (porphyry, rhyolite, dolerite...) and geophysics-interpreted lines are not drawn as veins
    for path in f['geometry'].get('paths', []):
        V.append({'type': 'Feature', 'geometry': {'type': 'LineString', 'coordinates': [[r6(x), r6(y)] for x, y in path]},
                  'properties': {'src': 'gsq_l6', 'id': 'gv-%s-%d' % (a['objectid'], len(V)), 'kind': 'mapped', 'desc': d, 'quartz': q, 'name': a.get('name') or '',
                                 'methods': a.get('methods') or '', 'scale': a.get('scale') or '', 'srcnote': a.get('source') or ''}})
VS['gsq_l6'] = {'n': sum(1 for v in V if v['properties']['src'] == 'gsq_l6'), 'kinds_in_layer': kinds, 'name': 'GSQ Detailed dykes, veins or sills (GeologyDetailed layer 6)', 'licence': 'CC BY 4.0, © State of Queensland', 'asof': TODAY}
ob = []
W = "upper(structure) like '%VEIN%' or upper(description_) like '%VEIN%' or upper(description_) like '%QUARTZ%' or upper(description_) like '%QTZ%' or upper(description_) like '%REEF%' or upper(description_) like '%LODE%'"
for L in (1, 2, 5):
    for b in BOXES: ob += [(L, f) for f in arc('GeoscientificInformation/GeologyObservations/MapServer/%d' % L, W, 'objectid,site_no,type_,structure,description_,dip_plunge,azimuth', b)]
ob = dedup(ob, lambda t: (t[0], t[1]['attributes']['objectid']))
for L, f in ob:
    a = f['attributes']
    V.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [r6(f['geometry']['x']), r6(f['geometry']['y'])]},
              'properties': {'src': 'gsq_obs', 'id': 'gvo-%d-%s' % (L, a['objectid']), 'kind': 'obs', 'desc': (a.get('description_') or a.get('structure') or '').capitalize(), 'site': a.get('site_no'),
                             'dip': a.get('dip_plunge'), 'az': a.get('azimuth'), 'layer': L, 'quartz': bool(re.search(r'QUARTZ|QTZ', (a.get('description_') or '').upper()))}})
VS['gsq_obs'] = {'n': len(ob), 'name': 'GSQ Geology observations: structural measurements mentioning veins/quartz (layers 1, 2, 5)', 'licence': 'CC BY 4.0, © State of Queensland', 'asof': TODAY}
RX = r"(REEF|LODE|LEADER| LINE\b)"
mo = []
for b in BOXES: mo += arc('GeoscientificInformation/MiningResources/MapServer/12', "upper(occur_name) like '%REEF%' or upper(occur_name) like '%LODE%' or upper(occur_name) like '%LEADER%' or upper(occur_name) like '% LINE%'", 'site_no,occur_name,main_commodity,date_current', b)
am = []
for b in BOXES: am += arc('GeoscientificInformation/AbandonedMines/MapServer/45', "upper(mine_name) like '%REEF%' or upper(mine_name) like '%LODE%' or upper(mine_name) like '%LEADER%' or upper(mine_name) like '% LINE%'", 'objectid,mine_name,feature_type,minocc_id', b)
pts = []
for f in dedup(mo, lambda f: f['attributes']['site_no']):
    a = f['attributes']; nm = a['occur_name']
    if re.search(r'CREEK|HILL|MINING CO', nm) and not re.search(r'REEF|LEADER', nm): continue  # place names such as "Lode Creek" are not a reef
    pts.append(('minocc', nm, [r6(f['geometry']['x']), r6(f['geometry']['y'])], a.get('main_commodity') or '', 'GSQ MinOcc site %s' % a['site_no'], a.get('date_current')))
for f in dedup(am, lambda f: f['attributes']['objectid']):
    a = f['attributes']; nm = a['mine_name']
    pts.append(('amp', nm, [r6(f['geometry']['x']), r6(f['geometry']['y'])], a.get('feature_type') or '', 'AMP mine opening %s' % a['objectid'], None))
def reefkey(n):
    n = n.upper(); m = re.search(r"([A-Z0-9'.\- ]*?(REEF|LODE|LEADER|LINE))", n)
    k = (m.group(1) if m else n).strip(" -'"); return re.sub(r'\s+', ' ', k)
groups = {}
for p in pts: groups.setdefault(reefkey(p[1]), []).append(p)
import math
def dkm(a, b): return math.hypot((a[0]-b[0])*111.32*math.cos(math.radians(a[1])), (a[1]-b[1])*110.57)
ninf = 0
for k, ps in groups.items():
    for p in ps:
        V.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': p[2]},
                  'properties': {'src': 'reef_' + p[0], 'id': 'vr-%d' % len(V), 'kind': 'named', 'name': tc(p[1]), 'reef': tc(k), 'what': p[3], 'rec': p[4]}})
    if len(ps) >= 2:
        c = sorted(ps, key=lambda p: (p[2][0], p[2][1]))
        if all(dkm(c[i][2], c[i+1][2]) <= 3 for i in range(len(c)-1)):
            V.append({'type': 'Feature', 'geometry': {'type': 'LineString', 'coordinates': [p[2] for p in c]},
                      'properties': {'src': 'reef_join', 'id': 'vi-%d' % len(V), 'kind': 'inferred', 'reef': tc(k), 'n': len(c),
                                     'why': 'inferred from %d aligned workings on the %s (shared name in the records)' % (len(c), tc(k))}}); ninf += 1
VS['reef'] = {'n_points': len(pts), 'inferred_traces': ninf, 'name': 'GSQ MinOcc and AMP records whose names mark a reef, lode, leader or line', 'licence': 'CC BY 4.0, © State of Queensland', 'asof': TODAY}
json.dump({'type': 'FeatureCollection', 'meta': {'built': TODAY, 'sources': VS, 'boxes': BOXES,
           'note': 'GSQ layer 6 does not record vein composition except where the description says so; observation azimuth is as recorded (the service does not say whether it is strike or dip direction).'}, 'features': V},
          open(OUT + 'veins.geojson', 'w'), separators=(',', ':'))
print('veins', len(V), {k: (v.get('n'), v.get('inferred_traces')) for k, v in VS.items()}, 'l6 kinds', kinds)
