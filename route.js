/* GeoFossick route planner v1 (v=20261229c). Spec: specs/ROUTE_PLANNER.md R-1..R-4.
   No account, no network except fetching the bundled access_points.json. Start fix stays on the phone. */
(function(){
'use strict';
var V='20261229c';
var MAX_WAYPOINTS_PER_LINK=3;            // mobile Google Maps: 3 waypoints + destination per link
var ROAD_FACTOR=1.4, SPEED_KMH=60;       // estimate only; road routing is left to Google
var GPS_TIMEOUT_MS=15000;
var LS_TRIPS='gfRouteTrips', LS_ACTIVE='gfRouteActive', LS_FIX='gfRouteLastFix', LS_PLACES='gfRoutePlaces', LS_ACK='gfRouteHandoffAck', LS_START='gfRouteStart';
var AP=null, apMeta=null, panel=null, btn=null, markers=[], startMarker=null, tapMode=null, gpsAsked=false;
var st={trips:[],active:null,start:null};
function ls(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d;}catch(e){return d;}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function phone(){return window.matchMedia('(max-width: 700px)').matches;}
function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function uid(){return Math.random().toString(36).slice(2,9);}
function f5(x){return (+x).toFixed(5);}
function hav(a,b){var R=6371,r=Math.PI/180,dl=(b.lat-a.lat)*r,dn=(b.lon-a.lon)*r,x=Math.sin(dl/2)*Math.sin(dl/2)+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dn/2)*Math.sin(dn/2);return 2*R*Math.asin(Math.sqrt(x));}
function estMin(km){return km*ROAD_FACTOR/SPEED_KMH*60;}
function fmtMin(m){m=Math.round(m);return m<60?m+' min':Math.floor(m/60)+' h '+String(m%60).padStart(2,'0');}
function ago(t){var s=(Date.now()-t)/1000;if(s<90)return 'just now';if(s<5400)return Math.round(s/60)+' min ago';if(s<172800)return Math.round(s/3600)+' h ago';return Math.round(s/86400)+' days ago';}
function load(){st.trips=ls(LS_TRIPS,[]);st.active=ls(LS_ACTIVE,null);if(!trip())newTrip(true);st.start=ls(LS_START,null);}
function save(){lsSet(LS_TRIPS,st.trips);lsSet(LS_ACTIVE,st.active);updateDot();
  if(navigator.storage&&navigator.storage.persist&&!save.p){save.p=1;navigator.storage.persist().then(function(ok){save.persisted=ok;}).catch(function(){});}}
function trip(){for(var i=0;i<st.trips.length;i++)if(st.trips[i].id===st.active)return st.trips[i];return null;}
function newTrip(silent){var t={id:uid(),name:'Trip '+today(),created:Date.now(),days:[{id:uid(),date:today(),stops:[]}],dayIdx:0};st.trips.push(t);st.active=t.id;if(!silent)save();return t;}
function day(){var t=trip();if(t.dayIdx==null||!t.days[t.dayIdx])t.dayIdx=0;return t.days[t.dayIdx];}
function hasTodayTrip(){return st.trips.some(function(t){return t.days.some(function(d){return d.date===today()&&d.stops.length;});});}
function updateDot(){if(btn)btn.classList.toggle('has-today',hasTodayTrip());}
/* ---- link point per stop: parking > access point > site centre ---- */
function linkPt(s){if(s.parking)return {lat:s.parking.lat,lon:s.parking.lon,label:'parking point'};
  if(s.access)return {lat:s.access.lat,lon:s.access.lon,label:'access point'+(s.access.name?' ('+s.access.name+')':'')};
  return {lat:s.lat,lon:s.lon,label:'site centre, no mapped access'};}
function ll(p){return f5(p.lat)+','+f5(p.lon);}
function gStop(s){return 'https://www.google.com/maps/dir/?api=1&destination='+ll(linkPt(s))+'&travelmode=driving';}
function aStop(s){return 'https://maps.apple.com/?daddr='+ll(linkPt(s))+'&dirflg=d';}
function geoStop(s){var p=linkPt(s);return 'geo:'+ll(p)+'?q='+ll(p);}
function dayLinks(stops){var per=MAX_WAYPOINTS_PER_LINK+1,out=[];for(var i=0;i<stops.length;i+=per){var ch=stops.slice(i,i+per),dest=ch[ch.length-1],wp=ch.slice(0,-1);
  var u='https://www.google.com/maps/dir/?api=1&destination='+ll(linkPt(dest))+(wp.length?'&waypoints='+wp.map(function(s){return ll(linkPt(s));}).join('%7C'):'')+'&travelmode=driving';out.push(u);}
  return out;}
window.gfRouteLinks={gStop:gStop,aStop:aStop,geoStop:geoStop,dayLinks:dayLinks,MAX_WAYPOINTS_PER_LINK:MAX_WAYPOINTS_PER_LINK};
/* ---- ordering: nearest neighbour from start, then 2-opt (open path) ---- */
function pathLen(o,arr){var L=0,p=o;arr.forEach(function(s){L+=hav(p,s);p=s;});return L;}
function optimise(o,stops){if(stops.length<2)return stops.slice();var left=stops.slice(),res=[],p=o;
  while(left.length){var bi=0,bd=1e9;left.forEach(function(s,i){var d=hav(p,s);if(d<bd){bd=d;bi=i;}});p=left.splice(bi,1)[0];res.push(p);}
  var imp=true,n=0;while(imp&&n++<50){imp=false;for(var i=0;i<res.length-1;i++)for(var k=i+1;k<res.length;k++){var c=res.slice(0,i).concat(res.slice(i,k+1).reverse(),res.slice(k+1));if(pathLen(o,c)<pathLen(o,res)-1e-9){res=c;imp=true;}}}
  return res;}
/* ---- start point (R-1) ---- */
function setStart(s){st.start=s;lsSet(LS_START,s);render();drawMap();}
function requestFix(){if(!navigator.geolocation){if(window.gfEngine&&gfEngine.toast)gfEngine.toast('GPS unavailable on this device or browser.',{kind:'error',id:'gps'});noFix('no geolocation on this device');return;}
  gpsAsked=true;setStatus('Getting your position (up to 15 s)…');
  navigator.geolocation.getCurrentPosition(function(p){var f={lat:p.coords.latitude,lon:p.coords.longitude,acc:Math.round(p.coords.accuracy||0),t:Date.now()};lsSet(LS_FIX,f);setStart({type:'gps',lat:f.lat,lon:f.lon,acc:f.acc,t:f.t});setStatus('');},
    function(err){if(window.gfEngine&&gfEngine.toast)gfEngine.toast(gfEngine.gpsErrorMessage(err),{kind:'error',id:'gps'});noFix(err&&err.code===1?'location permission denied':'no GPS fix');},{enableHighAccuracy:true,timeout:GPS_TIMEOUT_MS,maximumAge:0});}
function noFix(why){var f=ls(LS_FIX,null);
  if(f){setStart({type:'last',lat:f.lat,lon:f.lon,acc:f.acc,t:f.t});setStatus(why+' — using where you were '+ago(f.t)+'.');}
  else{st.start=null;lsSet(LS_START,null);setStatus(why+'. Tap the map to set a start, or pick a saved place.');render();beginTap('start');}}
function startLabel(){var s=st.start;if(!s)return '<b>No start set</b> — tap “Use my location”, pick a saved place or tap the map.';
  if(s.type==='gps')return 'From your current position (±'+s.acc+' m, '+ago(s.t)+')';
  if(s.type==='last')return 'From where you were '+ago(s.t)+' (last known position)';
  if(s.type==='place')return 'From saved place: '+esc(s.name);return 'From the point you tapped';}
function beginTap(mode){tapMode=mode;document.body.classList.add('route-tapping');var b=document.getElementById('route-tapbar');if(b){b.querySelector('span').textContent=mode==='start'?'Tap the map to set your start':'Tap the map to add a stop';b.hidden=false;}}
function endTap(){tapMode=null;document.body.classList.remove('route-tapping');var b=document.getElementById('route-tapbar');if(b)b.hidden=true;}
/* ---- stops ---- */
function cellCentroid(id){var c=null;try{var fs=map.querySourceFeatures?null:null;}catch(e){}return c;}
function addCellStop(p){var d=day();if(d.stops.some(function(s){return s.cellId===p.id;})){return false;}
  var c=window.gfRouteCentroids&&window.gfRouteCentroids[p.id];var a=AP&&AP[p.id];
  var s={id:uid(),cellId:p.id,kind:p.kind,name:(p.kind==='unworked'?'Unworked: ':'')+(p.material?String(p.material).charAt(0).toUpperCase()+String(p.material).slice(1):'Site')+(p.stream?' · '+p.stream:'')+' ('+p.id+')',lat:c?c[1]:null,lon:c?c[0]:null};
  if(a&&!a.fallback)s.access={lat:a.lat,lon:a.lon,name:a.name,highway:a.highway,dist_m:a.dist_m};
  if(s.lat==null&&a){s.lat=a.lat;s.lon=a.lon;}
  d.stops.push(s);save();
  if(!s.access&&String(p.id).indexOf('q-')===0&&window.gfGrid){
   gfGrid.cell(p.id).then(function(c){var a=c&&c.access;if(a&&!a.fallback&&a.lat!=null&&a.lon!=null){
     s.access={lat:a.lat,lon:a.lon,name:a.name,highway:a.highway,dist_m:a.dist_m,source:'OpenStreetMap',licence:'ODbL 1.0',data_as_of:a.data_as_of};save();if(isOpen())render();
   }}).catch(function(e){console.warn('route access',e);});
  }
  return true;}
function addPointStop(lat,lon){var d=day();d.stops.push({id:uid(),kind:'pin',name:'Dropped pin '+(d.stops.length+1),lat:lat,lon:lon});save();}
/* ---- privacy notice before first hand-off ---- */
function handoff(href,ev){if(ls(LS_ACK,false))return true;if(ev)ev.preventDefault();
  var m=document.getElementById('route-notice');m.hidden=false;m.dataset.href=href;return false;}
/* ---- UI ---- */
function setStatus(t){var e=panel&&panel.querySelector('.rt-status');if(e){e.textContent=t;e.hidden=!t;}}
function render(){if(!panel)return;var t=trip(),d=day(),o=st.start;var places=ls(LS_PLACES,[]);
  var h='<div class="rt-head"><b>Route planner</b><button class="rt-x" type="button" aria-label="Close route planner">×</button></div><div class="rt-body">';
  h+='<div class="rt-sec"><div class="rt-start">'+startLabel()+'</div><div class="rt-status" hidden></div><div class="rt-row">'+
     '<button type="button" data-a="gps">Use my location</button><button type="button" data-a="tapstart">Tap map</button>'+
     '<select data-a="place" aria-label="Saved places"><option value="">Saved places…</option>'+places.map(function(p,i){return '<option value="'+i+'">'+esc(p.name)+'</option>';}).join('')+'</select>'+
     (o?'<button type="button" data-a="saveplace">Save start as place</button>':'')+'</div><div class="rt-note">Your start stays on this phone and is never put in a map link.</div></div>';
  h+='<div class="rt-sec rt-trip"><select data-a="trip" aria-label="Trip">'+st.trips.map(function(x){return '<option value="'+x.id+'"'+(x.id===t.id?' selected':'')+'>'+esc(x.name)+'</option>';}).join('')+'</select>'+
     '<button type="button" data-a="newtrip">New trip</button><button type="button" data-a="deltrip">Delete trip</button></div>';
  h+='<div class="rt-days">'+t.days.map(function(x,i){return '<button type="button" data-a="day" data-i="'+i+'" class="'+(i===t.dayIdx?'on':'')+'">Day '+(i+1)+(x.date===today()?' (today)':'')+'</button>';}).join('')+
     '<button type="button" data-a="addday" aria-label="Add day">+ Day</button></div>';
  h+='<div class="rt-row"><label>Date <input type="date" data-a="date" value="'+esc(d.date)+'"></label><button type="button" data-a="tapstop">+ Stop by map tap</button><button type="button" data-a="opt"'+(d.stops.length>1&&o?'':' disabled')+'>Optimise order</button></div>';
  if(!d.stops.length)h+='<div class="rt-empty">No stops yet. Use “Route here” on a hotspot or unworked cell, or add a stop by tapping the map.</div>';
  var prev=o,cum=0;h+='<ol class="rt-stops">';
  d.stops.forEach(function(s,i){var lp=linkPt(s),leg='';if(prev){var km=hav(prev,lp),mn=estMin(km);cum+=mn;leg='≈ '+km.toFixed(1)+' km straight · est. '+fmtMin(mn)+(i?' (cumulative '+fmtMin(cum)+')':' from start');}prev=lp;
    h+='<li class="rt-stop" data-id="'+s.id+'"><div class="rt-sn"><b>'+(i+1)+'. '+esc(s.name)+'</b><span class="rt-mv"><button type="button" data-a="up" aria-label="Move up"'+(i?'':' disabled')+'>▲</button><button type="button" data-a="down" aria-label="Move down"'+(i<d.stops.length-1?'':' disabled')+'>▼</button><button type="button" data-a="rm" aria-label="Remove stop">✕</button></span></div>'+
      '<div class="rt-lp'+(lp.label.indexOf('site centre')===0?' fb':'')+'">Link goes to: '+esc(lp.label)+(s.access&&s.access.dist_m!=null?' · '+s.access.dist_m+' m from cell edge':'')+'</div>'+
      (leg?'<div class="rt-leg">'+leg+'</div>':'')+
      '<div class="rt-links"><a class="rt-out" data-kind="google" href="'+gStop(s)+'" target="_blank" rel="noopener noreferrer">Open in Google Maps</a><a class="rt-out" data-kind="apple" href="'+aStop(s)+'" target="_blank" rel="noopener noreferrer">Apple Maps</a><a class="rt-out" data-kind="geo" href="'+geoStop(s)+'">geo: link</a><button type="button" data-a="copy">Copy coords</button></div></li>';});
  h+='</ol>';
  if(d.stops.length){var L=dayLinks(d.stops);h+='<div class="rt-sec rt-day">'+L.map(function(u,i){return '<a class="rt-out rt-dayl" data-kind="google-day" href="'+u+'" target="_blank" rel="noopener noreferrer">Open day in Google Maps'+(L.length>1?' — Part '+(i+1)+' of '+L.length:'')+'</a>';}).join('')+
    '<div class="rt-note">Times are estimates: straight-line distance × '+ROAD_FACTOR+' road factor at '+SPEED_KMH+' km/h. Google Maps does the real road route from wherever you are when you open it. Long days are split into parts of '+(MAX_WAYPOINTS_PER_LINK+1)+' stops.</div></div>';}
  h+='<div class="rt-row rt-exp"><button type="button" data-a="json">Export JSON</button><button type="button" data-a="gpx">Export GPX</button></div>';
  if(apMeta)h+='<div class="rt-note">Hotspot links use the nearest public road point (OpenStreetMap, ODbL; data '+esc((apMeta.osm_timestamp||apMeta.built||'').slice(0,10))+'), not the exact cell. A road point is not permission to cross private land.</div>';
  h+='<div class="rt-note">Saved on this phone only (no account).</div></div>';
  panel.innerHTML=h+(window.gfSrc?gfSrc(['hotspot','access','user']):'');}
function dl(name,text,type){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},500);}
function gpx(t){var x='<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GeoFossick" xmlns="http://www.topografix.com/GPX/1/1">\n';
  t.days.forEach(function(d,di){d.stops.forEach(function(s,i){var p=linkPt(s);x+='<wpt lat="'+f5(p.lat)+'" lon="'+f5(p.lon)+'"><name>'+esc('D'+(di+1)+'-'+(i+1)+' '+s.name)+'</name><desc>'+esc(p.label+' · '+d.date)+'</desc></wpt>\n';});});
  t.days.forEach(function(d,di){x+='<rte><name>'+esc(t.name+' day '+(di+1)+' '+d.date)+'</name>';d.stops.forEach(function(s){var p=linkPt(s);x+='<rtept lat="'+f5(p.lat)+'" lon="'+f5(p.lon)+'"><name>'+esc(s.name)+'</name></rtept>';});x+='</rte>\n';});
  return x+'</gpx>\n';}
function onClick(e){var a=e.target.closest('[data-a],a.rt-out,.rt-x');if(!a)return;
  if(a.classList.contains('rt-x')){setOpen(false);return;}
  if(a.tagName==='A'){handoff(a.href,e);return;}
  var act=a.dataset.a,t=trip(),d=day(),li=a.closest('.rt-stop'),i=li?d.stops.findIndex(function(s){return s.id===li.dataset.id;}):-1;
  if(a.tagName==='SELECT'||a.tagName==='INPUT')return;
  if(act==='gps')requestFix();
  else if(act==='tapstart'){beginTap('start');}
  else if(act==='tapstop'){beginTap('stop');}
  else if(act==='saveplace'){var n=prompt('Name for this place (e.g. Palmwoods)');if(n){var P=ls(LS_PLACES,[]);P.push({name:n,lat:st.start.lat,lon:st.start.lon});lsSet(LS_PLACES,P);render();}}
  else if(act==='newtrip'){newTrip();render();drawMap();}
  else if(act==='deltrip'){if(confirm('Delete this trip?')){st.trips=st.trips.filter(function(x){return x.id!==t.id;});st.active=st.trips[0]&&st.trips[0].id;if(!trip())newTrip(true);save();render();drawMap();}}
  else if(act==='day'){t.dayIdx=+a.dataset.i;save();render();drawMap();}
  else if(act==='addday'){var last=t.days[t.days.length-1].date,dt=new Date(last+'T00:00:00');dt.setDate(dt.getDate()+1);t.days.push({id:uid(),date:dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0'),stops:[]});t.dayIdx=t.days.length-1;save();render();drawMap();}
  else if(act==='opt'&&st.start){d.stops=optimise(st.start,d.stops);save();render();drawMap();}
  else if(act==='up'&&i>0){var x=d.stops.splice(i,1)[0];d.stops.splice(i-1,0,x);save();render();drawMap();}
  else if(act==='down'&&i>=0&&i<d.stops.length-1){var y=d.stops.splice(i,1)[0];d.stops.splice(i+1,0,y);save();render();drawMap();}
  else if(act==='rm'&&i>=0){d.stops.splice(i,1);save();render();drawMap();}
  else if(act==='copy'&&i>=0){var p=linkPt(d.stops[i]),txt=ll(p);(navigator.clipboard?navigator.clipboard.writeText(txt):Promise.reject()).then(function(){setStatus('Copied '+txt);},function(){prompt('Coordinates',txt);});}
  else if(act==='json'){dl(t.name.replace(/\W+/g,'_')+'.json',JSON.stringify(t,null,1),'application/json');}
  else if(act==='gpx'){dl(t.name.replace(/\W+/g,'_')+'.gpx',gpx(t),'application/gpx+xml');}}
function onChange(e){var a=e.target,t=trip();if(a.dataset.a==='trip'){st.active=a.value;save();render();drawMap();}
  else if(a.dataset.a==='date'){day().date=a.value;save();render();}
  else if(a.dataset.a==='place'&&a.value!==''){var P=ls(LS_PLACES,[])[+a.value];if(P)setStart({type:'place',name:P.name,lat:P.lat,lon:P.lon});}}
/* ---- map markers for active day (DOM markers, no glyphs needed) ---- */
function drawMap(){if(!window.maplibregl||!window.map)return;markers.forEach(function(m){m.remove();});markers=[];if(startMarker){startMarker.remove();startMarker=null;}
  if(!isOpen())return;var d=day();d.stops.forEach(function(s,i){var p=linkPt(s),el=document.createElement('div');el.className='rt-mk';el.textContent=i+1;markers.push(new maplibregl.Marker({element:el}).setLngLat([p.lon,p.lat]).addTo(map));});
  if(st.start){var e2=document.createElement('div');e2.className='rt-mk rt-mk-start';e2.textContent='S';startMarker=new maplibregl.Marker({element:e2}).setLngLat([st.start.lon,st.start.lat]).addTo(map);}}
/* ---- open/close + mutual exclusion (phone) ---- */
function isOpen(){return document.body.classList.contains('route-open');}
function menuOpen(){return !document.body.classList.contains('panel-collapsed');}
function setOpen(on){if(!panel)return;if(on){if(phone()){if(window.gfList&&gfList.isOpen())gfList.close();if(window.gfExplain&&gfExplain.isOpen())gfExplain.close();if(menuOpen()){var pt=document.getElementById('panelToggle');if(pt)pt.click();}}
    document.body.classList.add('route-open');panel.hidden=false;render();if(!gpsAsked&&(!st.start||st.start.type!=='place'))requestFix();}
  else{document.body.classList.remove('route-open');panel.hidden=true;endTap();}
  btn.setAttribute('aria-expanded',on?'true':'false');drawMap();}
function open(){setOpen(true);}function close(){setOpen(false);}
var _prevCls='';new MutationObserver(function(){var c=document.body.className;if(c===_prevCls)return;var was=_prevCls;_prevCls=c;if(!isOpen()||!phone())return;
  var b=document.body.classList;var opened=function(k){return b.contains(k)&&(' '+was+' ').indexOf(' '+k+' ')<0;};
  if(opened('list-open')||opened('sm-open')||(menuOpen()&&(' '+was+' ').indexOf(' panel-collapsed ')>=0))setOpen(false);}).observe(document.body,{attributes:true,attributeFilter:['class']});
/* ---- Route here (sheet addition) ---- */
window.gfRouteButton=function(p){if(!p||!p.id||(p.kind!=='hotspot'&&p.kind!=='unworked'))return '';return '<div class="rt-here-wrap"><button type="button" class="rt-here" data-cell="'+esc(p.id)+'">Route here</button></div>';};
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.rt-here');if(!b)return;e.preventDefault();var H=(typeof HOT_BY_ID!=='undefined'?HOT_BY_ID:window.HOT_BY_ID)||{};var p=H[b.dataset.cell];if(!p)return;
  var added=addCellStop(p);if(typeof closeHot==='function')closeHot();setOpen(true);setStatus(added?'Added '+(p.label||p.id)+' to Day '+(trip().dayIdx+1)+'.':'Already in this day.');});
/* ---- init ---- */
function centroids(){try{fetch('data/hotspots.geojson?v='+V).then(function(r){return r.json();}).then(function(g){var C={};g.features.forEach(function(f){var r=f.geometry.type==='Polygon'?f.geometry.coordinates[0]:f.geometry.coordinates[0][0];var x=0,y=0,n=r.length-1;for(var i=0;i<n;i++){x+=r[i][0];y+=r[i][1];}C[f.properties.id]=[x/n,y/n];});window.gfRouteCentroids=C;if(window.gfGrid)gfGrid.index().then(function(){gfGrid.rows().forEach(function(x){if(!C[x.p.id])C[x.p.id]=x.c;});}).catch(function(){});}).catch(function(){});}catch(e){}}
function init(){load();
  btn=document.createElement('button');btn.id='routeToggle';btn.type='button';btn.setAttribute('aria-label','Route planner');btn.setAttribute('aria-expanded','false');btn.title='Route planner';
  btn.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 2.5a3.5 3.5 0 0 0-3.5 3.5c0 2.6 3.5 6.5 3.5 6.5s3.5-3.9 3.5-6.5A3.5 3.5 0 0 0 6 2.5zm0 4.8a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6zM18 10.5a3.5 3.5 0 0 0-3.5 3.5c0 2.6 3.5 6.5 3.5 6.5s3.5-3.9 3.5-6.5a3.5 3.5 0 0 0-3.5-3.5zm0 4.8a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6z" fill="currentColor"/><path d="M6 13.5c0 4 4 4.5 6 4.5M7.5 6.5c4 0 9 .5 9.5 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2 2"/></svg><span class="rt-dot" aria-hidden="true"></span>';
  btn.addEventListener('click',function(){setOpen(!isOpen());});
  panel=document.createElement('div');panel.id='route-panel';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Route planner');document.body.appendChild(panel);
  panel.addEventListener('click',onClick);panel.addEventListener('change',onChange);
  var tb=document.createElement('div');tb.id='route-tapbar';tb.hidden=true;tb.innerHTML='<span></span><button type="button" aria-label="Cancel">Cancel</button>';tb.querySelector('button').onclick=endTap;document.body.appendChild(tb);
  var nt=document.createElement('div');nt.id='route-notice';nt.hidden=true;nt.setAttribute('role','alertdialog');nt.innerHTML='<div class="rt-nbox"><b>Opening another map app</b><p>This sends the stop\'s coordinates to Google/Apple (or the map app you choose). Your start position is not sent. Hotspot stops use the nearest public road point, not the exact cell.</p><div class="rt-row"><button type="button" class="rt-ok">Continue</button><button type="button" class="rt-cancel">Cancel</button></div></div>';
  nt.querySelector('.rt-ok').onclick=function(){lsSet(LS_ACK,Date.now());nt.hidden=true;var h=nt.dataset.href;if(h){if(h.indexOf('geo:')===0)location.href=h;else window.open(h,'_blank','noopener');}};
  nt.querySelector('.rt-cancel').onclick=function(){nt.hidden=true;};document.body.appendChild(nt);
  var tries=0;(function place(){var w=document.querySelector('.gf-dot-ctrl');if(w){var lt=document.getElementById('listToggle');if(lt&&lt.parentNode===w)w.insertBefore(btn,lt.nextSibling);else if(tries>80)w.appendChild(btn);else{tries++;return setTimeout(place,100);}}else if(tries++<60)return setTimeout(place,100);else{btn.classList.add('gf-fallback');document.body.appendChild(btn);}updateDot();})();
  fetch('data/access_points.json?v='+V).then(function(r){return r.json();}).then(function(j){AP=j.cells;apMeta=j.meta;if(isOpen())render();}).catch(function(){});
  centroids();
  (function hook(){if(!window.map||!map.on)return setTimeout(hook,200);map.on('click',function(e){if(!tapMode)return;var m=tapMode;endTap();if(typeof closeHot==='function')setTimeout(closeHot,0);
    if(m==='start'){setStart({type:'tap',lat:e.lngLat.lat,lon:e.lngLat.lng,t:Date.now()});setStatus('');}else{addPointStop(e.lngLat.lat,e.lngLat.lng);render();drawMap();}});})();
  window.__routeReady=true;}
window.gfRoute={open:open,close:close,isOpen:isOpen,state:st,optimise:optimise,linkPt:linkPt,addCellStop:addCellStop,requestFix:requestFix};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
