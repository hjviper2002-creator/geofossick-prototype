#!/usr/bin/env python3
"""Bundle the data-gap outputs for 20261216b (read-only from /workspace/geofossick/data-gaps; nothing there is edited).
 - data/boreholes.geojson   : GSQ borehole series, all four LGA files merged and deduped on bore_no (CC BY 4.0, as of 2026-12-15)
 - data/lavaflow_groups.geojson : lava flow groups and fields (GSQ 1:100k geology, CC BY 4.0), geometry simplified ~20 m
 - data/mine_plans.json     : GSQ MR010730 Gympie mine plans index (no PDFs bundled; not georeferenced)
 - data/forum_finds.geojson : licensed forum/member find hook, EMPTY by default (no licensed find data exists yet)
 - (corridor tagging from vegbaseline deferred to the next build)
"""
import json, glob, os, re
from shapely.geometry import shape, mapping, box
from shapely.ops import unary_union
DG = '/workspace/geofossick/data-gaps/'
os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/..')
# boreholes
KEEP = ['bore_no', 'bore_name', 'bore_type', 'bore_subtype', 'operator_name', 'status', 'rig_release_date', 'total_depth_driller', 'total_depth_logger', 'held', 'hold_location',
        'qdex_data_link', 'company_report_no', 'company_report_link', 'borehole_pid', 'tenure_type', 'tenure_no']
out, seen, meta, regions = [], set(), None, {}
for f in sorted(glob.glob(DG + 'boreholes_*.geojson')):
    g = json.load(open(f)); meta = meta or g['meta']; regions[g['meta']['region']] = len(g['features'])
    for x in g['features']:
        p = x['properties']
        if p['bore_no'] in seen: continue
        seen.add(p['bore_no']); q = {k: p.get(k) for k in KEEP}; q['region'] = g['meta']['region']
        out.append({'type': 'Feature', 'properties': q, 'geometry': x['geometry']})
json.dump({'type': 'FeatureCollection', 'meta': {'schema': 'geofossick.boreholes/1', 'source': meta['source'], 'catalogue': meta['catalogue'], 'licence': 'CC BY 4.0', 'data_as_of': '2026-12-15',
           'built': '2026-12-16', 'regions': regions, 'fields_note': meta['fields_note'],
           'not_ingested': 'Water bores (Groundwater Database, Single Supply Licence, not CC BY) and GA borehole records (record licence not confirmed) are link-only.'}, 'features': out},
          open('data/boreholes.geojson', 'w'), separators=(',', ':'))
print('boreholes', len(out), regions)
# lava groups
g = json.load(open(DG + 'lavaflow_groups.geojson'))
for x in g['features']:
    s = shape(x['geometry']).simplify(0.0002, preserve_topology=True); x['geometry'] = json.loads(json.dumps(mapping(s)))
    def rnd(c): return [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], float) else [rnd(y) for y in c]
    x['geometry']['coordinates'] = rnd(x['geometry']['coordinates'])
g['meta']['bundled_note'] = 'geometry simplified about 20 m for the phone; downstream creek decay not computed (inside-group only)'
json.dump(g, open('data/lavaflow_groups.geojson', 'w'), separators=(',', ':'))
print('lava groups', len(g['features']), os.path.getsize('data/lavaflow_groups.geojson'))
# mine plans
plans = []
for i in range(1, 5):
    for row in json.load(open(DG + 'raw/mr010730_VP%d_listing.json' % i)):
        nm = row[0].split('/')[-1][:-4]; m = re.match(r'(\d{4})\s+(.*)', nm)
        if m: plans.append({'no': m.group(1), 'title': m.group(2), 'zip': 'Vertical Plans %d' % i, 'bytes': row[1]})
missing = json.load(open(DG + 'raw/mr010730_index_without_pdf.json'))
sample = sorted(f for f in os.listdir(DG + 'mine_plans_sample') if f.startswith('mr010730_'))
dl = [s.split('_')[1] for s in sample]
def ptype(t):
    t = t.lower()
    for k, v in [('longitudinal', 'Longitudinal section'), ('section', 'Section'), ('x-section', 'Section'), ('geolog', 'Geology'), ('plan', 'Plan')]:
        if k in t: return v
    return 'Plan or drawing (type from title)'
for p in plans: p['type'] = ptype(p['title']); p['downloaded'] = p['no'] in dl
json.dump({'schema': 'geofossick.mineplans/1', 'dataset': 'MR010730', 'title': 'Gympie Gold mine plans (Vertical Plans 1-4)', 'licence': 'CC BY 4.0 (CKAN license_id cc-by)',
           'credit': 'Geological Survey of Queensland, State of Queensland', 'portal': 'https://geoscience.data.qld.gov.au/data/map-collection/mr010730',
           'api': 'https://geoscience.data.qld.gov.au/api/3/action/package_show?id=mr010730', 'pdfs': len(plans), 'index_rows': 2665, 'missing': len(missing), 'missing_nos': missing,
           'data_as_of': '2025-05-01 (metadata modified); scanned 2023', 'georeferenced': False, 'centre': [152.6653, -26.1903], 'radius_km': 8,
           'note': 'Plans use local mine grids; they are not georeferenced, so they have no map position and no erosion points. No PDFs are bundled in the app.',
           'downloaded': [p for p in plans if p['downloaded']], 'plans': plans}, open('data/mine_plans.json', 'w'), separators=(',', ':'))
print('mine plans', len(plans), 'missing', len(missing), 'downloaded', dl)
# forum finds hook
if not os.path.exists('data/forum_finds.geojson'):
    json.dump({'type': 'FeatureCollection', 'meta': {'schema': 'geofossick.forum-finds/1', 'note': 'Licensed forum/member find reports only. Each record needs properties.licence (CC0-1.0 or CC-BY-4.0), a source URL and coordinates. Empty: no licensed find data has been ingested; forum posts stay link-only.',
               'accepted_licences': ['CC0-1.0', 'CC-BY-4.0']}, 'features': []}, open('data/forum_finds.geojson', 'w'), indent=1)
# corridor tag: deferred to the next build (vegetation baseline not integrated in 20261216b)
