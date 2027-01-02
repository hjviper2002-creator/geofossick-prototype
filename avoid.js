/* GeoFossick Avoid layer and land-access labels (v=20270102a). Spec: SAFETY_PLANNING_STACK.md and OFF_TRAIL_PATHFINDER.md, "12 Dec 2026 land access change".
   Avoid = official hard no-go zones (Defence / prohibited areas, Defence land use, Abandoned Mines Program priority sites, mine-openings areas, open or unknown unremediated shafts).
   Avoid is a ROUTING BLOCK ONLY: routes are refused through it. It never filters, masks or clips hotspots, probability surfaces, explain/reasoning or any prediction.
   Protected land (parks, State forests, reserves, leases, private freehold) stays visible, labelled, observe only, and passable for routing with a non-dismissible label.
   Data loads only when a layer or the route builder is opened (bundled file). No polling, no timers. */
(function(){
'use strict';
var V='20270102a',AV=null,P=null,shown=false,bound=false;
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function src(ids){return window.gfSrc?gfSrc(ids):'';}
function bbox(g){var b=[999,999,-999,-999],polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;polys.forEach(function(pl){pl[0].forEach(function(c){if(c[0]<b[0])b[0]=c[0];if(c[1]<b[1])b[1]=c[1];if(c[0]>b[2])b[2]=c[0];if(c[1]>b[3])b[3]=c[1];});});return b;}
function inPoly(p,g){function ring(r){var c=false;for(var i=0,j=r.length-1;i<r.length;j=i++){var a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
  var polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];return polys.some(function(pl){if(!ring(pl[0]))return false;for(var k=1;k<pl.length;k++)if(ring(pl[k]))return false;return true;});}
function segX(p1,p2,p3,p4){var d=(p4[1]-p3[1])*(p2[0]-p1[0])-(p4[0]-p3[0])*(p2[1]-p1[1]);if(!d)return false;var ua=((p4[0]-p3[0])*(p1[1]-p3[1])-(p4[1]-p3[1])*(p1[0]-p3[0]))/d,ub=((p2[0]-p1[0])*(p1[1]-p3[1])-(p2[1]-p1[1])*(p1[0]-p3[0]))/d;return ua>=0&&ua<=1&&ub>=0&&ub<=1;}
function load(){if(AV)return Promise.resolve(AV);if(P)return P;P=fetch('data/avoid/avoid.geojson?v='+V).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(g){g.features.forEach(function(f){f.bb=bbox(f.geometry);});AV=g;window.__avN=g.features.length;return g;}).catch(function(e){P=null;throw e;});return P;}
function inside(p){if(!AV)return null;for(var i=0;i<AV.features.length;i++){var f=AV.features[i],b=f.bb;if(p[0]<b[0]||p[0]>b[2]||p[1]<b[1]||p[1]>b[3])continue;if(inPoly(p,f.geometry))return f;}return null;}
/* exact test: an endpoint inside, or the segment crossing any polygon edge */
function legHits(a,c){var out=[];if(!AV)return out;var lb=[Math.min(a[0],c[0]),Math.min(a[1],c[1]),Math.max(a[0],c[0]),Math.max(a[1],c[1])];
  AV.features.forEach(function(f){var b=f.bb;if(lb[2]<b[0]||lb[0]>b[2]||lb[3]<b[1]||lb[1]>b[3])return;var hit=inPoly(a,f.geometry)||inPoly(c,f.geometry);
    if(!hit){var polys=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;outer:for(var i=0;i<polys.length;i++)for(var r=0;r<polys[i].length;r++){var R=polys[i][r];for(var j=1;j<R.length;j++)if(segX(a,c,R[j-1],R[j])){hit=true;break outer;}}}
    if(hit)out.push(f);});return out;}
/* 20261216b layer order: base, probability surface, Avoid hatch (+halo, casing), then Search this area veins, zones and pins on top */
function avBefore(){var L=map.getStyle().layers;for(var i=0;i<L.length;i++){if(/^gp-/.test(L[i].id)&&L[i].id!=='gp-surface')return L[i].id;}return undefined;}
function hatch(){if(map.hasImage('av-hatch'))return;var n=16,c=document.createElement('canvas');c.width=n;c.height=n;var g=c.getContext('2d');g.fillStyle='rgba(201,42,42,0.18)';g.fillRect(0,0,n,n);g.lineCap='butt';/* 20261216b: thin paper (#F4EBD3) halo under the unchanged red and black strokes, so the hatch stays distinct over the probability gradient */g.strokeStyle='#F4EBD3';g.lineWidth=5;g.beginPath();g.moveTo(0,n);g.lineTo(n,0);g.moveTo(-4,4);g.lineTo(4,-4);g.moveTo(n-4,n+4);g.lineTo(n+4,n-4);g.stroke();g.lineWidth=2.6;g.beginPath();g.moveTo(0,n/2);g.lineTo(n/2,0);g.moveTo(n/2,n);g.lineTo(n,n/2);g.stroke();g.strokeStyle='#c92a2a';g.lineWidth=3;g.beginPath();g.moveTo(0,n);g.lineTo(n,0);g.moveTo(-4,4);g.lineTo(4,-4);g.moveTo(n-4,n+4);g.lineTo(n+4,n-4);g.stroke();g.strokeStyle='#111';g.lineWidth=1;g.beginPath();g.moveTo(0,n/2);g.lineTo(n/2,0);g.moveTo(n/2,n);g.lineTo(n,n/2);g.stroke();map.addImage('av-hatch',g.getImageData(0,0,n,n));}
function popupHtml(p){return '<div class="av-pop"><b>⛔ '+esc(p.n)+'</b><br>'+esc(p.cat)+(p.auth?'<br>Authority: '+esc(p.auth):'')+(p.margin_m?'<br><small>Zone = the mapped opening plus a '+p.margin_m+' m GeoFossick stay-back margin (not an official distance).</small>':'')+
  '<div class="av-lab">AVOID: GeoFossick never routes into or through this zone. Do not enter.</div><small>Predictions and hotspots are not hidden here; this zone only blocks routing.</small>'+(p.licence?'<br><small>Licence: '+esc(p.licence)+' · Data as of: '+esc(p.data_as_of)+'</small><br>':'')+src([p.src])+'</div>';}
function show(on){if(on===undefined)on=true;return load().then(function(g){shown=!!on;
  if(!map.getSource('av-zones')){hatch();map.addSource('av-zones',{type:'geojson',data:{type:'FeatureCollection',features:g.features.map(function(f){return {type:'Feature',geometry:f.geometry,properties:f.properties};})}});
    var bf=avBefore();map.addLayer({id:'av-fill',type:'fill',source:'av-zones',paint:{'fill-pattern':'av-hatch','fill-opacity':0.85}},bf);
    map.addLayer({id:'av-casing',type:'line',source:'av-zones',paint:{'line-color':'#F4EBD3','line-width':['interpolate',['linear'],['zoom'],8,3.2,14,5.5]}},bf);
    map.addLayer({id:'av-line',type:'line',source:'av-zones',paint:{'line-color':'#111','line-width':['interpolate',['linear'],['zoom'],8,1.2,14,2.5]}},bf);
    map.addLayer({id:'av-line2',type:'line',source:'av-zones',paint:{'line-color':'#e03131','line-width':['interpolate',['linear'],['zoom'],8,0.8,14,1.5],'line-dasharray':[2,2]}},bf);
    if(map.getLayer('ov-tenure'))map.moveLayer('ov-tenure',bf); /* order: gradient < Avoid hatch < tenure labels < veins, zones, pins */
    if(!bound){bound=true;map.on('click','av-fill',function(e){if((window.gfTrr&&gfTrr.eatClick())||(window.gfRB&&gfRB.eatClick&&gfRB.eatClick())||(window.gfArea&&gfArea.eatClick())||(window.gfPins&&gfPins.eatClick()))return;new maplibregl.Popup({maxWidth:'270px'}).setLngLat(e.lngLat).setHTML(popupHtml(e.features[0].properties)).addTo(map);});}}
  ['av-fill','av-casing','av-line','av-line2'].forEach(function(l){map.setLayoutProperty(l,'visibility',on?'visible':'none');});legend();window.__avShown=shown;return g;});}
function legend(){var el=document.getElementById('av-legend');if(!el){el=document.createElement('div');el.id='av-legend';(document.getElementById('gf-mg-legend')||document.body).appendChild(el);}
  el.hidden=!shown;el.innerHTML='<span class="av-sw av-sw-avoid"></span> Avoid: no-go for routing <span class="av-sw av-sw-prot"></span> Protected / private: observe only';}
/* non-dismissible labels (no close control, re-rendered with every panel draw) */
var PROT_TXT='Observe and identify only. Removing rocks, minerals, fossils, plants or any specimen is prohibited.';
function protLabel(names,extra){return '<div class="gf-protect" role="note" data-nodismiss="1">🛡 <b>Protected land</b>'+(names?': '+names:'')+'. '+PROT_TXT+(extra?' '+extra:'')+'</div>';}
function privLabel(names){return '<div class="gf-protect gf-private" role="note" data-nodismiss="1">🏠 <b>Private land</b>'+(names?': '+names:'')+'. Access needs the landholder\'s permission. '+PROT_TXT+'</div>';}
function leaseLabel(names){return '<div class="gf-protect gf-lease" role="note" data-nodismiss="1">📄 <b>Leased State land</b>'+(names?': '+names:'')+'. Access needs the leaseholder\'s permission. '+PROT_TXT+'</div>';}
function avoidLabel(names,why){return '<div class="gf-avoid" role="alert" data-nodismiss="1">⛔ <b>Avoid zone</b>'+(names?': '+names:'')+'. '+(why||'Refused: GeoFossick never routes into or through an Avoid zone.')+'</div>';}
function popup(ll,p){return new maplibregl.Popup({maxWidth:'270px'}).setLngLat(ll).setHTML(popupHtml(p)).addTo(map);}
window.gfAvoid={popup:popup,load:load,show:show,shown:function(){return shown;},inside:inside,legHits:legHits,data:function(){return AV;},protLabel:protLabel,privLabel:privLabel,leaseLabel:leaseLabel,avoidLabel:avoidLabel,PROT_TXT:PROT_TXT};
})();
