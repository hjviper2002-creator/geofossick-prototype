/* GeoFossick Search this area core (v=20270102a, map-first additions v=20270102a). Polygon maths and DEM decoding for areasearch.js.
   Runs inside a Web Worker so the map keeps its frame rate; the same file also loads as a plain script if workers are unavailable.
   Pure functions over bundled, precached data. Avoid zones are only counted for a note; they are never an input to hotspot ranks.
   The find log only reaches this file when the user ticks the opt-in, and then only produces a separate "with your finds" score
   for the Search this area panel; base scores and the composite probability surfaces are never changed. */
(function(G){
'use strict';
var V='20270102a',D=null,DP=null,IS_W=typeof WorkerGlobalScope!=='undefined'&&G instanceof WorkerGlobalScope;
function jget(u){return fetch(u).then(function(r){if(!r.ok)throw new Error(u+' HTTP '+r.status);
 if(u.indexOf('.json.gz')>=0)return r.arrayBuffer().then(function(b){var a=new Uint8Array(b);if(a[0]===31&&a[1]===139)return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json();return JSON.parse(new TextDecoder().decode(a));});
 return r.json();});}
function load(){if(D)return Promise.resolve(D);if(DP)return DP;
  DP=Promise.all([jget('data/hotspots.geojson?v='+V),jget('data/hotspot_list.json?v='+V),jget('data/minocc_local.geojson?v='+V),jget('data/commodity_codes.json'),
    jget('data/historic_mines.geojson?v='+V),jget('data/region_lidar_coverage.geojson?v='+V),jget('data/ground_cells.json?v='+V),jget('data/region.json?v='+V),jget('data/avoid/avoid.geojson?v='+V),
    jget('data/qld_minerals.json?v='+V).catch(function(){return null;})]).then(function(a){
    D={hot:a[0].features.map(function(f){var r0=ring0(f.geometry);return {p:f.properties,c:centroid(r0),ring:r0};}),names:a[1].cells||{},occ:a[2],codes:a[3].codes||{},mines:a[4],lidcov:a[5],cells:a[6],region:a[7],
      avoid:a[8].features.map(function(f){return {p:f.properties,g:f.geometry,bb:bbOf(rings(f.geometry).reduce(function(s,r){return s.concat(r);},[]))};}),qld:a[9]};return D;}).catch(function(e){DP=null;throw e;});return DP;}
/* 20261228d expansion grid: the 1 degree tiles (data/grid/t_*.json) that intersect the area, at most 6 kept in memory */
var GI=null,GT={};function gridFor(A){var bb=A&&A.bb;return (GI?Promise.resolve(GI):jget('data/grid/index.json?v='+V).then(function(j){GI=j;return j;}).catch(function(){return null;})).then(function(j){if(!j||!bb)return [];
  var all=Object.keys(j.tiles).filter(function(k){var b=j.tiles[k].bbox;return b[0]<bb[2]&&b[2]>bb[0]&&b[1]<bb[3]&&b[3]>bb[1];}),ks=all.slice(0,6);
  return Promise.all(ks.map(function(k){return GT[k]?Promise.resolve(GT[k]):jget((j.tiles[k].file||'data/grid/t_'+k+'.json')+'?v='+V).then(function(d){var o={hot:d.hot.features.map(function(f){var r0=ring0(f.geometry);return {p:f.properties,c:centroid(r0),ring:r0};}),cells:d.cells};GT[k]=o;var kk=Object.keys(GT);if(kk.length>6)delete GT[kk[0]];return o;}).catch(function(){return null;});})).then(function(ts){ts.missing=all.length-ts.filter(Boolean).length;return ts;});});}
function ring0(g){return g.type==='Polygon'?g.coordinates[0]:g.type==='MultiPolygon'?g.coordinates[0][0]:[g.coordinates];}
function rings(g){return (g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[]).map(function(pl){return pl[0];});}
function centroid(r){var n=r.length>1&&r[0][0]===r[r.length-1][0]&&r[0][1]===r[r.length-1][1]?r.length-1:r.length,x=0,y=0;for(var i=0;i<n;i++){x+=r[i][0];y+=r[i][1];}return [x/n,y/n];}
function inRing(p,r){var c=false;for(var i=0,j=r.length-1;i<r.length;j=i++){var a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;}
function inGeom(p,g){var P=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];return P.some(function(pl){if(!inRing(p,pl[0]))return false;for(var k=1;k<pl.length;k++)if(inRing(p,pl[k]))return false;return true;});}
function segX(p1,p2,p3,p4){var d=(p4[1]-p3[1])*(p2[0]-p1[0])-(p4[0]-p3[0])*(p2[1]-p1[1]);if(!d)return false;var ua=((p4[0]-p3[0])*(p1[1]-p3[1])-(p4[1]-p3[1])*(p1[0]-p3[0]))/d,ub=((p2[0]-p1[0])*(p1[1]-p3[1])-(p2[1]-p1[1])*(p1[0]-p3[0]))/d;return ua>=0&&ua<=1&&ub>=0&&ub<=1;}
function bbOf(r){var b=[999,999,-999,-999];r.forEach(function(c){if(c[0]<b[0])b[0]=c[0];if(c[1]<b[1])b[1]=c[1];if(c[0]>b[2])b[2]=c[0];if(c[1]>b[3])b[3]=c[1];});return b;}
function bbHit(a,b){return !(a[2]<b[0]||a[0]>b[2]||a[3]<b[1]||a[1]>b[3]);}
function inArea(p,A){return p[0]>=A.bb[0]&&p[0]<=A.bb[2]&&p[1]>=A.bb[1]&&p[1]<=A.bb[3]&&inRing(p,A.ring);}
function geomHits(f,A){if(!bbHit(f.bb,A.bb))return false;var g=f.g;if(A.ring.some(function(c){return inGeom(c,g);}))return true;var R=rings(g);
  for(var i=0;i<R.length;i++){for(var j=0;j<R[i].length;j++)if(inArea(R[i][j],A))return true;for(var k=1;k<R[i].length;k++)for(var m=1;m<A.ring.length;m++)if(segX(R[i][k-1],R[i][k],A.ring[m-1],A.ring[m]))return true;}return false;}
function distKm(a,b){var k=Math.PI/180,x=(b[0]-a[0])*Math.cos((a[1]+b[1])/2*k)*111.32,y=(b[1]-a[1])*110.54;return Math.sqrt(x*x+y*y);}
function distToArea(p,A){if(inArea(p,A))return 0;var best=1e9;for(var i=1;i<A.ring.length;i++){var a=A.ring[i-1],b=A.ring[i],dx=b[0]-a[0],dy=b[1]-a[1],t=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/((dx*dx+dy*dy)||1);t=Math.max(0,Math.min(1,t));best=Math.min(best,distKm(p,[a[0]+t*dx,a[1]+t*dy]));}return best;}
function grid(A,n){var out=[],b=A.bb;for(var i=0;i<n;i++)for(var j=0;j<n;j++){var p=[b[0]+(b[2]-b[0])*(i+.5)/n,b[1]+(b[3]-b[1])*(j+.5)/n];if(inRing(p,A.ring))out.push(p);}return out;}
function band(c){return c==='HIGH'?'HIGH':c==='MEDIUM'?'MED':'LOW';}
function decode(s){return String(s||'').split(';').filter(Boolean).map(function(t){var m=t.trim().match(/^([A-Za-z]+)(\(([^)]*)\))?/);if(!m)return t;var n=D.codes[m[1]]||m[1];return n+(m[3]?' ('+m[3]+')':'');});}
function stats(a){if(!a.length)return null;var b=a.slice().sort(function(x,y){return x-y;}),q=function(f){return b[Math.min(b.length-1,Math.floor(f*(b.length-1)+.5))];};return {min:b[0],med:q(.5),p90:q(.9),max:b[b.length-1],n:b.length};}
function matchMat(a,b){a=String(a||'').toLowerCase();b=String(b||'').toLowerCase();return !!a&&!!b&&(a.indexOf(b)>=0||b.indexOf(a)>=0);}
/* opt = {finds:[{id,mat,ts,lon,lat}], optIn:bool, nearKm} */
var HOT_TYPE_RE={
  gold:/gold/i,quartz:/quartz/i,amethyst:/amethyst|quartz/i,agate:/agate|chalcedony/i,
  jasper:/jasper|agate|rhyolite|manganese/i,rhyolite:/rhyolite|rainforest jasper/i,
  manganese:/manganese/i,sapphire:/sapphire|corundum/i,zircon:/zircon/i,
  garnet:/garnet|megacryst/i,spinel:/spinel|megacryst/i,thunderegg:/thunder\s*egg|geode/i
};
function matchAreaMinerals(hot,unw,occ,geoUnits,veinsN,lavaList,fosN){
  if(!D||!D.qld||!D.qld.entries)return {list:[],byHot:{},totalConfirmed:0};
  var allHot=(hot||[]).concat(unw||[]),occList=occ||[],gList=geoUnits||[],lList=lavaList||[];
  /* Collect raw geology text from bundled cells + online GSQ units + lava flows */
  var geoTxt=[];
  allHot.forEach(function(r){if(r.geology){var g=r.geology;geoTxt.push([g.dom_rock,g.lith_summ,g.ru_name].join(' ').toLowerCase());}});
  gList.forEach(function(u){geoTxt.push([u.dom_rock||u.dom,u.lith_summ||u.lith,u.ru_name||u.name,u.rock_type].join(' ').toLowerCase());});
  lList.forEach(function(lv){var p=lv.p||lv;geoTxt.push([p.lava_field,p.name,p.rock_type,Array.isArray(p.lith_summ)?p.lith_summ.join(' '):p.lith_summ,'lava','basalt'].join(' ').toLowerCase());});
  if(veinsN>0)geoTxt.push('quartz vein reef');
  if(fosN>0)geoTxt.push('fossil');
  var bigGeo=geoTxt.join(' | ');
  /* Index MINOCC terms in this area */
  var occIdx=occList.map(function(o){
    var ts=[String(o.main||'').toUpperCase()];
    (o.all||[]).forEach(function(x){ts.push(String(x||'').toUpperCase());});
    if(o.rawCodes)(o.rawCodes||[]).forEach(function(c){ts.push(String(c||'').toUpperCase());});
    return {o:o,ts:ts};
  });
  var out=[],totalConfirmed=0;
  D.qld.entries.forEach(function(e){
    if(e.status==='unconfirmed')return; /* strictly exclude unconfirmed QLD entries from predictive scoring */
    if(e.status==='confirmed')totalConfirmed++;
    var mterms=(e.minocc_terms||[]).map(function(t){return String(t).toUpperCase();});
    var occCount=0;
    if(mterms.length&&occIdx.length){
      occIdx.forEach(function(oi){
        for(var k=0;k<mterms.length;k++){
          var mt=mterms[k];
          if(oi.ts.some(function(x){return x===mt||x.indexOf(mt+' (')===0;})){occCount++;break;}
        }
      });
    }
    var re=HOT_TYPE_RE[e.map_type]||null,nl=e.name.toLowerCase(),hotCount=0;
    allHot.forEach(function(r){
      var m=String(r.material||'');
      if((re&&re.test(m))||m.toLowerCase().indexOf(nl)>=0)hotCount++;
    });
    var fosHit=(e.map_type==='fossil'&&fosN>0);
    var hostHits=[];
    if(bigGeo&&e.host_rocks&&e.host_rocks.length){
      e.host_rocks.forEach(function(hr){
        var hrl=String(hr).toLowerCase();
        if(hrl&&bigGeo.indexOf(hrl)>=0&&hostHits.indexOf(hr)<0)hostHits.push(hr);
      });
    }
    if(!occCount&&!hotCount&&!fosHit&&!hostHits.length)return; /* not present in this area -> hidden */
    var basis=(occCount>0||fosHit)?'recorded':'inferred';
    var conf='LOW';
    if(e.status==='lower_confidence'){conf='LOW';}
    else if(basis==='recorded'){conf='HIGH';}
    else if(hotCount>0||hostHits.length>=2||(veinsN>0&&e.map_type==='quartz')){conf='MEDIUM';}
    var sigs=[];
    if(occCount>0)sigs.push(occCount+' GSQ MinOcc record'+(occCount===1?'':'s')+' in area');
    if(fosHit)sigs.push(fosN+' recorded fossil localit'+(fosN===1?'y':'ies')+' in area');
    if(hotCount>0)sigs.push(hotCount+' modelled hotspot cell'+(hotCount===1?'':'s'));
    if(hostHits.length)sigs.push('Host geology: '+hostHits.slice(0,3).join(', '));
    out.push({
      id:e.id,num:e.num,name:e.name,group:e.group,status:e.status,map_type:e.map_type,
      basis:basis,confidence:conf,occCount:occCount,hotCount:hotCount,signals:sigs,
      localities:e.localities,source_tags:e.source_tags||[],
      top50_rank:e.top50_rank||null,value_band:e.value_band||null,value_conf:e.value_conf||null
    });
  });
  var cOrd={HIGH:0,MEDIUM:1,LOW:2};
  out.sort(function(a,b){
    return ((a.basis==='recorded'?0:1)-(b.basis==='recorded'?0:1))||
      (cOrd[a.confidence]-cOrd[b.confidence])||
      ((b.occCount+b.hotCount)-(a.occCount+a.hotCount))||
      ((a.top50_rank||999)-(b.top50_rank||999))||
      a.name.localeCompare(b.name);
  });
  /* Per-hotspot mineral matches (top 6 per hotspot for detail sheet) */
  var byHot={};
  (hot||[]).slice(0,35).forEach(function(r){
    var gtxt=r.geology?[r.geology.dom_rock,r.geology.lith_summ,r.geology.ru_name].join(' ').toLowerCase():'';
    var mat=String(r.material||'');
    var hits=[];
    for(var i=0;i<out.length&&hits.length<6;i++){
      var m=out[i],re2=HOT_TYPE_RE[m.map_type]||null;
      var mHit=(re2&&re2.test(mat))||mat.toLowerCase().indexOf(m.name.toLowerCase())>=0;
      var gHit=!mHit&&gtxt&&D.qld.entries[m.num-1]&&(D.qld.entries[m.num-1].host_rocks||[]).some(function(hr){return gtxt.indexOf(String(hr).toLowerCase())>=0;});
      if(mHit||gHit)hits.push({name:m.name,basis:m.basis,confidence:m.confidence,group:m.group});
    }
    if(hits.length)byHot[r.id]=hits;
  });
  return {list:out,byHot:byHot,totalConfirmed:totalConfirmed};
}
function areaMineralsOp(P){return load().then(function(){return matchAreaMinerals(P.hot,P.unw,P.occ,P.geo,P.veinsN||0,P.lava||[],P.fosN||0);});}

var QIX=null,QX={};
function qIndex(){if(!QIX)QIX=jget('data/qld/index.json?v='+V).catch(function(){QIX=null;return null;});return QIX;}
function qArea(A,layers){
 var bb=A&&A.bb;if(!bb)return Promise.resolve({});
 return qIndex().then(function(ix){var out={},tasks=[];
  if(!ix){out.missing=1;return out;}
  function relevant(coords){
   var x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
   function walk(c){if(!Array.isArray(c)||!c.length)return;if(typeof c[0]==='number'){if(c[0]<x0)x0=c[0];if(c[0]>x1)x1=c[0];if(c[1]<y0)y0=c[1];if(c[1]>y1)y1=c[1];}else for(var i=0;i<c.length;i++)walk(c[i]);}
   walk(coords);return x0<=bb[2]&&x1>=bb[0]&&y0<=bb[3]&&y1>=bb[1];
  }
  layers.forEach(function(id){out[id]=[];
   var l=ix.layers.find(function(x){return x.id===id;});if(!l||l.hidden||!['CC BY 4.0','ODbL 1.0'].includes(l.licence))return;
   Object.keys(l.tiles).forEach(function(k){var a=k.split('_').map(Number);if(a[0]<bb[2]&&a[0]+1>bb[0]&&a[1]<bb[3]&&a[1]+1>bb[1])tasks.push([id,k,l.path]);});
  });
  var next=0;
  async function worker(){while(next<tasks.length){var t=tasks[next++],id=t[0];
   try{var d=await jget(t[2].replace('{tile}',t[1])+'?v='+V);
    d.rows.forEach(function(r){var g=r[r.length-1];if(!g||!relevant(g[1]))return;
     var p={};d.fields.forEach(function(f,i){if(r[i]!=null)p[f]=r[i];});
     p.source=d.meta.source;p.licence=d.meta.licence;p.data_as_of=d.meta.data_as_of;
     out[id].push({type:'Feature',properties:p,geometry:{type:g[0],coordinates:g[1]}});});
   }catch(e){out.missing=(out.missing||0)+1;}
  }}
  var ws=[];for(var i=0;i<Math.min(8,tasks.length);i++)ws.push(worker());
  return Promise.all(ws).then(function(){return out;});
 });
}
function compute(A,opt){opt=opt||{};return (opt.optIn?loadX().catch(function(){return null;}):Promise.resolve(null)).then(function(){return load();}).then(function(){return Promise.all([gridFor(A),qArea(A,['minocc','amp45','amp75'])]);}).then(function(both){var gt=both[0],qs=both[1];
  var gh=[],gc={};(gt||[]).forEach(function(t){if(!t)return;gh=gh.concat(t.hot);for(var k in t.cells)gc[k]=t.cells[k];});
  var inside=D.hot.concat(gh).filter(function(h){return inArea(h.c,A);}),cells=gh.length?Object.assign({},D.cells.cells,gc):D.cells.cells;
  function row(h,i){var g=cells[h.p.id]||{};return {rank:i+1,id:h.p.id,ring:h.ring,kind:h.p.kind,name:(D.names[h.p.id]||{}).name||h.p.name||'',material:h.p.material,score:h.p.score,similarity:h.p.similarity,band:band(h.p.confidence),legal:h.p.legal||[],c:h.c,
    lava:h.p.lava_group_id||null,gold:/gold/i.test(h.p.material||'')||!!g.gold,geology:g.geology||null,hydro:g.hydro||null,terrain:g.terrain||null};}
  var hot=inside.filter(function(h){return h.p.kind==='hotspot';}).sort(function(a,b){return (b.p.score||0)-(a.p.score||0)||String(a.p.id).localeCompare(b.p.id);}).map(row);
  var unw=inside.filter(function(h){return h.p.kind==='unworked';}).sort(function(a,b){return (b.p.similarity||0)-(a.p.similarity||0)||String(a.p.id).localeCompare(b.p.id);}).map(row);
  var occ=D.occ.features.filter(function(f){return inArea(f.geometry.coordinates,A);}).map(function(f){var p=f.properties;var rc=String(p.all_commodities||'').split(';').filter(Boolean).map(function(t){return t.trim().split('(')[0];});return {name:p.occur_name,main:p.main_commodity,all:decode(p.all_commodities),rawCodes:rc,status:p.mine_status,extent:p.work_extent,acc:p.loc_accuracy,src:p.src||'',srcid:p.srcid||'',state:p.state||'',c:f.geometry.coordinates};})
    .sort(function(a,b){return String(a.main).localeCompare(b.main)||String(a.name).localeCompare(b.name);});
  var seenOcc=new Set(occ.map(function(o){return String(o.site_no!=null?o.site_no:'');}));
  var localOcc=new Set();D.occ.features.forEach(function(f){if(inArea(f.geometry.coordinates,A))localOcc.add(String(f.properties.site_no));});
  (qs.minocc||[]).forEach(function(f){var p=f.properties;if(f.geometry.type!=='Point'||!inArea(f.geometry.coordinates,A)||localOcc.has(String(p.site_no)))return;localOcc.add(String(p.site_no));
   occ.push({name:p.occur_name,main:p.main_commodity,all:decode(p.all_commodities),rawCodes:String(p.all_commodities||'').split(';').filter(Boolean).map(function(t){return t.trim().split('(')[0];}),status:p.mine_status,extent:null,acc_m:p.loc_accuracy,acc:p.loc_accuracy,src:'GSQ MinOcc',srcid:p.source_id,state:'QLD',c:f.geometry.coordinates,site_no:p.site_no,source:p.source,licence:p.licence,data_as_of:p.data_as_of});});
  occ.sort(function(a,b){return String(a.main).localeCompare(b.main)||String(a.name).localeCompare(b.name);});

  var amp=[],lid=[];D.mines.features.forEach(function(f){var c=f.geometry.coordinates;if(!inArea(c,A))return;var p=f.properties;if(p.k==='lidar')lid.push({c:c,depth:p.depth_m,area:p.area_m2});else amp.push({c:c,id:p.id,type:p.type,collapse:p.collapse,rem:p.rem,commodity:p.commodity,k:p.k,state:p.state||''});});
  var seenMine=new Set(amp.map(function(m){return m.c[0].toFixed(4)+','+m.c[1].toFixed(4);}));
  (qs.amp45||[]).concat(qs.amp75||[]).forEach(function(f){var p=f.properties;if(f.geometry.type!=='Point'||!inArea(f.geometry.coordinates,A))return;var c=f.geometry.coordinates,key=c[0].toFixed(4)+','+c[1].toFixed(4);if(seenMine.has(key))return;seenMine.add(key);
   amp.push({c:c,id:p.feature_id||p.ams_id||p.source_id,type:p.feature_type||p.ftr_sub||'Mine working',collapse:'Unknown',rem:p.rem_status||p.ftr_rehab||null,commodity:p.commodity||null,k:'amp',state:'QLD',source:p.source,licence:p.licence,data_as_of:p.data_as_of});});
  var o={'Open/Exposed':0,Unknown:1,'Collapsed/Infilled':2},oo=function(m){return o[m.collapse]==null?1:o[m.collapse];};amp.sort(function(a,b){return oo(a)-oo(b)||String(a.id).localeCompare(b.id);});lid.sort(function(a,b){return (b.depth||0)-(a.depth||0);});
  var mm=D.mines.meta||{},mcov=!!((mm.bounds&&bbHit(A.bb,mm.bounds))||(mm.stanthorpe_bounds&&bbHit(A.bb,mm.stanthorpe_bounds))||(mm.nsw_bounds&&bbHit(A.bb,mm.nsw_bounds)));
  var av=D.avoid.filter(function(f){return geomHits(f,A);}),names=[],srcs=[];av.forEach(function(f){if(names.indexOf(f.p.n)<0)names.push(f.p.n);if(srcs.indexOf(f.p.src)<0)srcs.push(f.p.src);});
  var pts=grid(A,24),rb=D.region.bounds,sq=pts.filter(function(p){return p[0]>=rb[0]&&p[0]<=rb[2]&&p[1]>=rb[1]&&p[1]<=rb[3];}),cov=sq.filter(function(p){return inGeom(p,D.lidcov.geometry);}).length,w=D.cells.meta&&D.cells.meta.lidar_window;
  var all=hot.concat(unw),ts=[],te=[];all.forEach(function(r){if(r.terrain){if(r.terrain.slope_deg!=null)ts.push(r.terrain.slope_deg);if(r.terrain.elev_m!=null)te.push(r.terrain.elev_m);}});
  var mats=all.map(function(r){return r.material;}).concat(occ.map(function(x){return x.main;})).filter(Boolean),near=opt.nearKm||5;
  var finds=(opt.finds||[]).map(function(f){var p=[+f.lon,+f.lat],d=distToArea(p,A);return {id:f.id,mat:f.mat,ts:f.ts,c:p,d:d,cmp:mats.some(function(m){return matchMat(m,f.mat);})};}).filter(function(f){return f.d<=near;}).sort(function(a,b){return (b.cmp-a.cmp)||a.d-b.d;});
  /* opt-in only: a separate, labelled score for this panel; base ranks above are already final */
  var adj=null;if(opt.optIn){var LE=lavaEvidence(opt.finds||[]);adj=hot.map(function(r){var n=(opt.finds||[]).filter(function(f){return matchMat(r.material,f.mat)&&distKm(r.c,[+f.lon,+f.lat])<=2;}).length,bonus=Math.min(0.15,0.05*n),lv=lavaLift(r,LE);return {id:r.id,n:n,lava:lv,score:Math.round((r.score+bonus+(lv&&lv.lift||0))*1000)/1000};})
    .sort(function(a,b){return b.score-a.score||a.id.localeCompare(b.id);}).map(function(x,i){x.rank=i+1;return x;});}
  var am=matchAreaMinerals(hot,unw,occ,[],0,[],0);
  return {hot:hot,unworked:unw,occ:occ,mines:{amp:amp,lid:lid,cover:mcov},avoid:{n:av.length,names:names,srcs:srcs},
    lidar:{n:pts.length,sq:sq.length,cov:cov,frac:sq.length?cov/sq.length:null,win:w?bbHit(A.bb,w):false},cellT:{s:stats(ts),e:stats(te),n:ts.length},finds:finds,adj:adj,
    areaMinerals:am.list,hotMinerals:am.byHot,totalConfirmedQld:am.totalConfirmed,qldMissing:(qs.missing||0)+(gt&&gt.missing||0)};});}
/* ---------- terrain: decode DEM tiles here (cache or network), never on the main thread when a worker is available ---------- */
function lon2x(lon,z){return (lon+180)/360*Math.pow(2,z);}
function lat2y(lat,z){var r=lat*Math.PI/180;return (1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*Math.pow(2,z);}
function canvas(){return (typeof OffscreenCanvas!=='undefined')?new OffscreenCanvas(256,256):Object.assign(document.createElement('canvas'),{width:256,height:256});}
function decodeTile(resp,enc){return resp.blob().then(function(b){return createImageBitmap(b);}).then(function(bm){var c=canvas(),g=c.getContext('2d',{willReadFrequently:true});g.drawImage(bm,0,0,256,256);if(bm.close)bm.close();
  var d=g.getImageData(0,0,256,256).data,e=new Float32Array(65536);for(var i=0;i<65536;i++){var r=d[i*4],gg=d[i*4+1],bb=d[i*4+2];e[i]=enc==='mapbox'?-10000+(r*65536+gg*256+bb)*0.1:r*256+gg+bb/256-32768;}return e;});}
function getTile(src,z,x,y,cacheOnly){var u=src.tiles.replace('{z}',z).replace('{x}',x).replace('{y}',y);
  var p=cacheOnly?(typeof caches!=='undefined'?caches.match(u):Promise.resolve(null)):fetch(u,{mode:'cors'}).then(function(r){if(!r.ok)throw new Error(r.status);return r;});
  return p.then(function(r){return r?decodeTile(r,src.encoding):null;}).catch(function(){return null;});}
function pickZ(b,zmax,zmin){var z=zmax;for(;z>zmin;z--){var nx=Math.floor(lon2x(b[2],z))-Math.floor(lon2x(b[0],z))+1,ny=Math.floor(lat2y(b[1],z))-Math.floor(lat2y(b[3],z))+1;if(nx*ny<=16)break;}return z;}
function sample(A,src,z,cacheOnly){var pts=grid(A,22),need={};pts.forEach(function(p){need[Math.floor(lon2x(p[0],z))+'/'+Math.floor(lat2y(p[1],z))]=1;});var T={};
  return Promise.all(Object.keys(need).map(function(k){var a=k.split('/');return getTile(src,z,+a[0],+a[1],cacheOnly).then(function(e){T[k]=e;});})).then(function(){
    function el(fx,fy){var tx=Math.floor(fx),ty=Math.floor(fy),t=T[tx+'/'+ty];if(!t)return null;var px=Math.min(254.999,Math.max(0,(fx-tx)*256-.5)),py=Math.min(254.999,Math.max(0,(fy-ty)*256-.5)),x0=px|0,y0=py|0,ax=px-x0,ay=py-y0;
      return t[y0*256+x0]*(1-ax)*(1-ay)+t[y0*256+x0+1]*ax*(1-ay)+t[(y0+1)*256+x0]*(1-ax)*ay+t[(y0+1)*256+x0+1]*ax*ay;}
    var E=[],S=[],miss=0,d=1/256;pts.forEach(function(p){var fx=lon2x(p[0],z),fy=lat2y(p[1],z),e0=el(fx,fy);if(e0==null){miss++;return;}E.push(e0);
      var ex=el(fx+d,fy),ex2=el(fx-d,fy),ey=el(fx,fy+d),ey2=el(fx,fy-d);if(ex==null||ex2==null||ey==null||ey2==null)return;
      var mpp=40075016.686*Math.cos(p[1]*Math.PI/180)/(256*Math.pow(2,z)),gx=(ex-ex2)/(2*mpp),gy=(ey-ey2)/(2*mpp);S.push(Math.atan(Math.sqrt(gx*gx+gy*gy))*180/Math.PI);});
    var b=A.bb;return {z:z,mpp:Math.round(40075016.686*Math.cos((b[1]+b[3])/2*Math.PI/180)/(256*Math.pow(2,z))*10)/10,n:pts.length,miss:miss,e:stats(E),s:stats(S),steep:S.length?S.filter(function(x){return x>20;}).length/S.length:null};});}
/* dem1m: optional {tiles,encoding,minzoom,maxzoom,bounds,label} from the private build; read ONLY from what is already cached on the phone */
var TERRARIUM={tiles:'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',encoding:'terrarium'};
function terrain(A,dem1m){var b=A.bb;
  function fallback(why){return sample(A,TERRARIUM,pickZ(b,12,8),false).then(function(r){r.res='30m';r.why=why;return r;});}
  if(!dem1m||!dem1m.tiles)return fallback('no 1 m LiDAR DEM on this build');
  if(dem1m.bounds&&!bbHit(b,dem1m.bounds))return fallback('area outside the 1 m LiDAR DEM');
  var z=pickZ(b,dem1m.maxzoom||16,Math.max(dem1m.minzoom||10,10));
  return sample(A,dem1m,z,true).then(function(r){if(r.e&&r.miss<=r.n*0.1){r.res='1m';r.label=dem1m.label||'on-device 1 m LiDAR DEM';return r;}return fallback('1 m LiDAR tiles for this area are not cached on the phone');});}

/* ===================== v=20261229d: map-first predictions (all on-device, in this worker) =====================
   extras(A): recorded fossil localities, quartz-vein records and vegetation-stress anomalies inside the area (bundled, licence-checked data).
   predict(P): one DEM grid over the area -> slope, hillshade, curvature, priority-flood + D8 flow and accumulation, creeks snapped to GSQ watercourses,
     GSQ geology raster, vein raster; then predicted erosion points for the top hotspot cells, predicted fossil outcrop points from fossil-bearing units,
     and LiDAR/terrain exposure (ridge crest and slope-break) lines. Nothing is invented: every point carries the signals that put it there, and when
     terrain or geology is missing the point falls back to the model cell and says why.
   vegLive(P): Vegetation stress (biogeochemical indicator) for an uncached area, computed here from DEA Sentinel-2 ARD COG range reads (online, on search only). */
var X=null,XP=null;
function loadX(){if(X)return Promise.resolve(X);if(XP)return XP;
  XP=Promise.all([jget('data/fossils.geojson?v='+V),jget('data/veins.geojson?v='+V),jget('data/vegstress/manifest.json?v='+V).catch(function(){return null;}),jget('data/vegstress/anomalies.geojson?v='+V).catch(function(){return null;}),jget('data/boreholes.geojson?v='+V).catch(function(){return null;}),jget('data/lavaflow_groups.geojson?v='+V).catch(function(){return null;}),jget('data/mine_plans.json?v='+V).catch(function(){return null;}),jget('data/lavaflow_connectivity.json?v='+V).catch(function(){return null;})])
    .then(function(a){X={fos:a[0],vein:a[1],vman:a[2],vanom:a[3],vbase:null,bores:a[4],lava:a[5],plans:a[6],conn:a[7]};
      var bm=a[2]&&a[2].baseline;if(!bm)return X;return jget(bm+'?v='+V).then(function(b){X.vbase=b;return X;},function(){return X;});})
    .catch(function(e){XP=null;throw e;});return XP;}
function bbDistM(c,b){var k=Math.cos(c[1]*Math.PI/180)*111320,dx=Math.max(b[0]-c[0],0,c[0]-b[2])*k,dy=Math.max(b[1]-c[1],0,c[1]-b[3])*110540;return Math.sqrt(dx*dx+dy*dy);}
function pip(p,r){var x=p[0],y=p[1],ins=false;for(var i=0,j=r.length-1;i<r.length;j=i++){var xi=r[i][0],yi=r[i][1],xj=r[j][0],yj=r[j][1];if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi))ins=!ins;}return ins;}
/* surface(P): the composite probability SURFACE for the searched box, interpolated on the phone from the model's hotspot scores (Gaussian-weighted, sigma ~1.2 km,
   fading to the lowest band away from scored cells). Returns RGBA for a raster image source (drapes on 3D terrain). Ramp: blue, yellow, orange, red, black (no green). */
var RAMP=[[0,[33,102,172]],[0.2,[214,204,224]],[0.4,[255,212,0]],[0.6,[255,140,0]],[0.8,[215,25,28]],[1,[0,0,0]]];
function ramp(t){for(var i=1;i<RAMP.length;i++)if(t<=RAMP[i][0]){var a=RAMP[i-1],b=RAMP[i],u=(t-a[0])/(b[0]-a[0]);return [a[1][0]+(b[1][0]-a[1][0])*u,a[1][1]+(b[1][1]-a[1][1])*u,a[1][2]+(b[1][2]-a[1][2])*u];}return RAMP[RAMP.length-1][1];}
function surface(P){var bb=P.bb,ring=P.ring,cells=P.cells||(D?D.hot.filter(function(h){return h.p.score!=null;}).map(function(h){return {c:h.c,s:h.p.score};}):[]),smin=P.smin!=null?P.smin:Math.min.apply(null,cells.map(function(c){return c.s;})),smax=P.smax!=null?P.smax:Math.max.apply(null,cells.map(function(c){return c.s;})),asp=(bb[2]-bb[0])*Math.cos((bb[1]+bb[3])/2*Math.PI/180)/(bb[3]-bb[1]),W=P.W||Math.round(asp>=1?256:256*asp),H=P.H||Math.round(asp>=1?256/asp:256),out=new Uint8ClampedArray(W*H*4),kx=Math.cos((bb[1]+bb[3])/2*Math.PI/180)*111.32,sg=P.sigma_km||1.2,s2=2*sg*sg,w0=Math.exp(-4.5);
  var pre=cells.map(function(c){return [c.c[0],c.c[1],Math.max(0,(c.s-smin)/(smax-smin))];});var hist=[0,0,0,0,0];
  for(var y=0;y<H;y++){var la=bb[3]-(y+0.5)/H*(bb[3]-bb[1]);for(var x=0;x<W;x++){var lo=bb[0]+(x+0.5)/W*(bb[2]-bb[0]),sw=w0,sv=0;
    for(var i=0;i<pre.length;i++){var dx=(lo-pre[i][0])*kx,dy=(la-pre[i][1])*110.54,d2=dx*dx+dy*dy;if(d2>9*s2)continue;var w=Math.exp(-d2/s2);sw+=w;sv+=w*pre[i][2];}
    var t=Math.min(1,sv/sw),c=ramp(t),o=(y*W+x)*4,al=Math.min(0.6,0.45+0.15*t)/0.9;if(ring&&!pip([lo,la],ring)){out[o+3]=0;continue;}out[o]=c[0];out[o+1]=c[1];out[o+2]=c[2];out[o+3]=Math.round(al*255);hist[Math.min(4,Math.floor(t*5))]++;}}
  return {ok:true,W:W,H:H,bb:bb,rgba:out,hist:hist,n:cells.length,smin:smin,smax:smax,sigma_km:sg};}

/* 20261228d lava-flow connectivity (specs/LAVA_FLOW_CONNECTIVITY.md; data/lavaflow_connectivity.json). On the phone only, opt-in, zero network beyond the bundled file:
   a gem find in the user's own Find Log that sits on (or within 250 m of) a lava-flow group lifts connected sibling flows and downstream creek cells
   in the separate "with your finds" score of this panel. Never on protected tenure; never changes base scores, the map or the probability surfaces. */
var GEMF=/sapphire|zircon|spinel|corundum|garnet|megacryst|agate|chalcedony|peridot/i,GEMC=/sapphire|zircon|spinel|megacryst|agate|chalcedony/i,ALLU=/sapphire|zircon|megacryst|spinel/i;
function protectedLegal(L){L=(L||[]).map(String);var gpa=L.some(function(x){return /General Permission Area|fossicking area/i.test(x);});return L.some(function(x){return /National park\/conservation/.test(x);})||(L.some(function(x){return /State forest/.test(x);})&&!gpa);}
function segKm(p,a,b){var k=Math.cos(p[1]*Math.PI/180)*111.32,ax=(a[0]-p[0])*k,ay=(a[1]-p[1])*110.54,bx=(b[0]-p[0])*k,by=(b[1]-p[1])*110.54,dx=bx-ax,dy=by-ay,t=-(ax*dx+ay*dy)/((dx*dx+dy*dy)||1);t=Math.max(0,Math.min(1,t));var x=ax+t*dx,y=ay+t*dy;return Math.sqrt(x*x+y*y);}
function nearPolys(p,polys,km){for(var i=0;i<polys.length;i++){var r=polys[i][0];if(pip(p,r))return true;for(var j=1;j<r.length;j++)if(segKm(p,r[j-1],r[j])<=km)return true;}return false;}
function lavaEvidence(finds){var E={};if(!X||!X.lava||!X.conn)return E;finds.forEach(function(f){if(!GEMF.test(f.mat||''))return;var p=[+f.lon,+f.lat];if(!isFinite(p[0])||!isFinite(p[1]))return;
  X.lava.features.forEach(function(g){var gm=g.geometry;if(!gm||!gm.coordinates)return;var polys=gm.type==='MultiPolygon'?gm.coordinates:[gm.coordinates],c=g.properties.centroid;if(c&&distKm(p,c)>40)return;if(nearPolys(p,polys,0.25))(E[g.properties.group_id]=E[g.properties.group_id]||[]).push(f.id);});});return E;}
function lavaLift(r,E){if(!X||!X.conn||!Object.keys(E).length||!GEMC.test(r.material||'')||/gold/i.test(r.material||''))return null;
  if(protectedLegal(r.legal))return {lift:0,guard:true,text:'No lava lift: protected tenure (observe and identify only, specimen removal prohibited).'};
  var C=X.conn,best={w:0};if(r.lava&&E[r.lava])best={w:1,via:'inside',from:r.lava};
  C.edges.forEach(function(e){var a=e[0],b=e[1],t=e[2],src=(b===r.lava&&E[a])?a:(t!=='down'&&a===r.lava&&E[b])?b:null;if(src&&e[4]>best.w)best={w:e[4],via:t,from:src,d:e[3]};});
  if(ALLU.test(r.material||''))Object.keys(E).forEach(function(g){(C.down_cells&&C.down_cells[g]||[]).forEach(function(dc){if(dc[0]===r.id){var w=0.7*Math.exp(-dc[1]/5);if(w>best.w)best={w:w,via:'down',from:g,d:dc[1]};}});});
  if(!best.w)return null;var lift=Math.min(0.05,Math.round(0.05*best.w*1000)/1000),nm=(C.nodes[best.from]||{}).field||'',ws=Math.round(best.w*100)/100;
  var why=best.via==='inside'?'your find is on this flow ('+best.from+')':best.via==='field'?'your find on '+best.from+' → same lava field '+nm+' (gap '+best.d+' km, weight '+ws+')':best.via==='unit'?'your find on '+best.from+' → same GSQ unit and age (gap '+best.d+' km, weight '+ws+')':'your find on '+best.from+' → downstream creek cell, '+best.d+' km along (weight '+ws+')';
  return {lift:lift,via:best.via,from:best.from,w:ws,finds:E[best.from],text:why+' → +'+lift};}
function lavaConnOf(gid){if(!X||!X.conn)return null;var C=X.conn,sib=[],dn=[],up=[];C.edges.forEach(function(e){if(e[2]==='down'){if(e[0]===gid)dn.push({g:e[1],km:e[3],w:e[4]});else if(e[1]===gid)up.push({g:e[0],km:e[3],w:e[4]});}else if(e[0]===gid||e[1]===gid)sib.push({g:e[0]===gid?e[1]:e[0],t:e[2],km:e[3],w:e[4]});});
  sib.sort(function(a,b){return b.w-a.w;});return {sib:sib.slice(0,8),nsib:sib.length,down:dn,up:up,gem5:(C.nodes[gid]||{}).gem5||0,dcells:(C.down_cells&&C.down_cells[gid]||[]).length};}
function lineHits(cs,A){var bb=bbOf(cs);if(!bbHit(bb,A.bb))return false;for(var i=0;i<cs.length;i++)if(inArea(cs[i],A))return true;
  for(var k=1;k<cs.length;k++)for(var m=1;m<A.ring.length;m++)if(segX(cs[k-1],cs[k],A.ring[m-1],A.ring[m]))return true;return false;}
function fossilScore(L){var n=L.recs.length,coarse=L.recs.every(function(r){return r.acc_m!=null&&r.acc_m>1000;});return Math.round(Math.max(0.3,Math.min(0.9,0.5+0.1*(n-1))-(coarse?0.1:0))*100)/100;}
function extras(A){return Promise.all([loadX(),qArea(A,['fossils','veins','boreholes','lava'])]).then(function(both){
 var qs=both[1],XX=Object.assign({},X);
 function merge(name,id,convert,key){
  var base=X[name]||{features:[],meta:{}},fs=base.features.slice(),seen=new Set();
  fs.forEach(function(f){if(f.geometry&&bbHitGeometry(f.geometry,A.bb)){var k=key(f);if(k!=null)seen.add(k);}});
  (qs[id]||[]).forEach(function(f){convert(f).forEach(function(n){var k=key(n);if(k!=null&&seen.has(k))return;if(k!=null)seen.add(k);fs.push(n);});});
  XX[name]=Object.assign({},base,{features:fs});
 }
 function bbHitGeometry(g,b){var q=g.coordinates;if(!q)return false;if(g.type==='Point')return q[0]>=b[0]&&q[0]<=b[2]&&q[1]>=b[1]&&q[1]<=b[3];return true;}
 function ptKey(f){return f.geometry.type==='Point'?f.geometry.coordinates[0].toFixed(4)+','+f.geometry.coordinates[1].toFixed(4):null;}
 merge('fos','fossils',function(f){var p=f.properties;if(f.geometry.type!=='Point')return [];return [{type:'Feature',geometry:f.geometry,properties:{src:'gsq_fossil',id:'gsqf-qld-'+p.source_id,site:p.site_no,cat:fossilCatFromLith(p.type),name:p.type||'Fossil locality',what:p.type||'',sheet:p.sheet_name||'',acc_m:null,source:p.source,licence:p.licence,data_as_of:p.data_as_of}}];},ptKey);
 merge('bores','boreholes',function(f){return f.geometry.type==='Point'?[f]:[];},function(f){return f.properties.bore_no!=null?String(f.properties.bore_no):ptKey(f);});
 merge('vein','veins',function(f){var p=f.properties,g=f.geometry,ls=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
  return ls.map(function(c,i){return {type:'Feature',geometry:{type:'LineString',coordinates:c},properties:{src:'gsq_l6',id:'gv-qld-'+p.source_id+'-'+i+'-'+c[0].join('_'),kind:'mapped',desc:p.id_desc||'Dyke or vein',quartz:/quartz/i.test(String(p.name||'')+' '+String(p.id_desc||'')),name:p.name||'',methods:'',scale:p.scale||'',source:p.source,licence:p.licence,data_as_of:p.data_as_of}};});
 },function(f){var g=f.geometry;return g.type==='LineString'&&g.coordinates.length?JSON.stringify([g.coordinates[0].map(function(v){return +v.toFixed(4);}),g.coordinates[g.coordinates.length-1].map(function(v){return +v.toFixed(4);})]):null;});
 merge('lava','lava',function(f){var p=f.properties;return [{type:'Feature',geometry:f.geometry,properties:Object.assign({},p,{
   group_id:p.source_id,name:p.display_name,lava_field:null,area_km2:p.area_km2_within_tile,centre:null,
   minocc_inside:Object.keys(p.minocc_inside_by_commodity||{}).reduce(function(n,k){return n+p.minocc_inside_by_commodity[k];},0),
   minocc_inside_by_commodity:p.minocc_inside_by_commodity||{},minocc_within_2km_by_commodity:p.minocc_within_2km_by_commodity||{},
   minocc_within_2km:Object.keys(p.minocc_within_2km_by_commodity||{}).reduce(function(n,k){return n+p.minocc_within_2km_by_commodity[k];},0),
   minocc_gem_records:[],vents_or_plugs_mapped:[],inferred_minerals_lithology:p.lithology_inference||'',estimate:true})}];
 },function(f){return String(f.properties.group_id);});
 return extrasData(A,XX,qs);});}
function extrasData(A,X,qs){return Promise.resolve().then(function(){
  var F=X.fos.features.filter(function(f){return inArea(f.geometry.coordinates,A);}),locs=[];
  F.forEach(function(f){var c=f.geometry.coordinates,L=null;for(var i=0;i<locs.length;i++)if(distKm(locs[i].c,c)<=0.1){L=locs[i];break;}if(!L){L={c:c.slice(),recs:[]};locs.push(L);}L.recs.push(f.properties);});
  locs.forEach(function(L){var cats={};L.recs.forEach(function(r){cats[r.cat]=(cats[r.cat]||0)+1;});L.cat=Object.keys(cats).sort(function(a,b){return cats[b]-cats[a]||a.localeCompare(b);})[0];L.cats=cats;
    L.srcs=[];L.recs.forEach(function(r){if(L.srcs.indexOf(r.src)<0)L.srcs.push(r.src);});L.score=fossilScore(L);
    var nm=L.recs.find(function(r){return r.place;});L.name=nm?nm.place:(L.recs[0].name||'Fossil locality');L.kind='recorded';L.id='fl-'+L.recs[0].id;});
  locs.sort(function(a,b){return b.score-a.score||b.recs.length-a.recs.length||a.id.localeCompare(b.id);});
  var vm=[],vo=[],vn=[],vi=[];X.vein.features.forEach(function(f){var g=f.geometry,p=f.properties;
    if(g.type==='LineString'){if(!lineHits(g.coordinates,A))return;(p.kind==='inferred'?vi:vm).push({id:p.id,cs:g.coordinates,p:p});}
    else if(inArea(g.coordinates,A))(p.kind==='obs'?vo:vn).push({id:p.id,c:g.coordinates,p:p});});
  var va=[],cov=0,man=X.vman,areas=man&&man.areas?Object.keys(man.areas).map(function(k){var a=man.areas[k];a.key=k;return a;}):[];
  var pts=grid(A,16);pts.forEach(function(p){if(areas.some(function(a){return p[0]>=a.bb[0]&&p[0]<=a.bb[2]&&p[1]>=a.bb[1]&&p[1]<=a.bb[3];}))cov++;});
  if(X.vanom)X.vanom.features.forEach(function(f){if(inArea(f.geometry.coordinates,A)){var q=f.properties;va.push({id:q.id,c:f.geometry.coordinates,p:q});}});
  va.sort(function(a,b){return a.p.zmin-b.p.zmin||b.p.px-a.p.px;});
  var hit=areas.filter(function(a){return bbHit(A.bb,a.bb);});
  /* 20261216b: GSQ boreholes (no lithology, assays, dip or azimuth in open data; no score effect), linked both ways to stress zones within 200 m */
  var bo=[];if(X.bores)X.bores.features.forEach(function(f){var c=f.geometry.coordinates;if(!inArea(c,A))return;var near=[];
    if(X.vanom)X.vanom.features.forEach(function(z){var d=bbDistM(c,z.properties.bb);if(d<=200)near.push({id:z.properties.id,d:Math.round(d),inside:d===0});});
    near.sort(function(a,b){return a.d-b.d;});bo.push({id:'bh-'+f.properties.bore_no,c:c,p:f.properties,near:near});});
  bo.sort(function(a,b){return (b.p.total_depth_driller||b.p.total_depth_logger||0)-(a.p.total_depth_driller||a.p.total_depth_logger||0)||a.p.bore_no-b.p.bore_no;});
  var zb={};bo.forEach(function(b){b.near.forEach(function(z){(zb[z.id]=zb[z.id]||[]).push({bore:b.id,d:z.d});});});va.forEach(function(a){a.bores=zb[a.id]||[];});
  /* lava flow groups touching the area (inside-group only) */
  var lv=[];if(X.lava)X.lava.features.forEach(function(f){var g=f.geometry;if(!g||!g.coordinates)return;var polys=g.type==='MultiPolygon'?g.coordinates:[g.coordinates],hit=false,ctr=[(A.bb[0]+A.bb[2])/2,(A.bb[1]+A.bb[3])/2];
    for(var i=0;i<polys.length&&!hit;i++){var r=polys[i][0];if(!bbHit(bbOf(r),A.bb))continue;if(lineHits(r,A)||pip(ctr,r))hit=true;}
    if(hit)lv.push({id:f.properties.group_id,p:f.properties,polys:polys.map(function(pp){return pp[0];}),conn:lavaConnOf(f.properties.group_id)});});
  lv.sort(function(a,b){return b.p.area_km2-a.p.area_km2;});
  /* Gympie mine plans: shown when the area is within radius_km of Gympie PO; not georeferenced, so no map position */
  var mp=null;if(X.plans){var pc=X.plans.centre,dpo=inArea(pc,A)?0:bbDistM(pc,A.bb)/1000;if(dpo<=X.plans.radius_km)mp={d_km:Math.round(dpo*10)/10,meta:{dataset:X.plans.dataset,title:X.plans.title,licence:X.plans.licence,credit:X.plans.credit,portal:X.plans.portal,pdfs:X.plans.pdfs,index_rows:X.plans.index_rows,missing:X.plans.missing,asof:X.plans.data_as_of,note:X.plans.note},downloaded:X.plans.downloaded,plans:X.plans.plans};}
  return {bores:{list:bo,meta:X.bores?X.bores.meta:null},lava:{list:lv,conn:X.conn?{asof:X.conn.meta.built,sources:X.conn.meta.sources,counts:X.conn.meta.edge_counts,groups:X.conn.meta.groups,guard:X.conn.meta.tenure_guard}:null,meta:X.lava?{note:X.lava.meta.note,field_rule:X.lava.meta.field_rule,asof:X.lava.meta.data_as_of,bundled:X.lava.meta.bundled_note}:null},plans:mp,
    statewide:{source:'GSQ and Queensland Government',licence:'CC BY 4.0',data_as_of:'2026-12-29',missing:qs.missing||0,note:'Area search reads all intersecting statewide feature tiles.'},
    fos:{locs:locs,n:F.length,meta:{sources:Object.assign({},X.fos.meta.sources,(qs.fossils||[]).length?{gsq_fossil:{n:qs.fossils.length,name:'GSQ Geology observations: Fossil Sites (layer 3)',licence:'CC BY 4.0, State of Queensland',asof:'2026-12-29'}}:{}),built:(qs.fossils||[]).length?'2026-12-29':X.fos.meta.built}},
    vein:{mapped:vm,obs:vo,named:vn,inferred:vi,meta:{sources:X.vein.meta.sources,built:X.vein.meta.built,note:X.vein.meta.note}},
    veg:{anom:va,covFrac:pts.length?cov/pts.length:0,areas:hit.map(function(a){return {key:a.key,scene:a.scene,age:a.age_days,bb:a.bb,dnbr:a.dnbr,pre:a.pre_scene,clear:a.clear_frac,png:a.png,w:a.w,h:a.h};}),
      method:man?man.method:null,baseline:!!X.vbase,sources:man?man.sources:null}};});}
/* ---------- raster helpers ---------- */
function rasterLine(R,W,H,cs,toPx,val){for(var i=1;i<cs.length;i++){var a=toPx(cs[i-1]),b=toPx(cs[i]),n=Math.max(1,Math.ceil(Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]))));
  for(var k=0;k<=n;k++){var x=Math.round(a[0]+(b[0]-a[0])*k/n),y=Math.round(a[1]+(b[1]-a[1])*k/n);if(x>=0&&y>=0&&x<W&&y<H)R[y*W+x]=val;}}}
function rasterPoly(R,W,H,rings,toPx,val){var P=rings.map(function(r){return r.map(toPx);});var y0=H,y1=0;P[0].forEach(function(p){y0=Math.min(y0,Math.floor(p[1]));y1=Math.max(y1,Math.ceil(p[1]));});
  y0=Math.max(0,y0);y1=Math.min(H-1,y1);for(var y=y0;y<=y1;y++){var yc=y+0.5,xs=[];P.forEach(function(r){for(var i=0,j=r.length-1;i<r.length;j=i++){var a=r[i],b=r[j];if((a[1]>yc)!==(b[1]>yc))xs.push(a[0]+(yc-a[1])*(b[0]-a[0])/(b[1]-a[1]));}});
    xs.sort(function(a,b){return a-b;});for(var k=0;k+1<xs.length;k+=2){var xa=Math.max(0,Math.ceil(xs[k]-0.5)),xb=Math.min(W-1,Math.floor(xs[k+1]-0.5));for(var x=xa;x<=xb;x++)R[y*W+x]=val;}}}
function dilate(M,W,H,r){var O=new Uint8Array(M.length);for(var y=0;y<H;y++)for(var x=0;x<W;x++){if(!M[y*W+x])continue;for(var dy=-r;dy<=r;dy++)for(var dx=-r;dx<=r;dx++){var yy=y+dy,xx=x+dx;if(yy>=0&&xx>=0&&yy<H&&xx<W)O[yy*W+xx]=1;}}return O;}
function boxBlur(E,W,H,r){var T=new Float32Array(E.length),O=new Float32Array(E.length);
  for(var y=0;y<H;y++){var s=0,n=0;for(var x=-r;x<W+r;x++){var xi=x+r;if(xi<W&&xi>=0){s+=E[y*W+xi];n++;}var xo=x-r-1;if(xo>=0&&xo<W){s-=E[y*W+xo];n--;}if(x>=0&&x<W)T[y*W+x]=s/n;}}
  for(var x2=0;x2<W;x2++){var s2=0,n2=0;for(var y2=-r;y2<H+r;y2++){var yi=y2+r;if(yi<H&&yi>=0){s2+=T[yi*W+x2];n2++;}var yo=y2-r-1;if(yo>=0&&yo<H){s2-=T[yo*W+x2];n2--;}if(y2>=0&&y2<H)O[y2*W+x2]=s2/n2;}}return O;}
var DX=[1,1,0,-1,-1,-1,0,1],DY=[0,1,1,1,0,-1,-1,-1];
function Heap(){this.k=[];this.v=[];}
Heap.prototype.push=function(key,val){var k=this.k,v=this.v,i=k.length;k.push(key);v.push(val);while(i>0){var p=(i-1)>>1;if(k[p]<=key)break;k[i]=k[p];v[i]=v[p];i=p;}k[i]=key;v[i]=val;};
Heap.prototype.pop=function(){var k=this.k,v=this.v,top=v[0],lk=k.pop(),lv=v.pop(),n=k.length;if(n){var i=0;while(true){var l=2*i+1,r=l+1,m=i;if(l<n&&k[l]<lk)m=l;if(r<n&&k[r]<(m===i?lk:k[l]))m=r;if(m===i)break;k[i]=k[m];v[i]=v[m];i=m;}k[i]=lk;v[i]=lv;}return top;};
Heap.prototype.size=function(){return this.k.length;};
/* priority-flood (Barnes et al. 2014, with epsilon) then D8 and accumulation */
function flow(E,W,H){var N=W*H,F=new Float32Array(E),done=new Uint8Array(N),h=new Heap();
  for(var x=0;x<W;x++){h.push(F[x],x);done[x]=1;var b=(H-1)*W+x;h.push(F[b],b);done[b]=1;}
  for(var y=1;y<H-1;y++){var a=y*W;h.push(F[a],a);done[a]=1;var c=a+W-1;h.push(F[c],c);done[c]=1;}
  while(h.size()){var i=h.pop(),ix=i%W,iy=(i/W)|0;for(var d=0;d<8;d++){var nx=ix+DX[d],ny=iy+DY[d];if(nx<0||ny<0||nx>=W||ny>=H)continue;var j=ny*W+nx;if(done[j])continue;done[j]=1;if(F[j]<=F[i])F[j]=F[i]+1e-3;h.push(F[j],j);}}
  var D=new Int8Array(N).fill(-1),order=new Uint32Array(N);for(var q=0;q<N;q++)order[q]=q;
  var Fa=Array.prototype.slice.call(F);Array.prototype.sort.call(order,function(a,b){return Fa[b]-Fa[a];});
  for(var p=0;p<N;p++){var px=p%W,py=(p/W)|0,best=-1,bd=0;for(var e=0;e<8;e++){var mx=px+DX[e],my=py+DY[e];if(mx<0||my<0||mx>=W||my>=H)continue;var dist=(e&1)?1.4142:1,dr=(F[p]-F[my*W+mx])/dist;if(dr>bd){bd=dr;best=e;}}D[p]=best;}
  var Acc=new Float32Array(N).fill(1);for(var o=0;o<N;o++){var s=order[o],dd=D[s];if(dd<0)continue;var tx=s%W+DX[dd],ty=((s/W)|0)+DY[dd];Acc[ty*W+tx]+=Acc[s];}
  return {F:F,D:D,Acc:Acc};}
function down(i,D,W){var d=D[i];if(d<0)return -1;return (((i/W)|0)+DY[d])*W+(i%W)+DX[d];}
/* DEM grid over the area at tile-pixel resolution */
function demGrid(bb,src,z,cacheOnly){var x0=Math.floor(lon2x(bb[0],z)*256),x1=Math.ceil(lon2x(bb[2],z)*256),y0=Math.floor(lat2y(bb[3],z)*256),y1=Math.ceil(lat2y(bb[1],z)*256),W=x1-x0,H=y1-y0,T={},need=[];
  for(var tx=Math.floor(x0/256);tx<=Math.floor((x1-1)/256);tx++)for(var ty=Math.floor(y0/256);ty<=Math.floor((y1-1)/256);ty++)need.push([tx,ty]);
  return Promise.all(need.map(function(t){return getTile(src,z,t[0],t[1],cacheOnly).then(function(e){T[t[0]+'/'+t[1]]=e;});})).then(function(){
    var E=new Float32Array(W*H),miss=0;for(var y=0;y<H;y++)for(var x=0;x<W;x++){var gx=x0+x,gy=y0+y,t=T[Math.floor(gx/256)+'/'+Math.floor(gy/256)];if(!t){E[y*W+x]=NaN;miss++;continue;}E[y*W+x]=t[(gy%256)*256+(gx%256)];}
    var n2=Math.pow(2,z)*256,mpp=40075016.686*Math.cos((bb[1]+bb[3])/2*Math.PI/180)/n2;
    return {E:E,W:W,H:H,x0:x0,y0:y0,z:z,mpp:mpp,miss:miss,tiles:need.length,
      toPx:function(c){return [lon2x(c[0],z)*256-x0-0.5,lat2y(c[1],z)*256-y0-0.5];},
      toLL:function(x,y){var gx=(x0+x+0.5)/n2,gy=(y0+y+0.5)/n2;return [gx*360-180,Math.atan(Math.sinh(Math.PI*(1-2*gy)))*180/Math.PI];}};});}
function pickZgrid(bb,zmax,zmin,maxPx){for(var z=zmax;z>zmin;z--){var w=(lon2x(bb[2],z)-lon2x(bb[0],z))*256,h=(lat2y(bb[1],z)-lat2y(bb[3],z))*256;if(w<=maxPx&&h<=maxPx)return z;}return zmin;}
function r6(x){return Math.round(x*1e6)/1e6;}
function deg(a){return Math.round(a*10)/10;}
var PLACER=/gold|sapphire|zircon|megacryst|spinel|garnet|agate|chalcedony|thunder|quartz/i, FOSSIL_LITH=/fossil|plant|coal|shell|crinoid|brachiopod|ammonit|belemn|bivalve|wood|leaf|leaves|coquina|marine/i;
function fossilCatFromLith(t){t=String(t||'').toLowerCase();if(/ammonit/.test(t))return 'ammonite';if(/belemn/.test(t))return 'belemnite';if(/plant|coal|wood|leaf|leaves/.test(t))return 'plant';if(/brachiopod/.test(t))return 'brach';if(/fish|bone|vertebrate/.test(t))return 'vert';if(/shell|crinoid|bivalve|coquina|marine/.test(t))return 'invert';return 'other';}
/* P = {A, hot:[{id,c,material,sym,ring}], geo:[{g,sym,name,lith,dom}]|null, geoWhy, creeks:[{cs,name,order}]|null, creekWhy, veins:{mapped,inferred}, fos:[locality], vanom:[...], dem1m, offline} */
function predict(P){var A=P.A,bb=A.bb,t0=Date.now(),res,label,src,why=null,z;
  function fallbackAll(reason){return {ok:false,why:reason,pts:P.hot.map(function(h){return {id:h.id,c:h.c,method:'cell',why:reason,signals:[],support:null,offset_m:0};}),fos:[],expo:[],vein:{},res:null};}
  function useTerrarium(why1){src=TERRARIUM;res='30m';label='~30 m terrain: only large ridges detectable';why=why1;z=pickZgrid(bb,14,9,560);return demGrid(bb,src,z,false);}
  var gp;if(P.dem1m&&P.dem1m.tiles&&(!P.dem1m.bounds||bbHit(bb,P.dem1m.bounds))){z=pickZgrid(bb,P.dem1m.maxzoom||17,Math.max(P.dem1m.minzoom||12,12),900);src=P.dem1m;res='1m';label=(P.dem1m.label||'1 m LiDAR')+': fine terrain detail';
      gp=demGrid(bb,src,z,true).then(function(g){if(g.miss>g.W*g.H*0.1)return useTerrarium('1 m LiDAR tiles for this area are not cached on the phone');return g;});}
  else gp=useTerrarium(P.dem1m&&P.dem1m.tiles?'area outside the 1 m LiDAR DEM':'no 1 m LiDAR DEM on this build');
  return gp.then(function(g){if(!g||g.miss>g.W*g.H*0.1)return fallbackAll((P.offline?'Offline and the terrain tiles for this area are not cached':'Terrain tiles could not be loaded')+': pins sit on the model cell centres.');
    var W=g.W,H=g.H,N=W*H,E=g.E,m=g.mpp,i;for(i=0;i<N;i++)if(isNaN(E[i]))E[i]=0;
    var Sm=boxBlur(E,W,H,res==='1m'?2:1),S=new Float32Array(N),C=new Float32Array(N),HS=new Uint8Array(N);
    for(var y=1;y<H-1;y++)for(var x=1;x<W-1;x++){i=y*W+x;var gx=(Sm[i+1]-Sm[i-1])/(2*m),gy=(Sm[i+W]-Sm[i-W])/(2*m),sl=Math.atan(Math.sqrt(gx*gx+gy*gy));S[i]=sl*180/Math.PI;
      C[i]=(Sm[i+1]+Sm[i-1]+Sm[i+W]+Sm[i-W]-4*Sm[i])/(m*m);var asp=Math.atan2(gy,-gx),zen=45*Math.PI/180,az=(360-315+90)*Math.PI/180;HS[i]=Math.max(0,Math.round(255*(Math.cos(zen)*Math.cos(sl)+Math.sin(zen)*Math.sin(sl)*Math.cos(az-asp))));}
    var fl=flow(E,W,H),D=fl.D,Acc=fl.Acc,pxA=m*m,T=Math.max(20,Math.round(50000/pxA));
    /* creeks: GSQ watercourses rasterised, snapped to the DEM flow lines within 2 px; offline or missing -> DEM-only creeks, labelled */
    var CR=new Uint8Array(N),creekSrc;
    if(P.creeks&&P.creeks.length){var G=new Uint8Array(N);P.creeks.forEach(function(w){rasterLine(G,W,H,w.cs,g.toPx,1);});var Gd=dilate(G,W,H,2);
      for(i=0;i<N;i++)if(Gd[i]&&Acc[i]>=T*0.5)CR[i]=1;for(i=0;i<N;i++)if(G[i]&&!CR[i]){var near=false;for(var k=-1;k<=1&&!near;k++)for(var l=-1;l<=1;l++){var j=i+k*W+l;if(j>=0&&j<N&&CR[j]){near=true;break;}}if(!near)CR[i]=1;}creekSrc='gsq';}
    else{for(i=0;i<N;i++)if(Acc[i]>=T*4)CR[i]=1;creekSrc='dem';}
    /* geology raster */
    var U=new Int16Array(N),units=[];if(P.geo&&P.geo.length){P.geo.forEach(function(u,ix){units.push(u);var gg=u.g,polys=gg.type==='Polygon'?[gg.coordinates]:gg.type==='MultiPolygon'?gg.coordinates:[];polys.forEach(function(pl){rasterPoly(U,W,H,pl,g.toPx,ix+1);});});}
    /* veins raster (mapped and inferred lines) */
    var VR=new Int16Array(N),vlist=(P.veins&&P.veins.mapped||[]).concat(P.veins&&P.veins.inferred||[]);vlist.forEach(function(v,ix){rasterLine(VR,W,H,v.cs,g.toPx,ix+1);});
    var VRd=new Int16Array(N);for(i=0;i<N;i++)if(VR[i]){var vx=i%W,vy=(i/W)|0;for(var dy=-1;dy<=1;dy++)for(var dx=-1;dx<=1;dx++){var yy=vy+dy,xx=vx+dx;if(yy>=0&&xx>=0&&yy<H&&xx<W)VRd[yy*W+xx]=VR[i];}}
    var hostU={};for(i=0;i<N;i++)if(VR[i]&&U[i])hostU[U[i]]=1;
    /* ---------- exposures: convex ridge crests and slope breaks, linear components ---------- */
    var cs=[];for(i=0;i<N;i+=3)cs.push(C[i]);cs.sort(function(a,b){return a-b;});var cthr=Math.min(cs[Math.floor(cs.length*0.04)]||0,-1e-4);
    var RG=new Uint8Array(N);for(var y2=1;y2<H-1;y2++)for(var x2=1;x2<W-1;x2++){i=y2*W+x2;if(C[i]<=cthr&&S[i]<40&&!CR[i])RG[i]=1;}
    var lab=new Int32Array(N),comps=[],st=[];for(i=0;i<N;i++){if(!RG[i]||lab[i])continue;var id=comps.length+1,px=[];lab[i]=id;st.push(i);while(st.length){var q=st.pop();px.push(q);var qx=q%W,qy=(q/W)|0;
        for(var d8=0;d8<8;d8++){var nx=qx+DX[d8],ny=qy+DY[d8];if(nx<0||ny<0||nx>=W||ny>=H)continue;var nj=ny*W+nx;if(RG[nj]&&!lab[nj]){lab[nj]=id;st.push(nj);}}}comps.push(px);}
    var minLen=res==='1m'?Math.max(12,15/m):4,expo=[];
    comps.forEach(function(px,ci){if(px.length<3)return;var mx=0,my=0;px.forEach(function(q){mx+=q%W;my+=(q/W)|0;});mx/=px.length;my/=px.length;var sxx=0,syy=0,sxy=0;px.forEach(function(q){var ddx=q%W-mx,ddy=((q/W)|0)-my;sxx+=ddx*ddx;syy+=ddy*ddy;sxy+=ddx*ddy;});
      var tr=sxx+syy,det=sxx*syy-sxy*sxy,l1=tr/2+Math.sqrt(Math.max(0,tr*tr/4-det)),l2=tr/2-Math.sqrt(Math.max(0,tr*tr/4-det)),ang=0.5*Math.atan2(2*sxy,sxx-syy),ux=Math.cos(ang),uy=Math.sin(ang),tmin=1e9,tmax=-1e9;
      px.forEach(function(q){var tt=(q%W-mx)*ux+(((q/W)|0)-my)*uy;if(tt<tmin)tmin=tt;if(tt>tmax)tmax=tt;});var len=tmax-tmin+1,elong=Math.sqrt(l1/Math.max(l2,0.05));if(len<minLen||elong<3)return;
      var strength=0,uc={},vh=0,best=null;px.forEach(function(q){strength+=-C[q];if(U[q])uc[U[q]]=(uc[U[q]]||0)+1;});strength=strength/px.length*len;
      var uMaj=+Object.keys(uc).sort(function(a,b){return uc[b]-uc[a];})[0]||0,onHost=!!hostU[uMaj];
      /* alignment with a mapped or inferred vein: vein pixels within 2 px and segment bearing within 20 degrees */
      var aligned=null;for(var pi=0;pi<px.length&&!aligned;pi+=2){var qx2=px[pi]%W,qy2=(px[pi]/W)|0;for(var ay=-2;ay<=2&&!aligned;ay++)for(var ax=-2;ax<=2;ax++){var yy2=qy2+ay,xx2=qx2+ax;if(yy2<0||xx2<0||yy2>=H||xx2>=W)continue;var vi2=VR[yy2*W+xx2];if(!vi2)continue;
        var v=vlist[vi2-1],bestd=1e9,bang=0;for(var s=1;s<v.cs.length;s++){var a2=g.toPx(v.cs[s-1]),b2=g.toPx(v.cs[s]),dd2=Math.hypot((a2[0]+b2[0])/2-xx2,(a2[1]+b2[1])/2-yy2);if(dd2<bestd){bestd=dd2;bang=Math.atan2(b2[1]-a2[1],b2[0]-a2[0]);}}
        var diff=Math.abs(((ang-bang)*180/Math.PI)%180);diff=Math.min(diff,180-diff);if(diff<=20){aligned={id:v.id,kind:v.p.kind,desc:v.p.desc||v.p.reef||'vein',diff:Math.round(diff)};break;}}}
      var p1=g.toLL(mx+ux*tmin,my+uy*tmin),p2=g.toLL(mx+ux*tmax,my+uy*tmax),brg=(90-ang*180/Math.PI+360)%180;
      expo.push({id:'ex-'+(ci+1),a:[r6(p1[0]),r6(p1[1])],b:[r6(p2[0]),r6(p2[1])],len_m:Math.round(len*m),w_m:Math.round(Math.max(2,1.2)*m),bearing:Math.round(brg),strength:strength,aligned:aligned,host:onHost?(units[uMaj-1]||{}).sym||null:null,
        unit:uMaj?(units[uMaj-1]||{}).sym||null:null,rank:strength*(1+(aligned?1:0)+(onHost?0.5:0)),px:px.length,c:g.toLL(mx,my).map(r6)});});
    expo.sort(function(a,b){return b.rank-a.rank;});var expoAll=expo.length;expo=expo.slice(0,40);expo.forEach(function(e,k){e.n=k+1;delete e.strength;});
    /* mapped veins: solid only where a LiDAR/terrain ridge coincides (>=30% of the trace within 2 px of ridge pixels) */
    var RGd=dilate(RG,W,H,2),vstat={};(P.veins&&P.veins.mapped||[]).forEach(function(v){var tot=0,hit=0;for(var s=1;s<v.cs.length;s++){var a3=g.toPx(v.cs[s-1]),b3=g.toPx(v.cs[s]),n3=Math.max(1,Math.ceil(Math.hypot(b3[0]-a3[0],b3[1]-a3[1])));
        for(var k3=0;k3<=n3;k3++){var x3=Math.round(a3[0]+(b3[0]-a3[0])*k3/n3),y3=Math.round(a3[1]+(b3[1]-a3[1])*k3/n3);if(x3<0||y3<0||x3>=W||y3>=H)continue;tot++;if(RGd[y3*W+x3])hit++;}}vstat[v.id]={frac:tot?hit/tot:0,ridge:tot>0&&hit/tot>=0.3};});
    function pxOf(c){var p=g.toPx(c);return [Math.round(p[0]),Math.round(p[1])];}
    function inG(p){return p[0]>=0&&p[1]>=0&&p[0]<W&&p[1]<H;}
    function ll(i2){return g.toLL(i2%W,(i2/W)|0).map(r6);}
    function nearExpo(c,km){var b=null;expo.forEach(function(e){var d=distKm(c,e.c);if(d<=km&&(!b||d<b.d))b={e:e,d:d};});return b;}
    function nearVeg(c,km){var b=null;(P.vanom||[]).forEach(function(a){var d=distKm(c,a.c);if(d<=km&&(!b||d<b.d))b={a:a,d:d};});return b;}
    function veinAt(i2){var v=VRd[i2];return v?vlist[v-1]:null;}
    function unitOf(sym){if(!sym)return 0;for(var k=0;k<units.length;k++)if(units[k].sym===sym)return k+1;return 0;}
    /* ---------- predicted erosion points for each hotspot cell ---------- */
    var Rw=Math.max(8,Math.round(700/m)),pts=P.hot.map(function(h){var cp=pxOf(h.c),sig=[],method,ptI=-1,support=0.5,uIdx=unitOf(h.sym),srcPx=[],srcNote;
      if(!inG(cp))return {id:h.id,c:h.c,method:'cell',why:'cell centre is outside the terrain grid',signals:[],support:null,offset_m:0};
      if(uIdx){for(var yy4=Math.max(0,cp[1]-Rw);yy4<=Math.min(H-1,cp[1]+Rw);yy4++)for(var xx4=Math.max(0,cp[0]-Rw);xx4<=Math.min(W-1,cp[0]+Rw);xx4++){var i4=yy4*W+xx4;if(U[i4]===uIdx)srcPx.push(i4);}}
      if(srcPx.length){srcNote='favourable lithology '+h.sym+(units[uIdx-1].dom?' ('+units[uIdx-1].dom.toLowerCase()+')':'');}
      else{if(h.ring){var CM=new Uint8Array(N);rasterPoly(CM,W,H,[h.ring],g.toPx,1);for(i=0;i<N;i++)if(CM[i])srcPx.push(i);}if(!srcPx.length)srcPx.push(cp[1]*W+cp[0]);
        srcNote=(P.geo?'unit '+(h.sym||'?')+' not mapped near the cell':'GSQ geology polygons '+(P.geoWhy||'not available'))+': the model cell is used as the source';}
      var placer=PLACER.test(h.material||'');
      if(placer){var hits={},exitAt={},maxSteps=Math.round(1500/m);srcPx.forEach(function(s){var c2=s,steps=0,left=-1;while(c2>=0&&steps<maxSteps){if(CR[c2])break;var nx2=down(c2,D,W);if(nx2<0)break;if(left<0&&uIdx&&U[nx2]!==uIdx)left=c2;c2=nx2;steps++;}
          if(c2>=0&&CR[c2]){hits[c2]=(hits[c2]||0)+1;if(left>=0)exitAt[c2]=left;}});
        var keys=Object.keys(hits);if(keys.length){keys.sort(function(a,b){return hits[b]-hits[a]||Acc[b]-Acc[a];});var entry=+keys[0];
          var path=[entry],c3=entry;for(var s3=0;s3<Math.round(400/m)&&c3>=0;s3++){c3=down(c3,D,W);if(c3<0)break;path.push(c3);}
          var bestS=0,bestK=0,bestWhy=[];for(var kk=1;kk<path.length-1;kk++){var a5=path[Math.max(0,kk-3)],b5=path[Math.min(path.length-1,kk+3)],c5=path[kk];
            var du=(Sm[a5]-Sm[c5])/(Math.max(1,kk-Math.max(0,kk-3))*m),dd=(Sm[c5]-Sm[b5])/(Math.max(1,Math.min(path.length-1,kk+3)-kk)*m),gU=Math.atan(Math.max(0,du))*180/Math.PI,gD=Math.atan(Math.max(0,dd))*180/Math.PI,brk=gU-gD;
            var din=D[path[kk-1]],dout=D[c5],turn=din>=0&&dout>=0?Math.min(Math.abs(din-dout),8-Math.abs(din-dout))*45:0,conf=Acc[c5]>=Acc[path[kk-1]]*1.3+5,sc=Math.max(0,brk)/3+(turn>=90?1:turn>=45?0.6:0)+(conf?0.8:0);
            if(sc>bestS){bestS=sc;bestK=kk;bestWhy=[];if(brk>=1.5)bestWhy.push('slope break: creek gradient '+deg(gU)+'° → '+deg(gD)+'°');if(turn>=45)bestWhy.push('inside of a bend (flow turns '+turn+'°)');if(conf)bestWhy.push('tributary joins (trap at the confluence)');}}
          var exitPx=exitAt[entry];sig.push(srcNote+' drains to '+(creekSrc==='gsq'?'a GSQ watercourse':'a DEM-derived creek')+(exitPx!=null?' (exits the unit '+Math.round(Math.hypot(exitPx%W-entry%W,((exitPx/W)|0)-((entry/W)|0))*m)+' m upslope)':''));
          if(bestS>=0.8){ptI=path[bestK];bestWhy.forEach(function(w){sig.push(w);});method='creek-trap';support+=Math.min(0.25,bestS*0.08);}else{ptI=entry;method='creek-entry';sig.push('point where the source drainage first meets the creek');}
          if(hits[entry]>=3)support+=0.05;}
        else placer=false;}
      if(!placer){var bestB=-1;srcPx.forEach(function(s){var sx=s%W,sy=(s/W)|0,up=0;for(var d9=0;d9<8;d9++){var nx9=sx+DX[d9],ny9=sy+DY[d9];if(nx9<0||ny9<0||nx9>=W||ny9>=H)continue;var nj9=ny9*W+nx9;if(Sm[nj9]>Sm[s]&&S[nj9]>up)up=S[nj9];}
          var edge=0;var dn=down(s,D,W);if(uIdx&&dn>=0&&U[dn]!==uIdx)edge=1;var b9=up-S[s]+edge*4;if(b9>bestB){bestB=b9;ptI=s;}});
        var upS=0,s0=ptI%W,t0b=(ptI/W)|0;for(var d10=0;d10<8;d10++){var nx10=s0+DX[d10],ny10=t0b+DY[d10];if(nx10<0||ny10<0||nx10>=W||ny10>=H)continue;var j10=ny10*W+nx10;if(Sm[j10]>Sm[ptI]&&S[j10]>upS)upS=S[j10];}
        method='slope-foot';sig.push(srcNote);sig.push('foot of slope below the outcrop: slope '+deg(upS)+'° → '+deg(S[ptI])+'° (material weathers out and collects here)');support+=Math.min(0.2,Math.max(0,upS-S[ptI])/60);
        var cc=ptI,dc=0;while(cc>=0&&dc<Math.round(150/m)&&!CR[cc]){cc=down(cc,D,W);dc++;}if(cc>=0&&CR[cc])sig.push('creek '+Math.round(dc*m)+' m downslope');}
      var c=ll(ptI),vh=null,c4=ptI;for(var s4=0;s4<Math.round(400/m)&&c4>=0;s4++){var v4=veinAt(c4);if(v4&&(S[c4]>=8||CR[c4])){vh=v4;break;}c4=down(c4,D,W);}
      if(!vh){var vv=veinAt(ptI);if(vv)vh=vv;}
      var vb=null;if(vh){vb={id:vh.id,kind:vh.p.kind,desc:vh.p.desc||vh.p.reef||'vein'};sig.push('vein boost: '+(vh.p.kind==='inferred'?'inferred trace on the '+(vh.p.reef||'reef'):'mapped '+String(vb.desc).toLowerCase())+' crosses '+(CR[c4]?'the creek':'the slope')+' here');support+=0.08;}
      var ne=nearExpo(c,0.15);if(ne){sig.push('probable exposure ridge (terrain shape only, not confirmed quartz) '+Math.round(ne.d*1000)+' m away');support+=0.03;}
      var nv=nearVeg(c,0.3);if(nv){sig.push('minor: canopy stress anomaly '+Math.round(nv.d*1000)+' m away (biogeochemical indicator, weak)');support+=0.01;}
      return {id:h.id,c:c,method:method,signals:sig,support:Math.round(Math.min(0.95,support)*100)/100,offset_m:Math.round(distKm(c,h.c)*1000),zone_m:Math.round(Math.max(25,1.5*m)),vein:vb,expo:ne?ne.e.id:null,veg:nv?nv.a.id:null,
        elev:Math.round(E[ptI]),slope:deg(S[ptI]),creek:!!CR[ptI]};});
    /* ---------- predicted fossil outcrop points from fossil-bearing units ---------- */
    var fosPred=[];if(units.length){var recU={};(P.fos||[]).forEach(function(L){var p=pxOf(L.c);if(inG(p)){var u=U[p[1]*W+p[0]];if(u){recU[u]=recU[u]||{n:0,cats:{}};recU[u].n+=L.recs.length;L.recs.forEach(function(r){recU[u].cats[r.cat]=(recU[u].cats[r.cat]||0)+1;});}}});
      units.forEach(function(u,ix){var ui=ix+1,lith=FOSSIL_LITH.test((u.lith||'')+' '+(u.name||'')),nr=recU[ui]?recU[ui].n:0;if(!lith&&!nr)return;var cand=[];
        for(i=0;i<N;i+=1){if(U[i]!==ui)continue;var sc2=(CR[i]&&S[i]>=6?0.5:0)+(S[i]>=15?S[i]/40:0);if(sc2>0.45)cand.push([i,sc2]);}
        cand.sort(function(a,b){return b[1]-a[1];});var chosen=[];for(var k5=0;k5<cand.length&&chosen.length<2;k5++){var cc5=ll(cand[k5][0]);if(chosen.some(function(o){return distKm(o.c,cc5)<0.5;}))continue;
          if((P.fos||[]).some(function(L){return distKm(L.c,cc5)<0.15;}))continue;chosen.push({c:cc5,q:Math.min(1,cand[k5][1]),i:cand[k5][0]});}
        var cats=recU[ui]?recU[ui].cats:null,cat=cats?Object.keys(cats).sort(function(a,b){return cats[b]-cats[a];})[0]:fossilCatFromLith(u.lith+' '+u.name);
        chosen.forEach(function(o,k6){var score=Math.round((0.35*(lith?1:0)+0.45*Math.min(1,nr/5)+0.2*o.q)*100)/100,s5=[];
          if(nr)s5.push(nr+' recorded fossil record'+(nr===1?'':'s')+' in this unit inside the area');if(lith)s5.push('GSQ unit description mentions '+(((u.lith||'')+' '+(u.name||'')).match(FOSSIL_LITH)||[''])[0].toLowerCase());
          s5.push(CR[o.i]?'creek cuts the unit here (bank exposure), slope '+deg(S[o.i])+'°':'steep exposure of the unit, slope '+deg(S[o.i])+'°');
          fosPred.push({id:'fp-'+u.sym+'-'+(k6+1),c:o.c,kind:'predicted',cat:cat,unit:u.sym,uname:u.name,score:score,signals:s5,zone_m:Math.round(Math.max(30,2*m))});});});}
    var rep={ok:true,res:res,label:label,why:why,z:g.z,mpp:Math.round(m*10)/10,grid:[W,H],tiles:g.tiles,creekSrc:creekSrc,creekWhy:P.creekWhy||null,geo:!!units.length,geoWhy:P.geoWhy||null,
      pts:pts,fos:fosPred,expo:expo,expoAll:expoAll,vstat:vstat,ms:Date.now()-t0,intensity:{available:false,why:'The gridded DEMs used here (AWS Terrarium, the GF_DEM_1M hook) carry elevation only; LiDAR intensity lives in ELVIS LAZ point-cloud downloads, which this app does not read yet.',hook:'GF_LIDAR_INTENSITY'}};
    return rep;});}

/* ---------- Vegetation stress (biogeochemical indicator), on-device from DEA Sentinel-2 ARD COGs (online, only when a search asks) ---------- */
var STAC='https://explorer.dea.ga.gov.au/stac/search',S3='https://dea-public-data.s3.ap-southeast-2.amazonaws.com/',VEG_MAX_KM2=150,VRES=0.0002;
function rng(u,a,b){return fetch(u,{headers:{Range:'bytes='+a+'-'+b}}).then(function(r){if(!(r.status===206||r.status===200))throw new Error('COG HTTP '+r.status);return r.arrayBuffer();});}
function inflate(buf){var ds=new DecompressionStream('deflate');var w=ds.writable.getWriter();w.write(new Uint8Array(buf));w.close();return new Response(ds.readable).arrayBuffer();}
/* minimal classic-TIFF COG reader: tiled, single band, deflate, int16/uint8 (what DEA ARD publishes) */
function cogOpen(u){return rng(u,0,65535).then(function(b){var dv=new DataView(b),le=dv.getUint16(0)===0x4949,u16=function(o){return dv.getUint16(o,le);},u32=function(o){return dv.getUint32(o,le);};
  if(u16(2)!==42)throw new Error('not a classic TIFF');var off=u32(4),n=u16(off),tags={};
  for(var i=0;i<n;i++){var e=off+2+i*12,tag=u16(e),typ=u16(e+2),cnt=u32(e+4),sz=[0,1,1,2,4,8,1,1,2,4,8,4,8][typ]||1,vo=cnt*sz<=4?e+8:u32(e+8);tags[tag]={typ:typ,cnt:cnt,vo:vo,inline:cnt*sz<=4};}
  function val(t){var x=tags[t];if(!x)return null;return x.typ===3?u16(x.vo):u32(x.vo);}
  function arr(t){var x=tags[t];if(!x)return Promise.resolve(null);var sz=x.typ===3?2:x.typ===16?8:4,len=x.cnt*sz;
    var p=x.vo+len<=b.byteLength?Promise.resolve(b.slice(x.vo,x.vo+len)):rng(u,x.vo,x.vo+len-1);
    return p.then(function(ab){var d=new DataView(ab),o=[];for(var k=0;k<x.cnt;k++)o.push(x.typ===3?d.getUint16(k*2,le):x.typ===16?Number(d.getBigUint64(k*8,le)):x.typ===12?d.getFloat64(k*8,le):d.getUint32(k*4,le));return o;});}
  function dbl(t){var x=tags[t];if(!x)return Promise.resolve(null);var len=x.cnt*8,p=x.vo+len<=b.byteLength?Promise.resolve(b.slice(x.vo,x.vo+len)):rng(u,x.vo,x.vo+len-1);return p.then(function(ab){var d=new DataView(ab),o=[];for(var k=0;k<x.cnt;k++)o.push(d.getFloat64(k*8,le));return o;});}
  return Promise.all([arr(324),arr(325),dbl(33550),dbl(33922)]).then(function(a){var bits=val(258)||16,sf=val(339)||1;
    return {u:u,W:val(256),H:val(257),tw:val(322),th:val(323),comp:val(259),pred:val(317)||1,bits:bits,signed:sf===2,offs:a[0],cnts:a[1],scale:a[2],tie:a[3],le:le};});});}
function cogTile(c,tx,ty){var nx=Math.ceil(c.W/c.tw),k=ty*nx+tx,o=c.offs[k],n=c.cnts[k];if(!n)return Promise.resolve(null);
  return rng(c.u,o,o+n-1).then(function(b){return c.comp===8||c.comp===32946?inflate(b):b;}).then(function(ab){var d=new DataView(ab),N=c.tw*c.th,out=new Float32Array(N);
    if(c.bits===16){for(var i=0;i<N;i++)out[i]=c.signed?d.getInt16(i*2,c.le):d.getUint16(i*2,c.le);if(c.pred===2)for(var y=0;y<c.th;y++)for(var x=1;x<c.tw;x++){var j=y*c.tw+x;out[j]=c.signed?((out[j]+out[j-1]+32768)&65535)-32768:(out[j]+out[j-1])&65535;}}
    else{for(var i2=0;i2<N;i2++)out[i2]=d.getUint8(i2);if(c.pred===2)for(var y2=0;y2<c.th;y2++)for(var x2=1;x2<c.tw;x2++){var j2=y2*c.tw+x2;out[j2]=(out[j2]+out[j2-1])&255;}}return out;});}
/* WGS84 -> UTM (Krüger series), zone and south from the item's EPSG:327zz */
function utm(lon,lat,zone){var a=6378137,f=1/298.257223563,k0=0.9996,e2=f*(2-f),ep2=e2/(1-e2),l0=((zone-1)*6-180+3)*Math.PI/180,p=lat*Math.PI/180,l=lon*Math.PI/180,
  N=a/Math.sqrt(1-e2*Math.sin(p)*Math.sin(p)),T=Math.tan(p)*Math.tan(p),C=ep2*Math.cos(p)*Math.cos(p),A=Math.cos(p)*(l-l0),
  M=a*((1-e2/4-3*e2*e2/64-5*e2*e2*e2/256)*p-(3*e2/8+3*e2*e2/32+45*e2*e2*e2/1024)*Math.sin(2*p)+(15*e2*e2/256+45*e2*e2*e2/1024)*Math.sin(4*p)-(35*e2*e2*e2/3072)*Math.sin(6*p));
  var x=k0*N*(A+(1-T+C)*A*A*A/6+(5-18*T+T*T+72*C-58*ep2)*Math.pow(A,5)/120)+500000,y=k0*(M+N*Math.tan(p)*(A*A/2+(5-T+9*C+4*C*C)*Math.pow(A,4)/24+(61-58*T+T*T+600*C-330*ep2)*Math.pow(A,6)/720));
  return [x,lat<0?y+10000000:y];}
function sampleCog(c,zone,bb,W,H,cache){var out=new Float32Array(W*H).fill(NaN),px=c.scale[0],py=c.scale[1],X0=c.tie[3],Y0=c.tie[4],need={},idx=new Int32Array(W*H).fill(-1),tk=[];
  for(var y=0;y<H;y++)for(var x=0;x<W;x++){var ll=[bb[0]+(x+0.5)*VRES,bb[3]-(y+0.5)*VRES],q=utm(ll[0],ll[1],zone),col=Math.floor((q[0]-X0)/px),row=Math.floor((Y0-q[1])/py);
    if(col<0||row<0||col>=c.W||row>=c.H)continue;var tx=Math.floor(col/c.tw),ty=Math.floor(row/c.th),key=tx+'/'+ty;if(!(key in need)){need[key]=tk.length;tk.push([tx,ty]);}idx[y*W+x]=need[key]*1e7+(row%c.th)*c.tw+(col%c.tw);}
  if(tk.length>64)return Promise.reject(new Error('area needs too many image tiles ('+tk.length+')'));
  return Promise.all(tk.map(function(t){var k=c.u+'#'+t[0]+'/'+t[1];if(cache[k])return cache[k];return (cache[k]=cogTile(c,t[0],t[1]));})).then(function(T){
    for(var i=0;i<W*H;i++){var v=idx[i];if(v<0)continue;var t=T[Math.floor(v/1e7)];if(!t)continue;out[i]=t[v%1e7];}return out;});}
function zLocal(xa,valid,unit,W,H,r){var z=new Float32Array(W*H).fill(NaN),us={};for(var i=0;i<W*H;i++)if(valid[i])us[unit[i]]=1;
  Object.keys(us).forEach(function(uk){var u=+uk,n=new Float64Array((W+1)*(H+1)),s=new Float64Array((W+1)*(H+1)),s2=new Float64Array((W+1)*(H+1));
    for(var y=0;y<H;y++)for(var x=0;x<W;x++){var i2=y*W+x,m=valid[i2]&&unit[i2]===u?1:0,v=m?xa[i2]:0;var o=(y+1)*(W+1)+(x+1);n[o]=m+n[o-1]+n[o-W-1]-n[o-W-2];s[o]=v+s[o-1]+s[o-W-1]-s[o-W-2];s2[o]=v*v+s2[o-1]+s2[o-W-1]-s2[o-W-2];}
    function B(a,x0,y0,x1,y1){return a[y1*(W+1)+x1]-a[y0*(W+1)+x1]-a[y1*(W+1)+x0]+a[y0*(W+1)+x0];}
    for(var y3=0;y3<H;y3++)for(var x3=0;x3<W;x3++){var i3=y3*W+x3;if(!(valid[i3]&&unit[i3]===u))continue;var x0=Math.max(0,x3-r),y0=Math.max(0,y3-r),x1=Math.min(W,x3+r+1),y1=Math.min(H,y3+r+1),nn=B(n,x0,y0,x1,y1);if(nn<25)continue;
      var mu=B(s,x0,y0,x1,y1)/nn,sd=Math.sqrt(Math.max(B(s2,x0,y0,x1,y1)/nn-mu*mu,1e-6));z[i3]=(xa[i3]-mu)/Math.max(sd,0.02);}});return z;}
function arcGeo(path,bb,where,fields){var p=new URLSearchParams({f:'geojson',where:where,geometry:bb.join(','),geometryType:'esriGeometryEnvelope',inSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:fields,returnGeometry:'true',outSR:'4326',maxAllowableOffset:'0.0002',resultRecordCount:'2000'});
  return fetch('https://spatial-gis.information.qld.gov.au/arcgis/rest/services/'+path+'/query',{method:'POST',body:p}).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(j){return j.features||[];});}
/* 20261227a NSW live masks from the bundled NSW baseline mask tiles (R = last burnt year-1900 from NPWS fire history + FESM, G = 0 no clearing series, B = 255 woody SVTM).
   Coverage = inside an NSW tile and inside the Tenterfield LGA (stats tile count > 0 or a non-zero mask); pixels outside are 'no NSW mask' and never compared. Loaded only on search. */
function nswLiveMasks(bb,W,H,d){return loadX().then(function(){var B=X&&X.vbase;if(!B)throw new Error('NSW masks need the baseline manifest');var N=W*H,WO=new Uint8Array(N),BU=new Uint8Array(N),cov=new Uint8Array(N),yr=+d.slice(0,4),S=vbSeason(d).S,nt=0;
  var ts=B.tiles.filter(function(t){return /^(n_|nswtent_)/.test(t.id)&&t.bbox[0]<bb[2]&&t.bbox[2]>bb[0]&&t.bbox[1]<bb[3]&&t.bbox[3]>bb[1];}).sort(function(a,b){return (a.tier==='10m'?0:1)-(b.tier==='10m'?0:1);});
  return ts.reduce(function(p,t){return p.then(function(){var dir=t.tier==='10m'?'10m':'90m';return Promise.all([vbTile(dir+'/masks/'+t.id+'.png'),vbTile(dir+'/s2_ndvi/'+S+'/'+t.id+'.png')]).then(function(r){var m=r[0],st=r[1];if(!m)return;nt++;var b=t.bbox;
    for(var y=0;y<H;y++){var la=bb[3]-(y+0.5)*VRES;if(!(la>b[1]&&la<=b[3]))continue;for(var x=0;x<W;x++){var i=y*W+x;if(cov[i])continue;var lo=bb[0]+(x+0.5)*VRES;if(!(lo>=b[0]&&lo<b[2]))continue;
      var px=Math.min(m.h-1,Math.floor((b[3]-la)/(b[3]-b[1])*m.h))*m.w+Math.min(m.w-1,Math.floor((lo-b[0])/(b[2]-b[0])*m.w)),q=px*m.ch,R=m.d[q],Bl=m.ch>=3?m.d[q+2]:0,inL=R||Bl||(st&&st.ch===4&&st.d[px*4+3]>0);
      if(!inL)continue;cov[i]=1;if(Bl)WO[i]=1;if(R&&R+1900>=yr-1)BU[i]=1;}}});});},Promise.resolve()).then(function(){return {WO:WO,BU:BU,cov:cov,tiles:nt};});});}
/* P = {A, geo:[{g,sym}]|null}. Returns anomalies like the precomputed ones, labelled with the scene date and the masks applied. */
function vegLive(P){var A=P.A,bb=A.bb;if(A.km2>VEG_MAX_KM2)return Promise.resolve({ok:false,why:'area is '+Math.round(A.km2)+' km², over the '+VEG_MAX_KM2+' km² limit for computing vegetation stress on the phone'});
  /* 20261227a: NSW areas (Tenterfield / NSW centroid) use the NSW masks (SVTM woody, NPWS fire history + FESM, no clearing series) instead of the QLD SLATS queries */
  var LIVE_NSW=P.nsw===true||P.area==='tenterfield'||vbNSW({},[(bb[0]+bb[2])/2,(bb[1]+bb[3])/2]);
  var t1=new Date(),t0=new Date(t1.getTime()-90*864e5),W=Math.ceil((bb[2]-bb[0])/VRES),H=Math.ceil((bb[3]-bb[1])/VRES);
  var q=STAC+'?collections=ga_s2am_ard_3,ga_s2bm_ard_3,ga_s2cm_ard_3&bbox='+bb.join(',')+'&datetime='+t0.toISOString().slice(0,10)+'/'+t1.toISOString().slice(0,10)+'&limit=100';
  return fetch(q).then(function(r){if(!r.ok)throw new Error('STAC HTTP '+r.status);return r.json();}).then(function(j){var by={};(j.features||[]).forEach(function(f){var d=f.properties.datetime.slice(0,10);(by[d]=by[d]||[]).push(f);});
    var ds=Object.keys(by).sort(function(a,b){var ma=by[a].reduce(function(s,f){return s+(f.properties['fmask:clear']||0);},0)/by[a].length,mb=by[b].reduce(function(s,f){return s+(f.properties['fmask:clear']||0);},0)/by[b].length;return mb-ma;});
    if(!ds.length)return {ok:false,why:'no Sentinel-2 scene over this area in the last 90 days'};var d=ds[0],items=by[d],cache={};
    function band(asset){var acc=new Float32Array(W*H).fill(NaN);return items.reduce(function(p,f){return p.then(function(){var a=f.assets[asset];if(!a)return;var zone=+String(f.properties['proj:code']||f.properties['proj:epsg']).slice(-2);
        return cogOpen(a.href.replace('s3://dea-public-data/',S3)).then(function(c){return sampleCog(c,zone,bb,W,H,cache);}).then(function(v){for(var i=0;i<W*H;i++)if(isNaN(acc[i])&&!isNaN(v[i])&&v[i]!==-999)acc[i]=v[i];});});},Promise.resolve()).then(function(){return acc;});}
    return Promise.all([band('nbart_red'),band('nbart_nir_1'),band('nbart_red_edge_1'),band('nbart_nir_2'),band('oa_fmask'),
        LIVE_NSW?nswLiveMasks(bb,W,H,d):arcGeo('Environment/SLATS/MapServer/256',bb,'woody_extent_2024=1','objectid'),LIVE_NSW?null:arcGeo('Environment/SLATS/MapServer/257',bb,"lower(broadgroup) like '%clearing%'",'broadgroup')]).then(function(a){
      var b4=a[0],b8=a[1],b5=a[2],b8a=a[3],fm=a[4],N=W*H,WO=new Uint8Array(N),CL=new Uint8Array(N),U=new Int16Array(N),toPx=function(c){return [(c[0]-bb[0])/VRES-0.5,(bb[3]-c[1])/VRES-0.5];};
      var NM=LIVE_NSW?a[5]:null;if(NM)WO=NM.WO;else a[5].forEach(function(f){var g=f.geometry;if(!g)return;(g.type==='Polygon'?[g.coordinates]:g.coordinates).forEach(function(pl){rasterPoly(WO,W,H,pl,toPx,1);});});
      if(!NM)a[6].forEach(function(f){var g=f.geometry;if(!g)return;(g.type==='Polygon'?[g.coordinates]:g.coordinates).forEach(function(pl){rasterPoly(CL,W,H,pl,toPx,1);});});
      var syms=[];(P.geo||[]).forEach(function(u,ix){syms.push(u.sym);var g=u.g;(g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[]).forEach(function(pl){rasterPoly(U,W,H,pl,toPx,ix+1);});});
      var ndvi=new Float32Array(N),ndre=new Float32Array(N),valid=new Uint8Array(N),cnt={cloud:0,water:0,nonwoody:0,cleared:0,nodata:0,valid:0,burnt:0,nomask:0};
      for(var i=0;i<N;i++){ndvi[i]=(b8[i]-b4[i])/(b8[i]+b4[i]+1e-6);ndre[i]=(b8a[i]-b5[i])/(b8a[i]+b5[i]+1e-6);
        if(isNaN(b4[i])||isNaN(b8[i])||isNaN(b5[i])||isNaN(b8a[i])||fm[i]===0||isNaN(fm[i]))cnt.nodata++;else if(fm[i]===2||fm[i]===3||fm[i]===4)cnt.cloud++;else if(fm[i]===5||ndvi[i]<0)cnt.water++;else if(CL[i])cnt.cleared++;else if(NM&&!NM.cov[i])cnt.nomask++;else if(NM&&NM.BU[i])cnt.burnt++;else if(!WO[i])cnt.nonwoody++;else{valid[i]=1;cnt.valid++;}}
      var zr=zLocal(ndre,valid,U,W,H,25),zv=zLocal(ndvi,valid,U,W,H,25),an=new Uint8Array(N);for(i=0;i<N;i++)if(valid[i]&&zr[i]<=-2&&zv[i]<=-1.5)an[i]=1;
      var lab=new Int32Array(N),out=[],st=[];for(i=0;i<N;i++){if(!an[i]||lab[i])continue;var id=out.length+1,px=[];lab[i]=id;st.push(i);while(st.length){var c=st.pop();px.push(c);var cx=c%W,cy=(c/W)|0;for(var d8=0;d8<8;d8++){var nx=cx+DX[d8],ny=cy+DY[d8];if(nx<0||ny<0||nx>=W||ny>=H)continue;var nj=ny*W+nx;if(an[nj]&&!lab[nj]){lab[nj]=id;st.push(nj);}}}
        if(px.length<6){out.push(null);continue;}var sx=0,sy=0,zm=0,zmin=0,nv=0,nr=0,zvv=0,x0=1e9,y0=1e9,x1=-1,y1=-1,uc={};px.forEach(function(p){var x=p%W,y=(p/W)|0;sx+=x;sy+=y;zm+=zr[p];if(zr[p]<zmin)zmin=zr[p];nv+=ndvi[p];nr+=ndre[p];zvv+=zv[p];x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);uc[U[p]]=(uc[U[p]]||0)+1;});
        var n=px.length,u=+Object.keys(uc).sort(function(a,b){return uc[b]-uc[a];})[0];
        out.push({id:'vsl-'+id,c:[r6(bb[0]+(sx/n+0.5)*VRES),r6(bb[3]-(sy/n+0.5)*VRES)],p:{id:'vsl-'+id,px:n,ha:Math.round(n*0.04*Math.cos((bb[1]+bb[3])/2*Math.PI/180)*100)/100,zmin:Math.round(zmin*100)/100,zmean:Math.round(zm/n*100)/100,zndvi:Math.round(zvv/n*100)/100,
          ndvi:Math.round(nv/n*1000)/1000,ndre:Math.round(nr/n*1000)/1000,unit:u?syms[u-1]:null,bb:[r6(bb[0]+x0*VRES),r6(bb[3]-(y1+1)*VRES),r6(bb[0]+(x1+1)*VRES),r6(bb[3]-y0*VRES)],scene:d,cmp:'neighbour',live:1}});}
      out=out.filter(Boolean).filter(function(o){return inArea(o.c,A);}).sort(function(a,b){return a.p.zmin-b.p.zmin;});
      var nbB=new Uint8Array(N),rbB=new Uint8Array(N),clsB=new Uint8Array(N),inB=new Uint8Array(N),q8=function(v){return Math.max(1,Math.min(255,Math.round(v*127+128)));};
      for(i=0;i<N;i++){inB[i]=1;if(valid[i]){clsB[i]=255;nbB[i]=q8(ndvi[i]);rbB[i]=q8(ndre[i]);}}
      return loadX().then(function(){return vbCompare({bb:[bb[0],bb[3]-H*VRES,bb[0]+W*VRES,bb[3]],W:W,H:H,res:VRES,nb:nbB,rb:rbB,cls:clsB,inA:inB,scene:d});}).catch(function(e){return {ok:false,why:String(e&&e.message||e)};}).then(function(BR){
        var base=null,anom=out;if(BR&&BR.ok){var bz=BR.zones.filter(function(z){return inArea(z.c,A);});bz.forEach(function(z){z.p.explain=vbExplain(z.p,z.c);});
          var keep=out.filter(function(o){var x=Math.floor((o.c[0]-bb[0])/VRES),y=Math.floor((bb[3]-o.c[1])/VRES);return !(x>=0&&y>=0&&x<W&&y<H&&BR.tier[y*W+x]>0);});keep.forEach(function(o){o.p.cmp='neighbour';});
          anom=bz.concat(keep);if(LIVE_NSW)anom.forEach(function(o){o.p.state='NSW';});base={ok:true,season:BR.season,prevBits:BR.prevBits,counts:BR.counts,masked:BR.masked,keepNeighbour:keep.map(function(o){return o.id;}),baselineEnd:X.vbase&&X.vbase.date_range&&X.vbase.date_range.baseline_end};}
        else base={ok:false,why:BR&&BR.why||'baseline not available'};
      if(LIVE_NSW)out.forEach(function(o){o.p.state='NSW';});
      return {ok:true,scene:d,base:base,items:items.map(function(f){return f.id;}),grid:[W,H],counts:cnt,anom:out,region:LIVE_NSW?'NSW':'QLD',
        masks:LIVE_NSW?{woody:'nsw_svtm',fire:['nsw_firehist','nsw_fesm'],clearing:null,tiles:NM?NM.tiles:0,label:'NSW masks: woody canopy from the NSW State Vegetation Type Map (SVTM), fire from NPWS fire history + FESM, no NSW clearing series (clearing not masked)'}:{woody:'slats_woody',fire:null,clearing:'slats_clearing',label:'QLD masks: SLATS 2024 woody extent and SLATS clearing'},
        burnt:LIVE_NSW?'NSW masks applied: woody canopy from the NSW State Vegetation Type Map (SVTM); burnt ground masked from NPWS fire history + FESM (fire in the scene year or the year before); no NSW clearing series, so clearing is not masked':'burnt ground not masked on the phone (dNBR needs a second scene; it is applied only in the precomputed focus areas)',
        geology:syms.length?'compared within the same GSQ geology unit':LIVE_NSW?'GSQ geology stops at the border: canopy compared across all units':'GSQ geology not available: canopy compared across all units',cmp:base&&base.ok?'baseline comparison where the baseline covers; neighbour-only comparison (labelled) elsewhere':'neighbour-only comparison (no multi-year baseline for this area)',anom:anom};});});});}
/* baseline hook (20261216d): data/vegstress/manifest.json 'baseline' -> X.vbase (loaded on search); vbCompare/vegBase below do the README per-pixel comparison. */

/* vegMask: read the bundled index tile (RGBA: R=NDVI, G=NDRE, B=z, A=class) inside the searched box and count the mask classes, so the panel can say what was masked */
function vegMask(P){var A=P.A,out={valid:0,cloud:0,water:0,nonwoody:0,cleared:0,burnt:0,nodata:0,tiles:[]},K={255:'valid',10:'cloud',20:'water',30:'nonwoody',40:'cleared',50:'burnt',0:'nodata'};
  return Promise.all((P.areas||[]).map(function(a){return fetch(a.png+'?v='+V).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.blob();}).then(createImageBitmap).then(function(bm){
      var W=bm.width,H=bm.height,x0=Math.max(0,Math.floor((A.bb[0]-a.bb[0])/(a.bb[2]-a.bb[0])*W)),x1=Math.min(W,Math.ceil((A.bb[2]-a.bb[0])/(a.bb[2]-a.bb[0])*W)),y0=Math.max(0,Math.floor((a.bb[3]-A.bb[3])/(a.bb[3]-a.bb[1])*H)),y1=Math.min(H,Math.ceil((a.bb[3]-A.bb[1])/(a.bb[3]-a.bb[1])*H));
      if(x1<=x0||y1<=y0)return;var cv=new OffscreenCanvas(x1-x0,y1-y0),cx=cv.getContext('2d',{willReadFrequently:true});cx.drawImage(bm,x0,y0,x1-x0,y1-y0,0,0,x1-x0,y1-y0);
      var d=cx.getImageData(0,0,x1-x0,y1-y0).data,n=0;for(var i=3;i<d.length;i+=4*2){var k=K[d[i]];if(k){out[k]++;n++;}}out.tiles.push({key:a.key,px:n});}).catch(function(e){out.err=(out.err?out.err+'; ':'')+a.key+': '+(e&&e.message||e);});})).then(function(){
    var t=out.valid+out.cloud+out.water+out.nonwoody+out.cleared+out.burnt;out.total=t;out.frac={};['valid','cloud','water','nonwoody','cleared','burnt'].forEach(function(k){out.frac[k]=t?Math.round(1000*out[k]/t)/10:0;});return out;});}
/* ---------- 20261216d vegetation-stress BASELINE (data/vegstress/baseline, README per-pixel logic; mirrors scripts/build_vegbase.py) ----------
   Per pixel of the current scene: valid canopy only (scene's own cloud/water/non-woody/cleared/burnt masks); skip fire scars in the scene year or the year before and
   SLATS clearing ending in/after the tier's baseline start (mask tile); tier 10 m corridor S2 (>=4 scenes) > 90 m S2 (>=5 years) > 90 m Landsat (>=5 years, NDVI only);
   anomaly = NDVI below the seasonal p10 (compared as bytes: both use value=(byte-128)/127); strong = S2 tier and NDRE below its p10 too;
   chronic = anomaly and >=2 of the previous 4 season flag bits; transient = <=1. Tiles load only here (on search), are cached by the service worker, never polled.
   PNGs are decoded in JS (DecompressionStream) because the stats tiles keep a count in alpha, and a canvas would premultiply and corrupt R/G/B. */
var VB_SEAS=['DJF','MAM','JJA','SON'],VB_MIN10=6,VB_MIN90=20,VB_T=null,VB_CACHE=new Map(),VB_MAXC=24,VB_STAT={fetched:0,bytes:0};
var VB_TIERS=[{nm:'10m',dir:'10m',sp:'10m/s2_ndvi',rp:'10m/s2_ndre',fp:'10m/s2_ndvi',mn:4,start:2024,src:'Sentinel-2 10 m',unit:'scenes'},
  {nm:'90m_s2',dir:'90m',sp:'90m/s2_ndvi',rp:'90m/s2_ndre',fp:'90m/s2_ndvi',mn:5,start:2015,src:'Sentinel-2 90 m',unit:'years'},
  {nm:'90m_ls',dir:'90m',sp:'90m/ls_ndvi',rp:null,fp:'90m/ls_ndvi',mn:5,start:1987,src:'Landsat 90 m',unit:'years'}];
function vbSeason(d){var y=+d.slice(0,4),m=+d.slice(5,7),si=(m===12||m<=2)?0:m<=5?1:m<=8?2:3;if(m===12)y++;return {y:y,si:si,S:VB_SEAS[si],cur:(y-2024)*4+si};}
function pngDecode(buf){var u=new Uint8Array(buf),dv=new DataView(buf),p=8,w=0,h=0,ct=0,bd=0,il=0,idat=[];
  while(p<u.length){var len=dv.getUint32(p),ty=String.fromCharCode(u[p+4],u[p+5],u[p+6],u[p+7]);if(ty==='IHDR'){w=dv.getUint32(p+8);h=dv.getUint32(p+12);bd=u[p+16];ct=u[p+17];il=u[p+20];}else if(ty==='IDAT')idat.push(u.subarray(p+8,p+8+len));else if(ty==='IEND')break;p+=12+len;}
  if(bd!==8||il||[0,2,4,6].indexOf(ct)<0)return Promise.reject(new Error('unsupported PNG (bit depth '+bd+', type '+ct+')'));var ch={0:1,2:3,4:2,6:4}[ct];
  var ds=new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Response(ds).arrayBuffer().then(function(ab){var raw=new Uint8Array(ab),st=w*ch,out=new Uint8Array(w*h*ch),pr=new Uint8Array(st);
    for(var y=0;y<h;y++){var f=raw[y*(st+1)],o=y*st,ri=y*(st+1)+1;for(var x=0;x<st;x++){var a=x>=ch?out[o+x-ch]:0,b=y?pr[x]:0,c=(x>=ch&&y)?pr[x-ch]:0,r=raw[ri+x],v;
        if(f===0)v=r;else if(f===1)v=r+a;else if(f===2)v=r+b;else if(f===3)v=r+((a+b)>>1);else{var pp=a+b-c,pa=Math.abs(pp-a),pb=Math.abs(pp-b),pc=Math.abs(pp-c);v=r+((pa<=pb&&pa<=pc)?a:(pb<=pc)?b:c);}out[o+x]=v&255;}
      pr=out.subarray(o,o+st);}
    return {w:w,h:h,ch:ch,d:out};});}
function vbTile(path){if(VB_CACHE.has(path)){var t=VB_CACHE.get(path);VB_CACHE.delete(path);VB_CACHE.set(path,t);return t;}
  var pr=fetch('data/vegstress/baseline/tiles/'+path+'?v='+V).then(function(r){if(r.status===404)return null;if(!r.ok)throw new Error(path+' HTTP '+r.status);return r.arrayBuffer().then(function(b){VB_STAT.fetched++;VB_STAT.bytes+=b.byteLength;return pngDecode(b);});});
  VB_CACHE.set(path,pr);while(VB_CACHE.size>VB_MAXC)VB_CACHE.delete(VB_CACHE.keys().next().value);pr.catch(function(){VB_CACHE.delete(path);});return pr;}
/* G = {bb:[w,s,e,n] of the grid, W,H,res, nb:Uint8 NDVI bytes, rb:Uint8 NDRE bytes, cls:Uint8 class (255 valid), inA:Uint8 (1 inside the searched area), scene} */
function vbCompare(Gd){var B=X&&X.vbase;if(!B)return Promise.resolve({ok:false,why:'no baseline manifest'});var s=vbSeason(Gd.scene),prev=[];for(var b0=s.cur-4;b0<s.cur;b0++)if(b0>=0&&b0<=11)prev.push(b0);
  var W=Gd.W,H=Gd.H,N=W*H,bb=Gd.bb,res=Gd.res,tier=new Uint8Array(N),p10=new Uint8Array(N),cnt=new Uint8Array(N),rp=new Uint8Array(N),fl=new Uint16Array(N),fire=new Uint16Array(N),clr=new Uint16Array(N);
  var og=Gd.org,lonOf=og?function(x){return og[0]+(og[2]+x+0.5)*res;}:function(x){return bb[0]+(x+0.5)*res;},latOf=og?function(y){return og[1]-(og[3]+y+0.5)*res;}:function(y){return bb[3]-(y+0.5)*res;};/* org: pixel centres from the full-area grid, so a crop never shifts a centre across a baseline pixel edge */
  var chain=Promise.resolve();
  VB_TIERS.forEach(function(T,ti0){var ti=ti0+1;B.tiles.filter(function(t){return t.tier===(T.dir==='10m'?'10m':'90m')&&t.bbox[0]<bb[2]&&t.bbox[2]>bb[0]&&t.bbox[1]<bb[3]&&t.bbox[3]>bb[1];}).forEach(function(t){
    chain=chain.then(function(){var b=t.bbox,tw=t.px[0],th=t.px[1],x0=Math.max(0,Math.floor((b[0]-bb[0])/res-1)),x1=Math.min(W,Math.ceil((b[2]-bb[0])/res+1)),y0=Math.max(0,Math.floor((bb[3]-b[3])/res-1)),y1=Math.min(H,Math.ceil((bb[3]-b[1])/res+1)),cand=[];
      for(var y=y0;y<y1;y++){var la=latOf(y);if(!(la>b[1]&&la<=b[3]))continue;for(var x=x0;x<x1;x++){var i=y*W+x;if(!Gd.inA[i]||Gd.cls[i]!==255||tier[i])continue;var lo=lonOf(x);if(lo>=b[0]&&lo<b[2])cand.push(i,Math.min(tw-1,Math.floor((lo-b[0])/(b[2]-b[0])*tw)),Math.min(th-1,Math.floor((b[3]-la)/(b[3]-b[1])*th)));}}
      if(!cand.length)return;return vbTile(T.sp+'/'+s.S+'/'+t.id+'.png').then(function(st){if(!st)return;var hit=[];
        for(var k=0;k<cand.length;k+=3){var o=(cand[k+2]*st.w+cand[k+1])*st.ch,g=st.d[o+1],a=st.d[o+3];if(g>0&&a>=T.mn){var i=cand[k];tier[i]=ti;p10[i]=g;cnt[i]=a;hit.push(cand[k],cand[k+1],cand[k+2]);}}
        if(!hit.length)return;return Promise.all([T.rp?vbTile(T.rp+'/'+s.S+'/'+t.id+'.png'):null,vbTile(T.fp+'/flags/'+t.id+'.png'),vbTile(T.dir+'/masks/'+t.id+'.png')]).then(function(a){
          for(var k=0;k<hit.length;k+=3){var i=hit[k],px=hit[k+2]*tw+hit[k+1],q;
            if(a[0]){q=px*a[0].ch;rp[i]=(a[0].d[q+1]>0&&a[0].d[q+3]>=T.mn)?a[0].d[q+1]:0;}
            if(a[1]){q=px*a[1].ch;fl[i]=a[1].d[q]|(a[1].d[q+1]<<8);}
            if(a[2]){q=px*a[2].ch;fire[i]=a[2].d[q]?a[2].d[q]+1900:0;clr[i]=a[2].d[q+1]?a[2].d[q+1]+1900:0;}}});});});});});
  return chain.then(function(){var c={valid:0,t10m:0,t90m_s2:0,t90m_ls:0,fallback:0,masked_burnt:0,masked_cleared:0,anom:0,chronic:0,transient:0,strong:0},by={burnt:{},cleared:{}},stt=new Uint8Array(N),kk=new Uint8Array(N),strong=new Uint8Array(N);
    for(var i=0;i<N;i++){if(!Gd.inA[i]||Gd.cls[i]!==255)continue;c.valid++;var ti=tier[i];if(!ti){c.fallback++;continue;}c['t'+VB_TIERS[ti-1].nm]++;
      if(fire[i]&&fire[i]>=s.y-1){c.masked_burnt++;by.burnt[fire[i]]=(by.burnt[fire[i]]||0)+1;continue;}
      if(clr[i]&&clr[i]>=VB_TIERS[ti-1].start){c.masked_cleared++;by.cleared[clr[i]]=(by.cleared[clr[i]]||0)+1;continue;}
      if(Gd.nb[i]<p10[i]){c.anom++;var k=0;for(var j=0;j<prev.length;j++)k+=(fl[i]>>prev[j])&1;kk[i]=k;stt[i]=k>=2?2:1;if(k>=2)c.chronic++;else c.transient++;
        if(ti<3&&rp[i]>0&&Gd.rb[i]<rp[i]){strong[i]=1;c.strong++;}}}
    var lab=new Int32Array(N),zones=[],stk=[];
    for(i=0;i<N;i++){if(!stt[i]||lab[i])continue;var id=zones.length+1,px=[];lab[i]=id;stk.push(i);while(stk.length){var q=stk.pop();px.push(q);var qx=q%W,qy=(q/W)|0;for(var d8=0;d8<8;d8++){var nx=qx+DX[d8],ny=qy+DY[d8];if(nx<0||ny<0||nx>=W||ny>=H)continue;var nj=ny*W+nx;if(stt[nj]&&!lab[nj]){lab[nj]=id;stk.push(nj);}}}
      zones.push(null);if(px.length<VB_MIN10)continue;var tc=[0,0,0,0],ch=0,sg=0,sx=0,sy=0,x0=1e9,y0=1e9,x1=-1,y1=-1,ks=[],ns=[],nd=0,pp=0,nr=0;
      px.forEach(function(p){var x=p%W,y=(p/W)|0;tc[tier[p]]++;if(stt[p]===2)ch++;if(strong[p])sg++;sx+=x;sy+=y;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);ks.push(kk[p]);ns.push(cnt[p]);nd+=(Gd.nb[p]-128)/127;pp+=(p10[p]-128)/127;nr+=(Gd.rb[p]-128)/127;});
      var ti2=tc.indexOf(Math.max(tc[1],tc[2],tc[3]),1);if(ti2>1&&px.length<VB_MIN90)continue;var n=px.length,T=VB_TIERS[ti2-1],med=function(a){a.sort(function(u,v){return u-v;});var m=a.length>>1;return a.length%2?a[m]:Math.floor((a[m-1]+a[m])/2);};
      var cx=bb[0]+(sx/n+0.5)*res,cy=bb[3]-(sy/n+0.5)*res,st=ch*2>=n?'chronic':'transient',k2=med(ks),n2=med(ns);
      zones[id-1]={id:'vbl-'+id,c:[r6(cx),r6(cy)],p:{id:'vbl-'+id,px:n,ha:Math.round(n*(res*111320*Math.cos(cy*Math.PI/180))*(res*110540)/1e4*100)/100,cmp:'baseline',st:st,strong:sg*2>=n,tier:T.nm,src:T.src,n:n2,n_unit:T.unit,k:k2,
        season:s.S,season_year:s.y,ndvi:Math.round(nd/n*1000)/1000,p10:Math.round(pp/n*1000)/1000,ndre:Math.round(nr/n*1000)/1000,bb:[r6(bb[0]+x0*res),r6(bb[3]-(y1+1)*res),r6(bb[0]+(x1+1)*res),r6(bb[3]-y0*res)],scene:Gd.scene,corr:ti2===1?1:0,live:1}};}
    zones=zones.filter(Boolean);zones.sort(function(a,b){return (a.p.st==='chronic'?0:1)-(b.p.st==='chronic'?0:1)||b.p.px-a.p.px;});
    return {ok:true,season:s.S+' '+s.y,prevBits:prev,counts:c,masked:by,zones:zones,tier:tier,W:W,H:H};});}
function vbNSW(p,c){return p.area==='tenterfield'||p.state==='NSW'||!!(c&&c[0]>=151.6&&c[0]<=152.31&&c[1]<=-28.95&&c[1]>=-29.13);}
function vbExplain(p,c){var t='Vegetation greenness is below its usual '+p.season+' range (lowest 10% of '+p.n+' '+p.n_unit+', '+p.src+'). ';
  return t+(p.st==='chronic'?'It has been low in '+p.k+' of the last 4 seasons. ':'First low season, may be drought or a one-off. ')+(vbNSW(p,c)?'NSW corridor: fire is masked using NPWS fire history and FESM; no NSW clearing series is wired, so clearing is not masked; woody canopy from the NSW State Vegetation Type Map. This is a weak hint only. Stress can have many causes.':'Fire and clearing are masked using QLD fire scars and SLATS. This is a weak hint only. Stress can have many causes.');}
/* vegBase(P): P={A, areas:[{key,png,bb,w,h,scene}]} for the bundled current scene. Returns baseline zones (replacing neighbour-only zones where the baseline covers), counts and masks. */
function vegBase(P){var A=P.A,t0=Date.now(),f0=VB_STAT.fetched,b0=VB_STAT.bytes;return loadX().then(function(){if(!X.vbase)return {ok:false,why:'baseline manifest not available: neighbour-only comparison everywhere'};
  return Promise.all((P.areas||[]).map(function(a){return fetch(a.png+'?v='+V).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.blob();}).then(createImageBitmap).then(function(bm){
      var Wf=bm.width,Hf=bm.height,res=(a.bb[2]-a.bb[0])/Wf,x0=Math.max(0,Math.floor((A.bb[0]-a.bb[0])/res)),x1=Math.min(Wf,Math.ceil((A.bb[2]-a.bb[0])/res)),y0=Math.max(0,Math.floor((a.bb[3]-A.bb[3])/res)),y1=Math.min(Hf,Math.ceil((a.bb[3]-A.bb[1])/res));
      if(x1<=x0||y1<=y0)return null;var W=x1-x0,H=y1-y0,cv=new OffscreenCanvas(W,H),cx=cv.getContext('2d',{willReadFrequently:true});cx.drawImage(bm,x0,y0,W,H,0,0,W,H);var d=cx.getImageData(0,0,W,H).data,N=W*H,nb=new Uint8Array(N),rb=new Uint8Array(N),cls=new Uint8Array(N),inA=new Uint8Array(N);
      var gb=[a.bb[0]+x0*res,a.bb[3]-y1*res,a.bb[0]+x1*res,a.bb[3]-y0*res];
      for(var y=0;y<H;y++){var la=a.bb[3]-(y0+y+0.5)*res;for(var x=0;x<W;x++){var i=y*W+x;nb[i]=d[i*4];rb[i]=d[i*4+1];cls[i]=d[i*4+3];inA[i]=inArea([a.bb[0]+(x0+x+0.5)*res,la],A)?1:0;}}
      return vbCompare({bb:gb,org:[a.bb[0],a.bb[3],x0,y0],W:W,H:H,res:res,nb:nb,rb:rb,cls:cls,inA:inA,scene:a.scene}).then(function(R){R.key=a.key;R.scene=a.scene;R.gb=gb;R.res=res;return R;});});})).then(function(rs){rs=rs.filter(Boolean);
    var c={},m={burnt:{},cleared:{}},zones=[],cov=[];rs.forEach(function(R){if(!R.ok)return;Object.keys(R.counts).forEach(function(k){c[k]=(c[k]||0)+R.counts[k];});['burnt','cleared'].forEach(function(t){Object.keys(R.masked[t]).forEach(function(y){m[t][y]=(m[t][y]||0)+R.masked[t][y];});});
      var VF=X.vanom?X.vanom.features:[],used={},inn=R.zones.filter(function(z){return inArea(z.c,A);});
      inn.forEach(function(z){var pre=VF.find(function(f){var p=f.properties;return p.cmp==='baseline'&&p.st===z.p.st&&!used[p.id]&&Math.abs(f.geometry.coordinates[0]-z.c[0])<0.0004&&Math.abs(f.geometry.coordinates[1]-z.c[1])<0.0004;});if(pre){used[pre.properties.id]=1;z._pre=pre.properties.id;}});
      /* a zone cut by the search edge keeps the id of the precomputed zone it is part of (bores and labels link by id) */
      inn.forEach(function(z){if(z._pre)return;var best=null;VF.forEach(function(f){var p=f.properties,b=p.bb;if(p.cmp!=='baseline'||p.st!==z.p.st||used[p.id]||!b||p.area!==R.key)return;if(z.c[0]>=b[0]&&z.c[0]<=b[2]&&z.c[1]>=b[1]&&z.c[1]<=b[3]&&p.px>=z.p.px&&(!best||p.px>best.px))best=p;});if(best){used[best.id]=1;z._pre=best.id;}});
      inn.forEach(function(z){if(z._pre){z.id=z._pre;z.p.id=z._pre;}delete z._pre;z.p.area=R.key;z.p.explain=vbExplain(z.p,z.c);zones.push(z);});cov.push(R);});
    /* neighbour-only zones survive where no baseline tier covers their centre */
    var keep=(P.neigh||[]).filter(function(a){return !cov.some(function(R){var x=Math.floor((a.c[0]-R.gb[0])/R.res),y=Math.floor((R.gb[3]-a.c[1])/R.res);return x>=0&&y>=0&&x<R.W&&y<R.H&&R.tier[y*R.W+x]>0;});}).map(function(a){return a.id;});
    zones.sort(function(a,b){return (a.p.st==='chronic'?0:1)-(b.p.st==='chronic'?0:1)||b.p.px-a.p.px;});
    return {ok:true,season:rs[0]?rs[0].season:null,prevBits:rs[0]?rs[0].prevBits:[],counts:c,masked:m,zones:zones,keepNeighbour:keep,baselineEnd:X.vbase.date_range&&X.vbase.date_range.baseline_end,built:X.vbase.built,
      tiles:{fetched:VB_STAT.fetched-f0,bytes:VB_STAT.bytes-b0},ms:Date.now()-t0};});});}
function run(m){return m.op==='nswMasks'?nswLiveMasks(m.bb,m.W,m.H,m.d).then(function(r){var c={tiles:r.tiles,cov:0,woody:0,burnt:0};for(var i=0;i<r.cov.length;i++){c.cov+=r.cov[i];c.woody+=r.WO[i];c.burnt+=r.BU[i];}return c;}):m.op==='compute'?compute(m.A,m.opt):m.op==='terrain'?terrain(m.A,m.dem):m.op==='extras'?extras(m.A):m.op==='predict'?predict(m.P):m.op==='vegLive'?vegLive(m.P):m.op==='vegMask'?vegMask(m.P):m.op==='vegBase'?vegBase(m.P):m.op==='surface'?Promise.resolve(surface(m.P)):m.op==='areaMinerals'?areaMineralsOp(m.P):Promise.reject(new Error('bad op'));}
if(IS_W){G.onmessage=function(ev){var m=ev.data,p=run(m);
  p.then(function(r){G.postMessage({id:m.id,r:r});},function(e){G.postMessage({id:m.id,err:String(e&&e.message||e)});});};}
else G.gfAreaCore={compute:compute,terrain:terrain,extras:extras,predict:predict,vegLive:vegLive,vegMask:vegMask,vegBase:vegBase,vbExplain:vbExplain,surface:surface,run:run};
})(self);
