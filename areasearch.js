/* GeoFossick "Search this area" (v=20261230a). Lazy-loaded by hubs.js when the map button is tapped.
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
var V='20261230a', QG='https://spatial-gis.information.qld.gov.au/arcgis/rest/services/';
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
  return new Promise(function(ok,no){var id=++wid;WQ[id]={ok:ok,no:no,op:op,a:a,b:b};W.postMessage({id:id,op:op,A:a,opt:b,dem:b,P:a});});}
function mainCore(op,a,b){return (window.gfAreaCore?Promise.resolve():script('areacore.js?v='+V)).then(function(){return gfAreaCore.run({op:op,A:a,opt:b,dem:b,P:a});});}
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
function hsRow(r){var R=last,adj=R.adjBy&&R.adjBy[r.id];return '<li class="ar-rec ar-hs ar-pinrow" data-pin="h:'+esc(r.id)+'"><button type="button" class="ar-fly" data-fly="'+esc(r.id)+'" aria-label="Fly to '+esc(r.name||r.id)+'"><span class="ar-rk">'+(adj&&R.useAdj?adj.rank:r.rank)+'</span><span class="ar-hn"><b>'+esc(r.name||r.id)+'</b> <small>'+esc(r.id)+'</small><br>'+esc(r.material)+' · '+(r.kind==='hotspot'?'score '+esc(r.score):'similarity '+esc(r.similarity))+' '+bandHtml(r.band)+
  (adj&&R.useAdj?'<br><small class="ar-adj">With your finds (this panel only): '+adj.score+(adj.n?' from '+adj.n+' same-material find'+(adj.n===1?'':'s')+' within 2 km':' (no matching finds)')+'</small>':'')+(adj&&R.useAdj&&adj.lava?'<br><small class="ar-adj ar-lavalift" data-lavalift="'+esc(adj.lava.via||'guard')+'">Lava connectivity: '+esc(adj.lava.text)+'</small>':'')+'</span></button>'+
  '<div class="ar-acts"><button type="button" class="rt-here ar-act" data-cell="'+esc(r.id)+'">Route to</button><button type="button" class="ar-act" data-why="'+esc(r.id)+'">Why this rank</button>'+(r.gold?'<button type="button" class="ar-act" data-grid="'+r.c.join(',')+'">Lay detector grid here</button>':'')+'</div>'+
  legalHtml(r.legal)+src([r.kind])+'</li>';}
function hotMatchesMin(r,m){if(!m)return true;
  var hm=(last&&last.hotMinerals&&last.hotMinerals[r.id])||[];
  if(hm.some(function(x){return x.name===m.name;}))return true;
  var mat=String(r.material||'').toLowerCase(),nl=m.name.toLowerCase();
  if(mat.indexOf(nl)>=0||nl.indexOf(mat)>=0)return true;
  if(m.map_type&&mat.indexOf(m.map_type)>=0)return true;
  return false;}
function areaMinBarHtml(R){
  var am=R.areaMinerals||[],tot=R.totalConfirmedQld||261,hid=Math.max(0,tot-am.length);
  if(!am.length)return '<div class="ar-minbar" data-area-minerals="0"><div class="ar-minbar-h"><b>Minerals in this area (0 matched)</b> <small>All '+tot+' confirmed QLD minerals hidden — no recorded occurrences or matched host geology here.</small></div></div>';
  var lim=R.minShowAll?am.length:18,selId=R.minFilter||null;
  var selM=selId?am.find(function(x){return x.id===selId;}):null;
  var chips='<button type="button" class="ar-mchip'+(!selId?' on':'')+'" data-minf="">All in area ('+am.length+')</button>'+
    am.slice(0,lim).map(function(m){
      var cls='ar-mchip'+(selId===m.id?' on':'')+(m.basis==='recorded'?' rec':' inf');
      var tag=m.basis==='recorded'?'Rec':'Inf';
      return '<button type="button" class="'+cls+'" data-minf="'+esc(m.id)+'" title="'+esc(m.group+' · '+m.signals.join('; '))+'"><span class="ar-mb-'+m.basis+'">'+tag+'</span> '+esc(m.name)+' <small>'+m.confidence+'</small></button>';
    }).join('')+
    (am.length>lim?'<button type="button" class="ar-mchip ar-mchip-more" data-minmore="1">+'+(am.length-lim)+' more</button>':'');
  var selDetail=selM?'<div class="ar-min-det"><b>'+esc(selM.name)+'</b> ('+esc(selM.group)+') · <b>'+(selM.basis==='recorded'?'Recorded in area':'Inferred from host geology')+'</b> ('+selM.confidence+')<br><small>'+esc(selM.signals.join(' · '))+(selM.value_band?'<br>Top-50 Ref Asking Band (#'+selM.top50_rank+', '+esc(selM.value_conf||'')+'): '+esc(selM.value_band)+' (asking price, not sold price)':'')+'</small>'+src(['qld_minerals'])+'</div>':'';
  return '<div class="ar-minbar" data-area-minerals="'+am.length+'"><div class="ar-minbar-h"><b>Minerals in this area ('+am.length+' of '+tot+' confirmed QLD)</b> <small>'+hid+' non-local QLD minerals automatically hidden</small></div><div class="ar-mchips">'+chips+'</div>'+selDetail+'</div>';
}
function secHot(){var R=last,h='',hot=R.hot,unw=R.unworked;
  if(R.useAdj&&R.adj){var by={};R.hot.forEach(function(r){by[r.id]=r;});hot=R.adj.map(function(a){return by[a.id];});}
  h+=areaMinBarHtml(R);
  var selM=R.minFilter?(R.areaMinerals||[]).find(function(x){return x.id===R.minFilter;}):null;
  if(selM){hot=hot.filter(function(r){return hotMatchesMin(r,selM);});unw=unw.filter(function(r){return hotMatchesMin(r,selM);});}
  if(!R.hot.length&&!R.unworked.length)h+='<p class="ar-none">No model cells inside this area. The model has 100 cells in the Sunshine Coast hinterland, Gympie and Mary Valley views; it has not been run at Stanthorpe or in the NSW corridor yet, so no composite surface or hotspot ranking exists there.</p>';
  else if(selM&&!hot.length&&!unw.length)h+='<p class="ar-none">No hotspot cells match '+esc(selM.name)+' directly — see section 3a (MinOcc) or Geology for the matching records/host units in this area.</p>';
  if(hot.length)h+=list('hot',hot,hsRow,'ol');else if(!selM&&R.unworked.length)h+='<p class="ar-none">No ranked hotspots inside this area.</p>';
  if(unw.length)h+='<label class="ar-tick"><input type="checkbox" data-tick="unworked"'+(inclUnworked?' checked':'')+'> Also list unworked ground ('+unw.length+')</label>'+(inclUnworked?list('unw',unw,hsRow,'ol'):'');
  h+='<label class="ar-tick"><input type="checkbox" data-tick="optin"'+(optIn()?' checked':'')+'> Let my finds adjust these scores (this panel only; off by default; never changes the map or the probability surfaces)</label>';
  return h+'<p class="ar-note">Model-inferred leads, not recorded finds. Avoid zones never change these ranks'+(R.useAdj?'. Ranks above include your finds because you ticked the box; the base score is shown first.':', and neither does your find log unless you tick the box.')+'</p>';}
/* ---------- MinOcc ---------- */
function occRow(o){return '<li class="ar-rec"><b>'+esc(o.name||'Unnamed occurrence')+'</b> · '+esc(o.main||'')+'<br><small>'+esc(o.all.join(', '))+(o.status?' · '+esc(o.status):'')+(o.extent?' · workings '+esc(o.extent):'')+(o.acc?' · located ±'+esc(o.acc)+' m':'')+'</small>'+src([o.srcid==='nsw_minocc'?'nsw_minocc':/Stanthorpe|fetched/i.test(o.src)?'region_minocc':'minocc_local'])+'</li>';}
function secOcc(){var L=last.occ,h='<p class="ar-note">'+stale('Stale source: the newest GSQ MinOcc record update is '+MINOCC_NEWEST+' (statewide, checked 16 Dec 2026). Records are not current; check the ground.')+'</p>';
  if(!L.length)return h+'<p class="ar-none">No GSQ MinOcc or NSW Mineral Occurrences records inside this area (bundled copy).</p>'+src(['minocc_local']);var by={},nn=L.filter(function(o){return o.state==='NSW';}).length;if(nn)h+='<p class="ar-note">'+nn+' of these are NSW Mineral Occurrences (GSNSW, fetched 16 Dec 2026; catalogue updated 2 Oct 2026), mapped to the GSQ fields. NSW records carry no mine status.</p>';L.forEach(function(o){by[o.main]=(by[o.main]||0)+1;});
  return h+'<p>'+L.length+' record'+(L.length===1?'':'s')+': '+Object.keys(by).sort(function(a,b){return by[b]-by[a];}).map(function(k){return esc(k||'unspecified')+' '+by[k];}).join(' · ')+'</p>'+list('occ',L,occRow);}
/* ---------- mines ---------- */
function ampRow(m){return '<li class="ar-rec"><b>'+esc(m.type||'Opening')+'</b> '+esc(m.id||'')+' · <span class="'+(m.collapse==='Open/Exposed'?'ar-warn':'')+'">'+esc(m.collapse||'collapse status not recorded')+'</span>'+(m.rem?' · '+esc(m.rem):'')+(m.commodity?' · '+esc(m.commodity):'')+'<button type="button" class="ar-flyp" data-c="'+m.c.join(',')+'">Map</button>'+src([m.k==='nsw_work'?'nsw_minocc':'amp_b'])+'</li>';}
function lidRow(m){return '<li class="ar-rec"><b>LiDAR hollow</b>: candidate, not confirmed · surface hollow '+esc(m.depth)+' m deep, '+esc(m.area)+' m² (not shaft depth)<button type="button" class="ar-flyp" data-c="'+m.c.join(',')+'">Map</button>'+src(['lidar'])+'</li>';}
function secMines(){var M=last.mines,h='',open=M.amp.filter(function(m){return m.collapse==='Open/Exposed';}).length;
  if(!M.cover)h+='<p class="ar-none">Outside the bundled mine-workings coverage (focus square, Stanthorpe and the NSW corridor), so none can be listed here.</p>';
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
  if(L.frac==null)h+='<p class="ar-none">LiDAR coverage not assessed here: the area is outside the bundled coverage square (Stanthorpe and the NSW corridor are outside it). NSW LiDAR coverage could not be read: the ELVIS index answered HTTP 401 and the NSW spatial portal was down on 16 Dec 2026.</p>';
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
  P.hydro=!small?big:aq('InlandWaters/WaterCoursesAndBodies/MapServer/33',grp(A,'name,stream_order,perenniality')).then(function(j){return rows(j);});
  P.parks=aq('Environment/ParksTerrestrialProtectedAreas/MapServer/10',Object.assign(geomP(A),{outFields:'estatename,esttype'})).then(function(j){var s={};rows(j).forEach(function(a){s[a.estatename]=a.esttype;});return Object.keys(s).sort().map(function(k){return {n:k,t:s[k]};});});
  P.mten=Promise.all([[120,'Mining lease','ML'],[100,'Mining claim','MC'],[80,'Mineral development licence','MDL'],[40,'Exploration permit (minerals)','EPM']].map(function(l){return aq('Economy/CurrentQldResourceAuthorities/MapServer/'+l[0],Object.assign(geomP(A),{outFields:'displayname,permitstatus',resultRecordCount:'60'})).then(function(j){return {t:l[1],k:l[2],r:rows(j).map(function(a){return (a.displayname||'')+(a.permitstatus?' ('+a.permitstatus+')':'');})};});}));
  P.dcdb=A.km2<=MAX_DCDB_KM2?aq('PlanningCadastre/LandParcelPropertyFramework/MapServer/13',grp(A,'tenure')).then(function(j){return rows(j).sort(function(a,b){return b.n-a.n;});}):big;
  /* 20261216d NSW corridor: GSQ/QLD services return nothing south of the border, so the NSW equivalents (nsw.js) are merged in the same row shapes */
  var N=window.gfNSW&&gfNSW.online(A,small);if(N)Object.keys(N).forEach(function(k){if(P[k])P[k]=nswMerge(P[k],N[k],k);});
  P.hydro=P.hydro.then(function(x){return x==='big'?x:hydroSum(x);});
  return P;}
function nswMerge(q,n,k){var Q=q.then(function(v){return {v:v};},function(e){return {e:e};}),M=n.then(function(v){return {v:v};},function(e){return {e:e};});
  return Promise.all([Q,M]).then(function(a){var x=a[0],y=a[1];if(x.v==='big'||y.v==='big')return 'big';if(x.e&&y.e)throw x.e;if(k==='geo'||k==='hydro'||k==='parks'||k==='struct'||k==='mten'||k==='dcdb'){if(y.v&&y.v.length&&last)last.nswHit=1;return (x.v||[]).concat(y.v||[]);}return x.e?y.v:x.v;});}
function hydroSum(L){var named={},un={},segs=0;L.forEach(function(a){segs+=a.n;var o=a.stream_order,p=a.perenniality||'not recorded';if(a.name){var x=named[a.name]=named[a.name]||{max:null,per:{},n:0};x.n+=a.n;if(o!=null&&(x.max==null||o>x.max))x.max=o;x.per[p]=(x.per[p]||0)+a.n;}else{var k=(o==null?'?':o);un[k]=un[k]||{};un[k][p]=(un[k][p]||0)+a.n;}});
  return {segs:segs,named:Object.keys(named).map(function(k){var x=named[k];return {n:k,max:x.max,per:Object.keys(x.per).sort(function(a,b){return x.per[b]-x.per[a];})};}).sort(function(a,b){return (b.max||0)-(a.max||0)||a.n.localeCompare(b.n);}),unnamed:un};}
function when(k){var s=last.on[k];return s&&s.at?{at:new Date(s.at)}:{};}
function cachedNote(k){var s=last.on[k];return s&&s.cached?'<p class="ar-note">'+stale('Saved copy from '+dm(s.at)+' (offline now). It may be out of date.')+'</p>':'';}
function st(k){var s=last.on[k];return !s?'load':s.v==='big'?'big':s.err?'err':'ok';}
function errP(k){var s=last.on[k];return '<p class="ar-none">'+(s.off?stale('offline: not cached'):'Could not reach the service ('+esc(s.err)+'). Tap Search again to retry.')+'</p>';}
function bigP(what,lim){return '<p class="ar-none ar-big">'+esc(what)+' is missing because this area is '+Math.round(last.area.km2)+' km², over the '+lim.toLocaleString('en-AU')+' km² limit for that query (it keeps the phone and the State service responsive). Zoom in or draw a smaller area.</p>';}
/* ---------- geology ---------- */
function unitRow(u){return '<li class="ar-rec"><b>'+esc(u.ru_name)+'</b> ('+esc(u.map_symbol)+')<br><small>'+esc(u.age||'age not given')+' · '+esc(u.dom_rock||u.rock_type||'')+'</small><br>'+esc(u.lith_summ||'')+src([u.src||'geology'],when('geo'))+'</li>';}
function cellUnits(){var seen={};last.hot.concat(last.unworked).forEach(function(r){var g=r.geology;if(g&&g.ru_name&&!seen[g.ru_name])seen[g.ru_name]=g;});return Object.keys(seen).map(function(k){return seen[k];});}
function secGeo(){var h='',s=st('geo'),units=[];
  if(s==='big')h+=bigP('The full GSQ unit list',MAX_ONLINE_KM2);
  else if(s==='load')h+='<p class="ar-load">Loading GSQ 1:100k units…</p>';
  else if(s==='ok'){units=last.on.geo.v;h+=cachedNote('geo')+(units.length?list('geo',units,unitRow):'<p class="ar-none">No mapped GSQ surface units returned for this area.</p>');}
  else h+=errP('geo');
  if(s!=='ok'){var G=cellUnits();if(G.length){h+='<p><b>From the bundled model cells inside the area</b> (sampled at '+last.hot.concat(last.unworked).length+' cells, not the full map):</p><ul class="ar-list">'+G.map(function(g){return '<li class="ar-rec"><b>'+esc(g.ru_name)+'</b> ('+esc(g.map_symbol)+')<br><small>'+esc(g.age||'')+' · '+esc(g.dom_rock||'')+'</small><br>'+esc(g.lith_summ||'')+src(['geology','ground_ref'])+'</li>';}).join('')+'</ul>';units=G;}}
  var ss=st('struct');h+='<h4>Structure and contacts</h4>';
  if(ss==='big')h+=bigP('Structure (faults, veins, contacts)',MAX_ONLINE_KM2);else if(ss==='load')h+='<p class="ar-load">Loading…</p>';
  else if(ss==='ok')h+=cachedNote('struct')+last.on.struct.v.map(function(g){var n=g.r.reduce(function(a,b){return a+b.n;},0);return '<div class="ar-rec"><b>'+esc(g.t)+'</b>: '+(n?n+' mapped line'+(n===1?'':'s')+' ('+g.r.map(function(a){return esc(a.id_desc||a.type)+' '+a.n;}).join(', ')+')':'none mapped')+src([g.src||'geology'],when('struct'))+'</div>';}).join('');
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
  if(s==='ok'&&last.nswHit&&window.gfNSW&&gfNSW.hit(last.area.bb))h+='<p class="ar-note">NSW part: NSW Hydrography hydrolines. NSW records perenniality but no stream order here, and no depth or flow.</p>'+src(['nsw_hydro'],when('hydro'));
  if(s!=='ok'){var cs=last.hot.filter(function(r){return r.hydro;});if(cs.length)h+='<p><b>At the model cells:</b></p><ul class="ar-list">'+cs.map(function(r){var y=r.hydro;return '<li class="ar-rec">'+esc(y.stream||'unnamed watercourse')+' · order '+esc(y.order)+' · '+esc(String(y.perenniality||'').toLowerCase())+src(['streams','ground_ref'])+'</li>';}).join('')+'</ul>';}
  return h;}
/* ---------- tenure ---------- */
var EST={NP:'National park',CP:'Conservation park',RR:'Resources reserve',SF:'State forest',TR:'Timber reserve',FR:'Forest reserve'};
var KN={np:'National park / conservation',sf:'State forest',res:'Reserve',priv:'Private land',lease:'Leased land',mten:'Mining tenure held by others'};
function cellKinds(){var k={};last.hot.concat(last.unworked).forEach(function(r){legalKinds(r.legal).forEach(function(x){k[x]=(k[x]||0)+1;});});return k;}
function secTenure(){var h='',ps=st('parks'),kinds=cellKinds();
  if(ps==='load')h+='<p class="ar-load">Loading QPWS protected areas…</p>';
  else if(ps==='ok'){var P=last.on.parks.v;h+=cachedNote('parks');if(P.length)h+='<div class="ar-sub"><span class="ar-sw-np" aria-hidden="true"></span> <b>'+P.length+' protected area'+(P.length===1?'':'s')+' or State forest'+(P.length===1?'':'s')+' (drawn amber, never green)</b></div>'+P.map(function(p){var k=p.src?(/national park|conservation/i.test(p.t)?'np':/state forest/i.test(p.t)?'sf':'res'):/^NP/.test(p.t)||p.t==='CP'?'np':/SF|TR|FR/.test(p.t)?'sf':'res';return '<div class="ar-rec">'+tag(k,p.n+' ('+(EST[p.t]||p.t||'protected area')+(p.src?', NSW':'')+')')+src([p.src||'parks'],when('parks'))+'</div>';}).join('');else h+='<div class="ar-rec">No QPWS protected areas or State forests in this area.'+src(['parks'],when('parks'))+'</div>';}
  else h+=errP('parks');
  var ds=st('dcdb');
  if(ds==='big')h+=bigP('Parcel tenure (private land, leases, reserves)',MAX_DCDB_KM2);
  else if(ds==='load')h+='<p class="ar-load">Loading parcel tenure…</p>';
  else if(ds==='ok'){var TA=last.on.dcdb.v,NW=TA.filter(function(a){return a.nsw;}),T=TA.filter(function(a){return !a.nsw;}),g=function(re){return T.filter(function(a){return re.test(a.tenure||'');}).reduce(function(s,a){return s+a.n;},0);},fh=g(/^Freehold/),ll=g(/Lease/),rs=g(/Reserve|National Park|State Forest|Timber|Forest/);
    var NL=NW.filter(function(a){return a.src==='nsw_landten';});
    if(NL.length)h+='<div class="ar-rec" data-landten="1"><b>NSW Land Tenure (DPIRD, Dec 2024)</b>, official classes touching this area: '+NL.map(function(a){return esc(a.tenure)+' '+a.n;}).join(' · ')+NL.map(function(a){return tag(a.p?'res':/Leasehold/.test(a.tenure)?'lease':'priv',a.tenure+' ('+a.lab+')');}).join('')+'<small>Private, leasehold, other Crown land and unresolved tenure: landholder\'s, leaseholder\'s or the Crown land manager\'s permission needed.</small>'+src(['nsw_landten','nsw_tenure_rule'])+'</div>';
    else if(NW.length)h+='<div class="ar-rec">'+tag('priv','NSW land outside the NPWS estate and State forests')+'<small>GeoFossick treats this land as private land or a lease: landholder\'s or leaseholder\'s permission needed.</small>'+src(['nsw_tenure_rule'])+'</div>';
    if(T.length)h+=cachedNote('dcdb')+'<div class="ar-rec">Parcels by tenure: '+T.map(function(a){return esc(a.tenure||'not recorded')+' '+a.n;}).join(' · ')+(fh?tag('priv',fh+' freehold parcel'+(fh===1?'':'s')):'')+(ll?tag('lease',ll+' leased parcel'+(ll===1?'':'s')):'')+(rs?tag('res',rs+' reserve or State-managed parcel'+(rs===1?'':'s')):'')+src(['dcdb_tenure'],when('dcdb'))+'</div>';}
  else h+=errP('dcdb');
  var ms=st('mten');
  if(ms==='load')h+='<p class="ar-load">Loading mining tenure…</p>';
  else if(ms==='ok'){var M=last.on.mten.v,n=M.reduce(function(a,b){return a+b.r.length;},0);h+=cachedNote('mten')+(n?M.filter(function(m){return m.r.length;}).map(function(m){return '<div class="ar-rec">'+(m.k==='ML'||m.k==='MC'?tag('mten',m.t+': '+m.r.length):'<b>'+esc(m.t)+'</b>: '+m.r.length+' ')+'<small>'+esc(m.r.slice(0,8).join(', '))+(m.r.length>8?', …':'')+'</small>'+src([m.src||'tenure'],when('mten'))+'</div>';}).join(''):'<div class="ar-rec">No current mining tenure in this area.'+src(['tenure'],when('mten'))+'</div>');}
  else h+=errP('mten');
  if(Object.keys(kinds).length)h+='<div class="ar-rec"><b>Tenure at the model cells inside the area</b> (bundled):'+Object.keys(kinds).map(function(k){return tag(k,KN[k]+': '+kinds[k]+' cell'+(kinds[k]===1?'':'s'));}).join('')+src(['hotspot'])+'</div>';
  return h+'<p class="ar-note">A mapped spot is not permission to enter. Queensland fossicking licence required; hand tools only.</p>'+(window.gfNSW&&last.area&&gfNSW.hit(last.area.bb)?'<p class="ar-note gf-stale">⚠ '+esc(gfNSW.note)+'</p>':'');}
/* ---------- verdict + headings ---------- */
function verdict(){var R=last,b=R.hot[0],g=st('geo')==='ok'&&R.on.geo.v.length?R.on.geo.v[0]:cellUnits()[0],k=cellKinds(),ten=[];
  if(st('parks')==='ok'&&R.on.parks.v.length)ten.push(R.on.parks.v.length+' park/forest');Object.keys(k).forEach(function(x){var n=KN[x].toLowerCase();if(ten.indexOf(n)<0)ten.push(n);});
  return (R.hot.length?R.hot.length+' hotspot'+(R.hot.length===1?'':'s')+', best '+b.score+' '+b.material+' ('+b.band+')':'No model hotspots')+' · rock: '+(g?(g.ru_name+(g.dom_rock?', '+g.dom_rock.toLowerCase():'')):'not loaded')+' · '+R.avoid.n+' Avoid zone'+(R.avoid.n===1?'':'s')+' (routing only)'+' · tenure: '+(ten.length?ten.join(', '):st('parks')==='load'?'loading':'none recorded')+vxtra();}
function vxtra(){var R=last,o=[];if(!R.ex)return '';var nf=R.ex.fos.locs.length;o.push(nf?nf+' recorded fossil localit'+(nf===1?'y':'ies'):'no recorded fossil localities in this area');
  var V=R.ex.vein,nv=V.mapped.length+V.inferred.length+V.obs.length;o.push(nv?V.mapped.length+' mapped / '+V.inferred.length+' inferred vein traces, '+V.obs.length+' vein measurements':'no veins recorded');
  var v=R.veg;if(v&&(v.src==='bundled'||v.src==='live'))o.push(v.anom.length+' vegetation stress anomal'+(v.anom.length===1?'y':'ies')+' (weak indicator)');
  var nb=R.ex.bores?R.ex.bores.list.length:0,nbz=nb?R.ex.bores.list.filter(function(b){return b.near.length;}).length:0;o.push(nb?nb+' GSQ borehole'+(nb===1?'':'s')+(nbz?' ('+nbz+' near a stress zone)':''):'no GSQ boreholes');
  if(R.ex.lava&&R.ex.lava.list.length)o.push(R.ex.lava.list.length+' lava flow group'+(R.ex.lava.list.length===1?'':'s'));if(R.ex.plans)o.push(R.ex.plans.meta.pdfs+' Gympie mine plans (not georeferenced)');
  if(R.pred&&R.pred.ok)o.push(R.pred.pts.filter(function(p){return p.method!=='cell';}).length+' pins at predicted erosion points');return ' · '+o.join(' · ');}
function liveAsOf(k){var s=last.on[k];if(!s)return navigator.onLine?'loading':stale('offline');if(s.v==='big')return 'not run: area too big';if(s.cached)return stale('saved '+dm(s.at));if(s.err)return s.off?stale('offline: not cached'):'error';return 'live '+hm(s.at);}
var SECS=[['hot','1','Predicted hotspots',secHot,function(){return 'model run 2026-12-11';},function(){return last.hot.length;}],
  ['geo','2','Geology',secGeo,function(){return 'GSQ '+liveAsOf('geo');}],
  ['occ','3a','Mineral occurrences (MinOcc)',secOcc,function(){return stale('GSQ newest update '+MINOCC_NEWEST+', stale');},function(){return last.occ.length;}],
  ['hyd','3b','Creeks (no depth or flow data)',secHydro,function(){return liveAsOf('hydro');}],
  ['ten','3c','Tenure and Avoid',function(){return secAvoid()+secTenure();},function(){return 'Avoid bundle 2026-12-12; Queensland additions 2026-12-29 · tenure '+liveAsOf('parks');}],
  ['mines','3d','Abandoned mines and shafts',secMines,function(){return 'AMP bundle 2026-12-11; Queensland additions 2026-12-29';},function(){return last.mines.amp.length+last.mines.lid.length;}],
  ['lid','3e','LiDAR and terrain',secLidar,function(){return 'LiDAR 2015, footprints 2026-12-11';}],
  ['finds','3f','Your finds nearby',secFinds,function(){return 'your log on this phone';},function(){return last.finds?last.finds.length:null;}],
  ['fos','3g','Fossils (recorded and predicted)',secFos,function(){return 'GSQ, PBDB, GBIF records bundled 2026-12-16';},function(){return last.ex?fosAll().length:null;}],
  ['vein','3h','Quartz veins and LiDAR exposures',secVein,function(){return 'GSQ records bundled 2026-12-16 · terrain '+(last.pred&&last.pred.res?(last.pred.res==='1m'?'1 m LiDAR (cached)':'~30 m Terrarium'):'loading');},function(){return last.ex?veinAll().length:null;}],
  ['veg','3i','Vegetation stress (biogeochemical indicator)',secVeg,function(){var v=last.veg,sc=v&&(v.scene||(v.anom[0]&&v.anom[0].p.scene));if(!v)return 'loading';if(!sc)return v.src==='none'?stale('offline: not cached'):'loading';var x=vegStale(sc);return 'Sentinel-2 scene '+sc+(x.stale?' '+stale('STALE: newest scene older than 60 days'):'');},function(){return last.veg?vegAll().length:null;}],
  ['bore','3j','Boreholes (GSQ)',secBore,function(){return 'GSQ borehole series 2026-12-15';},function(){return last.ex?boreAll().length:null;}],
  ['lava','3k','Lava flows',secLava,function(){return 'GSQ geology 2026-12-16 · MinOcc to July 2020 '+stale('stale');},function(){return last.ex?lavaAll().length:null;}],
  ['plans','3l','Mine plans (GSQ MR010730, CC BY)',secPlans,function(){return 'metadata 2025-05-01 · scanned 2023';},function(){return last.ex&&last.ex.plans?last.ex.plans.meta.pdfs:null;},function(){return !!(last&&last.ex&&last.ex.plans);}]];
function head(s){var c=s[5]?s[5]():null;return '<span class="ar-no">'+s[1]+'</span><span class="ar-st">'+esc(s[2])+(c!=null?' <span class="ar-ct">('+c+')</span>':'')+'<small class="ar-asof">Data as of: '+s[4]()+'</small></span>';}
/* sections are drawn only when opened; on data updates only the open ones redraw */
function renderSec(d){var s=SECS.find(function(x){return x[0]===d.dataset.sec;});if(s[6])d.hidden=!s[6]();d.querySelector('summary').innerHTML=head(s);var b=d.querySelector('.ar-sb');if(d.open){b.innerHTML=s[3]();b.dataset.drawn='1';}else{b.innerHTML='';b.dataset.drawn='';}}
var openSecs={hot:true};
var DIRTY_BY={geo:['geo'],struct:['geo'],hydro:['hyd'],parks:['ten'],mten:['ten'],dcdb:['ten']};
function renderNow(){if(!panel||!last)return false;var R=last,A=R.area,body=panel.querySelector('.ar-body');
  if(!body.querySelector('.ar-verdict')){body.innerHTML='<div class="ar-verdict" role="status"></div><div class="ar-sum"></div><div class="ar-sheet" hidden></div>'+SECS.map(function(s){return (s[0]==='occ'?'<h3 class="ar-h3">3 Associated information</h3>':'')+'<details class="ar-sec" data-sec="'+s[0]+'"'+(openSecs[s[0]]?' open':'')+(s[6]&&!s[6]()?' hidden':'')+'><summary></summary><div class="ar-sb"></div></details>';}).join('');
    body.querySelectorAll('details.ar-sec').forEach(function(d){d.addEventListener('toggle',function(){openSecs[d.dataset.sec]=d.open;renderSec(d);});});}
  body.querySelector('.ar-verdict').textContent=verdict();
  body.querySelector('.ar-sum').innerHTML=(A.kind==='drawn'?'Drawn area ('+(A.ring.length-1)+' corners)':'Map on screen')+' · '+(A.km2<10?r1(A.km2):Math.round(A.km2))+' km² · '+(navigator.onLine?'online':stale('offline: bundled and saved data only'))+(flatNote?' · '+esc(flatNote):'')+(window.__areaWorker?' · worked out off the main thread':'')+((R.qldMissing||0)+((R.ex&&R.ex.statewide&&R.ex.statewide.missing)||0)?'<div class="hb-warn" role="note"><b>Partial results:</b> some data tiles were not loaded because the area is too large or the data are unavailable. Draw a smaller area or reconnect. Missing records do not mean absence.</div>':'');
  body.querySelectorAll('details.ar-sec').forEach(function(d){d.querySelector('summary').innerHTML=head(SECS.find(function(x){return x[0]===d.dataset.sec;}));});window.__areaRendered=(window.__areaRendered||0)+1;return true;}
/* item 8: data updates are coalesced into one animation frame, and at most one open section body is rebuilt per frame,
   so the map keeps drawing while results arrive */
var DIRTY={},rafId=0,flushWait=[];
function render(which){if(!panel||!last)return;var ids=(!which||which==='all')?SECS.map(function(s){return s[0];}):which;ids.forEach(function(k){DIRTY[k]=1;});DIRTY._top=1;if(!rafId)rafId=requestAnimationFrame(flush);}
function flush(){rafId=0;if(!panel||!last){DIRTY={};return doneFlush();}
  if(DIRTY._top||!panel.querySelector('.ar-verdict')){delete DIRTY._top;renderNow();}
  var ids=Object.keys(DIRTY),busy=false;
  for(var i=0;i<ids.length;i++){var d=panel.querySelector('details.ar-sec[data-sec="'+ids[i]+'"]');delete DIRTY[ids[i]];if(!d)continue;var sx=SECS.find(function(x){return x[0]===d.dataset.sec;});if(sx&&sx[6])d.hidden=!sx[6]();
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
    if(t.dataset.fly){var r=last&&last.hot.concat(last.unworked).find(function(x){return x.id===t.dataset.fly;});if(r){if(window.gfPins&&findPin('h:'+r.id))selectPin('h:'+r.id,'list');else fly(r.c,15);}return;}
    if(t.dataset.sel){selectPin(t.dataset.sel,'list');return;}
    if(t.classList.contains('ar-sh-x')){var sh=panel.querySelector('.ar-sheet');if(sh){sh.hidden=true;sh.innerHTML='';}SEL=null;if(window.gfPins)gfPins.select(null,null);panel.querySelectorAll('.ar-on').forEach(function(e){e.classList.remove('ar-on');});return;}
    if(t.dataset.fav){var o=JSON.parse(t.dataset.fav);(window.gfFavs?Promise.resolve():script('favs.js?v='+V)).then(function(){gfFavs.save(o,t);});return;}
    if(t.dataset.c){fly(t.dataset.c.split(',').map(Number),16);return;}
    if(t.dataset.more){shown[t.dataset.more]=(shown[t.dataset.more]||ROWS)+ROWS*2;var d=t.closest('details.ar-sec');if(d)renderSec(d);return;}
    if(t.dataset.act==='avoid'){var i=document.querySelector('.row[data-ov=avoid] input[type=checkbox]');if(i&&!i.checked){i.checked=true;i.dispatchEvent(new Event('change'));}else if(window.gfAvoid)gfAvoid.show(true);setTimeout(render,600);return;}
    if(t.dataset.tick==='unworked'){inclUnworked=t.checked;render();return;}
    if(t.dataset.minf!==undefined){if(last){last.minFilter=t.dataset.minf||null;render(['hot','occ']);}return;}
    if(t.dataset.minmore){if(last){last.minShowAll=true;render(['hot']);}return;}
    if(t.dataset.tick==='optin'){try{localStorage.setItem(OPTIN_K,t.checked?'1':'0');}catch(_){}rerunFinds();return;}});
  return panel;}
function setSeg(kind){if(!panel)return;panel.querySelectorAll('.ar-seg button').forEach(function(b){var on=b.dataset.mode===kind;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});}
function fly(c,z){var pad=isPhone()&&panel&&!panel.hidden?{top:40,bottom:Math.round(panel.getBoundingClientRect().height)+20,left:20,right:60}:{top:40,bottom:40,left:20,right:isPhone()?60:420};map.flyTo({center:c,zoom:Math.max(map.getZoom(),z),padding:pad,duration:1200});}
function outline(A){var g={type:'FeatureCollection',features:A?[{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[A.ring]}}]:[]};
  if(!map.getSource('ar-area')){map.addSource('ar-area',{type:'geojson',data:g});map.addLayer({id:'ar-area-line',type:'line',source:'ar-area',paint:{'line-color':'#2B2015','line-width':2.5,'line-dasharray':[3,2]}});}else map.getSource('ar-area').setData(g);}
function open(){ensurePanel();panel.hidden=false;document.body.classList.add('area-open');}
function close(){endDraw();if(panel)panel.hidden=true;document.body.classList.remove('area-open');if(map.getSource('ar-area'))outline(null);if(window.gfPins)gfPins.clear('area');SEL=null;}
/* ---------- finds (read on the main thread from IndexedDB; maths in the worker) ---------- */
function readFinds(){return (window.gfPersonal?Promise.resolve():script('personal.js?v='+V)).then(function(){return gfPersonal.all('finds');}).then(function(L){return (L||[]).filter(function(f){return f&&f.lat!=null&&f.lon!=null;}).map(function(f){return {id:f.find_id,mat:f.material||'',ts:f.ts,lon:+f.lon,lat:+f.lat};});});}
function rerunFinds(){var R=last;if(!R)return;readFinds().then(function(F){return core('compute',R.area,{finds:F,optIn:optIn(),nearKm:NEAR_KM});}).then(function(c){if(R!==last)return;R.finds=c.finds;R.adj=c.adj;R.useAdj=!!c.adj;R.adjBy={};(c.adj||[]).forEach(function(a){R.adjBy[a.id]=a;});render();},function(){if(R!==last)return;R.finds=null;render();});}
/* ---------- the search ---------- */
function flatten(){return new Promise(function(ok){if(map.getPitch()<=1){ok('');return;}var p=Math.round(map.getPitch());map.once('moveend',function(){ok('map was tilted '+p+'°, flattened before searching so the rectangle is exact');});map.easeTo({pitch:0,duration:400});});}
function search(A){ensurePanel();open();var my=++seq;SEL=null;if(window.gfPins)gfPins.clear('area');panel.querySelector('.ar-body').innerHTML='<p class="ar-load">Rating this area…</p>';setSeg(A&&A.kind==='drawn'?'draw':'screen');
  var pre=A?Promise.resolve(''):flatten();
  return pre.then(function(note){if(my!==seq)return;flatNote=note;if(!A)A=screenArea();shown={};
    return Promise.all([readFinds().catch(function(){return null;}),lith().catch(function(){return null;})]).then(function(x){var F=x[0];
      return core('compute',A,{finds:F||[],optIn:optIn(),nearKm:NEAR_KM}).then(function(c){if(my!==seq)return;
        last={qldMissing:c.qldMissing||0,area:A,at:Date.now(),hot:c.hot,unworked:c.unworked,occ:c.occ,mines:c.mines,avoid:c.avoid,lidar:c.lidar,cellT:c.cellT,finds:F===null?null:c.finds,adj:c.adj,useAdj:!!c.adj,adjBy:{},areaMinerals:c.areaMinerals||[],hotMinerals:c.hotMinerals||{},totalConfirmedQld:c.totalConfirmedQld||261,minFilter:null,minShowAll:false,terrain:A.km2>MAX_ONLINE_KM2?'big':undefined,on:{}};
        (c.adj||[]).forEach(function(a){last.adjBy[a.id]=a;});var R=last;window.gfArea.last=R;outline(A);render('all');
        var tp=R.terrain===undefined?core('terrain',A,window.GF_DEM_1M||null).then(function(t){if(R!==last)return;R.terrain=t;render(['lid']);},function(){if(R!==last)return;R.terrain=null;render(['lid']);}):Promise.resolve();
        var keys=['geo','struct','hydro','parks','mten','dcdb'],small=A.km2<=MAX_ONLINE_KM2;
        var op=saveGet(A.key).then(function(saved){if(R!==last)return;
          if(!navigator.onLine){keys.forEach(function(k){if(saved&&saved[k]!==undefined)R.on[k]={v:saved[k],at:saved.at,cached:true};else R.on[k]={err:'offline',off:true};});if(!small){R.on.geo=R.on.struct=R.on.hydro={v:'big'};}if(A.km2>MAX_DCDB_KM2)R.on.dcdb={v:'big'};render();return;}
          var P=online(A,small),got={};
          return Promise.all(keys.map(function(k){return P[k].then(function(v){if(R!==last)return;R.on[k]={v:v,at:Date.now()};if(v!=='big')got[k]=v;},function(e){if(R!==last)return;var c=saved&&saved[k]!==undefined;R.on[k]=c?{v:saved[k],at:saved.at,cached:true}:{err:String(e&&e.name==='AbortError'?'timed out':e&&e.message||e),off:!navigator.onLine};}).then(function(){if(R===last){if(k==='geo')enrichAreaMinerals(R);render(DIRTY_BY[k]);}});}))
            .then(function(){if(R!==last||!Object.keys(got).length)return;got.key=A.key;got.at=Date.now();return savePut(got);});});
        var mp=mapFirst(R);
        return Promise.all([tp,op,mp]).then(flushed).then(function(){pinsFlush();if(R===last)window.__areaDone=R.at;return R;});});});
  }).catch(function(e){panel.querySelector('.ar-body').innerHTML='<div class="hb-warn">Could not rate this area ('+esc(e&&e.message||e)+').</div>';});}

/* ===================== v=20261229d: map-first display ===================== */
var PIN_N=30,FOS_N=20,VEG_N=15,MAX_GEOM_KM2=400,VEG_LIVE_KM2=150,SEL=null;
var QLD_RULES='https://www.qld.gov.au/recreation/activities/areas-facilities/fossicking/rules/responsibilities';
function areamap(){return window.gfPins?Promise.resolve():script('areamap.js?v='+V);}
function T(){return window.gfPins.TYPES;}
function tl(t){var x=window.gfPins&&gfPins.TYPES[t];return x?x.l:t;}
function favBtn(o){return '<button type="button" class="ar-act ar-fav" data-fav="'+esc(JSON.stringify(o))+'">☆ Save</button>';}
/* online geometry for the on-device prediction: GSQ geology polygons and GSQ watercourse lines (areas up to 400 km²) */
function pages(path,params,max){var out=[];function one(off){return aq(path,Object.assign({},params,{resultOffset:String(off),resultRecordCount:'2000'})).then(function(j){var f=j.features||[];out=out.concat(f);if(f.length&&j.exceededTransferLimit&&out.length<max)return one(off+f.length);return out;});}return one(0);}
function esriPoly(g){return g&&g.rings?{type:'Polygon',coordinates:g.rings}:null;}
function geomOnline(A){var gp=Object.assign(geomP(A),{outFields:'map_symbol,ru_name,dom_rock,lith_summ',returnGeometry:'true',outSR:'4326',maxAllowableOffset:'0.0002'});
  var cp=Object.assign(geomP(A),{outFields:'name,stream_order',returnGeometry:'true',outSR:'4326',maxAllowableOffset:'0.0001'});
  return Promise.all([pages('GeoscientificInformation/GeologyDetailed/MapServer/15',gp,4000),pages('InlandWaters/WaterCoursesAndBodies/MapServer/33',cp,8000)]).then(function(a){
    var geo=a[0].map(function(f){var x=f.attributes;return {g:esriPoly(f.geometry),sym:x.map_symbol,name:x.ru_name,dom:x.dom_rock,lith:x.lith_summ};}).filter(function(u){return u.g;});
    var cr=[];a[1].forEach(function(f){(f.geometry&&f.geometry.paths||[]).forEach(function(p){cr.push({cs:p.map(function(c){return [Math.round(c[0]*1e6)/1e6,Math.round(c[1]*1e6)/1e6];}),name:f.attributes.name||'',order:f.attributes.stream_order});});});
    return {geo:geo,creeks:cr,at:Date.now()};});}
function hotSym(r){if(r.geology&&r.geology.map_symbol)return r.geology.map_symbol;return null;}
function vegStale(scene){var d=Math.floor((Date.now()-new Date(scene+'T00:00:00Z').getTime())/864e5);return {d:d,stale:d>60};}
/* the whole predictive layer for one search; resolves when pins are final */
function enrichAreaMinerals(R){if(!R||R!==last)return;
  var geo=(R.on&&R.on.geo&&Array.isArray(R.on.geo.v))?R.on.geo.v:[];
  var ex=R.ex||null;
  var veinsN=ex&&ex.vein?(ex.vein.mapped.length+ex.vein.obs.length+ex.vein.named.length):0;
  var lava=ex&&ex.lava?ex.lava.list:[];
  var fosN=ex&&ex.fos?ex.fos.locs.length:0;
  core('areaMinerals',{hot:R.hot,unw:R.unworked,occ:R.occ,geo:geo,veinsN:veinsN,lava:lava,fosN:fosN}).then(function(am){
    if(R!==last||!am)return;
    R.areaMinerals=am.list||[];R.hotMinerals=am.byHot||{};R.totalConfirmedQld=am.totalConfirmed||261;
    render(['hot']);
  }).catch(function(){});}
function mapFirst(R){var A=R.area;R.pred=undefined;R.ex=undefined;R.veg=undefined;
  return Promise.all([areamap(),core('extras',A),saveGet(A.key)]).then(function(x){if(R!==last)return;var ex=x[1],saved=x[2];R.ex=ex;
    if(window.GF_SRC&&ex.veg.areas[0]&&GF_SRC.veg_s2)GF_SRC.veg_s2.asof=ex.veg.areas[0].scene;
    gfPins.onSelect(function(id,from){selectPin(id,from);});drawPins();enrichAreaMinerals(R);render(['fos','vein','veg','bore','lava','plans']);var sp=surfStep(R);
    var gq;if(A.km2>MAX_GEOM_KM2)gq=Promise.resolve({why:'not fetched: the area is '+Math.round(A.km2)+' km², over the '+MAX_GEOM_KM2+' km² limit for geology and creek geometry'});
    else if(!navigator.onLine)gq=Promise.resolve(saved&&saved.geomP?{geo:saved.geomP.geo,creeks:saved.geomP.creeks,cached:saved.geomP.at}:{off:1,why:'offline and not saved on the phone for this area'});
    else gq=geomOnline(A).then(function(G){saveGet(A.key).then(function(s){s=s||{key:A.key,at:Date.now()};var n=JSON.stringify(G).length;if(n<2.5e6){s.geomP=G;savePut(s);}});return G;},function(e){return {why:'could not be fetched ('+(e&&e.message||e)+')',err:1};});
    return Promise.all([sp,gq]).then(function(xx){var G=xx[1];if(R!==last)return;R.geom=G;
      var vp=vegStep(R,G);
      if(A.km2>MAX_ONLINE_KM2){R.pred={ok:false,why:'Area is '+Math.round(A.km2)+' km², over the '+MAX_ONLINE_KM2.toLocaleString('en-AU')+' km² limit for the terrain analysis: pins sit on the model cell centres. Zoom in or draw a smaller area.',pts:[],fos:[],expo:[],vstat:{}};drawPins();render(['hot','fos','vein']);return vp;}
      var top=R.hot.slice(0,PIN_N).map(function(r){return {id:r.id,c:r.c,material:r.material,sym:hotSym(r),ring:r.ring||null};});
      var P={A:A,hot:top,geo:G.geo||null,geoWhy:G.geo?null:G.why||'not available',creeks:G.creeks||null,creekWhy:G.creeks?null:G.why||'not available',
        veins:{mapped:ex.vein.mapped,inferred:ex.vein.inferred},fos:ex.fos.locs,vanom:ex.veg.anom.map(function(a){return {id:a.id,c:a.c};}),dem1m:window.GF_DEM_1M||null,offline:!navigator.onLine};
      return core('predict',P).then(function(pr){if(R!==last)return;R.pred=pr;drawPins();render(['hot','fos','vein']);},function(e){if(R!==last)return;R.pred={ok:false,why:'terrain analysis failed ('+(e&&e.message||e)+'): pins sit on the model cell centres',pts:[],fos:[],expo:[],vstat:{}};drawPins();render(['hot','fos','vein']);}).then(function(){return vp;});});
  }).catch(function(e){if(R===last){R.pred={ok:false,why:'map-first layer failed ('+(e&&e.message||e)+')',pts:[],fos:[],expo:[],vstat:{}};render(['hot']);}});}
function vNSW(v){return !!(v&&((v.live&&v.live.region==='NSW')||(v.areas&&v.areas.some(function(x){return x&&x.key==='tenterfield';}))));}
function vNSWids(ids){return [].concat.apply([],ids.map(function(x){return x==='fire_scars'?['nsw_firehist','nsw_fesm']:x==='slats_woody'?['nsw_svtm']:[x];}));}
function vegStep(R,G){var A=R.area,ex=R.ex;
  if(ex.veg.covFrac>=0.9){R.veg={src:'bundled',anom:ex.veg.anom,scene:ex.veg.areas[0]&&ex.veg.areas[0].scene,areas:ex.veg.areas};render(['veg']);drawPins();
    var mp=core('vegMask',{A:A,areas:ex.veg.areas}).then(function(m){if(R!==last)return;R.veg.mask=m;render(['veg']);},function(e){if(R!==last)return;R.veg.mask={err:String(e&&e.message||e)};render(['veg']);});
    var nb=ex.veg.anom.filter(function(a){return a.p.cmp!=='baseline';});
    var bp=core('vegBase',{A:A,areas:ex.veg.areas,neigh:nb.map(function(a){return {id:a.id,c:a.c};})}).then(function(b){if(R!==last)return;R.veg.base=b;
        if(b&&b.ok){var pre={};ex.veg.anom.forEach(function(a){pre[a.id]=a;});R.veg.anom=b.zones.map(function(z){var q=pre[z.id];if(q&&q.bores)z.bores=q.bores;return z;}).concat(nb.filter(function(a){return b.keepNeighbour.indexOf(a.id)>=0;}));}
        render(['veg']);drawPins();},function(e){if(R!==last)return;R.veg.base={ok:false,why:String(e&&e.message||e)};render(['veg']);});
    return Promise.all([mp,bp]);}
  if(!navigator.onLine){R.veg={src:'none',anom:ex.veg.anom,why:ex.veg.anom.length?'offline: only the precomputed part of this area is shown ('+Math.round(ex.veg.covFrac*100)+'% covered)':'offline: not cached. Vegetation stress is precomputed only for the focus areas; elsewhere it is worked out on the phone when online.',areas:ex.veg.areas};render(['veg']);drawPins();return Promise.resolve();}
  if(A.km2>VEG_LIVE_KM2){R.veg={src:'none',anom:ex.veg.anom,why:'Not worked out here: the area is '+Math.round(A.km2)+' km², over the '+VEG_LIVE_KM2+' km² limit for computing it on the phone'+(ex.veg.anom.length?' (precomputed focus-area part shown)':'')+'. Zoom in or draw a smaller area.',areas:ex.veg.areas};render(['veg']);drawPins();return Promise.resolve();}
  R.veg={src:'live-pending',anom:ex.veg.anom,areas:ex.veg.areas};render(['veg']);
  return core('vegLive',{A:A,geo:G&&G.geo?G.geo.map(function(u){return {g:u.g,sym:u.sym};}):null}).then(function(v){if(R!==last)return;
      if(!v.ok){R.veg={src:'none',anom:ex.veg.anom,why:v.why,areas:ex.veg.areas};}else R.veg={src:'live',anom:v.anom,scene:v.scene,live:v,base:v.base};render(['veg']);drawPins();},
    function(e){if(R!==last)return;R.veg={src:'none',anom:ex.veg.anom,why:'could not be computed on the phone ('+(e&&e.message||e)+')',areas:ex.veg.areas};render(['veg']);drawPins();});}
function predOf(id){var P=last&&last.pred;if(!P||!P.pts)return null;for(var i=0;i<P.pts.length;i++)if(P.pts[i].id===id)return P.pts[i];return null;}
function fosAll(){var R=last;if(!R||!R.ex)return [];var a=R.ex.fos.locs.map(function(L){return {id:'f:'+L.id,kind:'recorded',L:L,score:L.score,cat:L.cat,c:L.c};});
  (R.pred&&R.pred.fos||[]).forEach(function(p){a.push({id:'f:'+p.id,kind:'predicted',P:p,score:p.score,cat:p.cat,c:p.c});});
  a.sort(function(x,y){return y.score-x.score||(x.kind==='recorded'?-1:1)||x.id.localeCompare(y.id);});a.forEach(function(f,i){f.num='F'+(i+1);});return a;}
function vegAll(){var R=last;if(!R||!R.veg)return [];return R.veg.anom.map(function(a,i){return {id:'g:'+a.id,a:a,num:'V'+(i+1),c:a.c};});}
function veinAll(){var R=last;if(!R||!R.ex)return [];var V=R.ex.vein,vs=R.pred&&R.pred.vstat||{},o=[];
  V.mapped.forEach(function(v){var s=vs[v.id];o.push({id:'v:'+v.id,v:v,kind:'mapped',st:s&&s.ridge?'solid':'mapped',frac:s?s.frac:null,c:v.cs[Math.floor(v.cs.length/2)]});});
  V.inferred.forEach(function(v){o.push({id:'v:'+v.id,v:v,kind:'inferred',st:'inferred',c:v.cs[Math.floor(v.cs.length/2)]});});
  V.obs.forEach(function(v){o.push({id:'v:'+v.id,v:v,kind:'obs',c:v.c});});V.named.forEach(function(v){o.push({id:'v:'+v.id,v:v,kind:'named',c:v.c});});return o;}
function expoAll(){var R=last;return (R&&R.pred&&R.pred.expo||[]).map(function(e){return {id:'x:'+e.id,e:e,c:e.c};});}
var pinT=0;function drawPins(){if(!pinT)pinT=requestAnimationFrame(function(){pinT=0;drawPinsNow();});} /* coalesce several result updates into one map redraw */
function pinsFlush(){if(pinT){cancelAnimationFrame(pinT);pinT=0;drawPinsNow();}}
function drawPinsNow(){var R=last;if(!R||!window.gfPins)return;var d={pins:[],zones:[],lines:[],ticks:[],veinToggle:true};
  R.hot.slice(0,PIN_N).forEach(function(r,i){var p=predOf(r.id);d.pins.push({id:'h:'+r.id,num:String(i+1),type:gfPins.typeOfMaterial(r.material),c:p&&p.method!=='cell'?p.c:r.c,zone_m:p&&p.method!=='cell'?p.zone_m:0,sk:i});});
  fosAll().slice(0,FOS_N).forEach(function(f,i){d.pins.push({id:f.id,num:f.num,type:f.cat,c:f.c,zone_m:f.kind==='predicted'?f.P.zone_m:0,sk:100+i});});
  vegAll().slice(0,VEG_N).forEach(function(g,i){var b=g.a.p.bb;d.pins.push({id:g.id,num:g.num,type:'veg',c:g.c,sk:200+i});d.zones.push({id:g.id,kind:'veg',st:g.a.p.cmp==='baseline'?g.a.p.st:'nb',ring:[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]],[b[0],b[1]]]});});
  veinAll().forEach(function(v){if(v.kind==='mapped'||v.kind==='inferred'){if(d.lines.length<300)d.lines.push({id:v.id,cs:v.v.cs,st:v.st});}else if(v.kind==='obs'){if(d.ticks.length<80)d.ticks.push({id:v.id,c:v.c,az:v.v.p.az,dip:v.v.p.dip});}else d.pins.push({id:v.id,num:'',type:'vein',c:v.c,sk:300});});
  boreAll().slice(0,BORE_N).forEach(function(g,i){d.pins.push({id:g.id,num:g.num,type:'bore',c:g.c,sk:250+i});});
  lavaAll().forEach(function(g){g.l.polys.forEach(function(r,k){if(k<20)d.zones.push({id:g.id,kind:'lava',ring:r});});});
  if(R.pred)expoAll().forEach(function(x){var mpp=R.pred.mpp||30;d.zones.push({id:x.id,kind:'expo',ring:gfPins.quad(x.e.a,x.e.b,Math.max(2.5*mpp,x.e.w_m*2))});});
  if(R.pred&&R.pred.label)d.note=esc(R.pred.label);gfPins.render('area',d);if(SEL)selectPin(SEL,'redraw');}
function findPin(id){var k=id.slice(0,2),key=id.slice(2),R=last;if(!R)return null;
  if(k==='h:'){var r=R.hot.concat(R.unworked).find(function(x){return x.id===key;});if(!r)return null;var p=predOf(key);return {sec:'hot',c:p&&p.method!=='cell'?p.c:r.c,html:function(){return sheetHot(r,p);}};}
  if(k==='f:'){var f=fosAll().find(function(x){return x.id===id;});return f?{sec:'fos',c:f.c,html:function(){return sheetFos(f);}}:null;}
  if(k==='g:'){var g=vegAll().find(function(x){return x.id===id;});return g?{sec:'veg',c:g.c,html:function(){return sheetVeg(g);}}:null;}
  if(k==='v:'){var v=veinAll().find(function(x){return x.id===id;});return v?{sec:'vein',c:v.c,html:function(){return sheetVein(v);}}:null;}
  if(k==='b:'){var bb=boreAll().find(function(x){return x.id===id;});return bb?{sec:'bore',c:bb.c,html:function(){return sheetBore(bb);}}:null;}
  if(k==='l:'){var ll=lavaAll().find(function(x){return x.id===id;});return ll?{sec:'lava',c:ll.c,html:function(){return sheetLava(ll);}}:null;}
  if(k==='x:'){var e=expoAll().find(function(x){return x.id===id;});return e?{sec:'vein',c:e.c,html:function(){return sheetExpo(e);}}:null;}return null;}
function selectPin(id,from){var it=findPin(id);if(!it||!panel)return;SEL=id;gfPins.select(id,it.c);var sh=panel.querySelector('.ar-sheet');if(sh){sh.innerHTML='<div class="ar-sh-h"><b>Selected</b><button type="button" class="ar-sh-x" aria-label="Close details">×</button></div>'+it.html();sh.hidden=false;}
  if(from==='redraw')return;var d=panel.querySelector('details.ar-sec[data-sec="'+it.sec+'"]');if(d&&!d.open){d.open=true;openSecs[it.sec]=true;renderSec(d);}
  panel.querySelectorAll('.ar-on').forEach(function(e){e.classList.remove('ar-on');e.removeAttribute('aria-current');});var row=panel.querySelector('[data-pin="'+id+'"]');
  if(row){row.classList.add('ar-on');row.setAttribute('aria-current','true');if(from==='map'&&row.scrollIntoView)row.scrollIntoView({block:'nearest'});}
  if(sh&&from==='map'&&sh.scrollIntoView)sh.scrollIntoView({block:'nearest'});
  if(from==='list')fly(it.c,15);window.__areaSel={id:id,from:from,row:!!row};}
function asofLine(t){return '<p class="ar-asofl"><b>Data as of:</b> '+t+'</p>';}
function sigList(s){return s&&s.length?'<ul class="ar-sig">'+s.map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul>':'';}
function predWhy(p){var P=last.pred;if(!P)return '<p class="ar-load">Working out the erosion point on the phone…</p>';
  if(!p||p.method==='cell')return '<p class="ar-none">'+stale('Pin is on the model cell centre: '+esc(p&&p.why||P.why||'no prediction for this cell'))+'</p>';
  return '<p class="ar-pred"><b>Predicted erosion point, not a recorded find.</b> '+p.offset_m+' m from the model cell centre · method: '+esc({'creek-trap':'creek trap site','creek-entry':'where the source drainage meets the creek','slope-foot':'foot of slope below the outcrop'}[p.method]||p.method)+
    ' · erosion-point support '+p.support+(p.vein?' (includes a vein boost, shown separately from mapped records)':'')+'</p><p class="ar-expl"><b>Signals that put it here:</b></p>'+sigList(p.signals)+
    '<p class="ar-note">Terrain: '+esc(P.label)+(P.why?' ('+esc(P.why)+')':'')+'; creeks '+(P.creekSrc==='gsq'?'snapped to GSQ watercourses':'from the DEM only ('+esc(P.creekWhy||'GSQ watercourses not available')+')')+'; geology '+(P.geo?'GSQ polygons':'not available ('+esc(P.geoWhy||'')+')')+'.</p>';}
function sheetHot(r,p){var P=last.pred,hm=(last&&last.hotMinerals&&last.hotMinerals[r.id])||[],ids=[r.kind,'erosion_model'].concat(P&&P.res==='1m'?['lidar']:['dem']).concat(P&&P.geo?['geology']:[]).concat(P&&P.creekSrc==='gsq'?['streams']:[]).concat(p&&p.vein?['veins_gsq']:[]).concat(p&&p.veg?['veg_s2']:[]).concat(hm.length?['qld_minerals']:[]);
  var c=p&&p.method!=='cell'?p.c:r.c;
  var hmHtml=hm.length?'<div class="ar-sh-mins"><b>Matched QLD minerals here:</b> '+hm.map(function(m){return '<span class="ar-sh-m"><span class="ar-mb-'+m.basis+'">'+(m.basis==='recorded'?'Recorded':'Inferred')+'</span> '+esc(m.name)+' <small>('+m.confidence+')</small></span>';}).join(' ')+'</div>':'';
  return '<div class="ar-sheet-b" data-sheet="h:'+esc(r.id)+'"><h4>#'+(r.rank)+' '+esc(r.material)+' · '+esc(r.name||r.id)+'</h4><p>Cell '+esc(r.id)+' · score '+esc(r.score)+' '+bandHtml(r.band)+'</p>'+hmHtml+predWhy(p)+
    '<div class="ar-acts"><button type="button" class="rt-here ar-act" data-cell="'+esc(r.id)+'">Route to</button><button type="button" class="ar-act" data-why="'+esc(r.id)+'">Why this rank</button>'+(r.gold?'<button type="button" class="ar-act" data-grid="'+c.join(',')+'">Lay detector grid here</button>':'')+
    favBtn({id:'h:'+r.id,name:(r.name||r.id)+' ('+r.material+')',type:gfPins.typeOfMaterial(r.material),c:c,score:r.score,src:ids,asof:'model run 2026-12-11',kind:'erosion point'})+'</div>'+legalHtml(r.legal)+
    asofLine('model run 2026-12-11 · terrain '+(P&&P.res?esc(P.res==='1m'?'1 m LiDAR (cached)':'~30 m Terrarium'):'loading')+' · geology '+liveAsOf('geo'))+src(ids)+'</div>';}
var FOS_SRC={gsq_fossil:'fossil_gsq',pbdb:'fossil_pbdb',gbif:'fossil_gbif',minocc_fossil:'minocc'};
function legalFossil(){return '<div class="ar-legal" role="note" data-nodismiss="1"><b>Before collecting any fossil:</b> check the current Queensland rules. The Queensland Government fossicking rules page lists "some fossil specimens" as collectable under a fossicking licence and "fossils of vertebrate animals" as not collectable (<a href="'+QLD_RULES+'" target="_blank" rel="noopener">read the current rules</a>). Protected land stays observe only.</div>';}
function fosRec(r){return '<li class="ar-rec"><b>'+esc(r.name)+'</b> · '+esc(tl(r.cat))+'<br><small>'+esc([r.what,r.fm?'Formation: '+r.fm:'',r.inst,r.ref].filter(Boolean).join(' · '))+'</small>'+(r.url?' <a href="'+esc(r.url)+'" target="_blank" rel="noopener">record</a>':'')+src([FOS_SRC[r.src]])+'</li>';}
function sheetFos(f){var h='<div class="ar-sheet-b" data-sheet="'+esc(f.id)+'"><h4>'+f.num+' '+esc(tl(f.cat))+' · ';
  if(f.kind==='recorded'){var L=f.L;h+=esc(L.name)+'</h4><p><b>Recorded fossil locality</b> ('+L.recs.length+' record'+(L.recs.length===1?'':'s')+') · fossil score '+f.score+' (0.5 for a recorded locality, +0.1 per extra record at the same spot, max 0.9)</p><ul class="ar-list">'+L.recs.slice(0,12).map(fosRec).join('')+'</ul>';}
  else{var p=f.P;h+=esc(p.uname||p.unit)+'</h4><p class="ar-pred"><b>Predicted from the unit '+esc(p.unit)+', not a recorded locality.</b> Fossil score '+f.score+'.</p>'+sigList(p.signals)+(last.ex&&!last.ex.fos.locs.length?'<p class="ar-none">No recorded fossil localities in this area.</p>':'');}
  var ids=f.kind==='recorded'?f.L.srcs.map(function(s){return FOS_SRC[s];}):['geology','erosion_model','dem'];
  h+='<div class="ar-acts">'+favBtn({id:f.id,name:(f.kind==='recorded'?f.L.name:'Predicted '+(f.P.uname||f.P.unit)),type:f.cat,c:f.c,score:f.score,src:ids,asof:f.kind==='recorded'?'bundled 2026-12-16':'predicted '+new Date().toISOString().slice(0,10),kind:f.kind==='recorded'?'recorded fossil locality':'predicted fossil outcrop'})+'</div>'+legalFossil();
  return h+asofLine(f.kind==='recorded'?'fossil records bundled 2026-12-16 (GSQ, PBDB, GBIF)':'geology '+liveAsOf('geo')+' · terrain '+(last.pred&&last.pred.res||''))+src(ids)+'</div>';}
function veinIds(v){return v.kind==='mapped'?['veins_gsq']:v.kind==='obs'?['veins_obs']:v.kind==='named'||v.kind==='inferred'?['veins_reef']:['veins_gsq'];}
function sheetVein(v){var p=v.v.p,h='<div class="ar-sheet-b" data-sheet="'+esc(v.id)+'"><h4>Quartz vein layer · ';
  if(v.kind==='mapped')h+=esc(p.desc)+'</h4><p><b>'+(v.st==='solid'?'Mapped vein, LiDAR ridge aligns':'Mapped vein or dyke (no LiDAR ridge at this resolution)')+'</b>. '+(p.quartz?'GSQ records it as containing quartz.':'GSQ does not record its composition ("Dyke or vein"); quartz is not confirmed.')+(v.frac!=null?' Ridge coincidence '+Math.round(v.frac*100)+'% of the trace.':'')+' Strike and dip: not given by the source.</p>';
  else if(v.kind==='inferred')h+='inferred trace</h4><p><b>Inferred</b>: '+esc(p.why)+'. Not a mapped vein.</p>';
  else if(v.kind==='obs')h+=esc(p.desc||'vein measurement')+'</h4><p><b>Mapped vein measurement</b> (GSQ field site '+esc(p.site)+'): '+(p.az!=null?'azimuth '+esc(p.az)+'°':'azimuth not given')+(p.dip!=null?', dip '+esc(p.dip)+'°':', dip not given')+'. The service does not say whether the azimuth is the strike or the dip direction; the map tick is drawn at the recorded azimuth.</p>';
  else h+=esc(p.name)+'</h4><p><b>Record whose name marks a reef or lode</b> ('+esc(p.rec)+'). One point only: no trace is drawn unless at least two records share the same named reef.</p>';
  return h+'<div class="ar-acts">'+favBtn({id:v.id,name:p.desc||p.name||p.reef||'Vein',type:'vein',c:v.c,score:null,src:veinIds(v),asof:'bundled 2026-12-16',kind:'vein record'})+'</div>'+asofLine('GSQ records bundled 2026-12-16')+src(veinIds(v))+'</div>';}
function sheetExpo(x){var e=x.e,P=last.pred;return '<div class="ar-sheet-b" data-sheet="'+esc(x.id)+'"><h4>Probable exposure #'+e.n+'</h4><p><b>Probable exposure (terrain shape only, not confirmed quartz).</b> Linear ridge crest / slope break about '+e.len_m+' m long, bearing '+e.bearing+'°'+(e.unit?', on unit '+esc(e.unit):'')+'.</p>'+
  (e.aligned?'<p>Aligns with '+(e.aligned.kind==='inferred'?'an inferred':'a mapped')+' vein ('+esc(e.aligned.desc)+', within '+e.aligned.diff+'°).</p>':'')+(e.host?'<p>Sits on a vein-hosting unit ('+esc(e.host)+').</p>':'')+
  '<p class="ar-note">'+esc(P.label)+'. LiDAR alone can never confirm quartz. Intensity: '+esc(P.intensity.why)+'</p><div class="ar-acts">'+favBtn({id:x.id,name:'Probable exposure '+e.n,type:'expo',c:x.c,score:null,src:['expo_model',P.res==='1m'?'lidar':'dem'],asof:'computed '+new Date().toISOString().slice(0,10),kind:'probable exposure'})+'</div>'+
  asofLine('terrain '+(P.res==='1m'?'1 m LiDAR (cached)':'~30 m Terrarium')+' · computed on this phone')+src(['expo_model',P.res==='1m'?'lidar':'dem'])+'</div>';}
/* ---------- new sections ---------- */
function rowIds(id){var k=id.slice(0,2);if(k==='f:'){var f=fosAll().find(function(x){return x.id===id;});return f&&f.kind==='recorded'?f.L.srcs.map(function(s){return FOS_SRC[s];}):['geology','erosion_model','dem'];}
  if(k==='b:')return ['boreholes'];if(k==='l:')return ['lava_groups','minocc'];
  if(k==='g:'){var gv=vegAll().find(function(x){return x.id===id;});return vegIds(gv&&gv.a.p);}if(k==='x:')return ['expo_model',last.pred&&last.pred.res==='1m'?'lidar':'dem'];if(k==='v:'){var v=veinAll().find(function(x){return x.id===id;});return v?veinIds(v):['veins_gsq'];}return ['erosion_model'];}
function rowSel(id,inner){var k=id.slice(0,2),o=k==='g:'?{date:last.veg&&(last.veg.scene||(last.veg.anom[0]&&last.veg.anom[0].p.scene))||''}:undefined;return '<li class="ar-rec ar-pinrow" data-pin="'+esc(id)+'"><button type="button" class="ar-sel" data-sel="'+esc(id)+'">'+inner+'</button>'+src(rowIds(id),o)+'</li>';}
function secFos(){var R=last;if(!R.ex)return '<p class="ar-load">Loading fossil records…</p>';var a=fosAll(),rec=R.ex.fos.locs.length,h='';
  h+='<p>'+(rec?rec+' recorded fossil localit'+(rec===1?'y':'ies')+' ('+R.ex.fos.n+' records)':'<b>No recorded fossil localities in this area</b> (GSQ fossil sites, PBDB and GBIF fossil specimens checked)')+'. '+(R.pred&&R.pred.fos?R.pred.fos.length+' predicted outcrop point'+(R.pred.fos.length===1?'':'s')+' from fossil-bearing units (predicted, not recorded).':R.pred?'':'Predicted outcrop points are being worked out…')+'</p>';
  if(R.pred&&!R.pred.geo)h+='<p class="ar-none">Geology-based fossil predictions need GSQ geology polygons: '+esc(R.pred.geoWhy||R.geom&&R.geom.why||'not available')+'.</p>';
  if(a.length)h+=list('fos',a,function(f){return rowSel(f.id,'<span class="ar-rk ar-rk-f">'+f.num+'</span><span class="ar-hn">'+gfPins.swatch(f.cat)+' <b>'+esc(tl(f.cat))+'</b> · '+(f.kind==='recorded'?'recorded: '+esc(f.L.name):'predicted from '+esc(f.P.unit))+' · score '+f.score+'</span>');},'ol');
  var bb=R.area.bb,g='https://www.gbif.org/occurrence/search?basis_of_record=FOSSIL_SPECIMEN&geometry='+encodeURIComponent('POLYGON(('+[[bb[0],bb[1]],[bb[2],bb[1]],[bb[2],bb[3]],[bb[0],bb[3]],[bb[0],bb[1]]].map(function(p){return p[0].toFixed(3)+' '+p[1].toFixed(3);}).join(',')+'))');
  h+='<p class="ar-note ar-links">Not shown here (link only): GBIF fossil records whose licence is not CC0 or CC BY 4.0 (<a href="'+esc(g)+'" target="_blank" rel="noopener">open GBIF for this area</a>), and Trove historical newspapers, which this app does not search (no API key): <a href="https://trove.nla.gov.au/search/category/newspapers?keyword=fossil%20Gympie" target="_blank" rel="noopener">search Trove yourself</a>.</p>';
  return h+legalFossil()+src(['fossil_gsq','fossil_pbdb','fossil_gbif']);}
function secVein(){var R=last;if(!R.ex)return '<p class="ar-load">Loading vein records…</p>';var V=R.ex.vein,a=veinAll(),x=expoAll(),P=R.pred,h='';
  var nm=V.mapped.length,ni=V.inferred.length,no=V.obs.length,nn=V.named.length;
  h+='<p>'+(nm+ni+no+nn?'<b>'+nm+'</b> mapped vein/dyke trace'+(nm===1?'':'s')+(P&&P.vstat?' ('+a.filter(function(v){return v.st==='solid';}).length+' with a LiDAR ridge aligned)':'')+', <b>'+ni+'</b> inferred, <b>'+no+'</b> vein measurement'+(no===1?'':'s')+', '+nn+' named reef/lode record'+(nn===1?'':'s')+'.':'<b>No veins recorded in this area</b> (GSQ dykes/veins layer, GSQ vein measurements, MinOcc and AMP reef names checked).')+'</p>';
  h+='<p class="ar-note">What GSQ structure data carries: layer 6 lines say "Dyke or vein" with a composition only sometimes ("containing quartz"); there are no strike or dip values on the lines. Field measurements (observation layers) give azimuth and dip at points. Faults carry no vein or quartz attribute, so they are not drawn as veins.</p>';
  if(a.length)h+=list('vein',a,function(v){var p=v.v.p,lab=v.kind==='mapped'?(v.st==='solid'?'mapped vein, LiDAR ridge aligns':'mapped vein or dyke'):v.kind==='inferred'?'inferred: '+p.why:v.kind==='obs'?'measurement: az '+(p.az!=null?p.az+'°':'?')+' dip '+(p.dip!=null?p.dip+'°':'?'):'named record: '+p.name;
    return rowSel(v.id,'<span class="ar-hn"><span class="gp-ln gp-ln-'+(v.st==='solid'?'solid':v.st==='inferred'?'inf':v.kind==='obs'?'tick':'mapped')+'"></span> '+esc(lab)+'</span>');});
  h+='<h5 class="ar-h5">LiDAR exposure detection</h5>';
  if(!P)h+='<p class="ar-load">Working out terrain exposures on the phone…</p>';else if(!P.ok)h+='<p class="ar-none">'+esc(P.why)+'</p>';
  else{h+='<p><b>'+esc(P.label)+'</b>'+(P.why?' ('+esc(P.why)+')':'')+'. '+P.expoAll+' linear ridge/slope-break feature'+(P.expoAll===1?'':'s')+' found, top '+x.length+' drawn as translucent overlays: "probable exposure (terrain shape only, not confirmed quartz)".</p>';
    h+='<p class="ar-note"><b>No LiDAR intensity:</b> '+esc(P.intensity.why)+' A hook ('+esc(P.intensity.hook)+') is left for point-cloud intensity later.</p>';
    if(x.length)h+=list('expo',x,function(e){return rowSel(e.id,'<span class="ar-hn"><span class="gp-ln gp-ln-expo"></span> Probable exposure #'+e.e.n+' · '+e.e.len_m+' m, bearing '+e.e.bearing+'°'+(e.e.aligned?' · aligns with a vein':'')+(e.e.host?' · on vein-hosting unit':'')+'</span>');});}
  return h+src(['veins_gsq','veins_obs','veins_reef','expo_model']);}
/* README explain text (same template as areacore.js vbExplain) */
function vegExplain(p){return 'Vegetation greenness is below its usual '+p.season+' range (lowest 10% of '+p.n+' '+p.n_unit+', '+p.src+'). '+(p.st==='chronic'?'It has been low in '+p.k+' of the last 4 seasons. ':'First low season, may be drought or a one-off. ')+(p&&p.area==='tenterfield'?'NSW corridor: fire is masked using NPWS fire history and FESM; no NSW clearing series is wired, so clearing is not masked; woody canopy from the NSW State Vegetation Type Map. This is a weak hint only. Stress can have many causes.':'Fire and clearing are masked using QLD fire scars and SLATS. This is a weak hint only. Stress can have many causes.');}
function vegIds(a){var r=vegIds0(a);return a&&(a.area==='tenterfield'||a.state==='NSW')?[].concat.apply([],r.map(function(x){return x==='fire_scars'?['nsw_firehist','nsw_fesm']:x==='slats_woody'?['nsw_svtm']:[x];})):r;}
function vegIds0(a){return a&&a.cmp==='baseline'?['veg_s2','veg_baseline','fire_scars','slats_woody','veg_model']:['veg_s2','slats_woody','veg_model'].concat(a&&a.unit?['geology']:[]);}
function vegStaleTag(sc){var s=vegStale(sc);return 'Scene '+esc(sc)+' (Sentinel-2, '+s.d+' d old)'+(s.stale?' '+stale('STALE: newest scene older than 60 days'):'');}
function vegRowTxt(p){if(p.cmp==='baseline')return '<b class="ar-vst ar-vst-'+p.st+'">'+(p.st==='chronic'?'chronic':'transient')+'</b>'+(p.strong?' · strong (NDRE too)':'')+' · '+p.ha+' ha · '+esc(p.src)+(p.corr?' · full-detail 10 m corridor':'');
  return '<b class="ar-vst ar-vst-nb">neighbour-only (fallback)</b> · z '+p.zmin+' · '+p.ha+' ha'+(p.unit?' · unit '+esc(p.unit):'');}
function sheetVeg(g){var a=g.a.p,ids=vegIds(a),h='<div class="ar-sheet-b" data-sheet="'+esc(g.id)+'"><h4>'+g.num+' Vegetation stress (biogeochemical indicator)</h4><p class="ar-pred"><b>Weak biogeochemical indicator:</b> canopy stress anomaly, may reflect drought, fire, clearing or soil; never used on its own. Not a plant or fungi identification.</p>';
  if(a.cmp==='baseline'){h+='<p class="ar-vexp" data-vexp="1">'+esc(a.explain||vegExplain(a))+'</p>'+
      '<p><b>'+(a.st==='chronic'?'Chronic':'Transient')+'</b>'+(a.strong?' and strong (NDRE also below its p10)':(a.tier==='90m_ls'?' (Landsat has no red-edge, so NDVI only)':' (NDRE not below its p10)'))+' · NDVI '+a.ndvi+' vs seasonal p10 '+a.p10+' · NDRE '+a.ndre+' · '+a.ha+' ha · '+esc(a.season+' '+a.season_year)+' · weight in scores '+(a.st==='chronic'?'+0.03':'+0.01')+' (cell within 300 m)</p>'+
      (a.corr?'<p class="ar-note ar-corr">In a full-detail baseline corridor (10 m Sentinel-2 tier, Dec 2023 to Nov 2026).</p>':'')+
      '<p class="ar-note">Compared per pixel with the seasonal baseline (tier order 10 m corridor, then 90 m Sentinel-2, then 90 m Landsat). Masked first: cloud and shadow in the current scene, water, non-woody ground, fire scars in '+(a.season_year-1)+' or '+a.season_year+' (QLD fire scar mapping) and SLATS clearing.</p>';}
  else h+='<p>NDRE z-score '+a.zmin+' (mean '+a.zmean+'), NDVI z '+a.zndvi+' · NDVI '+a.ndvi+', NDRE '+a.ndre+(a.cire!=null?', red-edge chlorophyll index '+a.cire:'')+' · '+a.ha+' ha'+(a.unit?' · compared within geology unit '+esc(a.unit):'')+'</p>'+
      '<p class="ar-note"><b>Neighbour-only comparison (fallback):</b> the multi-year baseline does not cover this spot, so canopy is compared with its neighbours only. Masked: cloud and shadow (fmask), water, non-woody and cleared ground ('+(a.area==='tenterfield'?'NSW State Vegetation Type Map; NSW clearing not masked':'SLATS')+')'+(a.live?'; burnt ground not masked on the phone.':', burnt ground (dNBR).')+' Weight in scores +0.01.</p>';
  return h+vegBores(g.a)+'<div class="ar-acts">'+favBtn({id:g.id,name:'Vegetation stress '+g.num,type:'veg',c:g.c,score:null,src:ids,asof:'scene '+a.scene,kind:'biogeochemical indicator'})+'</div>'+
    asofLine(vegStaleTag(a.scene)+(a.cmp==='baseline'?' · baseline to SON 2026 (2026-11-30)':''))+src(ids,{date:a.scene})+'</div>';}
function vegBaseHtml(b){if(!b)return '';if(!b.ok)return '<p class="ar-none" data-vbase="0">Seasonal baseline not applied ('+esc(b.why||'unavailable')+'): neighbour-only comparison everywhere, labelled.</p>';var c=b.counts||{},v=c.valid||0,pc=function(n){return v?Math.round(1000*n/v)/10:0;},yrs=function(o){return Object.keys(o).sort().map(function(y){return y;}).join(', ');};
  return '<p class="ar-vb-sum" data-vbase="1"><b>Seasonal baseline ('+esc(b.season||'')+')</b>: canopy pixels compared '+v.toLocaleString('en-AU')+' · 10 m corridor '+pc(c.t10m||0)+'%, 90 m Sentinel-2 '+pc(c.t90m_s2||0)+'%, 90 m Landsat '+pc(c.t90m_ls||0)+'%, no baseline (neighbour-only fallback) '+pc(c.fallback||0)+'%. '+
    'Masked: burnt '+pc(c.masked_burnt||0)+'%'+(Object.keys(b.masked.burnt).length?' (fire scars '+yrs(b.masked.burnt)+')':'')+', cleared '+pc(c.masked_cleared||0)+'%'+(Object.keys(b.masked.cleared).length?' (SLATS periods ending '+yrs(b.masked.cleared)+')':'')+'. '+
    'Below the seasonal p10: '+pc(c.anom||0)+'% (chronic '+pc(c.chronic||0)+'%, transient '+pc(c.transient||0)+'%, strong with NDRE '+pc(c.strong||0)+'%).'+(b.tiles?' Baseline tiles read on this search: '+b.tiles.fetched+' ('+Math.round(b.tiles.bytes/1024)+' KB, cached for offline).':'')+'</p>';}
function secVeg(){var R=last,v=R.veg;if(!v)return '<p class="ar-load">Checking vegetation stress…</p>';var a=vegAll(),h='<p class="ar-pred"><b>Vegetation stress (biogeochemical indicator)</b>: canopy stress anomaly (greenness below its usual seasonal range), may reflect drought, fire, clearing or soil; weak indicator (weak biogeochemical indicator, never used on its own). This is not the plant or fungi ID.</p>';
  if(v.src==='live-pending')h+='<p class="ar-load">Reading Sentinel-2 bands for this area on the phone (only now, on this search)…</p>';
  if(v.why)h+='<p class="ar-none">'+(/offline/.test(v.why)?stale(esc(v.why)):esc(v.why))+'</p>';
  if(v.src==='bundled'||v.src==='live'||a.length){var sc=v.scene||(a[0]&&a[0].a.p.scene);
    h+='<p>'+(v.src==='live'?'Computed on this phone from DEA Sentinel-2 ARD bands (B04, B08, B05, B8A, fmask). '+esc(v.live.cmp)+'; '+esc(v.live.burnt)+'; '+esc(v.live.geology)+'.':'Current scene precomputed for this focus area from DEA Sentinel-2 ARD bands, compared on this phone with the seasonal baseline where it covers (neighbour-only fallback elsewhere, labelled).')+(sc?' '+vegStaleTag(sc):'')+'</p>';
    if(v.src==='bundled'&&!v.base)h+='<p class="ar-load">Comparing with the seasonal baseline…</p>';
    h+=vegBaseHtml(v.base);
    if(v.src==='live'&&v.live&&v.live.counts){var lc=v.live.counts,lt=lc.valid+lc.cloud+lc.water+lc.nonwoody+lc.cleared+(lc.burnt||0)+(lc.nomask||0),lp=function(n){return lt?Math.round(1000*n/lt)/10:0;};
      h+=v.live.region==='NSW'?'<p class="ar-mask" data-livemask="nsw">Masked out before comparison (live, NSW masks): cloud '+lp(lc.cloud)+'%, water '+lp(lc.water)+'%, non-woody ground (NSW State Vegetation Type Map, SVTM) '+lp(lc.nonwoody)+'%, burnt (NPWS fire history + FESM, scene year or the year before) '+lp(lc.burnt||0)+'%, outside the NSW mask coverage '+lp(lc.nomask||0)+'%. Clearing: not masked in NSW (no NSW clearing series). Canopy compared: '+lp(lc.valid)+'%.</p>'
        :'<p class="ar-mask" data-livemask="qld">Masked out before comparison (live, QLD masks): cloud '+lp(lc.cloud)+'%, water '+lp(lc.water)+'%, non-woody ground (SLATS 2024) '+lp(lc.nonwoody)+'%, cleared (SLATS) '+lp(lc.cleared)+'%. Canopy compared: '+lp(lc.valid)+'%.</p>';}
    var mk=v.mask;if(mk)h+=mk.total?'<p class="ar-mask" data-mask="1">Masked out before comparison (share of this area, from the cached index tile): cloud '+mk.frac.cloud+'%, water '+mk.frac.water+'%, non-woody ground ('+(vNSW(v)?'SLATS 2024 in QLD, NSW State Vegetation Type Map in NSW':'SLATS 2024')+') '+mk.frac.nonwoody+'%, cleared 2023-24 (SLATS'+(vNSW(v)?'; clearing is not masked in NSW':'')+') '+mk.frac.cleared+'%, burnt (dNBR vs the same season a year earlier) '+mk.frac.burnt+'%. Canopy compared: '+mk.frac.valid+'%.</p>':'<p class="ar-none">Index tile could not be read'+(mk.err?' ('+esc(mk.err)+')':'')+'.</p>';
    var nch=a.filter(function(g){return g.a.p.st==='chronic';}).length,ntr=a.filter(function(g){return g.a.p.st==='transient';}).length,nnb=a.length-nch-ntr;
    if(a.length)h+='<p>'+nch+' chronic, '+ntr+' transient'+(nnb?', '+nnb+' neighbour-only (fallback)':'')+' zone'+(a.length===1?'':'s')+'.</p>';
    h+=a.length?list('veg',a,function(g){return rowSel(g.id,'<span class="ar-rk ar-rk-v">'+g.num+'</span><span class="ar-hn">'+vegRowTxt(g.a.p)+(g.a.bores&&g.a.bores.length?' · '+g.a.bores.length+' bore'+(g.a.bores.length===1?'':'s')+' near':'')+'</span>');},'ol'):'<p class="ar-none">No canopy stress anomalies inside this area.</p>';}
  var vids=['veg_s2','veg_baseline','fire_scars','slats_woody','veg_model'];return h+src(v.src==='live'&&vNSW(v)?vNSWids(vids):vids,{date:v.scene||''});}

/* ---------- 20261216b data-gap integrations: boreholes, lava flows, Gympie mine plans, probability surface ---------- */
var BORE_N=20,BORE_TXT='Downhole lithology isn&#39;t in open data; core may be viewable at the Exploration Data Centre, Zillmere.';
function boreAll(){var R=last;if(!R||!R.ex||!R.ex.bores)return [];return R.ex.bores.list.map(function(b,i){return {id:'b:'+b.id,b:b,num:'B'+(i+1),c:b.c};});}
function lavaAll(){var R=last;if(!R||!R.ex||!R.ex.lava)return [];return R.ex.lava.list.map(function(l,i){return {id:'l:'+l.id,l:l,num:'L'+(i+1),c:l.p.centroid};});}
function boreType(p){var t=String(p.bore_type||'').toUpperCase();return t==='MINERAL'?'mineral exploration bore (type only)':esc(t.toLowerCase()+' bore');}
function boreDepth(p){return p.total_depth_driller!=null?p.total_depth_driller+' m (driller)'+(p.total_depth_logger!=null?', '+p.total_depth_logger+' m (logger)':''):p.total_depth_logger!=null?p.total_depth_logger+' m (logger)':'depth not recorded';}
function boreLinks(p){return (p.qdex_data_link?'<a href="'+esc(p.qdex_data_link)+'" target="_blank" rel="noopener">'+(p.state==='NSW'?'GSNSW MinView':'GSQ borehole page')+' ('+esc(p.borehole_pid||p.bore_no)+')</a>':'')+(p.company_report_link?' · <a href="'+esc(p.company_report_link)+'" target="_blank" rel="noopener">company report '+esc(p.company_report_no||'')+'</a>':(p.company_report_no?' · company report '+esc(p.company_report_no)+' (no link in the record)':' · company report: none listed in the record'));}
function boreFacts(p){return '<b>'+esc(p.bore_name)+'</b> · '+boreType(p)+(p.bore_subtype?' ('+esc(String(p.bore_subtype).toLowerCase())+')':'')+' · total depth '+boreDepth(p)+' · operator '+esc(p.operator_name||'not recorded')+' · core/cuttings held: '+esc(p.held||'none recorded')+(p.hold_location?' at '+esc(p.hold_location):'');}
function secBore(){var R=last;if(!R.ex)return '<p class="ar-load">Loading boreholes…</p>';var a=boreAll(),h='',nz=a.filter(function(g){return g.b.near.length;}).length;
  h+='<p>'+(a.length?'<b>'+a.length+'</b> GSQ borehole'+(a.length===1?'':'s')+' in this area, ranked by total depth'+(nz?'; <b>'+nz+'</b> near a vegetation stress zone (within 200 m)':'')+'.':'<b>No GSQ or GSNSW boreholes recorded in this area</b> (Sunshine Coast, Noosa, Gympie, Southern Downs and NSW corridor files checked).')+'</p>';
  h+='<p class="ar-note">'+BORE_TXT+' The open borehole series has no lithology logs, assays, dip or azimuth, so a bore is never treated as proof of mineralised rock and has no effect on any score.</p>';
  if(a.length)h+=list('bore',a,function(g){var p=g.b.p;return rowSel(g.id,'<span class="ar-rk ar-rk-b">'+g.num+'</span><span class="ar-hn">'+gfPins.swatch('bore')+' '+boreFacts(p)+(g.b.near.length?'<br><span class="ar-tag">Bore near a stress zone</span>':'')+'</span>');},'ol');
  h+='<p class="ar-note ar-links">Not ingested (link only): water bores in the Groundwater Database (Single Supply Licence, not CC BY) <a href="https://www.data.qld.gov.au/dataset/groundwater-database-queensland" target="_blank" rel="noopener">open the dataset page</a>.</p>';
  return h+src(a.some(function(g){return g.b.p.state==='NSW';})?['boreholes','nsw_drill']:['boreholes']);}
function sheetBore(g){var p=g.b.p,R=last,h='<div class="ar-sheet-b" data-sheet="'+esc(g.id)+'"><h4>'+g.num+' '+esc(p.bore_name)+'</h4><p>'+boreFacts(p)+'</p>';
  if(g.b.near.length)h+='<p class="ar-pred"><b>Bore near a stress zone.</b> '+BORE_TXT+'</p><ul class="ar-list">'+g.b.near.map(function(z){var v=vegAll().find(function(x){return x.a.id===z.id;});return '<li>'+(v?'<button type="button" class="ar-act" data-sel="'+esc(v.id)+'">'+v.num+'</button> ':'')+'Vegetation stress zone '+esc(z.id)+' · '+(z.inside?'collar inside the zone':z.d+' m from the zone')+'</li>';}).join('')+'</ul>';
  else h+='<p class="ar-note">'+BORE_TXT+' No vegetation stress zone within 200 m.</p>';
  h+='<p>'+boreLinks(p)+'</p><p class="ar-note">'+(p.status?'Status '+esc(String(p.status).toLowerCase())+'. ':'')+(p.rig_release_date?'Rig released '+esc(p.rig_release_date)+'. ':'')+'No score boost from bores.</p>';
  h+='<div class="ar-acts">'+favBtn({id:g.id,name:p.bore_name+' (bore '+p.bore_no+')',type:'bore',c:g.c,score:null,src:[p.state==='NSW'?'nsw_drill':'boreholes'],asof:p.asof||'2026-12-15',kind:p.state==='NSW'?'GSNSW drillhole':'GSQ borehole'})+'</div>';
  return h+asofLine(p.state==='NSW'?'GSNSW drillholes as of '+(p.asof||''):'GSQ borehole series as of 2026-12-15')+src([p.state==='NSW'?'nsw_drill':'boreholes'])+'</div>';}
function vegBores(a){if(!a.bores||!a.bores.length)return '';var B=boreAll();return '<div class="ar-vb" data-vb="1"><p><b>Bores near this zone</b> (within 200 m). '+BORE_TXT+'</p><ul class="ar-list">'+a.bores.map(function(x){var g=B.find(function(b){return b.b.id===x.bore;});if(!g)return '';var p=g.b.p;
    return '<li class="ar-rec"><button type="button" class="ar-act" data-sel="'+esc(g.id)+'">'+g.num+'</button> '+boreFacts(p)+' · '+(x.d===0?'collar inside the zone':x.d+' m away')+'<br>'+boreLinks(p)+'</li>';}).join('')+'</ul></div>';}
function secLava(){var R=last;if(!R.ex)return '<p class="ar-load">Loading lava flows…</p>';var a=lavaAll(),h='';
  h+='<p>'+(a.length?'<b>'+a.length+'</b> lava flow group'+(a.length===1?'':'s')+' in this area.':'<b>No mapped lava flow groups in this area</b> (GSQ 1:100k Tertiary basalt units Tv-SEQ and Tb-QLD, and NSW Seamless Geology Cenozoic basalts in the NSW corridor, checked).')+'</p>';
  if(a.length)h+=list('lava',a,function(g){var p=g.l.p;return rowSel(g.id,'<span class="ar-rk ar-rk-l">'+g.num+'</span><span class="ar-hn"><b>'+esc(p.lava_field)+'</b> · group '+esc(p.group_id)+' ('+esc(p.name)+') · unit '+esc(p.unit)+' · '+p.area_km2+' km² · MinOcc profile: '+lavaProfile(p)+lavaConnTxt(g.l)+'</span>');},'ol');
  h+='<p class="ar-note">Field grouping inferred (groups of the same unit within 2 km, likely remnants of one flow sheet). Gems in basalt are textbook potential, not recorded here. Lava connectivity (20261228d) feeds gem classes only (never gold): 0.05 × signal, where the signal is 1.0 on a flow with a GSQ MinOcc gem record within 5 km, 0.6·e^(−gap/2 km) for a sibling flow in the same field, 0.35·e^(−gap/2.5 km) for the same unit within 5 km, and 0.7·e^(−along/5 km) for alluvial classes on creeks downstream (QLD watercourses, walked downhill on the GA SRTM DEM). Capped at moderate and never applied on protected tenure (observe and identify only, specimen removal prohibited). If you tick "Let my finds adjust these scores", your own gem finds on a flow lift its connected flows and downstream cells in this panel only (on the phone; nothing is uploaded).</p>'+(R.ex.lava.conn?asofLine('Connectivity graph built '+R.ex.lava.conn.asof+' · '+R.ex.lava.conn.groups+' groups · '+R.ex.lava.conn.counts.field+' field, '+R.ex.lava.conn.counts.unit+' unit, '+R.ex.lava.conn.counts.down+' downstream links')+'<p class="ar-src ar-lavasrc">'+R.ex.lava.conn.sources.map(function(x){return esc(x.name)+' · '+esc(x.licence)+' · data as of '+esc(x.data_as_of);}).join('<br>')+'</p>':'');
  return h+src(a.some(function(g){return g.l.p.state==='NSW';})?['lava_groups','minocc','nsw_geol','nsw_minocc']:['lava_groups','minocc']);}
function lavaConnTxt(l){var c=l.conn;if(!c)return '';return ' · connectivity: '+c.nsib+' sibling flow'+(c.nsib===1?'':'s')+(c.sib.length?' (closest '+esc(c.sib[0].g)+', '+c.sib[0].km+' km)':'')+', '+c.down.length+' downstream flow'+(c.down.length===1?'':'s')+', '+c.dcells+' downstream model cell'+(c.dcells===1?'':'s')+', gem records within 5 km: '+c.gem5;}
function lavaProfile(p){var k=p.minocc_within_2km_by_commodity||{},i=p.minocc_inside_by_commodity||{},f=function(o){return Object.keys(o).map(function(x){return x.toLowerCase()+' '+o[x];}).join(', ');};return (Object.keys(i).length?'inside: '+esc(f(i)):'none inside')+'; within 2 km: '+(Object.keys(k).length?esc(f(k)):'none')+'; gem records: '+((p.minocc_gem_records||[]).length||'none');}
function sheetLava(g){var p=g.l.p;return '<div class="ar-sheet-b" data-sheet="'+esc(g.id)+'"><h4>'+g.num+' '+esc(p.lava_field)+' · '+esc(p.name)+'</h4><p>Group '+esc(p.group_id)+' · unit '+esc(p.unit)+' ('+esc((p.lith_summ||[]).join('; '))+', '+esc(String(p.age||'').toLowerCase())+') · '+p.area_km2+' km² · '+p.polygons+' polygon'+(p.polygons===1?'':'s')+' · near '+esc(p.nearest_town||'')+'</p>'+
  '<p><b>MinOcc profile:</b> '+lavaProfile(p)+'.'+(p.state==='NSW'?' Gem weight here: '+esc(p.gem_weight)+' ('+esc(p.gem_rule||'')+').':'')+'</p><p class="ar-pred"><b>Field grouping inferred.</b> Textbook potential, not recorded here: '+esc(p.inferred_minerals_lithology||'')+'.</p><p class="ar-note">No vents or plugs mapped and no ages, so no source ordering. MinOcc data to July 2020 (stale).</p>'+
  asofLine(p.state==='NSW'?'NSW Seamless Geology and NSW Mineral Occurrences fetched 2026-12-16':'GSQ detailed geology queried 2026-12-16; MinOcc newest record July 2020')+src(p.state==='NSW'?['lava_groups','nsw_geol','nsw_minocc']:['lava_groups','minocc'])+'</div>';}
function secPlans(){var R=last;if(!R.ex)return '<p class="ar-load">Loading…</p>';var P=R.ex.plans;if(!P)return '<p class="ar-none">This area is more than 8 km from Gympie PO, outside the Gympie goldfield mine-plan set.</p>';var M=P.meta,h='';
  h+='<p class="ar-pred"><b>Not georeferenced: plans aren&#39;t placed on the map yet.</b> They use local mine grids, so they have no map position and no erosion points.</p>';
  h+='<p><b>'+M.pdfs.toLocaleString('en-AU')+'</b> plans in GSQ '+esc(M.dataset)+' ('+esc(M.title)+'); <b>'+M.missing+'</b> of the '+M.index_rows.toLocaleString('en-AU')+' index rows have no scan. Area is '+(P.d_km?P.d_km+' km from':'over')+' Gympie PO. No PDFs are bundled in the app.</p>';
  h+='<h4>Downloaded and checked</h4><ol class="ar-list">'+P.downloaded.map(function(p){return '<li class="ar-rec ar-plan"><a href="'+esc(M.portal)+'" target="_blank" rel="noopener">Plan '+esc(p.no)+'</a> · '+esc(p.title)+' · '+esc(p.type)+src(['mine_plans'])+'</li>';}).join('')+'</ol>';
  var rf=P.plans.filter(function(p){return /reef|section|workings/i.test(p.title)&&!p.downloaded;});
  h+='<h4>Other plans in the set naming reefs, sections or workings ('+rf.length+')</h4>'+list('plans',rf.map(function(p){return {p:p};}),function(x){var p=x.p;return '<li class="ar-rec ar-plan"><a href="'+esc(M.portal)+'" target="_blank" rel="noopener">Plan '+esc(p.no)+'</a> · '+esc(p.title)+' · '+esc(p.type)+src(['mine_plans'])+'</li>';},'ol');
  return h+'<p class="ar-note">Plan links open the GSQ Open Data Portal dataset page for '+esc(M.dataset)+'. Originals: Exploration Data Centre, Zillmere.</p>'+src(['mine_plans']);}
function nextFrame(){return new Promise(function(ok){requestAnimationFrame(function(){setTimeout(ok,0);});});}
function surfStep(R){var A=R.area;return core('surface',{bb:A.bb,ring:A.ring}).then(function(s){return nextFrame().then(function(){return s;});}).then(function(s){if(R!==last||!s||!s.ok)return;var cv=document.createElement('canvas');cv.width=s.W;cv.height=s.H;var cx=cv.getContext('2d');
    cx.putImageData(new ImageData(new Uint8ClampedArray(s.rgba),s.W,s.H),0,0);R.surf={W:s.W,H:s.H,hist:s.hist,n:s.n,smin:s.smin,smax:s.smax,sigma:s.sigma_km};gfPins.surface(cv.toDataURL('image/png'),A.bb,R.surf);},function(e){R.surf={err:String(e&&e.message||e)};});}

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
  select:function(id){selectPin(id,'list');},pins:function(){return {hot:last?last.hot.slice(0,PIN_N).map(function(r,i){var p=predOf(r.id);return {id:'h:'+r.id,num:i+1,c:r.c,pc:p&&p.method!=='cell'?p.c:null,p:p};}):[],fos:fosAll(),veg:vegAll(),vein:veinAll(),expo:expoAll()};},
  snapshot:function(){var R=window.gfArea.last;if(!R)return null;return JSON.stringify({hot:R.hot,unworked:R.unworked,geo:R.on.geo&&R.on.geo.v,struct:R.on.struct&&R.on.struct.v});}};
})();
