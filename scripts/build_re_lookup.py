#!/usr/bin/env python3
"""data/re_lookup.json: Regional Ecosystem Description Database (REDD) v13.1 (May 2024), Queensland Herbarium (DESI), CC BY 4.0,
https://www.qld.gov.au/environment/plants-animals/plants/ecosystems/descriptions/download . Bioregions 11 (Brigalow Belt), 12 (South East Queensland),
13 (New England Tableland: Stanthorpe). Per RE: short description, BVG 1:1M, biodiversity status, VM Act class and the tree genera/species named in the
short description, in the order written there. These are the characteristic or dominant canopy species of the description, not a survey of the spot.
Usage: build_re_lookup.py REDD.csv"""
import csv, json, re, sys, os, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TREES = 'Eucalyptus|Corymbia|Angophora|Lophostemon|Syncarpia|Melaleuca|Casuarina|Allocasuarina|Acacia|Araucaria|Agathis|Callitris|Brachychiton|Backhousia|Argyrodendron|Flindersia|Ficus|Archontophoenix|Livistona|Leptospermum|Banksia|Eremophila|Geijera|Cupaniopsis|Castanospermum|Grevillea|Hakea|Tristaniopsis|Waterhousea|Cryptocarya|Ceratopetalum|Nothofagus|Toona|Alphitonia|Elaeocarpus|Dendrocnide|Planchonella|Excoecaria|Avicennia|Rhizophora|Bruguiera|Ceriops|Pandanus|Xanthorrhoea|Lysicarpus|Choricarpia|Cyclophyllum|Pouteria|Ehretia|Atalaya|Lysiphyllum|Terminalia|Owenia|Alectryon|Psydrax|Notelaea|Exocarpos'
rx = re.compile(r'\b(' + TREES + r'|[A-Z]\.)\s+(spp\.|sp\.|[a-z][a-z\-]+(?:\s+(?:subsp|var)\.\s+[a-z\-]+)?)')
rows = list(csv.DictReader(open(sys.argv[1], encoding='utf-8-sig', errors='replace')))
out = {}
for r in rows:
    if r.get('DEFUNCT', '').strip().lower() == 'defunct': continue
    b = (r.get('BIOREGION_ID') or '').strip()
    if b not in ('11', '12', '13'): continue
    sd = (r.get('SHORT_DESCRIPTION') or '').replace('\u00b2', '').strip()
    trees = []
    last = {}
    for m in rx.finditer(sd):
        g, sp = m.group(1), m.group(2)
        if g.endswith('.'):
            g = last.get(g[0])
            if not g: continue
        else: last[g[0]] = g
        if sp in ('and', 'or', 'with', 'on', 'in'): continue
        t = g + ' ' + sp
        if t not in trees: trees.append(t)
    out[r['NAME'].strip()] = [sd[:220], (r.get('BVG1M') or '').strip(), (r.get('BIODIVERSITY_STATUS') or '').strip(), (r.get('VMA_CLASS') or '').strip(), trees[:6]]
import requests
SVC = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Biota/RegionalEcosystemMapping/MapServer'
lut = requests.get(SVC + '/34/query', params=dict(f='json', where='1=1', outFields='dbvg1m,bvg_description', resultRecordCount=2000), timeout=120).json()['features']
BVG = {a['attributes']['dbvg1m'].strip(): (a['attributes']['bvg_description'] or '').strip()[:260] for a in lut if a['attributes'].get('dbvg1m')}
ren = requests.get(SVC + '/7', params=dict(f='json'), timeout=120).json()['drawingInfo']['renderer']['uniqueValueInfos']
BCOL = {u['value']: '#%02x%02x%02x' % tuple(u['symbol']['color'][:3]) for u in ren if u.get('symbol', {}).get('color')}
doc = {'bvg': {k: [v, BCOL.get(k)] for k, v in BVG.items()}, 'meta': {'schema': 'geofossick.re_lookup/1', 'built': datetime.date.today().isoformat(), 'source': 'Queensland Herbarium (2024) Regional Ecosystem Description Database (REDD) v13.1 (May 2024), DESI',
                'url': 'https://www.qld.gov.au/environment/plants-animals/plants/ecosystems/descriptions/download', 'licence': 'CC BY 4.0, State of Queensland', 'data_as_of': '2024-05-15 (REDD v13.1)',
                'mapping': {'service': 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Biota/RegionalEcosystemMapping/MapServer', 'remnant_layer': 2, 'bvg_layer': 7,
                            'licence': 'CC BY 4.0, State of Queensland (Queensland Herbarium, DESI)', 'data_as_of': 'Remnant 2021 regional ecosystem mapping, version 13.1 (May 2024)'},
                'bvg_cols': ['description (BVG 1:1M lookup table, layer 34)', 'map colour (layer 7 renderer)'], 'cols': ['short_description', 'bvg1m', 'biodiversity_status', 'vma_class', 'trees_named_in_description'], 'bioregions': ['11 Brigalow Belt', '12 South East Queensland', '13 New England Tableland'],
                'note': 'Tree species are those named in the REDD short description (characteristic or dominant canopy), not a field survey of the tapped spot.'},
       're': out}
json.dump(doc, open(os.path.join(ROOT, 'data/re_lookup.json'), 'w'), separators=(',', ':'))
print(len(BVG), len(BCOL), len(out), os.path.getsize(os.path.join(ROOT, 'data/re_lookup.json')), list(out.items())[:2])
