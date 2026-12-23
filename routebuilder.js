/* GeoFossick long-press route builder (v=20261224b). Loaded lazily when opened.
   While the builder is on, press and hold the map for 1 s to drop the next waypoint (1 = start). A tap, a pan or a pinch cancels the hold.
   Legs are straight lines until the real pathfinder exists. 12 Dec 2026 land access change: protected land (QPWS parks, State forests, reserves), leases and private land are PASSABLE with a
   non-dismissible observe-only label (no specimen removal); Avoid zones (avoid.js, official Defence / prohibited / abandoned-mine hazard data) are HARD no-go: a waypoint inside one is refused,
   a leg crossing one is refused and Start route stays disabled until it is moved. Avoid only blocks routing; it never hides or filters predictions. National parks never turn green.
   Routes are stored on this phone (IndexedDB fossick-personal, store 'routes'). GPS is watched ONLY between Start route and End (cleared on End). No polling. */
(function(){
'use strict';
var HOLD_MS=1000,MOVE_PX=10,ARRIVE_M=30,MAX_PTS=12,QG='https://spatial-gis.information.qld.gov.au/arcgis/rest/services/';
var R=null,active=false,mk=[],hold=null,eat=0,parks={key:'',gj:null,err:null,at:null},legs=[],ten={key:'',by:{},err:null},nav=null,navMk=null,saved=[],pk=0,pop=null;
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function src(ids){return window.gfSrc?gfSrc(ids):'';}
function P(){return window.gfPersonal;}
function hav(a,b){var R6=6371000,t=Math.PI/180,dl=(b[1]-a[1])*t,dn=(b[0]-a[0])*t,x=Math.sin(dl/2)*Math.sin(dl/2)+Math.cos(a[1]*t)*Math.cos(b[1]*t)*Math.sin(dn/2)*Math.sin(dn/2);return 2*R6*Math.asin(Math.sqrt(x));}
function brg(a,b){var t=Math.PI/180,y=Math.sin((b[0]-a[0])*t)*Math.cos(b[1]*t),x=Math.cos(a[1]*t)*Math.sin(b[1]*t)-Math.sin(a[1]*t)*Math.cos(b[1]*t)*Math.cos((b[0]-a[0])*t);return (Math.atan2(y,x)/t+360)%360;}
function card(d){return ['N','NE','E','SE','S','SW','W','NW'][Math.round(d/45)%8];}
function fm(m){return m<1000?Math.round(m)+' m':(m/1000).toFixed(2)+' km';}
function mode(){try{var s=JSON.parse(localStorage.getItem('gfSafety')||'null');return s&&s.mode||'strict';}catch(e){return 'strict';}}
function newRoute(){return {route_id:P().ulid(),name:'Route '+new Date().toLocaleDateString('en-AU'),pts:[],created:Date.now(),updated:Date.now()};}
function persist(){if(!R)return Promise.resolve();R.updated=Date.now();return P().write([{s:'routes',put:JSON.parse(JSON.stringify(R))}]).then(listSaved);}
function listSaved(){return P().all('routes').then(function(a){saved=a.sort(function(x,y){return y.updated-x.updated;});});}
/* ---------- long press ---------- */
function pt(ev){var r=map.getCanvasContainer().getBoundingClientRect(),t=ev.touches?ev.touches[0]:ev;return {x:t.clientX-r.left,y:t.clientY-r.top};}
function hCancel(){if(hold){clearTimeout(hold.t);hold=null;}}
function isOn(){var el=panelEl();return active&&!!el&&!el.hidden&&!!el.querySelector('.rb-root');}
function hStart(ev){fired=0;if(!isOn()||nav)return;if(ev.touches&&ev.touches.length!==1)return hCancel();if(!ev.touches&&ev.button!==0)return;if(ev.target&&ev.target.closest&&ev.target.closest('.rb-mk,.maplibregl-popup'))return;
  hCancel();var p=pt(ev);hold={p:p,t:setTimeout(function(){var q=hold&&hold.p;hold=null;if(!q)return;eat=Date.now();fired=1;var ll=map.unproject([q.x,q.y]);if(navigator.vibrate)try{navigator.vibrate(25);}catch(e){}addPt(ll.lng,ll.lat);},HOLD_MS)};}
function hMove(ev){if(!hold)return;if(ev.touches&&ev.touches.length!==1)return hCancel();var p=pt(ev);if(Math.hypot(p.x-hold.p.x,p.y-hold.p.y)>MOVE_PX)hCancel();}
/* the click that follows a fired hold arrives after touchend; restart the eat window there so a slow device still swallows it */
var fired=0;function hEnd(ev){if(fired){eat=Date.now();fired=0;}hCancel(ev);}
var bound=false;
function bind(){if(bound)return;bound=true;var c=map.getCanvasContainer();
  c.addEventListener('touchstart',hStart,{passive:true});c.addEventListener('touchmove',hMove,{passive:true});c.addEventListener('touchend',hEnd);c.addEventListener('touchcancel',hCancel);
  c.addEventListener('mousedown',function(e){if(e.sourceCapabilities&&e.sourceCapabilities.firesTouchEvents)return;hStart(e);});c.addEventListener('mousemove',hMove);c.addEventListener('mouseup',hCancel);
  map.on('dragstart',hCancel);map.on('zoomstart',hCancel);map.on('rotatestart',hCancel);map.on('pitchstart',hCancel);}
/* the release of a 1 s hold must not also act as a tap (popups, tap-to-pin) */
function eatClick(){return isOn()&&Date.now()-eat<800;}
/* ---------- points, markers, legs ---------- */
function avIn(lon,lat){return window.gfAvoid?gfAvoid.inside([lon,lat]):null;}
function addPt(lon,lat){var z=avIn(lon,lat);if(z){msg('⛔ Refused: that point is inside an Avoid zone ('+z.properties.n+'). GeoFossick never routes into Avoid zones. Hold outside the hatched area.');window.__rbRefused=(window.__rbRefused||0)+1;return false;}if(!R)R=newRoute();if(R.pts.length>=MAX_PTS){msg('Maximum '+MAX_PTS+' waypoints.');return;}R.pts.push({lon:+lon.toFixed(6),lat:+lat.toFixed(6)});changed();return true;}
function changed(){legScan();draw();persist();checkParks();render();window.__rbN=R?R.pts.length:0;}
function draw(){mk.forEach(function(m){m.remove();});mk=[];if(!R)return;
  R.pts.forEach(function(p,i){var el=document.createElement('div');el.className='rb-mk'+(i===0?' rb-start':'')+(nav&&i===nav.idx?' rb-next':'');el.textContent=String(i+1);el.setAttribute('role','button');el.setAttribute('aria-label','Waypoint '+(i+1));
    var m=new maplibregl.Marker({element:el,draggable:!nav}).setLngLat([p.lon,p.lat]).addTo(map);
    m.on('dragend',function(){var ll=m.getLngLat(),z=avIn(ll.lng,ll.lat);if(z){m.setLngLat([R.pts[i].lon,R.pts[i].lat]);msg('⛔ Refused: Avoid zone ('+z.properties.n+'). The waypoint stays where it was.');return;}R.pts[i]={lon:+ll.lng.toFixed(6),lat:+ll.lat.toFixed(6)};changed();});
    el.addEventListener('click',function(e){e.stopPropagation();if(Date.now()-eat<800)return;ptPopup(i);});mk.push(m);});
  var line={type:'FeatureCollection',features:R.pts.slice(1).map(function(p,k){var a=R.pts[k],l=legs[k];return {type:'Feature',properties:{st:l&&l.avoid.length?'blocked':(l&&(l.parks.length||l.priv.length||l.lease.length)?'protected':'ok')},geometry:{type:'LineString',coordinates:[[a.lon,a.lat],[p.lon,p.lat]]}};})};
  if(!map.getSource('rb-legs')){map.addSource('rb-legs',{type:'geojson',data:line});map.addLayer({id:'rb-legs',type:'line',source:'rb-legs',paint:{'line-color':['match',['get','st'],'blocked','#c92a2a','protected','#f08c00','#1c7ed6'],'line-width':['match',['get','st'],'blocked',5,3],'line-dasharray':[2,1.5]}});}
  else map.getSource('rb-legs').setData(line);window.__rbLegSt=line.features.map(function(f){return f.properties.st;});}
function ptPopup(i){if(pop)pop.remove();var p=R.pts[i];var h='<div class="rb-pop"><b>Waypoint '+(i+1)+(i===0?' (start)':'')+'</b><br>'+p.lat.toFixed(5)+', '+p.lon.toFixed(5)+'<br><small>Drag the number to move it.</small><div class="ep-row"><button type="button" class="rb-del" data-i="'+i+'">Delete point</button></div>'+src(['own_routes'])+'</div>';
  pop=new maplibregl.Popup({maxWidth:'240px'}).setLngLat([p.lon,p.lat]).setHTML(h).addTo(map);
  var b=pop.getElement().querySelector('.rb-del');if(b)b.onclick=function(){pop.remove();pop=null;delPt(i);};}
function delPt(i){if(!R)return;R.pts.splice(i,1);changed();}
function undo(){if(R&&R.pts.length){R.pts.pop();changed();}}
function clearAll(){if(nav)end();if(R){var id=R.route_id;R=null;P().write([{s:'routes',del:id}]).then(listSaved).then(render);}draw();legs=[];render();window.__rbN=0;if(window.__gfRBRehearse)window.__gfRBRehearse=false;}
/* ---------- parks check (on change, debounced; never on a timer) ---------- */
function inPoly(p,g){function ring(r){var c=false;for(var i=0,j=r.length-1;i<r.length;j=i++){var a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
  var polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];return polys.some(function(pl){if(!ring(pl[0]))return false;for(var k=1;k<pl.length;k++)if(ring(pl[k]))return false;return true;});}
function legScan(){legs=[];if(!R)return;for(var i=1;i<R.pts.length;i++){var a=[R.pts[i-1].lon,R.pts[i-1].lat],b=[R.pts[i].lon,R.pts[i].lat],d=hav(a,b),hit={};
    if(parks.gj){var n=Math.max(2,Math.min(400,Math.ceil(d/25)));for(var s=0;s<=n;s++){var q=[a[0]+(b[0]-a[0])*s/n,a[1]+(b[1]-a[1])*s/n];parks.gj.features.forEach(function(f){if(f.geometry&&inPoly(q,f.geometry)){var pp=f.properties||{};hit[pp.estatename||'Protected area']=pp.esttype||'';}});}}
    var tk=a.join(',')+';'+b.join(','),tt=ten.by[tk]||{};legs.push({i:i,d:d,b:brg(a,b),parks:Object.keys(hit).map(function(k){return {n:k,t:hit[k]};}),avoid:window.gfAvoid?gfAvoid.legHits(a,b).map(function(f){return f.properties.n;}):[],priv:tt.priv||[],lease:tt.lease||[],tprot:tt.prot||[],tdone:!!ten.by[tk]});}
  window.__rbBlocked=legs.filter(function(l){return l.avoid.length;}).length;}
/* DCDB tenure crossed by each leg (private freehold, lands lease, reserves): one live query per leg, on change only */
function checkTenure(){if(!R||R.pts.length<2||!navigator.onLine){if(R&&R.pts.length>1&&!navigator.onLine)ten.err='offline';return;}
  R.pts.slice(1).forEach(function(p,k){var a=[R.pts[k].lon,R.pts[k].lat],b=[p.lon,p.lat],tk=a.join(',')+';'+b.join(',');if(ten.by[tk])return;
    var u=QG+'PlanningCadastre/LandParcelPropertyFramework/MapServer/13/query?f=json&where=1%3D1&returnGeometry=false&outFields=tenure,lotplan,feat_name&geometryType=esriGeometryPolyline&inSR=4326&spatialRel=esriSpatialRelIntersects&geometry='+encodeURIComponent(JSON.stringify({paths:[[a,b]],spatialReference:{wkid:4326}}));
    fetch(u).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(j){var o={priv:[],lease:[],prot:[]};(j.features||[]).forEach(function(f){var t=f.attributes.tenure||'',n=f.attributes.feat_name||f.attributes.lotplan||'';
      if(t==='Freehold')o.priv.push(f.attributes.lotplan);else if(t==='Lands Lease')o.lease.push(f.attributes.lotplan);else if(/National Park|State Forest|Reserve|Timber|Forest/.test(t))o.prot.push(t+(n?' '+n:''));});
      /* 20261216d: NSW cadastre publishes no tenure, so a leg touching the NSW corridor carries the private land / lease label (permission needed) */
      if(window.gfNSW&&(gfNSW.inCorridor(a)||gfNSW.inCorridor(b)))o.priv.push('NSW land outside the NPWS estate and State forests (tenure not published)');
      o.priv=o.priv.filter(function(x,i,s){return s.indexOf(x)===i;});o.lease=o.lease.filter(function(x,i,s){return s.indexOf(x)===i;});ten.by[tk]=o;ten.err=null;ten.at=new Date();legScan();draw();render();window.__rbTenure=(window.__rbTenure||0)+1;})
     .catch(function(e){ten.err=String(e&&e.message||e);render();});});}
function checkParks(){clearTimeout(pk);legScan();if(!R||R.pts.length<2)return;pk=setTimeout(function(){checkTenure();
  var bb=R.pts.reduce(function(a,p){return [Math.min(a[0],p.lon),Math.min(a[1],p.lat),Math.max(a[2],p.lon),Math.max(a[3],p.lat)];},[999,999,-999,-999]),key=bb.map(function(x){return x.toFixed(3);}).join(',');
  if(parks.key===key&&parks.gj){legScan();render();return;}
  if(!navigator.onLine){parks.err='offline';parks.gj=null;legScan();render();return;}
  var u=QG+'Environment/ParksTerrestrialProtectedAreas/MapServer/10/query?f=geojson&where=1%3D1&geometry='+bb.map(function(x,i){return (x+(i<2?-0.002:0.002)).toFixed(4);}).join(',')+'&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=estatename,esttype&outSR=4326&geometryPrecision=5&maxAllowableOffset=0.0002';
  fetch(u).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(g){return (window.gfNSW?gfNSW.parks(bb):Promise.resolve([])).then(function(n){g.features=(g.features||[]).concat(n);return g;});}).then(function(g){parks={key:key,gj:g,err:null,at:new Date()};legScan();draw();render();window.__rbParks=legs.reduce(function(s,l){return s+l.parks.length;},0);})
   .catch(function(e){parks.err=String(e&&e.message||e);parks.gj=null;legScan();render();});},600);}
/* ---------- navigation (GPS watched only while navigating) ---------- */
function start(){if(!R||R.pts.length<2){msg('Add at least 2 waypoints first (hold the map 1 s).');return;}legScan();if(legs.some(function(l){return l.avoid.length;})){msg('⛔ Refused: a leg crosses an Avoid zone. Move a waypoint or add one to go around the hatched area.');render();return;}if(!navigator.geolocation){msg('No GPS on this device.');return;}
  nav={idx:0,pos:null,acc:null,done:false,arrived:[]};nav.watch=navigator.geolocation.watchPosition(onPos,function(e){if(nav){nav.err=e&&e.message||'GPS error';render();if(window.gfEngine&&gfEngine.toast)gfEngine.toast(gfEngine.gpsErrorMessage(e),{kind:'error',id:'gps'});}},{enableHighAccuracy:true,maximumAge:5000,timeout:30000});draw();render();window.__rbNav=nav;}
function onPos(p){if(!nav)return;nav.pos=[p.coords.longitude,p.coords.latitude];nav.acc=Math.round(p.coords.accuracy);nav.err=null;
  if(!navMk){var el=document.createElement('div');el.className='rb-me';navMk=new maplibregl.Marker({element:el}).setLngLat(nav.pos).addTo(map);}else navMk.setLngLat(nav.pos);
  var t=R.pts[nav.idx];if(t&&hav(nav.pos,[t.lon,t.lat])<=ARRIVE_M){nav.arrived.push(nav.idx);if(nav.idx>=R.pts.length-1){nav.done=true;var w=nav.watch;navigator.geolocation.clearWatch(w);nav.watch=null;}else nav.idx++;draw();}
  render();}
function end(){if(nav&&nav.watch!=null)navigator.geolocation.clearWatch(nav.watch);nav=null;window.__rbNav=null;if(navMk){navMk.remove();navMk=null;}draw();render();}
function navHtml(){var t=R.pts[nav.idx],h='<div class="rb-nav">';
  if(nav.done)h+='<b>Route complete.</b> All '+R.pts.length+' waypoints reached. GPS stopped.';
  else if(!nav.pos)h+='<b>Navigating</b> to waypoint '+(nav.idx+1)+' of '+R.pts.length+'. Waiting for GPS…'+(nav.err?'<div class="hb-warn">'+esc(nav.err)+'</div>':'');
  else{var d=hav(nav.pos,[t.lon,t.lat]),b=brg(nav.pos,[t.lon,t.lat]);h+='<div class="rb-big">Next: waypoint '+(nav.idx+1)+' of '+R.pts.length+'</div><div class="rb-big" id="rb-dist">'+fm(d)+' · '+Math.round(b)+'° '+card(b)+'</div><small>Straight-line distance and bearing from your GPS (±'+nav.acc+' m). Arrival within '+ARRIVE_M+' m moves to the next point.</small>';}
  var lg=legs[nav.idx-1]||legs[0];if(lg)h+=protHtml(lg);
  return h+'<div class="ep-row"><button type="button" data-rb="end">End</button></div></div>';}
function protHtml(l){var A=window.gfAvoid,h='';if(!A)return h;var pn=l.parks.map(function(x){return esc(x.n)+(x.t?' ('+esc(x.t)+')':'');}).concat(l.tprot.filter(function(t){return !l.parks.length;}).map(esc));
  if(l.avoid.length)h+=A.avoidLabel(l.avoid.map(esc).join(', '),'Refused: this leg crosses it. GeoFossick never routes through an Avoid zone. Move a waypoint or add one to go around the hatched area.');
  if(pn.length)h+=A.protLabel(pn.join(', '),'Routing through is allowed. National parks never turn green; fossicking needs a permit naming the exact area.');
  if(l.priv.length)h+=A.privLabel(l.priv.length+' freehold parcel'+(l.priv.length===1?'':'s')+' ('+esc(l.priv.slice(0,3).join(', '))+(l.priv.length>3?'…':'')+')');
  if(l.lease.length)h+=A.leaseLabel(esc(l.lease.slice(0,3).join(', ')));return h;}
/* ---------- panel ---------- */
function panelEl(){return document.getElementById('earth-panel');}
function msg(t){var m=document.getElementById('rb-msg');if(m)m.textContent=t;}
function render(){var el=panelEl();if(!el)return;var root=el.querySelector('.rb-root');if(!root)return;var n=R?R.pts.length:0,strict=mode()==='strict',tot=legs.reduce(function(s,l){return s+l.d;},0),blocked=legs.some(function(l){return l.avoid.length;});
  var h=nav?navHtml():'<div class="hb-note"><b>Builder on.</b> Press and hold the map for 1 second to add a waypoint: the first is the start, then each stop in order (up to '+MAX_PTS+'). Drag a number to move it, tap it to delete it. A quick tap or a pan does nothing here.</div>';
  h+='<div class="ep-row">'+(nav?'':'<button type="button" data-rb="start"'+(n<2||blocked?' disabled':'')+'>▶ Start route</button>')+'<button type="button" data-rb="undo"'+(n&&!nav?'':' disabled')+'>Undo last</button><button type="button" data-rb="clear"'+(n?'':' disabled')+'>Clear all</button><button type="button" data-rb="rehearse"'+(n<1||nav?' disabled':'')+'>Rehearse this route</button></div><div class="hb-note" id="rb-msg"></div>';
  if(n){h+='<ol class="rb-legs"><li><b>1. Start</b> '+R.pts[0].lat.toFixed(5)+', '+R.pts[0].lon.toFixed(5)+'</li>'+legs.map(function(l){return '<li'+(l.avoid.length?' class="rb-blocked"':'')+'><b>'+(l.i+1)+'.</b> '+fm(l.d)+' straight line, bearing '+Math.round(l.b)+'° '+card(l.b)+(l.avoid.length?' <b style="color:#c92a2a">REFUSED</b>':'')+protHtml(l)+'</li>';}).join('')+'</ol>';
    h+='<div class="hb-note">Total '+fm(tot)+' as straight lines. <b>Legs are straight lines, not a path</b>: no terrain, track or obstacle routing until the off-trail pathfinder is built.</div>';
    if(blocked)h+=window.gfAvoid.avoidLabel('','Start route is disabled: at least one leg crosses an Avoid zone (hatched red and black). Straight legs cannot bend around it, so add or move a waypoint to go around.');
    if(n>1&&!window.__avN)h+='<div class="gf-stale">⚠ Avoid zones not loaded yet, so legs are not checked against them.</div>';
    if(n>1&&ten.err)h+='<div class="gf-stale">⚠ Private land and lease check not done ('+esc(ten.err)+'). Assume private land needs the landholder\'s permission.</div>';
    if(n>1&&parks.err)h+='<div class="gf-stale">⚠ Protected area and State forest check not done ('+esc(parks.err)+'). Check before you go.</div>';
    else if(n>1&&parks.gj)h+='<div class="hb-note">Protected areas checked '+parks.at.toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit'})+' (live QPWS layer, on change only).</div>';}
  if(saved.length>1||(saved.length===1&&(!R||saved[0].route_id!==R.route_id)))h+='<details class="rb-saved"><summary>Saved routes ('+saved.length+')</summary><ul>'+saved.map(function(s){return '<li>'+esc(s.name)+' · '+s.pts.length+' pts <button type="button" data-rb="load" data-id="'+esc(s.route_id)+'">Open</button></li>';}).join('')+'</ul></details>';
  root.innerHTML=h+'<div class="hb-note">Pathfinder mode: '+(strict?'Strict (default)':'Flag')+'. Protected land, leases and private land: passable, always labelled, observe only. Avoid zones: never. <button type="button" data-rb="avoid">'+(window.gfAvoid&&gfAvoid.shown()?'Hide':'Show')+' Avoid zones</button> Routes are saved on this phone only.</div>'+src(['own_routes','rb_model','parks','dcdb_tenure','avoid_ga','avoid_lu','avoid_amp','avoid_amp_b']);window.__rbView=nav?'nav':'build';}
function onClick(ev){var b=ev.target.closest('[data-rb]');if(!b)return;var a=b.dataset.rb;
  if(a==='start')start();else if(a==='end')end();else if(a==='undo')undo();else if(a==='clear')clearAll();
  else if(a==='avoid'){if(window.gfAvoid)gfAvoid.show(!gfAvoid.shown()).then(render);}
  else if(a==='rehearse'){window.__gfRBRehearse=true;if(window.gfLoadSafety)gfLoadSafety('rehearse');}
  else if(a==='load'){var s=saved.find(function(x){return x.route_id===b.dataset.id;});if(s){if(nav)end();R=JSON.parse(JSON.stringify(s));changed();if(R.pts.length)map.jumpTo({center:[R.pts[0].lon,R.pts[0].lat]});}}}
function open(){var el=panelEl();if(!el)return;active=true;bind();document.body.classList.add('rb-on');
  el.innerHTML='<div class="ep-head"><b>Route builder</b><button type="button" class="ep-x rb-x" aria-label="Close">×</button></div><div class="ep-body"><div class="rb-root"></div></div>';el.hidden=false;document.body.classList.add('earth-open');
  if(!el.__rbBound){el.__rbBound=1;el.addEventListener('click',function(e){if(e.target.closest('.rb-x')){if(!nav){active=false;document.body.classList.remove('rb-on');}return;}onClick(e);});}
  var av=(window.gfAvoid?Promise.resolve():loadAv()).then(function(){return gfAvoid.show(true);}).catch(function(e){console.warn('avoid',e);});
  return Promise.all([listSaved(),av]).then(function(){if(!R&&saved.length)R=JSON.parse(JSON.stringify(saved[0]));legScan();draw();checkParks();render();});}
function loadAv(){return new Promise(function(ok,no){var s=document.createElement('script');s.src='avoid.js?v=20261224b';s.onload=ok;s.onerror=function(){no(new Error('avoid.js'));};document.head.appendChild(s);});}
window.gfRB={open:open,active:function(){return isOn();},eatClick:eatClick,addPt:addPt,undo:undo,clear:clearAll,delPt:delPt,start:start,end:end,
  points:function(){return R?R.pts.slice():[];},legs:function(){return legs;},nav:function(){return nav;},HOLD_MS:HOLD_MS,ARRIVE_M:ARRIVE_M,
  refresh:function(){legScan();draw();render();},useForRehearse:function(){return !!window.__gfRBRehearse&&!!R&&R.pts.length>0;},off:function(){active=false;document.body.classList.remove('rb-on');}};
})();
