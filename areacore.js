/* GeoFossick Search this area core (v=20261216a). Polygon maths and DEM decoding for areasearch.js.
   Runs inside a Web Worker so the map keeps its frame rate; the same file also loads as a plain script if workers are unavailable.
   Pure functions over bundled, precached data. Avoid zones are only counted for a note; they are never an input to hotspot ranks.
   The find log only reaches this file when the user ticks the opt-in, and then only produces a separate "with your finds" score
   for the Search this area panel; base scores and the composite probability surfaces are never changed. */
(function(G){
'use strict';
var V='20261216a',D=null,DP=null,IS_W=typeof WorkerGlobalScope!=='undefined'&&G instanceof WorkerGlobalScope;
function jget(u){return fetch(u).then(function(r){if(!r.ok)throw new Error(u+' HTTP '+r.status);return r.json();});}
function load(){if(D)return Promise.resolve(D);if(DP)return DP;
  DP=Promise.all([jget('data/hotspots.geojson?v='+V),jget('data/hotspot_list.json?v='+V),jget('data/minocc_local.geojson?v='+V),jget('data/commodity_codes.json'),
    jget('data/historic_mines.geojson?v='+V),jget('data/region_lidar_coverage.geojson?v='+V),jget('data/ground_cells.json?v='+V),jget('data/region.json?v='+V),jget('data/avoid/avoid.geojson?v='+V)]).then(function(a){
    D={hot:a[0].features.map(function(f){return {p:f.properties,c:centroid(ring0(f.geometry))};}),names:a[1].cells||{},occ:a[2],codes:a[3].codes||{},mines:a[4],lidcov:a[5],cells:a[6],region:a[7],
      avoid:a[8].features.map(function(f){return {p:f.properties,g:f.geometry,bb:bbOf(rings(f.geometry).reduce(function(s,r){return s.concat(r);},[]))};})};return D;}).catch(function(e){DP=null;throw e;});return DP;}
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
function compute(A,opt){opt=opt||{};return load().then(function(){
  var inside=D.hot.filter(function(h){return inArea(h.c,A);}),cells=D.cells.cells;
  function row(h,i){var g=cells[h.p.id]||{};return {rank:i+1,id:h.p.id,kind:h.p.kind,name:(D.names[h.p.id]||{}).name||'',material:h.p.material,score:h.p.score,similarity:h.p.similarity,band:band(h.p.confidence),legal:h.p.legal||[],c:h.c,
    gold:/gold/i.test(h.p.material||'')||!!g.gold,geology:g.geology||null,hydro:g.hydro||null,terrain:g.terrain||null};}
  var hot=inside.filter(function(h){return h.p.kind==='hotspot';}).sort(function(a,b){return (b.p.score||0)-(a.p.score||0)||String(a.p.id).localeCompare(b.p.id);}).map(row);
  var unw=inside.filter(function(h){return h.p.kind==='unworked';}).sort(function(a,b){return (b.p.similarity||0)-(a.p.similarity||0)||String(a.p.id).localeCompare(b.p.id);}).map(row);
  var occ=D.occ.features.filter(function(f){return inArea(f.geometry.coordinates,A);}).map(function(f){var p=f.properties;return {name:p.occur_name,main:p.main_commodity,all:decode(p.all_commodities),status:p.mine_status,extent:p.work_extent,acc:p.loc_accuracy,src:p.src||'',c:f.geometry.coordinates};})
    .sort(function(a,b){return String(a.main).localeCompare(b.main)||String(a.name).localeCompare(b.name);});
  var amp=[],lid=[];D.mines.features.forEach(function(f){var c=f.geometry.coordinates;if(!inArea(c,A))return;var p=f.properties;if(p.k==='lidar')lid.push({c:c,depth:p.depth_m,area:p.area_m2});else amp.push({c:c,id:p.id,type:p.type,collapse:p.collapse,rem:p.rem,commodity:p.commodity});});
  var o={'Open/Exposed':0,Unknown:1,'Collapsed/Infilled':2},oo=function(m){return o[m.collapse]==null?1:o[m.collapse];};amp.sort(function(a,b){return oo(a)-oo(b)||String(a.id).localeCompare(b.id);});lid.sort(function(a,b){return (b.depth||0)-(a.depth||0);});
  var mm=D.mines.meta||{},mcov=!!((mm.bounds&&bbHit(A.bb,mm.bounds))||(mm.stanthorpe_bounds&&bbHit(A.bb,mm.stanthorpe_bounds)));
  var av=D.avoid.filter(function(f){return geomHits(f,A);}),names=[],srcs=[];av.forEach(function(f){if(names.indexOf(f.p.n)<0)names.push(f.p.n);if(srcs.indexOf(f.p.src)<0)srcs.push(f.p.src);});
  var pts=grid(A,24),rb=D.region.bounds,sq=pts.filter(function(p){return p[0]>=rb[0]&&p[0]<=rb[2]&&p[1]>=rb[1]&&p[1]<=rb[3];}),cov=sq.filter(function(p){return inGeom(p,D.lidcov.geometry);}).length,w=D.cells.meta&&D.cells.meta.lidar_window;
  var all=hot.concat(unw),ts=[],te=[];all.forEach(function(r){if(r.terrain){if(r.terrain.slope_deg!=null)ts.push(r.terrain.slope_deg);if(r.terrain.elev_m!=null)te.push(r.terrain.elev_m);}});
  var mats=all.map(function(r){return r.material;}).concat(occ.map(function(x){return x.main;})).filter(Boolean),near=opt.nearKm||5;
  var finds=(opt.finds||[]).map(function(f){var p=[+f.lon,+f.lat],d=distToArea(p,A);return {id:f.id,mat:f.mat,ts:f.ts,c:p,d:d,cmp:mats.some(function(m){return matchMat(m,f.mat);})};}).filter(function(f){return f.d<=near;}).sort(function(a,b){return (b.cmp-a.cmp)||a.d-b.d;});
  /* opt-in only: a separate, labelled score for this panel; base ranks above are already final */
  var adj=null;if(opt.optIn){adj=hot.map(function(r){var n=(opt.finds||[]).filter(function(f){return matchMat(r.material,f.mat)&&distKm(r.c,[+f.lon,+f.lat])<=2;}).length,bonus=Math.min(0.15,0.05*n);return {id:r.id,n:n,score:Math.round((r.score+bonus)*1000)/1000};})
    .sort(function(a,b){return b.score-a.score||a.id.localeCompare(b.id);}).map(function(x,i){x.rank=i+1;return x;});}
  return {hot:hot,unworked:unw,occ:occ,mines:{amp:amp,lid:lid,cover:mcov},avoid:{n:av.length,names:names,srcs:srcs},
    lidar:{n:pts.length,sq:sq.length,cov:cov,frac:sq.length?cov/sq.length:null,win:w?bbHit(A.bb,w):false},cellT:{s:stats(ts),e:stats(te),n:ts.length},finds:finds,adj:adj};});}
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
if(IS_W){G.onmessage=function(ev){var m=ev.data,p=m.op==='compute'?compute(m.A,m.opt):m.op==='terrain'?terrain(m.A,m.dem):Promise.reject(new Error('bad op'));
  p.then(function(r){G.postMessage({id:m.id,r:r});},function(e){G.postMessage({id:m.id,err:String(e&&e.message||e)});});};}
else G.gfAreaCore={compute:compute,terrain:terrain};
})(self);
