/* GeoFossick Favourite lists (v=20270102a). Personal and display only: saved spots never feed scores or the composite probability surfaces.
   Stored on this phone in IndexedDB 'fossick-personal' (stores favlists and favspots, via personal.js), next to the find log and saved searches; works offline.
   Each spot keeps a snapshot (name, type, coordinates, score, source ids, data-as-of) from the moment it was saved, and is flagged if the source has changed since.
   Opening a list plots its spots with the same numbered pins (areamap.js), fits the map, and keeps a synced list with tap-to-sheet. No network code, no polling. */
(function(){
'use strict';
var V='20270102a',panel=null,cur=null,SEL=null,confirmDel=null;
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function script(s){return new Promise(function(ok,no){var e=document.createElement('script');e.src=s;e.onload=ok;e.onerror=function(){no(new Error('could not load '+s));};document.head.appendChild(e);});}
function P(){return window.gfPersonal?Promise.resolve(window.gfPersonal):script('personal.js?v='+V).then(function(){return window.gfPersonal;});}
function pins(){return window.gfPins?Promise.resolve():script('areamap.js?v='+V);}
function lists(){return P().then(function(p){return p.all('favlists');}).then(function(L){return L.sort(function(a,b){return a.ord-b.ord||a.created-b.created;});});}
function spots(){return P().then(function(p){return p.all('favspots');}).then(function(S){var m={};S.forEach(function(s){m[s.spot_id]=s;});return m;});}
function dt(t){return new Date(t).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'});}
function newList(name){return Promise.all([P(),lists()]).then(function(x){var p=x[0],L=x[1],o={list_id:p.ulid(),name:String(name||'').trim()||'New list',ord:L.length?L[L.length-1].ord+1:0,spot_ids:[],created:Date.now(),updated:Date.now()};return p.write([{s:'favlists',put:o}]).then(function(){return o;});});}
function renameList(id,name){return Promise.all([P(),lists()]).then(function(x){var L=x[1].find(function(l){return l.list_id===id;});if(!L)return;L.name=String(name||'').trim()||L.name;L.updated=Date.now();return x[0].write([{s:'favlists',put:L}]);});}
function deleteList(id){return Promise.all([P(),lists(),spots()]).then(function(x){var p=x[0],L=x[1],S=x[2],ops=[{s:'favlists',del:id}],rest=L.filter(function(l){return l.list_id!==id;}),used={};rest.forEach(function(l){l.spot_ids.forEach(function(s){used[s]=1;});});
  Object.keys(S).forEach(function(k){if(!used[k])ops.push({s:'favspots',del:k});});return p.write(ops);});}
function moveList(id,d){return Promise.all([P(),lists()]).then(function(x){var L=x[1],i=L.findIndex(function(l){return l.list_id===id;}),j=i+d;if(i<0||j<0||j>=L.length)return;var t=L[i];L[i]=L[j];L[j]=t;return x[0].write(L.map(function(l,k){l.ord=k;return {s:'favlists',put:l};}));});}
/* manual order only matters for spots without a saved score (scored spots are numbered by score), so ▲▼ swap with the nearest unscored neighbour */
function moveSpot(lid,sid,d){return Promise.all([P(),lists(),spots()]).then(function(x){var L=x[1].find(function(l){return l.list_id===lid;}),S=x[2];if(!L)return;var i=L.spot_ids.indexOf(sid);if(i<0)return;
  var j=i+d;while(j>=0&&j<L.spot_ids.length&&S[L.spot_ids[j]]&&S[L.spot_ids[j]].snap.score!=null)j+=d;if(j<0||j>=L.spot_ids.length)return;L.spot_ids[i]=L.spot_ids[j];L.spot_ids[j]=sid;L.updated=Date.now();return x[0].write([{s:'favlists',put:L}]);});}
/* membership: add/remove one spot to/from one list; the spot record is written on first add and removed when no list holds it */
function setMember(lid,snap,on){return Promise.all([P(),lists(),spots()]).then(function(x){var p=x[0],L=x[1].find(function(l){return l.list_id===lid;}),S=x[2],ops=[];if(!L)return;var has=L.spot_ids.indexOf(snap.id)>=0;
  if(on&&!has){L.spot_ids.push(snap.id);if(!S[snap.id])ops.push({s:'favspots',put:{spot_id:snap.id,snap:snap,saved_at:Date.now()}});}
  if(!on&&has){L.spot_ids=L.spot_ids.filter(function(s){return s!==snap.id;});var still=x[1].some(function(l){return l.list_id!==lid&&l.spot_ids.indexOf(snap.id)>=0;});if(!still)ops.push({s:'favspots',del:snap.id});}
  L.updated=Date.now();ops.push({s:'favlists',put:L});return p.write(ops);});}
function ensurePanel(){if(panel)return panel;panel=document.createElement('div');panel.id='fav-panel';panel.className='fav-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Favourite lists');panel.hidden=true;
  panel.innerHTML='<div class="ar-head"><b>☆ Favourite lists</b><button type="button" class="ar-x" data-f="close" aria-label="Close">×</button></div><div class="fv-body"></div>';document.body.appendChild(panel);
  panel.addEventListener('click',onClick);panel.addEventListener('change',onChange);return panel;}
function show(h){ensurePanel();panel.hidden=false;document.body.classList.add('fav-open');panel.querySelector('.fv-body').innerHTML=h;}
function close(){if(panel)panel.hidden=true;document.body.classList.remove('fav-open');cur=null;SEL=null;if(window.gfPins)gfPins.clear('fav');window.__favOpen=null;}
var pending=null;
/* chooser: tick the lists this spot belongs to, or make a new list */
function save(snap,anchor){pending=snap;if(window.gfArea&&gfArea.isOpen&&gfArea.isOpen()){}return Promise.all([lists(),spots()]).then(function(x){var L=x[0],S=x[1],had=S[snap.id];
  var h='<div class="fv-save"><p><b>Save:</b> '+esc(snap.name)+'</p><p class="ar-note">Personal and display only. Saved on this phone with a snapshot of the name, type, coordinates, score, source and data-as-of.'+(had?' First saved on '+dt(had.saved_at)+'.':'')+'</p>';
  h+=L.length?'<ul class="fv-ul">'+L.map(function(l){var on=l.spot_ids.indexOf(snap.id)>=0;return '<li><label class="ar-tick"><input type="checkbox" data-mem="'+esc(l.list_id)+'"'+(on?' checked':'')+'> '+esc(l.name)+' <small>('+l.spot_ids.length+')</small></label></li>';}).join('')+'</ul>':'<p class="ar-none">No lists yet. Make one below.</p>';
  h+='<div class="fv-new"><label for="fv-nm">New list</label><input id="fv-nm" type="text" maxlength="60" placeholder="e.g. Gympie gold"><button type="button" class="ar-act" data-f="create-add">Create and add</button></div><div class="ar-acts"><button type="button" class="ar-act" data-f="home">Manage lists</button><button type="button" class="ar-act" data-f="close">Done</button></div></div>';
  show(h);window.__favSaving=snap.id;});}
function home(){confirmDel=null;return lists().then(function(L){var h='<div class="fv-home"><p class="ar-note">Lists live only on this phone (IndexedDB fossick-personal). Opening a list plots its spots on the map.</p>';
  h+=L.length?'<ol class="fv-lists">'+L.map(function(l,i){return '<li class="fv-li" data-list="'+esc(l.list_id)+'"><div class="fv-ln"><b>'+esc(l.name)+'</b> <small>'+l.spot_ids.length+' spot'+(l.spot_ids.length===1?'':'s')+'</small></div><div class="ar-acts">'+
      '<button type="button" class="ar-act" data-f="open" data-id="'+esc(l.list_id)+'">Open</button><button type="button" class="ar-act" data-f="rename" data-id="'+esc(l.list_id)+'">Rename</button>'+
      '<button type="button" class="ar-act" data-f="up" data-id="'+esc(l.list_id)+'"'+(i?'':' disabled')+' aria-label="Move list up">▲</button><button type="button" class="ar-act" data-f="down" data-id="'+esc(l.list_id)+'"'+(i<L.length-1?'':' disabled')+' aria-label="Move list down">▼</button>'+
      '<button type="button" class="ar-act fv-del" data-f="del" data-id="'+esc(l.list_id)+'">Delete</button></div></li>';}).join('')+'</ol>':'<p class="ar-none">No lists yet.</p>';
  h+='<div class="fv-new"><label for="fv-nm">New list</label><input id="fv-nm" type="text" maxlength="60" placeholder="e.g. fossils"><button type="button" class="ar-act" data-f="create">Create</button></div></div>';show(h);window.__favHome=L.length;});}
function HB(){try{return typeof HOT_BY_ID!=='undefined'?HOT_BY_ID:null;}catch(e){return null;}}
function changed(s){var sn=s.snap,why=null;if(/^h:/.test(sn.id)&&HB()){var h=HB()[sn.id.slice(2)];if(h&&sn.score!=null&&h.score!==sn.score)why='model score now '+h.score+' (was '+sn.score+')';if(!h){var gi=window.gfGrid&&gfGrid.indexSync();if(!gi||!gi.cells.some(function(r){return r[0]===sn.id.slice(2);}))why='this model cell is no longer in the data';}}
  if(!why&&window.GF_SRC&&sn.src){(sn.src||[]).forEach(function(id){var x=GF_SRC[id];if(x&&x.asof&&new Date(x.asof+'T00:00:00').getTime()>s.saved_at)why='source "'+x.n+'" updated '+x.asof+' since you saved';});}return why;}
function order(L,S){var it=L.spot_ids.map(function(id,i){return {s:S[id],i:i};}).filter(function(x){return x.s;});var sc=it.filter(function(x){return x.s.snap.score!=null;}).sort(function(a,b){return b.s.snap.score-a.s.snap.score||a.i-b.i;}),un=it.filter(function(x){return x.s.snap.score==null;});return sc.concat(un).map(function(x){return x.s;});}
function legal(sn){var lg=sn.legal||(HB()&&/^h:/.test(sn.id)&&HB()[sn.id.slice(2)]?HB()[sn.id.slice(2)].legal:null);if(!lg||!lg.length)return '<div class="ar-unk">Tenure not saved with this spot. Check the land manager before going in; protected land is observe and identify only.</div>';
  return lg.map(function(l){var priv=/private|freehold/i.test(l),lease=/lease|mining tenure/i.test(l),prot=/park|forest|reserve|conservation/i.test(l);if(!priv&&!lease&&!prot)return '<div class="ar-unk">Tenure: '+esc(l)+'.</div>';
    /* 20270102a geology H1: the observe-only sentence is for protected land only; private land and leases get the permission sentence */
    var gpa=/designated|general permission/i.test(l),mt=/mining tenure|mining lease|mining claim/i.test(l);
    return '<div class="gf-protect ar-tl'+(priv?' gf-private':lease?' gf-lease':'')+'" role="note" data-nodismiss="1">'+(priv?'🏠':lease?'📄':'🛡')+' <b>'+esc(l)+'</b>: '+(gpa?'Queensland fossicking rules and licence apply; check the area\'s conditions.':prot?'Observe and identify only, specimen removal prohibited.':priv?"Landholder's permission needed.":mt?"Mining tenure holder's permission needed.":"Leaseholder's permission needed.")+'</div>';}).join('');}
function openList(id){return Promise.all([lists(),spots(),pins()]).then(function(x){var L=x[0].find(function(l){return l.list_id===id;}),S=x[1];if(!L)return home();cur={L:L,items:order(L,S)};
  if(window.gfArea&&gfArea.isOpen&&gfArea.isOpen())gfArea.close();
  var d={pins:cur.items.map(function(s,i){return {id:'fv:'+s.spot_id,num:String(i+1),type:s.snap.type||'spot',c:s.snap.c,sk:i};}),zones:[],lines:[],ticks:[]};
  gfPins.onSelect(function(pid,from){sel(pid,from);});gfPins.render('fav',d);
  var un=cur.items.filter(function(x){return x.snap.score==null;}).map(function(x){return x.spot_id;});
  var h='<div class="fv-open"><div class="ar-acts"><button type="button" class="ar-act" data-f="home">◀ All lists</button></div><h4>'+esc(L.name)+'</h4><div class="ar-sheet" hidden></div>';
  h+=cur.items.length?'<ol class="ar-list fv-spots">'+cur.items.map(function(s,i){var ch=changed(s);return '<li class="ar-rec ar-pinrow" data-pin="fv:'+esc(s.spot_id)+'"><button type="button" class="ar-sel" data-f="sel" data-id="fv:'+esc(s.spot_id)+'"><span class="ar-rk">'+(i+1)+'</span><span class="ar-hn">'+(window.gfPins?gfPins.swatch(s.snap.type||'spot'):'')+' <b>'+esc(s.snap.name)+'</b>'+(s.snap.score!=null?' · score '+s.snap.score:'')+'<br><small>saved on '+dt(s.saved_at)+'</small>'+(ch?' <span class="gf-stale">⚠ changed since saved</span>':'')+'</span></button>'+
      '<div class="ar-acts">'+(s.snap.score!=null?'<span class="ar-note fv-bysc">numbered by score</span>':'<button type="button" class="ar-act" data-f="sup" data-id="'+esc(s.spot_id)+'"'+(un.indexOf(s.spot_id)>0?'':' disabled')+' aria-label="Move spot up">▲</button><button type="button" class="ar-act" data-f="sdown" data-id="'+esc(s.spot_id)+'"'+(un.indexOf(s.spot_id)<un.length-1?'':' disabled')+' aria-label="Move spot down">▼</button>')+'<button type="button" class="ar-act" data-f="rm" data-id="'+esc(s.spot_id)+'">Remove from list</button></div></li>';}).join('')+'</ol>':'<p class="ar-none">This list is empty.</p>';
  h+='<p class="ar-note">Numbered by saved score where a spot has one, then in your manual order (▲▼) for spots without a score. Display only: favourites never change any score or the probability surfaces. Avoid zones never hide these pins.</p></div>';show(h);
  if(map.setPadding)map.setPadding({top:0,bottom:0,left:0,right:0}); /* a padded flyTo elsewhere leaves padding on the camera, which fitBounds adds to */
  if(cur.items.length){var b=[999,999,-999,-999];cur.items.forEach(function(s){var c=s.snap.c;b=[Math.min(b[0],c[0]),Math.min(b[1],c[1]),Math.max(b[2],c[0]),Math.max(b[3],c[1])];});
    if(b[2]-b[0]<0.002&&b[3]-b[1]<0.002)map.jumpTo({center:[(b[0]+b[2])/2,(b[1]+b[3])/2],zoom:Math.max(map.getZoom(),14)});else map.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding:{top:40,bottom:padB(),left:30,right:window.matchMedia('(max-width: 700px)').matches?60:420},duration:0,maxZoom:15});}
  window.__favOpen={id:L.list_id,n:cur.items.length,order:cur.items.map(function(s){return s.spot_id;})};});}
function sel(pid,from){if(!cur||!panel)return;var s=cur.items.find(function(x){return 'fv:'+x.spot_id===pid;});if(!s)return;SEL=pid;gfPins.select(pid,s.snap.c);var sn=s.snap,ch=changed(s),sh=panel.querySelector('.ar-sheet');
  if(sh){sh.hidden=false;sh.innerHTML='<div class="ar-sh-h"><b>Saved spot</b><button type="button" class="ar-sh-x" data-f="shx" aria-label="Close details">×</button></div><div class="ar-sheet-b" data-sheet="'+esc(pid)+'"><h4>'+esc(sn.name)+'</h4><p>'+esc(sn.kind||'')+(sn.score!=null?' · score at save '+sn.score:'')+' · '+sn.c[1].toFixed(5)+', '+sn.c[0].toFixed(5)+'</p><p>Saved on '+dt(s.saved_at)+'. Data as of (at save): '+esc(sn.asof||'not recorded')+'.'+(ch?' <span class="gf-stale">⚠ '+esc(ch)+'</span>':' No change detected since you saved.')+'</p>'+
    '<div class="ar-acts">'+(/^h:/.test(sn.id)?'<button type="button" class="rt-here ar-act" data-cell="'+esc(sn.id.slice(2))+'">Route to</button>':'')+'<button type="button" class="ar-act ar-fav" data-fav="'+esc(JSON.stringify(sn))+'">☆ Lists</button></div>'+legal(sn)+(window.gfSrc?gfSrc(sn.src&&sn.src.length?sn.src:['user'],{date:dt(s.saved_at)}):'')+'</div>';}
  panel.querySelectorAll('.ar-on').forEach(function(e){e.classList.remove('ar-on');});var row=panel.querySelector('[data-pin="'+pid+'"]');if(row){row.classList.add('ar-on');if(from==='map'&&row.scrollIntoView)row.scrollIntoView({block:'nearest'});}
  if(from==='list'){var ph=window.matchMedia('(max-width: 700px)').matches;map.flyTo({center:sn.c,zoom:Math.max(map.getZoom(),14),padding:{top:40,bottom:padB(),left:20,right:ph?60:420},duration:900});}window.__favSel={id:pid,from:from,row:!!row};}
function padB(){var c=map.getCanvas().getBoundingClientRect(),r=panel&&!panel.hidden?panel.getBoundingClientRect():null;if(!r||!window.matchMedia('(max-width: 700px)').matches)return 40;return Math.max(20,Math.min(Math.round(c.bottom-r.top)+20,Math.round(c.height*0.6)));}
function val(){var e=panel&&panel.querySelector('#fv-nm');return e?e.value:'';}
function onClick(e){var t=e.target.closest('button');if(!t||!panel.contains(t))return;var f=t.dataset.f,id=t.dataset.id;
  if(t.dataset.fav){save(JSON.parse(t.dataset.fav));return;}
  if(f==='close')return close();if(f==='home')return home();
  if(f==='create')return newList(val()).then(home);
  if(f==='create-add'){var sn=pending;return newList(val()).then(function(l){return setMember(l.list_id,sn,true);}).then(function(){return save(sn);});}
  if(f==='open')return openList(id);
  if(f==='rename'){var li=t.closest('.fv-li'),nm=li.querySelector('.fv-ln b').textContent;li.querySelector('.fv-ln').innerHTML='<input type="text" class="fv-rn" maxlength="60" value="'+esc(nm)+'" aria-label="New name"><button type="button" class="ar-act" data-f="rename-ok" data-id="'+esc(id)+'">Save name</button>';var inp=li.querySelector('.fv-rn');if(inp)inp.focus();return;}
  if(f==='rename-ok'){var v=t.parentNode.querySelector('.fv-rn').value;return renameList(id,v).then(home);}
  if(f==='up'||f==='down')return moveList(id,f==='up'?-1:1).then(home);
  if(f==='del'){var li2=t.closest('.fv-li');confirmDel=id;var box=document.createElement('div');box.className='fv-confirm';box.setAttribute('role','alertdialog');box.innerHTML='<p>Delete this list? Spots that are in no other list are removed too. This cannot be undone.</p><div class="ar-acts"><button type="button" class="ar-act fv-del" data-f="del-ok" data-id="'+esc(id)+'">Yes, delete</button><button type="button" class="ar-act" data-f="home">Cancel</button></div>';li2.appendChild(box);return;}
  if(f==='del-ok'){if(confirmDel!==id)return;return deleteList(id).then(home);}
  if(f==='sel')return sel(id,'list');if(f==='shx'){var sh=panel.querySelector('.ar-sheet');if(sh){sh.hidden=true;sh.innerHTML='';}SEL=null;gfPins.select(null,null);return;}
  if(f==='sup'||f==='sdown'){var lid=cur.L.list_id;return moveSpot(lid,id,f==='sup'?-1:1).then(function(){return openList(lid);});}
  if(f==='rm'){var lid2=cur.L.list_id;return spots().then(function(S){var s=S[id];return setMember(lid2,s?s.snap:{id:id},false);}).then(function(){return openList(lid2);});}}
function onChange(e){var t=e.target;if(t.dataset.mem&&pending){setMember(t.dataset.mem,pending,t.checked).then(function(){return save(pending);});}}
window.gfFavs={save:save,open:function(){return home();},openList:openList,close:close,lists:lists,spots:spots,newList:newList,renameList:renameList,deleteList:deleteList,moveList:moveList,moveSpot:moveSpot,setMember:setMember,isOpen:function(){return !!panel&&!panel.hidden;}};
})();
