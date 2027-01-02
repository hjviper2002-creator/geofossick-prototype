/* GeoFossick statewide Queensland layers (v=20270102a). Viewport loading only; no polling. */
(function(G){
'use strict';
const V='20270102a',map=G.map;
if(!map)return;
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe=u=>/^https?:\/\//i.test(String(u||''))?String(u):'';
const empty=()=>({type:'FeatureCollection',features:[]});
const MAXT=6,cache=new Map(),pending=new Map(),active=new Set(['parks']),seq={};
let IX=null,ready=null,cad=empty(),cadSeq=0;
async function decode(r){
 if(!r.ok)throw new Error('HTTP '+r.status);
 const b=new Uint8Array(await r.arrayBuffer());
 if(b.length>2&&b[0]===0x1f&&b[1]===0x8b){
   const s=new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
   return JSON.parse(await new Response(s).text());
 }
 return JSON.parse(new TextDecoder().decode(b));
}
const json=(u,o)=>fetch(u,o).then(decode);
function index(){if(!ready)ready=json('data/qld/index.json?v='+V).then(j=>{IX=j;return j;}).catch(e=>{ready=null;throw e;});return ready;}
function keys(bb){
 const cx=(bb[0]+bb[2])/2,cy=(bb[1]+bb[3])/2,out=[];
 for(let x=Math.max(137,Math.floor(bb[0]));x<=Math.min(154,Math.floor(bb[2]));x++)
  for(let y=Math.max(-30,Math.floor(bb[1]));y<=Math.min(-9,Math.floor(bb[3]));y++)out.push(x+'_'+y);
 out.sort((a,b)=>{const A=a.split('_').map(Number),B=b.split('_').map(Number);return Math.hypot(A[0]+.5-cx,A[1]+.5-cy)-Math.hypot(B[0]+.5-cx,B[1]+.5-cy);});
 return out;
}
function bounds(){const b=map.getBounds();return [b.getWest(),b.getSouth(),b.getEast(),b.getNorth()];}
function load(layer,k){
 const id=layer+'/'+k;
 if(cache.has(id))return Promise.resolve(cache.get(id));
 if(pending.has(id))return pending.get(id);
 const p=json('data/qld/'+layer+'/t_'+k+'.json.gz?v='+V).then(d=>{
  const features=d.rows.map(r=>{const p={};for(let i=0;i<d.fields.length;i++)if(r[i]!=null)p[d.fields[i]]=r[i];const g=r[r.length-1];return {type:'Feature',properties:p,geometry:{type:g[0],coordinates:g[1]}};});
  const v={features,meta:d.meta};cache.set(id,v);pending.delete(id);return v;
 },e=>{pending.delete(id);throw e;});
 pending.set(id,p);return p;
}
function today(){return new Date().toLocaleDateString('en-CA',{timeZone:'Australia/Brisbane'});}
function stale(m){
 if(!m)return false;if(m.stale)return true;
 const t=Date.parse(String(m.data_as_of||'').slice(0,10)+'T00:00:00+10:00');
 return isFinite(t)&&m.stale_after_days&&(Date.now()-t)>m.stale_after_days*864e5;
}
function credit(m){
 if(!m)return '';const u=safe(m.source_url);
 return '<div class="small qld-credit">Source: '+(u?'<a href="'+esc(u)+'" target="_blank" rel="noopener">'+esc(m.source)+'</a>':esc(m.source))+'<br>Licence: '+esc(m.licence)+' · Data as of: '+esc(m.data_as_of)+(m.data_as_of_basis?'<br>'+esc(m.data_as_of_basis):'')+(stale(m)?'<br><b class="qld-stale">Stale data — check the current source.</b>':'')+'</div>';
}
/* 20270102a: optional FGDC geologic map fill patterns (geologic-patterns, CC0, vendored in vendor/geologic-patterns) drawn over the
   colour classes of the GSQ geology layers, keyed to each unit's GSQ dominant rock type (dom_rock), for sunlight and colour-blind reading.
   Rock types not listed keep colour only. Off by default; the choice is remembered on this device. */
const PAT={on:(()=>{try{return localStorage.getItem('gf-geo-patterns')==='1';}catch(_){return false;}})(),ready:null,img:{},
 list:[['607','Massive sand or sandstone (used here for loose sediment)',['ALLUVIUM','COLLUVIUM','POORLY CONSOLIDATED SEDIMENTS','MISCELLANEOUS UNCONSOLIDATED SEDIMENTS','SAND']],
  ['608','Bedded sand or sandstone',['ARENITE']],['601','Gravel or conglomerate',['RUDITE','ARENITE-RUDITE']],['620','Clay or clay shale',['MUDROCK','MUD']],
  ['670','Interbedded sandstone and shale',['ARENITE-MUDROCK']],['627','Limestone',['CARBONATES (LIMESTONE OR DOLOMITE)']],['650','Bedded chert',['CHERT']],
  ['702','Quartzite',['QUARTZITE']],['701','Metamorphism',['METAMORPHIC ROCKS','METAMORPHOSED SEDIMENTARY ROCKS','METAMORPHOSED MAFITES','MIXED METAMORPHOSED FELSITES & SEDIMENTARY ROCKS','MIXED METAMORPHOSED MAFITES & SEDIMENTARY ROCKS','MIXED METAMORPHOSED MAFIC & FELSIC VOLCANIC & SEDIMENTARY RX']],
  ['717','Basaltic flows',['BASALT','MAFITES (LAVAS, CLASTICS & HIGH-LEVEL INTRUSIVES)']],['719','Granite',['GRANITOID']],['721','Igneous rock (1st option)',['GABBROID','DIORITOID','ULTRAMAFIC ROCK']],
  ['722','Igneous rock (2nd option)',['FELSITES (LAVAS, CLASTICS & HIGH-LEVEL INTRUSIVES)']]]};
function patExpr(){const e=['match',['upcase',['to-string',['coalesce',['get','dom_rock'],'']]]];for(const p of PAT.list)e.push(p[2],'gfp-'+p[0]);e.push('gfp-none');return e;}
function patImg(n){
 if(PAT.img[n])return Promise.resolve(PAT.img[n]);
 return new Promise((res,rej)=>{const im=new Image();im.onload=()=>{const s=96,c=document.createElement('canvas');c.width=s;c.height=s;const x=c.getContext('2d');x.drawImage(im,0,0,s,s);
  const d=x.getImageData(0,0,s,s),a=d.data;for(let i=0;i<a.length;i+=4){const l=(a[i]+a[i+1]+a[i+2])/3;if(a[i+3]<20||l>200){a[i+3]=0;}else{a[i]=a[i+1]=a[i+2]=17;a[i+3]=230;}}
  PAT.img[n]={width:s,height:s,data:new Uint8Array(a.buffer.slice(0))};res(PAT.img[n]);};im.onerror=()=>rej(new Error('pattern '+n+' not saved on this phone yet'));im.src='vendor/geologic-patterns/'+n+'.svg?v='+V;});
}
function patLoad(){if(!PAT.ready)PAT.ready=Promise.all(PAT.list.map(p=>patImg(p[0]))).catch(e=>{PAT.ready=null;throw e;});return PAT.ready;}
function patAdd(id){
 if(!PAT.on||!map.getSource(id)||map.getLayer(id+'-pat'))return;
 for(const p of PAT.list){const k='gfp-'+p[0];if(!map.hasImage(k)&&PAT.img[p[0]])map.addImage(k,PAT.img[p[0]],{pixelRatio:2});}
 if(!map.hasImage('gfp-none'))map.addImage('gfp-none',{width:1,height:1,data:new Uint8Array(4)});
 if(!map.hasImage('gfp-'+PAT.list[0][0]))return;
 const ex=patExpr();
 map.addLayer({id:id+'-pat',type:'fill',source:id,filter:['all',['in',['geometry-type'],['literal',['Polygon','MultiPolygon']]],['!=',ex,'gfp-none']],paint:{'fill-pattern':ex,'fill-opacity':.9}},map.getLayer(id+'-line')?id+'-line':undefined);
}
function patSet(on){
 PAT.on=!!on;try{localStorage.setItem('gf-geo-patterns',on?'1':'0');}catch(_){}
 const st=document.getElementById('qld-pat-st'),say=t=>{if(st)st.textContent=t;};
 const geo=['geology','state_geology'];
 if(!on){for(const g of geo)if(map.getLayer('qld-'+g+'-pat'))map.removeLayer('qld-'+g+'-pat');say('');G.__gfGeoPatterns={on:false};return Promise.resolve(false);}
 return patLoad().then(()=>{
  if(!geo.some(g=>active.has(g)))return setLayer('geology',true).then(()=>true);return true;
 }).then(()=>{for(const g of geo)patAdd('qld-'+g);say('Patterns on: see the key below. Zoom in to see the geology layer.');G.__gfGeoPatterns={on:true,layers:geo.filter(g=>map.getLayer('qld-'+g+'-pat'))};return true;})
 .catch(e=>{say('Patterns unavailable: '+e.message);G.__gfGeoPatterns={on:false,error:e.message};return false;});
}
function patUI(){
 return '<div class="qld-row" id="qld-pat-row"><label><input type="checkbox" id="qld-geo-pat" '+(PAT.on?'checked':'')+'><span>Rock-type fill patterns (FGDC) for sunlight and colour-blind reading</span></label><div class="qld-status" id="qld-pat-st"></div>'+
  '<details class="small"><summary>Pattern key ▸</summary>'+PAT.list.map(p=>'<div class="qld-pat-key" style="display:flex;gap:6px;align-items:center;margin:3px 0"><img src="vendor/geologic-patterns/'+p[0]+'.svg?v='+V+'" width="28" height="28" alt="" style="border:1px solid #999;background:#fff"><span>FGDC '+p[0]+' '+esc(p[1])+': '+esc(p[2].join(', ').toLowerCase())+'</span></div>').join('')+
  '<div>Other rock types keep their colour only. Patterns show the GSQ dominant rock type of each mapped unit, not a field check.</div>'+
  '<div class="qld-credit">Source: FGDC Digital Cartographic Standard for Geologic Map Symbolization (USGS, public domain) via <a href="https://github.com/davenquinn/geologic-patterns" target="_blank" rel="noopener">geologic-patterns</a> by Daven Quinn<br>Licence: CC0 1.0 (public domain) · Data as of: 2024-09-30 (pattern library); geology data as of each layer above</div></details></div>';
}
function ensure(l){
 const id='qld-'+l.id;
 if(!map.getSource(id))map.addSource(id,{type:'geojson',data:empty()});
 const ten=l.group==='Land and access';
 const before=!ten&&map.getLayer('qld-parks-fill')?'qld-parks-fill':undefined;
 const add=o=>{if(!map.getLayer(o.id)){try{map.addLayer(o,before);}catch(e){map.addLayer(o);}}};
 const f=t=>['in',['geometry-type'],['literal',t]];
 let fill=l.color;
 if(l.id==='geology'||l.id==='state_geology'){
  fill=['case',
   ['in','BASALT',['upcase',['to-string',['coalesce',['get','dom_rock'],'']]]],'#8d6a9f',
   ['in','GRANITOID',['upcase',['to-string',['coalesce',['get','dom_rock'],'']]]],'#d98c8c',
   ['in','FELSITE',['upcase',['to-string',['coalesce',['get','dom_rock'],'']]]],'#e09f3e',
   ['in','METAMORPH',['upcase',['to-string',['coalesce',['get','dom_rock'],'']]]],'#6c8ebf',
   '#b5a642'];
 }
 add({id:id+'-fill',type:'fill',source:id,filter:f(['Polygon','MultiPolygon']),paint:{'fill-color':fill,'fill-opacity':l.id==='geology'||l.id==='state_geology'?.3:ten?.15:.22}});
 add({id:id+'-line',type:'line',source:id,filter:f(['Polygon','MultiPolygon','LineString','MultiLineString']),paint:{'line-color':ten?'#d97b00':l.color,'line-width':ten?1.5:1.2}});
 if((l.id==='geology'||l.id==='state_geology')&&PAT.on&&PAT.ready)PAT.ready.then(()=>patAdd(id)).catch(()=>{});
 add({id:id+'-pt',type:'circle',source:id,filter:f(['Point','MultiPoint']),paint:{'circle-radius':['interpolate',['linear'],['zoom'],6,2.5,12,4.5,16,7],'circle-color':ten?'#d97b00':l.color,'circle-stroke-color':'#fff','circle-stroke-width':1}});
 if(l.id==='parks'&&!map.getLayer(id+'-label')){
  map.addLayer({id:id+'-label',type:'symbol',source:id,minzoom:8,layout:{'text-field':['get','display_name'],'text-size':11,'text-max-width':12},paint:{'text-color':'#8a4b00','text-halo-color':'#fff','text-halo-width':1.5}});
 }
}
function remove(id){
 for(const s of ['-label','-pt','-pat','-line','-fill'])if(map.getLayer('qld-'+id+s))map.removeLayer('qld-'+id+s);
 if(map.getSource('qld-'+id))map.removeSource('qld-'+id);
 for(const k of Array.from(cache.keys()))if(k.startsWith(id+'/'))cache.delete(k);
}
let OVP=null;
function overview(){if(!OVP)OVP=json('data/qld/protected-overview.json.gz?v='+V).catch(e=>{OVP=null;throw e;});return OVP;}
async function update(l,keep){
 if(!l||l.hidden)return;
 const my=seq[l.id]=(seq[l.id]||0)+1,st=document.getElementById('qld-st-'+l.id),set=t=>{if(st)st.textContent=t;};
 if(!active.has(l.id))return;
 const z=map.getZoom();
 if(z<l.minzoom){
  if(l.id==='parks'){
   try{const ov=await overview();if(my!==seq[l.id])return;ensure(l);map.getSource('qld-parks').setData(ov.parks);set('Statewide overview (generalised boundaries)');}
   catch(e){set('Unavailable: '+e.message);}return;
  }
  if(map.getSource('qld-'+l.id))map.getSource('qld-'+l.id).setData(empty());
  set('Zoom in to z'+l.minzoom+' to show this layer');return;
 }
 const all=keys(bounds()).filter(k=>l.tiles[k]),ks=all.slice(0,MAXT),failed=[];
 ks.forEach(k=>keep.add(l.id+'/'+k));
 const got=await Promise.all(ks.map(k=>load(l.id,k).catch(()=>{failed.push(k);return null;})));
 if(my!==seq[l.id]||!active.has(l.id))return;
 let fs=[];for(const d of got)if(d)fs=fs.concat(d.features);
 let limited=false;const cap=12000;
 if(fs.length>cap){
  const c=map.getCenter(),pos=f=>{let p=f.geometry.coordinates;while(Array.isArray(p)&&Array.isArray(p[0]))p=p[0];return p;};
  fs=fs.map(f=>{const p=pos(f);return [Math.abs(p[0]-c.lng)+Math.abs(p[1]-c.lat),f];}).sort((a,b)=>a[0]-b[0]).slice(0,cap).map(a=>a[1]);limited=true;
 }
 ensure(l);map.getSource('qld-'+l.id).setData({type:'FeatureCollection',features:fs});
 let t=fs.length.toLocaleString()+' records shown';
 if(!all.length)t='No mapped records in this view; this does not prove absence';
 if(all.length>ks.length||limited)t+='; limited to the centre of the view — zoom in to see all';
 if(failed.length)t+='; '+failed.length+' tile(s) unavailable'+(navigator.onLine?'':' offline');
 set(t);
}
function tenureRule(t){
 t=String(t||'');
 if(/National Park|Conservation Park|State Forest|Timber Reserve|Reserve|Forest/i.test(t))return 'Observe and identify only, specimen removal prohibited';
 if(/Freehold|Lease/i.test(t))return "Landholder's or leaseholder's permission needed";
 return 'Check tenure: permission may be needed before entering or collecting';
}
const CAD='https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandParcelPropertyFramework/MapServer/13';
let cadDate='';
function cadMeta(){return {source:'Queensland Digital Cadastral Database — Tenure',source_url:CAD,licence:'CC BY 4.0',data_as_of:cadDate||today(),stale_after_days:30};}
function drawCad(){
 if(!map.getSource('qld-cad'))map.addSource('qld-cad',{type:'geojson',data:cad});else map.getSource('qld-cad').setData(cad);
 if(!map.getLayer('qld-cad-fill'))map.addLayer({id:'qld-cad-fill',type:'fill',source:'qld-cad',paint:{'fill-color':'#d97b00','fill-opacity':.06}});
 if(!map.getLayer('qld-cad-line'))map.addLayer({id:'qld-cad-line',type:'line',source:'qld-cad',paint:{'line-color':'#d97b00','line-width':1.2}});
}
async function updateCad(){
 const my=++cadSeq,st=$('#qld-cad-status'),z=map.getZoom(),set=t=>{if(st)st.textContent=t;};
 if(z<12){cad=empty();drawCad();set('Zoom in to z12 to show individual land parcels. Protected areas remain visible at wider zooms.');return;}
 const c=map.getCenter(),b=bounds(),step=.02;
 const w=Math.max(b[0],c.lng-.06),s=Math.max(b[1],c.lat-.06),e=Math.min(b[2],c.lng+.06),n=Math.min(b[3],c.lat+.06);
 const q=[Math.floor(w/step)*step,Math.floor(s/step)*step,Math.ceil(e/step)*step,Math.ceil(n/step)*step].map(v=>v.toFixed(2));
 const url=CAD+'/query?'+new URLSearchParams({f:'geojson',where:'1=1',geometry:q.join(','),geometryType:'esriGeometryEnvelope',inSR:'4326',outSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'objectid,tenure,parcel_typ,feat_name',returnGeometry:'true',geometryPrecision:'5',maxAllowableOffset:'.00003',resultRecordCount:'1500'});
 try{
  const r=await fetch(url);if(!r.ok)throw new Error('HTTP '+r.status);
  const j=await r.json();if(!j.features)throw new Error('cadastre service error');
  if(my!==cadSeq)return;
  j.features.forEach(f=>{const p=f.properties;p.tenure_label=p.tenure||'Tenure not recorded';p.access_rule=tenureRule(p.tenure);p.display_name=p.feat_name||p.tenure_label;p.tenure_data_as_of=today();});
  cad=j;cadDate=today();drawCad();
  try{const ca=await caches.open('qld-cadastre-v1');await ca.put(url,new Response(JSON.stringify({saved:new Date().toISOString(),data:j}),{headers:{'Content-Type':'application/json'}}));const ks=await ca.keys();for(let i=0;i<ks.length-30;i++)await ca.delete(ks[i]);}catch(_){}
  const limited=j.exceededTransferLimit||(j.properties&&j.properties.exceededTransferLimit)||j.features.length>=1500||b[0]<+q[0]||b[1]<+q[1]||b[2]>+q[2]||b[3]>+q[3];
  set(j.features.length+' land parcels shown'+(limited?' near the map centre; zoom in for full coverage':'')+'. Queensland cadastre, CC BY 4.0, '+cadDate+'.');
 }catch(err){
  if(my!==cadSeq)return;
  let fs=[],dates=[];
  try{const ca=await caches.open('qld-cadastre-v1'),seen=new Set();
   for(const k of await ca.keys()){
    const g=new URL(k.url).searchParams.get('geometry').split(',').map(Number);
    if(g[2]<b[0]||g[0]>b[2]||g[3]<b[1]||g[1]>b[3])continue;
    const v=await (await ca.match(k)).json();dates.push(v.saved.slice(0,10));
    for(const f of v.data.features){const id=f.properties.objectid;if(!seen.has(id)){seen.add(id);fs.push(f);}}
   }
  }catch(_){}
  if(my!==cadSeq)return;
  cad={type:'FeatureCollection',features:fs.slice(0,3000)};cadDate=dates.sort()[0]||'';drawCad();
  set(fs.length?'Cached land parcels: '+fs.length+'; saved '+cadDate+'. May be stale or incomplete.':'Land parcel tenure unavailable here (offline or service error). Bundled prediction cells show tenure snapshots at those cells only.');
 }
 updateNotice();
}
function offlineTenure(){
 let fs=[];
 if(G.gfGrid)fs=G.gfGrid.features().map(f=>({type:'Feature',geometry:f.geometry,properties:{tenure_label:(f.properties.tenure_verbatim&&f.properties.tenure_verbatim.length?f.properties.tenure_verbatim:(f.properties.legal||['Unknown'])).join('; '),access_rule:f.properties.access_rule||'',display_name:f.properties.name,data_as_of:f.properties.data_as_of,cell:f.properties.id}}));
 if(!map.getSource('qld-offten'))map.addSource('qld-offten',{type:'geojson',data:empty()});
 map.getSource('qld-offten').setData({type:'FeatureCollection',features:fs});
 if(!map.getLayer('qld-offten-line'))map.addLayer({id:'qld-offten-line',type:'line',source:'qld-offten',minzoom:11,paint:{'line-color':'#d97b00','line-width':2}});
}
function value(v){
 if(v==null||v==='')return '';
 if(typeof v==='string'&&(v[0]==='{'||v[0]==='[')){try{v=JSON.parse(v);}catch(_){}}
 if(v&&typeof v==='object')return Array.isArray(v)?v.join(', '):Object.entries(v).map(([k,x])=>k+': '+x).join(', ');
 return String(v);
}
function item(title,p,m){
 let h='<div class="gf-item qld-item"><b>'+esc(p.display_name||title)+'</b><div class="small">'+esc(title)+'</div>';
 if(m&&m.estimate)h+='<div><b>Estimate</b> — not a recorded observation.</div>';
 if(p.access_rule)h+='<div class="gf-protect" role="note" data-nodismiss="1" style="border-left:4px solid #d97b00;padding:4px"><b>'+esc(p.tenure_label||'')+'</b><br>'+esc(p.access_rule)+'</div>';
 h+='<table class="small">';
 for(const [k,v] of Object.entries(p)){
  if(['display_name','access_rule','source_id'].includes(k)||v==null||v==='')continue;
  const s=value(v),lab=k.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
  h+='<tr><td>'+esc(lab)+'</td><td>'+(safe(s)?'<a href="'+esc(s)+'" target="_blank" rel="noopener">Open record</a>':esc(s))+'</td></tr>';
 }
 return h+'</table>'+credit(m)+(m&&m.note?'<div class="small">'+esc(m.note)+'</div>':'')+'</div>';
}
const FIRE={source:'Queensland Fire scar mapping — current year',source_url:'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/FireScarMapping/MapServer/0',licence:'CC BY 4.0',data_as_of:'',stale_after_days:7,note:'Satellite-mapped historical burn scars. Not a live fire warning.'};
let fireOn=false,fireSeq=0;
async function updateFire(){
 const id='qld-fire',my=++fireSeq;
 if(!fireOn){if(map.getLayer(id+'-fill'))map.removeLayer(id+'-fill');if(map.getSource(id))map.removeSource(id);return;}
 const st=$('#qld-fire-status');
 if(map.getZoom()<9){if(map.getSource(id))map.getSource(id).setData(empty());if(st)st.textContent='Zoom in to z9 to show fire scars.';return;}
 const url=FIRE.source_url+'/query?'+new URLSearchParams({f:'geojson',where:'1=1',geometry:bounds().join(','),geometryType:'esriGeometryEnvelope',inSR:'4326',outSR:'4326',outFields:'objectid,year,month_desc,area_ha,capt_method',returnGeometry:'true',maxAllowableOffset:'.0005',resultRecordCount:'1000'});
 try{
  const j=await fetch(url).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();});
  if(!j.features)throw new Error('service error');
  if(!fireOn||my!==fireSeq)return;
  FIRE.data_as_of=today();
  j.features.forEach(f=>f.properties.display_name='Fire scar '+f.properties.year+' '+(f.properties.month_desc||''));
  if(map.getSource(id))map.getSource(id).setData(j);
  else{map.addSource(id,{type:'geojson',data:j});map.addLayer({id:id+'-fill',type:'fill',source:id,paint:{'fill-color':'#862e9c','fill-opacity':.3}});}
  if(st)st.textContent=j.features.length+' fire scars shown'+((j.exceededTransferLimit||(j.properties&&j.properties.exceededTransferLimit)||j.features.length>=1000)?'; limited — zoom in':'')+'. Source: '+FIRE.source+', '+FIRE.licence+', '+FIRE.data_as_of+'. '+FIRE.note;
 }catch(e){if(st)st.textContent='Fire scars unavailable (offline or service error).';}
}
async function info(e){
 if(!IX)return [];
 const ls=[];
 for(const l of IX.layers)for(const s of ['-pt','-line','-fill'])if(map.getLayer('qld-'+l.id+s))ls.push('qld-'+l.id+s);
 for(const id of ['qld-cad-fill','qld-offten-line','qld-fire-fill'])if(map.getLayer(id))ls.push(id);
 if(!ls.length)return [];
 const fs=map.queryRenderedFeatures([[e.point.x-5,e.point.y-5],[e.point.x+5,e.point.y+5]],{layers:ls});
 const isTen=f=>/^qld-(parks|cad|offten|epm|mdl|mc|ml|gpa|fossick)/.test(f.layer.id);
 const rank=f=>f.geometry.type==='Point'?0:f.geometry.type.includes('Line')?1:2;
 fs.sort((a,b)=>(Number(isTen(b))-Number(isTen(a)))||rank(a)-rank(b));
 const inGpa=fs.some(f=>f.layer.id.startsWith('qld-gpa-'));
 const seen=new Set(),out=[];
 for(const f of fs){
  const id=f.layer.id.replace(/-(pt|line|fill)$/,'').replace(/^qld-/,'');
  const key=id+':'+(f.properties.source_id??f.properties.objectid??f.properties.cell??f.properties.fid??JSON.stringify(f.properties));
  if(seen.has(key))continue;seen.add(key);
  if(id==='cad')out.push(item('Land parcel tenure',f.properties,Object.assign(cadMeta(),{data_as_of:f.properties.tenure_data_as_of||cadDate})));
  else if(id==='offten')out.push(item('Tenure at prediction cell',f.properties,{source:'Queensland cadastre and protected-area data',source_url:'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/',licence:'CC BY 4.0',data_as_of:f.properties.data_as_of}));
  else if(id==='fire')out.push(item('Fire scars (historical burn mapping)',f.properties,FIRE));
  else{
   const l=IX.layers.find(x=>x.id===id);if(!l)continue;
   const p=Object.assign({},f.properties);
   if(id==='parks'&&inGpa&&['SF','TR'].includes(p.esttype))p.access_rule='Overlaps a General permission area: check its specific conditions, licence and boundaries before fossicking';
   out.push(item(l.title,p,l));
  }
  if(out.length>=6)break;
 }
 return out;
}
function pointIn(pt,g){
 const ring=(p,r)=>{let inside=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if(((a[1]>p[1])!==(b[1]>p[1]))&&(p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]))inside=!inside;}return inside;};
 const poly=rs=>ring(pt,rs[0])&&!rs.slice(1).some(r=>ring(pt,r));
 if(!g)return false;
 return g.type==='Polygon'?poly(g.coordinates):g.type==='MultiPolygon'?g.coordinates.some(poly):false;
}
let OV=null;
function updateNotice(){
 let el=$('#qld-land-notice');
 if(!el){el=document.createElement('div');el.id='qld-land-notice';el.setAttribute('role','note');document.body.appendChild(el);}
 const c=map.getCenter(),pt=[c.lng,c.lat],notes=new Set();
 const record=p=>{const t=p.tenure_label||p.tenure;if(t)notes.add(t+': '+(p.access_rule||tenureRule(t)));};
 const inGpa=Array.from(cache).some(([k,v])=>k.startsWith('gpa/')&&v.features.some(f=>pointIn(pt,f.geometry)));
 for(const layer of ['parks','gpa','epm','mdl','mc','ml']){
  if(!active.has(layer))continue;
  let fs=[];
  for(const [k,v] of cache)if(k.startsWith(layer+'/'))fs=fs.concat(v.features);
  if(layer==='parks'&&map.getZoom()<5&&OV)fs=OV.parks.features;
  for(const f of fs)if(pointIn(pt,f.geometry)){
   const p=f.properties;
   if(layer==='parks'&&inGpa&&['SF','TR'].includes(p.esttype))notes.add(p.tenure_label+': overlaps a General permission area; check its conditions');
   else record(p);
  }
 }
 if(G.gfGrid)for(const f of G.gfGrid.features())if(pointIn(pt,f.geometry)&&f.properties.access_rule){
   notes.add(((f.properties.tenure_verbatim||f.properties.legal||[]).join('; ')||'Tenure unknown')+': '+f.properties.access_rule);break;
 }
 for(const f of cad.features)if(pointIn(pt,f.geometry)){record(f.properties);break;}
 if(notes.size){const text='Map centre — '+Array.from(notes).slice(0,4).join(' · ');if(el.textContent!==text)el.textContent=text;el.hidden=false;}else el.hidden=true;
 queueNotice();
 const cov=$('#qld-current');
 if(cov){
  const k=Math.floor(c.lng)+'_'+Math.floor(c.lat);
  if(c.lng<137.9||c.lng>153.7||c.lat< -29.3||c.lat> -9)cov.textContent='Map centre is outside Queensland.';
  else cov.textContent=IX&&IX.coverage&&IX.coverage[k]?IX.coverage[k]:'No statewide tile at the map centre.';
 }
}
async function refresh(){
 try{await index();}catch(e){const x=$('#qld-layer-body');if(x)x.textContent='Statewide layer index unavailable: '+e.message;return;}
 if(!map.getStyle())return;
 const keep=new Set();
 const order=IX.layers.slice().sort((a,b)=>a.id==='parks'?-1:b.id==='parks'?1:0);
 const first=order.find(l=>l.id==='parks');
 if(first)await update(first,keep);
 await Promise.all(order.filter(l=>l.id!=='parks'&&active.has(l.id)).map(l=>update(l,keep)));
 for(const k of Array.from(cache.keys()))if(!keep.has(k))cache.delete(k);
 if(map.getZoom()<5){try{OV=await overview();}catch(_){}}
 try{offlineTenure();}catch(e){console.warn('offline tenure',e);}
 updateNotice();if(fireOn)updateFire();
}

const css=document.createElement('style');
css.textContent=[
'#qldSec .qld-row{padding:5px 0;border-bottom:1px solid #ddd;font-size:13px}',
'#qldSec .qld-row label{display:flex;gap:6px;align-items:flex-start}',
'#qldSec .qld-status{font-size:11px;color:#555;padding-left:22px}',
'.qld-stale{color:#a33b00}',
'#qld-land-notice{position:fixed;left:8px;right:76px;top:66px;bottom:auto;z-index:800;background:#fff4df;border:2px solid #d97b00;border-radius:6px;padding:5px 8px;font:12px/1.3 sans-serif;color:#3d2700;pointer-events:none;max-width:520px;box-sizing:border-box}',
'#qld-land-notice[hidden],body.home-open #qld-land-notice{display:none}',
'body:not(.panel-collapsed) #qld-land-notice{top:8px}',
'.qld-module{font-size:13px}.qld-module button,.qld-module select{margin:3px 2px;padding:5px 7px}',
'.qld-module .qm-item{border:1px solid #ccc;border-radius:6px;padding:6px;margin:6px 0}.qld-module progress{width:100%}'
].join('\n');
document.head.appendChild(css);
function buildUI(){
 const sec=document.createElement('details');sec.id='qldSec';
 sec.innerHTML='<summary>Queensland statewide layers &amp; coverage</summary><div class="small" id="qld-current"></div><div id="qld-cad-status" class="small"></div><div id="qld-layer-body">Loading…</div>';
 const ref=$('#overlays');ref.parentNode.insertBefore(sec,ref.nextSibling);
 const places=[['All Queensland',[144.5,-20.5],5],['Brisbane',[153.02,-27.47],10],['Wide Bay / Bundaberg',[152.35,-24.87],10],['Rockhampton',[150.51,-23.38],10],['Anakie gemfields',[147.74,-23.55],11],['Longreach',[144.25,-23.44],10],['Charters Towers',[146.26,-20.08],10],['Townsville',[146.82,-19.26],10],['Cairns',[145.77,-16.92],10],['Cape York / Weipa',[141.87,-12.63],9],['Karumba / Gulf',[140.84,-17.48],9],['Mount Isa',[139.49,-20.73],10]];
 const jump=$('#jump');
 if(jump)places.forEach(([n,c,z])=>{const b=document.createElement('button');b.type='button';b.textContent=n;b.onclick=()=>map.flyTo({center:c,zoom:z});jump.appendChild(b);});
 index().then(ix=>{
  const body=$('#qld-layer-body');let h='';
  for(const g of [...new Set(ix.layers.map(l=>l.group||'Other'))]){
   h+='<details><summary>'+esc(g)+'</summary>';
   for(const l of ix.layers.filter(x=>(x.group||'Other')===g)){
    if(l.hidden||!['CC BY 4.0','ODbL 1.0'].includes(l.licence)){h+='<div class="qld-row">'+esc(l.title)+' — licence unconfirmed; data hidden. '+(safe(l.link)?'<a target="_blank" rel="noopener" href="'+esc(l.link)+'">Official source</a>':'')+'</div>';continue;}
    const fixed=l.id==='parks';
    h+='<div class="qld-row"><label><input type="checkbox" data-qld="'+esc(l.id)+'" '+(active.has(l.id)?'checked ':'')+(fixed?'disabled':'')+'><span>'+esc(l.title)+(fixed?' (always visible)':'')+'</span></label><div class="qld-status" id="qld-st-'+esc(l.id)+'"></div><details class="small"><summary>Source ▸</summary>'+credit(l)+(l.note?'<div>'+esc(l.note)+'</div>':'')+'<div>'+esc(l.mapped_count??'')+' mapped source records in Queensland tiles.</div></details></div>'+(l.id==='geology'?patUI():'');
   }
   h+='</details>';
  }
  h+='<details><summary>Hazards</summary><label class="qld-row"><input type="checkbox" id="qld-fire-toggle"> Fire scars (historical, live service)</label><div id="qld-fire-status" class="small"></div><div class="small">Live warnings: <a href="https://www.qfd.qld.gov.au/" target="_blank" rel="noopener">Queensland Fire Department</a> · <a href="https://www.bom.gov.au/qld/warnings/" target="_blank" rel="noopener">Bureau of Meteorology</a>. Emergency: 000.</div></details>';
  h+='<div class="small"><a href="data/qld/verification.json" target="_blank" rel="noopener">Source spot-check results</a> — sample checks, not a field survey.</div>';
 h+='<details id="qld-gaps"><summary>Known statewide data gaps</summary><ul class="small">'+ix.gaps.map(g=>'<li>'+esc(g)+'</li>').join('')+'</ul></details>';
  body.innerHTML=h;
  body.querySelectorAll('[data-qld]').forEach(cb=>cb.addEventListener('change',()=>setLayer(cb.dataset.qld,cb.checked)));
  $('#qld-fire-toggle').addEventListener('change',e=>{fireOn=e.target.checked;updateFire();});
  const pc=$('#qld-geo-pat');if(pc){pc.addEventListener('change',()=>patSet(pc.checked));if(PAT.on)patSet(true);}
  refresh();
 }).catch(e=>{$('#qld-layer-body').textContent='Statewide layers unavailable: '+e.message;});
}
async function setLayer(id,on){
 await index();const l=IX.layers.find(x=>x.id===id);
 if(!l||l.hidden||!['CC BY 4.0','ODbL 1.0'].includes(l.licence))return;
 if(id==='parks'&&!on)return;
 if(on)active.add(id);else{active.delete(id);seq[id]=(seq[id]||0)+1;remove(id);}
 const cb=document.querySelector('[data-qld="'+id+'"]');if(cb)cb.checked=active.has(id);
 await refresh();
}
// Keep the non-dismissible land notice clear of open panels. Event-driven; no polling.
let noticeFrame=0;
function placeNotice(){
 noticeFrame=0;
 const el=$('#qld-land-notice');if(!el||el.hidden)return;
 const vis=e=>{if(!e||e.hidden)return false;const cs=getComputedStyle(e),r=e.getBoundingClientRect();return cs.display!=='none'&&cs.visibility!=='hidden'&&Number(cs.opacity)>0.05&&r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;};
 const badge=document.querySelector('.gf-lod-badge');
 let top=vis(badge)?Math.max(8,badge.getBoundingClientRect().bottom+6):8;
 const overlaps=(a,r)=>a.right>r.left&&a.left<r.right&&a.bottom>r.top&&a.top<r.bottom;
 const panels=['#panel','#earth-panel','#hot-sheet','#area-panel','#trr-panel','#safety-panel','#key-sheet','#list-panel','.maplibregl-popup'].flatMap(q=>Array.from(document.querySelectorAll(q))).filter(vis).map(e=>e.getBoundingClientRect());
 el.style.top=top+'px';el.style.bottom='auto';
 const h=el.getBoundingClientRect().height,left=8,right=Math.min(innerWidth-76,528);
 const free=y=>y>=0&&y+h<=innerHeight&&!panels.some(r=>overlaps({top:y,bottom:y+h,left,right},r));
 if(!free(top)){
  const candidates=[];
  for(const r of panels){candidates.push(r.top-h-6,r.bottom+6);}
  candidates.push(innerHeight-h-64,8);
  const hit=candidates.filter(y=>y>=8&&y<=innerHeight-h-8&&free(y));
  if(hit.length){hit.sort((a,b)=>Math.abs(a-top)-Math.abs(b-top));top=hit[0];}
  else top=Math.max(8,innerHeight-h-8);
  el.style.top=Math.round(top)+'px';
 }
}
function queueNotice(){if(!noticeFrame)noticeFrame=requestAnimationFrame(placeNotice);}
const watched=new Set();
const noticeObserver=new MutationObserver(queueNotice);
function watchPanels(){
 for(const e of document.querySelectorAll('#panel,#earth-panel,#hot-sheet,#area-panel,#trr-panel,#safety-panel,#key-sheet,#list-panel,.gf-lod-badge')){
  if(watched.has(e))continue;watched.add(e);
  noticeObserver.observe(e,{attributes:true,attributeFilter:['hidden','class','style']});
  if(window.ResizeObserver){if(!window.__gfNoticeRO)window.__gfNoticeRO=new ResizeObserver(queueNotice);window.__gfNoticeRO.observe(e);}
 }
}
noticeObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
new MutationObserver(ms=>{if(ms.some(m=>Array.from(m.addedNodes).some(n=>n.nodeType===1&&n.id!=='qld-land-notice'))){watchPanels();queueNotice();}}).observe(document.body,{childList:true});
map.on('idle',watchPanels);
for(const ev of ['popupopen','popupclose'])map.on(ev,queueNotice);
document.addEventListener('click',()=>setTimeout(()=>{watchPanels();queueNotice();},100),true);
addEventListener('resize',queueNotice);
document.addEventListener('transitionend',queueNotice,true);
let timer=null;
function start(){
 buildUI();
 const go=()=>{refresh();updateCad().catch(e=>console.warn('cadastre',e));};
 go();
 map.on('moveend',()=>{clearTimeout(timer);timer=setTimeout(go,250);});
 map.on('style.load',()=>{try{refresh();drawCad();}catch(e){console.warn(e);}});
 if(G.gfGrid)G.gfGrid.onChange(()=>{try{offlineTenure();updateNotice();}catch(_){}});
}
G.gfQld={version:V,patterns:{set:patSet,on:()=>PAT.on,list:PAT.list,expr:patExpr},index,decode,json,setLayer,info,refresh,esc,credit,active:()=>Array.from(active),cacheKeys:()=>Array.from(cache.keys()),
 query:async function(layers,bb){await index();const out={},fresh=new Set();
 try{await Promise.all(layers.map(async id=>{const l=IX.layers.find(x=>x.id===id);if(!l||l.hidden)return;const ds=await Promise.all(keys(bb).filter(k=>l.tiles[k]).slice(0,MAXT).map(k=>{const idk=id+'/'+k;if(!cache.has(idk)&&!active.has(id))fresh.add(idk);return load(id,k);}));out[id]=[].concat(...ds.map(d=>d.features));}));}
 finally{for(const k of fresh){const id=k.split('/')[0];if(!active.has(id))cache.delete(k);}}
 return out;}};
/* 20270102a: start once even when the map's load event fired while this file was still downloading (map.loaded() can be false while tiles load) */
let started=false;function go0(){if(started)return;started=true;start();}
if(map.loaded()||G.__ready)go0();else map.once('load',go0);
})(window);
