/* GeoFossick Find hub: Heritage and History (v1). Lazy-loaded by hubs.js only when the Heritage card is opened.
   Plan: specs/HERITAGE_HISTORY_PLAN.md. Pins sit on the existing map/terrain (no new mesh). Bundled seed + regional packs offline;
   fresh pulls online from SLQ Picture Queensland (open CKAN datastore, no key) and Trove API v3 (built-in key from heritage_config.js). */
(function(){
'use strict';
var V='20261222c', H=null, MO=null, cur=null, ovOn=false, servedOffline=false;
var PQ='https://www.data.qld.gov.au/api/3/action/datastore_search?resource_id=8a327cf9-cff9-4b34-a461-6f883bdc3a48';
var TROVE='https://api.trove.nla.gov.au/v3/result';
var KIND={mine:'#c2410c',settlement:'#6741d9',plans:'#0b7285'};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function key(){return (window.GF_CONFIG&&GF_CONFIG.TROVE_API_KEY)||'';}
function fmtD(d){try{return new Date(d+'T00:00:00').toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'});}catch(e){return d;}}
function ageDays(d){return Math.floor((Date.now()-new Date(d+'T00:00:00').getTime())/864e5);}
function reported(i){return 'Reported in '+esc(i.publication)+', '+esc(fmtD(i.date))+(i.page?' (p. '+i.page+')':'');}
/* ---------- attribution: collapsible source chevron (universal attribution hard rule) ---------- */
/* Native <details>/<summary>: collapsed by default to "Source ▸"; credit + licence stay in the DOM, only collapsed. No listeners, no per-frame work. */
function attr(inner){return '<details class="hz-attr"><summary>Source <span class="hz-chev" aria-hidden="true">▸</span></summary><div class="hz-attr-b">'+inner+'</div></details>';}
function credit(name,url,lic,extra){return (url?'<a class="hz-src" href="'+esc(url)+'" target="_blank" rel="noopener">Source: '+esc(name)+' ›</a>':'<span class="hz-src">Source: '+esc(name)+'</span>')+
  '<div class="hz-lic">Licence: '+esc(lic||'not confirmed')+(extra?' · '+esc(extra):'')+'</div>';}
function siteAttr(s){var seen={},rows=[];
  function add(name,url,lic){var k=name+'|'+lic;if(seen[k])return;seen[k]=1;rows.push('<li>'+credit(name,url,lic)+'</li>');}
  s.items.forEach(function(i){add(i.source,null,i.licence);});
  if(s.overlay)add('Queensland TimeSeries aerial orthophoto (earliest open capture)',null,s.overlay.licence);
  if(s.plans&&s.plans.length)add(s.plans[0].source.replace(/ \(map collection [^)]*\)/,''),null,s.plans[0].licence);
  add('Picture Queensland live search (data.qld.gov.au)','https://www.data.qld.gov.au/dataset/picture-queensland','CC BY 4.0 (dataset); images copyright expired');
  add('Trove live search (National Library of Australia)','https://trove.nla.gov.au/','Pre-1955 newspapers public domain; Trove metadata CC BY / NLA terms');
  return '<div class="hz-siteattr"><div class="hz-attr-h">Site sources</div>'+attr('<ul class="hz-attr-l">'+rows.join('')+'</ul><div class="hz-lic">Data as of '+esc(fmtD(H.data_as_of))+'</div>')+'</div>';}
/* ---------- deferred: AI companion narration ---------- */
/* DEFERRED (not built): narration hook. Returns null; the sheet shows nothing for it. Do not implement until approved. */
function narrate(site){return null;}
/* ---------- load ---------- */
function load(){if(H)return Promise.resolve(H);
  return Promise.all([fetch('data/heritage.json?v='+V).then(function(r){return r.json();}),fetch('data/nsw/heritage_nsw.json?v='+V).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;})]).then(function(a){var j=a[0];
    /* 20261216d: NSW State Heritage Register items in the NSW corridor (Heritage NSW, CC BY), shown as register listings with a link (no photos bundled) */
    if(a[1]&&a[1].sites)a[1].sites.forEach(function(x){if(j.sites.some(function(s){return s.id===x.id;}))return;j.sites.push({id:x.id,name:x.name,kind:'settlement',place:x.place,lat:x.lat,lon:x.lon,state:'NSW',loc_note:'NSW State Heritage Register centroid',items:[{type:'register',title:x.listing+(x.listed?' (listed '+x.listed+')':''),address:x.address,url:x.url,source:'NSW State Heritage Register (Heritage NSW)',licence:'CC BY (data.nsw.gov.au)',asof:x.asof,cached:false}]});});
    H=j;servedOffline=!navigator.onLine;
    if(!servedOffline)try{localStorage.setItem('gfHeritageFetched',String(Date.now()));}catch(e){}window.gfHeritageData=j;return j;});}
function staleInfo(){var as=H.data_as_of,age=ageDays(as),stale=servedOffline||age>H.stale_days;
  return {as:as,age:age,stale:stale,why:servedOffline?'served offline from the cache/packs':age>H.stale_days?'older than '+H.stale_days+' days':''};}
function banner(){var s=staleInfo();return '<div class="hz-asof">Data as of <b>'+esc(fmtD(s.as))+'</b> ('+s.age+' day'+(s.age===1?'':'s')+' old)</div>'+
  (s.stale?'<div class="hz-stale hb-warn">⚠ Stale: '+esc(s.why)+'. Check the source links when you have signal.</div>':'');}
/* ---------- map ---------- */
function geo(){return {type:'FeatureCollection',features:H.sites.map(function(s){return {type:'Feature',geometry:{type:'Point',coordinates:[s.lon,s.lat]},properties:{id:s.id,name:s.name,kind:s.kind,n:s.items.length}};})};}
function addLayer(){if(!window.map)return;var m=window.map;
  if(!m.getSource('gf-heritage')){m.addSource('gf-heritage',{type:'geojson',data:geo()});
    m.addLayer({id:'gf-heritage',type:'circle',source:'gf-heritage',paint:{'circle-radius':['interpolate',['linear'],['zoom'],7,4,13,9],'circle-color':['match',['get','kind'],'mine',KIND.mine,'plans',KIND.plans,KIND.settlement],'circle-stroke-color':'#fff','circle-stroke-width':2}});
    m.addLayer({id:'gf-heritage-lbl',type:'symbol',source:'gf-heritage',minzoom:11,layout:{'text-field':['get','name'],'text-size':11,'text-offset':[0,1.1],'text-anchor':'top','text-optional':true},paint:{'text-color':'#3b2a12','text-halo-color':'#fff','text-halo-width':1.4}});
    m.on('click','gf-heritage',function(e){var f=e.features&&e.features[0];if(f)openSite(f.properties.id);});
    m.on('mouseenter','gf-heritage',function(){m.getCanvas().style.cursor='pointer';});m.on('mouseleave','gf-heritage',function(){m.getCanvas().style.cursor='';});}
  else{m.setLayoutProperty('gf-heritage','visibility','visible');m.setLayoutProperty('gf-heritage-lbl','visibility','visible');}
  window.__heritagePins=H.sites.length;}
/* ---------- views ---------- */
function list(){var t=H.sites.slice().sort(function(a,b){return (a.kind!=='mine')-(b.kind!=='mine')||b.items.length-a.items.length;});
  gfHubs.openPanel('Heritage and History',banner()+'<div class="hb-note">'+H.sites.length+' sites · photos, clippings and plans. Tap a pin or a row. Trove: '+(key()?'key set, fresh pulls on':'<b>Trove key not set yet</b> (bundled clippings only)')+'.</div>'+
   '<ul class="gr-list hz-list">'+t.map(function(s){return '<li><button type="button" class="hz-site gr-go" data-hz="site" data-id="'+esc(s.id)+'"><span class="hz-dot" style="background:'+(KIND[s.kind]||KIND.settlement)+'"></span>'+esc(s.name)+' <small>· '+s.items.length+' item'+(s.items.length===1?'':'s')+(s.plans?' · '+s.plans.length+' plans':'')+'</small></button></li>';}).join('')+'</ul>'+
   '<div class="hb-note">Link-outs: <a href="https://qimagery.information.qld.gov.au/" target="_blank" rel="noopener">QImagery</a> (historical air photos, old cadastral maps and road reserves), <a href="https://www.archivessearch.qld.gov.au/series/S17667" target="_blank" rel="noopener">QSA survey plans</a>, local historical societies (Gympie Gold Mining &amp; Historical Museum, Stanthorpe Heritage Museum).</div>');}
function itemHtml(i){var lic='<div class="hz-lic">Licence: '+esc(i.licence)+(i.cached?' · cached offline':' · link only')+'</div>';
  if(i.type==='newspaper')return '<div class="hz-item hz-news"><div class="hz-rep">'+reported(i)+'</div><b>'+esc(i.title)+'</b><div class="hz-snip">'+esc(i.snippet||'')+'</div><div class="hz-single">Single source: not corroborated.</div>'+attr('<a class="hz-src" href="'+esc(i.url)+'" target="_blank" rel="noopener">Source: '+esc(i.source)+' ›</a>'+lic)+'</div>';
  if(i.type==='register')return '<div class="hz-item hz-reg"><b>'+esc(i.title)+'</b>'+(i.address?'<div class="hz-snip">'+esc(i.address)+'</div>':'')+(window.gfSrc?gfSrc(['nsw_shr'],{date:i.asof}):'')+attr('<a class="hz-src" href="'+esc(i.url)+'" target="_blank" rel="noopener">Source: '+esc(i.source)+' ›</a>'+lic)+'</div>';
  return '';}
function openSite(id){var s=H.sites.find(function(x){return x.id===id;});if(!s)return;cur=s;window.__heritageSite=id;
  var photos=s.items.filter(function(i){return i.type==='photo';}),news=s.items.filter(function(i){return i.type==='newspaper'||i.type==='register';}),n=narrate(s);
  var gal=photos.length?'<div class="hz-gal">'+photos.map(function(i){return '<figure>'+(i.img?'<img loading="lazy" decoding="async" src="'+esc(i.img)+'" alt="'+esc(i.title)+'">':'<div class="hz-noimg">No cached image</div>')+'<figcaption>'+esc(i.title)+attr('<a class="hz-src" href="'+esc(i.url)+'" target="_blank" rel="noopener">Source: '+esc(i.source)+' ›</a><span class="hz-lic">Licence: '+esc(i.licence)+'</span>'+(i.cached?'<span class="hz-lic">cached offline</span>':'<span class="hz-lic">link only</span>'))+'</figcaption></figure>';}).join('')+'</div>':'<div class="hb-note">No photos for this site yet.</div>';
  var mo=s.kind==='mine'?(s.minocc?'<button type="button" class="hz-mo" data-hz="minocc">Earth: mineral occurrence '+esc(s.minocc.name)+' (site '+s.minocc.site_no+', '+s.minocc.km+' km, '+esc(s.minocc.match)+') ›</button>':'<div class="hz-nomatch hb-warn">Earth cross-link: no confident match in MinOcc (name + within '+H.link_km+' km).</div>'):'';
  var ov=s.overlay?'<div class="ep-row"><button type="button" class="hz-ov" data-hz="ov" aria-pressed="'+ovOn+'">'+(ovOn?'Hide':'Show')+' overlay: '+esc(s.overlay.title)+'</button></div><div class="hb-note">'+esc(s.overlay.note)+' Needs signal (not cached).'+attr(credit('Queensland TimeSeries aerial orthophoto (earliest open capture)',null,s.overlay.licence))+'</div>':'<div class="hb-note">No georeferenced overlay exists for this site yet.</div>';
  var plans=s.plans?'<details class="hz-plans"><summary>GSQ old mine plans ('+s.plans.length+')</summary><ul>'+s.plans.map(function(p){return '<li class="hz-plan"><a class="hz-src" href="'+esc(p.url)+'" target="_blank" rel="noopener">'+esc(p.title)+'</a>'+attr(credit(p.source,null,p.licence,'link only (large scans)'))+'</li>';}).join('')+'</ul><div class="hb-note">'+esc(s.plans[0].note)+'</div></details>':'';
  gfHubs.openPanel(s.name,banner()+'<div class="hb-note">'+esc(s.kind)+' · '+esc(s.loc_note)+'</div>'+mo+gal+news.map(itemHtml).join('')+'<div id="hz-live"></div>'+ov+plans+
    '<div class="ep-row"><button type="button" data-hz="list">‹ All heritage sites</button></div>'+(n?'<div class="hz-narr">'+esc(n)+'</div>':'<div class="hb-note hz-narr-stub">AI narration: deferred (stub only).</div>')+siteAttr(s));
  if(window.map&&map.getZoom()<12)map.jumpTo({center:[s.lon,s.lat],zoom:13});
  fresh(s);}
/* ---------- fresh online pulls ---------- */
function fresh(s){var el=document.getElementById('hz-live');if(!el)return;
  if(!navigator.onLine){el.innerHTML='<div class="hb-note">Offline: no fresh pull. Showing cached items only.</div>';return;}
  el.innerHTML='<div class="hb-note">Checking Picture Queensland'+(key()?' and Trove':'')+' for fresh items…</div>';
  var q=(s.kind==='mine'?s.name:s.place).replace(/[^\w ]+/g,' ').trim(),jobs=[];
  jobs.push(fetch(PQ+'&limit=5&q='+encodeURIComponent(q)).then(function(r){return r.json();}).then(function(j){return (j.result.records||[]).map(function(r){return '<li class="hz-live-i"><a class="hz-src" href="'+esc(r.SLQ_Digitool_viewer||'https://onesearch.slq.qld.gov.au')+'" target="_blank" rel="noopener">'+esc(r['dc:title'])+'</a>'+attr(credit('SLQ Picture Queensland',r.SLQ_Digitool_viewer||'https://onesearch.slq.qld.gov.au',r['dc:rights']||'not stated in record','live result'))+'</li>';}).join('');}).catch(function(){return '<li><small>Picture Queensland did not answer.</small></li>';}));
  if(key())jobs.push(fetch(TROVE+'?category=newspaper&encoding=json&n=5&l-decade=187&l-decade=188&l-decade=189&l-decade=190&l-decade=191&q='+encodeURIComponent(q+' gold'),{headers:{'X-API-KEY':key()}}).then(function(r){if(!r.ok)throw r.status;return r.json();}).then(function(j){var c=(j.category||[])[0],a=(c&&c.records&&c.records.article)||[];
     return a.map(function(x){return '<li><span class="hz-rep">Reported in '+esc(x.title&&x.title.title||'newspaper')+', '+esc(fmtD(x.date))+'</span>: <a class="hz-src" href="'+esc(x.troveUrl||x.url)+'" target="_blank" rel="noopener">'+esc(x.heading)+'</a>'+attr(credit('Trove (National Library of Australia)',x.troveUrl||x.url,+(x.date||'0').slice(0,4)<1955?'Public domain (published before 1955)':'check rights','single source'))+'</li>';}).join('');}).catch(function(e){return '<li><small>Trove did not answer ('+esc(e)+').</small></li>';}));
  else jobs.push(Promise.resolve('<li><small><b>Trove key not set yet.</b> Add it in heritage_config.js to pull fresh clippings.</small></li>'));
  Promise.all(jobs).then(function(a){if(cur!==s)return;el.innerHTML='<details class="hz-fresh" open><summary>Fresh online results (fetched '+new Date().toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit'})+')</summary><ul>'+a.join('')+'</ul></details>';window.__heritageFresh=true;});}
/* ---------- overlay (rendered on the device) ---------- */
function toggleOv(){var s=cur;if(!s||!s.overlay||!window.map)return;var m=window.map;
  if(m.getLayer('gf-her-ov')){m.removeLayer('gf-her-ov');m.removeSource('gf-her-ov');}
  ovOn=!ovOn;if(ovOn){var b=s.overlay.bbox;m.addSource('gf-her-ov',{type:'image',url:s.overlay.url,coordinates:[[b[0],b[3]],[b[2],b[3]],[b[2],b[1]],[b[0],b[1]]]});
    m.addLayer({id:'gf-her-ov',type:'raster',source:'gf-her-ov',paint:{'raster-opacity':0.85}},'gf-heritage');m.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:20,duration:0});}
  window.__heritageOv=ovOn;openSite(s.id);}
/* ---------- Earth cross-link ---------- */
function minocc(){var s=cur;if(!s||!s.minocc)return;var p=MO?Promise.resolve(MO):fetch('data/region_minocc.geojson?v='+V).then(function(r){return r.json();}).then(function(j){MO=j;return j;});
  p.then(function(j){var f=j.features.find(function(x){return x.properties.site_no===s.minocc.site_no;});if(!f)return;var pr=f.properties;
    gfHubs.ensureLayer&&gfHubs.ensureLayer('minocc');map.jumpTo({center:f.geometry.coordinates,zoom:15});
    gfHubs.openPanel('Earth · Mineral occurrence','<div class="hz-mocc"><b>'+esc(pr.occur_name)+'</b><table class="pk-t">'+Object.keys(pr).map(function(k){return '<tr><td>'+esc(k.replace(/_/g,' '))+'</td><td>'+esc(pr[k])+'</td></tr>';}).join('')+'</table></div><div class="hb-note">GSQ MinOcc, © State of Queensland, CC BY 4.0. Matched from heritage site "'+esc(s.name)+'" by '+esc(s.minocc.match)+' ('+s.minocc.km+' km).</div><div class="ep-row"><button type="button" data-hz="back">‹ Back to '+esc(s.name)+'</button></div>');
    window.__heritageMinocc=pr.site_no;});}
function onClick(e){var b=e.target.closest('[data-hz]');if(!b)return;var a=b.dataset.hz;
  if(a==='site')openSite(b.dataset.id);else if(a==='list')list();else if(a==='ov')toggleOv();else if(a==='minocc')minocc();else if(a==='back'&&cur)openSite(cur.id);}
var bound=false;
function open(){return load().then(function(){if(!bound){document.getElementById('earth-panel').addEventListener('click',onClick);bound=true;}
  var go=function(){addLayer();list();window.__heritageReady=true;};if(window.map&&map.isStyleLoaded&&!map.isStyleLoaded()){map.once('idle',go);}else go();});}
window.gfHeritage={open:open,openSite:openSite,narrate:narrate,staleInfo:function(){return H&&staleInfo();}};
})();
