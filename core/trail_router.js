/* GeoFossick Phase 2 trail routing (v=20261230a). Runs entirely ON THE PHONE: no routing server, no API keys.
   Graph = the loaded/cached trail packs (data/trails/*.json via trails.js) for the chosen mode, densified to <= 50 m steps,
   shared vertices merged and dangling track ends joined to another track within 30 m. Grades = surface tags + slope from the
   cached Terrarium DEM (same tiles and thresholds as the graded trail layer). A* search (admissible straight-line heuristic).
   STANDING RULES: routing starts from the current GPS position (never a hard-coded town), tap-to-set fallback;
   Avoid zones are a HARD no-go (edge cost = Infinity, never routed through, refusal says so); protected land and
   freehold/lease notices are shown, never hidden; predictions, pins, tenure and geology are never masked.
   Car pin for Get Me Back is kept in localStorage only (zero network). Nothing runs until the router is opened. */
(function(){
'use strict';
var V='20261230a';
var SNAP_M=30, STEP_M=50, MAX_SPAN_M=60000, PAD_M=2500, SNAP_WARN_M=50, MAX_SNAP_M=3000;
var LS_CAR='gfTrrCar', LS_PREF='gfTrrPref';
var MODES={'4wd':{label:'4WD',types:['4wd'],speed:[25,15,8,4],what:'4WD tracks'},
           bike:{label:'Trail bike',types:['bike','4wd'],speed:[30,20,12,6],what:'QPWS trail bike trails + 4WD tracks open to vehicles'},
           walk:{label:'Bushwalk',types:['walk','4wd'],speed:[4.5,3.8,3,2],what:'walking tracks + vehicle tracks on foot'},
           mtb:{label:'MTB / Bush Push Bike',types:['mtb'],speed:[16,12,8,4],what:'QPWS MTB trails, OSM mtb:scale trails and bush / fire trails open to bicycles'}};
  function modeHas(f,mode,Mo){var p=f.properties,T=window.gfTrails;
    if(mode==='mtb')return !!(T&&T.isMtb&&T.isMtb(p));
    if(mode==='bike')return Mo.types.indexOf(p.t)>=0||!!(T&&T.isMoto&&T.isMoto(p)&&p.t!=='bike');
    return Mo.types.indexOf(p.t)>=0;}
var CAPL=['Easy','Moderate','Hard','Extreme'], EASY_W=[1,1.8,3.5,7], COLORS=['#2f9e44','#f59f00','#e8590c','#c92a2a'];
var st={mode:'4wd',pref:'shortest',cap:3,start:null,end:null,arm:null,eatUntil:0,last:null,busy:false,min:false,back:false,seq:0};
var panel=null, mk={}, lastTap=null, inited=false, avP=null;
(function(){var p=ls(LS_PREF,null);if(p){if(MODES[p.mode])st.mode=p.mode;if(p.pref==='easiest')st.pref='easiest';if(p.cap>=0&&p.cap<=3)st.cap=p.cap;}})();
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function ls(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d;}catch(e){return d;}}
function lsSet(k,v){try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
function M(){return window.map;}
function phone(){return window.matchMedia('(max-width: 700px)').matches;}
function dist(a,b){var kx=111320*Math.cos((a[1]+b[1])/2*Math.PI/180);return Math.hypot((b[0]-a[0])*kx,(b[1]-a[1])*110574);}
function brg(a,b){var f1=a[1]*Math.PI/180,f2=b[1]*Math.PI/180,dl=(b[0]-a[0])*Math.PI/180,y=Math.sin(dl)*Math.cos(f2),x=Math.cos(f1)*Math.sin(f2)-Math.sin(f1)*Math.cos(f2)*Math.cos(dl);return (Math.atan2(y,x)*180/Math.PI+360)%360;}
function card(d){return ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(d/22.5)%16];}
function fmtD(m){return m>=1000?(m/1000).toFixed(m>=10000?1:2)+' km':Math.round(m)+' m';}
function fmtT(h){var m=Math.max(1,Math.round(h*60));return m>=60?Math.floor(m/60)+' h '+('0'+m%60).slice(-2)+' min':m+' min';}
function savePref(){lsSet(LS_PREF,{mode:st.mode,pref:st.pref,cap:st.cap});}
/* ---------- dependencies (all local files, cached by the service worker) ---------- */
function deps(){if(!avP){avP=(window.gfAvoid?Promise.resolve():new Promise(function(ok,no){var s=document.createElement('script');s.src='avoid.js?v='+V;s.onload=ok;s.onerror=no;document.head.appendChild(s);}))
  .then(function(){return gfAvoid.load();}).then(function(){return true;}).catch(function(){avP=null;return false;});}return avP;}
function avOn(){return !!(window.gfAvoid&&gfAvoid.data());}
/* ---------- graph ---------- */
function fbox(f){if(f._bb)return f._bb;var b=[999,999,-999,-999];f.geometry.coordinates.forEach(function(c){if(c[0]<b[0])b[0]=c[0];if(c[1]<b[1])b[1]=c[1];if(c[0]>b[2])b[2]=c[0];if(c[1]>b[3])b[3]=c[1];});return f._bb=b;}
function hit(a,b){return !(a[2]<b[0]||a[0]>b[2]||a[3]<b[1]||a[1]>b[3]);}
function padBox(A,B,pad){var la=(A[1]+B[1])/2,dx=pad/(111320*Math.cos(la*Math.PI/180)),dy=pad/110574;return [Math.min(A[0],B[0])-dx,Math.min(A[1],B[1])-dy,Math.max(A[0],B[0])+dx,Math.max(A[1],B[1])+dy];}
var SOFT_W=40;
function access(p,mode){var no=/^no$/i,soft=/^(private|permit|permissive_no|forestry|agricultural|destination|customers|delivery)$/i,keys=mode==='4wd'?['access','motor_vehicle','motorcar']:mode==='bike'?['access','motor_vehicle','motorcycle']:mode==='mtb'?['bicycle']:['access','foot'],hard=false,sf=false;
  keys.forEach(function(k){var v=p[k];if(v==null||v==='')return;if(no.test(v))hard=true;else if(soft.test(v))sf=true;});
  if(p.t==='bike'&&mode==='bike'&&p.qp_tb&&/^n/i.test(p.qp_tb))hard=true;if(mode==='walk'&&p.t==='walk'&&p.qp_ped&&/^n/i.test(p.qp_ped))hard=true;if(/closed/i.test(p.qp_status||''))hard=true;
  /* 20261230a P1-2: operationally Closed (QLD Roads & Tracks op_status), access=Restricted and QPWS "Management only" tracks are never routed (same as the map) */
  if(/closed|decommission/i.test(p.op_status||'')||/^restricted$/i.test(p.access||'')||/management\s*only/i.test((p.qp_access||'')+' '+(p.qp_access_||'')))hard=true;
  return hard?2:sf?1:0;}
function build(feats,mode,box){var T=gfTrails,key=new Map(),LON=[],LAT=[],NF=[],ea=[],eb=[],el=[],ef=[],ec=[],ends=[];
  function node(c,fi){var k=Math.round(c[0]*1e6)+'_'+Math.round(c[1]*1e6),id=key.get(k);if(id===undefined){id=LON.length;key.set(k,id);LON.push(c[0]);LAT.push(c[1]);NF.push(fi);}return id;}
  feats.forEach(function(f,fi){var c=f.geometry.coordinates;if(!c||c.length<2)return;var p=node(c[0],fi),first=p;
    for(var i=1;i<c.length;i++){var a=c[i-1],b=c[i],d=dist(a,b),n=Math.max(1,Math.ceil(d/STEP_M));
      for(var s=1;s<=n;s++){var q=s===n?b:[a[0]+(b[0]-a[0])*s/n,a[1]+(b[1]-a[1])*s/n],id=node(q,fi);if(id!==p){ea.push(p);eb.push(id);el.push(d/n);ef.push(fi);ec.push(0);}p=id;}}
    ends.push(first,p);});
  var N=LON.length,deg=new Int32Array(N),i,lat0=(box[1]+box[3])/2,lon0=(box[0]+box[2])/2,kx=111320*Math.cos(lat0*Math.PI/180),ky=110574,grid=new Map();
  for(i=0;i<ea.length;i++){deg[ea[i]]++;deg[eb[i]]++;}
  function gk(x,y){return x+'_'+y;}
  for(i=0;i<N;i++){var k=gk(Math.floor((LON[i]-lon0)*kx/SNAP_M),Math.floor((LAT[i]-lat0)*ky/SNAP_M)),L=grid.get(k);if(L)L.push(i);else grid.set(k,[i]);}
  var joins=0,seen={};
  ends.forEach(function(n){if(deg[n]!==1||seen[n])return;seen[n]=1;var cx=Math.floor((LON[n]-lon0)*kx/SNAP_M),cy=Math.floor((LAT[n]-lat0)*ky/SNAP_M),best=-1,bd=SNAP_M;
    for(var dx=-1;dx<=1;dx++)for(var dy=-1;dy<=1;dy++){var L=grid.get(gk(cx+dx,cy+dy));if(!L)continue;for(var j=0;j<L.length;j++){var m=L[j];if(m===n||NF[m]===NF[n])continue;var d=Math.hypot((LON[m]-LON[n])*kx,(LAT[m]-LAT[n])*ky);if(d<bd){bd=d;best=m;}}}
    if(best>=0){ea.push(n);eb.push(best);el.push(Math.max(1,bd));ef.push(NF[n]);ec.push(1);joins++;}});
  var E=ea.length,off=new Int32Array(N+1);for(i=0;i<E;i++){off[ea[i]+1]++;off[eb[i]+1]++;}for(i=0;i<N;i++)off[i+1]+=off[i];
  var adjN=new Int32Array(E*2),adjE=new Int32Array(E*2),fill=off.slice(0,N);
  for(i=0;i<E;i++){adjN[fill[ea[i]]]=eb[i];adjE[fill[ea[i]]++]=i;adjN[fill[eb[i]]]=ea[i];adjE[fill[eb[i]]++]=i;}
  /* per-feature tags */
  var FS=feats.map(function(f){var p=f.properties;return {sc:T.surfaceClass(p),acc:access(p,mode),park:p.park==1||p.park===true,name:p.name||null,t:p.t,src:p.src||''};});
  /* elevation per node from the cached DEM (null where no tile) */
  var Z=new Float32Array(N),zok=0;for(i=0;i<N;i++){var z=T.elev?T.elev(LON[i],LAT[i]):null;Z[i]=z==null?NaN:z;if(z!=null)zok++;}
  var G8=new Int8Array(E),ACC=new Int8Array(E),AV=new Uint8Array(E),PK=new Uint8Array(E),unk=0,avN=0;
  var avF=avOn()?gfAvoid.data().features.filter(function(f){return f.bb&&hit(f.bb,box);}):[];
  for(i=0;i<E;i++){var fs=FS[ef[i]],a=ea[i],b=eb[i],g=fs.sc;
    if(!ec[i]&&el[i]>=10&&!isNaN(Z[a])&&!isNaN(Z[b]))g=Math.max(g,T.slopeClass(mode,Math.abs(Z[b]-Z[a])/el[i]*100));else if(!ec[i]&&(isNaN(Z[a])||isNaN(Z[b])))unk++;
    G8[i]=g;ACC[i]=fs.acc;PK[i]=fs.park?1:0;
    if(avF.length){var lb=[Math.min(LON[a],LON[b]),Math.min(LAT[a],LAT[b]),Math.max(LON[a],LON[b]),Math.max(LAT[a],LAT[b])];
      for(var q=0;q<avF.length;q++)if(hit(lb,avF[q].bb)){if(gfAvoid.legHits([LON[a],LAT[a]],[LON[b],LAT[b]]).length){AV[i]=1;avN++;}break;}}}
  return {N:N,E:E,LON:LON,LAT:LAT,Z:Z,zok:zok,ea:ea,eb:eb,el:el,ef:ef,ec:ec,off:off,adjN:adjN,adjE:adjE,G:G8,ACC:ACC,AV:AV,PK:PK,FS:FS,feats:feats,joins:joins,unk:unk,avN:avN,kx:kx,ky:ky};}
function snap(G,c){var best=-1,bd=Infinity;for(var i=0;i<G.N;i++){var ok=false;for(var k=G.off[i];k<G.off[i+1];k++)if(G.ACC[G.adjE[k]]<2){ok=true;break;}if(!ok)continue;
  var d=Math.hypot((G.LON[i]-c[0])*G.kx,(G.LAT[i]-c[1])*G.ky);if(d<bd){bd=d;best=i;}}return {n:best,d:bd};}
/* A* with a binary heap; cost >= metres so the straight-line heuristic is admissible */
function astar(G,s,t,o){var N=G.N,g=new Float64Array(N).fill(Infinity),pe=new Int32Array(N).fill(-1),done=new Uint8Array(N),hx=[],hn=[],tx=G.LON[t],ty=G.LAT[t];
  function h(n){return Math.hypot((G.LON[n]-tx)*G.kx,(G.LAT[n]-ty)*G.ky);}
  function push(f,n){hx.push(f);hn.push(n);var i=hx.length-1;while(i>0){var p=(i-1)>>1;if(hx[p]<=hx[i])break;var a=hx[p];hx[p]=hx[i];hx[i]=a;a=hn[p];hn[p]=hn[i];hn[i]=a;i=p;}}
  function pop(){var n=hn[0],lf=hx.pop(),ln=hn.pop();if(hx.length){hx[0]=lf;hn[0]=ln;var i=0,L=hx.length;for(;;){var l=2*i+1,r=l+1,m=i;if(l<L&&hx[l]<hx[m])m=l;if(r<L&&hx[r]<hx[m])m=r;if(m===i)break;var a=hx[m];hx[m]=hx[i];hx[i]=a;a=hn[m];hn[m]=hn[i];hn[i]=a;i=m;}}return n;}
  g[s]=0;push(h(s),s);var it=0;
  while(hx.length){var u=pop();if(done[u])continue;done[u]=1;it++;if(u===t)break;
    for(var k=G.off[u];k<G.off[u+1];k++){var e=G.adjE[k],v=G.adjN[k];if(done[v])continue;var acc=G.ACC[e],gr=G.G[e];
      if(acc===2||(o.avoid&&G.AV[e])||(o.cap&&gr>o.capV))continue;
      /* 20261230a P1-2: private / permit / forestry tracks are a last resort in every mode: x40 cost, so any public path wins; the card then warns */
      var w=G.el[e]*(o.pref==='easiest'?EASY_W[gr]:1)*(acc===1?SOFT_W:1),nd=g[u]+w;if(nd<g[v]){g[v]=nd;pe[v]=e;push(nd+h(v),v);}}}
  if(!isFinite(g[t]))return null;var path=[],n=t;while(n!==s){var e=pe[n];path.push(e);n=G.ea[e]===n?G.eb[e]:G.ea[e];}path.reverse();return {edges:path,cost:g[t],it:it};}
function pathLen(G,p){var L=0;p.edges.forEach(function(e){L+=G.el[e];});return L;}
/* ---------- compute (pure: no UI, no map drawing) ---------- */
function compute(A,B,o){o=o||{};var mode=o.mode||st.mode,pref=o.pref||st.pref,cap=o.cap==null?st.cap:o.cap,Mo=MODES[mode],t0=performance.now();
  var R={mode:mode,pref:pref,cap:cap,a:A,b:B,status:null};
  if(!window.gfTrails||!gfTrails.loadArea){R.status='no_data';R.why='trail data module not loaded';return Promise.resolve(R);}
  var span=dist(A,B);R.straight_m=span;if(span>MAX_SPAN_M){R.status='too_far';return Promise.resolve(R);}if(span<25){R.status='at_destination';return Promise.resolve(R);}
  var box=padBox(A,B,Math.max(PAD_M,span*0.35));
  return deps().then(function(avok){R.avoidLoaded=avok&&avOn();
    if(R.avoidLoaded){var za=gfAvoid.inside(A),zb=gfAvoid.inside(B);if(za||zb){R.status=za?'start_in_avoid':'end_in_avoid';R.zones=[(za||zb).properties.n];return R;}}
    return gfTrails.loadArea(box).then(function(){return gfTrails.demReady(box);}).then(function(dem){R.dem=dem;
      var feats=gfTrails.raw().filter(function(f){return modeHas(f,mode,Mo)&&hit(fbox(f),box);});
      if(!feats.length){R.status='no_data';return R;}
      var G=build(feats,mode,box);R.graph={nodes:G.N,edges:G.E,joins:G.joins,feats:feats.length,avoidEdges:G.avN,demNodes:G.zok};
      var sA=snap(G,A),sB=snap(G,B);R.snapA_m=Math.round(sA.d);R.snapB_m=Math.round(sB.d);
      if(sA.n<0||sB.n<0||sA.d>MAX_SNAP_M||sB.d>MAX_SNAP_M){R.status='off_network';return R;}
      var nA=[G.LON[sA.n],G.LAT[sA.n]],nB=[G.LON[sB.n],G.LAT[sB.n]];R.nodeA=nA;R.nodeB=nB;
      if(R.avoidLoaded){var ap=gfAvoid.legHits(A,nA).concat(gfAvoid.legHits(nB,B));if(ap.length){R.status='avoid_blocked';R.approach=true;R.zones=ap.map(function(f){return f.properties.n;});return R;}}
      var base={avoid:true,cap:true,capV:cap,pref:pref},p=astar(G,sA.n,sB.n,base);
      if(!p){var p2=astar(G,sA.n,sB.n,{avoid:false,cap:true,capV:cap,pref:pref});
        if(p2&&p2.edges.some(function(e){return G.AV[e];})){R.status='avoid_blocked';var zs={};p2.edges.forEach(function(e){if(G.AV[e])gfAvoid.legHits([G.LON[G.ea[e]],G.LAT[G.ea[e]]],[G.LON[G.eb[e]],G.LAT[G.eb[e]]]).forEach(function(f){zs[f.properties.n]=1;});});R.zones=Object.keys(zs);return R;}
        var p3=cap<3?astar(G,sA.n,sB.n,{avoid:true,cap:false,pref:pref}):null;
        if(p3){R.status='cap_blocked';var wg=0;p3.edges.forEach(function(e){if(G.G[e]>wg)wg=G.G[e];});R.needGrade=wg;return R;}
        R.status='no_path';return R;}
      if(G.avN){var pf=astar(G,sA.n,sB.n,{avoid:false,cap:true,capV:cap,pref:pref});if(pf&&pf.edges.some(function(e){return G.AV[e];})){var zs2={};pf.edges.forEach(function(e){if(G.AV[e])gfAvoid.legHits([G.LON[G.ea[e]],G.LAT[G.ea[e]]],[G.LON[G.eb[e]],G.LAT[G.eb[e]]]).forEach(function(f){zs2[f.properties.n]=1;});});R.detour={zones:Object.keys(zs2),extra_m:Math.round(pathLen(G,p)-pathLen(G,pf))};}}
      summarise(G,p,R,sA.n);R.status='ok';R.ms=Math.round(performance.now()-t0);return R;});});}
function summarise(G,p,R,s0){var Mo=MODES[R.mode],coords=[[G.LON[s0],G.LAT[s0]]],zs=[G.Z[s0]],cum=[0],L=0,h=0,gk=[0,0,0,0],worst=0,parkM=0,softM=0,unk=0,n=s0,steps=[],segs=[],pk={},soft={};
  p.edges.forEach(function(e){var nx=G.ea[e]===n?G.eb[e]:G.ea[e],len=G.el[e],g=G.G[e],fs=G.FS[G.ef[e]];L+=len;gk[g]+=len;if(g>worst)worst=g;h+=len/1000/Mo.speed[g];
    if(G.PK[e]){parkM+=len;pk[fs.name||'unnamed track in a protected area']=1;}if(G.ACC[e]===1){softM+=len;soft[fs.name||'unnamed track']=1;}
    if(!G.ec[e]&&(isNaN(G.Z[n])||isNaN(G.Z[nx])))unk+=len;
    var c=[G.LON[nx],G.LAT[nx]];coords.push(c);zs.push(G.Z[nx]);cum.push(L);
    var nm=G.ec[e]?null:(fs.name||'Unnamed '+(fs.t==='walk'?'walking track':fs.t==='bike'?'trail bike trail':'4WD track')),last=steps[steps.length-1];
    if(nm===null&&last){last.m+=len;}else if(last&&last.name===nm){last.m+=len;if(g>last.g)last.g=g;last.park=last.park||!!G.PK[e];}else steps.push({name:nm||'Connector (mapped gap under 30 m)',m:len,g:g,park:!!G.PK[e],t:fs.t,b:brg([G.LON[n],G.LAT[n]],c)});
    var sg=segs[segs.length-1];if(sg&&sg.g===g)sg.c.push(c);else segs.push({g:g,c:[[G.LON[n],G.LAT[n]],c]});n=nx;});
  var okZ=zs.filter(function(z){return !isNaN(z);}).length,elevOk=okZ>=zs.length*0.9&&zs.length>1,gain=0,loss=0;
  if(elevOk){var ref=null;zs.forEach(function(z){if(isNaN(z))return;if(ref===null){ref=z;return;}var d=z-ref;if(d>=3){gain+=d;ref=z;}else if(d<=-3){loss-=d;ref=z;}});}
  if(R.mode==='walk'&&elevOk)h+=gain/600;
  R.coords=coords;R.km=L/1000;R.hours=h;R.grades=gk.map(function(m){return Math.round(m)/1000;});R.worst=worst;R.worstLabel=gfTrails.TYPES[R.mode].grades[worst];
  R.elevOk=elevOk;R.gain=Math.round(gain);R.loss=Math.round(loss);R.profile=elevOk?cum.map(function(d,i){return [d,zs[i]];}).filter(function(x){return !isNaN(x[1]);}):null;
  R.park_km=parkM/1000;R.parkNames=Object.keys(pk).slice(0,6);R.soft_km=softM/1000;R.softNames=Object.keys(soft).slice(0,6);R.ungraded_km=unk/1000;
  R.steps=steps;R.segs=segs;R.edgeCount=p.edges.length;R.maxEdgeGrade=worst;R.edgeGrades=p.edges.map(function(e){return G.G[e];});}
/* ---------- map drawing ---------- */
function ensureLayers(){var m=M();if(!m||m.getSource('gf-trr'))return;m.addSource('gf-trr',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
  m.addLayer({id:'gf-trr-casing',type:'line',source:'gf-trr',filter:['==',['get','k'],'route'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#0b2f6b','line-width':['interpolate',['linear'],['zoom'],10,6,16,11],'line-opacity':.9}});
  m.addLayer({id:'gf-trr-line',type:'line',source:'gf-trr',filter:['==',['get','k'],'route'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['match',['get','g'],0,COLORS[0],1,COLORS[1],2,COLORS[2],3,COLORS[3],'#1c7ed6'],'line-width':['interpolate',['linear'],['zoom'],10,3,16,6]}});
  m.addLayer({id:'gf-trr-appr',type:'line',source:'gf-trr',filter:['!=',['get','k'],'route'],paint:{'line-color':['match',['get','k'],'straight','#c92a2a','#1c7ed6'],'line-width':3,'line-dasharray':[1.5,1.5]}});}
function marker(id,c,txt,cls){var m=M();if(mk[id]){mk[id].remove();delete mk[id];}if(!c||!m)return;var el=document.createElement('div');el.className='trr-mk '+cls;el.textContent=txt;el.setAttribute('aria-hidden','true');mk[id]=new maplibregl.Marker({element:el}).setLngLat(c).addTo(m);}
function showAvoid(){var i=document.querySelector('.row[data-ov=avoid] input[type=checkbox]');if(i&&!i.checked){i.checked=true;i.dispatchEvent(new Event('change'));}else if(!i&&window.gfAvoid)gfAvoid.show(true).catch(function(){});}
function drawResult(R){var m=M();if(!m)return;ensureLayers();var f=[];st.scrollTop0=true;if(R&&(R.detour||/avoid/.test(R.status)))showAvoid();
  if(R&&R.status==='ok'){R.segs.forEach(function(s){f.push({type:'Feature',properties:{k:'route',g:s.g},geometry:{type:'LineString',coordinates:s.c}});});
    if(R.snapA_m>1)f.push({type:'Feature',properties:{k:'approach'},geometry:{type:'LineString',coordinates:[R.a,R.coords[0]]}});
    if(R.snapB_m>1)f.push({type:'Feature',properties:{k:'approach'},geometry:{type:'LineString',coordinates:[R.coords[R.coords.length-1],R.b]}});}
  else if(R&&R.straight)f.push({type:'Feature',properties:{k:'straight'},geometry:{type:'LineString',coordinates:[R.a,R.b]}});
  m.getSource('gf-trr').setData({type:'FeatureCollection',features:f});window.__trrDrawn=f.filter(function(x){return x.properties.k==='route';}).length;
  marker('a',R&&R.a,'A','trr-a');marker('b',R&&R.b,R&&R.back?'🚗':'B',R&&R.back?'trr-car':'trr-b');
  if(R&&R.a&&R.b){var pts=(R.coords||[]).concat([R.a,R.b]),b=[999,999,-999,-999];pts.forEach(function(c){if(c[0]<b[0])b[0]=c[0];if(c[1]<b[1])b[1]=c[1];if(c[0]>b[2])b[2]=c[0];if(c[1]>b[3])b[3]=c[1];});
    try{m.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:phone()?{top:70,bottom:(panel&&!panel.hidden?Math.round(panel.getBoundingClientRect().height):0)+28,left:40,right:100}:{top:60,bottom:60,left:60,right:420},maxZoom:16,duration:0});}catch(e){}}}
function clearMap(){var m=M();if(m&&m.getSource('gf-trr'))m.getSource('gf-trr').setData({type:'FeatureCollection',features:[]});marker('a',null);marker('b',null);window.__trrDrawn=0;}
function drawCar(){var c=ls(LS_CAR,null);marker('car',c?[c.lon,c.lat]:null,'🚗','trr-car');}
/* ---------- GPS (standing rule: start = current GPS position; tap fallback) ---------- */
function gps(fresh){return new Promise(function(ok,no){if(!navigator.geolocation)return no(new Error('GPS not available on this device'));
  navigator.geolocation.getCurrentPosition(function(p){ok({c:[p.coords.longitude,p.coords.latitude],acc:p.coords.accuracy});},function(e){no(new Error(e&&e.code===1?'location permission denied':'no GPS fix'));},{enableHighAccuracy:true,timeout:10000,maximumAge:fresh?0:20000});});}
function useGps(quiet){msg('Getting your GPS position…');return gps().then(function(g){st.start={c:g.c,label:'My location (GPS ±'+Math.round(g.acc)+' m)',src:'gps'};msg('');render();return true;})
  .catch(function(e){msg('GPS unavailable ('+e.message+'). Tap “Tap start on map” and tap where you are.');if(!quiet)arm('start');render();return false;});}
/* ---------- actions ---------- */
function arm(a){st.arm=a;document.body.classList.toggle('trr-tapping',!!a);render();}
function onMapClick(e){lastTap=[e.lngLat.lng,e.lngLat.lat];if(!st.arm)return;var a=st.arm,c=lastTap;st.eatUntil=Date.now()+600;arm(null);
  if(a==='start'){st.start={c:c,label:'Tapped start '+c[1].toFixed(5)+', '+c[0].toFixed(5),src:'tap'};if(st.end)route();else render();}
  else if(a==='end'){st.end={c:c,label:'Tapped destination '+c[1].toFixed(5)+', '+c[0].toFixed(5),src:'tap'};if(st.start)route();else useGps(false).then(function(ok){if(ok)route();});}
  else if(a==='car'){saveCar(c,'tapped on the map');}
  else if(a==='back'){getMeBack(c);}}
function eatClick(){return !!st.arm||Date.now()<st.eatUntil;}
function route(){if(!st.start||!st.end){render();return Promise.resolve(null);}st.busy=true;st.back=false;msg('Routing on this phone…');render();
  var go=st.start.src==='gps'?gps(true).then(function(g){st.start={c:g.c,label:'My location (GPS ±'+Math.round(g.acc)+' m)',src:'gps'};}).catch(function(){}):Promise.resolve();
  return go.then(function(){return compute(st.start.c,st.end.c,{mode:st.mode,pref:st.pref,cap:st.cap});}).then(function(R){st.busy=false;st.last=R;st.seq++;msg('');drawResult(R);render();window.__trrLast=R;return R;})
    .catch(function(e){st.busy=false;st.seq++;msg('Routing failed: '+(e&&e.message||e));render();return null;});}
function saveCar(c,how){if(!c)return Promise.resolve(null);var v={lon:+c[0].toFixed(6),lat:+c[1].toFixed(6),t:Date.now(),how:how||'GPS'};lsSet(LS_CAR,v);drawCar();msg('Car / start pin saved on this phone only ('+v.lat.toFixed(5)+', '+v.lon.toFixed(5)+', '+how+'). Nothing was uploaded.');render();return Promise.resolve(v);}
function saveCarGps(){return gps(true).then(function(g){return saveCar(g.c,'GPS ±'+Math.round(g.acc)+' m');}).catch(function(e){msg('GPS unavailable ('+e.message+'): tap the map where the car is.');arm('car');return null;});}
function getMeBack(from){var car=ls(LS_CAR,null);if(!car){msg('No car / start pin saved yet. Tap “Save car / start pin” at the car first.');render();return Promise.resolve(null);}
  st.busy=true;render();var C=[car.lon,car.lat],p=from?Promise.resolve({c:from,label:'Tapped position'}):gps(true).then(function(g){return {c:g.c,label:'My location (GPS ±'+Math.round(g.acc)+' m)'};});
  return p.then(function(f){st.start={c:f.c,label:f.label,src:from?'tap':'gps'};st.end={c:C,label:'Car / start pin',src:'car'};st.busy=true;msg('Routing back to the car pin on this phone…');render();
    return compute(f.c,C,{mode:st.mode,pref:'easiest',cap:3});}).then(function(R){st.busy=false;R.back=true;
    if(R.status!=='ok'&&R.status!=='at_destination'&&!/avoid$|_in_avoid/.test(R.status)){R.straight=true;R.bearing=Math.round(brg(R.a,R.b));R.straight_m=dist(R.a,R.b);
      if(avOn()){var hz=gfAvoid.legHits(R.a,R.b);R.straightAvoid=hz.map(function(z){return z.properties.n;});}}
    if(R.status==='avoid_blocked'){R.straight=true;R.bearing=Math.round(brg(R.a,R.b));R.straight_m=dist(R.a,R.b);R.straightAvoid=avOn()?gfAvoid.legHits(R.a,R.b).map(function(z){return z.properties.n;}):[];}
    st.last=R;st.seq++;st.back=true;window.__trrLast=R;msg('');drawResult(R);render();return R;})
    .catch(function(e){st.busy=false;st.seq++;msg('GPS unavailable ('+(e&&e.message||e)+'): tap the map where you are now.');arm('back');return null;});}
/* Route here: from a trail popup, hotspot sheet or any caller (lon/lat). Start = current GPS (tap fallback). */
function here(c,label,mode){open(mode||st.mode);st.end={c:c,label:label||('Destination '+c[1].toFixed(5)+', '+c[0].toFixed(5)),src:'here'};
  var m=M();document.querySelectorAll('.maplibregl-popup').forEach(function(p){p.remove();});var hs=document.getElementById('hot-sheet');if(hs)hs.style.display='none';
  msg('Getting your GPS position…');return gps(true).then(function(g){st.start={c:g.c,label:'My location (GPS ±'+Math.round(g.acc)+' m)',src:'gps'};return route();})
    .catch(function(e){if(st.start&&st.start.src!=='car'){msg('GPS unavailable ('+e.message+'): routing from your last start instead.');return route();}msg('GPS unavailable ('+e.message+'). Tap where you are on the map.');arm('start');return null;});}
/* ---------- UI ---------- */
function msg(t){st.msg=t;var e=panel&&panel.querySelector('.trr-msg');if(e){e.textContent=t||'';e.hidden=!t;}}
function gradeBar(R){var tot=R.grades.reduce(function(a,b){return a+b;},0)||1,names=gfTrails.TYPES[R.mode].grades;
  return '<div class="trr-gbar" aria-hidden="true">'+R.grades.map(function(k,i){return k>0?'<span style="width:'+(k/tot*100).toFixed(1)+'%;background:'+COLORS[i]+'"></span>':'';}).join('')+'</div><div class="trr-gl">'+R.grades.map(function(k,i){return k>0?'<span><i style="background:'+COLORS[i]+'"></i>'+esc(names[i])+' '+k.toFixed(k<10?2:1)+' km</span>':'';}).join('')+'</div>';}
function profile(R){if(!R.elevOk||!R.profile||R.profile.length<2)return '<div class="trr-note trr-nodem" data-trr-nodem="1">Elevation profile not shown: terrain (DEM) tiles for this area are not cached on this phone yet'+(R.dem&&R.dem.reason?' ('+esc(R.dem.reason)+')':'')+'. Open the area while online or download its offline pack. Grades on untiled sections use surface tags only.</div>';
  var P=R.profile,W=320,H=74,L=P[P.length-1][0]||1,zmin=Infinity,zmax=-Infinity;P.forEach(function(p){if(p[1]<zmin)zmin=p[1];if(p[1]>zmax)zmax=p[1];});var zr=Math.max(10,zmax-zmin);
  var pts=P.map(function(p){return (p[0]/L*W).toFixed(1)+','+(H-4-(p[1]-zmin)/zr*(H-14)).toFixed(1);}).join(' ');
  return '<figure class="trr-prof" data-trr-prof="1"><svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" role="img" aria-label="Elevation profile, '+Math.round(zmin)+' to '+Math.round(zmax)+' m"><polygon points="0,'+H+' '+pts+' '+W+','+H+'" fill="#d0ebff"/><polyline points="'+pts+'" fill="none" stroke="#1864ab" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><figcaption>Elevation '+Math.round(zmin)+'–'+Math.round(zmax)+' m over '+fmtD(L)+' (30 m terrain tiles, computed on this phone)</figcaption></figure>';}
function tenure(R){var h='';
  if(R.park_km>0)h+='<div class="trr-prot" role="note" data-nodismiss="1">🛡 <b>Protected land on this route</b> ('+R.park_km.toFixed(2)+' km'+(R.parkNames.length?': '+esc(R.parkNames.join(', ')):'')+'). National parks, conservation parks, reserves and State forests outside General Permission Areas: <b>observe and identify only, specimen removal prohibited</b>. Check QPWS alerts, permits and closures before going.</div>';
  if(R.soft_km>0)h+='<div class="trr-priv" role="note" data-nodismiss="1">🏠 <b>Restricted access tags</b> on '+R.soft_km.toFixed(2)+' km ('+esc(R.softNames.join(', '))+'): private, permit or forestry access. <b>Landholder\'s or leaseholder\'s permission needed.</b></div>';
  h+='<div class="trr-priv" role="note" data-nodismiss="1">🏠 Freehold and leases along a route are not checked on this phone: on private or leased land the <b>landholder\'s or leaseholder\'s permission is needed</b>. A mapped track is not permission to use it.</div>';return h;}
function resultHtml(R){if(!R)return '';var Mo=MODES[R.mode],h='';
  if(R.back)h+='<div class="trr-title">↩ Get Me Back to the car / start pin</div>';
  if(R.status==='ok'){
    h+='<div class="trr-sum" data-trr-sum="1"><b>'+R.km.toFixed(2)+' km</b> · ~'+fmtT(R.hours)+' '+esc(Mo.label)+(R.elevOk?' · ↑ '+R.gain+' m ↓ '+R.loss+' m':'')+'<br><small>'+(R.pref==='easiest'?'Easiest':'Shortest')+' route, max grade '+esc(CAPL[R.cap])+' · hardest section: <b style="color:'+COLORS[R.worst]+'">'+esc(R.worstLabel)+'</b> · time estimate adjusts speed by grade'+(R.mode==='walk'&&R.elevOk?' + 1 h per 600 m climb':'')+'</small></div>'+gradeBar(R);
    if(R.snapA_m>SNAP_WARN_M)h+='<div class="trr-warn">Start is '+fmtD(R.snapA_m)+' from the nearest mapped track: the dashed blue approach is a straight line, not a known path.</div>';
    if(R.snapB_m>SNAP_WARN_M)h+='<div class="trr-warn">Destination is '+fmtD(R.snapB_m)+' from the nearest mapped track: the dashed blue approach is a straight line, not a known path.</div>';
    if(R.detour)h+='<div class="trr-avoid" role="alert" data-nodismiss="1">⛔ Detoured around Avoid zone'+(R.detour.zones.length>1?'s':'')+': '+esc(R.detour.zones.join(', '))+' (+'+fmtD(Math.max(0,R.detour.extra_m))+'). GeoFossick never routes into or through an Avoid zone.</div>';
    h+=profile(R)+tenure(R);
    h+='<ol class="trr-steps">'+R.steps.slice(0,14).map(function(s){return '<li><b>'+esc(s.name)+'</b> · '+fmtD(s.m)+' · <span style="color:'+COLORS[s.g]+'">'+esc(gfTrails.TYPES[R.mode].grades[s.g])+'</span> · heading '+card(s.b)+(s.park?' · <span class="trr-pk">protected area</span>':'')+'</li>';}).join('')+(R.steps.length>14?'<li>… '+(R.steps.length-14)+' more sections</li>':'')+'</ol>';
    h+='<div class="trr-note">'+(R.ungraded_km>0.05?R.ungraded_km.toFixed(2)+' km has no cached terrain: graded on surface tags only. ':'')+'Grades = surface tags + slope computed on this phone; OSM track surface tags are patchy. Graph: '+R.graph.nodes+' nodes, '+R.graph.joins+' gaps under 30 m joined, '+R.ms+' ms.'+(R.avoidLoaded?'':' ⚠ Avoid zones could not be loaded, so this route was not checked against them.')+'</div>';}
  else{var t={too_far:'Start and destination are '+fmtD(R.straight_m||0)+' apart: trail routing covers trips up to 60 km. Use the road Route planner to get near, then route on the tracks.',
      no_data:'No '+esc(Mo.what)+' are loaded for this area on this phone. Open the area online once, or download its offline pack.',
      off_network:'No mapped '+esc(Mo.what)+' within 3 km of the '+((R.snapA_m||0)>MAX_SNAP_M?'start':'destination')+' in the loaded area. No trail route was invented.',
      no_path:'No connected trail path exists between these points in the loaded '+esc(Mo.what)+' (the tracks near each end are not joined in the mapped data). No line was invented across the gap.',
      cap_blocked:'No route stays within your max grade ('+esc(CAPL[R.cap])+'). The only connected path needs a '+esc(CAPL[R.needGrade]||'harder')+' section: raise the max grade to allow it.',
      start_in_avoid:'Refused: the start is inside an Avoid zone ('+esc((R.zones||[]).join(', '))+'). GeoFossick never routes into or out of Avoid zones.',
      end_in_avoid:'Refused: the destination is inside an Avoid zone ('+esc((R.zones||[]).join(', '))+'). GeoFossick never routes into Avoid zones.',
      avoid_blocked:'Routing blocked by an Avoid zone: '+esc((R.zones||[]).join(', '))+'. Every connected track path '+(R.approach?'from this point':'between these points')+' crosses it, so no route is offered. GeoFossick never routes through Avoid zones.'}[R.status]||('No route ('+esc(R.status)+').');
    if(R.status==='at_destination')t='You are already at '+(R.back?'the car / start pin':'the destination')+' ('+fmtD(R.straight_m)+' away).';
    h+='<div class="'+(/avoid/.test(R.status)?'trr-avoid':'trr-warn')+'" role="alert" data-nodismiss="1" data-trr-status="'+esc(R.status)+'">'+(/avoid/.test(R.status)?'⛔ ':'')+t+'</div>';}
  if(R.straight){var ok=!(R.straightAvoid&&R.straightAvoid.length);
    h+='<div class="trr-straight" data-trr-straight="1"><b>Straight-line bearing only: '+R.bearing+'° ('+card(R.bearing)+'), '+fmtD(R.straight_m)+' to the car pin.</b> This is a compass bearing, not an off-track path: it ignores cliffs, creeks and scrub. Use it only to orient yourself.'+(ok?'':' <b>⛔ The straight line crosses Avoid zone '+esc(R.straightAvoid.join(', '))+': do not follow it directly.</b>')+'</div>';}
  return h;}
function render(){if(!panel)return;var s=st,car=ls(LS_CAR,null);
  var seg=function(attr,list,cur){return list.map(function(x){return '<button type="button" class="trr-seg'+(x[0]===cur?' on':'')+'" data-'+attr+'="'+x[0]+'" aria-pressed="'+(x[0]===cur)+'">'+esc(x[1])+'</button>';}).join('');};
  var h='<div class="trr-head"><b>Trail routing</b><span class="trr-sub">on this phone · works offline</span><button type="button" class="trr-min" aria-label="'+(s.min?'Expand':'Collapse')+' trail routing" aria-expanded="'+!s.min+'">'+(s.min?'▴':'▾')+'</button><button type="button" class="trr-x" aria-label="Close trail routing">×</button></div>';
  if(s.arm)h+='<div class="trr-armbar"><span>Tap the map to set the '+({start:'start',end:'destination',car:'car / start pin',back:'position you are at now'}[s.arm])+'.</span><button type="button" data-a="cancel">Cancel</button></div>';
  h+='<div class="trr-body"'+(s.min?' hidden':'')+'>';
  h+='<div class="trr-msg" role="status"'+(s.msg?'':' hidden')+'>'+esc(s.msg||'')+'</div><div class="trr-res">'+resultHtml(s.last)+'</div>'+(s.last?'<div class="trr-opts">Route options</div>':'');
  h+='<div class="trr-row" role="group" aria-label="Mode">'+seg('mode',[['4wd','4WD'],['bike','Trail bike'],['mtb','MTB / Push bike'],['walk','Bushwalk']],s.mode)+'</div>';
  h+='<div class="trr-row" role="group" aria-label="Preference">'+seg('pref',[['shortest','Shortest'],['easiest','Easiest']],s.pref)+'<label class="trr-cap">Max grade <select data-a="cap" aria-label="Maximum grade">'+CAPL.map(function(l,i){return '<option value="'+i+'"'+(i===s.cap?' selected':'')+'>'+l+'</option>';}).join('')+'</select></label></div>';
  h+='<div class="trr-pt"><span class="trr-dot trr-a">A</span><span class="trr-lbl">'+(s.start?esc(s.start.label):'Start: not set')+'</span></div><div class="trr-row"><button type="button" data-a="gps">Use my GPS</button><button type="button" data-a="tapstart">Tap start on map</button></div>';
  h+='<div class="trr-pt"><span class="trr-dot trr-b">B</span><span class="trr-lbl">'+(s.end?esc(s.end.label):'Destination: tap the map or use Route here on a track or hotspot')+'</span></div><div class="trr-row"><button type="button" data-a="tapend">Tap destination</button><button type="button" class="trr-go" data-a="route"'+(s.start&&s.end&&!s.busy?'':' disabled')+'>Route</button><button type="button" data-a="clear">Clear</button></div>';
  h+='<div class="trr-row trr-back"><button type="button" data-a="savecar">🚗 Save car / start pin</button><button type="button" class="trr-gmb" data-a="back"'+(car?'':' disabled')+'>↩ Get Me Back</button>'+(car?'<button type="button" data-a="delcar" aria-label="Delete the saved car pin">Delete pin</button>':'')+'</div>';
  h+='<div class="trr-note">'+(car?'Car pin saved '+new Date(car.t).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',hour:'numeric',minute:'2-digit',day:'numeric',month:'short'})+' (AEST), stored on this phone only.':'The car pin is stored on this phone only (never uploaded).')+'</div>';
  h+='<div class="trr-note">Routes follow mapped '+esc(MODES[s.mode].what)+'. Avoid zones are a hard no-go. '+(window.gfTrails&&gfTrails.staleHtml?gfTrails.staleHtml():'')+'</div>'+(window.gfSrc?gfSrc(['qpws_tr','qroads','osm_tr','dem','avoid_ga']):'')+'</div>';
  var sc=panel.querySelector('.trr-body'),keep=sc?sc.scrollTop:0;panel.innerHTML=h;var nb=panel.querySelector('.trr-body');if(nb)nb.scrollTop=st.scrollTop0?0:keep;st.scrollTop0=false;}
function onPanel(e){var b=e.target.closest('button');if(!b)return;
  if(b.classList.contains('trr-x'))return close();if(b.classList.contains('trr-min')){st.min=!st.min;render();return;}
  if(b.dataset.mode){st.mode=b.dataset.mode;savePref();showTracks();if(st.start&&st.end&&!st.back)route();else render();return;}
  if(b.dataset.pref){st.pref=b.dataset.pref;savePref();if(st.start&&st.end&&!st.back)route();else render();return;}
  var a=b.dataset.a;if(a==='cancel')arm(null);else if(a==='gps')useGps(false).then(function(ok){if(ok&&st.end)route();});else if(a==='tapstart')arm('start');else if(a==='tapend')arm('end');
  else if(a==='route')route();else if(a==='clear'){st.last=null;st.end=null;st.back=false;clearMap();msg('');render();}
  else if(a==='savecar')saveCarGps();else if(a==='back')getMeBack();else if(a==='delcar'){lsSet(LS_CAR,null);drawCar();render();}}
function onChange(e){if(e.target.dataset.a==='cap'){st.cap=+e.target.value;savePref();if(st.start&&st.end&&!st.back)route();else render();}}
function showTracks(){if(!window.gfTrails)return;var m=M();if(m&&m.getZoom()<11)m.jumpTo({center:m.getCenter(),zoom:11});gfTrails.open(MODES[st.mode].types,{replace:true,suppressFloatingPanel:true}).catch(function(){});}
/* phones: the sheet never covers the map control column (zoom, GPS, layer and key buttons) */
function fitSheet(){if(!panel)return;if(!phone()){panel.style.maxHeight='';return;}var c=document.querySelector('.maplibregl-ctrl-top-right'),bot=0;if(c)[].forEach.call(c.children,function(k){var r=k.getBoundingClientRect();if(r.height>0&&r.bottom>bot)bot=r.bottom;});
  panel.style.maxHeight=Math.round(Math.max(innerHeight*0.36,Math.min(innerHeight*0.56,innerHeight-bot-10)))+'px';}
function init(){if(inited||!M())return;inited=true;M().on('click',onMapClick);drawCar();addEventListener('resize',fitSheet);}
function open(mode){init();if(mode&&MODES[mode]){st.mode=mode;savePref();}
  if(window.gfRoute&&gfRoute.isOpen&&gfRoute.isOpen())gfRoute.close();var ep=document.getElementById('earth-panel');if(ep){ep.hidden=true;document.body.classList.remove('earth-open');}
  var tl=document.getElementById('trail-legend');if(tl){tl.hidden=true;document.body.classList.remove('trails-legend');}
  if(!panel){panel=document.createElement('div');panel.id='trr-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Trail routing');document.body.appendChild(panel);panel.addEventListener('click',onPanel);panel.addEventListener('change',onChange);}
  panel.hidden=false;st.min=false;document.body.classList.add('trr-open');fitSheet();showTracks();deps();render();
  if(!st.start)useGps(true);window.__trrOpen=true;return Promise.resolve(true);}
function close(){if(panel)panel.hidden=true;arm(null);document.body.classList.remove('trr-open');window.__trrOpen=false;}
function isOpen(){return !!(panel&&!panel.hidden);}
/* Route-here buttons (trail popups, hotspot sheet): delegated, so popups need no wiring */
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-trr-here],[data-trr-cell]');if(!b)return;e.preventDefault();e.stopPropagation();var c=null;
  if(b.dataset.lon)c=[+b.dataset.lon,+b.dataset.lat];else if(b.dataset.trrCell){var C=window.gfRouteCentroids&&gfRouteCentroids[b.dataset.trrCell];c=C||lastTap;}
  if(!c){open();msg('Could not find that spot\'s position: tap the destination on the map.');arm('end');return;}here(c,b.dataset.label||null,b.dataset.trrMode||null);},true);
window.gfTrailRouteButton=function(p){if(!p||!p.id)return '';return '<div class="trr-here-wrap"><button type="button" class="trr-here" data-trr-cell="'+esc(p.id)+'" data-label="'+esc((p.material||'Site')+' ('+p.id+')')+'">🥾 Trail route here</button></div>';};
window.gfTrailRouter={open:open,close:close,isOpen:isOpen,compute:compute,route:route,here:here,
  setStart:function(c,l){st.start={c:c,label:l||'Start '+c[1].toFixed(5)+', '+c[0].toFixed(5),src:'tap'};render();},setEnd:function(c,l){st.end={c:c,label:l||'Destination '+c[1].toFixed(5)+', '+c[0].toFixed(5),src:'tap'};render();},
  setMode:function(m){if(MODES[m]){st.mode=m;savePref();render();}},setPref:function(p){st.pref=p==='easiest'?'easiest':'shortest';savePref();render();},setCap:function(c){st.cap=Math.max(0,Math.min(3,c|0));savePref();render();},
  saveCar:saveCar,saveCarGps:saveCarGps,car:function(){return ls(LS_CAR,null);},clearCar:function(){lsSet(LS_CAR,null);drawCar();render();},getMeBack:getMeBack,useGps:useGps,
  last:function(){return st.last;},state:function(){return st;},eatClick:eatClick,MODES:MODES,CAPL:CAPL,SNAP_M:SNAP_M,V:V};
window.gfTrr={eatClick:eatClick,access:access,SOFT_W:SOFT_W};
window.__trrReady=true;
})();
