/* GeoFossick Sky and satellite feeds (v=20261216d). Batch one data layer. Spec: specs/SKY_RADAR_FEEDS.md.
   Nothing here fetches until a layer or Sky card is opened. No polling: the radar loop animates only cached frames while playing; new frames load on open or on "Refresh".
   Every layer carries the attr.js "Source" chevron (source, licence, data as of). */
(function(){
'use strict';
var V='20261216d';
var RV='https://api.rainviewer.com/public/weather-maps.json';
var BOM=[{n:'Gympie (Mt Kanigan)',id:'IDR083',c:[152.577,-25.957]},{n:'Brisbane (Mt Stapylton)',id:'IDR663',c:[153.240,-27.718]},{n:'Brisbane (Marburg)',id:'IDR503',c:[152.539,-27.608]},{n:'Toowoomba (also covers Stanthorpe/Warwick)',id:'IDR1083',c:[151.783,-27.276]},{n:'Grafton (NSW corridor; BoM: primary radar for north-east NSW, useful west to about Glen Innes; light showers often missed beyond 100 km)',id:'IDR283',c:[152.97,-29.62]}];
var st={radar:false,silo:false,s2:false,meth:false},R={frames:[],i:0,play:false,timer:null,at:null,offline:false},S={meta:null,data:null,i:0,play:false,timer:null},
    S2={dates:[],date:null,cc:{}},MT=null,panel=null,mode=null;
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function aest(t){return new Date(t*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',hour:'2-digit',minute:'2-digit',day:'numeric',month:'short'})+' AEST';}
function src(id,o){return window.gfSrc?gfSrc(id,o):'';}
function setAsof(id,a){if(window.GF_SRC&&GF_SRC[id]){GF_SRC[id].asof=a.asof;if(a.note!=null)GF_SRC[id].asofNote=a.note;if(a.warn!==undefined)GF_SRC[id].warn=a.warn;}}
function km(a,b){return Math.hypot((a[0]-b[0])*Math.cos(b[1]*Math.PI/180),a[1]-b[1])*111.2;}
function nearestBom(){var c=window.map?map.getCenter():{lng:152.95,lat:-26.65},p=[c.lng,c.lat];if(p[1]<-28.88)return BOM[4];if(p[1]<-28.2)return BOM[3];return BOM.slice().sort(function(a,b){return km(a.c,p)-km(b.c,p);})[0];}
function bomUrl(r){return 'https://www.bom.gov.au/products/'+r.id+'.loop.shtml';}
/* ---------- panel ---------- */
function ensurePanel(){if(panel)return panel;panel=document.createElement('div');panel.id='sky-panel';panel.hidden=true;document.body.appendChild(panel);
  panel.addEventListener('click',onClick);panel.addEventListener('input',onInput);panel.addEventListener('change',onInput);return panel;}
function close(){if(panel)panel.hidden=true;document.body.classList.remove('sky-open');stopRadar();stopSilo();}
function open(m){mode=m;ensurePanel();if(window.gfHubs)gfHubs.closePanel();panel.hidden=false;document.body.classList.add('sky-open');draw();}
function draw(){if(!panel||panel.hidden)return;var h='';
  if(mode==='radar'){var f=R.frames[R.i];
    h='<div class="sk-head"><b>Rain radar (RainViewer)</b><button type="button" class="sk-x" aria-label="Close">×</button></div><div class="sk-body">'+
     (R.frames.length?'<div class="sk-time" id="sk-rtime">Frame time: <b>'+aest(f.time)+'</b> ('+(R.i+1)+' of '+R.frames.length+', 10-min frames)</div>'+
      (R.stale?'<div class="gf-stale">⚠ '+esc(R.stale)+'</div>':'')+
      '<div class="ep-row"><button type="button" data-k="rplay">'+(R.play?'Pause':'Play loop')+'</button><button type="button" data-k="rref">Refresh</button></div>'+
      '<input type="range" id="sk-rs" min="0" max="'+(R.frames.length-1)+'" value="'+R.i+'" aria-label="Radar frame">':'<div class="hb-note">'+(R.err?'<span class="gf-stale">⚠ '+esc(R.err)+'</span>':'Loading radar frames…')+'</div>')+
     bomBtn()+'<div class="hb-note">Last 2 hours, 10-minute frames, no forecast (RainViewer stopped nowcast on 1 Jan 2026). Detail stops at zoom 7 and is stretched when you zoom in further. Frame time is when RainViewer built the composite, not the exact scan time. Personal and educational use only: not cleared for the paid public build.</div>'+src('rainviewer',{at:R.at})+'</div>';}
  else if(mode==='silo'){var m=S.meta;
    h='<div class="sk-head"><b>Rainfall replay (SILO daily)</b><button type="button" class="sk-x" aria-label="Close">×</button></div><div class="sk-body">'+
     (S.data?'<div class="sk-time" id="sk-stime">Day: <b>'+esc(m.days[S.i])+'</b> (rain in the 24 h to 9 am)</div><div class="ep-row"><button type="button" data-k="splay">'+(S.play?'Pause':'Play')+'</button><button type="button" data-k="slast">Latest day</button></div>'+
      '<input type="range" id="sk-ss" min="0" max="'+(m.days.length-1)+'" value="'+S.i+'" aria-label="SILO day scrubber">'+
      '<div class="sk-scale"><span style="background:#c6dbef"></span>1<span style="background:#6baed6"></span>5<span style="background:#2171b5"></span>15<span style="background:#6a51a3"></span>40<span style="background:#d7301f"></span>100+ mm</div>'+
      '<div class="hb-note">Data to '+esc(m.last_day)+' ('+m.ndays+' days from '+esc(m.first_day)+'). 0.05° (about 5 km) grid over the focus square and Stanthorpe; ocean east of 154°E has no SILO data. Pack '+(m.gz_bytes/1048576).toFixed(2)+' MB, built '+esc(m.built)+'.</div>':'<div class="hb-note">'+(S.err?'<span class="gf-stale">⚠ '+esc(S.err)+'</span>':'Loading the rainfall pack…')+'</div>')+src('silo')+'</div>';}
  else if(mode==='s2'){
    h='<div class="sk-head"><b>Sentinel-2 recent true colour</b><button type="button" class="sk-x" aria-label="Close">×</button></div><div class="sk-body">'+
     (S2.dates.length?'<label class="sk-lab">Pass date <select id="sk-s2d">'+S2.dates.map(function(d){return '<option value="'+d+'"'+(d===S2.date?' selected':'')+'>'+d+' (cloud '+S2.cc[d]+'%)</option>';}).join('')+'</select></label>':'<div class="hb-note">'+(S2.err?'<span class="gf-stale">⚠ '+esc(S2.err)+'</span>':'Finding recent passes over the map centre…')+'</div>')+
     '<div class="hb-note">Geoscience Australia Sentinel-2 analysis-ready surface reflectance (10 m), last 30 days at the map centre. Cloud % is per satellite tile. Strips not imaged on the chosen day stay clear. Shows from zoom 8.</div>'+src('s2_dea',{at:S2.at})+'</div>';}
  else if(mode==='meth'){var n=MT?MT.features.length:null;
    h='<div class="sk-head"><b>Methane plumes (UNEP IMEO MARS)</b><button type="button" class="sk-x" aria-label="Close">×</button></div><div class="sk-body">'+
     (MT?'<div class="sk-time"><b>'+n+'</b> plume detection'+(n===1?'':'s')+' inside the focus square and Stanthorpe.</div>'+(n?'':'<div class="hb-note">None detected here. The nearest MARS plumes are about 210 km west, around the Surat Basin coal and gas fields (outside the map area). This is expected: SE Queensland has no large satellite-detected methane sources.</div>'):'<div class="hb-note">Loading…</div>')+
     '<div class="hb-note">Satellite-detected plumes (UNEP International Methane Emissions Observatory, Methane Alert and Response System). Subset of the '+(MT?MT.meta.total_rows:'')+' worldwide detections in the file. Non-commercial licence: private build only.</div>'+src('mars')+'</div>';}
  panel.innerHTML=h;}
function bomBtn(){var r=nearestBom();return '<a class="sk-bom" id="sk-bom" href="'+bomUrl(r)+'" target="_blank" rel="noopener">Compare: open BoM radar ↗ <small>'+esc(r.n)+', '+r.id+'</small></a><div class="hb-note">Opens the Bureau of Meteorology radar page in your browser. No BoM images are fetched or shown in GeoFossick (BoM radar needs a paid licence to embed).</div>';}
function onClick(e){var b=e.target.closest('button');if(!b)return;if(b.classList.contains('sk-x')){close();return;}var k=b.dataset.k;
  if(k==='rplay'){R.play?stopRadar():playRadar();draw();}else if(k==='rref'){loadRadar(true);}else if(k==='splay'){S.play?stopSilo():playSilo();draw();}else if(k==='slast'){S.i=S.meta.days.length-1;drawSilo();draw();}}
function onInput(e){var t=e.target;if(t.id==='sk-rs'){stopRadar();R.i=+t.value;showFrame();}else if(t.id==='sk-ss'){stopSilo();S.i=+t.value;drawSilo();var el=document.getElementById('sk-stime');if(el)el.innerHTML='Day: <b>'+esc(S.meta.days[S.i])+'</b> (rain in the 24 h to 9 am)';}else if(t.id==='sk-s2d'&&e.type==='change'){S2.date=t.value;addS2();setS2Asof();}}
/* ---------- RainViewer ---------- */
function loadRadar(force){R.err=null;draw();return fetch(RV,{cache:force?'no-cache':'default'}).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);R.offline=r.headers.get('x-gf-cache')==='1';return r.json();}).then(function(j){
   var host=j.host,fr=(j.radar&&j.radar.past)||[];if(!fr.length)throw new Error('RainViewer returned no radar frames');
   clearRadar();R.frames=fr.map(function(f,i){return {time:f.time,url:host+f.path+'/256/{z}/{x}/{y}/2/1_1.png',id:'sky-rv-'+i};});R.i=R.frames.length-1;R.at=new Date();
   var age=(Date.now()/1000-R.frames[R.i].time)/60;R.stale=age>30?'Newest radar frame is '+Math.round(age)+' minutes old'+(navigator.onLine?'':' (offline: showing the last loop this phone loaded)')+'.':null;
   var newest=new Date(R.frames[R.i].time*1000);setAsof('rainviewer',{asof:newest.toLocaleDateString('en-CA',{timeZone:'Australia/Brisbane'}),note:'newest frame '+aest(R.frames[R.i].time),warn:R.stale||null});
   R.frames.forEach(function(f){map.addSource(f.id,{type:'raster',tiles:[f.url],tileSize:256,maxzoom:7,attribution:'<a href="https://www.rainviewer.com/" target="_blank">Weather data by RainViewer</a>'});
     map.addLayer({id:f.id,type:'raster',source:f.id,paint:{'raster-opacity':0,'raster-opacity-transition':{duration:0},'raster-fade-duration':0}});});
   showFrame();draw();window.__skyRadar=R.frames.length;}).catch(function(e){R.err='Radar could not load ('+(e&&e.message||e)+').'+(navigator.onLine?'':' Offline and no cached loop on this phone.');draw();});}
function showFrame(){R.frames.forEach(function(f,i){if(map.getLayer(f.id))map.setPaintProperty(f.id,'raster-opacity',st.radar&&i===R.i?0.7:0);});
  var el=document.getElementById('sk-rtime');if(el&&R.frames[R.i])el.innerHTML='Frame time: <b>'+aest(R.frames[R.i].time)+'</b> ('+(R.i+1)+' of '+R.frames.length+', 10-min frames)';var s=document.getElementById('sk-rs');if(s)s.value=R.i;}
function playRadar(){if(!R.frames.length)return;R.play=true;(function tick(){if(!R.play||!st.radar||document.hidden){R.play=false;return;}R.i=(R.i+1)%R.frames.length;showFrame();R.timer=setTimeout(tick,R.i===R.frames.length-1?1500:600);})();}
function stopRadar(){R.play=false;clearTimeout(R.timer);}
function clearRadar(){R.frames.forEach(function(f){if(map.getLayer(f.id))map.removeLayer(f.id);if(map.getSource(f.id))map.removeSource(f.id);});R.frames=[];}
/* ---------- SILO ---------- */
var COL=[[1,[198,219,239]],[5,[107,174,214]],[15,[33,113,181]],[40,[106,81,163]],[100,[215,48,31]]];
function loadSilo(){if(S.data){drawSilo();draw();return Promise.resolve();}
  return Promise.all([fetch('data/sky/silo_rain.json?v='+V).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}),fetch('data/sky/silo_rain.bin.gz?v='+V).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.arrayBuffer();})]).then(function(a){
    S.meta=a[0];return new Response(new Blob([a[1]]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();}).then(function(buf){S.data=new Uint16Array(buf);S.i=S.meta.days.length-1;
    var age=Math.floor((Date.now()-new Date(S.meta.last_day+'T09:00:00+10:00').getTime())/864e5);
    setAsof('silo',{asof:S.meta.last_day,note:'last day in the bundled pack (built '+S.meta.built+')',warn:age>3?'Pack is '+age+' days behind SILO; rebuild with scripts/build_silo_pack.py for newer days.':null});
    drawSilo();draw();window.__skySilo=S.meta.ndays;}).catch(function(e){S.err='Rainfall pack could not load ('+(e&&e.message||e)+').';draw();});}
function drawSilo(){var m=S.meta,W=m.cols,H=m.rows,cv=document.createElement('canvas');cv.width=W;cv.height=H;var cx=cv.getContext('2d'),im=cx.createImageData(W,H),o=S.i*W*H;
  for(var k=0;k<W*H;k++){var v=S.data[o+k],c=null;if(v!==65535){var mm=v/10;for(var j=COL.length-1;j>=0;j--)if(mm>=COL[j][0]){c=COL[j][1];break;}}
    if(c){im.data[k*4]=c[0];im.data[k*4+1]=c[1];im.data[k*4+2]=c[2];im.data[k*4+3]=190;}}
  cx.putImageData(im,0,0);var url=cv.toDataURL(),hr=m.res/2,co=[[m.west-hr,m.north+hr],[m.east+hr,m.north+hr],[m.east+hr,m.south-hr],[m.west-hr,m.south-hr]];
  if(map.getSource('sky-silo'))map.getSource('sky-silo').updateImage({url:url,coordinates:co});else{map.addSource('sky-silo',{type:'image',url:url,coordinates:co});map.addLayer({id:'sky-silo',type:'raster',source:'sky-silo',paint:{'raster-opacity':0.75,'raster-resampling':'nearest','raster-fade-duration':0}});}
  map.setLayoutProperty('sky-silo','visibility',st.silo?'visible':'none');var s=document.getElementById('sk-ss');if(s)s.value=S.i;}
function playSilo(){S.play=true;(function tick(){if(!S.play||!st.silo||document.hidden){S.play=false;return;}S.i=(S.i+1)%S.meta.days.length;drawSilo();var el=document.getElementById('sk-stime');if(el)el.innerHTML='Day: <b>'+esc(S.meta.days[S.i])+'</b> (rain in the 24 h to 9 am)';S.timer=setTimeout(tick,350);})();}
function stopSilo(){S.play=false;clearTimeout(S.timer);}
/* ---------- Sentinel-2 (DEA OWS, Geoscience Australia) ---------- */
function loadS2(){S2.err=null;var c=map.getCenter(),d1=new Date(),d0=new Date(Date.now()-30*864e5),bb=[c.lng-.01,c.lat-.01,c.lng+.01,c.lat+.01].map(function(x){return x.toFixed(4);}).join(',');
  var u='https://explorer.dea.ga.gov.au/stac/search?collections=ga_s2am_ard_3,ga_s2bm_ard_3,ga_s2cm_ard_3&bbox='+bb+'&datetime='+d0.toISOString().slice(0,10)+'T00:00:00Z/'+d1.toISOString().slice(0,10)+'T23:59:59Z&limit=40';
  return fetch(u).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(j){var cc={};(j.features||[]).forEach(function(f){var d=new Date(f.properties.datetime).toLocaleDateString('en-CA',{timeZone:'UTC'}),v=Math.round(f.properties['eo:cloud_cover']);cc[d]=cc[d]==null?v:Math.min(cc[d],v);});
    S2.cc=cc;S2.dates=Object.keys(cc).sort().reverse();if(!S2.dates.length)throw new Error('no Sentinel-2 pass at the map centre in the last 30 days');
    S2.date=S2.dates.find(function(d){return cc[d]<=40;})||S2.dates[0];S2.at=new Date();addS2();setS2Asof();draw();window.__skyS2=S2.date;}).catch(function(e){S2.err='Sentinel-2 dates could not load ('+(e&&e.message||e)+').';draw();});}
function setS2Asof(){var age=Math.floor((Date.now()-new Date(S2.date+'T00:00:00Z').getTime())/864e5);setAsof('s2_dea',{asof:S2.date,note:'satellite pass date (UTC) shown; cloud '+S2.cc[S2.date]+'% on that tile',warn:age>21?'Newest clear pass is '+age+' days old.':null});var p=document.querySelector('#sky-panel details.gf-attr');if(p&&mode==='s2')draw();}
function addS2(){var t='https://ows.dea.ga.gov.au/?service=WMS&version=1.3.0&request=GetMap&layers=ga_s2m_ard_3&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true&time='+S2.date;
  if(map.getLayer('sky-s2'))map.removeLayer('sky-s2');if(map.getSource('sky-s2'))map.removeSource('sky-s2');
  map.addSource('sky-s2',{type:'raster',tiles:[t],tileSize:256,minzoom:8,maxzoom:15,attribution:'Contains modified Copernicus Sentinel data '+S2.date.slice(0,4)+' processed by Geoscience Australia (DEA), CC BY 4.0'});
  var before=map.getLayer('ov-geology')?undefined:undefined;map.addLayer({id:'sky-s2',type:'raster',source:'sky-s2',minzoom:8,paint:{'raster-opacity':1,'raster-fade-duration':0}},firstOverlay());}
function firstOverlay(){var L=map.getStyle().layers;for(var i=0;i<L.length;i++){var l=L[i];if(/^(sky-rv|sky-silo|sky-meth)/.test(l.id)||(/^(ov-|gf-)/.test(l.id)&&l.type!=='raster'&&l.type!=='fill'))return l.id;}return undefined;}
/* ---------- UNEP MARS methane ---------- */
function loadMeth(){return (MT?Promise.resolve(MT):fetch('data/sky/methane_plumes.geojson?v='+V).then(function(r){return r.json();})).then(function(j){MT=j;
  if(!map.getSource('sky-meth')){map.addSource('sky-meth',{type:'geojson',data:j});map.addLayer({id:'sky-meth',type:'circle',source:'sky-meth',paint:{'circle-radius':7,'circle-color':'#f59f00','circle-stroke-color':'#000','circle-stroke-width':1.5}});
    map.on('click','sky-meth',function(e){var p=e.features[0].properties;new maplibregl.Popup({maxWidth:'260px'}).setLngLat(e.lngLat).setHTML('<div class="sk-pop"><b>Methane plume '+esc(p.id_plume)+'</b><br>'+esc(p.plume_date_utc)+' UTC · '+esc(p.sector)+' · '+esc(p.satellite)+'<br>Flux '+esc(p.ch4_fluxrate)+' kg/h'+src('mars')+'</div>').addTo(map);});}
  map.setLayoutProperty('sky-meth','visibility',st.meth?'visible':'none');draw();window.__skyMeth=j.features.length;});}
/* ---------- toggles ---------- */
function set(k,on){st[k]=on;var cb=document.getElementById('sky-cb-'+k);if(cb)cb.checked=on;
  if(k==='radar'){if(on){open('radar');if(!R.frames.length)loadRadar();else showFrame();}else{stopRadar();showFrame();}}
  if(k==='silo'){if(on){open('silo');loadSilo();}else{stopSilo();if(map.getLayer('sky-silo'))map.setLayoutProperty('sky-silo','visibility','none');}}
  if(k==='s2'){if(on){open('s2');if(map.getZoom()<9)map.easeTo({zoom:10,duration:0});if(S2.date){if(!map.getLayer('sky-s2'))addS2();map.setLayoutProperty('sky-s2','visibility','visible');}else loadS2();}else if(map.getLayer('sky-s2'))map.setLayoutProperty('sky-s2','visibility','none');}
  if(k==='meth'){if(on){open('meth');loadMeth();}else if(map.getLayer('sky-meth'))map.setLayoutProperty('sky-meth','visibility','none');}
  if(!on&&mode===k)close();if(window.keyRefresh)try{keyRefresh();}catch(e){}}
var LAB={radar:['Rain radar, last 2 h (RainViewer)','rainviewer'],silo:['Rainfall replay, SILO daily','silo'],s2:['Sentinel-2 recent true colour (DEA)','s2_dea'],meth:['Methane plumes (UNEP MARS)','mars']};
function menu(){var o=document.getElementById('overlays');if(!o||document.getElementById('sky-ov'))return;var d=document.createElement('details');d.id='sky-ov';d.className='cat';
  d.innerHTML='<summary>Sky and satellite (load on tap)</summary>'+Object.keys(LAB).map(function(k){return '<label class="row"><input type="checkbox" id="sky-cb-'+k+'"> '+esc(LAB[k][0])+'</label>';}).join('')+'<div class="small">Each feed loads only when switched on. Hidden for licence: '+(window.GF_HIDDEN||[]).map(function(h){return esc(h.n);}).join('; ')+'.</div>';
  o.parentNode.insertBefore(d,o.nextSibling);Object.keys(LAB).forEach(function(k){document.getElementById('sky-cb-'+k).addEventListener('change',function(e){set(k,e.target.checked);});});}
/* map key: one entry per Sky layer that is on */
function keyAdd(){var ks=document.getElementById('key-sheet');if(!ks)return;var b=ks.querySelector('.kbody');if(!b)return;b.querySelectorAll('.ke[data-k^="sky-"]').forEach(function(e){e.remove();});
  Object.keys(LAB).forEach(function(k){if(!st[k])return;var rows={radar:'Blue to yellow to red = light to heavy rain (RainViewer Universal Blue). Frame time in the radar card.',silo:'Daily rain: pale blue 1 mm, blue 5, dark blue 15, purple 40, red 100+ mm.',s2:'Natural colour satellite image for the chosen pass date (from zoom 8).',meth:'Orange dot = satellite-detected methane plume.'}[k];
    var e=document.createElement('div');e.className='ke';e.dataset.k='sky-'+k;e.innerHTML='<div class="kt">'+esc(LAB[k][0])+'</div><div class="kn">'+esc(rows)+'</div>'+src(LAB[k][1]);b.appendChild(e);});}
function hookKey(){if(typeof window.renderKey!=='function'||window.renderKey.__sky)return;var o=window.renderKey;window.renderKey=function(){var r=o.apply(this,arguments);try{keyAdd();}catch(e){}return r;};window.renderKey.__sky=1;}
function init(){var n=0;(function w(){if(window.map&&document.getElementById('overlays')&&window.__ready){menu();hookKey();return;}if(n++<200)setTimeout(w,150);})();}
window.gfSky={open:function(k){set(k,true);},set:set,close:close,st:st,R:R,S:S,S2:S2,nearestBom:nearestBom,bomUrl:bomUrl};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
