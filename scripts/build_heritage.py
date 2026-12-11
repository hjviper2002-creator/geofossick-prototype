#!/usr/bin/env python3
"""Build GeoFossick Heritage and History seed (v1). Sources: SLQ Picture Queensland (data.qld.gov.au CKAN datastore, CC BY 4.0,
copyright-expired photos), GSQ Open Data Portal map collections (CC BY), QSA digitised collection index (CC BY 4.0), Trove (seed clippings,
public domain pre-1955). Writes data/heritage.json, data/heritage/img/*.jpg, data/packs/heritage_<pack>.json and updates packs.json/hubs.json."""
import json, os, re, sys, math, io, urllib.request, urllib.parse, concurrent.futures as cf, datetime
from PIL import Image
ROOT = sys.argv[1]; D = ROOT + '/data/'; IMG = D + 'heritage/img/'; os.makedirs(IMG, exist_ok=True)
TODAY = datetime.date.today().isoformat()
UA = {'User-Agent': 'GeoFossick-build/1 (heritage seed)'}
def get(u, t=40):
    return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=t).read()
PQ_RES = '8a327cf9-cff9-4b34-a461-6f883bdc3a48'
SQ = [151.4424, -28.0066, 154.4576, -25.2934]; ST = [151.6, -28.95, 152.25, -28.35]
inb = lambda x, y, b: b[0] <= x <= b[2] and b[1] <= y <= b[3]
PLACES = ['Gympie mine', 'Gympie gold', 'Gympie', 'Kilkivan', 'Imbil', 'Amamoor', 'Kandanga', 'Brooloo', 'Pomona', 'Cooran', 'Kenilworth', 'Maleny',
  'Nambour', 'Eumundi', 'Woodford', 'Kilcoy', 'Montville', 'Mapleton', 'Yandina', 'Tewantin', 'Esk', 'Nanango', 'Kingaroy', 'Gayndah', 'Mount Perry',
  'Maryborough', 'Stanthorpe tin', 'Stanthorpe', 'Wallangarra', 'Ballandean', 'Eidsvold', 'Biggenden', 'Toowoomba', 'Ipswich colliery', 'Enoggera']
recs = {}
for q in PLACES:
    u = 'https://www.data.qld.gov.au/api/3/action/datastore_search?' + urllib.parse.urlencode({'resource_id': PQ_RES, 'q': q, 'limit': 120})
    try: js = json.loads(get(u))['result']['records']
    except Exception as e: print('pq fail', q, e); continue
    for r in js:
        m = re.search(r'(-?\d+\.\d+),\s*(-?\d+\.\d+)', r.get('dcterms:spatial') or '')
        if not m: continue
        lat, lon = float(m.group(1)), float(m.group(2))
        if not (inb(lon, lat, SQ) or inb(lon, lat, ST)): continue
        yr = re.search(r'(1[789]\d\d)', r.get('dcterms:temporal') or '')
        yr = int(yr.group(1)) if yr else None
        rights = r.get('dc:rights') or ''
        if 'expired' not in rights.lower() or (yr and yr >= 1955): continue
        recs[r['_id']] = dict(r, lat=lat, lon=lon, yr=yr)
print('PQ records in area', len(recs))
# group: mine sites from subject "X - Mines - Name", else settlement by place name
sites = {}
def sid(s): return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:60]
for r in recs.values():
    subj = r.get('dc:subject') or ''; place = (r.get('dcterms:spatial') or '').split(';')[0].strip()
    mm = re.search(r'(\w[\w ]*?) - Mines - ([A-Z][\w .&\'-]*?)(?:,| ca| \d|$)', subj)
    if mm: key, name, kind = 'mine-' + sid(mm.group(2)), mm.group(2).strip(), 'mine'
    else: key, name, kind = 'place-' + sid(place), place.replace(', Queensland', ''), 'settlement'
    s = sites.setdefault(key, {'id': key, 'name': name, 'kind': kind, 'place': place.replace(', Queensland', ''), 'lat': r['lat'], 'lon': r['lon'], 'loc_note': 'Photo catalogue location (often the town centre, not the exact site)', 'items': []})
    s['items'].append(r)
# keep sites with >=1 item; cap images per site; prefer mines
out = []
for s in sorted(sites.values(), key=lambda s: (s['kind'] != 'mine', -len(s['items']))):
    s['items'] = sorted(s['items'], key=lambda r: (r['yr'] or 9999))[:6]
    out.append(s)
out = out[:60]
# resolve handle -> IE id -> thumbnail; self-host as small JPEG
def thumb(r):
    h = r.get('SLQ_Digitool_viewer') or ''
    try:
        req = urllib.request.Request(h.replace('http://', 'https://'), headers=UA, method='HEAD')
        fin = urllib.request.urlopen(req, timeout=30).geturl()
        ie = re.search(r'(IE\d+)', fin).group(1)
        raw = get('https://digital.slq.qld.gov.au/delivery/DeliveryManagerServlet?dps_pid=%s&dps_func=thumbnail' % ie)
        im = Image.open(io.BytesIO(raw)).convert('RGB'); im.thumbnail((320, 320))
        fn = 'pq_%s.jpg' % r['_id']; im.save(IMG + fn, 'JPEG', quality=72, optimize=True)
        return r['_id'], ie, fn
    except Exception as e:
        return r['_id'], None, None
allr = [r for s in out for r in s['items']]
with cf.ThreadPoolExecutor(12) as ex: TH = {a: (ie, fn) for a, ie, fn in ex.map(thumb, allr)}
print('thumbs ok', sum(1 for v in TH.values() if v[1]), 'of', len(TH))
for s in out:
    its = []
    for r in s['items']:
        ie, fn = TH.get(r['_id'], (None, None))
        its.append({'type': 'photo', 'title': r['dc:title'], 'year': r['yr'], 'creator': r.get('dc:creator'), 'desc': (r.get('dc:description') or '')[:300],
          'img': ('data/heritage/img/' + fn) if fn else None, 'cached': bool(fn), 'url': ('https://collections.slq.qld.gov.au/viewer/' + ie) if ie else r.get('SLQ_Digitool_viewer'),
          'source': 'SLQ Picture Queensland', 'publisher': r.get('dc:publisher'), 'ident': (r.get('dc:identifier') or '').strip(),
          'licence': 'Copyright expired (SLQ); metadata CC BY 4.0 (data.qld.gov.au)', 'pd': True})
    s['items'] = its
    s['images'] = sum(1 for i in its if i['img'])
# GSQ old mine plans (CC BY), link-out (files are 2-15 MB scans)
gsq = []
for q in ['gympie', 'kilkivan', 'stanthorpe', 'mount perry', 'eidsvold', 'black snake', 'imbil']:
    u = 'https://geoscience.data.qld.gov.au/api/3/action/package_search?' + urllib.parse.urlencode({'q': q, 'fq': 'type:map-collection', 'rows': 40})
    try: res = json.loads(get(u))['result']['results']
    except Exception as e: print('gsq fail', q, e); continue
    for p in res:
        t = p['title']
        if not re.search(r'mine|plan|goldfield|gold field|mining', t, re.I): continue
        try: sp = json.loads(p.get('spatial') or 'null'); cs = sp['coordinates'][0]; cx = sum(c[0] for c in cs[:-1]) / (len(cs) - 1); cy = sum(c[1] for c in cs[:-1]) / (len(cs) - 1)
        except Exception: cx = cy = None
        if cx is None or not (inb(cx, cy, SQ) or inb(cx, cy, ST)): continue
        yr = re.search(r'(1[89]\d\d)', t)
        gsq.append({'type': 'plan', 'title': t, 'year': int(yr.group(1)) if yr else None, 'url': 'https://geoscience.data.qld.gov.au/data/map-collection/' + p['name'],
          'source': 'GSQ Open Data Portal (map collection %s)' % p['name'].upper(), 'licence': p.get('license_title') or 'Creative Commons Attribution', 'pd': False, 'cached': False,
          'files': p.get('num_resources'), 'q': q, 'sheet_centre': [round(cx, 4), round(cy, 4)], 'note': 'Scanned plan (shafts/adits where drawn). Not georeferenced by GSQ; catalogue extent is a map-sheet tile, so no overlay is drawn.'})
seen = set(); gsq = [g for g in gsq if not (g['url'] in seen or seen.add(g['url']))]
print('GSQ plans', len(gsq))
# QSA digitised index (CC BY 4.0) — survey plans in the area, link-out
qsa = []
for q in ['survey plan Gympie', 'plan Gympie goldfield', 'survey plan Stanthorpe', 'plan Kilkivan', 'survey plan Maleny', 'plan Imbil']:
    u = 'https://www.data.qld.gov.au/api/3/action/datastore_search?' + urllib.parse.urlencode({'resource_id': '2bd374bc-ca0d-4903-ba54-11109f91cb88', 'q': q, 'limit': 30})
    try: rr = json.loads(get(u))['result']
    except Exception as e: print('qsa fail', q, e); continue
    for r in rr['records']:
        t = ' '.join(str(r.get(k) or '') for k in r if k.lower() in ('title', 'item title', 'description'))
        if not t.strip(): t = json.dumps({k: v for k, v in r.items() if k != '_id'})[:200]
        link = next((str(v) for v in r.values() if isinstance(v, str) and v.startswith('http')), None)
        qsa.append({'type': 'survey_plan', 'title': t.strip()[:200], 'url': link or 'https://www.archivessearch.qld.gov.au/series/S17667', 'source': 'Queensland State Archives digitised collection', 'licence': 'Index CC BY 4.0; item per QSA rights', 'pd': False, 'cached': False, 'q': q})
print('QSA items', len(qsa), (qsa[:1]))
# Trove seed clippings (verified title/publication/date via Trove page metadata); single-source, public domain (pre-1955)
TROVE = [
 {'site': 'mine-two-mile-gympie', 'name': 'Two Mile reef (Gympie)', 'lat': -26.163, 'lon': 152.676, 'title': 'Mining.', 'publication': 'Gympie Times and Mary River Mining Gazette', 'date': '1879-06-21', 'page': 3, 'url': 'https://trove.nla.gov.au/newspaper/page/19191914', 'snippet': 'Excellent prospects had been obtained from a new reef at the Two-mile; the locality had been visited by the Warden.'},
 {'site': 'place-enoggera', 'name': 'Enoggera (Cedar Creek)', 'lat': -27.42, 'lon': 152.92, 'title': 'MINING NOTES.', 'publication': 'Gympie Times and Mary River Mining Gazette', 'date': '1903-06-13', 'page': 2, 'url': 'https://trove.nla.gov.au/newspaper/page/19128874', 'snippet': 'A fossicker in Cedar Creek, Enoggera, found a nugget of gold worth \u00a314.'},
 {'site': 'place-cedar-pocket', 'name': 'Cedar Pocket', 'lat': -26.205, 'lon': 152.75, 'title': 'CEDAR POCKET.', 'publication': 'Gympie Times and Mary River Mining Gazette', 'date': '1912-03-19', 'page': 2, 'url': 'https://trove.nla.gov.au/newspaper/article/189215252', 'snippet': 'Correspondent\u2019s district news from Cedar Pocket (farming, rain).'}]
byid = {s['id']: s for s in out}
for t in TROVE:
    s = byid.get(t['site'])
    if not s:
        s = {'id': t['site'], 'name': t['name'], 'kind': 'mine' if t['site'].startswith('mine') else 'settlement', 'place': t['name'], 'lat': t['lat'], 'lon': t['lon'], 'loc_note': 'Approximate location from the article (locality only)', 'items': [], 'images': 0}
        out.append(s); byid[s['id']] = s
    s['items'].insert(0, {'type': 'newspaper', 'title': t['title'], 'publication': t['publication'], 'date': t['date'], 'page': t['page'], 'url': t['url'], 'snippet': t['snippet'],
      'source': 'Trove (National Library of Australia)', 'licence': 'Public domain (published before 1955)', 'pd': True, 'cached': True, 'single_source': True})
# GSQ goldfield plans site at Gympie
gp = [g for g in gsq if g['q'] == 'gympie']
if gp:
    s = byid.get('place-gympie') or out[0]
    s.setdefault('plans', []).extend(gp)
for g in gsq:
    if g['q'] == 'gympie': continue
    near = min(out, key=lambda s: (s['lon'] - g['sheet_centre'][0]) ** 2 + (s['lat'] - g['sheet_centre'][1]) ** 2)
    if g['q'].split()[0] in near['name'].lower(): near.setdefault('plans', []).append(g)
    else:
        sidk = 'plans-' + sid(g['q'])
        s = byid.get(sidk)
        if not s:
            s = {'id': sidk, 'name': g['q'].title() + ' (GSQ plans)', 'kind': 'plans', 'place': g['q'].title(), 'lat': g['sheet_centre'][1], 'lon': g['sheet_centre'][0], 'loc_note': 'GSQ map-sheet centre (approximate)', 'items': [], 'images': 0}
            out.append(s); byid[sidk] = s
        s.setdefault('plans', []).append(g)
if qsa and 'place-gympie' in byid: byid['place-gympie']['archives'] = qsa[:12]
# georeferenced overlay: earliest open QLD orthophoto (TimeSeries/AerialOrtho_AllUsers), rendered on device via exportImage
ORTHO = 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/TimeSeries/AerialOrtho_AllUsers/ImageServer'
def earliest(lon, lat):
    u = ORTHO + '/query?' + urllib.parse.urlencode({'geometry': '%f,%f' % (lon, lat), 'geometryType': 'esriGeometryPoint', 'inSR': 4326, 'spatialRel': 'esriSpatialRelIntersects', 'outFields': 'objectid,name,year,lowps', 'returnGeometry': 'false', 'f': 'json'})
    try: fs = json.loads(get(u))['features']
    except Exception: return None
    fs = [f['attributes'] for f in fs if f['attributes'].get('year') and f['attributes'].get('lowps', 99) <= 0.5]
    return min(fs, key=lambda a: a['year']) if fs else None
def ov(s):
    if s['kind'] != 'mine' and not s.get('plans'): return s, None
    a = earliest(s['lon'], s['lat']); return s, a
with cf.ThreadPoolExecutor(8) as ex:
    for s, a in ex.map(ov, out):
        if a:
            d = 0.006; bb = [round(s['lon'] - d, 5), round(s['lat'] - d, 5), round(s['lon'] + d, 5), round(s['lat'] + d, 5)]
            s['overlay'] = {'kind': 'ortho', 'title': 'Earliest open aerial orthophoto: %s (%d)' % (a['name'], a['year']), 'year': a['year'], 'bbox': bb,
              'url': ORTHO + '/exportImage?' + urllib.parse.urlencode({'bbox': ','.join(map(str, bb)), 'bboxSR': 4326, 'imageSR': 4326, 'size': '768,768', 'format': 'jpg', 'f': 'image', 'mosaicRule': json.dumps({'mosaicMethod': 'esriMosaicLockRaster', 'lockRasterIds': [a['objectid']]})}),
              'licence': 'CC BY 4.0, State of Queensland (Department of Resources)', 'note': 'Georeferenced (orthorectified). Earliest public capture on the open service; not a historic plan.'}
# cross-link to MinOcc by distance + name
mo = json.load(open(D + 'region_minocc.geojson'))['features']
STOP = {'mine', 'mines', 'gold', 'no', 'the', 'and', 'co', 'company', 'reef', 'shaft', 'gympie', 'north', 'south', 'east', 'west', 'new', 'old', 'united', 'extended', 'queensland', 'qld', 'creek', 'tin', 'wheal', 'mining', 'colliery', 'copper', 'bismuth', 'mt', 'mount', 'mile', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'staff', 'claim', 'lease', 'deep', 'deeps', 'block', 'great', 'little', 'upper', 'lower', 'magnesite', 'wolfram'}
def toks(s): return {t for t in re.findall(r'[a-z]+', (s or '').lower()) if t not in STOP and len(t) > 2}
def km(a, b, c, d): return math.hypot((c - a) * 111.32 * math.cos(math.radians(b)), (d - b) * 110.57)
LINK_KM = 3.0
for s in out:
    if s['kind'] != 'mine': continue
    st = toks(s['name']); best = None
    for f in mo:
        x, y = f['geometry']['coordinates']; dk = km(s['lon'], s['lat'], x, y)
        if dk > LINK_KM: continue
        ov_ = st & toks(f['properties'].get('occur_name'))
        if ov_ and len(ov_) * 2 >= len(st) and (best is None or (len(ov_), -dk) > (best[0], -best[1])): best = (len(ov_), dk, f)
    if best:
        p = best[2]['properties']; s['minocc'] = {'site_no': p.get('site_no'), 'name': p.get('occur_name'), 'km': round(best[1], 2), 'lonlat': best[2]['geometry']['coordinates'], 'match': 'name + within %.0f km' % LINK_KM}
    else: s['minocc'] = None
for s in out:
    s.pop('items_raw', None)
    s['lat'] = round(s['lat'], 6); s['lon'] = round(s['lon'], 6)
# pack assignment
packs = json.load(open(D + 'packs.json'))
def pack_of(s):
    for p in packs['packs']:
        b = p['bbox']
        if inb(s['lon'], s['lat'], b): return p['id']
    return None
for s in out: s['pack'] = pack_of(s)
H = {'schema': 'geofossick.heritage/1', 'built': TODAY, 'data_as_of': TODAY, 'stale_days': 30, 'link_km': LINK_KM,
  'sources': [
   {'id': 'pq', 'name': 'SLQ Picture Queensland (copyright-expired photographs)', 'url': 'https://www.data.qld.gov.au/dataset/picture-queensland', 'api': 'https://www.data.qld.gov.au/api/3/action/datastore_search?resource_id=' + PQ_RES, 'licence': 'CC BY 4.0 (dataset); images copyright expired'},
   {'id': 'trove', 'name': 'Trove API v3 (newspapers, gazettes, pictures)', 'url': 'https://api.trove.nla.gov.au/v3/', 'licence': 'Pre-1955 newspapers public domain; Trove metadata CC BY / NLA terms'},
   {'id': 'gsq', 'name': 'GSQ Open Data Portal map collections (old mine plans)', 'url': 'https://geoscience.data.qld.gov.au/', 'licence': 'CC BY 4.0'},
   {'id': 'qsa', 'name': 'Queensland State Archives digitised collection index', 'url': 'https://www.data.qld.gov.au/dataset/queensland-state-archives-digitised-collection', 'licence': 'CC BY 4.0'},
   {'id': 'ortho', 'name': 'QLD TimeSeries AerialOrtho (earliest open orthophoto)', 'url': ORTHO, 'licence': 'CC BY 4.0, State of Queensland'},
   {'id': 'qimagery', 'name': 'QImagery (historical aerial photos and cadastral maps)', 'url': 'https://qimagery.information.qld.gov.au/', 'licence': 'Link out only in v1'},
   {'id': 'societies', 'name': 'Local historical societies (Gympie Gold Mining & Historical Museum, Maleny, Stanthorpe Heritage Museum, Kilkivan)', 'url': 'https://www.gympiegoldmuseum.com.au/', 'licence': 'Link out only; permission needed to cache'}],
  'sites': out}
json.dump(H, open(D + 'heritage.json', 'w'), separators=(',', ':'))
# regional heritage packs: site records + self-hosted images (counted against headroom)
tot = 0
for p in packs['packs']:
    ss = [s for s in out if s['pack'] == p['id']]
    fn = D + 'packs/heritage_%s.json' % p['id']
    json.dump({'schema': 'geofossick.heritage-pack/1', 'pack': p['id'], 'data_as_of': TODAY, 'sites': [s['id'] for s in ss]}, open(fn, 'w'), separators=(',', ':'))
    imgs = sorted({i['img'] for s in ss for i in s['items'] if i.get('img')})
    b = os.path.getsize(fn) + sum(os.path.getsize(ROOT + '/' + i) for i in imgs)
    p['heritage'] = {'url': 'data/packs/heritage_%s.json' % p['id'], 'sites': len(ss), 'images': imgs, 'bytes': b, 'budget': 'headroom'}
    tot += b
json.dump(packs, open(D + 'packs.json', 'w'), separators=(',', ':'))
hb = os.path.getsize(D + 'heritage.json')
print(json.dumps({'sites': len(out), 'mines': sum(s['kind'] == 'mine' for s in out), 'images': sum(s['images'] for s in out), 'overlays': sum(1 for s in out if s.get('overlay')),
  'linked': sum(1 for s in out if s['kind'] == 'mine' and s.get('minocc')), 'unlinked': sum(1 for s in out if s['kind'] == 'mine' and not s.get('minocc')),
  'newspaper': sum(1 for s in out for i in s['items'] if i['type'] == 'newspaper'), 'plans': sum(len(s.get('plans', [])) for s in out), 'heritage_json': hb, 'packs_heritage_total': tot,
  'img_dir': sum(os.path.getsize(IMG + f) for f in os.listdir(IMG))}))
