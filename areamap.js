/* GeoFossick map-first pins (v=20261222a). Shared by Search this area and Favourite lists.
   Draws numbered pins (canvas icons in a MapLibre symbol layer, not DOM markers), predicted-erosion zones, quartz-vein traces, terrain exposure overlays
   and vegetation-stress zones, plus an on-map legend for just the types on screen. Everything sits ABOVE the Avoid hatch: Avoid is routing only and never
   hides or masks a pin, zone, vein or prediction. Survey Sheet palette; nothing tenure or park related is ever green (protected land stays amber in the sheets).
   No polling: it redraws only when its caller hands it a new set. */
(function(){
'use strict';
var TYPES={
 gold:{l:'Gold',c:'#B8860B',s:'circle',g:'Minerals and gems'},sapphire:{l:'Sapphire',c:'#1F3A93',s:'circle',g:'Minerals and gems'},zircon:{l:'Zircon',c:'#8B4513',s:'circle',g:'Minerals and gems'},
 megacryst:{l:'Megacrysts / spinel / garnet',c:'#7A1F3D',s:'circle',g:'Minerals and gems'},agate:{l:'Agate / chalcedony',c:'#C4622D',s:'circle',g:'Minerals and gems'},
 thunderegg:{l:'Thunder eggs / geodes',c:'#6B4E9B',s:'circle',g:'Minerals and gems'},rhyolite:{l:'Rhyolite (rainforest jasper)',c:'#4A6274',s:'circle',g:'Minerals and gems'},
 quartz:{l:'Quartz crystal / smoky quartz',c:'#5C5C5C',s:'circle',g:'Minerals and gems'},manganese:{l:'Manganese minerals',c:'#2B2015',s:'circle',g:'Minerals and gems'},mineral:{l:'Other mineral',c:'#8C7B5E',s:'circle',g:'Minerals and gems'},
 ammonite:{l:'Ammonites',c:'#9C2A00',s:'square',g:'Fossils'},belemnite:{l:'Belemnites',c:'#B5651D',s:'square',g:'Fossils'},plant:{l:'Plant fossils',c:'#6E5A1E',s:'square',g:'Fossils'},
 vert:{l:'Vertebrate remains',c:'#3D2B56',s:'square',g:'Fossils'},micro:{l:'Microfossils',c:'#2F5D8A',s:'square',g:'Fossils'},brach:{l:'Brachiopods',c:'#8A5A44',s:'square',g:'Fossils'},
 trace:{l:'Trace fossils',c:'#5E5A3A',s:'square',g:'Fossils'},invert:{l:'Other invertebrates',c:'#4F3A2E',s:'square',g:'Fossils'},other:{l:'Other fossils',c:'#777064',s:'square',g:'Fossils'},
 vein:{l:'Quartz vein record',c:'#B03A8C',s:'diamond',g:'Veins'},expo:{l:'Probable exposure (terrain only)',c:'#B03A8C',s:'diamond',g:'Veins'},
 veg:{l:'Vegetation stress (biogeochemical indicator)',c:'#4B0082',s:'hex',g:'Indicators'},spot:{l:'Saved map spot',c:'#54432C',s:'star',g:'Saved'},bore:{l:'GSQ borehole (collar)',c:'#3E5C76',s:'tri',g:'Data'}};
var VEIN_C='#B03A8C',VEG_C='#4B0082',VEG_T='#8F6FD0',VEG_N='#6E6578',LAVA_C='#7A4A2A';
function typeOfMaterial(m){m=String(m||'').toLowerCase();if(/gold/.test(m))return 'gold';if(/sapphire/.test(m))return 'sapphire';if(/zircon/.test(m))return 'zircon';if(/megacryst|spinel|garnet/.test(m))return 'megacryst';
  if(/agate|chalcedony/.test(m))return 'agate';if(/thunder|geode/.test(m))return 'thunderegg';if(/rhyolite|jasper/.test(m))return 'rhyolite';if(/quartz/.test(m))return 'quartz';if(/manganese/.test(m))return 'manganese';return 'mineral';}
function lum(hex){var n=parseInt(hex.slice(1),16);return (0.299*(n>>16)+0.587*((n>>8)&255)+0.114*(n&255))/255;}
function shape(g,s,cx,cy,r){g.beginPath();if(s==='circle')g.arc(cx,cy,r,0,Math.PI*2);else if(s==='square')g.rect(cx-r*0.9,cy-r*0.9,r*1.8,r*1.8);
  else if(s==='diamond'){g.moveTo(cx,cy-r*1.1);g.lineTo(cx+r*1.1,cy);g.lineTo(cx,cy+r*1.1);g.lineTo(cx-r*1.1,cy);g.closePath();}
  else if(s==='tri'){g.moveTo(cx,cy-r*1.15);g.lineTo(cx+r*1.1,cy+r*0.8);g.lineTo(cx-r*1.1,cy+r*0.8);g.closePath();}
  else if(s==='hex'){for(var k=0;k<6;k++){var a=Math.PI/6+k*Math.PI/3;g[k?'lineTo':'moveTo'](cx+r*Math.cos(a),cy+r*Math.sin(a));}g.closePath();}
  else{for(var j=0;j<10;j++){var b=-Math.PI/2+j*Math.PI/5,rr=j%2?r*0.5:r*1.05;g[j?'lineTo':'moveTo'](cx+rr*Math.cos(b),cy+rr*Math.sin(b));}g.closePath();}}
function draw(type,label,px){var t=TYPES[type]||TYPES.mineral,S=px||2,w=34*S,c=document.createElement('canvas');c.width=w;c.height=w;var g=c.getContext('2d'),cx=w/2,r=13*S;
  shape(g,t.s,cx,cx,r+2.5*S);g.fillStyle='#F4EBD3';g.fill();shape(g,t.s,cx,cx,r);g.fillStyle=t.c;g.fill();g.lineWidth=1.6*S;g.strokeStyle='#2B2015';g.stroke();
  if(label){g.fillStyle=lum(t.c)>0.55?'#2B2015':'#FFFFFF';g.font='700 '+(label.length>2?10:12.5)*S+'px system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(label,cx,cx+0.5*S);}return c;}
function icon(type,label){var id='gp-'+type+'-'+(label||'');if(!map.hasImage(id)){var c=draw(type,label,2),d=c.getContext('2d').getImageData(0,0,c.width,c.height);map.addImage(id,{width:c.width,height:c.height,data:new Uint8Array(d.data.buffer)},{pixelRatio:2});}return id;}
function tick(az,dip){var id='gp-tick-'+Math.round(az||0)+'-'+(dip==null?'x':dip);if(map.hasImage(id))return id;var S=2,w=44*S,c=document.createElement('canvas');c.width=w;c.height=w;var g=c.getContext('2d');
  g.translate(w/2,w/2);g.strokeStyle='#F4EBD3';g.lineWidth=6*S;g.beginPath();g.moveTo(0,-13*S);g.lineTo(0,13*S);g.stroke();g.strokeStyle=VEIN_C;g.lineWidth=3*S;g.beginPath();g.moveTo(0,-13*S);g.lineTo(0,13*S);g.stroke();
  g.setTransform(1,0,0,1,0,0);if(dip!=null){g.font='700 '+11*S+'px system-ui,sans-serif';g.textAlign='left';g.textBaseline='middle';g.lineWidth=3*S;g.strokeStyle='#F4EBD3';g.strokeText(dip+'°',w/2+4*S,w/2+12*S);g.fillStyle='#2B2015';g.fillText(dip+'°',w/2+4*S,w/2+12*S);}
  var d=g.getImageData(0,0,w,w);map.addImage(id,{width:w,height:w,data:new Uint8Array(d.data.buffer)},{pixelRatio:2});return id;}
function circle(c,rm,n){var out=[],k=Math.PI/180,dx=rm/(111320*Math.cos(c[1]*k)),dy=rm/110540;n=n||24;for(var i=0;i<=n;i++){var a=i/n*2*Math.PI;out.push([c[0]+dx*Math.cos(a),c[1]+dy*Math.sin(a)]);}return out;}
function quad(a,b,wm){var k=Math.PI/180,lat=(a[1]+b[1])/2,mx=111320*Math.cos(lat*k),my=110540,vx=(b[0]-a[0])*mx,vy=(b[1]-a[1])*my,L=Math.hypot(vx,vy)||1,nx=-vy/L*wm/2,ny=vx/L*wm/2;
  return [[a[0]+nx/mx,a[1]+ny/my],[b[0]+nx/mx,b[1]+ny/my],[b[0]-nx/mx,b[1]-ny/my],[a[0]-nx/mx,a[1]-ny/my],[a[0]+nx/mx,a[1]+ny/my]];}
var LAYERS=['gp-lava-f','gp-lava-l','gp-zone-f','gp-zone-l','gp-veg-f','gp-veg-l','gp-expo-f','gp-vein-mapped','gp-vein-solid','gp-vein-inf','gp-tick','gp-sel','gp-pin'],INTER=['gp-pin','gp-zone-f','gp-veg-f','gp-expo-f','gp-vein-mapped','gp-vein-solid','gp-vein-inf','gp-tick'];
var cur=null,onSel=null,selId=null,lastPt=null,eatT=0,legendEl=null,ready=false;
function fc(f){return {type:'FeatureCollection',features:f||[]};}
function ensure(){if(ready&&map.getSource('gp-pts'))return;['gp-pts','gp-zones','gp-lines','gp-ticks','gp-sel'].forEach(function(s){if(!map.getSource(s))map.addSource(s,{type:'geojson',data:fc()});});
  var add=function(l){if(!map.getLayer(l.id))map.addLayer(l);};
  add({id:'gp-lava-f',type:'fill',source:'gp-zones',filter:['==',['get','z'],'lava'],paint:{'fill-color':LAVA_C,'fill-opacity':0.07}});
  add({id:'gp-lava-l',type:'line',source:'gp-zones',filter:['==',['get','z'],'lava'],paint:{'line-color':LAVA_C,'line-width':1.6,'line-dasharray':[3,1.5]}});
  add({id:'gp-zone-f',type:'fill',source:'gp-zones',filter:['==',['get','z'],'zone'],paint:{'fill-color':['get','col'],'fill-opacity':0.28}});
  add({id:'gp-zone-l',type:'line',source:'gp-zones',filter:['==',['get','z'],'zone'],paint:{'line-color':['get','col'],'line-width':2,'line-dasharray':[2,1]}});
  add({id:'gp-veg-f',type:'fill',source:'gp-zones',filter:['==',['get','z'],'veg'],paint:{'fill-color':['match',['get','st'],'chronic',VEG_C,'transient',VEG_T,VEG_N],'fill-opacity':['match',['get','st'],'chronic',0.3,0.14]}});
  add({id:'gp-veg-l',type:'line',source:'gp-zones',filter:['==',['get','z'],'veg'],paint:{'line-color':['match',['get','st'],'chronic',VEG_C,'transient',VEG_T,VEG_N],'line-width':['match',['get','st'],'chronic',2.6,1.4],'line-dasharray':[0.6,1.4]}});
  add({id:'gp-expo-f',type:'fill',source:'gp-zones',filter:['==',['get','z'],'expo'],paint:{'fill-color':VEIN_C,'fill-opacity':0.22,'fill-outline-color':'rgba(176,58,140,0.45)'}});
  add({id:'gp-vein-mapped',type:'line',source:'gp-lines',filter:['==',['get','st'],'mapped'],layout:{'line-cap':'butt'},paint:{'line-color':VEIN_C,'line-width':3,'line-dasharray':[5,2]}});
  add({id:'gp-vein-solid',type:'line',source:'gp-lines',filter:['==',['get','st'],'solid'],paint:{'line-color':VEIN_C,'line-width':4}});
  add({id:'gp-vein-inf',type:'line',source:'gp-lines',filter:['==',['get','st'],'inferred'],paint:{'line-color':VEIN_C,'line-width':2.5,'line-opacity':0.6,'line-dasharray':[1.2,2]}});
  add({id:'gp-tick',type:'symbol',source:'gp-ticks',layout:{'icon-image':['get','icon'],'icon-rotate':['get','az'],'icon-rotation-alignment':'map','icon-allow-overlap':true}});
  add({id:'gp-sel',type:'circle',source:'gp-sel',paint:{'circle-radius':21,'circle-color':'rgba(0,0,0,0)','circle-stroke-color':'#2B2015','circle-stroke-width':3}});
  add({id:'gp-pin',type:'symbol',source:'gp-pts',layout:{'icon-image':['get','icon'],'icon-allow-overlap':true,'icon-ignore-placement':true,'symbol-sort-key':['get','sk'],'symbol-z-order':'source'}});
  if(!ready){INTER.forEach(function(l){map.on('click',l,function(e){var f=e.features&&e.features[0];if(!f)return;eatT=Date.now();var id=f.properties.id;if(id&&onSel)onSel(id,'map');});
      map.on('mouseenter',l,function(){map.getCanvas().style.cursor='pointer';});map.on('mouseleave',l,function(){map.getCanvas().style.cursor='';});});
    map.getCanvasContainer().addEventListener('pointerdown',function(e){var r=map.getCanvasContainer().getBoundingClientRect();lastPt=[e.clientX-r.left,e.clientY-r.top];},true);
    map.on('touchstart',function(e){lastPt=[e.point.x,e.point.y];});map.on('mousedown',function(e){lastPt=[e.point.x,e.point.y];});map.on('styledata',function(){if(cur&&!map.getSource('gp-pts')){ready=false;setTimeout(function(){render(cur.set,cur.d);},0);}});}
  ready=true;}
function toTop(){var sl=(map.getStyle()&&map.getStyle().layers)||[],n=LAYERS.length,tail=sl.slice(-n).map(function(x){return x.id;});if(tail.length===n&&LAYERS.every(function(l,i){return tail[i]===l;}))return;LAYERS.forEach(function(l){if(map.getLayer(l))map.moveLayer(l);});}
function veinOn(){try{return localStorage.getItem('gfVeinLayer')!=='0';}catch(e){return true;}}
function expoOn(){try{return localStorage.getItem('gfExpoLayer')!=='0';}catch(e){return true;}}
function applyVis(){var v=veinOn(),x=expoOn(),sv=function(l,on){var want=on?'visible':'none';if(map.getLayer(l)&&(map.getLayoutProperty(l,'visibility')||'visible')!==want)map.setLayoutProperty(l,'visibility',want);};['gp-vein-mapped','gp-vein-solid','gp-vein-inf','gp-tick'].forEach(function(l){sv(l,v);});
  sv('gp-expo-f',v&&x);window.__veinLayer=v;window.__expoLayer=v&&x;}
/* d = {pins:[{id,num,type,c,zone_m?,sk}], zones:[{id,ring,kind:'zone'|'veg'|'expo',type?}], lines:[{id,cs,st}], ticks:[{id,c,az,dip}], legendExtra:{...}} */
function render(set,d){ensure();if(set!=='area')surfClear();cur={set:set,d:d};
  var pts=(d.pins||[]).map(function(p,i){return {type:'Feature',properties:{id:p.id,icon:icon(p.type,p.num),sk:p.sk!=null?p.sk:i,type:p.type},geometry:{type:'Point',coordinates:p.c}};});
  var zs=[];(d.pins||[]).forEach(function(p){if(p.zone_m)zs.push({type:'Feature',properties:{id:p.id,z:'zone',col:(TYPES[p.type]||TYPES.mineral).c},geometry:{type:'Polygon',coordinates:[circle(p.c,p.zone_m)]}});});
  (d.zones||[]).forEach(function(z){zs.push({type:'Feature',properties:{id:z.id,z:z.kind,st:z.st||'',col:z.kind==='veg'?VEG_C:z.kind==='lava'?LAVA_C:VEIN_C},geometry:{type:'Polygon',coordinates:[z.ring]}});});
  var ls=(d.lines||[]).map(function(l){return {type:'Feature',properties:{id:l.id,st:l.st},geometry:{type:'LineString',coordinates:l.cs}};});
  var ts=(d.ticks||[]).map(function(t){return {type:'Feature',properties:{id:t.id,icon:tick(t.az,t.dip),az:t.az||0},geometry:{type:'Point',coordinates:t.c}};});
  map.getSource('gp-pts').setData(fc(pts));map.getSource('gp-zones').setData(fc(zs));map.getSource('gp-lines').setData(fc(ls));map.getSource('gp-ticks').setData(fc(ts));
  selId=null;map.getSource('gp-sel').setData(fc());toTop();applyVis();legend(d);window.__gpCount={pins:pts.length,zones:zs.length,lines:ls.length,ticks:ts.length,set:set};}
function clear(set){if(cur&&set&&cur.set!==set)return;surfClear();cur=null;selId=null;['gp-pts','gp-zones','gp-lines','gp-ticks','gp-sel'].forEach(function(s){if(map.getSource(s))map.getSource(s).setData(fc());});if(legendEl)legendEl.hidden=true;window.__gpCount=null;}
function select(id,c){selId=id;if(map.getSource('gp-sel'))map.getSource('gp-sel').setData(fc(c?[{type:'Feature',properties:{id:id},geometry:{type:'Point',coordinates:c}}]:[]));window.__gpSel=id;}
function eatClick(){if(Date.now()-eatT<600)return true;if(!cur||!lastPt)return false;try{var p=lastPt,f=map.queryRenderedFeatures([[p[0]-6,p[1]-6],[p[0]+6,p[1]+6]],{layers:INTER.filter(function(l){return map.getLayer(l)&&map.getLayoutProperty(l,'visibility')!=='none';})});return f.length>0;}catch(e){return false;}}
function swatch(type){return '<img alt="" class="gp-sw" src="'+draw(type,'',1).toDataURL()+'">';}
function legend(d){if(!legendEl){legendEl=document.createElement('div');legendEl.id='gp-legend';legendEl.className='gp-legend';document.body.appendChild(legendEl);
    legendEl.addEventListener('change',function(e){var t=e.target;if(t.dataset.lay==='vein'){try{localStorage.setItem('gfVeinLayer',t.checked?'1':'0');}catch(_){}}if(t.dataset.lay==='expo'){try{localStorage.setItem('gfExpoLayer',t.checked?'1':'0');}catch(_){}}applyVis();legend(cur?cur.d:{});});
    legendEl.addEventListener('click',function(e){var b=e.target.closest('[data-lg]');if(!b)return;legendEl.classList.toggle('gp-min');b.setAttribute('aria-expanded',String(!legendEl.classList.contains('gp-min')));});
    if(window.matchMedia('(max-width: 700px)').matches)legendEl.classList.add('gp-min');}
  var types=[],seen={};(d.pins||[]).forEach(function(p){if(!seen[p.type]){seen[p.type]=1;types.push(p.type);}});
  var groups={};types.forEach(function(t){var g=(TYPES[t]||TYPES.mineral).g;(groups[g]=groups[g]||[]).push(t);});
  var st={};(d.lines||[]).forEach(function(l){st[l.st]=1;});var hasExpo=(d.zones||[]).some(function(z){return z.kind==='expo';}),hasVeg=(d.zones||[]).some(function(z){return z.kind==='veg';}),hasZone=(d.pins||[]).some(function(p){return p.zone_m;});
  var h='<button type="button" class="gp-lg-h" data-lg="1" aria-expanded="'+String(!legendEl.classList.contains('gp-min'))+'">Legend <span aria-hidden="true">▾</span></button><div class="gp-lg-b">';
  Object.keys(groups).forEach(function(g){h+='<div class="gp-lg-g">'+g+'</div>'+groups[g].map(function(t){return '<div class="gp-lg-r" data-type="'+t+'">'+swatch(t)+' '+(TYPES[t]||TYPES.mineral).l+'</div>';}).join('');});
  if(hasZone)h+='<div class="gp-lg-r"><span class="gp-ln gp-ln-zone"></span> Predicted erosion point (not a recorded find)</div>';
  if(st.solid)h+='<div class="gp-lg-r" data-st="solid"><span class="gp-ln gp-ln-solid"></span> Mapped vein, LiDAR ridge aligns</div>';
  if(st.mapped)h+='<div class="gp-lg-r" data-st="mapped"><span class="gp-ln gp-ln-mapped"></span> Mapped vein or dyke (no ridge at this resolution)</div>';
  if(st.inferred)h+='<div class="gp-lg-r" data-st="inferred"><span class="gp-ln gp-ln-inf"></span> Inferred (shared reef name in the records)</div>';
  if((d.ticks||[]).length)h+='<div class="gp-lg-r"><span class="gp-ln gp-ln-tick"></span> Vein measurement (azimuth, dip as recorded)</div>';
  if(hasExpo)h+='<div class="gp-lg-r" data-st="expo"><span class="gp-ln gp-ln-expo"></span> Probable exposure (terrain shape only, not confirmed quartz)</div>';
  if(hasVeg)h+='<div class="gp-lg-r" data-st="veg"><span class="gp-ln gp-ln-veg"></span> Vegetation stress (weak biogeochemical indicator)</div><div class="gp-lg-r gp-lg-sub" data-st="veg-chronic"><span class="gp-vsw" style="background:'+VEG_C+'"></span> chronic (low 2+ of last 4 seasons)</div><div class="gp-lg-r gp-lg-sub" data-st="veg-transient"><span class="gp-vsw" style="background:'+VEG_T+'"></span> transient (first low season)</div><div class="gp-lg-r gp-lg-sub" data-st="veg-nb"><span class="gp-vsw" style="background:'+VEG_N+'"></span> neighbour-only (no baseline here)</div>';
  if(d.veinToggle){h+='<label class="gp-tg"><input type="checkbox" data-lay="vein"'+(veinOn()?' checked':'')+'> Quartz veins</label><label class="gp-tg gp-tg-sub"><input type="checkbox" data-lay="expo"'+(expoOn()?' checked':'')+(veinOn()?'':' disabled')+'> LiDAR exposures</label>';}
  if((d.zones||[]).some(function(z){return z.kind==='lava';}))h+='<div class="gp-lg-r" data-st="lava"><span class="gp-ln gp-ln-lava"></span> Lava flow group (GSQ 1:100k; field grouping inferred)</div>';
  if(surf)h+='<div class="gp-lg-surf" data-surf="1"><div class="gp-grad-w"><div class="gp-grad" aria-hidden="true"></div><div class="gp-grad-t"><span>low</span><span>highest model score</span></div><div class="gp-lg-n">Predicted probability (model), not confirmed. Black = highest model score, not an exact location.</div></div><div class="gp-hatch-w"><span class="gp-hatch" aria-hidden="true"></span><small>Avoid (routing only, never hides predictions)</small></div></div>';
  if(d.note)h+='<div class="gp-lg-n">'+d.note+'</div>';
  legendEl.innerHTML=h+'</div>';legendEl.hidden=!(surf||types.length||Object.keys(st).length||hasExpo||hasVeg);}
function legendHidden(v){if(legendEl)legendEl.hidden=v||!cur;}
/* ---- composite probability surface: raster image source (drapes on 3D terrain), drawn under the Avoid hatch and under every pin, vein and zone ---- */
var surf=null,SURF_OP2=0.9,SURF_OP3=1.0;
function surfBefore(){var L=map.getStyle().layers;for(var i=0;i<L.length;i++){var id=L[i].id;if(/^av-/.test(id)||(/^gp-/.test(id)&&id!=='gp-surface'))return id;}return undefined;}
function surfOp(){return map.getPitch()>20?SURF_OP3:SURF_OP2;}
function surfSet(url,bb,info){var co=[[bb[0],bb[3]],[bb[2],bb[3]],[bb[2],bb[1]],[bb[0],bb[1]]];surf={bb:bb,info:info||{}};
  if(map.getSource('gp-surf-src'))map.getSource('gp-surf-src').updateImage({url:url,coordinates:co});else map.addSource('gp-surf-src',{type:'image',url:url,coordinates:co});
  if(!map.getLayer('gp-surface'))map.addLayer({id:'gp-surface',type:'raster',source:'gp-surf-src',paint:{'raster-opacity':surfOp(),'raster-fade-duration':0,'raster-resampling':'linear'}},surfBefore());
  else{map.setLayoutProperty('gp-surface','visibility','visible');var b=surfBefore();if(b)map.moveLayer('gp-surface',b);}
  if(!surfBound){surfBound=true;map.on('pitchend',function(){if(map.getLayer('gp-surface'))map.setPaintProperty('gp-surface','raster-opacity',surfOp());});}
  window.__gpSurface={bb:bb,info:surf.info};if(cur)legend(cur.d);}
var surfBound=false;
function surfClear(){surf=null;window.__gpSurface=null;if(map.getLayer('gp-surface'))map.setLayoutProperty('gp-surface','visibility','none');}
window.gfPins={surface:surfSet,surfaceClear:surfClear,RAMP:[['blue','#2166AC'],['pale violet-grey (blue to yellow transition, keeps the blend out of green)','#D6CCE0'],['yellow','#FFD400'],['orange','#FF8C00'],['red','#D7191C'],['black','#000000']],TYPES:TYPES,typeOfMaterial:typeOfMaterial,render:render,clear:clear,select:select,eatClick:eatClick,onSelect:function(f){onSel=f;},circle:circle,quad:quad,swatch:swatch,active:function(){return cur?cur.set:null;},legendHidden:legendHidden,veinOn:veinOn,expoOn:expoOn};
})();
