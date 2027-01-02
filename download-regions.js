/* Independent Queensland offline download regions. v=20270102a */
(function(G){
'use strict';
const V='20270102a',CACHE='gf-downloads-v1',META='gf-downloads-meta-v1',KEY='gf.downloads.v1',BUDGET=5368709120;
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mb=n=>n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':Math.ceil(n/1000)+' KB';
const abs=u=>{const x=new URL(u,location.href);x.search='';x.hash='';return x.href;};
const TOPO='https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldMap_Topo/MapServer/tile/{z}/{y}/{x}';
const DEM='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
let state={};try{state=JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch(_){}
state.tiers=state.tiers||{};
const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(state));}catch(_){}};
let IX=null,loading=null,job=null,saved={};
const metaKey=id=>abs('data/download-regions/__saved/'+id+'.json');
async function decode(r){
 if(!r.ok)throw new Error('HTTP '+r.status);
 const b=new Uint8Array(await r.arrayBuffer());
 if(b[0]===31&&b[1]===139)return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
 return JSON.parse(new TextDecoder().decode(b));
}
const get=u=>fetch(u+(u.includes('?')?'&':'?')+'v='+V).then(decode);
async function readSaved(){
 saved={};
 const m=await caches.open(META);
 for(const r of IX.regions){const h=await m.match(metaKey(r.id));if(h)saved[r.id]=await h.json();}
}
async function writeSaved(id,v){saved[id]=v;await (await caches.open(META)).put(metaKey(id),new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}}));}
function status(id,t,n,total){
 const s=document.getElementById('gfd-s-'+id);if(s)s.textContent=t;
 const p=document.getElementById('gfd-p-'+id);if(p&&total){p.hidden=false;p.max=total;p.value=n;}
}
function uniqueBytes(){const m=new Map();for(const v of Object.values(saved))for(const [u,n] of Object.entries(v.files||{}))m.set(u,n);let t=0;for(const n of m.values())t+=n;return {map:m,total:t};}
function estimate(r,z,opt){
 const e=r.estimates[String(z)];
 return r.vector_bytes+(opt.topo?e.topo:0)+(opt.dem?e.dem:0);
}
function options(){return {topo:state.topo!==false,dem:state.dem!==false};}
function regionStale(d){const t=Date.parse(d+'T00:00:00+10:00');return isFinite(t)&&Date.now()-t>30*864e5;}
async function render(){
 const box=$('#gfd-body');if(!box||!IX)return;
 await readSaved();
 const u=uniqueBytes(),opt=options();
 let usage=u.total;
 try{if(navigator.storage&&navigator.storage.estimate){const e=await navigator.storage.estimate();usage=Math.max(usage,e.usage||0);}}catch(_){}
 let h='<p class="small">Download a region for offline use. Forecasts and live warnings are not included. LiDAR packs are downloaded separately from the 1 m LiDAR section.</p>'+
 '<div class="small">Regional downloads: <b>'+mb(u.total)+'</b> stored · app storage used: '+mb(usage)+' of 5.37 GB (5 GiB)<br>Topo basemap: Queensland Government, CC BY 4.0. Terrain: Mapzen/AWS Terrain Tiles. All sizes are estimates until downloaded.</div>'+
 '<label class="row"><input type="checkbox" id="gfd-topo" '+(opt.topo?'checked':'')+'> Include Queensland topographic basemap</label>'+
 '<label class="row"><input type="checkbox" id="gfd-dem" '+(opt.dem?'checked':'')+'> Include terrain elevation (z8–12)</label>'+
 '<label class="row"><input type="checkbox" id="gfd-show" '+(state.show?'checked':'')+'> Show download-region boundaries</label>';
 for(const r of IX.regions){
  const z=Number(state.tiers[r.id]||r.default_zoom),s=saved[r.id],c=r.coverage;
  let bytes=0;if(s)for(const n of Object.values(s.files||{}))bytes+=n;
  h+='<div class="gfd-item" data-gfd="'+r.id+'"><b>'+esc(r.id+' · '+r.name)+'</b>'+
   '<div class="small">'+Math.round(r.area_km2).toLocaleString()+' km² · '+c.lga_count+' council area(s) · '+c.prediction_cells.toLocaleString()+' estimated prediction cells</div>'+
   '<div class="small">Layers: '+mb(r.vector_bytes)+' (measured). Selected total: <b id="gfd-e-'+r.id+'">'+mb(estimate(r,z,opt))+' estimated</b></div>'+
   '<label class="small">Basemap detail <select data-tier="'+r.id+'" '+(job?'disabled':'')+'>'+r.zooms.map(q=>'<option value="'+q+'" '+(q===z?'selected':'')+'>z4–'+q+(q===r.default_zoom?' (default)':'')+'</option>').join('')+'</select></label>'+
   '<div><button type="button" data-go="'+r.id+'">Show map</button><button type="button" data-dl="'+r.id+'" '+(job?'disabled':'')+'>'+(s?'Resume / update':'Download')+'</button>'+
   (job&&job.id===r.id?'<button type="button" data-stop="1">Stop</button>':'')+
   (s?'<button type="button" data-del="'+r.id+'" '+(job?'disabled':'')+'>Delete</button>':'')+'</div>'+
   '<progress id="gfd-p-'+r.id+'" hidden></progress><div class="small" id="gfd-s-'+r.id+'">'+
   (s?(s.complete?'Downloaded':'Incomplete')+' · '+mb(bytes)+' including shared files · data as of '+esc(s.data_as_of)+(s.failed?' · '+s.failed+' file(s) failed':'')+
     (s.version!==V||regionStale(s.data_as_of)?' · <b>Older download — update to refresh.</b>':''):'Not downloaded')+'</div>'+
   '<details class="small"><summary>Coverage and source</summary><div>'+esc(r.lgas.join(', '))+'</div>'+
   '<div>'+c.tiles+' intersecting 1° data tiles; '+c.tiles_without_detailed_geology+' have no detailed GSQ geology. The whole of each intersecting data tile is saved, including small parts across neighbouring boundaries.</div>'+
   '<div>Source: '+esc(r.source)+' · Licence: '+esc(r.licence)+' · Data as of: '+esc(r.data_as_of)+'</div>'+
   '<div>Individual cadastral parcels are not included for every parcel. Prediction cells are estimates.</div></details></div>';
 }
 box.innerHTML=h;
 for(const k of ['topo','dem'])$('#gfd-'+k).onchange=e=>{state[k]=e.target.checked;persist();render();};
 $('#gfd-show').onchange=e=>{state.show=e.target.checked;persist();boundary();};
 box.querySelectorAll('[data-tier]').forEach(el=>el.onchange=()=>{state.tiers[el.dataset.tier]=Number(el.value);persist();const r=IX.regions.find(x=>x.id===el.dataset.tier);$('#gfd-e-'+r.id).textContent=mb(estimate(r,Number(el.value),options()))+' estimated';});
 box.querySelectorAll('[data-go]').forEach(el=>el.onclick=()=>{const r=IX.regions.find(x=>x.id===el.dataset.go);G.map.fitBounds([[r.bbox[0],r.bbox[1]],[r.bbox[2],r.bbox[3]]],{padding:30,duration:600});});
 box.querySelectorAll('[data-dl]').forEach(el=>el.onclick=()=>preview(el.dataset.dl).then(ok=>{if(ok)download(el.dataset.dl);}));
 box.querySelectorAll('[data-del]').forEach(el=>el.onclick=()=>remove(el.dataset.del));
 box.querySelectorAll('[data-stop]').forEach(el=>el.onclick=()=>{if(job)job.ac.abort();});
}
/* 20270102a: size preview before a download (tiles / features / places + storage quota), core/dlpreview.js */
async function preview(id){
 const P=G.gfDlPreview;if(!P)return true;
 await init();const r=IX.regions.find(x=>x.id===id);if(!r)return false;
 const z=Number(state.tiers[id]||r.default_zoom),opt=options(),e=r.estimates[String(z)]||{};
 let cl=null;try{const f=await get(r.files_url);cl=P.classify(f.files);}catch(_){}
 const prev=saved[id];let already=0;
 if(prev&&prev.zoom===z&&prev.topo===!!opt.topo&&prev.dem===!!opt.dem)for(const n of Object.values(prev.files||{}))already+=n;
 const tb=(opt.topo?e.topo||0:0)+(opt.dem?e.dem||0:0);
 return P.confirm({title:r.id+' · '+r.name,tiles:tb,features:cl?cl.features:r.vector_bytes,places:cl?cl.places:0,already,
  counts:{tiles:opt.topo&&e.tiles!=null?e.tiles:null,features:cl?cl.nf:null,places:cl?cl.np:null},
  basis:{tiles:opt.topo||opt.dem?(opt.topo?'QLD topographic basemap z4–'+z+(e.tiles!=null?' ('+e.tiles.toLocaleString('en-AU')+' tiles)':''):'')+(opt.topo&&opt.dem?' + ':'')+(opt.dem?'terrain elevation z8–12':'')+', estimated from the region tile list':'No map tiles selected',
   features:cl?'measured file sizes: geology, minerals, boreholes, tracks, tenure and other layers':'measured layer total (file list unavailable)',places:cl?'measured file sizes: places and points of interest':'included in Features'},
  note:'Source: '+r.source+' · Licence: '+r.licence+' · Data as of: '+r.data_as_of});
}
async function boundary(){
 const m=G.map;if(!m)return;
 try{
  if(!state.show){for(const id of ['gfd-boundary-line','gfd-boundary-fill'])if(m.getLayer(id))m.removeLayer(id);if(m.getSource('gfd-boundary'))m.removeSource('gfd-boundary');return;}
  if(!m.getSource('gfd-boundary')){
   const d=await get('data/download-regions/boundaries.geojson');
   if(!state.show)return;
   if(!m.getSource('gfd-boundary'))m.addSource('gfd-boundary',{type:'geojson',data:d});
  }
  if(!m.getLayer('gfd-boundary-fill'))m.addLayer({id:'gfd-boundary-fill',type:'fill',source:'gfd-boundary',paint:{'fill-color':'#475569','fill-opacity':.05}});
  if(!m.getLayer('gfd-boundary-line'))m.addLayer({id:'gfd-boundary-line',type:'line',source:'gfd-boundary',layout:{'line-join':'round'},paint:{'line-color':'#334155','line-width':2}});
 }catch(e){console.warn('download boundaries',e);}
}
async function hash(buf){
 if(!G.crypto||!G.crypto.subtle)return null;
 const a=await G.crypto.subtle.digest('SHA-256',buf);
 return Array.from(new Uint8Array(a),b=>b.toString(16).padStart(2,'0')).join('');
}
async function download(id,opts={}){
 await init();
 if(job)return false;
 const r=IX.regions.find(x=>x.id===id);if(!r)return false;
 const z=Number(opts.zoom||state.tiers[id]||r.default_zoom),opt=Object.assign(options(),opts);
 const ac=new AbortController();job={id,ac};
 let s=null,done=0,failed=0,fatal=null;
 try{
  await render();
  status(id,'Preparing download…');
  const localFetch=(u)=>fetch(u+(u.includes('?')?'&':'?')+'v='+V,{signal:ac.signal,cache:'no-store',headers:{'X-GF-Offline-Download':'1'}});
  const files=await localFetch(r.files_url).then(decode);
  const list=files.files.map(f=>({url:abs(f[0]),path:f[0],bytes:f[1],sha:f[2],local:true}));
  list.push({url:abs(r.files_url),path:r.files_url,local:true});
  list.push({url:abs('data/download-regions/index.json'),path:'data/download-regions/index.json',local:true});
  if(opt.topo||opt.dem){
   const tl=await get(r.tiles_url);
   const add=(tpl,zz)=>{for(const [y,xs] of tl[String(zz)]||[])for(const x of xs)list.push({url:tpl.replace('{z}',zz).replace('{x}',x).replace('{y}',y),raster:true});};
   if(opt.topo)for(let q=4;q<=z;q++)add(TOPO,q);
   if(opt.dem)for(let q=8;q<=12;q++)add(DEM,q);
  }
  const c=await caches.open(CACHE);
  await readSaved();
  const existing=uniqueBytes();
  const cached=new Set((await c.keys()).map(k=>k.url));
  let usage=existing.total;
  try{const e=await navigator.storage.estimate();usage=Math.max(usage,e.usage||0);}catch(_){}
  // Conservative: check the full selected estimate unless this same configuration is already complete.
  const prev=saved[id];
  const same=prev&&prev.zoom===z&&prev.topo===!!opt.topo&&prev.dem===!!opt.dem;
  let previousBytes=0;if(prev)for(const n of Object.values(prev.files||{}))previousBytes+=n;
  const expected=estimate(r,z,opt);
  const additional=Math.max(0,expected-(same?previousBytes:0));
  if(expected>BUDGET||usage+additional>BUDGET)throw new Error('Not enough room within the 5 GB offline budget. Choose a lower detail level or delete another download.');
  try{if(navigator.storage.persist)navigator.storage.persist().catch(()=>{});}catch(_){}
  s={id,version:V,data_as_of:r.data_as_of,complete:false,zoom:z,topo:!!opt.topo,dem:!!opt.dem,files:Object.assign({},prev?prev.files:{}) ,failed:0};
  // Keep the previous date until an update succeeds.
  if(prev&&!prev.complete&&prev.previous_data_as_of)s.previous_data_as_of=prev.previous_data_as_of;
  else if(prev)s.previous_data_as_of=prev.data_as_of;
  if(prev&&prev.version!==V){
   s.data_as_of=prev.data_as_of;
  }
  await writeSaved(id,s);
  let i=0,totalUsage=usage,added=0;
  const started=Date.now();
  async function worker(){
   while(!ac.signal.aborted&&!fatal){
    const n=i++;if(n>=list.length)return;
    const f=list[n];
    try{
     let reuse=false;
     if(cached.has(f.url)){
       if(f.local){
        // Reuse immutable content only when the stored checksum matches the current manifest.
        if(f.sha&&prev&&prev.hashes&&prev.hashes[f.url]===f.sha){
         // Another region may have updated the shared entry; verify below via stored response header.
         reuse=true;
        }
        const hit=reuse?await c.match(f.url):null;
        if(!hit||hit.headers.get('X-GF-SHA256')!==f.sha)reuse=false;
       }else{
        const hit=await c.match(f.url);
        const age=hit?Date.now()-Date.parse(hit.headers.get('X-GF-Saved')||0):Infinity;
        // Shared raster tiles are reused for up to 30 days; an explicit completed-region update refreshes them.
        reuse=!!hit&&age<30*864e5&&!(prev&&prev.complete&&prev.files&&prev.files[f.url]);
       }
     }
     if(reuse){
       if(!s.files[f.url]){
        const other=existing.map.get(f.url);
        if(other!=null)s.files[f.url]=other;
        else{const hit=await c.match(f.url);s.files[f.url]=Number(hit&&hit.headers.get('X-GF-Bytes')||0);}
       }
     }else{
       let err=null,ok=false;
       for(let attempt=0;attempt<3&&!ok&&!ac.signal.aborted;attempt++){
        try{
         const response=f.local?await localFetch(f.path):await fetch(f.url,{mode:'cors',signal:ac.signal,cache:'no-store',headers:optionalTileHeaders()});
         if(!response.ok)throw new Error('HTTP '+response.status);
         if(f.raster&&!(response.headers.get('Content-Type')||'').startsWith('image/'))throw new Error('Source did not return an image');
         const buf=await response.arrayBuffer();
         if(f.sha){const h=await hash(buf);if(h&&h!==f.sha)throw new Error('File checksum does not match the download manifest');}
         const old=existing.map.get(f.url)||0;
         const delta=buf.byteLength-(cached.has(f.url)?old:0);
         if(totalUsage+added+delta>BUDGET){fatal=new Error('Stopped before exceeding the 5 GB offline budget.');break;}
         const headers={'Content-Type':response.headers.get('Content-Type')||(f.raster?'image/png':'application/octet-stream'),'X-GF-Bytes':String(buf.byteLength),'X-GF-Saved':new Date().toISOString(),'X-GF-Version':V};
         if(f.sha)headers['X-GF-SHA256']=f.sha;
         await c.put(f.url,new Response(buf,{status:200,headers}));
         added+=delta;cached.add(f.url);existing.map.set(f.url,buf.byteLength);s.files[f.url]=buf.byteLength;ok=true;
        }catch(e){
         err=e;
         if(ac.signal.aborted)break;
         if(e&&e.name==='QuotaExceededError'){fatal=new Error('The phone ran out of storage. Downloaded files were kept.');break;}
        }
       }
       if(!ok&&!fatal)throw err||new Error('Download stopped');
     }
     if(f.sha){s.hashes=s.hashes||{};s.hashes[f.url]=f.sha;}
     done++;
    }catch(e){if(!ac.signal.aborted&&!fatal)failed++;}
    if((done+failed)%25===0)status(id,'Downloaded '+done+' / '+list.length+(failed?' · '+failed+' failed':''),done+failed,list.length);
    if((done+failed)%250===0)await writeSaved(id,s);
   }
  }
  if(prev&&prev.hashes)s.hashes=Object.assign({},prev.hashes);
  await Promise.all(Array.from({length:6},worker));
  s.complete=!ac.signal.aborted&&!fatal&&failed===0&&done===list.length;
  s.failed=failed;
  if(s.complete){
   s.data_as_of=r.data_as_of;s.saved=new Date().toISOString();delete s.previous_data_as_of;
   // Remove files no longer required by this region after a successful change of detail.
   const wanted=new Set(list.map(f=>f.url));
   const obsolete=Object.keys(s.files).filter(u=>!wanted.has(u));
   for(const u of obsolete)delete s.files[u];
   await writeSaved(id,s);
   await collect(obsolete);
  }else await writeSaved(id,s);
  job=null;await render();
  if(fatal)status(id,escText(fatal.message));
  else if(ac.signal.aborted)status(id,'Stopped. '+done+' of '+list.length+' files kept; use Resume to continue.');
  else if(failed)status(id,'Incomplete: '+done+' of '+list.length+' files saved; '+failed+' failed. Use Resume to retry.');
  else status(id,'Downloaded · '+sDownloadBytes(s)+' · data as of '+s.data_as_of);
  return s.complete;
 }catch(e){
  job=null;
  if(s){try{s.complete=false;await writeSaved(id,s);}catch(_){}}
  await render().catch(()=>{});
  status(id,ac.signal.aborted?'Stopped. Use Resume to continue.':'Download failed: '+e.message);
  return false;
 }
}
function escText(t){return String(t);}
function sDownloadBytes(s){let n=0;for(const v of Object.values(s.files))n+=v;return mb(n);}
function optionalTileHeaders(){return {};}
async function collect(urls){
 const c=await caches.open(CACHE),keep=uniqueBytes().map;
 for(const u of urls)if(!keep.has(u))await c.delete(u);
}
async function remove(id){
 await init();if(job)return;
 await readSaved();const s=saved[id];if(!s)return;
 delete saved[id];await (await caches.open(META)).delete(metaKey(id));
 await collect(Object.keys(s.files||{}));await render();
}
async function init(){
 if(!loading)loading=get('data/download-regions/index.json').then(j=>{IX=j;return j;}).catch(e=>{loading=null;throw e;});
 return loading;
}
G.gfDownloadRegions={init,render,download,remove,boundary};
if(G.map)G.map.on('style.load',()=>{if(state.show)boundary();});
})(window);
