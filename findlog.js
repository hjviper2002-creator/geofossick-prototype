/* GeoFossick find log and worked ground (v=20261222b). Spec: FEATURES_COMPETITOR_INTEGRATION.md, Find log row and Worked ground (3b).
   Private: entries live only in IndexedDB 'fossick-personal' (personal.js). This module has no network code and adds nothing to the service worker cache.
   Loaded lazily when opened. One GPS fix per tap (getCurrentPosition), never a watch; tap-to-pin is the fallback. No polling.
   The worked-ground score is shown on its own layer and readout only; it is NOT linked into hotspot ranking or the composite surfaces yet. */
(function(){
'use strict';
/* 200 m ranking grid = the hotspot model's cell grid (cell polygons in data/hotspots.geojson): 0.0020071101 deg x 0.0018093007 deg, aligned to 152.722026, -26.904768 */
var GRID={dx:0.0020071101,dy:0.0018093007,ox:152.722026,oy:-26.904768};
var P0={find:0.30,visit:0.15},HL={creek:45,other:120},CAP=0.50,MINR=50,UNTOUCHED_D=180;
var MATS=['Gold','Sapphire','Zircon','Topaz','Garnet','Agate','Jasper (Rainforest Jasper)','Petrified wood','Quartz crystal','Smoky quartz','Opal','Other'];
var QLD_CAT=null,QLD_CAT_P=null,matFilter='';
function loadQldCat(){if(QLD_CAT)return Promise.resolve(QLD_CAT);if(window.gfQldMinerals&&window.gfQldMinerals.entries){QLD_CAT=window.gfQldMinerals;return Promise.resolve(QLD_CAT);}
  if(QLD_CAT_P)return QLD_CAT_P;
  /* findlog.js stays free of network code: the catalogue is loaded by search.js (GeoFossick only) and shared via window.gfQldMinerals */
  QLD_CAT_P=new Promise(function(ok){var n=0,t=setInterval(function(){if(window.gfQldMinerals&&window.gfQldMinerals.entries){clearInterval(t);QLD_CAT=window.gfQldMinerals;render();ok(QLD_CAT);}else if(++n>150){clearInterval(t);ok(null);}},200);});
  return QLD_CAT_P;}
function areaMatNames(){var out=[],seen={};
  if(window.gfArea&&gfArea.last&&gfArea.last.areaMinerals&&gfArea.last.areaMinerals.length){
    gfArea.last.areaMinerals.slice(0,20).forEach(function(m){if(!seen[m.name]){seen[m.name]=1;out.push(m.name);}});
  }
  if(!out.length&&pin&&window.gfGroundCells){var G=gfGroundCells(),c=cellOf(pin.lon,pin.lat),hit=null;
    if(G)Object.keys(G).some(function(k){var g=G[k];if(g&&g.c&&cellOf(g.c[0],g.c[1]).id===c.id){hit=g;return true;}return false;});
    if(hit&&hit.material){out.push(hit.material);}}
  return out;}
function qldEntryByName(name){if(!QLD_CAT||!name)return null;var nl=String(name).toLowerCase();return QLD_CAT.entries.find(function(e){return e.name.toLowerCase()===nl;})||null;}
function matHintHtml(val){var e=qldEntryByName(val);if(!e)return '';
  var parts=[];
  if(e.status==='unconfirmed')parts.push('<span class="gf-badge-warn">Unconfirmed in QLD</span> '+esc(e.localities||''));
  else if(e.status==='lower_confidence')parts.push('<span class="gf-badge-warn">Lower confidence in QLD</span> '+esc(e.localities||''));
  else parts.push('<b>'+esc(e.group)+'</b> · '+esc(e.localities||''));
  if(e.value_band)parts.push('<br>Ref asking band (#'+e.top50_rank+' Top-50, '+esc(e.value_conf||'')+', as of 2026-12-16): '+esc(e.value_band)+' <i>(asking price, not sold price)</i>');
  return '<div class="hb-note" id="fl-mathint">'+parts.join('')+'</div>';}
var ST={finds:[],visits:[],stamps:[]},ready=null,pin=null,pinMk=null,editRef=null,view='checkin',on={hist:false,worked:false},pop=null,delArm=null,tapWait=false;
var DB=function(){return window.gfPersonal;};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function src(ids){return window.gfSrc?gfSrc(ids):'';}
function fmtT(ts){var d=new Date(ts);return d.toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'})+' '+d.toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit'});}
/* ---------- grid and stamps ---------- */
function cellOf(lon,lat){var ix=Math.floor((lon-GRID.ox)/GRID.dx),iy=Math.floor((lat-GRID.oy)/GRID.dy);return {ix:ix,iy:iy,id:ix+'_'+iy};}
function cellBox(ix,iy){var x0=GRID.ox+ix*GRID.dx,y0=GRID.oy+iy*GRID.dy;return [x0,y0,x0+GRID.dx,y0+GRID.dy];}
function boxOfId(id){var p=id.split('_');return cellBox(+p[0],+p[1]);}
function mPer(lat){return [111320*Math.cos(lat*Math.PI/180),110540];}
/* home cell weight 1; each of the 8 neighbours whose nearest edge is within max(accuracy, 50 m) of the pin gets half */
function stampCells(lon,lat,acc){var c=cellOf(lon,lat),r=Math.max(MINR,acc||0),k=mPer(lat),out=[{cell:c.id,w:1,d:0}];
  for(var a=-1;a<=1;a++)for(var b=-1;b<=1;b++){if(!a&&!b)continue;var bx=cellBox(c.ix+a,c.iy+b),nx=Math.max(bx[0],Math.min(lon,bx[2])),ny=Math.max(bx[1],Math.min(lat,bx[3])),d=Math.hypot((lon-nx)*k[0],(lat-ny)*k[1]);
    if(d<=r)out.push({cell:(c.ix+a)+'_'+(c.iy+b),w:0.5,d:Math.round(d)});}
  return {r:r,cells:out};}
/* half-life class: creek bed / alluvial 45 d, elsewhere 120 d */
function classify(lon,lat,choice){
  if(choice==='creek')return {cls:'creek',h:HL.creek,proxy:false,basis:'Your choice: creek bed or alluvial ground'};
  if(choice==='other')return {cls:'other',h:HL.other,proxy:false,basis:'Your choice: other ground'};
  var G=window.gfGroundCells?gfGroundCells():null,c=cellOf(lon,lat),hit=null;
  if(G)Object.keys(G).some(function(k){var g=G[k];if(g&&g.c&&cellOf(g.c[0],g.c[1]).id===c.id){hit=g;return true;}return false;});
  if(hit){var geo=hit.geology||{},txt=[geo.map_symbol,geo.dom_rock,geo.lith_summ,geo.ru_name].join(' '),allu=/^Q/.test(geo.map_symbol||'')||/alluv|gravel|unconsolidated|colluv/i.test(txt),st=hit.hydro&&hit.hydro.stream;
    if(allu)return {cls:'creek',h:HL.creek,proxy:true,basis:'Proxy: GSQ 1:100k unit '+(geo.map_symbol||'')+' ('+(geo.ru_name||'')+') reads as alluvial'};
    if(st)return {cls:'creek',h:HL.creek,proxy:true,basis:'Proxy: this modelled 200 m cell sits on a mapped stream ('+st+(hit.hydro.order?', order '+hit.hydro.order:'')+')'};
    return {cls:'other',h:HL.other,proxy:true,basis:'Proxy: modelled cell, GSQ unit '+(geo.map_symbol||'?')+' is not alluvial and has no mapped stream'};}
  return {cls:'other',h:HL.other,proxy:true,unclassified:true,basis:'Not classified: no local geology or stream record for this cell, so the 120-day default applies. Choose "Creek bed or alluvial" if that is what you searched.'};}
function pOf(s,now){var t=Math.max(0,((now||Date.now())-s.ts)/864e5);return s.P0*s.w*Math.pow(2,-t/s.h);}
function scores(now){now=now||Date.now();var m={};
  ST.stamps.forEach(function(s){var p=pOf(s,now),o=m[s.cell]||(m[s.cell]={cell:s.cell,q:1,n:0,last:0,parts:[]});o.q*=(1-p);o.n++;o.last=Math.max(o.last,s.ts);o.parts.push({p:p,s:s});});
  Object.keys(m).forEach(function(k){var o=m[k];o.raw=1-o.q;o.P=Math.min(CAP,o.raw);o.capped=o.raw>CAP;o.untouched=(now-o.last)/864e5>=UNTOUCHED_D;});return m;}
/* ---------- store ---------- */
function load(){if(ready)return ready;
  ready=Promise.all([DB().all('finds'),DB().all('visits'),DB().all('stamps')]).then(function(a){ST.finds=a[0];ST.visits=a[1];ST.stamps=a[2];return migrate();});return ready;}
/* one-off move of the old prototype find log out of localStorage into the personal store */
function migrate(){var raw=null;try{raw=localStorage.getItem('gfFindLog');}catch(e){}if(!raw)return Promise.resolve();var L=[];try{L=JSON.parse(raw)||[];}catch(e){}
  var ops=[];L.forEach(function(f){if(f==null||f.lat==null)return;var ts=f.date?new Date(f.date+'T12:00:00').getTime():Date.now();var e=entry('find',{lat:f.lat,lon:f.lon,source:'migrated',accuracy_m:null},{material:f.material||'',note:f.notes||'',weight_g:f.weight_g==null?null:f.weight_g,ground:'auto'},ts);ops=ops.concat(opsFor(e,'finds'));});
  return (ops.length?DB().write(ops):Promise.resolve()).then(function(){try{localStorage.removeItem('gfFindLog');}catch(e){}return reload();});}
function reload(){return Promise.all([DB().all('finds'),DB().all('visits'),DB().all('stamps')]).then(function(a){ST.finds=a[0];ST.visits=a[1];ST.stamps=a[2];});}
function entry(kind,p,f,ts,id){ts=ts||Date.now();var g=classify(p.lon,p.lat,f.ground),sc=stampCells(p.lon,p.lat,p.accuracy_m),e={ts:ts,lat:+p.lat,lon:+p.lon,pin:{source:p.source,accuracy_m:p.accuracy_m==null?null:Math.round(p.accuracy_m)},
  cell:sc.cells[0].cell,stamp_radius_m:Math.round(sc.r),material:f.material||'',note:f.note||'',ground:{choice:f.ground||'auto',cls:g.cls,h:g.h,proxy:g.proxy,basis:g.basis},track_id:null,segment_seq:null};
  if(kind==='find'){e.find_id=id||DB().ulid(ts);e.weight_g=f.weight_g==null||isNaN(f.weight_g)?null:+f.weight_g;}else{e.visit_id=id||DB().ulid(ts);e.found=false;}
  e._stamps=sc.cells.map(function(c){return {cell:c.cell,w:c.w,d:c.d};});return e;}
function opsFor(e,store){var id=e.find_id||e.visit_id,kind=e.find_id?'find':'visit',ops=[];
  e._stamps.forEach(function(c,i){ops.push({s:'stamps',put:{stamp_id:id+'-'+i,ref_id:id,kind:kind,origin:'pin',cell:c.cell,w:c.w,P0:P0[kind],h:e.ground.h,cls:e.ground.cls,ts:e.ts}});});
  var rec=Object.assign({},e);delete rec._stamps;ops.unshift({s:store,put:rec});return ops;}
function stampDels(id){return ST.stamps.filter(function(s){return s.ref_id===id;}).map(function(s){return {s:'stamps',del:s.stamp_id};});}
function save(kind,form){if(!pin&&!editRef)return Promise.reject(new Error('No pin yet'));
  var old=editRef?findRec(editRef):null,ops=[];
  if(old){var oldStore=old.find_id?'finds':'visits',id=old.find_id||old.visit_id;ops=ops.concat(stampDels(id));if((kind==='find')!==(oldStore==='finds'))ops.push({s:oldStore,del:id});
    var p=pin||{lat:old.lat,lon:old.lon,source:old.pin.source,accuracy_m:old.pin.accuracy_m};var e=entry(kind,p,form,old.ts,id);if(old.edited_ts!==undefined||true)e.edited_ts=Date.now();ops=ops.concat(opsFor(e,kind==='find'?'finds':'visits'));}
  else{var e2=entry(kind,pin,form);ops=ops.concat(opsFor(e2,kind==='find'?'finds':'visits'));old=e2;}
  return DB().write(ops).then(reload).then(function(){editRef=null;clearPin();refreshLayers();return old.find_id||old.visit_id;});}
function del(id){var r=findRec(id);if(!r)return Promise.resolve();var ops=stampDels(id);ops.push({s:r.find_id?'finds':'visits',del:id});return DB().write(ops).then(reload).then(refreshLayers);}
function findRec(id){return ST.finds.find(function(f){return f.find_id===id;})||ST.visits.find(function(v){return v.visit_id===id;})||null;}
function entries(){return ST.finds.map(function(f){return {k:'find',id:f.find_id,r:f};}).concat(ST.visits.map(function(v){return {k:'visit',id:v.visit_id,r:v};})).sort(function(a,b){return b.r.ts-a.r.ts;});}
/* ---------- pin ---------- */
function setPin(p){pin=p;if(pinMk)pinMk.remove();var el=document.createElement('div');el.className='fl-pinmk';el.title='Check-in pin';pinMk=new maplibregl.Marker({element:el}).setLngLat([p.lon,p.lat]).addTo(map);render();}
function clearPin(){pin=null;if(pinMk){pinMk.remove();pinMk=null;}}
function gpsPin(){var m=document.getElementById('fl-pinmsg');if(!navigator.geolocation){if(m)m.textContent='No GPS on this device: tap the map to pin instead.';return;}
  if(m)m.textContent='Getting one GPS fix…';
  navigator.geolocation.getCurrentPosition(function(p){setPin({lat:p.coords.latitude,lon:p.coords.longitude,source:'gps',accuracy_m:Math.round(p.coords.accuracy)});map.easeTo({center:[p.coords.longitude,p.coords.latitude],zoom:Math.max(map.getZoom(),15),duration:0});},
    function(e){var mm=document.getElementById('fl-pinmsg');if(mm)mm.textContent='No GPS fix ('+(e&&e.message||'error')+'). Tap “Pin by map tap” instead.';},{enableHighAccuracy:true,timeout:20000,maximumAge:0});}
function tapPin(){tapWait=true;var m=document.getElementById('fl-pinmsg');if(m)m.textContent='Tap the map where you searched.';
  map.once('click',function(e){tapWait=false;var z=map.getZoom(),mpp=156543.03*Math.cos(e.lngLat.lat*Math.PI/180)/Math.pow(2,z);setPin({lat:e.lngLat.lat,lon:e.lngLat.lng,source:'tap',accuracy_m:Math.max(5,Math.round(mpp*20))});});}
/* ---------- map layers ---------- */
function histGJ(){return {type:'FeatureCollection',features:entries().map(function(e){return {type:'Feature',properties:{id:e.id,k:e.k},geometry:{type:'Point',coordinates:[e.r.lon,e.r.lat]}};})};}
function workedGJ(){var m=scores();return {type:'FeatureCollection',features:Object.keys(m).map(function(k){var b=boxOfId(k),o=m[k];return {type:'Feature',properties:{cell:k,P:+o.P.toFixed(4)},geometry:{type:'Polygon',coordinates:[[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]],[b[0],b[1]]]]}};})};}
function ensure(){if(map.getSource('fl-worked'))return;
  map.addSource('fl-worked',{type:'geojson',data:workedGJ()});map.addSource('fl-hist',{type:'geojson',data:histGJ()});
  map.addLayer({id:'fl-worked',type:'fill',source:'fl-worked',layout:{visibility:'none'},paint:{'fill-color':'#7048e8','fill-opacity':['min',0.7,['*',1.4,['get','P']]]}});
  map.addLayer({id:'fl-worked-l',type:'line',source:'fl-worked',layout:{visibility:'none'},paint:{'line-color':'#5f3dc4','line-width':1}});
  map.addLayer({id:'fl-hist',type:'circle',source:'fl-hist',layout:{visibility:'none'},paint:{'circle-radius':['interpolate',['linear'],['zoom'],10,4,16,8],'circle-color':['case',['==',['get','k'],'find'],'#2f9e44','#868e96'],'circle-stroke-color':'#fff','circle-stroke-width':2}});
  map.on('click','fl-hist',function(e){var id=e.features[0].properties.id,r=findRec(id);if(!r)return;popup(e.lngLat,'<b>'+(r.find_id?'Found: '+esc(r.material||'something'):'Searched: found nothing')+'</b><br>'+fmtT(r.ts)+'<br>Cell '+esc(r.cell)+' · pin '+esc(r.pin.source)+(r.pin.accuracy_m!=null?' ±'+r.pin.accuracy_m+' m':'')+(r.note?'<br>'+esc(r.note):'')+src(['own_finds']));});
  map.on('click','fl-worked',function(e){if(map.queryRenderedFeatures(e.point,{layers:['fl-hist']}).length)return;var c=e.features[0].properties.cell,o=scores()[c];if(!o)return;popup(e.lngLat,cellHtml(o)+src(['worked_model','own_finds','ground_ref']));});}
function popup(ll,h){if(pop)pop.remove();pop=new maplibregl.Popup({maxWidth:'270px'}).setLngLat(ll).setHTML('<div class="fl-pop">'+h+'</div>').addTo(map);}
function cellHtml(o){return '<b>Worked ground, cell '+esc(o.cell)+'</b><br>P = <b>'+(o.P*100).toFixed(1)+'%</b>'+(o.capped?' (capped at 50%)':'')+' from '+o.n+' stamp'+(o.n===1?'':'s')+'<br>Last stamp '+fmtT(o.last)+(o.untouched?'<br>Untouched by you for 180+ days':'')+
  '<ul class="fl-parts">'+o.parts.map(function(x){var s=x.s;return '<li>'+(s.kind==='find'?'Find':'Empty visit')+' '+new Date(s.ts).toLocaleDateString('en-AU')+': '+s.P0+(s.w<1?' × ½ (neighbour)':'')+' × 2^(−t/'+s.h+' d) = '+(x.p*100).toFixed(1)+'%</li>';}).join('')+'</ul>';}
function vis(l,v){if(map.getLayer(l))map.setLayoutProperty(l,'visibility',v?'visible':'none');}
function refreshLayers(){if(!map.getSource('fl-worked'))return;map.getSource('fl-worked').setData(workedGJ());map.getSource('fl-hist').setData(histGJ());}
function toggle(which,v){ensure();on[which]=v==null?!on[which]:!!v;if(which==='hist')vis('fl-hist',on.hist);else{vis('fl-worked',on.worked);vis('fl-worked-l',on.worked);}render();}
/* ---------- panel ---------- */
function panelEl(){return document.getElementById('earth-panel');}
function opts(sel,q){
  var ql=String(q||'').trim().toLowerCase(),out='<option value="">(none)</option>';
  function hit(txt){return !ql||String(txt||'').toLowerCase().indexOf(ql)>=0;}
  var area=areaMatNames().filter(hit);
  if(area.length){out+='<optgroup label="In this area ('+area.length+')">'+area.map(function(m){return '<option value="'+esc(m)+'"'+(m===sel?' selected':'')+'>'+esc(m)+'</option>';}).join('')+'</optgroup>';}
  var qm=MATS.filter(function(m){return m!=='Other'&&hit(m);});
  if(qm.length){out+='<optgroup label="Common quick picks">'+qm.map(function(m){return '<option value="'+esc(m)+'"'+(m===sel?' selected':'')+'>'+esc(m)+'</option>';}).join('')+'</optgroup>';}
  if(QLD_CAT&&QLD_CAT.groups){
    var byG={},unc=[];
    QLD_CAT.entries.forEach(function(e){
      if(!hit(e.name+' '+e.group+' '+(e.localities||'')))return;
      if(e.status==='confirmed'){if(!byG[e.group])byG[e.group]=[];byG[e.group].push(e);}
      else unc.push(e);
    });
    QLD_CAT.groups.forEach(function(g){var list=byG[g];if(!list||!list.length)return;
      out+='<optgroup label="'+esc(g)+' ('+list.length+')">'+list.map(function(e){return '<option value="'+esc(e.name)+'"'+(e.name===sel?' selected':'')+'>'+esc(e.name)+'</option>';}).join('')+'</optgroup>';});
    if(unc.length){
      out+='<optgroup label="Lower confidence / Unconfirmed in QLD ('+unc.length+')">'+unc.map(function(e){
        var tag=e.status==='unconfirmed'?' (unconfirmed in QLD)':' (lower confidence)';
        return '<option value="'+esc(e.name)+'"'+(e.name===sel?' selected':'')+'>'+esc(e.name+tag)+'</option>';}).join('')+'</optgroup>';
    }
  }
  if(hit('Other'))out+='<option value="Other"'+(sel==='Other'?' selected':'')+'>Other</option>';
  if(sel&&out.indexOf('value="'+esc(sel)+'"')<0)out+='<option value="'+esc(sel)+'" selected>'+esc(sel)+'</option>';
  return out;
}
function tabsHtml(){var n=ST.finds.length+ST.visits.length;return '<div class="fl-tabs">'+[['checkin','Check in'],['history','My history ('+n+')'],['worked','Worked ground']].map(function(t){return '<button type="button" data-fl="v-'+t[0]+'"'+(view===t[0]?' class="on"':'')+'>'+t[1]+'</button>';}).join('')+'</div>';}
function checkinHtml(){var r=editRef?findRec(editRef):null,p=pin||(r?{lat:r.lat,lon:r.lon,source:r.pin.source,accuracy_m:r.pin.accuracy_m}:null),pc=p?cellOf(p.lon,p.lat).id:null,g=p?classify(p.lon,p.lat,r?r.ground.choice:'auto'):null;
  return (r?'<div class="hb-note"><b>Editing</b> the entry from '+fmtT(r.ts)+'. Re-pin only if the location was wrong.</div>':'')+
   '<div class="fl-pin"><b>Pin:</b> <span id="fl-pintxt">'+(p?p.lat.toFixed(5)+', '+p.lon.toFixed(5)+' · '+esc(p.source)+(p.accuracy_m!=null?' ±'+p.accuracy_m+' m':'')+' · cell '+pc:'No pin yet')+'</span><div class="hb-note" id="fl-pinmsg">'+(tapWait?'Tap the map where you searched.':'')+'</div></div>'+
   '<div class="ep-row"><button type="button" data-fl="gps">📍 Use my GPS (one fix)</button><button type="button" data-fl="tap">Pin by map tap</button></div>'+
   '<div class="ep-form"><label>Filter QLD minerals (282) <input id="fl-mat-filter" type="search" placeholder="Type e.g. chrysoprase, boulder opal, aquamarine…" value="'+esc(matFilter)+'" autocomplete="off"></label>'+
   '<label>Material (optional) <select id="fl-mat">'+opts(r?r.material:'',matFilter)+'</select></label>'+matHintHtml(r?r.material:'')+
   '<label>Weight g (optional) <input id="fl-wt" type="number" min="0" step="0.01" inputmode="decimal" value="'+(r&&r.weight_g!=null?r.weight_g:'')+'"></label>'+
   '<label>Ground type <select id="fl-gt"><option value="auto">Auto (local proxy)</option><option value="creek"'+(r&&r.ground.choice==='creek'?' selected':'')+'>Creek bed or alluvial</option><option value="other"'+(r&&r.ground.choice==='other'?' selected':'')+'>Other ground</option></select></label>'+
   '<label>Note (optional) <input id="fl-note" type="text" value="'+esc(r?r.note:'')+'"></label></div>'+
   (g?'<div class="hb-note">Half-life here: '+g.h+' d. '+esc(g.basis)+'</div>':'')+
   '<div class="ep-row fl-save"><button type="button" class="fl-yes" data-fl="save-find"'+(p?'':' disabled')+'>Found something</button><button type="button" class="fl-no" data-fl="save-visit"'+(p?'':' disabled')+'>Found nothing</button>'+(r?'<button type="button" data-fl="cancel">Cancel edit</button>':'')+'</div>'+
   '<div class="hb-note" id="fl-msg"></div><div class="hb-note">Saved only on this phone (IndexedDB <code>fossick-personal</code>). Works offline. Nothing is uploaded, synced, put in map packs or cached by the service worker.</div>';}
function historyHtml(){var E=entries();
  return '<div class="ep-row"><button type="button" data-fl="hist">'+(on.hist?'Hide':'Show')+' my history on the map</button></div>'+
   (E.length?'<ol class="fl-list">'+E.map(function(e){var r=e.r;return '<li data-id="'+e.id+'"><b>'+(e.k==='find'?'✔ Found '+esc(r.material||'something'):'○ Found nothing')+'</b>'+(r.weight_g!=null?' · '+r.weight_g+' g':'')+'<br><small>'+fmtT(r.ts)+' · cell '+esc(r.cell)+' · '+esc(r.pin.source)+(r.pin.accuracy_m!=null?' ±'+r.pin.accuracy_m+' m':'')+' · h '+r.ground.h+' d'+(r.note?'<br>'+esc(r.note):'')+'<br><span class="fl-id">'+esc(e.id)+'</span></small>'+
     '<div class="ep-row"><button type="button" data-fl="go">Show</button>'+(e.k==='find'?'<button type="button" data-fl="handoff">Send to Log</button>':'')+'<button type="button" data-fl="edit">Edit</button><button type="button" data-fl="del">'+(delArm===e.id?'Tap again to delete':'Delete')+'</button></div></li>';}).join('')+'</ol>':'<div class="hb-note">No entries yet. Use Check in after each search.</div>');}
function workedHtml(){var m=scores(),L=Object.keys(m).map(function(k){return m[k];}).sort(function(a,b){return b.P-a.P;});
  return '<div class="hb-note"><b>Worked ground (your search history).</b> Each check-in stamps the 200 m ranking cell under the pin; neighbouring cells within max(pin accuracy, 50 m) get half. P = P0 × 2^(−t/h): P0 0.30 for a find, 0.15 for an empty visit; h 45 d for creek bed or alluvial ground, 120 d elsewhere. Stamps in a cell combine as 1 − Π(1 − Pi), capped at 50%.</div>'+
   '<div class="gf-stale">Shown on its own. Not linked into hotspot ranking or the composite probability surfaces yet.</div>'+
   '<div class="ep-row"><button type="button" data-fl="worked">'+(on.worked?'Hide':'Show')+' worked-ground layer</button></div>'+
   (L.length?'<ol class="fl-cells">'+L.map(function(o){return '<li>'+cellHtml(o)+'<button type="button" data-fl="gocell" data-cell="'+esc(o.cell)+'">Show</button></li>';}).join('')+'</ol>':'<div class="hb-note">No stamps yet.</div>');}
function render(){var el=panelEl();if(!el||!el.querySelector('.fl-root'))return;
  var body=view==='history'?historyHtml():view==='worked'?workedHtml():checkinHtml(),ids=view==='worked'?['worked_model','own_finds','ground_ref']:view==='history'?['own_finds']:['own_finds','ground_ref','worked_model'];
  el.querySelector('.fl-root').innerHTML=tabsHtml()+body+src(ids.concat(QLD_CAT?['qld_minerals']:[]));
  var mf=document.getElementById('fl-mat-filter'),ms=document.getElementById('fl-mat');
  if(mf&&ms){
    mf.oninput=function(){matFilter=mf.value;var cur=ms.value;ms.innerHTML=opts(cur,matFilter);var h=document.getElementById('fl-mathint');if(h)h.outerHTML=matHintHtml(ms.value)||'<div id="fl-mathint"></div>';};
    ms.onchange=function(){var h=document.getElementById('fl-mathint');var nh=matHintHtml(ms.value)||'<div id="fl-mathint"></div>';if(h)h.outerHTML=nh;else ms.parentElement.insertAdjacentHTML('afterend',nh);};
  }
  window.__flView=view;}
function open(v){view=v||'checkin';var el=panelEl();if(!el)return;loadQldCat();
  el.innerHTML='<div class="ep-head"><b>Find log</b><button type="button" class="ep-x" aria-label="Close">×</button></div><div class="ep-body"><div class="fl-root"><div class="hb-note">Opening your log…</div></div></div>';el.hidden=false;document.body.classList.add('earth-open');
  if(!el.__flBound){el.__flBound=1;el.addEventListener('click',onClick);}
  return load().then(function(){ensure();render();}).catch(function(e){var r=el.querySelector('.fl-root');if(r)r.innerHTML='<div class="hb-warn">Could not open the personal store ('+esc(e&&e.message||e)+').</div>';});}
function form(){var w=parseFloat((document.getElementById('fl-wt')||{}).value);return {material:(document.getElementById('fl-mat')||{}).value||'',weight_g:isNaN(w)?null:w,ground:(document.getElementById('fl-gt')||{}).value||'auto',note:((document.getElementById('fl-note')||{}).value||'').slice(0,500)};}
function onClick(ev){var b=ev.target.closest('[data-fl]');if(!b||!panelEl().querySelector('.fl-root'))return;var a=b.dataset.fl,li=b.closest('li[data-id]'),id=li&&li.dataset.id;
  if(a.indexOf('v-')===0){view=a.slice(2);delArm=null;render();return;}
  if(a==='gps')return gpsPin();if(a==='tap')return tapPin();
  if(a==='save-find'||a==='save-visit'){var msg=document.getElementById('fl-msg');save(a==='save-find'?'find':'visit',form()).then(function(nid){view='history';render();window.__flLast=nid;}).catch(function(e){if(msg)msg.textContent='Not saved: '+(e&&e.message||e);});return;}
  if(a==='cancel'){editRef=null;clearPin();render();return;}
  if(a==='hist')return toggle('hist');if(a==='worked')return toggle('worked');
  if(a==='go'&&id){var r=findRec(id);if(r){map.jumpTo({center:[r.lon,r.lat],zoom:Math.max(map.getZoom(),15)});if(!on.hist)toggle('hist',true);}return;}
  if(a==='gocell'){var bx=boxOfId(b.dataset.cell);map.jumpTo({center:[(bx[0]+bx[2])/2,(bx[1]+bx[3])/2],zoom:Math.max(map.getZoom(),15)});if(!on.worked)toggle('worked',true);return;}
  if(a==='handoff'&&id){var hr=findRec(id);if(hr&&window.gfStorage){var ho=window.gfStorage.handoffFindToLog(hr);if(ho&&ho.url)location.href=ho.url;}return;}
  if(a==='edit'&&id){editRef=id;clearPin();view='checkin';render();return;}
  if(a==='del'&&id){if(delArm!==id){delArm=id;render();return;}delArm=null;del(id).then(render);return;}}
window.gfFind={open:open,handoff:function(id){var hr=findRec(id);return hr&&window.gfStorage?window.gfStorage.handoffFindToLog(hr):null;},load:load,save:function(kind,f,p){if(p)pin=p;return save(kind,f||{});},del:del,entries:entries,scores:scores,cellOf:cellOf,cellBox:cellBox,stampCells:stampCells,classify:classify,pOf:pOf,toggle:toggle,setPin:setPin,gps:gpsPin,
  state:function(){return {finds:ST.finds.length,visits:ST.visits.length,stamps:ST.stamps.length,view:view,on:on,pin:pin};},GRID:GRID,P0:P0,HL:HL,CAP:CAP};
})();
