/* GeoFossick "Search this area" (v=20261216a). Lazy-loaded by hubs.js when the map button is tapped.
   Rates the area on screen (flattened first if tilted) or a polygon the user taps out. Verdict line, then: 1 predicted hotspots (ranked by score,
   Route to / Why this rank / Lay detector grid), 2 geology (GSQ 1:100k units, structure, minerals each lithology suggests), 3 associated info
   (MinOcc, creeks, tenure + Avoid note, abandoned mines and LiDAR candidates, LiDAR / terrain, your finds nearby).
   Polygon maths and DEM decoding run in a Web Worker (areacore.js). Sections are drawn only when opened; lists are capped behind "Show more".
   Saved online answers live in IndexedDB 'gf-areasearch' (migrated from the old localStorage copy).
   Hard rules: Avoid is ROUTING ONLY and is never an input to any result here (it appears as a note). Protected, leased and private land stays listed
   with a non-dismissible observe-only label. Finds are display only unless the user ticks the opt-in (off by default), which adds a separate
   "with your finds" score in this panel only and never touches the composite probability surfaces. Computes only when tapped: no polling. */
(function(){
'use strict';
var V='20261216a', QG='https://spatial-gis.information.qld.gov.au/arcgis/rest/services/';
var MAX_ONLINE_KM2=2500, MAX_DCDB_KM2=400, SAVE_N=40, NEAR_KM=5, ROWS=12, OPTIN_K='gfAreaFindsOptIn', MINOCC_NEWEST='July 2020';
var W=null, WQ={}, wid=0, CORE=null, LITH=null, panel=null, bar=null, draw=null, eat=0, last=null, seq=0, inclUnworked=true, shown={}, flatNote='';
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function src(ids,o){return window.gfSrc?gfSrc(ids,o):'';}
function script(s){return new Promise(function(ok,no){var e=document.createElement('script');e.src=s;e.onload=ok;e.onerror=function(){no(new Error('could not load '+s));};document.head.appendChild(e);});}
function isPhone(){return window.matchMedia('(max-width: 700px)').matches;}
function optIn(){try{return localStorage.getItem(OPTIN_K)==='1';}catch(e){return false;}}
function r1(x){return Math.round(x*10)/10;}
function hm(t){return new Date(t).toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit'});}
function dm(t){return new Date(t).toLocaleString('en-AU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});}
/* ---------- worker (falls back to the same code on the main thread) ---------- */
function core(op,a,b){if(W===false||!window.Worker)return mainCore(op,a,b);
  if(!W){try{W=new Worker('areacore.js?v='+V);W.onmessage=function(e){var q=WQ[e.data.id];if(!q)return;delete WQ[e.data.id];if(e.data.err)q.no(new Error(e.data.err));else q.ok(e.data.r);};
      W.onerror=function(e){e.preventDefault&&e.preventDefault();var qs=WQ;WQ={};W.terminate();W=false;window.__areaWorker=false;Object.keys(qs).forEach(function(k){mainCore(qs[k].op,qs[k].a,qs[k].b).then(qs[k].ok,qs[k].no);});};window.__areaWorker=true;}
    catch(e){W=false;return mainCore(op,a,b);}}
  return new Promise(function(ok,no){var id=++wid;WQ[id]={ok:ok,no:no,op:op,a:a,b:b};W.postMessage(op==='compute'?{id:id,op:op,A:a,opt:b}:{id:id,op:op,A:a,dem:b});});}
function mainCore(op,a,b){return (window.gfAreaCore?Promise.resolve():script('areacore.js?v='+V)).then(function(){return op==='compute'?gfAreaCore.compute(a,b):gfAreaCore.terrain(a,b);});}
function lith(){return LITH?Promise.resolve(LITH):fetch('data/lithology_minerals.json').then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(j){LITH=j;return j;});}
/* ---------- saved searches: IndexedDB (migrates the old localStorage copy once) ---------- */
var dbp=null;function db(){if(dbp)return dbp;dbp=new Promise(function(ok,no){var q=indexedDB.open('gf-areasearch',1);q.onupgradeneeded=function(){if(!q.result.objectStoreNames.contains('saved'))q.result.createObjectStore('saved',{keyPath:'key'});};
  q.onsuccess=function(){var d=q.result,old=null;try{old=JSON.parse(localStorage.getItem('gfAreaCache')||'null');}catch(e){}
    if(!old){ok(d);return;}var t=d.transaction('saved','readwrite'),s=t.objectStore('saved');Object.keys(old).forEach(function(k){var v=old[k];if(v&&v.at){v.key=k;s.put(v);}});
    t.oncomplete=function(){try{localStorage.removeItem('gfAreaCache');}catch(e){}window.__areaMigrated=Object.keys(old).length;ok(d);};t.onerror=function(){ok(d);};};q.onerror=function(){dbp=null;no(q.error);};});return dbp;}
function req(r){return new Promise(function(ok,no){r.onsuccess=function(){ok(r.result);};r.onerror=function(){no(r.error);};});}
function saveGet(k){return db().then(function(d){return req(d.transaction('saved').objectStore('saved').get(k));}).catch(function(){return null;});}
function savePut(v){return db().then(function(d){var s=d.transaction('saved','readwrite').objectStore('saved');return req(s.put(v)).then(function(){return req(d.transaction('saved').objectStore('saved').getAll());}).then(function(all){
  if(all.length<=SAVE_N)return;all.sort(function(a,b){return a.at-b.at;});var t=d.transaction('saved','readwrite').objectStore('saved');all.slice(0,all.length-SAVE_N).forEach(function(x){t.delete(x.key);});});}).catch(function(){});}
/* ---------- geometry kept on the main thread: only the 4-5 corner area itself ---------- */
function bbOf(r){var b=[999,999,-999,-999];r.forEach(function(c){if(c[0]<b[0])b[0]=c[0];if(c[1]<b[1])b[1]=c[1];if(c[0]>b[2])b[2]=c[0];if(c[1]>b[3])b[3]=c[1];});return b;}
function km2(r){var s=0,n=r.length,cy=0;r.forEach(function(c){cy+=c[1];});var lat0=cy/n*Math.PI/180,kx=111.32*Math.cos(lat0),ky=110.54;for(var i=0,j=n-1;i<n;j=i++)s+=(r[j][0]*kx)*(r[i][1]*ky)-(r[i][0]*kx)*(r[j][1]*ky);return Math.abs(s/2);}
function closeRing(pts){var r=pts.slice();if(r.length&&(r[0][0]!==r[r.length-1][0]||r[0][1]!==r[r.length-1][1]))r.push(r[0].slice());return r;}
function mk(r,kind){return {ring:r,bb:bbOf(r),kind:kind,km2:km2(r),key:r.map(function(c){return c[0].toFixed(3)+','+c[1].toFixed(3);}).join(';')};}
function screenArea(){var c=map.getContainer(),w=c.clientWidth,h=c.clientHeight;return mk(closeRing([[0,0],[w,0],[w,h],[0,h]].map(function(p){var l=map.unproject(p);return [+l.lng.toFixed(5),+l.lat.toFixed(5)];})),'screen');}
/* ---------- labels ---------- */
var OBS='Observe and identify only, specimen removal prohibited.';
var TAGS={np:['🛡','National park / conservation',''],sf:['🛡','State forest',''],res:['🛡','Reserve',''],priv:['🏠','Private land',' Landholder\'s permission needed.'],lease:['📄','Leased land',' Leaseholder\'s permission needed.'],mten:['📄','Mining tenure held by others',' Leaseholder\'s (holder\'s) permission needed.']};
function tag(kind,name){var t=TAGS[kind];return '<div class="gf-protect ar-tl'+(kind==='priv'?' gf-private':kind==='lease'||kind==='mten'?' gf-lease':'')+'" role="note" data-nodismiss="1">'+t[0]+' <b>'+esc(name||t[1])+'</b>: '+OBS+t[2]+'</div>';}
function legalKinds(legal){var out=[];(legal||[]).forEach(function(l){if(/national park|conservation/i.test(l))out.push('np');else if(/state forest/i.test(l))out.push('sf');else if(/reserve/i.test(l))out.push('res');else if(/private|freehold/i.test(l))out.push('priv');else if(/mining tenure/i.test(l))out.push('mten');else if(/lease/i.test(l))out.push('lease');});return out;}
function legalHtml(legal){var k=legalKinds(legal);return k.length?k.map(function(x){return tag(x);}).join(''):'<div class="ar-unk">Tenure: '+esc((legal&&legal.length?legal:['Unknown']).join(', '))+'. Check the land manager before going in.</div>';}
function bandHtml(b){return '<span class="ar-band ar-b-'+b.toLowerCase()+'">'+b+'</span>';}
function stale(t){return '<span class="gf-stale">⚠ '+t+'</span>';}
function off(t){return '<div class="ar-off">'+stale('offline: not cached'+(t?'. '+t:''))+'</div>';}
/* ---------- capped lists ---------- */
function list(id,arr,fn,tagN){var n=shown[id]||ROWS,h='<'+(tagN||'ul')+' class="ar-list" data-list="'+id+'">'+arr.slice(0,n).map(fn).join('');
  if(arr.length>n)h+='<li class="ar-more-w"><button type="button" class="ar-more" data-more="'+id+'">Show '+Math.min(ROWS*2,arr.length-n)+' more ('+(arr.length-n)+' not shown)</button></li>';return h+'</'+(tagN||'ul')+'>';}
/* ---------- section 1 ---------- */
function hsRow(r){var R=last,adj=R.adjBy&&R.adjBy[r.id];return '<li class="ar-rec ar-hs"><button type="button" class="ar-fly" data-fly="'+esc(r.id)+'" aria-label="Fly to '+esc(r.name||r.id)+'"><span class="ar-rk">'+(adj&&R.useAdj?adj.rank:r.rank)+'</span><span class="ar-hn"><b>'+esc(r.name||r.id)+'</b> <small>'+esc(r.id)+'</small><br>'+esc(r.material)+' · '+(r.kind==='hotspot'?'score '+esc(r.score):'similarity '+esc(r.similarity))+' '+bandHtml(r.band)+
  (adj&&R.useAdj?'<br><small class="ar-adj">With your finds (this panel only): '+adj.score+(adj.n?' from '+adj.n+' same-material find'+(adj.n===1?'':'s')+' within 2 km':' (no matching finds)')+'</small>':'')+'</span></button>'+
  '<div class="ar-acts"><button type="button" class="rt-here ar-act" data-cell="'+esc(r.id)+'">Route to</button><button type="button" class="ar-act" data-why="'+esc(r.id)+'">Why this rank</button>'+(r.gold?'<button type="button" class="ar-act" data-grid="'+r.c.join(',')+'">Lay detector grid here</button>':'')+'</div>'+
  legalHtml(r.legal)+src([r.kind])+'</li>';}
function secHot(){var R=last,h='',hot=R.hot;
  if(R.useAdj&&R.adj){var by={};R.hot.forEach(function(r){by[r.id]=r;});hot=R.adj.map(function(a){return by[a.id];});}
  if(!R.hot.length&&!R.unworked.length)h+='<p class="ar-none">No model cells inside this area. The model has 100 cells in the Sunshine Coast hinterland, Gympie and Mary Valley views; it has not been run at Stanthorpe yet.</p>';
  if(R.hot.length)h+=list('hot',hot,hsRow,'ol');else if(R.unworked.length)h+='<p class="ar-none">No ranked hotspots inside this area.</p>';
  if(R.unworked.length)h+='<label class="ar-tick"><input type="checkbox" data-tick="unworked"'+(inclUnworked?' checked':'')+'> Also list unworked ground ('+R.unworked.length+')</label>'+(inclUnworked?list('unw',R.unworked,hsRow,'ol'):'');
  h+='<label class="ar-tick"><input type="checkbox" data-tick="optin"'+(optIn()?' checked':'')+'> Let my finds adjust these scores (this panel only; off by default; never changes the map or the probability surfaces)</label>';
  return h+'<p class="ar-note">Model-inferred leads, not recorded finds. Avoid zones never change these ranks'+(R.useAdj?'. Ranks above include your finds because you ticked the box; the base score is shown first.':', and neither does your find log unless you tick the box.')+'</p>';}
/* ---------- MinOcc ---------- */
function occRow(o){return '<li class="ar-rec"><b>'+esc(o.name||'Unnamed occurrence')+'</b> · '+esc(o.main||'')+'<br><small>'+esc(o.all.join(', '))+(o.status?' · '+esc(o.status):'')+(o.extent?' · workings '+esc(o.extent):'')+(o.acc?' · located ±'+esc(o.acc)+' m':'')+'</small>'+src([/Stanthorpe|fetched/i.test(o.src)?'region_minocc':'minocc_local'])+'</li>';}
function secOcc(){var L=last.occ,h='<p class="ar-note">'+stale('Stale source: the newest GSQ MinOcc record update is '+MINOCC_NEWEST+' (statewide, checked 16 Dec 2026). Records are not current; check the ground.')+'</p>';
  if(!L.length)return h+'<p class="ar-none">No GSQ MinOcc records inside this area (bundled copy).</p>'+src(['minocc_local']);var by={};L.forEach(function(o){by[o.main]=(by[o.main]||0)+1;});
  return h+'<p>'+L.length+' record'+(L.length===1?'':'s')+': '+Object.keys(by).sort(function(a,b){return by[b]-by[a];}).map(function(k){return esc(k||'unspecified')+' '+by[k];}).join(' · ')+'</p>'+list('occ',L,occRow);}
/* ---------- mines ---------- */
function ampRow(m){return '<li class="ar-rec"><b>'+esc(m.type||'Opening')+'</b> '+esc(m.id||'')+' · <span class="'+(m.collapse==='Open/Exposed'?'ar-warn':'')+'">'+esc(m.collapse||'collapse status not recorded')+'</span>'+(m.rem?' · '+esc(m.rem):'')+(m.commodity?' · '+esc(m.commodity):'')+'<button type="button" class="ar-flyp" data-c="'+m.c.join(',')+'">Map</button>'+src(['amp_b'])+'</li>';}
function lidRow(m){return '<li class="ar-rec"><b>LiDAR hollow</b>: candidate, not confirmed · surface hollow '+esc(m.depth)+' m deep, '+esc(m.area)+' m² (not shaft depth)<button type="button" class="ar-flyp" data-c="'+m.c.join(',')+'">Map</button>'+src(['lidar'])+'</li>';}
function secMines(){var M=last.mines,h='',open=M.amp.filter(function(m){return m.collapse==='Open/Exposed';}).length;
  if(!M.cover)h+='<p class="ar-none">Outside the bundled Abandoned Mines coverage (focus square and Stanthorpe), so none can be listed here.</p>';
  if(M.amp.length){var by={};M.amp.forEach(function(m){var k=m.collapse||'not recorded';by[k]=(by[k]||0)+1;});h+='<p>'+M.amp.length+' recorded opening'+(M.amp.length===1?'':'s')+': '+Object.keys(by).map(function(k){return esc(k)+' '+by[k];}).join(' · ')+(open?'. <b class="ar-warn">'+open+' open or exposed: keep well back, never enter.</b>':'')+'</p>'+list('amp',M.amp,ampRow);}
  else if(M.cover)h+='<p class="ar-none">No recorded abandoned mine openings inside this area.</p>';
  if(M.lid.length)h+='<p>'+M.lid.length+' LiDAR hollow'+(M.lid.length===1?'':'s')+' (candidate, not confirmed):</p>'+list('lid',M.lid,lidRow);
  return h;}
/* ---------- Avoid note ---------- */
function secAvoid(){var a=last.avoid,sh=window.gfAvoid&&gfAvoid.shown();if(!a.n)return '<p class="ar-avn">Contains no Avoid zones.</p>'+src(['avoid_ga','avoid_lu','avoid_amp','avoid_amp_b']);
  return '<div class="gf-avoid ar-avn" role="note" data-nodismiss="1">⛔ Contains '+a.n+' Avoid zone'+(a.n===1?'':'s')+(a.names.length?' ('+esc(a.names.slice(0,4).join('; '))+(a.names.length>4?'; …':'')+')':'')+'. Routing will not enter. Hotspots, geology and every other result here are not hidden or filtered by Avoid.</div>'+
    (sh?'<p class="ar-note">Red and black hatch is on the map.</p>':'<button type="button" class="ar-btn" data-act="avoid">Show the Avoid hatch on the map</button>')+src(a.srcs);}
/* ---------- LiDAR + terrain ---------- */
function secLidar(){var R=last,L=R.lidar,h='';
  if(L.frac==null)h+='<p class="ar-none">LiDAR coverage not assessed here: the area is outside the bundled coverage square (Stanthorpe is outside it).</p>';
  else h+='<p><b>LiDAR capture coverage:</b> '+Math.round(L.frac*100)+'% of the '+(L.sq<L.n?'assessed part of the ':'')+'area ('+L.cov+' of '+L.sq+' sample points inside the State LiDAR project footprints). The footprint file does not record each project\'s resolution, so 1 m is not confirmed per project.</p>'+src(['lidcov']);
  h+='<p>'+(L.win?'Part of this area is inside the Gympie 1 m window where GeoFossick ran its LiDAR hollow detection; '+R.mines.lid.length+' candidate'+(R.mines.lid.length===1?'':'s')+' inside the area (candidate, not confirmed).':'No LiDAR hollow detection has been run here (only the Gympie 1 m window so far).')+'</p>'+(L.win?src(['lidar']):'');
  var t=R.terrain;
  if(t===undefined)h+='<p class="ar-load">Terrain: reading DEM tiles off the main thread…</p>';
  else if(t==='big')h+='<p class="ar-none">Terrain is missing because this area is '+Math.round(R.area.km2)+' km²: slope and elevation are only worked out for areas under '+MAX_ONLINE_KM2+' km². Zoom in.</p>';
  else if(!t||!t.e||t.miss>t.n/2)h+=off('Terrain DEM tiles for this area are not on the phone. Download an area pack from Packs.');
  else h+='<p><b>Terrain ('+(t.res==='1m'?esc(t.label)+', 1 m class, read from the phone':'Terrarium DEM, about '+Math.round(t.mpp)+' m per pixel, not LiDAR. '+stale('30 m fallback: '+esc(t.why)))+'):</b> elevation '+Math.round(t.e.min)+' to '+Math.round(t.e.max)+' m (median '+Math.round(t.e.med)+' m)'+(t.s?'; slope median '+r1(t.s.med)+'°, 90th percentile '+r1(t.s.p90)+'°, '+Math.round(t.steep*100)+'% steeper than 20°':'')+'. '+t.n+' sample points'+(t.miss?', '+t.miss+' missing':'')+'.</p>'+src([t.res==='1m'?'lidar':'dem']);
  var c=R.cellT;if(c.s)h+='<p><b>At the model cells:</b> slope '+r1(c.s.min)+' to '+r1(c.s.max)+'°, elevation '+(c.e?Math.round(c.e.min)+' to '+Math.round(c.e.max)+' m':'n/a')+' ('+c.n+' cells).</p>'+src(['ground_ref']);
  return h;}
/* ---------- finds ---------- */
function findRow(f){var dt=f.ts?new Date(f.ts).toISOString().slice(0,10):'';return '<li class="ar-rec"><b>'+esc(f.mat||'Find')+'</b>'+(f.cmp?' <span class="ar-cmp">same material as a record here</span>':'')+'<br><small>'+(f.d===0?'inside the area':r1(f.d)+' km outside')+(dt?' · '+dt:'')+'</small><button type="button" class="ar-flyp" data-c="'+f.c.join(',')+'">Map</button>'+src(['own_finds'],{date:dt})+'</li>';}
function secFinds(){var F=last.finds;if(F===null)return '<p class="ar-none">Your find log could not be read on this phone.</p>';
  if(!F.length)return '<p class="ar-none">No finds in your log inside the area or within '+NEAR_KM+' km.</p>';
  return list('finds',F,findRow)+'<p class="ar-note">'+(last.useAdj?'You ticked "Let my finds adjust these scores": they change only the extra score in section 1 of this panel.':'Shown for comparison only. Your finds never feed the hotspot scores or probability surfaces.')+'</p>';}
/* ---------- online (POST so the service worker never answers with another area's cached query) ---------- */
function aq(path,params){var ac=new AbortController(),t=setTimeout(function(){ac.abort();},20000),body=new URLSearchParams(),o=Object.assign({f:'json',where:'1=1',returnGeometry:'false'},params);Object.keys(o).forEach(function(k){body.append(k,o[k]);});
  return fetch(QG+path+'/query',{method:'POST',body:body,signal:ac.signal}).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(j){clearTimeout(t);if(j.error)throw new Error(j.error.message||'service error');return j;},function(e){clearTimeout(t);throw e;});}
function geomP(A){return {geometry:JSON.stringify({rings:[A.ring],spatialReference:{wkid:4326}}),geometryType:'esriGeometryPolygon',inSR:'4326',spatialRel:'esriSpatialRelIntersects'};}
function grp(A,f){return Object.assign(geomP(A),{groupByFieldsForStatistics:f,outStatistics:JSON.stringify([{statisticType:'count',onStatisticField:'objectid',outStatisticFieldName:'n'}])});}
function rows(j){return (j.features||[]).map(function(f){return f.attributes;});}
function online(A,small){var P={},big=Promise.resolve('big');
  P.geo=!small?big:aq('GeoscientificInformation/GeologyDetailed/MapServer/15',grp(A,'ru_name,map_symbol,dom_rock,rock_type,age,lith_summ')).then(function(j){return rows(j).sort(function(a,b){return b.n-a.n;});});
  P.struct=!small?big:Promise.all([[4,'Faults and shear zones'],[6,'Dykes, veins and sills'],[3,'Geological boundaries (contacts)']].map(function(l){return aq('GeoscientificInformation/GeologyDetailed/MapServer/'+l[0],grp(A,'type,id_desc')).then(function(j){return {t:l[1],r:rows(j).sort(function(a,b){return b.n-a.n;})};});}));
  P.hydro=!small?big:aq('InlandWaters/WaterCoursesAndBodies/MapServer/33',grp(A,'name,stream_order,perenniality')).then(function(j){return hydroSum(rows(j));});
  P.parks=aq('Environment/ParksTerrestrialProtectedAreas/MapServer/10',Object.assign(geomP(A),{outFields:'estatename,esttype'})).then(function(j){var s={};rows(j).forEach(function(a){s[a.estatename]=a.esttype;});return Object.keys(s).sort().map(function(k){return {n:k,t:s[k]};});});
  P.mten=Promise.all([[120,'Mining lease','ML'],[100,'Mining claim','MC'],[80,'Mineral development licence','MDL'],[40,'Exploration permit (minerals)','EPM']].map(function(l){return aq('Economy/CurrentQldResourceAuthorities/MapServer/'+l[0],Object.assign(geomP(A),{outFields:'displayname,permitstatus',resultRecordCount:'60'})).then(function(j){return {t:l[1],k:l[2],r:rows(j).map(function(a){return (a.displayname||'')+(a.permitstatus?' ('+a.permitstatus+')':'');})};});}));
  P.dcdb=A.km2<=MAX_DCDB_KM2?aq('PlanningCadastre/LandParcelPropertyFramework/MapServer/13',grp(A,'tenure')).then(function(j){return rows(j).sort(function(a,b){return b.n-a.n;});}):big;
  return P;}
function hydroSum(L){var named={},un={},segs=0;L.forEach(function(a){segs+=a.n;var o=a.stream_order,p=a.perenniality||'not recorded';if(a.name){var x=named[a.name]=named[a.name]||{max:null,per:{},n:0};x.n+=a.n;if(o!=null&&(x.max==null||o>x.max))x.max=o;x.per[p]=(x.per[p]||0)+a.n;}else{var k=(o==null?'?':o);un[k]=un[k]||{};un[k][p]=(un[k][p]||0)+a.n;}});
  return {segs:segs,named:Object.keys(named).map(function(k){var x=named[k];return {n:k,max:x.max,per:Object.keys(x.per).sort(function(a,b){return x.per[b]-x.per[a];})};}).sort(function(a,b){return (b.max||0)-(a.max||0)||a.n.localeCompare(b.n);}),unnamed:un};}
function when(k){var s=last.on[k];return s&&s.at?{at:new Date(s.at)}:{};}
function cachedNote(k){var s=last.on[k];return s&&s.cached?'<p class="ar-note">'+stale('Saved copy from '+dm(s.at)+' (offline now). It may be out of date.')+'</p>':'';}
function st(k){var s=last.on[k];return !s?'load':s.v==='big'?'big':s.err?'err':'ok';}
function errP(k){var s=last.on[k];return '<p class="ar-none">'+(s.off?stale('offline: not cached'):'Could not reach the service ('+esc(s.err)+'). Tap Search again to retry.')+'</p>';}
function bigP(what,lim){return '<p class="ar-none ar-big">'+esc(what)+' is missing because this area is '+Math.round(last.area.km2)+' km², over the '+lim.toLocaleString('en-AU')+' km² limit for that query (it keeps the phone and the State service responsive). Zoom in or draw a smaller area.</p>';}
/* ---------- geology ---------- */
function unitRow(u){return '<li class="ar-rec"><b>'+esc(u.ru_name)+'</b> ('+esc(u.map_symbol)+')<br><small>'+esc(u.age||'age not given')+' · '+esc(u.dom_rock||u.rock_type||'')+'</small><br>'+esc(u.lith_summ||'')+src(['geology'],when('geo'))+'</li>';}
function cellUnits(){var seen={};last.hot.concat(last.unworked).forEach(function(r){var g=r.geology;if(g&&g.ru_name&&!seen[g.ru_name])seen[g.ru_name]=g;});return Object.keys(seen).map(function(k){return seen[k];});}
function secGeo(){var h='',s=st('geo'),units=[];
  if(s==='big')h+=bigP('The full GSQ unit list',MAX_ONLINE_KM2);
  else if(s==='load')h+='<p class="ar-load">Loading GSQ 1:100k units…</p>';
  else if(s==='ok'){units=last.on.geo.v;h+=cachedNote('geo')+(units.length?list('geo',units,unitRow):'<p class="ar-none">No mapped GSQ surface units returned for this area.</p>');}
  else h+=errP('geo');
  if(s!=='ok'){var G=cellUnits();if(G.length){h+='<p><b>From the bundled model cells inside the area</b> (sampled at '+last.hot.concat(last.unworked).length+' cells, not the full map):</p><ul class="ar-list">'+G.map(function(g){return '<li class="ar-rec"><b>'+esc(g.ru_name)+'</b> ('+esc(g.map_symbol)+')<br><small>'+esc(g.age||'')+' · '+esc(g.dom_rock||'')+'</small><br>'+esc(g.lith_summ||'')+src(['geology','ground_ref'])+'</li>';}).join('')+'</ul>';units=G;}}
  var ss=st('struct');h+='<h4>Structure and contacts</h4>';
  if(ss==='big')h+=bigP('Structure (faults, veins, contacts)',MAX_ONLINE_KM2);else if(ss==='load')h+='<p class="ar-load">Loading…</p>';
  else if(ss==='ok')h+=cachedNote('struct')+last.on.struct.v.map(function(g){var n=g.r.reduce(function(a,b){return a+b.n;},0);return '<div class="ar-rec"><b>'+esc(g.t)+'</b>: '+(n?n+' mapped line'+(n===1?'':'s')+' ('+g.r.map(function(a){return esc(a.id_desc||a.type)+' '+a.n;}).join(', ')+')':'none mapped')+src(['geology'],when('struct'))+'</div>';}).join('');
  else h+=errP('struct');
  var rocks=[];units.forEach(function(u){if(u.dom_rock&&rocks.indexOf(u.dom_rock)<0)rocks.push(u.dom_rock);});
  if(rocks.length&&LITH)h+='<h4>Minerals these rocks suggest</h4><p class="ar-note">'+esc(LITH.basis_note||'Inferred from rock type.')+'</p>'+rocks.map(function(k){var e=(LITH.entries||{})[k];if(!e)return '<div class="ar-rec"><b>'+esc(k)+'</b>: no entry in the lithology table.'+src(['geology'])+'</div>';
    return '<div class="ar-rec"><b>'+esc(k)+'</b> <small>'+esc(e.description||'')+'</small><br>Typical: '+esc((e.typical_minerals||[]).join(', '))+(e.fossicking_minerals?'<br>Fossicking interest: '+esc(e.fossicking_minerals):'')+src(['lithmin'])+'</div>';}).join('');
  return h;}
/* ---------- creeks ---------- */
function hydRow(w){return '<li class="ar-rec"><b>'+esc(w.n)+'</b> · '+(w.max!=null?'stream order up to '+w.max:'order not recorded')+' · '+esc(w.per.join(' / ').toLowerCase())+src(['streams'],when('hydro'))+'</li>';}
function secHydro(){var h='<p class="ar-nodf"><b>No depth or flow data.</b> The State watercourse layer records stream order and whether a creek is perennial, intermittent or ephemeral. It has no water depth and no flow rate, so none are shown.</p>',s=st('hydro');
  if(s==='big')h+=bigP('The watercourse list',MAX_ONLINE_KM2);
  else if(s==='load')h+='<p class="ar-load">Loading QLD watercourses…</p>';
  else if(s==='ok'){var W=last.on.hydro.v;h+=cachedNote('hydro')+'<p>'+W.segs+' watercourse line segment'+(W.segs===1?'':'s')+', '+W.named.length+' named.</p>'+(W.named.length?list('hyd',W.named,hydRow):'');
    var U=W.unnamed,uk=Object.keys(U);if(uk.length)h+='<p class="ar-note">Unnamed lines by order: '+uk.sort().map(function(k){return 'order '+esc(k)+': '+Object.keys(U[k]).map(function(p){return U[k][p]+' '+esc(p.toLowerCase());}).join(', ');}).join(' · ')+'</p>';}
  else h+=errP('hydro');
  if(s!=='ok'){var cs=last.hot.filter(function(r){return r.hydro;});if(cs.length)h+='<p><b>At the model cells:</b></p><ul class="ar-list">'+cs.map(function(r){var y=r.hydro;return '<li class="ar-rec">'+esc(y.stream||'unnamed watercourse')+' · order '+esc(y.order)+' · '+esc(String(y.perenniality||'').toLowerCase())+src(['streams','ground_ref'])+'</li>';}).join('')+'</ul>';}
  return h;}
/* ---------- tenure ---------- */
var EST={NP:'National park',CP:'Conservation park',RR:'Resources reserve',SF:'State forest',TR:'Timber reserve',FR:'Forest reserve'};
var KN={np:'National park / conservation',sf:'State forest',res:'Reserve',priv:'Private land',lease:'Leased land',mten:'Mining tenure held by others'};
function cellKinds(){var k={};last.hot.concat(last.unworked).forEach(function(r){legalKinds(r.legal).forEach(function(x){k[x]=(k[x]||0)+1;});});return k;}
function secTenure(){var h='',ps=st('parks'),kinds=cellKinds();
  if(ps==='load')h+='<p class="ar-load">Loading QPWS protected areas…</p>';
  else if(ps==='ok'){var P=last.on.parks.v;h+=cachedNote('parks');if(P.length)h+='<div class="ar-sub"><span class="ar-sw-np" aria-hidden="true"></span> <b>'+P.length+' protected area'+(P.length===1?'':'s')+' or State forest'+(P.length===1?'':'s')+' (drawn amber, never green)</b></div>'+P.map(function(p){var k=/^NP/.test(p.t)||p.t==='CP'?'np':/SF|TR|FR/.test(p.t)?'sf':'res';return '<div class="ar-rec">'+tag(k,p.n+' ('+(EST[p.t]||p.t||'protected area')+')')+src(['parks'],when('parks'))+'</div>';}).join('');else h+='<div class="ar-rec">No QPWS protected areas or State forests in this area.'+src(['parks'],when('parks'))+'</div>';}
  else h+=errP('parks');
  var ds=st('dcdb');
  if(ds==='big')h+=bigP('Parcel tenure (private land, leases, reserves)',MAX_DCDB_KM2);
  else if(ds==='load')h+='<p class="ar-load">Loading parcel tenure…</p>';
  else if(ds==='ok'){var T=last.on.dcdb.v,g=function(re){return T.filter(function(a){return re.test(a.tenure||'');}).reduce(function(s,a){return s+a.n;},0);},fh=g(/^Freehold/),ll=g(/Lease/),rs=g(/Reserve|National Park|State Forest|Timber|Forest/);
    h+=cachedNote('dcdb')+'<div class="ar-rec">Parcels by tenure: '+T.map(function(a){return esc(a.tenure||'not recorded')+' '+a.n;}).join(' · ')+(fh?tag('priv',fh+' freehold parcel'+(fh===1?'':'s')):'')+(ll?tag('lease',ll+' leased parcel'+(ll===1?'':'s')):'')+(rs?tag('res',rs+' reserve or State-managed parcel'+(rs===1?'':'s')):'')+src(['dcdb_tenure'],when('dcdb'))+'</div>';}
  else h+=errP('dcdb');
  var ms=st('mten');
  if(ms==='load')h+='<p class="ar-load">Loading mining tenure…</p>';
  else if(ms==='ok'){var M=last.on.mten.v,n=M.reduce(function(a,b){return a+b.r.length;},0);h+=cachedNote('mten')+(n?M.filter(function(m){return m.r.length;}).map(function(m){return '<div class="ar-rec">'+(m.k==='ML'||m.k==='MC'?tag('mten',m.t+': '+m.r.length):'<b>'+esc(m.t)+'</b>: '+m.r.length+' ')+'<small>'+esc(m.r.slice(0,8).join(', '))+(m.r.length>8?', …':'')+'</small>'+src(['tenure'],when('mten'))+'</div>';}).join(''):'<div class="ar-rec">No current mining tenure in this area.'+src(['tenure'],when('mten'))+'</div>');}
  else h+=errP('mten');
  if(Object.keys(kinds).length)h+='<div class="ar-rec"><b>Tenure at the model cells inside the area</b> (bundled):'+Object.keys(kinds).map(function(k){return tag(k,KN[k]+': '+kinds[k]+' cell'+(kinds[k]===1?'':'s'));}).join('')+src(['hotspot'])+'</div>';
  return h+'<p class="ar-note">A mapped spot is not permission to enter. Queensland fossicking licence required; hand tools only.</p>';}
/* ---------- verdict + headings ---------- */
function verdict(){var R=last,b=R.hot[0],g=st('geo')==='ok'&&R.on.geo.v.length?R.on.geo.v[0]:cellUnits()[0],k=cellKinds(),ten=[];
  if(st('parks')==='ok'&&R.on.parks.v.length)ten.push(R.on.parks.v.length+' park/forest');Object.keys(k).forEach(function(x){var n=KN[x].toLowerCase();if(ten.indexOf(n)<0)ten.push(n);});
  return (R.hot.length?R.hot.length+' hotspot'+(R.hot.length===1?'':'s')+', best '+b.score+' '+b.material+' ('+b.band+')':'No model hotspots')+' · rock: '+(g?(g.ru_name+(g.dom_rock?', '+g.dom_rock.toLowerCase():'')):'not loaded')+' · '+R.avoid.n+' Avoid zone'+(R.avoid.n===1?'':'s')+' (routing only)'+' · tenure: '+(ten.length?ten.join(', '):st('parks')==='load'?'loading':'none recorded');}
function liveAsOf(k){var s=last.on[k];if(!s)return navigator.onLine?'loading':stale('offline');if(s.v==='big')return 'not run: area too big';if(s.cached)return stale('saved '+dm(s.at));if(s.err)return s.off?stale('offline: not cached'):'error';return 'live '+hm(s.at);}
var SECS=[['hot','1','Predicted hotspots',secHot,function(){return 'model run 2026-12-11';},function(){return last.hot.length;}],
  ['geo','2','Geology',secGeo,function(){return 'GSQ '+liveAsOf('geo');}],
  ['occ','3a','Mineral occurrences (MinOcc)',secOcc,function(){return stale('GSQ newest update '+MINOCC_NEWEST+', stale');},function(){return last.occ.length;}],
  ['hyd','3b','Creeks (no depth or flow data)',secHydro,function(){return liveAsOf('hydro');}],
  ['ten','3c','Tenure and Avoid',function(){return secAvoid()+secTenure();},function(){return 'Avoid bundle 2026-12-12 · tenure '+liveAsOf('parks');}],
  ['mines','3d','Abandoned mines and shafts',secMines,function(){return 'AMP bundle 2026-12-11';},function(){return last.mines.amp.length+last.mines.lid.length;}],
  ['lid','3e','LiDAR and terrain',secLidar,function(){return 'LiDAR 2015, footprints 2026-12-11';}],
  ['finds','3f','Your finds nearby',secFinds,function(){return 'your log on this phone';},function(){return last.finds?last.finds.length:null;}]];
function head(s){var c=s[5]?s[5]():null;return '<span class="ar-no">'+s[1]+'</span><span class="ar-st">'+esc(s[2])+(c!=null?' <span class="ar-ct">('+c+')</span>':'')+'<small class="ar-asof">Data as of: '+s[4]()+'</small></span>';}
/* sections are drawn only when opened; on data updates only the open ones redraw */
function renderSec(d){var s=SECS.find(function(x){return x[0]===d.dataset.sec;});d.querySelector('summary').innerHTML=head(s);var b=d.querySelector('.ar-sb');if(d.open){b.innerHTML=s[3]();b.dataset.drawn='1';}else{b.innerHTML='';b.dataset.drawn='';}}
var openSecs={hot:true};
var DIRTY_BY={geo:['geo'],struct:['geo'],hydro:['hyd'],parks:['ten'],mten:['ten'],dcdb:['ten']};
function renderNow(){if(!panel||!last)return false;var R=last,A=R.area,body=panel.querySelector('.ar-body');
  if(!body.querySelector('.ar-verdict')){body.innerHTML='<div class="ar-verdict" role="status"></div><div class="ar-sum"></div>'+SECS.map(function(s){return (s[0]==='occ'?'<h3 class="ar-h3">3 Associated information</h3>':'')+'<details class="ar-sec" data-sec="'+s[0]+'"'+(openSecs[s[0]]?' open':'')+'><summary></summary><div class="ar-sb"></div></details>';}).join('');
    body.querySelectorAll('details.ar-sec').forEach(function(d){d.addEventListener('toggle',function(){openSecs[d.dataset.sec]=d.open;renderSec(d);});});}
  body.querySelector('.ar-verdict').textContent=verdict();
  body.querySelector('.ar-sum').innerHTML=(A.kind==='drawn'?'Drawn area ('+(A.ring.length-1)+' corners)':'Map on screen')+' · '+(A.km2<10?r1(A.km2):Math.round(A.km2))+' km² · '+(navigator.onLine?'online':stale('offline: bundled and saved data only'))+(flatNote?' · '+esc(flatNote):'')+(window.__areaWorker?' · worked out off the main thread':'');
  body.querySelectorAll('details.ar-sec').forEach(function(d){d.querySelector('summary').innerHTML=head(SECS.find(function(x){return x[0]===d.dataset.sec;}));});window.__areaRendered=(window.__areaRendered||0)+1;return true;}
/* item 8: data updates are coalesced into one animation frame, and at most one open section body is rebuilt per frame,
   so the map keeps drawing while results arrive */
var DIRTY={},rafId=0,flushWait=[];
function render(which){if(!panel||!last)return;var ids=(!which||which==='all')?SECS.map(function(s){return s[0];}):which;ids.forEach(function(k){DIRTY[k]=1;});DIRTY._top=1;if(!rafId)rafId=requestAnimationFrame(flush);}
function flush(){rafId=0;if(!panel||!last){DIRTY={};return doneFlush();}
  if(DIRTY._top||!panel.querySelector('.ar-verdict')){delete DIRTY._top;renderNow();}
  var ids=Object.keys(DIRTY),busy=false;
  for(var i=0;i<ids.length;i++){var d=panel.querySelector('details.ar-sec[data-sec="'+ids[i]+'"]');delete DIRTY[ids[i]];if(!d)continue;
    if(d.open){var t0=performance.now();renderSec(d);if(performance.now()-t0>4){busy=true;break;}}else{var b=d.querySelector('.ar-sb');b.innerHTML='';b.dataset.drawn='';}}
  if(Object.keys(DIRTY).length){rafId=requestAnimationFrame(flush);return;}doneFlush();}
function doneFlush(){var w=flushWait;flushWait=[];w.forEach(function(f){f();});}
function flushed(){return (rafId||Object.keys(DIRTY).length)?new Promise(function(ok){flushWait.push(ok);}):Promise.resolve();}
function ensurePanel(){if(panel)return panel;panel=document.createElement('div');panel.id='area-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Search this area results');panel.hidden=true;
  panel.innerHTML='<div class="ar-head"><b>Search this area</b><button type="button" class="ar-x" aria-label="Close">×</button></div><div class="ar-seg" role="group" aria-label="Area to search"><button type="button" data-mode="screen" aria-pressed="true">On screen</button><button type="button" data-mode="draw" aria-pressed="false">Draw area</button></div><div class="ar-body"></div>';
  document.body.appendChild(panel);
  panel.addEventListener('click',function(e){var t=e.target.closest('button,input');if(!t||!panel.contains(t))return;
    if(t.classList.contains('ar-x'))return close();
    if(t.classList.contains('rt-here')){close();return;} /* route.js handles .rt-here on document: adds the cell and starts from GPS */
    if(t.dataset.mode==='screen')return gfArea.search();
    if(t.dataset.mode==='draw')return startDraw();
    if(t.dataset.why){var cid=t.dataset.why;if(window.gfExplain){close();gfExplain.open(cid,t);}return;}
    if(t.dataset.grid){var c=t.dataset.grid.split(',').map(Number);close();if(window.gfHubs&&gfHubs.layGridAt)gfHubs.layGridAt(c);return;}
    if(t.dataset.fly){var r=last&&last.hot.concat(last.unworked).find(function(x){return x.id===t.dataset.fly;});if(r)fly(r.c,15);return;}
    if(t.dataset.c){fly(t.dataset.c.split(',').map(Number),16);return;}
    if(t.dataset.more){shown[t.dataset.more]=(shown[t.dataset.more]||ROWS)+ROWS*2;var d=t.closest('details.ar-sec');if(d)renderSec(d);return;}
    if(t.dataset.act==='avoid'){var i=document.querySelector('.row[data-ov=avoid] input[type=checkbox]');if(i&&!i.checked){i.checked=true;i.dispatchEvent(new Event('change'));}else if(window.gfAvoid)gfAvoid.show(true);setTimeout(render,600);return;}
    if(t.dataset.tick==='unworked'){inclUnworked=t.checked;render();return;}
    if(t.dataset.tick==='optin'){try{localStorage.setItem(OPTIN_K,t.checked?'1':'0');}catch(_){}rerunFinds();return;}});
  return panel;}
function setSeg(kind){if(!panel)return;panel.querySelectorAll('.ar-seg button').forEach(function(b){var on=b.dataset.mode===kind;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});}
function fly(c,z){var pad=isPhone()&&panel&&!panel.hidden?{top:40,bottom:Math.round(panel.getBoundingClientRect().height)+20,left:20,right:60}:{top:40,bottom:40,left:20,right:isPhone()?60:420};map.flyTo({center:c,zoom:Math.max(map.getZoom(),z),padding:pad,duration:1200});}
function outline(A){var g={type:'FeatureCollection',features:A?[{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[A.ring]}}]:[]};
  if(!map.getSource('ar-area')){map.addSource('ar-area',{type:'geojson',data:g});map.addLayer({id:'ar-area-line',type:'line',source:'ar-area',paint:{'line-color':'#2B2015','line-width':2.5,'line-dasharray':[3,2]}});}else map.getSource('ar-area').setData(g);}
function open(){ensurePanel();panel.hidden=false;document.body.classList.add('area-open');}
function close(){endDraw();if(panel)panel.hidden=true;document.body.classList.remove('area-open');if(map.getSource('ar-area'))outline(null);}
/* ---------- finds (read on the main thread from IndexedDB; maths in the worker) ---------- */
function readFinds(){return (window.gfPersonal?Promise.resolve():script('personal.js?v='+V)).then(function(){return gfPersonal.all('finds');}).then(function(L){return (L||[]).filter(function(f){return f&&f.lat!=null&&f.lon!=null;}).map(function(f){return {id:f.find_id,mat:f.material||'',ts:f.ts,lon:+f.lon,lat:+f.lat};});});}
function rerunFinds(){var R=last;if(!R)return;readFinds().then(function(F){return core('compute',R.area,{finds:F,optIn:optIn(),nearKm:NEAR_KM});}).then(function(c){if(R!==last)return;R.finds=c.finds;R.adj=c.adj;R.useAdj=!!c.adj;R.adjBy={};(c.adj||[]).forEach(function(a){R.adjBy[a.id]=a;});render();},function(){if(R!==last)return;R.finds=null;render();});}
/* ---------- the search ---------- */
function flatten(){return new Promise(function(ok){if(map.getPitch()<=1){ok('');return;}var p=Math.round(map.getPitch());map.once('moveend',function(){ok('map was tilted '+p+'°, flattened before searching so the rectangle is exact');});map.easeTo({pitch:0,duration:400});});}
function search(A){ensurePanel();open();var my=++seq;panel.querySelector('.ar-body').innerHTML='<p class="ar-load">Rating this area…</p>';setSeg(A&&A.kind==='drawn'?'draw':'screen');
  var pre=A?Promise.resolve(''):flatten();
  return pre.then(function(note){if(my!==seq)return;flatNote=note;if(!A)A=screenArea();shown={};
    return Promise.all([readFinds().catch(function(){return null;}),lith().catch(function(){return null;})]).then(function(x){var F=x[0];
      return core('compute',A,{finds:F||[],optIn:optIn(),nearKm:NEAR_KM}).then(function(c){if(my!==seq)return;
        last={area:A,at:Date.now(),hot:c.hot,unworked:c.unworked,occ:c.occ,mines:c.mines,avoid:c.avoid,lidar:c.lidar,cellT:c.cellT,finds:F===null?null:c.finds,adj:c.adj,useAdj:!!c.adj,adjBy:{},terrain:A.km2>MAX_ONLINE_KM2?'big':undefined,on:{}};
        (c.adj||[]).forEach(function(a){last.adjBy[a.id]=a;});var R=last;window.gfArea.last=R;outline(A);render('all');
        var tp=R.terrain===undefined?core('terrain',A,window.GF_DEM_1M||null).then(function(t){if(R!==last)return;R.terrain=t;render(['lid']);},function(){if(R!==last)return;R.terrain=null;render(['lid']);}):Promise.resolve();
        var keys=['geo','struct','hydro','parks','mten','dcdb'],small=A.km2<=MAX_ONLINE_KM2;
        var op=saveGet(A.key).then(function(saved){if(R!==last)return;
          if(!navigator.onLine){keys.forEach(function(k){if(saved&&saved[k]!==undefined)R.on[k]={v:saved[k],at:saved.at,cached:true};else R.on[k]={err:'offline',off:true};});if(!small){R.on.geo=R.on.struct=R.on.hydro={v:'big'};}if(A.km2>MAX_DCDB_KM2)R.on.dcdb={v:'big'};render();return;}
          var P=online(A,small),got={};
          return Promise.all(keys.map(function(k){return P[k].then(function(v){if(R!==last)return;R.on[k]={v:v,at:Date.now()};if(v!=='big')got[k]=v;},function(e){if(R!==last)return;var c=saved&&saved[k]!==undefined;R.on[k]=c?{v:saved[k],at:saved.at,cached:true}:{err:String(e&&e.name==='AbortError'?'timed out':e&&e.message||e),off:!navigator.onLine};}).then(function(){if(R===last)render(DIRTY_BY[k]);});}))
            .then(function(){if(R!==last||!Object.keys(got).length)return;got.key=A.key;got.at=Date.now();return savePut(got);});});
        return Promise.all([tp,op]).then(flushed).then(function(){if(R===last)window.__areaDone=R.at;return R;});});});
  }).catch(function(e){panel.querySelector('.ar-body').innerHTML='<div class="hb-warn">Could not rate this area ('+esc(e&&e.message||e)+').</div>';});}
/* ---------- draw an area: tap corners, finish, search ---------- */
function eatClick(){return !!draw||Date.now()-eat<600;}
function drawGJ(){var p=draw?draw.pts:[],f=p.map(function(c){return {type:'Feature',properties:{},geometry:{type:'Point',coordinates:c}};});if(p.length>1)f.push({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:p.length>2?p.concat([p[0]]):p}});return {type:'FeatureCollection',features:f};}
function drawPaint(){if(!map.getSource('ar-draw')){map.addSource('ar-draw',{type:'geojson',data:drawGJ()});map.addLayer({id:'ar-draw-l',type:'line',source:'ar-draw',filter:['==','$type','LineString'],paint:{'line-color':'#2B2015','line-width':2.5}});
    map.addLayer({id:'ar-draw-p',type:'circle',source:'ar-draw',filter:['==','$type','Point'],paint:{'circle-radius':7,'circle-color':'#F4EBD3','circle-stroke-color':'#2B2015','circle-stroke-width':2.5}});}else map.getSource('ar-draw').setData(drawGJ());}
function onTap(e){if(!draw)return;eat=Date.now();if(draw.pts.length>=40)return;draw.pts.push([+e.lngLat.lng.toFixed(5),+e.lngLat.lat.toFixed(5)]);drawPaint();drawBar();}
function drawBar(){if(!bar){bar=document.createElement('div');bar.id='ar-drawbar';bar.setAttribute('role','toolbar');document.body.appendChild(bar);
    bar.addEventListener('click',function(e){var b=e.target.closest('button');if(!b||!draw)return;if(b.dataset.d==='undo'){draw.pts.pop();drawPaint();drawBar();}else if(b.dataset.d==='done')finishDraw();else if(b.dataset.d==='cancel'){endDraw();if(last){open();setSeg(last.area.kind==='drawn'?'draw':'screen');}}});}
  var n=draw?draw.pts.length:0;bar.hidden=!draw;bar.innerHTML='<div class="ar-dt"><b>Draw area</b>: tap the map to add corners ('+n+')</div><div class="ar-seg"><button type="button" data-d="undo"'+(n?'':' disabled')+'>Undo</button><button type="button" data-d="done"'+(n>=3?'':' disabled')+'>Finish and search</button><button type="button" data-d="cancel">Cancel</button></div>';}
function startDraw(){if(window.gfRB&&gfRB.active&&gfRB.active())return;draw={pts:[]};if(panel)panel.hidden=true;document.body.classList.remove('area-open');document.body.classList.add('area-drawing');if(typeof closeHot==='function')closeHot();
  if(map.getPitch()>1)map.easeTo({pitch:0,duration:300});if(!window.__arTapBound){window.__arTapBound=true;map.on('click',onTap);}drawPaint();drawBar();window.__areaDrawing=true;}
function endDraw(){draw=null;eat=Date.now();document.body.classList.remove('area-drawing');if(bar)bar.hidden=true;if(map.getSource('ar-draw'))map.getSource('ar-draw').setData({type:'FeatureCollection',features:[]});window.__areaDrawing=false;}
function finishDraw(){if(!draw||draw.pts.length<3)return;var A=mk(closeRing(draw.pts),'drawn');endDraw();return search(A);}
window.gfArea={search:function(){return search();},searchRing:function(r){return search(mk(closeRing(r),'drawn'));},draw:startDraw,finish:finishDraw,close:close,
  active:function(){return !!draw;},eatClick:eatClick,isOpen:function(){return !!panel&&!panel.hidden;},last:null,
  /* base results for checks: hotspots and geology, computed with no reference to Avoid state or the find log */
  snapshot:function(){var R=window.gfArea.last;if(!R)return null;return JSON.stringify({hot:R.hot,unworked:R.unworked,geo:R.on.geo&&R.on.geo.v,struct:R.on.struct&&R.on.struct.v});}};
})();
