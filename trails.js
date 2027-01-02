/* GeoFossick graded trails (v=20270102a; Phase 2 router hooks 20261227a: loadArea, demReady, elev, Route here): 4WD, trail bike and bushwalking tracks graded per section ON THE PHONE.
   Geometry + official/OSM tags come from data/trails/<pack>.json (also in the offline area packs).
   Slope is sampled here from Terrarium DEM tiles (z12, ~34 m/px) that the service worker serves from the pack/tile cache.
   Work is time-sliced (<= 6 ms per slice) so panning stays smooth; nothing runs unless a trail layer is on. */
(function(){
'use strict';
var V='20270102a', DEM='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', DZ=12;
var SECTION_M=150, STEP_M=50, SLICE_MS=6, MIN_GRADE_ZOOM=11;
var TYPES={'4wd':{name:'4WD tracks',grades:['Easy','Medium','Difficult','Extreme'],slope:[10,20,30]},
           bike:{name:'Trail bike routes',grades:['Easy','Medium','Difficult','Extreme'],slope:[8,15,25]},
           mtb:{name:'MTB / bush push bike trails',grades:['Easy','Moderate','Hard','Very hard'],slope:[8,15,25]},
           walk:{name:'Bushwalking tracks',grades:['Easy','Moderate','Hard','Very hard'],slope:[8,15,25]}};
var COLORS=['#2f9e44','#f59f00','#e8590c','#c92a2a'];
var IDX=null, IDX_URL=null, onUpdateCb=null, suppressPanel=false, packs={}, raw=[], graded={}, active={}, queue=[], tiles={}, tileOrder=[], panel=null, pendingFlush=false, stats={sections:0,tracks:0,ms:0};
function getMap(){return (typeof map!=='undefined'&&map)||window.navMap||window.gfMap;}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
/* ---------- DEM sampling on device ---------- */
function lon2x(lon,z){return (lon+180)/360*Math.pow(2,z);}
function lat2y(lat,z){var r=lat*Math.PI/180;return (1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*Math.pow(2,z);}
function getTile(x,y){var k=x+'/'+y;if(tiles[k])return tiles[k];
  tiles[k]=fetch(DEM.replace('{z}',DZ).replace('{x}',x).replace('{y}',y),{mode:'cors'}).then(function(r){if(!r.ok)throw new Error(r.status);return r.blob();}).then(function(b){return createImageBitmap(b);}).then(function(bm){
    var c=(typeof OffscreenCanvas!=='undefined')?new OffscreenCanvas(256,256):Object.assign(document.createElement('canvas'),{width:256,height:256});var g=c.getContext('2d',{willReadFrequently:true});g.drawImage(bm,0,0);
    var d=g.getImageData(0,0,256,256).data,e=new Float32Array(65536);for(var i=0;i<65536;i++)e[i]=d[i*4]*256+d[i*4+1]+d[i*4+2]/256-32768;return e;}).catch(function(){return null;});
  tileOrder.push(k);if(tileOrder.length>96){delete tiles[tileOrder.shift()];}return tiles[k];}
function elevSync(lon,lat){var fx=lon2x(lon,DZ),fy=lat2y(lat,DZ),tx=Math.floor(fx),ty=Math.floor(fy),t=tiles[tx+'/'+ty];if(!t||!t.v)return null;var e=t.v;
  var px=Math.min(254.999,Math.max(0,(fx-tx)*256-.5)),py=Math.min(254.999,Math.max(0,(fy-ty)*256-.5)),x0=px|0,y0=py|0,ax=px-x0,ay=py-y0;
  return e[y0*256+x0]*(1-ax)*(1-ay)+e[y0*256+x0+1]*ax*(1-ay)+e[(y0+1)*256+x0]*(1-ax)*ay+e[(y0+1)*256+x0+1]*ax*ay;}
function needTiles(coords){var s={};coords.forEach(function(c){s[Math.floor(lon2x(c[0],DZ))+'/'+Math.floor(lat2y(c[1],DZ))]=1;});return Object.keys(s);}
function ensureTiles(keys){return Promise.all(keys.map(function(k){var p=k.split('/');var pr=getTile(+p[0],+p[1]);return pr.then(function(v){pr.v=v;tiles[k]&&(tiles[k].v=v);});}));}
/* ---------- geometry helpers ---------- */
function dist(a,b){var kx=111320*Math.cos(a[1]*Math.PI/180);return Math.hypot((b[0]-a[0])*kx,(b[1]-a[1])*110574);}
function resample(c,step){var out=[c[0]],acc=0;for(var i=1;i<c.length;i++){var a=c[i-1],b=c[i],d=dist(a,b),t=step-acc;while(d>=t&&d>0){var f=t/d;a=[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];out.push(a);d=dist(a,b);t=step;acc=0;}acc+=d;}
  var last=c[c.length-1];if(dist(out[out.length-1],last)>1)out.push(last);return out;}
/* ---------- grading ---------- */
function surfaceClass(p){var t=p.t,s=String(p.surface||'').toLowerCase(),c=0;
  var tt={grade1:0,grade2:0,grade3:1,grade4:2,grade5:3}[p.tracktype];if(tt!=null)c=Math.max(c,tt);
  var sm={excellent:0,good:0,intermediate:0,bad:1,very_bad:2,horrible:3,very_horrible:3,impassable:3}[p.smoothness];if(sm!=null)c=Math.max(c,sm);
  if(/sand|mud|rock|stone|boulder/.test(s))c=Math.max(c,2);else if(t!=='walk'&&/unsealed|gravel|dirt|ground|earth|unpaved/.test(s))c=Math.max(c,t==='4wd'?0:1);
  if(p.qp_class){var q=parseInt(String(p.qp_class).replace(/\D/g,''),10);if(q)c=Math.max(c,q<=2?0:q===3?1:q===4?2:3);}
  if(p.sac_scale){c=Math.max(c,{hiking:0,mountain_hiking:1,demanding_mountain_hiking:2,alpine_hiking:3,demanding_alpine_hiking:3,difficult_alpine_hiking:3}[p.sac_scale]||0);}
  if(p.mtb_scale){var m=parseInt(p.mtb_scale,10);if(!isNaN(m))c=Math.max(c,Math.min(3,m));}
  if(p['4wd_only']==='yes'&&t==='4wd')c=Math.max(c,1);
  return c;}
function slopeClass(t,pct){var th=TYPES[t].slope;return pct<th[0]?0:pct<th[1]?1:pct<th[2]?2:3;}
function restricted(p){var v=function(x){return /^(no|private|forestry|agricultural|permit|destination)$/i.test(String(x||''));};
  if(p.t==='4wd')return v(p.access)||v(p.motor_vehicle)||v(p.motorcar);if(p.t==='bike')return v(p.access)||v(p.motorcycle)||v(p.motor_vehicle)||(p.qp_tb&&/^n/i.test(p.qp_tb));return v(p.access)||v(p.foot)||(p.qp_ped&&/^n/i.test(p.qp_ped))||/closed/i.test(p.qp_status||'');}
function gradeTrack(f){var p=f.properties,pts=resample(f.geometry.coordinates,STEP_M),z=pts.map(function(c){return elevSync(c[0],c[1]);}),sc=surfaceClass(p),out=[],per=Math.max(1,Math.round(SECTION_M/STEP_M));
  for(var i=0;i<pts.length-1;i+=per){var j=Math.min(pts.length-1,i+per),mx=0,ok=true;for(var k=i;k<j;k++){if(z[k]==null||z[k+1]==null){ok=false;break;}var d=dist(pts[k],pts[k+1]);if(d>5)mx=Math.max(mx,Math.abs(z[k+1]-z[k])/d*100);}
    var g=ok?Math.max(slopeClass(p.t,mx),sc):-1;
    out.push({type:'Feature',properties:{t:p.t,g:g,gl:g<0?'Ungraded (no terrain)':TYPES[p.t].grades[g],slope:ok?Math.round(mx):null,sc:sc,surface:p.surface||'',tracktype:p.tracktype||'',name:p.name||null,src:p.src,park:p.park?1:0,r:restricted(p)?1:0,tid:f.id,rm:rideClass(f).mtb?1:0,rb:rideClass(f).moto?1:0,mc:p.motorcycle||'',mv:p.motor_vehicle||'',bc:p.bicycle||'',qtb:p.qp_tb||'',qmtb:p.qp_mtb||'',ms:p.mtb_scale||''},geometry:{type:'LineString',coordinates:pts.slice(i,j+1)}});}
  return out;}
/* ---------- data loading ---------- */
function inView(b,v){return !(b[2]<v[0]||b[0]>v[2]||b[3]<v[1]||b[1]>v[3]);}
function loadPacksInView(){if(!IDX)return Promise.resolve();var B=getMap().getBounds(),v=[B.getWest(),B.getSouth(),B.getEast(),B.getNorth()];return loadPacksIn(v);}
/* 20261227a: the on-device trail router loads the packs covering a route box (same cache, same dedupe) without switching layers on */
/* 20270102a E-08: offline the service worker answers missing packs with an empty 504; say so instead of a JSON parse error */
function okJson(r){if(!r.ok)throw new Error(r.status===504||navigator.onLine===false?'No trail packs downloaded for this area — download one from Packs while online.':'Trail data unavailable (HTTP '+r.status+').');return r.json();}
function loadArea(v){return (IDX?Promise.resolve():fetch((IDX_URL||'data/trails/index.json')+'?v='+V).then(okJson).then(function(j){IDX=j;if(!IDX_URL)IDX_URL='data/trails/index.json';})).then(function(){return loadPacksIn(v);}).then(function(){return raw;});}
function demReady(v){var x0=Math.floor(lon2x(v[0],DZ)),x1=Math.floor(lon2x(v[2],DZ)),y0=Math.floor(lat2y(v[3],DZ)),y1=Math.floor(lat2y(v[1],DZ)),keys=[];
  if((x1-x0+1)*(y1-y0+1)>64)return Promise.resolve({ok:false,tiles:0,reason:'route area too large for terrain tiles'});
  for(var x=x0;x<=x1;x++)for(var y=y0;y<=y1;y++)keys.push(x+'/'+y);
  return ensureTiles(keys).then(function(){var n=keys.filter(function(k){return tiles[k]&&tiles[k].v;}).length;return {ok:n===keys.length,tiles:n,of:keys.length,reason:n<keys.length?(n?'some terrain tiles missing':'terrain tiles not cached and not reachable'):''};});}
function loadPacksIn(v){
  return Promise.all(IDX.packs.filter(function(p){return inView(p.bbox,v);}).map(function(p){if(packs[p.id])return packs[p.id];
    return packs[p.id]=fetch(p.url+'?v='+V).then(okJson).then(function(j){return addPack(p.id,j.features||[]);}).catch(function(){packs[p.id]=null;});}));}
/* 20261229b: merge a trail pack in <= 8 ms slices so a big pack (r01 / r11, tens of thousands of tracks) never freezes the UI */
function addPack(id,fs){if(!raw._k)raw._k={};var i=0;return new Promise(function(ok){(function run(){var t0=performance.now();
  for(;i<fs.length;i++){var f=fs[i];f.id=id+':'+i;var c0=f.geometry.coordinates[0],k=(c0&&typeof c0[0]==='number'?'['+c0[0]+','+c0[1]+']':JSON.stringify(c0))+f.properties.t+(f.properties.name||'');if(!raw._k[k]){raw._k[k]=1;if(f.properties.name&&/^(track|unnamed|unknown|road)$/i.test(f.properties.name))f.properties.name=null;raw.push(f);}
    if(performance.now()-t0>8&&i+1<fs.length){i++;setTimeout(run,0);return;}}
  ok();})();});}
/* 20261228f: three riding modes. bike = Trail Bike / Dirt Bike (kept as the legacy key), mtb = MTB / Bush Push Bike.
   Road Cycling is drawn from data/nav-qld/ride (paved cycleways) by nav.js, never from these off-road packs. */
function closedP(p){return /closed/i.test(String(p.qp_status||''))||/closed|decommission/i.test(String(p.op_status||''));}
function noPub(x){return /^(no|private)$/i.test(String(x||''));}
function isMtb(p){var g=String(p.qp_mtb||'');
  if(/^(easy|intermediate|difficult|very difficult|extreme)$/i.test(g))return !closedP(p);
  if(p.mtb_scale!=null&&p.mtb_scale!=='')return !closedP(p)&&!noPub(p.bicycle)&&!noPub(p.access);
  if(p.t==='4wd'){ /* off-road bush / fire trails rideable by push bike unless bicycles or the public are excluded */
    if(/^(no|dismount|private)$/i.test(String(p.bicycle||''))||noPub(p.access)||noPub(p.motor_vehicle)&&/^(no|private)$/i.test(String(p.bicycle||'')))return false;
    if(/^(private|permit)$/i.test(String(p.access||'')))return false;
    return !closedP(p);}
  return false;}
function isMoto(p){
  if(/^(no|private)$/i.test(String(p.motorcycle||''))||closedP(p))return false;
  if(p.t==='bike')return !(p.qp_tb&&/^n/i.test(p.qp_tb));
  /* national-park / QPWS walking singletrack is never a legal dirt-bike trail unless QPWS marks trail bikes = Yes */
  if(p.t==='walk')return /^y/i.test(String(p.qp_tb||''));
  if(p.t==='4wd'){ /* bush / State forest fire trails and 4WD tracks, unless motor vehicles are excluded */
    if(noPub(p.motor_vehicle)||/^(no|private|permit)$/i.test(String(p.access||''))||/^(no|private)$/i.test(String(p.motorcar||'')))return false;
    return true;}
  return false;}
function rideClass(f){var p=f.properties;if(f._ride)return f._ride;return f._ride={mtb:isMtb(p),moto:isMoto(p)};}
function activeRaw(){return raw.filter(function(f){var t=f.properties.t;if(active[t])return true;if(!active.mtb&&!active.moto&&!active.bike)return false;var c=rideClass(f);return !!((active.mtb&&c.mtb)||((active.moto||active.bike)&&c.moto&&t!=='bike'));});}
/* Label lines: the official QPWS/QLD data is split into short pieces (walk median ~100 m), too short to fit a name along the line.
   Chain contiguous pieces with the same name + type into one line per track. Rebuilt only when the loaded data or active types change. */
function mergeForLabels(fs){var g={},out=[],key=function(c){return c[0].toFixed(5)+','+c[1].toFixed(5);};
  fs.forEach(function(f){var p=f.properties;if(!p.name)return;var k=p.t+'|'+p.name;(g[k]=g[k]||[]).push(f.geometry.coordinates.slice());});
  Object.keys(g).forEach(function(k){var parts=g[k],nm=k.slice(k.indexOf('|')+1),t=k.slice(0,k.indexOf('|')),ends={},use=parts.map(function(){return true;});
    parts.forEach(function(q,i){[key(q[0]),key(q[q.length-1])].forEach(function(e){(ends[e]=ends[e]||[]).push(i);});});
    function grow(cur,atEnd){for(;;){var e=key(atEnd?cur[cur.length-1]:cur[0]),cand=(ends[e]||[]).filter(function(i){return use[i];});if(cand.length!==1)return cur;
      var i=cand[0],q=parts[i];use[i]=false;var qf=key(q[0])===e;
      if(atEnd)cur=cur.concat((qf?q:q.slice().reverse()).slice(1));else cur=(qf?q.slice().reverse():q).slice(0,-1).concat(cur);}}
    for(var i=0;i<parts.length;i++){if(!use[i])continue;use[i]=false;var cur=grow(grow(parts[i],true),false);
      var L=lineLen(cur),sm=smooth(simplify(cur,8));out.push({type:'Feature',properties:{name:nm,t:t,len:Math.round(L)},geometry:{type:'LineString',coordinates:sm}});
      /* short isolated named pieces: too short for a line label, so a point label at the midpoint (zoom 14+) */
      if(L<SHORT_M)out.push({type:'Feature',properties:{name:nm,t:t,len:Math.round(L),pt:1},geometry:{type:'Point',coordinates:along(cur,L/2)}});}});
  return out;}
/* Label geometry only (grading untouched): Douglas-Peucker simplify (~12 m) then 2 Chaikin passes, so glyphs follow a smooth curve instead of drifting off tight bends. */
var SHORT_M=1200;
function lineLen(c){var L=0;for(var i=1;i<c.length;i++)L+=dist(c[i-1],c[i]);return L;}
function along(c,d){for(var i=1;i<c.length;i++){var s=dist(c[i-1],c[i]);if(d<=s&&s>0){var f=d/s;return [c[i-1][0]+(c[i][0]-c[i-1][0])*f,c[i-1][1]+(c[i][1]-c[i-1][1])*f];}d-=s;}return c[c.length-1];}
function segDist(p,a,b){var kx=111320*Math.cos(a[1]*Math.PI/180),ky=110574,px=(p[0]-a[0])*kx,py=(p[1]-a[1])*ky,bx=(b[0]-a[0])*kx,by=(b[1]-a[1])*ky,l=bx*bx+by*by,t=l?Math.max(0,Math.min(1,(px*bx+py*by)/l)):0;return Math.hypot(px-t*bx,py-t*by);}
function simplify(c,tol){if(c.length<3)return c;var keep=new Uint8Array(c.length),st=[[0,c.length-1]];keep[0]=keep[c.length-1]=1;
  while(st.length){var r=st.pop(),a=r[0],b=r[1],mx=0,ix=-1;for(var i=a+1;i<b;i++){var d=segDist(c[i],c[a],c[b]);if(d>mx){mx=d;ix=i;}}if(mx>tol){keep[ix]=1;st.push([a,ix],[ix,b]);}}
  return c.filter(function(_,i){return keep[i];});}
function smooth(c){for(var n=0;n<2&&c.length>2;n++){var o=[c[0]];for(var i=0;i<c.length-1;i++){var a=c[i],b=c[i+1];o.push([a[0]*.75+b[0]*.25,a[1]*.75+b[1]*.25],[a[0]*.25+b[0]*.75,a[1]*.25+b[1]*.75]);}o.push(c[c.length-1]);c=o;}return c;}
var lblSig='';
function setRaw(){var s=getMap().getSource('gf-trails-raw'),a=activeRaw();if(s)s.setData({type:'FeatureCollection',features:a});
  var l=getMap().getSource('gf-trails-lbl'),sig=raw.length+'|'+Object.keys(active).filter(function(k){return active[k];}).join(',');
  if(l&&sig!==lblSig){lblSig=sig;l.setData({type:'FeatureCollection',features:mergeForLabels(a)});}}
function flush(){pendingFlush=false;var s=getMap().getSource('gf-trails-graded');if(!s)return;var a=[];for(var k in graded){var f=graded[k];if(f&&active[f.t])a=a.concat(f.s);}s.setData({type:'FeatureCollection',features:a});updatePanel();}
function schedule(){if(getMap().getZoom()<MIN_GRADE_ZOOM){updatePanel();return;}var B=getMap().getBounds(),v=[B.getWest(),B.getSouth(),B.getEast(),B.getNorth()];
  queue=activeRaw().filter(function(f){if(graded[f.id])return false;var c=f.geometry.coordinates,x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;c.forEach(function(p){if(p[0]<x0)x0=p[0];if(p[0]>x1)x1=p[0];if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1];});return inView([x0,y0,x1,y1],v);});
  queue.sort(function(a,b){return (b.properties.name?1:0)-(a.properties.name?1:0);});pump();}
var pumping=false;
function pump(){if(pumping||!queue.length)return;pumping=true;var f=queue.shift(),keys=needTiles(resample(f.geometry.coordinates,STEP_M));
  ensureTiles(keys).then(function(){var t0=performance.now();var secs=gradeTrack(f);graded[f.id]={t:f.properties.t,s:secs};stats.tracks++;stats.sections+=secs.length;stats.ms+=performance.now()-t0;
    if(!pendingFlush){pendingFlush=true;setTimeout(flush,400);}pumping=false;setTimeout(pump,0);}).catch(function(){pumping=false;setTimeout(pump,0);});}
/* ---------- layers ---------- */
function ensureLayers(){if(getMap().getSource('gf-trails-raw'))return;
  getMap().addSource('gf-trails-raw',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
  getMap().addSource('gf-trails-graded',{type:'geojson',data:{type:'FeatureCollection',features:[]}});getMap().addSource('gf-trails-lbl',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
  getMap().addLayer({id:'gf-trails-base',type:'line',source:'gf-trails-raw',paint:{'line-color':'#868e96','line-width':['interpolate',['linear'],['zoom'],9,1,15,3],'line-opacity':.7}});
  getMap().addLayer({id:'gf-trails-graded',type:'line',source:'gf-trails-graded',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['match',['get','g'],0,COLORS[0],1,COLORS[1],2,COLORS[2],3,COLORS[3],'#adb5bd'],'line-width':['interpolate',['linear'],['zoom'],10,2,15,5]}});
  getMap().addLayer({id:'gf-trails-restricted',type:'line',source:'gf-trails-graded',filter:['==',['get','r'],1],paint:{'line-color':'#111','line-width':1.5,'line-dasharray':[2,2]}});
  getMap().addLayer({id:'gf-trails-label-pt',type:'symbol',source:'gf-trails-lbl',minzoom:14,filter:['all',['has','name'],['==',['geometry-type'],'Point']],layout:{'text-field':['get','name'],'text-font':['Open Sans Regular,Arial Unicode MS Regular'],'text-size':11,'text-anchor':'center','text-max-width':8,'text-padding':4},paint:{'text-color':'#1b1b1b','text-halo-color':'#fff','text-halo-width':1.6}},'gf-trails-label');
  getMap().addLayer({id:'gf-trails-label',type:'symbol',source:'gf-trails-lbl',minzoom:13,filter:['all',['has','name'],['==',['geometry-type'],'LineString']],layout:{'symbol-placement':'line','text-field':['get','name'],'text-font':['Open Sans Regular,Arial Unicode MS Regular'],'text-size':12,'symbol-spacing':250,'text-max-angle':180,'text-padding':2,'text-keep-upright':true},paint:{'text-color':'#1b1b1b','text-halo-color':'#fff','text-halo-width':1.6}});
  getMap().on('click','gf-trails-graded',function(e){if(window.__navHandlesTrailPopups||(window.gfTrr&&gfTrr.eatClick()))return;var p=e.features[0].properties;new maplibregl.Popup({maxWidth:'270px',className:'tr-popup'}).setLngLat(e.lngLat).setHTML('<div class="tr-pop"><b>'+esc(p.name||'Unnamed track')+'</b>'+(window.gfTrailRouter?'<div class="tr-here"><button type="button" class="trr-here" data-trr-here="1" data-lon="'+e.lngLat.lng.toFixed(6)+'" data-lat="'+e.lngLat.lat.toFixed(6)+'" data-trr-mode="'+esc(p.t)+'" data-label="'+esc((p.name||'Unnamed track')+' ('+TYPES[p.t].name+')')+'">🥾 Route here</button></div>':'')+'<br>'+esc(TYPES[p.t].name)+' · section grade <b style="color:'+(COLORS[p.g]||'#666')+'">'+esc(p.gl)+'</b><br>Steepest pitch ≈ '+(p.slope==null?'n/a':p.slope+'%')+' (terrain, computed on this phone)'+(p.r==1?'<div class="hb-warn">Access restricted: no public '+(p.t==='walk'?'foot':'vehicle')+' access recorded</div>':'')+(p.park==1?'<div class="hb-note">Inside a protected area: information only. Check QPWS park alerts, permits and closures before going.</div>':'')+'<div class="hb-note">Data: '+esc(p.src)+'</div>'+(window.gfSrc?gfSrc([/^QPWS/.test(p.src)?'qpws_tr':/^QLD|Queensland/.test(p.src)?'qroads':'osm_tr','dem']):'')+'</div>').addTo(getMap());});
  getMap().on('moveend',function(){if(!anyActive())return;loadPacksInView().then(function(){setRaw();schedule();});});}
function anyActive(){for(var k in active)if(active[k])return true;return false;}
/* ---------- legend + data-as-of / staleness ---------- */
function ageDays(d){return d?Math.floor((Date.now()-new Date(d+'T00:00:00').getTime())/864e5):null;}
function staleHtml(){if(!IDX)return '';var off=!navigator.onLine;return '<div class="tr-asof">'+IDX.sources.map(function(s){var a=ageDays(s.as_of),lim=IDX.stale_days[s.id]||90,old=a==null||a>lim;
   return '<div class="'+(old?'tr-stale':'')+'">'+(old?'⚠ ':'')+esc(s.id==='qpws'?'QPWS trails':s.id==='qroads'?'QLD 4WD roads':'OpenStreetMap tracks')+': data as of '+esc(s.as_of||'unknown')+(a!=null?' ('+a+' d old)':'')+(old?' · older than '+lim+' days, check for updates':'')+'</div>';}).join('')+
   (off?'<div class="tr-stale">⚠ Offline: showing the copy cached on this phone (built '+esc(IDX.built)+'), not live data.</div>':'')+'</div>';}
function updatePanel(){if(onUpdateCb){try{onUpdateCb(stats,active,IDX);}catch(_){}}if(!panel||panel.hidden)return;var types=Object.keys(TYPES).filter(function(t){return active[t];});
  panel.innerHTML='<div class="tr-head"><b>Graded tracks</b><button type="button" class="tr-x" aria-label="Close legend">×</button></div><div class="tr-body">'+
   '<div class="tr-toggles">'+Object.keys(TYPES).map(function(t){return '<label><input type="checkbox" data-t="'+t+'"'+(active[t]?' checked':'')+'> '+TYPES[t].name+'</label>';}).join('')+'</div>'+
   types.map(function(t){return '<div class="tr-leg"><i>'+TYPES[t].name+'</i>'+TYPES[t].grades.map(function(g,i){return '<span><b style="background:'+COLORS[i]+'"></b>'+g+(i<3?' (&lt;'+TYPES[t].slope[i]+'%)':' (≥'+TYPES[t].slope[2]+'%)')+'</span>';}).join('')+'</div>';}).join('')+
   '<div class="tr-leg"><span><b style="background:#adb5bd"></b>Not graded yet (zoom in to '+MIN_GRADE_ZOOM+'+)</span><span><b class="tr-dash"></b>Access restricted</span></div>'+
   '<div class="hb-note">Each '+SECTION_M+' m section takes the worse of its steepest '+STEP_M+' m pitch and its surface/track class. Slope is computed on this phone from 30 m terrain tiles: '+stats.sections+' sections on '+stats.tracks+' tracks graded'+(stats.tracks?' ('+(stats.ms/stats.tracks).toFixed(1)+' ms per track)':'')+'. Labels appear at zoom 13+ (short pieces as point labels at 14+). National parks: information only.</div>'+staleHtml()+legSrc(types)+'</div>';}
function legSrc(types){if(!window.gfSrc)return '';var ids=[];types.forEach(function(t){(t==='walk'?['qpws_tr']:t==='bike'?['qpws_tr','osm_tr']:['qroads','osm_tr']).forEach(function(i){if(ids.indexOf(i)<0)ids.push(i);});});return gfSrc(ids.concat(['dem']));}
function open(types,opts){opts=opts||{};ensureLayers();if(opts.replace){for(var rk in active)active[rk]=false;}types.forEach(function(t){active[t]=true;});suppressPanel=!!opts.suppressFloatingPanel;if(opts.onUpdate)onUpdateCb=opts.onUpdate;var url=opts.indexUrl||'data/trails/index.json';if(IDX&&IDX_URL!==url){IDX=null;}IDX_URL=url;
  if(!suppressPanel){if(!panel){panel=document.createElement('div');panel.id='trail-legend';document.body.appendChild(panel);panel.addEventListener('click',function(e){if(e.target.closest('.tr-x')){panel.hidden=true;document.body.classList.remove('trails-legend');}});
    panel.addEventListener('change',function(e){var t=e.target.dataset.t;if(!t)return;active[t]=e.target.checked;setRaw();flush();schedule();});
    window.addEventListener('online',updatePanel);window.addEventListener('offline',updatePanel);}
  panel.hidden=false;document.body.classList.add('trails-legend');}
  return (IDX?Promise.resolve():fetch(IDX_URL+'?v='+V).then(okJson).then(function(j){IDX=j;})).then(loadPacksInView).then(function(){setRaw();flush();schedule();updatePanel();});}
function close(){for(var k in active)active[k]=false;setRaw();flush();if(panel){panel.hidden=true;document.body.classList.remove('trails-legend');}}
window.gfTrails={isMtb:isMtb,isMoto:isMoto,rideClass:rideClass,open:open,close:close,stats:stats,graded:graded,raw:function(){return raw;},index:function(){return IDX;},TYPES:TYPES,COLORS:COLORS,active:active,surfaceClass:surfaceClass,slopeClass:slopeClass,loadArea:loadArea,demReady:demReady,setIndex:function(u){if(u&&IDX_URL!==u){IDX=null;IDX_URL=u;}},elev:elevSync,staleHtml:staleHtml,restricted:restricted};
window.__trailsReady=true;
})();
