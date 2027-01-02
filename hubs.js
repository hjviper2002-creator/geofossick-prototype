/* GeoFossick hub home shell + Earth hub (Phase 1, v=20261211p). Plan: specs/HUBS_BUILD_PLAN.md.
   Home (0) -> hub (1) -> subcategory (2) -> tool/map (3). Badges come from data/hubs.json only. No account, offline-first. */
(function(){
'use strict';
var V='20270102a';
var M=null, G=null, home=null, epanel=null, popup=null;
var BADGE={live:'Live',soon:'Coming soon',deferred:'Deferred',shelved:'Shelved'};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function ls(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d;}catch(e){return d;}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
function phone(){return window.matchMedia('(max-width: 700px)').matches;}
function H(){return (typeof HOT_BY_ID!=='undefined'?HOT_BY_ID:window.HOT_BY_ID)||{};}
function fmtB(b){return b>=1073741824?(b/1073741824).toFixed(2)+' GB':b>=1048576?(b/1048576).toFixed(1)+' MB':Math.round(b/1024)+' KB';}
function hub(id){return M&&M.hubs.find(function(h){return h.id===id;});}
/* 20270102a P2-7: "Live" is a release-status badge; offline it reads "Ready (offline)" so it is never mistaken for live data */
function liveTxt(){return navigator.onLine===false?'Ready (offline)':'Live';}
function badge(b){return '<span class="hb-badge hb-'+b+'"'+(b==='live'?' title="Available now (release status, not a live-data indicator)"':'')+'>'+(b==='live'?liveTxt():BADGE[b])+'</span>';}
function syncLive(){document.querySelectorAll('.hb-badge.hb-live').forEach(function(el){el.textContent=liveTxt();});}
window.addEventListener('online',syncLive);window.addEventListener('offline',syncLive);
/* ---------- routing ---------- */
function route(){var h=(location.hash||'').replace(/^#/,'');
  if(h.indexOf('map')===0){hide();return;}
  show();if(!M)return;var p=h.split('/');
  if(p[0]==='hub'&&hub(p[1])){if(p[2])renderSub(hub(p[1]),p[2]);else renderHub(hub(p[1]));}
  else if(p[0]==='packs')renderPacks();else renderHome();}
function go(h){location.hash=h;}
function show(){if(!home)return;home.hidden=false;document.body.classList.add('home-open');}
function hide(){if(!home)return;home.hidden=true;document.body.classList.remove('home-open');}
function toMap(){if((location.hash||'')!=='#map')location.hash='map';else hide();setTimeout(function(){if(window.map)map.resize();},50);}
/* ---------- views ---------- */
function shell(title,back,body){return '<div class="hb-top">'+(back!=null?'<button type="button" class="hb-back" data-go="'+back+'" aria-label="Back">‹</button>':'<span class="hb-logo">◆</span>')+
  '<h1>'+esc(title)+'</h1><button type="button" class="hb-map" data-act="map" aria-label="Open map">Map</button></div><div class="hb-body">'+body+'</div>';}
function card(o,attrs,extra,no){var dis=o.badge==='shelved';return '<'+(dis?'div':'button type="button"')+' class="hb-card'+(no?' hb-ix':'')+(dis?' hb-dis':'')+'" '+(dis?'aria-disabled="true"':attrs)+'>'+(no?'<span class="hb-no" aria-hidden="true">'+no+'</span>':'')+
  '<div class="hb-ct">'+(o.icon?'<span class="hb-ic">'+o.icon+'</span>':'')+'<b>'+esc(o.name)+'</b>'+badge(o.badge)+'</div><div class="hb-desc">'+esc(o.desc)+'</div><div class="hb-data"><i>Data:</i> '+esc(o.data)+'</div>'+(extra||'')+'</'+(dis?'div':'button')+'>';}
var ROMAN=['I','II','III','IV','V','VI','VII','VIII'];
function renderHome(){home.innerHTML=shell('GeoFossick',null,'<p class="hb-sub">Sheet index · Queensland</p><p class="hb-lead">Choose a hub. Works offline for the areas and layers you have opened or downloaded as packs; no account needed.</p><div class="hb-grid hb-index">'+
  M.hubs.map(function(h,i){return card(h,'data-go="hub/'+h.id+'"',h.phase?'<div class="hb-ph">Phase '+h.phase+'</div>':'',ROMAN[i]);}).join('')+'</div>'+
  '<div class="hb-key"><b>Land access key</b><span><i class="av-sw av-sw-prot"></i>Protected / private: observe only</span><span><i class="av-sw av-sw-avoid"></i>Avoid: no-go for routing</span></div>'+
  '<button type="button" class="hb-packs" data-go="packs">Offline packs and 5 GB budget</button>'+(window.gfEngine?'<div class="gf-suite-box"><span class="gf-suite-lbl">App suite (shared core &amp; 5 GB cache)</span>'+window.gfEngine.renderSuiteSwitcherHtml('geofossick')+'</div>':''))+'<div class="hb-dock"><button type="button" class="hb-open" data-act="map">Open map</button></div>';home.dataset.view='home';}
function appLink(o){return o&&o.app?'<a class="hb-app" href="'+esc(o.app.href)+'">'+esc(o.app.label)+' ›</a>':'';}
function renderHub(h){var body='<p class="hb-lead">'+esc(h.desc)+'</p>'+badge(h.badge)+appLink(h)+'<div class="hb-grid">'+h.subs.map(function(s){
    var live=h.badge==='live'||s.badge==='live';return card(s,'data-go="hub/'+h.id+'/'+s.id+'"',s.gaps?'<ul class="hb-gaps">'+s.gaps.map(function(g){return '<li>'+esc(g)+'</li>';}).join('')+'</ul>':'');}).join('')+'</div>';
  if(h.badge!=='live')body+='<p class="hb-soon">'+esc(h.name)+' is planned for Phase '+h.phase+'. '+(h.subs.some(function(x){return x.badge==='live';})?'Cards marked Live work now; the others are placeholders.':'These cards are placeholders.')+'</p>';
  home.innerHTML=shell(h.name,'home',body);home.dataset.view='hub-'+h.id;}
function renderSub(h,sid){var s=h.subs.find(function(x){return x.id===sid;});if(!s)return renderHub(h);var body='<p class="hb-lead">'+esc(s.desc)+'</p>'+badge(s.badge)+'<div class="hb-data"><i>Data:</i> '+esc(s.data)+'</div>';
  if(s.app)body+=appLink(s);
  if(s.tools&&s.badge==='live')body+='<div class="hb-tools">'+s.tools.map(function(t){return '<button type="button" class="hb-tool" data-tool="'+t.id+'">'+esc(t.name)+' ›</button>';}).join('')+'</div>';
  else if(!s.app)body+='<div class="hb-placeholder">'+(s.badge==='deferred'?'Deferred: not implemented and not scheduled.':'Coming soon (Phase '+h.phase+'). Not built yet.')+'</div>';
  if(s.gaps)body+='<div class="hb-gapbox"><b>Known gaps</b><ul>'+s.gaps.map(function(g){return '<li>'+esc(g)+'</li>';}).join('')+'</ul></div>';
  home.innerHTML=shell(s.name,'hub/'+h.id,body);home.dataset.view='sub-'+h.id+'-'+sid;}
var P=null,PK='gf-packs-v1',dl={};
function packState(){return ls('gfPacks',{});}
function earthPackBytes(){var s=packState(),t=0;for(var k in s)t+=(s[k].bytes||0)-(s[k].hbytes||0);return t;}
function heritagePackBytes(){var s=packState(),t=0;for(var k in s)t+=s[k].hbytes||0;return t;}
function renderPacks(){var b=M.budget,tot=b.total_bytes;
  var body='<p class="hb-lead">Download an area to use it with no signal. Packs are kept in this browser\'s Cache Storage until you delete them. No account.</p><div class="pk-meter"><div id="pk-bar" style="width:0.5%"></div></div><div class="hb-data"><span id="pk-est">measuring storage…</span></div>'+
   '<table class="pk-t"><tr><th>Allocation</th><th>Target</th><th>Measured</th></tr>'+b.split.map(function(s){var m=s.measured_bytes+(s.id==='earth'?earthPackBytes():s.id==='headroom'?heritagePackBytes():0);return '<tr><td>'+esc(s.name)+'</td><td>'+s.alloc_gb+' GB</td><td>'+(m?fmtB(m):'—')+'</td></tr>';}).join('')+'</table><div class="hb-note pk-skyn" id="pk-sky">Sky caches: measuring…</div><div class="hb-note">Earth measured = bundled Earth data + downloaded area packs. Headroom measured = downloaded Heritage and History items (photos and records), which are counted against the 0.4 GB headroom, not Trail. '+esc(b.note)+'</div><h3>Area packs</h3><div id="pk-list">Loading…</div>';
  home.innerHTML=shell('Offline packs','home',body);home.dataset.view='packs';
  skyBytes().then(function(x){var e=document.getElementById('pk-sky');if(e)e.innerHTML='Sky and satellite caches (headroom): radar loop '+fmtB(x[0])+' of 1 MB cap, Sentinel-2 tiles '+fmtB(x[1])+' of 20 MB cap, SILO rainfall pack 1.1 MB when opened, methane plumes under 1 KB. Rolling expiry: radar 24 h, satellite 30 days.'+(window.gfSrc?gfSrc(['rainviewer','silo','s2_dea','mars']):'');});
  usage().then(function(u){var e=document.getElementById('pk-est');if(e)e.textContent='Storage used by this site: '+fmtB(u)+' of 5 GB budget';var br=document.getElementById('pk-bar');if(br)br.style.width=Math.max(.5,u/tot*100).toFixed(2)+'%';});
  loadPacks().then(drawPacks);}
function loadPacks(){return P?Promise.resolve(P):fetch('data/packs.json?v='+V).then(function(r){return r.json();}).then(function(j){P=j;return j;});}
function drawPacks(){var el=document.getElementById('pk-list');if(!el)return;var st=packState();
  el.innerHTML='<div class="hb-note">'+esc(P.note)+' DEM: '+esc(P.dem_source.name)+' ('+esc(P.dem_source.licence)+').</div>'+P.packs.map(function(p){var s=st[p.id],d=dl[p.id];
    return '<div class="pk-area" data-pack="'+p.id+'"><b>'+esc(p.name)+'</b> '+badge(s?'live':'soon').replace('Coming soon','Not downloaded').replace('>Live<','>Downloaded<')+
     '<div class="hb-note">'+(p.in_square?'Inside the focus square':'Outside the focus square (extra area)')+' · '+p.dem.tiles.length+' terrain tiles (z'+p.dem.zooms[0]+'–'+p.dem.zooms[1]+') '+fmtB(p.dem.bytes)+' + vector '+fmtB(p.vector.bytes)+' ('+p.vector.mines+' mine points, '+p.vector.lidar+' LiDAR candidates, '+p.vector.minocc+' MinOcc, '+p.vector.cells+' cells)'+(p.trails?' + graded-track data '+fmtB(p.trails.bytes):'')+(p.heritage?' · heritage '+p.heritage.sites+' sites, '+p.heritage.images.length+' photos '+fmtB(p.heritage.bytes)+' (headroom)':'')+'</div>'+
     '<div class="hb-note"><b>Measured size: '+fmtB(p.bytes)+'</b>'+(s?' · downloaded '+fmtB(s.bytes)+' on '+new Date(s.t).toLocaleDateString():'')+'</div>'+
     (d?'<div class="pk-prog"><div style="width:'+(d.done/d.total*100).toFixed(1)+'%"></div></div><div class="hb-note">'+d.done+' / '+d.total+(d.err?' · '+d.err+' failed':'')+'</div>':'')+
     '<div class="ep-row"><button type="button" class="pk-dl" data-pk="'+p.id+'"'+(d?' disabled':'')+'>'+(s?'Re-download':'Download')+'</button>'+(s?'<button type="button" class="pk-del" data-pk="'+p.id+'">Delete</button>':'')+'</div><div class="pk-msg hb-warn" hidden></div>'+(window.gfSrc?gfSrc(['dem','amp_b','lidar','region_minocc','hotspot'].concat(p.trails?['qpws_tr','qroads','osm_tr']:[])):'')+'</div>';}).join('');}
function skyBytes(){function one(n){return window.caches?caches.open(n).then(function(c){return c.keys().then(function(ks){return Promise.all(ks.map(function(k){return c.match(k).then(function(r){return r?r.clone().blob().then(function(b){return b.size;}):0;});}));});}).then(function(a){return a.reduce(function(x,y){return x+y;},0);}).catch(function(){return 0;}):Promise.resolve(0);}return Promise.all([one('gf-sky-v1'),one('gf-sat-v1')]);}
function usage(){return (navigator.storage&&navigator.storage.estimate?navigator.storage.estimate().then(function(e){return e.usage||0;}):measureCache()).catch(function(){return 0;});}
function packUrls(p){var u=p.dem.tiles.map(function(t){return p.dem.url.replace('{z}',t[0]).replace('{x}',t[1]).replace('{y}',t[2]);});u.push(new URL(p.vector.url,location.href).href);if(window.gfGrid)u=u.concat(gfGrid.urlsFor(p.bbox));if(p.trails)u.push(new URL(p.trails.url+'?v='+V,location.href).href);return u.concat(herUrls(p));}
function herUrls(p){if(!p.heritage)return [];return [p.heritage.url].concat(p.heritage.images).map(function(x){return new URL(x,location.href).href;});}
function downloadPack(id){var p=P.packs.find(function(x){return x.id===id;});var box=document.querySelector('[data-pack="'+id+'"] .pk-msg');
  var earthAlloc=M.budget.split.find(function(s){return s.id==='earth';}),earthNow=earthAlloc.measured_bytes+earthPackBytes()-((packState()[id]||{}).bytes||0);
  var hrAlloc=M.budget.split.find(function(s){return s.id==='headroom';}),hb=p.heritage?p.heritage.bytes:0,hrNow=hrAlloc.measured_bytes+heritagePackBytes()-((packState()[id]||{}).hbytes||0);
  if(hb&&hrNow+hb>hrAlloc.alloc_gb*1073741824){if(box){box.hidden=false;box.textContent='Refused: heritage items in this pack would take the headroom past its '+hrAlloc.alloc_gb+' GB allocation.';}return Promise.resolve(false);}
  if(earthNow+p.bytes>earthAlloc.alloc_gb*1073741824){if(box){box.hidden=false;box.textContent='Refused: this pack would take Earth past its '+earthAlloc.alloc_gb+' GB allocation.';}return Promise.resolve(false);}
  return canDownload(p.bytes+hb).then(function(c){if(!c.ok){if(box){box.hidden=false;box.textContent=c.reason;}return false;}
    var urls=packUrls(p),hset=herUrls(p),d=dl[id]={done:0,total:urls.length,err:0},bytes=0,hbytes=0,i=0;drawPacks();
    return caches.open(PK).then(function(cache){function next(){if(i>=urls.length)return Promise.resolve();var u=urls[i++];
        return fetch(u,{mode:'cors',cache:'no-cache'}).then(function(r){if(!r.ok)throw new Error(r.status);return r.blob().then(function(bl){bytes+=bl.size;if(hset.indexOf(u)>=0)hbytes+=bl.size;return cache.put(u,new Response(bl,{headers:{'Content-Type':r.headers.get('Content-Type')||'application/octet-stream'}}));});}).catch(function(){d.err++;}).then(function(){d.done++;if(d.done%10===0||d.done===d.total)drawPacks();return next();});}
      var w=[];for(var k=0;k<8;k++)w.push(next());return Promise.all(w);}).then(function(){var s=packState();s[id]={bytes:bytes,hbytes:hbytes,t:Date.now(),tiles:p.dem.tiles.length,errors:d.err};lsSet('gfPacks',s);delete dl[id];if(home.dataset.view==='packs')renderPacks();window.__packDone=id;return true;});});}
/* 20270102a: size preview before a hub pack download (core/dlpreview.js) */
function previewPack(id){var DPV=window.gfDlPreview,p=P.packs.find(function(x){return x.id===id;});if(!DPV||!p)return Promise.resolve(true);
  var vb=(p.vector&&p.vector.bytes)||0,tb=(p.trails&&p.trails.bytes)||0,hb=(p.heritage&&p.heritage.bytes)||0,db=(p.dem&&p.dem.bytes)||Math.max(0,p.bytes-vb-tb);
  return DPV.confirm({title:p.name+' hub pack',tiles:db,features:vb+tb,places:hb,counts:{tiles:p.dem.tiles.length,features:(p.vector?1:0)+(p.trails?1:0),places:p.heritage?p.heritage.sites:0},
    basis:{tiles:'terrain elevation tiles z'+p.dem.zooms.join('–')+' (measured)',features:'mines, MinOcc, prediction cells'+(p.trails?' and tracks':'')+' (measured)',places:p.heritage?'heritage sites and photos':'None'}});}
function deletePack(id){var p=P.packs.find(function(x){return x.id===id;});return caches.open(PK).then(function(c){return Promise.all(packUrls(p).map(function(u){return c.delete(u);}));}).then(function(){var s=packState();delete s[id];lsSet('gfPacks',s);renderPacks();});}
function measureCache(){if(!window.caches)return Promise.resolve(0);return caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.open(k).then(function(c){return c.keys().then(function(rs){return Promise.all(rs.map(function(r){return c.match(r).then(function(x){return x?x.clone().blob().then(function(bl){return bl.size;}):0;});}));});});}));}).then(function(a){return [].concat.apply([],a).reduce(function(x,y){return x+y;},0);}).catch(function(){return 0;});}
/* refusal rule: storage used + requested must stay within 5 GB */
function canDownload(bytes){return usage().then(function(used){var ok=used+bytes<=M.budget.total_bytes;return {ok:ok,used:used,after:used+bytes,limit:M.budget.total_bytes,reason:ok?'':'Refused: this download would take the offline cache past 5 GB.'};});}
/* ---------- Earth tools ---------- */
function ensureLayer(id){var o=(typeof ovById==='function')?ovById(id):null;if(!o||o.visible)return;var dot=document.getElementById('dot-'+id),cb=dot&&dot.parentNode.querySelector('input[type=checkbox]');if(cb){if(!cb.checked)cb.click();}else if(typeof toggle==='function')toggle(o,true);}
function closePanel(){if(epanel){epanel.hidden=true;document.body.classList.remove('earth-open');}}
function openPanel(title,html,src){if(window.gfRoute&&gfRoute.isOpen())gfRoute.close();if(window.gfList&&gfList.isOpen())gfList.close();
  epanel.innerHTML='<div class="ep-head"><b>'+esc(title)+'</b><button type="button" class="ep-x" aria-label="Close">×</button></div><div class="ep-body">'+html+(src&&window.gfSrc?gfSrc(src):'')+'</div>';epanel.hidden=false;document.body.classList.add('earth-open');}
function collapseMenu(){if(phone()&&!document.body.classList.contains('panel-collapsed')){var pt=document.getElementById('panelToggle');if(pt)pt.click();}}
function runTool(t){toMap();setTimeout(function(){
  if(t==='map'){collapseMenu();ensureLayer('hotspot');ensureLayer('unworked');closePanel();map.fitBounds([[152.55,-26.95],[153.15,-26.05]],{padding:30,duration:0});}
  else if(t==='list'){closePanel();window.gfList&&gfList.open();}
  else if(t==='search'){closePanel();if(document.body.classList.contains('panel-collapsed')){var pt=document.getElementById('panelToggle');if(pt)pt.click();}var i=document.getElementById('srchInput');if(i)i.focus();}
  else if(t==='route'){closePanel();window.gfRoute&&gfRoute.open();}
  else if(t==='goldrank'){collapseMenu();goldRank();}
  else if(t==='grid'){collapseMenu();gridTool();}
  else if(t==='findlog'){collapseMenu();loadFind('checkin');}
  else if(t==='worked'){collapseMenu();loadFind('worked');}
  else if(t==='routebuilder'){collapseMenu();loadRB();}
  else if(t==='minesmap'){collapseMenu();minesMap();}
  else if(t==='minesafety'){collapseMenu();minesMap(true);minesSafety();}
  else if(t==='heritage'){collapseMenu();loadHeritage();}
  else if(/^safety-/.test(t)){collapseMenu();closePanel();loadSafety(t.slice(7));}
  else if(/^sky-/.test(t)){collapseMenu();closePanel();if(window.gfSky)gfSky.open(t.slice(4));}
  else if(/^trr-/.test(t)){collapseMenu();closePanel();if(window.gfTrailRouter){var mo=t.slice(4);if(mo==='back'){gfTrailRouter.open('walk');gfTrailRouter.getMeBack();}else gfTrailRouter.open(mo);}}
  else if(/^trail-/.test(t)){collapseMenu();closePanel();if(window.gfTrails){var ty=t.slice(6);if(map.getZoom()<11){var c=map.getCenter();map.jumpTo({center:c,zoom:11});}gfTrails.open([ty]);}}
  window.__hubTool=t;},60);}
/* Heritage and History is lazy-loaded: its code and data are fetched only when the card is opened (keeps startup and the terrain viewer smooth). */
var flP=null,rbP=null;function loadPersonal(){return loadScript('personal.js?v='+V);}
function loadFind(v){flP=flP||loadPersonal().then(function(){return loadScript('findlog.js?v='+V);});return flP.then(function(){return gfFind.open(v);}).catch(function(e){flP=null;openPanel('Find log','<div class="hb-warn">Could not load ('+esc(e&&e.message||e)+').</div>');});}
function loadRB(){rbP=rbP||(flP||loadPersonal()).then(function(){return loadScript('routebuilder.js?v='+V);});return rbP.then(function(){return gfRB.open();}).catch(function(e){rbP=null;openPanel('Route builder','<div class="hb-warn">Could not load ('+esc(e&&e.message||e)+').</div>');});}
window.gfGroundCells=function(){var c=G&&G.cells||null;if(c&&window.gfGrid){var g=gfGrid.cells();if(Object.keys(g).length)c=Object.assign({},c,g);}return c;};window.gfLoadSafety=function(v){return loadSafety(v);};
function ciFab(){if(document.getElementById('gf-ci-fab'))return;var b=document.createElement('button');b.type='button';b.id='gf-ci-fab';b.className='gf-ci-fab';b.setAttribute('aria-label','Check in here (find log)');b.title='Check in here';b.innerHTML='📍<span>Check in</span>';
  b.onclick=function(){collapseMenu();loadFind('checkin').then(function(){if(window.gfFind)gfFind.gps();});};document.body.appendChild(b);}
/* Search this area (v=20270102a): the map button is created here; areasearch.js is lazy-loaded on the first tap (code only, precached for offline). */
var arP=null;function loadArea(){arP=arP||loadScript('areasearch.js?v='+V);return arP.then(function(){return window.gfArea;}).catch(function(e){arP=null;openPanel('Search this area','<div class="hb-warn">Could not load ('+esc(e&&e.message||e)+').</div>');throw e;});}
function areaFab(){if(document.getElementById('gf-area-fab'))return;var b=document.createElement('button');b.type='button';b.id='gf-area-fab';b.className='gf-area-fab';b.setAttribute('aria-label','Search this area: rate the part of the map on screen');b.innerHTML='<span aria-hidden="true" class="gf-area-ico"><svg viewBox="0 0 24 24" width="20" height="20"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M15.5 15.5 21 21" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></span><span>Search this area</span>';
  b.onclick=function(){collapseMenu();closePanel();loadArea().then(function(A){if(A)A.search();}).catch(function(){});};document.body.appendChild(b);
  var f=document.createElement('button');f.type='button';f.id='gf-fav-fab';f.className='gf-fav-fab';f.setAttribute('aria-label','Favourite lists');f.setAttribute('data-favopen','1');f.innerHTML='<span aria-hidden="true">☆</span><span>Lists</span>';document.body.appendChild(f);}
var herP=null;function loadScript(src){return new Promise(function(ok,no){var e=document.createElement('script');e.src=src;e.onload=ok;e.onerror=no;document.head.appendChild(e);});}
var sfP=null;function loadSafety(v){sfP=sfP||loadScript('safety.js?v='+V);return sfP.then(function(){gfSafety.open(v);}).catch(function(e){openPanel('Safety and planning','<div class="hb-warn">Could not load ('+esc(e&&e.message||e)+').</div>');});}
function loadHeritage(){herP=herP||loadScript('heritage_config.js?v='+V).catch(function(){}).then(function(){return loadScript('heritage.js?v='+V);});
  return herP.then(function(){return gfHeritage.open();}).catch(function(e){openPanel('Heritage and History','<div class="hb-warn">Could not load heritage data ('+esc(e&&e.message||e)+').</div>');});}
function goldRank(){var rows=Object.values(G.cells).filter(function(r){return r.gold;}).sort(function(a,b){return a.gold.rank-b.gold.rank;});
  openPanel('Ranked gold cells ('+rows.length+')','<div class="hb-note">Ranked from the shared ground cell record: creek position, gold occurrences within 2 km, AMP workings within 1 km (bundled for the whole focus square). Three factors for every cell, equal weights; model output, not a guarantee.</div><ol class="gr-list">'+rows.map(function(r){var g=r.gold;
   return '<li data-id="'+r.id+'"><button type="button" class="gr-go" data-id="'+r.id+'"><b>#'+g.rank+' '+esc(r.name||r.id)+'</b> <span class="gr-s">'+g.rank_score.toFixed(2)+'</span><br><small>'+esc(r.kind==='unworked'?'Unworked':'Hotspot')+' · creek '+g.creek_position+' · gold occ '+r.minocc.gold_within_2km+' within 2 km · workings '+(g.workings_nearby==null?'n/a':r.workings.within_1km)+' · '+esc((r.geology||{}).dom_rock||'')+'</small></button><button type="button" class="gr-rt" data-id="'+r.id+'">Route here</button></li>';}).join('')+'</ol>',['hotspot','unworked','geology','region_minocc','amp_b']);}
var GRID=null;
function gridTool(){var c=map.getCenter(),grids=ls('gfDetGrids',[]);
  openPanel('Detector search grid','<div class="hb-note">Lays a 40 × 40 m patch at the map centre with 2 m lanes. Tap a lane to mark it covered. Saved on this phone.</div><div class="ep-row"><button type="button" data-g="new">Lay grid at map centre</button><button type="button" data-g="clear">Clear grids</button></div><div id="grid-lanes"></div><div class="hb-note">Saved grids: '+grids.length+'</div>','user');
  if(grids.length){GRID=grids[grids.length-1];drawGrid();}}
function gridGeo(g){var la=g.c[1],lo=g.c[0],dy=1/110540,dx=1/(111320*Math.cos(la*Math.PI/180)),h=g.size/2,f=[];
  for(var i=0;i<g.n;i++){var x=-h+g.sp*(i+.5);f.push({type:'Feature',properties:{i:i,cov:g.cov.indexOf(i)>=0},geometry:{type:'LineString',coordinates:[[lo+x*dx,la-h*dy],[lo+x*dx,la+h*dy]]}});}
  f.push({type:'Feature',properties:{i:-1},geometry:{type:'LineString',coordinates:[[lo-h*dx,la-h*dy],[lo+h*dx,la-h*dy],[lo+h*dx,la+h*dy],[lo-h*dx,la+h*dy],[lo-h*dx,la-h*dy]]}});return {type:'FeatureCollection',features:f};}
function drawGrid(){if(!GRID)return;var d=gridGeo(GRID);if(map.getSource('gf-grid'))map.getSource('gf-grid').setData(d);else{map.addSource('gf-grid',{type:'geojson',data:d});
  map.addLayer({id:'gf-grid',type:'line',source:'gf-grid',paint:{'line-color':['case',['==',['get','i'],-1],'#ffd43b',['get','cov'],'#37b24d','#ffffff'],'line-width':['case',['get','cov'],4,2],'line-opacity':.9}});}
  var L=document.getElementById('grid-lanes');if(L){L.innerHTML='<div class="hb-note">'+GRID.cov.length+' of '+GRID.n+' lanes covered</div><div class="gl">'+Array.from({length:GRID.n},function(_,i){return '<button type="button" class="gl-l'+(GRID.cov.indexOf(i)>=0?' on':'')+'" data-lane="'+i+'">'+(i+1)+'</button>';}).join('')+'</div>';}}
/* hand-off from Search this area: centre a new 40 m detector grid on a gold cell */
function layGridAt(c){map.jumpTo({center:c,zoom:Math.max(map.getZoom(),18.5)});gridTool();GRID={id:Date.now().toString(36),c:[c[0],c[1]],size:40,sp:2,n:20,cov:[],t:Date.now()};saveGrid();drawGrid();window.__gridAt=GRID.c;return GRID;}
function saveGrid(){var gs=ls('gfDetGrids',[]);var k=gs.findIndex(function(g){return g.id===GRID.id;});if(k>=0)gs[k]=GRID;else gs.push(GRID);lsSet('gfDetGrids',gs);}
function findLog(){var L=ls('gfFindLog',[]);
  openPanel('Find log','<div class="hb-note">Tags for weight and material. Saved on this phone; not shown on the map. Location = map centre unless you tap “Use GPS”.</div>'+
   '<div class="ep-form"><label>Material <select id="fl-mat"><option>Gold</option><option>Sapphire</option><option>Zircon</option><option>Topaz</option><option>Agate</option><option>Quartz</option><option>Other</option></select></label>'+
   '<label>Weight (g) <input id="fl-w" type="number" min="0" step="0.01" inputmode="decimal"></label><label>Notes <input id="fl-n" type="text"></label>'+
   '<div class="ep-row"><button type="button" data-f="gps">Use GPS</button><button type="button" data-f="save">Save find</button><button type="button" data-f="export">Export JSON</button></div><div id="fl-loc" class="hb-note"></div></div>'+
   '<ol class="fl-list">'+L.slice().reverse().map(function(f){return '<li><b>'+esc(f.material)+'</b> '+(f.weight_g!=null?f.weight_g+' g':'')+' · '+esc(f.date)+'<br><small>'+f.lat.toFixed(5)+', '+f.lon.toFixed(5)+(f.cell?' · '+esc(f.cell):'')+(f.notes?' · '+esc(f.notes):'')+'</small></li>';}).join('')+'</ol>','user');}
var flPos=null;
function nearestCell(lat,lon){var best=null,bd=1e9;Object.values(G.cells).forEach(function(r){var d=Math.hypot((r.c[0]-lon)*Math.cos(lat*Math.PI/180),r.c[1]-lat);if(d<bd){bd=d;best=r;}});return bd*111<0.3?best:null;}
function minesMap(quiet){var d=window.__minesData;var add=function(gj){window.__minesData=gj;var st=G.meta.stay_back_m;
   if(!map.getSource('gf-mines')){var buf={type:'FeatureCollection',features:gj.features.map(function(f){var c=f.geometry.coordinates,la=c[1],r=st,pts=[];for(var i=0;i<=24;i++){var a=i/24*2*Math.PI;pts.push([c[0]+r*Math.cos(a)/(111320*Math.cos(la*Math.PI/180)),la+r*Math.sin(a)/110540]);}return {type:'Feature',properties:f.properties,geometry:{type:'Polygon',coordinates:[pts]}};})};
     map.addSource('gf-mines-buf',{type:'geojson',data:buf});map.addSource('gf-lidcov',{type:'geojson',data:'data/region_lidar_coverage.geojson?v='+V});map.addLayer({id:'gf-lidcov',type:'line',source:'gf-lidcov',paint:{'line-color':'#9c36b5','line-width':1,'line-opacity':.6}});map.addSource('gf-mines',{type:'geojson',data:gj});
     map.addLayer({id:'gf-mines-buf',type:'fill',source:'gf-mines-buf',minzoom:14,paint:{'fill-color':'#e03131','fill-opacity':.12}});
     map.addLayer({id:'gf-mines-buf-l',type:'line',source:'gf-mines-buf',minzoom:14,paint:{'line-color':'#e03131','line-width':1,'line-dasharray':[2,2]}});
     map.addLayer({id:'gf-mines',type:'circle',source:'gf-mines',paint:{'circle-radius':['interpolate',['linear'],['zoom'],10,2.5,16,7],
       'circle-color':['case',['==',['get','k'],'lidar'],'rgba(0,0,0,0)',['==',['get','collapse'],'Open/Exposed'],'#e03131',['==',['get','collapse'],'Collapsed/Infilled'],'#f08c00','#868e96'],
       'circle-stroke-color':['case',['==',['get','k'],'lidar'],'#9c36b5','#fff'],'circle-stroke-width':['case',['==',['get','k'],'lidar'],2,1]}});
     map.on('click','gf-mines',function(e){var p=e.features[0].properties;if(popup)popup.remove();
       var h=p.k==='lidar'?'<b>LiDAR shaft candidate</b><div class="hb-warn">Candidate, not confirmed</div>Depression '+p.depth_m+' m deep, '+p.area_m2+' m², score '+p.score+'<br>'+esc(p.cls):
         '<b>'+esc(p.type)+'</b> (AMP '+esc(p.id)+')<br>Collapse status: <b>'+esc(p.collapse)+'</b><br>Remediation: '+esc(p.rem||'unknown')+(p.lidar_match?'<br>Matches a LiDAR depression':'');
       popup=new maplibregl.Popup({maxWidth:'260px'}).setLngLat(e.lngLat).setHTML('<div class="mn-pop">'+h+'<div class="hb-note">Stay back '+st+' m (placeholder until a Department figure is found). Old workings can collapse without warning.</div>'+(window.gfSrc?gfSrc(p.k==='lidar'?'lidar':'amp_b'):'')+'</div>').addTo(map);});}
   else{['gf-mines','gf-mines-buf','gf-mines-buf-l','gf-lidcov'].forEach(function(l){map.setLayoutProperty(l,'visibility','visible');});}
   if(!quiet){var B=(gj.meta&&gj.meta.bounds)||[152.65,-26.2,152.74,-26.1];map.fitBounds([[B[0],B[1]],[B[2],B[3]]],{padding:10,duration:0});}
   if(!quiet)openPanel('Historic mines and workings',legendHtml(gj),['amp_b','lidar','lidcov']);};
  if(d)add(d);else fetch('data/historic_mines.geojson?v='+V).then(function(r){return r.json();}).then(add);}
function legendHtml(gj){var c={open:0,col:0,unk:0,lid:0};gj.features.forEach(function(f){var p=f.properties;if(p.k==='lidar')c.lid++;else if(p.collapse==='Open/Exposed')c.open++;else if(p.collapse==='Collapsed/Infilled')c.col++;else c.unk++;});
  return '<div class="mn-leg"><div><i class="mk" style="background:#e03131"></i>Open/exposed: '+c.open+'</div><div><i class="mk" style="background:#f08c00"></i>Collapsed/infilled: '+c.col+'</div><div><i class="mk" style="background:#868e96"></i>Status unknown: '+c.unk+'</div><div><i class="mk" style="border:2px solid #9c36b5"></i>LiDAR candidates (not confirmed): '+c.lid+'</div><div><i class="mk" style="background:#e0313133;border:1px dashed #e03131"></i>Stay-back '+G.meta.stay_back_m+' m (placeholder, zoom 14+)</div></div>'+
   '<div class="hb-note">Mine points cover the whole focus square plus Stanthorpe and the NSW corridor (NSW workings come from GSNSW mineral occurrence work descriptions; NSW publishes no open collapse status, so they show "Not recorded" and are never Avoid zones). LiDAR candidates exist only where depression detection has been run (Gympie 1 m windows); the purple outline is where LiDAR exists ('+(window.gfRegion?Math.round(gfRegion.lidar.frac_of_land*100)+'% of the square\'s land':'')+'). No candidates are shown where LiDAR has not been processed. Source: '+esc(gj.meta&&gj.meta.source)+'.</div>';}
function minesSafety(){var gj=window.__minesData;openPanel('Collapse status and stay-back guide','<ul class="mn-guide"><li><b>Open/exposed</b>: an unprotected opening. Never approach the collar.</li><li><b>Collapsed/infilled</b>: may still subside; ground near it can be hollow.</li><li><b>Unknown</b>: treat as open.</li><li><b>LiDAR candidate</b>: a depression in the terrain model that may be a shaft. Candidate, not confirmed.</li></ul><div class="hb-warn">Stay-back distance '+G.meta.stay_back_m+' m is a placeholder until a Department figure is found.</div>'+(gj?legendHtml(gj):''),['amp_b','lidar','lidcov']);}
/* ---------- events ---------- */
function onHome(e){var pk=e.target.closest('.pk-dl,.pk-del');if(pk){if(pk.classList.contains('pk-dl')){var pid=pk.dataset.pk;previewPack(pid).then(function(ok){if(ok)downloadPack(pid);});}else deletePack(pk.dataset.pk);return;}var b=e.target.closest('[data-go],[data-act],[data-tool]');if(!b||b.getAttribute('aria-disabled'))return;
  if(b.dataset.go!=null)go(b.dataset.go);else if(b.dataset.act==='map')toMap();else if(b.dataset.tool)runTool(b.dataset.tool);}
function onPanel(e){var b=e.target.closest('button');if(!b)return;
  if(b.classList.contains('ep-x')){closePanel();return;}
  if(b.classList.contains('gr-go')){var r=G.cells[b.dataset.id];map.jumpTo({center:r.c,zoom:15});var p=H()[r.id];if(p&&typeof openHot==='function'){if(phone())closePanel();openHot([p]);}return;}
  if(b.classList.contains('gr-rt')){var q=H()[b.dataset.id];if(q&&window.gfRoute){closePanel();gfRoute.addCellStop(q);gfRoute.open();}return;}
  if(b.dataset.g==='new'){var c=map.getCenter();GRID={id:Date.now().toString(36),c:[c.lng,c.lat],size:40,sp:2,n:20,cov:[],t:Date.now()};if(map.getZoom()<18)map.jumpTo({zoom:18.5});saveGrid();drawGrid();return;}
  if(b.dataset.g==='clear'){lsSet('gfDetGrids',[]);GRID=null;if(map.getLayer('gf-grid')){map.removeLayer('gf-grid');map.removeSource('gf-grid');}gridTool();return;}
  if(b.dataset.lane!=null&&GRID){var i=+b.dataset.lane,k=GRID.cov.indexOf(i);if(k>=0)GRID.cov.splice(k,1);else GRID.cov.push(i);saveGrid();drawGrid();return;}
  if(b.dataset.f==='gps'){var el=document.getElementById('fl-loc');el.textContent='Getting GPS…';navigator.geolocation&&navigator.geolocation.getCurrentPosition(function(p){flPos={lat:p.coords.latitude,lon:p.coords.longitude};el.textContent='GPS '+flPos.lat.toFixed(5)+', '+flPos.lon.toFixed(5);},function(){el.textContent='No GPS fix; map centre will be used.';},{timeout:15000,enableHighAccuracy:true});return;}
  if(b.dataset.f==='save'){var c2=map.getCenter(),pos=flPos||{lat:c2.lat,lon:c2.lng},w=parseFloat(document.getElementById('fl-w').value),cell=nearestCell(pos.lat,pos.lon);
    var L=ls('gfFindLog',[]);L.push({id:Date.now().toString(36),date:new Date().toISOString().slice(0,10),material:document.getElementById('fl-mat').value,weight_g:isNaN(w)?null:w,notes:document.getElementById('fl-n').value,lat:pos.lat,lon:pos.lon,cell:cell?cell.id:null,geology:cell&&cell.geology?cell.geology.ru_name:null,tags:['weight','material']});lsSet('gfFindLog',L);flPos=null;findLog();return;}
  if(b.dataset.f==='export'){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(ls('gfFindLog',[]),null,1)],{type:'application/json'}));a.download='geofossick_finds.json';document.body.appendChild(a);a.click();setTimeout(function(){a.remove();},300);}}
/* ---------- init ---------- */
function init(){home=document.createElement('div');home.id='gf-home';home.setAttribute('role','dialog');home.setAttribute('aria-label','GeoFossick home');home.hidden=true;document.body.appendChild(home);home.addEventListener('click',onHome);
  epanel=document.createElement('div');epanel.id='earth-panel';epanel.hidden=true;document.body.appendChild(epanel);epanel.addEventListener('click',onPanel);
  new MutationObserver(function(){var b=document.body.classList;if(!epanel.hidden&&phone()&&(b.contains('list-open')||b.contains('route-open')||b.contains('sm-open')||!b.contains('panel-collapsed')))closePanel();}).observe(document.body,{attributes:true,attributeFilter:['class']});
  var btn=document.createElement('button');btn.id='homeToggle';btn.type='button';btn.setAttribute('aria-label','Home: hubs');btn.title='Home';
  btn.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h5v-6h3v6h5V10" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  btn.onclick=function(){go('home');};var tries=0;(function place(){var w=document.querySelector('.gf-dot-ctrl'),rt=document.getElementById('routeToggle');if(w&&rt&&rt.parentNode===w){w.appendChild(btn);}else if(tries++<80)setTimeout(place,100);else{btn.classList.add('gf-fallback');document.body.appendChild(btn);}})();
  window.addEventListener('hashchange',route);
  if(!/^#map/.test(location.hash||''))show();
  Promise.all([fetch('data/hubs.json?v='+V).then(function(r){return r.json();}),fetch('data/ground_cells.json?v='+V).then(function(r){return r.json();}),fetch('data/region.json?v='+V).then(function(r){return r.json();}).catch(function(){return null;})]).then(function(a){M=a[0];G=a[1];window.gfGround=G;window.gfRegion=a[2];route();window.__hubsReady=true;}).catch(function(e){console.warn('hubs data',e);});}
ciFab();areaFab();
window.gfHubs={layGridAt:layGridAt,loadArea:loadArea,loadFind:loadFind,loadRB:loadRB,loadSafety:loadSafety,openPanel:openPanel,closePanel:closePanel,ensureLayer:ensureLayer,loadHeritage:loadHeritage,go:go,toMap:toMap,canDownload:canDownload,measureCache:measureCache,runTool:runTool,downloadPack:downloadPack,deletePack:deletePack,loadPacks:loadPacks};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
