#!/usr/bin/env python3
# Build data/avoid/avoid.geojson: official Avoid (hard no-go for routing) zones for the GeoFossick focus area.
# Sources (all CC BY 4.0, checked 2026-12-12): GA TOPO250K Prohibited Areas, QLUMP Defence land use, Qld Abandoned Mines Program.
import json, math, urllib.request, urllib.parse, datetime
R1=[151.4424,-28.0066,154.4576,-25.2934]; R2=[151.6,-28.95,152.25,-28.35]
QG='https://spatial-gis.information.qld.gov.au/arcgis/rest/services/'
GA='https://services.ga.gov.au/gis/rest/services/Topographic_Base_Map/MapServer/443/query'
def q(url, where, b, fields, off=0.0003):
    p={'f':'geojson','where':where,'geometry':','.join(map(str,b)),'geometryType':'esriGeometryEnvelope','inSR':'4326','spatialRel':'esriSpatialRelIntersects','outFields':fields,'outSR':'4326','geometryPrecision':'5','maxAllowableOffset':str(off)}
    with urllib.request.urlopen(url+'?'+urllib.parse.urlencode(p), timeout=120) as r: return json.load(r)['features']
def ms(ts):
    return datetime.datetime.fromtimestamp(ts/1000, datetime.UTC).strftime('%Y-%m-%d') if ts else None
F=[]; seen=set()
for b in (R1,R2):
    for f in q(GA,'1=1',b,'name,featuretype,authority,featurereliability,creationdate,ufi'):
        p=f['properties']
        if p['ufi'] in seen: continue
        seen.add(p['ufi'])
        F.append({'type':'Feature','geometry':f['geometry'],'properties':{'k':'defence_ga','n':p['name'].title(),'cat':'Defence / prohibited area','auth':p['authority'],'src':'avoid_ga','asof':ms(p.get('featurereliability')) or ms(p.get('creationdate')),'id':p['ufi']}})
for b in (R1,R2):
    for f in q(QG+'PlanningCadastre/LandUse/MapServer/0/query',"alum_code IN ('1.3.1','5.5.4')",b,'objectid,alum_code,tertiary,year'):
        p=f['properties']; k='lu'+str(p['objectid'])
        if k in seen: continue
        seen.add(k)
        F.append({'type':'Feature','geometry':f['geometry'],'properties':{'k':'defence_lu','n':'Defence land ('+p['tertiary']+')','cat':'Defence land use, ALUM '+p['alum_code'],'src':'avoid_lu','asof':str(p['year']),'id':k}})
A=QG+'GeoscientificInformation/AbandonedMines/MapServer/'
for b in (R1,R2):
    for f in q(A+'14/query',"status='Priority'",b,'program_site_id,mine_name,status,main_commodity'):
        p=f['properties']; k=p['program_site_id']
        if k in seen: continue
        seen.add(k)
        F.append({'type':'Feature','geometry':f['geometry'],'properties':{'k':'amp_site','n':(p['mine_name'] or 'Abandoned mine').title(),'cat':'Abandoned Mines Program priority site (high or extreme risk)','src':'avoid_amp','asof':'2026-12-12','id':k}})
    for f in q(A+'110/query',"1=1",b,'objectid,ams_id,ftr_sub,ftr_rehab'):
        p=f['properties']; k='moa'+str(p['objectid'])
        if k in seen or (p.get('ftr_rehab') or '').lower().startswith('rehab'): continue
        seen.add(k)
        F.append({'type':'Feature','geometry':f['geometry'],'properties':{'k':'amp_area','n':'Mine openings area ('+(p['ftr_sub'] or 'openings')+')','cat':'Abandoned Mines Program mine openings area, rehab: '+str(p.get('ftr_rehab')),'src':'avoid_amp','asof':'2026-12-12','id':p.get('ams_id') or k}})
# open / unknown, unremediated AMP shafts from the bundled copy; 15 m GeoFossick stay-back margin (not an official distance)
hm=json.load(open('data/historic_mines.geojson'))
def circ(lon,lat,r=15,n=16):
    dy=r/111320; dx=r/(111320*math.cos(math.radians(lat)))
    ring=[[round(lon+dx*math.cos(2*math.pi*i/n),6),round(lat+dy*math.sin(2*math.pi*i/n),6)] for i in range(n)]
    return {'type':'Polygon','coordinates':[ring+[ring[0]]]}
for f in hm['features']:
    p=f['properties']
    if p.get('k')!='amp' or p.get('rem')=='Remediated' or p.get('collapse') not in ('Open/Exposed','Unknown'): continue
    lon,lat=f['geometry']['coordinates']
    F.append({'type':'Feature','geometry':circ(lon,lat),'properties':{'k':'amp_shaft','n':(p.get('type') or 'Mine opening')+' '+str(p.get('id','')),'cat':'Abandoned mine opening, '+('open/exposed' if p['collapse']=='Open/Exposed' else 'collapse status unknown')+', not remediated','src':'avoid_amp_b','asof':hm['meta']['built'],'id':p.get('id'),'margin_m':15}})
out={'type':'FeatureCollection','meta':{'built':datetime.date.today().isoformat(),'purpose':'Hard no-go zones for ROUTING ONLY. Never used to filter, mask or clip predictions.','bounds':R1,'stanthorpe_bounds':R2},'features':F}
json.dump(out,open('data/avoid/avoid.geojson','w'),separators=(',',':'))
import collections; print(collections.Counter(f['properties']['k'] for f in F))
