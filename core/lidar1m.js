/* GeoFossick 1 m LiDAR corridor packs, on-device (v=20270102a).
   data/lidar_corridors.json lists 1024 x 1024 px (~1 km) Float32 LERC chunks from the State of Queensland QldDem ImageServer, each locked
   (esriMosaicLockRaster) to ONE of the 9 verified CC BY 4.0 captures that service serves. The 11 link-only / restricted entries and
   DEM_TimeSeries_AllUsers (CC BY-NC) are never requested. 10 verified captures that QldDem does not serve are listed as ELVIS-order-only.
   Downloads are optional, one corridor at a time, on a tap, into Cache Storage "gf-lidar-1m", checked against the 5 GB offline budget.
   Hillshade, slope and micro-relief + depression candidates are computed on the phone (core/lidar_worker.js) from the cached elevation:
   no pre-baked hillshade or slope raster exists anywhere. Zero background polling: work happens on a tap or on map moveend while a mode is on. */
(function (G) {
  'use strict';
  var V = '20270102a', CACHE = 'gf-lidar-1m', BUDGET = 5368709120, MAXSHOW = 6, MINZ = 13;
  var D = null, DP = null, byKey = null, mode = 'off', shown = new Map(), worker = null, wq = {}, wid = 0, busy = {}, dl = null;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function load() {
    if (DP) return DP;
    DP = fetch('data/lidar_corridors.json?v=' + V).then(function (r) { if (!r.ok) throw new Error('lidar_corridors HTTP ' + r.status); return r.json(); }).then(function (d) {
      D = d; byKey = new Map(); d.corridors.forEach(function (c) { c.chunks.forEach(function (k) { byKey.set(k[0] + ',' + k[1], { ix: k[0], iy: k[1], rid: k[2], corr: c.id }); }); }); restoreLidar();
      return d;
    }).catch(function (e) { DP = null; throw e; });
    return DP;
  }
  function chunkUrl(ix, iy, rid) {
    var CH = D.meta.chunk_m3857, x0 = ix * CH, y0 = iy * CH, mr = encodeURIComponent(JSON.stringify({ mosaicMethod: 'esriMosaicLockRaster', lockRasterIds: [rid] }));
    return D.meta.service + '/exportImage?bbox=' + x0.toFixed(2) + ',' + y0.toFixed(2) + ',' + (x0 + CH).toFixed(2) + ',' + (y0 + CH).toFixed(2) + '&bboxSR=3857&imageSR=3857&size=' + D.meta.px + ',' + D.meta.px +
      '&format=lerc&pixelType=F32&noData=-9999&compressionTolerance=0.01&interpolation=RSP_BilinearInterpolation&mosaicRule=' + mr + '&f=image';
  }
  function verified(rid) { var s = D.meta.served; for (var k in s) if (s[k].rasters.some(function (r) { return r[0] === rid; })) return k; return null; }
  function capOf(rid) { var k = verified(rid); return k ? D.meta.served[k] : null; }
  var RM = 20037508.342789244;
  function inv(x, y) { return [x / RM * 180, 180 / Math.PI * (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2)]; }
  function fwd(lon, lat) { return [lon * RM / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137]; }
  function fetchChunk(c, signal) {
    if (!verified(c.rid)) return Promise.reject(new Error('raster ' + c.rid + ' is not a verified CC BY 4.0 capture'));
    var u = chunkUrl(c.ix, c.iy, c.rid);
    return caches.open(CACHE).then(function (cache) {
      return cache.match(u).then(function (hit) {
        if (hit) return hit.arrayBuffer();
        return fetch(u, { signal: signal, mode: 'cors' }).then(function (r) {
          if (!r.ok) throw new Error('QldDem HTTP ' + r.status);
          return r.arrayBuffer().then(function (ab) {
            var h = new Uint8Array(ab, 0, Math.min(10, ab.byteLength)), sig = String.fromCharCode.apply(null, h);
            if (sig.indexOf('CntZImage') !== 0 && sig.indexOf('Lerc2') !== 0) throw new Error('QldDem returned no elevation for this chunk');
            return cache.put(u, new Response(ab, { headers: { 'Content-Type': 'application/octet-stream', 'X-GF-Bytes': String(ab.byteLength) } })).then(function () { bump(c.corr, ab.byteLength); return ab; });
          });
        });
      });
    });
  }
  function cached(c) { return caches.open(CACHE).then(function (cache) { return cache.match(chunkUrl(c.ix, c.iy, c.rid)); }); }
  function stored() { try { return JSON.parse(localStorage.getItem('gf-l1m-bytes') || '{}'); } catch (_) { return {}; } }
  function bump(corr, n) { var s = stored(); s[corr] = (s[corr] || 0) + n; try { localStorage.setItem('gf-l1m-bytes', JSON.stringify(s)); } catch (_) {} }
  function totalStored() { var s = stored(), t = 0; for (var k in s) t += s[k]; return t; }
  function mb(n) { return n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : Math.round(n / 1e6) + ' MB'; }
  /* ---------- download / delete a corridor (on a tap only) ---------- */
  /* 20270102a: size preview before a LiDAR pack download (core/dlpreview.js) */
  function preview(id) {
    var PV = window.gfDlPreview, c = D && D.corridors.find(function (x) { return x.id === id; }); if (!PV || !c) return Promise.resolve(true);
    return PV.confirm({ title: '1 m LiDAR: ' + (c.name || c.id), tiles: c.est_bytes, features: 0, places: 0, counts: { tiles: c.chunks.length, features: 0, places: 0 },
      basis: { tiles: '1 m LiDAR elevation chunks, average size from a sample of ' + (c.size_sample || 'several') + ' chunks', features: 'None', places: 'None' }, note: 'State of Queensland QldDem, CC BY 4.0.' });
  }
  function download(id) {
    if (dl) return; var c = D.corridors.find(function (x) { return x.id === id; }); if (!c) return;
    var est = c.est_bytes;
    var gate = navigator.storage && navigator.storage.estimate ? navigator.storage.estimate() : Promise.resolve({ usage: 0 });
    gate.then(function (e) {
      if ((e.usage || 0) + est > BUDGET) { status(id, 'Not enough room: this pack (' + mb(est) + ') would take GeoFossick past the 5 GB offline budget. Delete another pack first.'); return; }
      var ac = new AbortController(), todo = c.chunks.map(function (k) { return { ix: k[0], iy: k[1], rid: k[2], corr: c.id }; }), done = 0, fail = 0, i = 0;
      dl = { id: id, ac: ac }; render();
      function next() {
        if (ac.signal.aborted || i >= todo.length) return Promise.resolve();
        var k = todo[i++];
        return fetchChunk(k, ac.signal).then(function () { done++; }, function () { if (!ac.signal.aborted) fail++; }).then(function () { status(id, 'Downloading ' + done + ' / ' + todo.length + ' chunks' + (fail ? ' (' + fail + ' failed, tap Download again to retry)' : '')); return next(); });
      }
      Promise.all([next(), next(), next()]).then(function () {
        dl = null; status(id, ac.signal.aborted ? 'Stopped. ' + done + ' chunks kept.' : 'Done: ' + done + ' of ' + todo.length + ' chunks on this phone' + (fail ? ', ' + fail + ' failed (retry)' : '') + '.'); render(); refresh();
      });
    });
  }
  function remove(id) {
    var c = D.corridors.find(function (x) { return x.id === id; }); if (!c) return;
    caches.open(CACHE).then(function (cache) { return Promise.all(c.chunks.map(function (k) {
        var shared = D.corridors.some(function (o) { return o.id !== id && o.chunks.some(function (q) { return q[0] === k[0] && q[1] === k[1] && q[2] === k[2]; }); });
        return shared ? false : cache.delete(chunkUrl(k[0], k[1], k[2]));
      })); }).then(function () {
      if (id.indexOf('qld_') === 0) {
        var st = lidRead(); delete st[id]; try { lidWrite(st); } catch (e) {}
        D.corridors = D.corridors.filter(function (o) { return o.id !== id; });
        c.chunks.forEach(function (k) { var key = k[0] + ',' + k[1], cur = byKey.get(key); if (cur && cur.corr === id) { byKey.delete(key); D.corridors.some(function (o) { var q = o.chunks.find(function (z) { return z[0] === k[0] && z[1] === k[1]; }); if (q) { byKey.set(key, { ix: q[0], iy: q[1], rid: q[2], corr: o.id }); return true; } return false; }); } });
      }
      var s = stored(); delete s[id]; try { localStorage.setItem('gf-l1m-bytes', JSON.stringify(s)); } catch (_) {} status(id, 'Deleted from this phone.'); render(); clearShown(); refresh();
    });
  }
  /* ---------- on-device rendering ---------- */
  function getWorker() { if (!worker) { worker = new Worker('core/lidar_worker.js?v=' + V); worker.onmessage = function (e) { var cb = wq[e.data.id]; delete wq[e.data.id]; if (cb) cb(e.data); }; } return worker; }
  function analyse(c, ab) {
    var CH = D.meta.chunk_m3857, lat = inv(0, (c.iy + 0.5) * CH)[1];
    return new Promise(function (res) { var id = ++wid; wq[id] = res; getWorker().postMessage({ id: id, buf: ab, mode: mode, px: CH / D.meta.px, lat: lat, x0: c.ix * CH, y1: (c.iy + 1) * CH }, [ab]); });
  }
  function corners(c) { var CH = D.meta.chunk_m3857, x0 = c.ix * CH, y0 = c.iy * CH, x1 = x0 + CH, y1 = y0 + CH; return [inv(x0, y1), inv(x1, y1), inv(x1, y0), inv(x0, y0)]; }
  function clearShown() { var m = G.map; shown.forEach(function (v, k) { removeOne(m, k, v); }); shown.clear(); setDets([]); }
  function removeOne(m, k, v) { var id = 'l1m-' + k.replace(',', '_').replace(/-/g, 'm'); try { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); } catch (_) {} if (v && v.url) URL.revokeObjectURL(v.url); }
  var DETS = {};
  function setDets(list) {
    var m = G.map; if (!m) return; var fc = { type: 'FeatureCollection', features: list.map(function (d) { return { type: 'Feature', geometry: { type: 'Point', coordinates: [d.lon, d.lat] }, properties: d }; }) };
    if (!m.getSource('l1m-dets')) {
      m.addSource('l1m-dets', { type: 'geojson', data: fc });
      m.addLayer({ id: 'l1m-dets', type: 'circle', source: 'l1m-dets', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 3, 17, 9], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 2, 'circle-stroke-color': ['case', ['>=', ['get', 'score'], 0.7], '#d6336c', '#f783ac'] } });
      m.on('click', 'l1m-dets', function (e) { var p = e.features[0].properties; new maplibregl.Popup({ maxWidth: '280px', className: 'gf-info-pop' }).setLngLat(e.lngLat).setHTML(detHtml(p)).addTo(m); });
    } else m.getSource('l1m-dets').setData(fc);
  }
  function detHtml(p) {
    var cap = D && capOf(+p.rid);
    return '<div class="gf-item" data-l1m-det="1"><b>Estimated LiDAR depression candidate</b> (score ' + p.score + ')<div class="small">' + p.depth_m + ' m deep · ' + p.area_m2 + ' m² · roundness ' + p.circ + ' · rim ' + p.rim_m + ' m</div>' +
      '<div class="gf-protect" role="note" data-nodismiss="1">⚠ A landform hint, not a confirmed working: could be an old shaft or collapse, a dam, sinkhole or tree throw. Never enter or stand at the edge of an opening.</div>' +
      '<div class="small gf-veg-src">Source: ' + esc(cap ? cap.name : 'QldDem') + ' via QldDem ImageServer, © State of Queensland · Licence: CC BY 4.0 · data_as_of: capture ' + esc(cap && cap.dates ? cap.dates.join(' to ') : '?') + ' · computed on this phone</div></div>';
  }
  var seq = 0;
  function refresh() {
    var m = G.map; if (!m || !D) return; var my = ++seq;
    if (mode === 'off' || m.getZoom() < MINZ) { clearShown(); note(mode === 'off' ? '' : 'Zoom in to level ' + MINZ + ' to see the 1 m LiDAR.'); return; }
    var b = m.getBounds(), CH = D.meta.chunk_m3857, a = fwd(b.getWest(), b.getSouth()), z = fwd(b.getEast(), b.getNorth()), cc = m.getCenter(), cm = fwd(cc.lng, cc.lat), want = [];
    for (var ix = Math.floor(a[0] / CH); ix <= Math.floor(z[0] / CH); ix++) for (var iy = Math.floor(a[1] / CH); iy <= Math.floor(z[1] / CH); iy++) { var c = byKey.get(ix + ',' + iy); if (c) want.push(c); }
    want.sort(function (p, q) { return Math.hypot((p.ix + .5) * CH - cm[0], (p.iy + .5) * CH - cm[1]) - Math.hypot((q.ix + .5) * CH - cm[0], (q.iy + .5) * CH - cm[1]); });
    Promise.all(want.map(function (c) { return cached(c).then(function (h) { return h ? c : null; }); })).then(function (have) {
      if (my !== seq) return; have = have.filter(Boolean).slice(0, MAXSHOW); var keep = new Set(have.map(function (c) { return c.ix + ',' + c.iy + ':' + mode; }));
      shown.forEach(function (v, k) { if (!keep.has(k)) { removeOne(m, k.split(':')[0], v); shown.delete(k); } });
      note(!want.length ? 'No verified CC BY 4.0 1 m LiDAR served here (see the corridor list).' : !have.length ? 'Not on this phone yet: download the corridor or tap "Analyse 1 m here".' : 'Showing ' + have.length + ' km² of 1 m LiDAR, computed on this phone.');
      var dets = [];
      return have.reduce(function (p, c) {
        return p.then(function () {
          var k = c.ix + ',' + c.iy + ':' + mode; if (shown.has(k)) { dets = dets.concat(shown.get(k).dets || []); return; } if (my !== seq || busy[k]) return; busy[k] = 1;
          return cached(c).then(function (r) { return r.arrayBuffer(); }).then(function (ab) { return analyse(c, ab); }).then(function (o) {
            delete busy[k]; if (o.error || o.empty || my !== seq) return;
            var cv = document.createElement('canvas'); cv.width = o.w; cv.height = o.h; cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(o.rgba), o.w, o.h), 0, 0);
            return new Promise(function (res) { cv.toBlob(res, 'image/png'); }).then(function (blob) {
              var url = URL.createObjectURL(blob), id = 'l1m-' + (c.ix + ',' + c.iy).replace(',', '_').replace(/-/g, 'm');
              removeOne(m, c.ix + ',' + c.iy, null);
              m.addSource(id, { type: 'image', url: url, coordinates: corners(c) });
              var before = m.getLayer('ov-hotspot') ? 'ov-hotspot' : undefined; m.addLayer({ id: id, type: 'raster', source: id, paint: { 'raster-opacity': mode === 'hs' ? 0.85 : 0.8, 'raster-fade-duration': 0 } }, before);
              (o.dets || []).forEach(function (d) { d.rid = c.rid; }); shown.set(k, { url: url, dets: o.dets || [] }); dets = dets.concat(o.dets || []);
            });
          }, function () { delete busy[k]; });
        });
      }, Promise.resolve()).then(function () { if (my === seq) setDets(mode === 'lrm' ? dets : []); });
    });
  }
  /* gf statewide lidar: verified CC BY 4.0 footprints; raster identity is checked on user request. */
  var QLP=null,QL=null,qBusy=false;
  function cpLidar(){
   if(QLP)return QLP;
   QLP=fetch('data/qld/lidar-captures.json.gz?v='+V).then(function(r){if(!r.ok)throw new Error('LiDAR catalogue HTTP '+r.status);return r.arrayBuffer();}).then(function(b){
    var u=new Uint8Array(b);
    if(u[0]===31&&u[1]===139)return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
    return JSON.parse(new TextDecoder().decode(u));
   }).then(function(j){QL=j;return j;}).catch(function(e){QLP=null;throw e;});
   return QLP;
  }
  function lidPoint(x,y,c){
   if(x<c.bbox[0]||y<c.bbox[1]||x>c.bbox[2]||y>c.bbox[3])return false;
   function ring(r){var inside=false;for(var i=0,j=r.length-1;i<r.length;j=i++){var a=r[i],b=r[j];if(((a[1]>y)!==(b[1]>y))&&(x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]))inside=!inside;}return inside;}
   return (c.fp||[]).some(function(p){return ring(p[0])&&!p.slice(1).some(ring);});
  }
  function lidRead(){try{return JSON.parse(localStorage.getItem('gf-l1m-qld-v1')||'{}');}catch(e){return {};}}
  function lidWrite(v){localStorage.setItem('gf-l1m-qld-v1',JSON.stringify(v));}
  function restoreLidar(){
   var st=lidRead();
   Object.keys(st).forEach(function(id){
    var c=st[id];if(!c||c.licence!=='CC BY 4.0')return;
    if(D.corridors.some(function(x){return x.id===id;})||!c.chunks.length)return;
    addLidar(c);
   });
  }
  function addLidar(c){
   var old=D.corridors.find(function(x){return x.id===c.id;});
   if(!old){D.corridors.push(c);old=c;}
   c.captureIds.forEach(function(k){
    var cap=c.captureMeta[k];if(!cap||cap.licence!=='CC BY 4.0')return;
    if(!D.meta.served[k])D.meta.served[k]=JSON.parse(JSON.stringify(cap));
    else cap.rasters.forEach(function(r){if(!D.meta.served[k].rasters.some(function(a){return a[0]===r[0];}))D.meta.served[k].rasters.push(r);});
   });
   c.chunks.forEach(function(k){var key=k[0]+','+k[1];if(!byKey.has(key))byKey.set(key,{ix:k[0],iy:k[1],rid:k[2],corr:c.id});});
  }
  async function checkLidar(radius){
   if(qBusy)return null;qBusy=true;
   try{
    await load();await cpLidar();
    var m=G.map,cc=m.getCenter(),p=fwd(cc.lng,cc.lat),CH=D.meta.chunk_m3857,cx=Math.floor(p[0]/CH),cy=Math.floor(p[1]/CH),todo=[],points=[];
    for(var ix=cx-radius;ix<=cx+radius;ix++)for(var iy=cy-radius;iy<=cy+radius;iy++){
     var key=ix+','+iy;if(byKey.has(key))continue;
     var ll=inv((ix+.5)*CH,(iy+.5)*CH);
     var caps=QL.open.filter(function(c){return c.licence==='CC BY 4.0'&&lidPoint(ll[0],ll[1],c);});
     if(caps.length){todo.push({ix:ix,iy:iy,caps:caps});points.push(ll);}
    }
    note('Checking verified LiDAR captures near the map centre…');
    var samples=[];
    if(points.length){
     var r=await fetch(D.meta.service+'/getSamples',{method:'POST',mode:'cors',headers:{'Content-Type':'application/x-www-form-urlencoded'},
       body:new URLSearchParams({geometry:JSON.stringify({points:points,spatialReference:{wkid:4326}}),geometryType:'esriGeometryMultipoint',returnFirstValueOnly:'false',outFields:'name,lowps',f:'json'}).toString()});
     if(!r.ok)throw new Error('QldDem HTTP '+r.status);
     var j=await r.json();if(j.error)throw new Error(j.error.message||'LiDAR service error');samples=j.samples||[];
    }
    var c={id:'qld_'+cx+'_'+cy+'_'+radius,name:'LiDAR near '+cc.lat.toFixed(4)+', '+cc.lng.toFixed(4),n:0,chunks:[],captures:[],captureIds:[],captureMeta:{},avg_chunk_bytes:900000,est_bytes:0};
    todo.forEach(function(t,i){
     for(var k=0;k<t.caps.length;k++){
      var cap=t.caps[k],hit=samples.find(function(a){var at=a.attributes||{};return a.locationId===i&&at.lowps!=null&&Number(at.lowps)<=1.01&&String(at.name||'').toLowerCase()===cap.project.toLowerCase()&&a.value!=null&&a.value!=='NoData'&&isFinite(Number(a.value))&&Number(a.value)> -100;});
      if(!hit)continue;
      c.chunks.push([t.ix,t.iy,hit.rasterId]);
      if(!c.captureMeta[cap.id]){
       c.captureIds.push(cap.id);
       c.captureMeta[cap.id]={rasters:[],name:cap.name,gridM:cap.gridM,dates:cap.dates,licence:'CC BY 4.0',source:cap.source,data_as_of:cap.data_as_of,attribution:'© State of Queensland',metadataUrl:cap.metadataUrl};
       c.captures.push({id:cap.id,name:cap.name,gridM:cap.gridM,dates:cap.dates,licence:'CC BY 4.0',chunks:0});
      }
      if(!c.captureMeta[cap.id].rasters.some(function(a){return a[0]===hit.rasterId;}))c.captureMeta[cap.id].rasters.push([hit.rasterId,cap.project]);
      c.captures.find(function(a){return a.id===cap.id;}).chunks++;
      break;
     }
    });
    c.n=c.chunks.length;
    if(c.n){
     var st=lidRead();st[c.id]=c;lidWrite(st);addLidar(c);
     note('Found '+c.n+' verified CC BY 4.0 LiDAR chunk(s). Each chunk covers about 1 km; the area is downloaded only from one locked capture.');
    }else if(byKey.has(cx+','+cy))note('Existing verified LiDAR is available here.');
    else{
     var linked=QL.links.some(function(l){return cc.lng>=l.bbox[0]&&cc.lng<=l.bbox[2]&&cc.lat>=l.bbox[1]&&cc.lat<=l.bbox[3];});
     note('No verified CC BY 4.0 1 m LiDAR was returned for the checked chunk centres here.'+(linked?' Other elevation captures may be available through ELVIS; unverified captures are link-only.':''));
    }
    render();return c;
   }catch(e){note('Could not check LiDAR here: '+e.message+(navigator.onLine?'':' (offline). Previously downloaded LiDAR remains available.'));return null;}
   finally{qBusy=false;}
  }
  function analyseHere(){
   var m=G.map;load().then(async function(){
    var cc=m.getCenter(),p=fwd(cc.lng,cc.lat),CH=D.meta.chunk_m3857,key=Math.floor(p[0]/CH)+','+Math.floor(p[1]/CH),c=byKey.get(key);
    if(!c){var found=await checkLidar(0);if(!found)return;c=byKey.get(key);}
    if(!c){note('No verified CC BY 4.0 1 m LiDAR is served at the map centre.');return;}
    if(mode==='off')setMode('lrm');
    var co=D.corridors.find(function(x){return x.id===c.corr;});
    note('Fetching one ~1 km chunk (estimated '+(co?mb(co.avg_chunk_bytes):'900 KB')+')…');
    try{await fetchChunk(c);if(m.getZoom()<MINZ)m.easeTo({zoom:14.5});refresh();render();}
    catch(e){note('Could not fetch: '+e.message+(navigator.onLine?'':' (offline)'));}
   });
  }
  function setMode(v) { mode = v; try { localStorage.setItem('gf-l1m-mode', v); } catch (_) {} var r = document.querySelector('.gf-l1m input[value="' + v + '"]'); if (r) r.checked = true; clearShown(); refresh(); }
  function note(t) { var e = document.getElementById('gf-l1m-note'); if (e) e.textContent = t; }
  function status(id, t) { var e = document.querySelector('[data-l1m-st="' + id + '"]'); if (e) e.textContent = t; }
  function capLine(c) { return c.captures.map(function (k) { return '<li>' + esc(k.name) + ' · ' + k.gridM + ' m · captured ' + esc((k.dates || []).join(' to ') || '?') + ' · ' + esc(k.licence) + ' · ' + k.chunks + ' chunks</li>'; }).join(''); }
  function render() {
    var box = document.getElementById('gf-l1m-list'); if (!box || !D) return; var s = stored(), tot = totalStored();
    box.innerHTML = '<p class="small" data-l1m-budget="1">On this phone: <b>' + mb(tot) + '</b> of the 5 GB offline budget (' + (tot / BUDGET * 100).toFixed(1) + '%).</p>' + D.corridors.map(function (c) {
      var have = s[c.id] || 0, pct = (c.est_bytes / BUDGET * 100).toFixed(1);
      return '<div class="gf-l1m-c" data-l1m-corr="' + c.id + '"><b>' + esc(c.name) + '</b><div class="small">' + c.n + ' chunks (~1 km² each) · about <b>' + mb(c.est_bytes) + '</b> = ' + pct + '% of 5 GB' + (have ? ' · ' + mb(have) + ' stored' : '') + '</div>' +
        '<ul class="small gf-l1m-caps">' + capLine(c) + '</ul><div class="ar-acts"><button type="button" class="ar-act" data-l1m-dl="' + c.id + '"' + (dl ? ' disabled' : '') + '>' + (have ? 'Download rest / update' : 'Download') + '</button>' +
        (dl && dl.id === c.id ? '<button type="button" class="ar-act" data-l1m-stop="1">Stop</button>' : '') + (have ? '<button type="button" class="ar-act" data-l1m-del="' + c.id + '">Delete</button>' : '') + '</div><div class="small" data-l1m-st="' + c.id + '"></div></div>';
    }).join('') + '<details class="small"><summary>Verified captures not served by QldDem (' + Object.keys(D.meta.not_served).length + ')</summary><ul>' + Object.keys(D.meta.not_served).map(function (k) { var n = D.meta.not_served[k]; return '<li>' + esc(n.name) + ' (' + n.gridM + ' m, ' + n.year + ', ' + esc(n.licence) + '): ELVIS order or download only, not in the QldDem service, so not offered as a pack.</li>'; }).join('') + '</ul></details>' +
      '<p class="small">Source: QldDem ImageServer, © State of Queensland (Mary River 2018 © Commonwealth of Australia, CSIRO) · Licence: CC BY 4.0 · data_as_of: per capture above · link-only and restricted captures are never downloaded.</p>';
  }
  function mount() {
    var os = document.getElementById('overlays'); if (!os || document.querySelector('.gf-l1m')) return !!os;
    var d = document.createElement('details'); d.className = 'cat gf-l1m'; d.dataset.cat = 'lidar1m';
    d.innerHTML = '<summary>1 m LiDAR (on this phone)</summary><div class="cat-body"><div class="gf-l1m-modes" role="radiogroup" aria-label="1 m LiDAR view">' +
      [['off', 'Off'], ['hs', 'Hillshade'], ['slope', 'Slope'], ['lrm', 'Micro-relief + depressions']].map(function (o) { return '<label class="row"><input type="radio" name="gf-l1m-mode" value="' + o[0] + '"> ' + o[1] + '</label>'; }).join('') +
      '</div><div class="ar-acts"><button type="button" class="ar-act" data-l1m-here="1">Analyse 1 m here</button> <button type="button" class="ar-act" data-l1m-area="1">Find a 3 × 3 km LiDAR pack here</button></div><p class="small">Statewide: checks licensed captures at the map centre. Coverage is partial. <a href="https://elevation.fsdf.org.au/" target="_blank" rel="noopener">ELVIS</a> links to other captures, including those whose licence is unverified.</p><p class="small" id="gf-l1m-note"></p><p class="small">Bare-earth 1 m LiDAR (trees removed). Hillshade, slope and depressions are worked out on this phone from the elevation; no shading images are downloaded.</p><div id="gf-l1m-list"><p class="small">Open to load the corridor list.</p></div></div>';
    os.appendChild(d);
    d.addEventListener('toggle', function () { if (d.open) load().then(render, function (e) { document.getElementById('gf-l1m-list').innerHTML = '<p class="small">Corridor list not available: ' + esc(e.message) + '</p>'; }); });
    d.addEventListener('change', function (e) { if (e.target.name === 'gf-l1m-mode') load().then(function () { setMode(e.target.value); }); });
    d.addEventListener('click', function (e) { var t = e.target.closest('button'); if (!t) return; if (t.dataset.l1mDl) { var id1 = t.dataset.l1mDl; preview(id1).then(function (ok) { if (ok) download(id1); }); } else if (t.dataset.l1mDel) remove(t.dataset.l1mDel); else if (t.dataset.l1mStop && dl) dl.ac.abort(); else if (t.dataset.l1mHere) analyseHere(); else if (t.dataset.l1mArea) checkLidar(1).then(function (c) { if (c && c.n) download(c.id); }); });
    var m0 = 'off'; try { m0 = localStorage.getItem('gf-l1m-mode') || 'off'; } catch (_) {}
    var r = d.querySelector('input[value="' + m0 + '"]'); if (r) r.checked = true; mode = m0;
    if (mode !== 'off') load().then(refresh);
    return true;
  }
  function boot() {
    var m = G.map; if (!m) return setTimeout(boot, 300);
    var n = 0, t = setInterval(function () { if (mount() || ++n > 40) clearInterval(t); }, 300);
    m.on('moveend', function () { if (mode !== 'off' && D) refresh(); });
  }
  G.gfLidar1m = { version: V, load: load, chunkUrl: function (ix, iy, rid) { return D ? chunkUrl(ix, iy, rid) : null; }, verified: function (rid) { return D ? verified(rid) : null; }, setMode: setMode, mode: function () { return mode; }, refresh: refresh, analyseHere: analyseHere, budget: BUDGET, cacheName: CACHE };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
