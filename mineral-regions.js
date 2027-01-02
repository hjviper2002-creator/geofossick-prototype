/* Independent mineral multi-select overlay. v=20270102a */
(function(G){
'use strict';
const V='20270102a',KEY='gf.mineralRegions.v1',CACHE='gf-minerals-v1',map=G.map;
if(!map)return;
const COLORS=['#E69F00','#56B4E9','#009E73','#CC79A7','#0072B2'];
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state={selected:[],slots:{},showPredicted:true,visible:true};
try{const s=JSON.parse(localStorage.getItem(KEY)||'null');if(s&&Array.isArray(s.selected))state=Object.assign(state,s);}catch(_){}
state.selected=state.selected.slice(0,5);
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(state));}catch(_){}};
let IX=null,ip=null,seq=0,popup=null;
const data=new Map();
const empty=()=>({type:'FeatureCollection',features:[]});
const abs=u=>{const x=new URL(u,location.href);x.search='';x.hash='';return x.href;};
async function get(u,keep){
 const key=abs(u);
 let r;
 try{
  // Prefer the user's saved copy when it belongs to this version.
  if(keep&&G.caches){const c=await caches.open(CACHE),h=await c.match(key);if(h&&h.headers.get('X-GF-Version')===V)r=h;}
  if(!r){
   r=await fetch(u+'?v='+V);
   if(!r.ok)throw new Error('HTTP '+r.status);
   if(keep&&G.caches){
    const c=await caches.open(CACHE),b=await r.clone().arrayBuffer();
    await c.put(key,new Response(b,{headers:{'Content-Type':'application/octet-stream','X-GF-Version':V}})).catch(()=>{});
   }
  }
 }catch(e){
  if(G.caches){const h=await (await caches.open(CACHE)).match(key);if(h)r=h;else throw e;}else throw e;
 }
 const b=new Uint8Array(await r.arrayBuffer());
 if(b[0]===31&&b[1]===139)return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
 return JSON.parse(new TextDecoder().decode(b));
}
function slots(){
 const used=new Set(),out={};
 for(const id of state.selected){const s=state.slots&&state.slots[id];if(Number.isInteger(s)&&s>=0&&s<5&&!used.has(s)){out[id]=s;used.add(s);}}
 for(const id of state.selected)if(!(id in out)){let s=0;while(used.has(s))s++;out[id]=s;used.add(s);}
 state.slots=out;return out;
}
function canvas(){const c=document.createElement('canvas');c.width=c.height=16;return c;}
function pattern(list){
 const c=canvas(),x=c.getContext('2d');
 list.forEach((slot,n)=>{
  x.save();
  if(list.length>1){
   // Interleave horizontal strips, each carrying one selected mineral's pattern.
   if(list.length===2){x.beginPath();x.rect(0,n*8,16,8);x.clip();}
   else{const cols=list.length<=4?2:3,w=16/cols,rows=Math.ceil(list.length/cols),h=16/rows;x.beginPath();x.rect((n%cols)*w,Math.floor(n/cols)*h,w,h);x.clip();}
  }
  x.fillStyle=COLORS[slot]+'30';x.fillRect(0,0,16,16);
  x.strokeStyle=x.fillStyle=COLORS[slot];x.lineWidth=1.3;
  x.beginPath();
  if(slot===0){for(let k=-16;k<=32;k+=8){x.moveTo(k,16);x.lineTo(k+16,0);}}
  if(slot===1){for(let k=-16;k<=32;k+=8){x.moveTo(k,0);x.lineTo(k+16,16);}}
  if(slot===2){for(const a of [4,12])for(const b of [4,12]){x.moveTo(a+2,b);x.arc(a,b,2,0,Math.PI*2);}x.fill();}
  if(slot===3){for(let k=3;k<=16;k+=6){x.moveTo(0,k);x.lineTo(16,k);}}
  if(slot===4){for(let k=2;k<=16;k+=8){x.moveTo(k,0);x.lineTo(k,16);x.moveTo(0,k);x.lineTo(16,k);}}
  x.stroke();x.restore();
 });
 return c;
}
function addImagesFixed(){
 for(let mask=1;mask<32;mask++){
  const id='gfmr-p-'+mask;if(map.hasImage(id))continue;
  const list=[];for(let s=0;s<5;s++)if(mask&(1<<s))list.push(s);
  const c=pattern(list);map.addImage(id,c.getContext('2d').getImageData(0,0,16,16));
 }
 for(let n=2;n<=5;n++){
  const id='gfmr-n-'+n;if(map.hasImage(id))continue;
  const c=document.createElement('canvas');c.width=c.height=40;const x=c.getContext('2d');
  x.fillStyle='#222';x.strokeStyle='#fff';x.lineWidth=3;x.beginPath();x.arc(20,20,17,0,Math.PI*2);x.fill();x.stroke();
  x.fillStyle='#fff';x.font='bold 23px sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText(String(n),20,21);
  map.addImage(id,x.getImageData(0,0,40,40),{pixelRatio:2});
 }
}
function before(){return ['qld-parks-fill','ov-parks'].find(id=>map.getLayer(id));}
function layers(){
 addImagesFixed();
 for(const id of ['gfmr-cells','gfmr-pred','gfmr-badges','gfmr-points'])if(!map.getSource(id))map.addSource(id,{type:'geojson',data:empty()});
 const add=l=>{if(!map.getLayer(l.id)){const b=before();try{map.addLayer(l,b);}catch(_){map.addLayer(l);}}};
 add({id:'gfmr-fill',type:'fill',source:'gfmr-cells',paint:{'fill-pattern':['get','pattern'],'fill-opacity':['get','opacity']}});
 add({id:'gfmr-known-line',type:'line',source:'gfmr-cells',filter:['==',['get','known'],1],paint:{'line-color':['get','color'],'line-width':1.6}});
 add({id:'gfmr-pred-line',type:'line',source:'gfmr-pred',paint:{'line-color':['get','color'],'line-width':1.8,'line-dasharray':[2,1.5]}});
 add({id:'gfmr-overlap-line',type:'line',source:'gfmr-cells',filter:['>=',['get','count'],2],paint:{'line-color':'#222222','line-width':1.8}});
 add({id:'gfmr-pt',type:'circle',source:'gfmr-points',minzoom:11,paint:{'circle-radius':4.5,'circle-color':['get','color'],'circle-stroke-color':'#222','circle-stroke-width':.8}});
 if(!map.getLayer('gfmr-badge'))map.addLayer({id:'gfmr-badge',type:'symbol',source:'gfmr-badges',layout:{'icon-image':['get','icon'],'icon-allow-overlap':false,'icon-ignore-placement':false}});
}
function clear(){
 for(const id of ['gfmr-cells','gfmr-pred','gfmr-badges','gfmr-points'])if(map.getSource(id))map.getSource(id).setData(empty());
}
function draw(){
 if(!state.visible||!state.selected.length){clear();return;}
 if(!map.getStyle())return;
 layers();
 const b=map.getBounds(),sl=slots(),cells=new Map(),pts=[];
 const inside=(x,y,p=0)=>x>=b.getWest()-p&&x<=b.getEast()+p&&y>=b.getSouth()-p&&y<=b.getNorth()+p;
 for(const id of state.selected){
  const d=data.get(id);if(!d)continue;
  for(const c of d.cells){
   const known=c[2]>0,pred=state.showPredicted&&c[3]>0;
   if(!known&&!pred)continue;
   const ring=c[5];
   if(!inside(ring[0][0],ring[0][1],.25))continue;
   const k=c[0]+'_'+c[1];
   if(!cells.has(k))cells.set(k,{ring,items:[]});
   cells.get(k).items.push({id,name:d.name,known:c[2],pred:pred?c[3]:0,score:pred?c[4]:null,slot:sl[id]});
  }
  if(map.getZoom()>=11)for(const p of d.points)if(inside(p[0],p[1]))pts.push({type:'Feature',geometry:{type:'Point',coordinates:[p[0],p[1]]},properties:{id,name:d.name,site:p[2]||'Unnamed occurrence',site_no:p[3]||'',codes:p[4]||'',color:COLORS[sl[id]]}});
 }
 const fs=[],pr=[],badges=[];
 for(const [k,c] of cells){
  let mask=0;for(const i of c.items)mask|=1<<i.slot;
  const n=c.items.length,kn=c.items.some(i=>i.known),max=Math.max(...c.items.map(i=>i.known));
  const color=n>1?'#222222':COLORS[c.items[0].slot];
  const geometry={type:'Polygon',coordinates:[c.ring]};
  fs.push({type:'Feature',geometry,properties:{key:k,pattern:'gfmr-p-'+mask,known:kn?1:0,count:n,color,opacity:n>1?.75:kn?(max>=5?.7:max>=2?.6:.5):.35}});
  if(c.items.some(i=>i.pred)){
   const pc=c.items.find(i=>i.pred);
   // Draw predicted outline slightly inside the cell when the same cell also contains known records.
   let ring=c.ring;
   if(kn){const cx=ring.slice(0,4).reduce((a,p)=>a+p[0],0)/4,cy=ring.slice(0,4).reduce((a,p)=>a+p[1],0)/4;ring=ring.map(p=>[cx+(p[0]-cx)*.82,cy+(p[1]-cy)*.82]);}
   pr.push({type:'Feature',geometry:{type:'Polygon',coordinates:[ring]},properties:{key:k,color:n>1?'#222222':COLORS[pc.slot]}});
  }
  if(n>1){const cx=c.ring.slice(0,4).reduce((a,p)=>a+p[0],0)/4,cy=c.ring.slice(0,4).reduce((a,p)=>a+p[1],0)/4;badges.push({type:'Feature',geometry:{type:'Point',coordinates:[cx,cy]},properties:{key:k,icon:'gfmr-n-'+n}});}
 }
 current=cells;
 map.getSource('gfmr-cells').setData({type:'FeatureCollection',features:fs});
 map.getSource('gfmr-pred').setData({type:'FeatureCollection',features:pr});
 map.getSource('gfmr-badges').setData({type:'FeatureCollection',features:badges});
 map.getSource('gfmr-points').setData({type:'FeatureCollection',features:pts.slice(0,5000)});
 const st=$('#gfmr-status');if(st)st.textContent=fs.length.toLocaleString()+' mineral cells in view · '+badges.length.toLocaleString()+' overlap(s)'+(pts.length>5000?' · occurrence dots limited; zoom in':'');
}
var current=new Map();
async function init(){
 if(!ip)ip=get('data/mineral-regions/index.json',true).then(j=>{IX=j;return j;}).catch(e=>{ip=null;throw e;});
 return ip;
}
async function apply(){
 const my=++seq;
 try{
  await init();
  state.selected=state.selected.filter(id=>IX.minerals.some(m=>m.id===id)).slice(0,5);
  await Promise.all(state.selected.map(async id=>{if(!data.has(id)){const m=IX.minerals.find(x=>x.id===id);data.set(id,await get(m.file,true));}}));
  if(my!==seq)return;
  for(const id of Array.from(data.keys()))if(!state.selected.includes(id))data.delete(id);
  try{const c=await caches.open(CACHE);for(const m of IX.minerals)if(!state.selected.includes(m.id))await c.delete(abs(m.file));}catch(_){}
  if(my!==seq)return;
  save();ui();draw();
 }catch(e){ui();const st=$('#gfmr-status');if(st)st.textContent='Mineral data unavailable: '+e.message;}
}
function ui(){
 const box=$('#gfmr-body');if(!box||!IX)return;
 const sl=slots(),full=state.selected.length>=5;
 let h='<p class="small">Select up to 5 minerals. These highlights are 10 km cells, independent of download regions.</p>'+
 '<label class="row"><input type="checkbox" id="gfmr-visible" '+(state.visible?'checked':'')+'> Show mineral overlay</label>'+
 '<label class="row"><input type="checkbox" id="gfmr-predicted" '+(state.showPredicted?'checked':'')+'> Show predicted cells (estimates)</label>';
 for(const m of IX.minerals){
  const on=state.selected.includes(m.id);
  h+='<label class="row" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-gfmr="'+m.id+'" '+(on?'checked':'')+(!on&&full?' disabled':'')+'><span>'+esc(m.name)+'</span></label>';
 }
 h+='<button type="button" id="gfmr-clear">Clear mineral selection</button><div id="gfmr-legend" class="small">';
 for(const id of state.selected){
  const m=IX.minerals.find(x=>x.id===id);if(!m)continue;
  const c=pattern([sl[id]]);
  h+='<div style="margin:5px 0"><img alt="" width="20" height="20" style="vertical-align:middle;margin-right:5px" src="'+c.toDataURL()+'"><b>'+esc(m.name)+'</b>: '+m.records.toLocaleString()+' recorded GSQ occurrence(s), '+m.predicted_cells.toLocaleString()+' predicted cell(s)'+
   (m.model?'':' · no prediction model')+(m.note?'<br>'+esc(m.note):'')+(m.records===0?'<br>No separate GSQ record for this mineral.':'')+'</div>';
 }
 h+='<p>Solid outline: known GSQ record in the cell. Dashed outline: predicted by the model (estimate). Dark outline and numbered badge: number of selected minerals in the same cell. Unfilled areas: no data.</p>'+
 '<p>Source: <a href="https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/MiningResources/MapServer/12" target="_blank" rel="noopener">GSQ mineral occurrences</a>, © State of Queensland · Licence: CC BY 4.0 · Data as of: '+esc(IX.built)+' (retrieved). <b>Stale records: newest July 2020.</b> Predicted cells are GeoFossick estimates from GSQ and other listed government data; they exist only where the model stored a qualifying cell. No GSQ record here does not mean absent.</p></div><div id="gfmr-status" class="small"></div>';
 // Avoid replacing controls unnecessarily is not critical; restore focus after redraw.
 const focus=document.activeElement&&document.activeElement.dataset?document.activeElement.dataset.gfmr:null;
 box.innerHTML=h;
 box.querySelectorAll('[data-gfmr]').forEach(el=>el.onchange=()=>select(el.dataset.gfmr,el.checked));
 $('#gfmr-visible').onchange=e=>{state.visible=e.target.checked;save();draw();};
 $('#gfmr-predicted').onchange=e=>{state.showPredicted=e.target.checked;save();draw();};
 $('#gfmr-clear').onclick=()=>{state.selected=[];state.slots={};save();apply();};
 if(focus){const e=box.querySelector('[data-gfmr="'+focus+'"]');if(e)e.focus({preventScroll:true});}
}
function select(id,on){
 on=on===undefined?!state.selected.includes(id):on;
 if(on&&!state.selected.includes(id)){if(state.selected.length>=5)return false;state.selected.push(id);}
 if(!on)state.selected=state.selected.filter(x=>x!==id);
 slots();save();return apply();
}
map.on('click',e=>{
 if(!state.visible||!state.selected.length)return;
 try{
  if(map.getLayer('gfmr-pt')){
   const ps=map.queryRenderedFeatures(e.point,{layers:['gfmr-pt']});
   if(ps.length){show(e.lngLat,ps[0].properties,null);return;}
  }
  if(!map.getLayer('gfmr-fill'))return;
  const fs=map.queryRenderedFeatures(e.point,{layers:['gfmr-fill']});
  if(fs.length){const c=current.get(fs[0].properties.key);if(c)show(e.lngLat,null,c);}
 }catch(err){console.warn('mineral info',err);}
});
function show(ll,p,c){
 let h='<div class="gf-item"><b>'+(p?esc(p.site):'Mineral cell')+'</b>';
 if(p)h+='<div>'+esc(p.name)+' — recorded occurrence</div><div class="small">Site '+esc(p.site_no)+' · '+esc(p.codes)+'</div>';
 if(c){
  h+='<div class="small">10 km cell; '+(c.items.length>1?'overlap of '+c.items.length+' selected minerals':'one selected mineral')+'</div><ul>';
  for(const i of c.items)h+='<li><b>'+esc(i.name)+'</b>: '+(i.known?i.known+' recorded GSQ occurrence(s)':'no GSQ record')+(i.pred?'; predicted (estimate), '+i.pred+' model cell(s)':'')+'</li>';
  h+='</ul>';
 }
 const d=data.get(p?p.id:c.items[0].id),m=d&&d.meta;
 h+='<div class="small">Source: '+esc(m?m.source:'GSQ MinOcc')+' · Licence: CC BY 4.0 · Data as of: '+esc(m?m.data_as_of:'2026-12-29')+'<br><b>Stale: newest GSQ mineral records are from July 2020.</b><br>A record or prediction does not grant permission to collect. Check tenure.</div></div>';
 if(popup)popup.remove();popup=new maplibregl.Popup({maxWidth:'290px'}).setLngLat(ll).setHTML(h).addTo(map);
}
let timer=null;
map.on('moveend',()=>{if(!state.selected.length)return;clearTimeout(timer);timer=setTimeout(()=>{try{draw();}catch(e){console.warn(e);}},150);});
map.on('style.load',()=>{try{draw();}catch(e){console.warn(e);}});
G.gfMineralRegions={init,apply,select,state:()=>JSON.parse(JSON.stringify(state)),draw};
if(state.selected.length){
 if(map.loaded())apply();else map.once('load',apply);
}
})(window);
