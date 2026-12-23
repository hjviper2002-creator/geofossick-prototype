/* GeoFossick NSW corridor module (v=20261224a). Wallangarra-Tenterfield, about 50 km south of Stanthorpe into New South Wales.
   GSQ stops at the border, so this file supplies the NSW equivalents for Search this area, routing and the safety planner:
   NSW Seamless Geology (GSNSW), NSW Mineral Occurrences and titles (GSNSW), NSW Hydrography (Spatial Services), NPWS estate (DCCEEW) and
   Forestry Corporation State forests. All CC BY (licence checked on data.nsw.gov.au and the GSNSW service, 16 Dec 2026).
   Region module: Tenterfield Shire LGA (data/nsw/tenterfield_lga.geojson), kept separate from the mineral-region selector.
   Hard rules: protected land (NPWS estate, State forests) is drawn amber, never green, always labelled, passable for routing with the
   non-dismissible observe-only label; NSW cadastre publishes no tenure, so other land is treated as private land or a lease (permission needed).
   Avoid stays official-only and routing-only. No NSW fossicking rules are quoted or invented. Loads only when asked (tap, toggle or search): no polling. */
(function(){
'use strict';
var V='20261224a',C=[151.60,-29.12,152.30,-28.60],
    SIX='https://maps.six.nsw.gov.au/arcgis/rest/services/public/',PG='https://public-gs.geoscience.nsw.gov.au/geoserver/ows',SG='https://gs-seamless.geoscience.nsw.gov.au/geoserver/ows',
    PER={0:'Not applicable',1:'Perennial',2:'Non-perennial',3:'Mainly dry'},cache={};
function bbHit(a,b){return !(a[2]<b[0]||a[0]>b[2]||a[3]<b[1]||a[1]>b[3]);}
function hit(bb){return !!bb&&bbHit(bb,C);}
function inRing(p,r){var c=false;for(var i=0,j=r.length-1;i<r.length;j=i++){var a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
function rings(g){return (g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[]).map(function(pl){return pl[0];});}
function bbOf(r){var b=[999,999,-999,-999];r.forEach(function(c){if(c[0]<b[0])b[0]=c[0];if(c[1]<b[1])b[1]=c[1];if(c[0]>b[2])b[2]=c[0];if(c[1]>b[3])b[3]=c[1];});return b;}
/* polygon g touches area ring A (vertex-in tests both ways plus bbox; good enough for listing, never used for scoring) */
function touches(g,ring,bb){var R=rings(g);for(var i=0;i<R.length;i++){var b=bbOf(R[i]);if(!bbHit(b,bb))continue;
  for(var k=0;k<ring.length;k++)if(inRing(ring[k],R[i]))return true;for(var j=0;j<R[i].length;j+=Math.max(1,Math.floor(R[i].length/400)))if(inRing(R[i][j],ring))return true;
  var cx=(bb[0]+bb[2])/2,cy=(bb[1]+bb[3])/2;if(inRing([cx,cy],R[i]))return true;}return false;}
function jget(u,ms){var ac=new AbortController(),t=setTimeout(function(){ac.abort();},ms||20000);return fetch(u,{signal:ac.signal}).then(function(r){clearTimeout(t);if(!r.ok)throw new Error('HTTP '+r.status);return r.json();},function(e){clearTimeout(t);throw e;});}
function bundled(name){if(cache[name])return cache[name];return cache[name]=jget('data/nsw/'+name+'?v='+V,30000).catch(function(e){delete cache[name];throw e;});}
function wfs(base,tn,bb){return jget(base+'?service=WFS&version=2.0.0&request=GetFeature&typeNames='+tn+'&outputFormat=application/json&count=2000&bbox='+bb[1]+','+bb[0]+','+bb[3]+','+bb[2]+',urn:ogc:def:crs:EPSG::4326');}
function clip(bb){return [Math.max(bb[0],C[0]),Math.max(bb[1],C[1]),Math.min(bb[2],C[2]),Math.min(bb[3],C[3])];}
/* ---- Search this area: NSW rows in the same shapes as the GSQ / QLD rows ---- */
function online(A,small){if(!hit(A.bb))return null;var bb=clip(A.bb),P={};
  P.geo=!small?Promise.resolve('big'):bundled('geology_nsw.geojson').then(function(j){var by={};j.features.forEach(function(f){if(!touches(f.geometry,A.ring,A.bb))return;var p=f.properties,k=p.ru_name+'|'+p.map_symbol;
      if(!by[k])by[k]={ru_name:p.ru_name,map_symbol:p.map_symbol,dom_rock:p.dom_rock,rock_type:p.rock_type,age:p.age,lith_summ:p.lith_summ,n:0,src:'nsw_geol'};by[k].n++;});
    return Object.keys(by).map(function(k){return by[k];});});
  P.struct=!small?Promise.resolve('big'):wfs(SG,'geology:faults_nsw',bb).then(function(j){var by={};(j.features||[]).forEach(function(f){var p=f.properties,k=(p.boundary_type||'fault')+' · '+(p.exposure||'');by[k]=(by[k]||0)+1;});
    return [{t:'Faults and structures (NSW Seamless Geology)',src:'nsw_geol',r:Object.keys(by).map(function(k){return {type:k,id_desc:k,n:by[k]};}).sort(function(a,b){return b.n-a.n;})}];});
  P.hydro=!small?Promise.resolve('big'):(function(){var body=new URLSearchParams({f:'json',where:'1=1',returnGeometry:'false',geometry:JSON.stringify({rings:[A.ring],spatialReference:{wkid:4326}}),geometryType:'esriGeometryPolygon',inSR:'4326',spatialRel:'esriSpatialRelIntersects',
      groupByFieldsForStatistics:'hydroname,perenniality',outStatistics:JSON.stringify([{statisticType:'count',onStatisticField:'objectid',outStatisticFieldName:'n'}])});
    var ac=new AbortController(),t=setTimeout(function(){ac.abort();},20000);
    return fetch(SIX+'NSW_Hydrography/MapServer/3/query',{method:'POST',body:body,signal:ac.signal}).then(function(r){clearTimeout(t);if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(j){if(j.error)throw new Error(j.error.message||'service error');
      return (j.features||[]).map(function(f){var a=f.attributes;return {name:a.hydroname||null,stream_order:null,perenniality:PER[a.perenniality]||'not recorded',n:a.n,src:'nsw_hydro'};});});})();
  P.parks=bundled('tenure_nsw.geojson').then(function(j){var s={};j.features.forEach(function(f){if(touches(f.geometry,A.ring,A.bb))s[f.properties.n]={t:f.properties.t,src:f.properties.src};});
    return Object.keys(s).sort().map(function(k){return {n:k,t:s[k].t,src:s[k].src};});});
  P.mten=Promise.all(['mining-and-exploration:titles_title_granted','mining-and-exploration:titles_title_applications'].map(function(tn){return wfs(PG,tn,bb).then(function(j){return j.features||[];});})).then(function(a){
    var g=a[0],ap=a[1],today=new Date().toISOString().slice(0,10),by={};
    g.forEach(function(f){var p=f.properties,c=(p.title_code||'').trim()||'Title';(by[c]=by[c]||[]).push((p.title||'')+' ('+(p.holder||'holder not given')+(p.expiry_date?', expires '+String(p.expiry_date).slice(0,10)+(String(p.expiry_date).slice(0,10)<today?' – past expiry, status may be out of date':''):'')+')');});
    var out=Object.keys(by).map(function(c){return {t:(c==='EL'?'Exploration licence':c==='ML'?'Mining lease':c==='MPL'?'Mineral property lease':c==='AL'?'Assessment lease':c)+' (NSW, granted)',k:c==='ML'||c==='MPL'?'ML':c,r:by[c],src:'nsw_titles'};});
    if(ap.length)out.push({t:'Title applications (NSW)',k:'APP',r:ap.map(function(f){return (f.properties.title||f.properties.application||'application');}),src:'nsw_titles'});return out;});
  /* 20261224a: official NSW Land Tenure classes (DPIRD, Dec 2024) touching the area; falls back to the GeoFossick rule row if the file can't be read */
  P.dcdb=bundled('landtenure_nsw.geojson').then(function(j){var by={};j.features.forEach(function(f){if(touches(f.geometry,A.ring,A.bb)){var t=f.properties.t;if(!by[t])by[t]={tenure:t,n:0,nsw:1,lab:f.properties.lab,p:f.properties.p,src:'nsw_landten'};by[t].n++;}});
    var r=Object.keys(by).map(function(k){return by[k];}).sort(function(a,b){return b.p-a.p||b.n-a.n;});return r.length?r:[{tenure:'NSW land outside the NPWS estate and State forests',n:1,nsw:1}];},
    function(){return [{tenure:'NSW land outside the NPWS estate and State forests',n:1,nsw:1}];});
  return P;}
/* ---- routing / safety: NSW protected land as QLD-park-shaped features (estatename, esttype) ---- */
function parks(bb){if(!hit(bb))return Promise.resolve([]);return bundled('tenure_nsw.geojson').then(function(j){return j.features.filter(function(f){return rings(f.geometry).some(function(r){return bbHit(bbOf(r),bb);});}).map(function(f){
  return {type:'Feature',geometry:f.geometry,properties:{estatename:f.properties.n,esttype:f.properties.t,n:f.properties.n,state:'NSW',src:f.properties.src,nsw:1}};});});}
/* point-in protected land (for route legs): returns [{n,t,src}] */
function protectedAt(pts){return bundled('tenure_nsw.geojson').then(function(j){var out={};pts.forEach(function(p){j.features.forEach(function(f){if(rings(f.geometry).some(function(r){return inRing(p,r);}))out[f.properties.n]={n:f.properties.n,t:f.properties.t,src:f.properties.src};});});return Object.keys(out).map(function(k){return out[k];});});}
/* NSW side of the corridor: inside the Tenterfield LGA polygon (NSW Spatial Services) or south of -29.05; before the LGA file loads, south of -28.95 (approximate border latitude near Wallangarra) */
var LGAR=null;function lgaRings(){if(LGAR)return;LGAR=[];bundled('tenterfield_lga.geojson').then(function(j){var r=[];j.features.forEach(function(f){r=r.concat(rings(f.geometry));});LGAR=r;}).catch(function(){LGAR=null;});}
function inCorridor(p){if(!(p[0]>=C[0]&&p[0]<=C[2]&&p[1]>=C[1]&&p[1]<=C[3]))return false;lgaRings();if(LGAR&&LGAR.length)return p[1]<-29.05||LGAR.some(function(r){return inRing(p,r);});return p[1]<=-28.95;}
var NOTE='NSW corridor: Queensland fossicking licences and GSQ data stop at the border. GeoFossick does not state NSW fossicking rules; check the NSW Government (NSW Resources) before collecting anything.';
window.gfNSW={V:V,bounds:C,hit:hit,online:online,parks:parks,protectedAt:protectedAt,inCorridor:inCorridor,bundled:bundled,note:NOTE,
  region:function(){return bundled('region_nsw.json');},lga:function(){return bundled('tenterfield_lga.geojson');}};
})();
