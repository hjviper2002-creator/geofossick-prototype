/* GeoFossick expanded hotspot / ground-cell grid (v=20270102a).
   data/grid/index.json (compact list of every expansion cell + per-tile meta + sources) and data/grid/t_{lon}_{lat}.json, one per 1 degree tile:
   {meta, hot: FeatureCollection (cell polygons, same properties as data/hotspots.geojson), cells: {id: ground-cell record}}.
   data/hotspots.geojson stays the authoritative core frame (100 cells, unchanged schema); expansion cells lie outside it.
   Tiles load for the visible map (like nav.html's viewport packs) and the least recently used ones are evicted past MAXT.
   No polling: loads happen on map moveend / when a feature asks for a cell. Every record carries src keys, licence and data_as_of. */
(function (G) {
  'use strict';
  var V = '20270102a', MAXT = 6, IX = null, IXP = null, T = new Map(), TP = {}, listeners = [];
  function idx() {
    if (IX) return Promise.resolve(IX); if (IXP) return IXP;
    IXP = fetch('data/grid/index.json?v=' + V).then(function (r) { if (!r.ok) throw new Error('grid index HTTP ' + r.status); return r.json(); }).then(function (j) { IX = j; return j; }).catch(function (e) { IXP = null; throw e; });
    return IXP;
  }
  function tileUrl(k) { var t = IX && IX.tiles[k]; return (t && t.file ? t.file : 'data/grid/t_' + k + '.json') + '?v=' + V; }
  function decode(r) { return r.arrayBuffer().then(function (b) { var u = new Uint8Array(b); if (u[0] === 31 && u[1] === 139) return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json(); return JSON.parse(new TextDecoder().decode(u)); }); }
  function touch(k) { var v = T.get(k); T.delete(k); T.set(k, v); }
  function evict(keep) { while (T.size > MAXT) { var drop = null; for (var k of T.keys()) { if (!keep || !keep.has(k)) { drop = k; break; } } if (!drop) break; T.delete(drop); } }
  function tile(k) {
    if (T.has(k)) { touch(k); return Promise.resolve(T.get(k)); }
    if (TP[k]) return TP[k];
    TP[k] = idx().then(function () { return fetch(tileUrl(k)); }).then(function (r) { if (!r.ok) throw new Error('grid tile HTTP ' + r.status); return decode(r); }).then(function (j) { delete TP[k]; if (!viewBounds || keysFor(viewBounds).indexOf(k) >= 0) { T.set(k, j); evict(); } return j; }).catch(function (e) { delete TP[k]; throw e; });
    return TP[k];
  }
  function keysFor(bb) {
    if (!IX) return []; var out = [];
    Object.keys(IX.tiles).forEach(function (k) { var b = IX.tiles[k].bbox; if (b[0] < bb[2] && b[2] > bb[0] && b[1] < bb[3] && b[3] > bb[1]) out.push(k); });
    return out;
  }
  /* load the tiles covering bb ([w,s,e,n]); resolves to the list of loaded tile docs */
  function loadBBox(bb) {
    return idx().then(function () { var cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
      var ks = keysFor(bb).sort(function (a, b2) { var A = IX.tiles[a].bbox, B2 = IX.tiles[b2].bbox; return Math.hypot((A[0] + A[2]) / 2 - cx, (A[1] + A[3]) / 2 - cy) - Math.hypot((B2[0] + B2[2]) / 2 - cx, (B2[1] + B2[3]) / 2 - cy); }).slice(0, MAXT), keep = new Set(ks); return Promise.all(ks.map(function (k) { return tile(k).catch(function () { return null; }); })).then(function (a) { evict(keep); return a.filter(Boolean); }); });
  }
  function features() { var f = []; T.forEach(function (d) { f = f.concat(d.hot.features); }); return f; }
  function cellSync(id) { var hit = null; T.forEach(function (d) { if (!hit && d.cells[id]) hit = d.cells[id]; }); return hit; }
  function cells() { var o = {}; T.forEach(function (d) { for (var k in d.cells) o[k] = d.cells[k]; }); return o; }
  function cell(id) {
    var c = cellSync(id); if (c) return Promise.resolve(c);
    return idx().then(function (j) { var r = j.cells.find(function (x) { return x[0] === id; }); return r ? tile(r[7]).then(function (d) { return d.cells[id] || null; }) : null; });
  }
  /* compact index rows -> {p, c} like the core hotspot features (for search, list, route) */
  function rows() {
    if (!IX) return [];
    return IX.cells.map(function (r) { var p = { id: r[0], kind: r[1] === 'h' ? 'hotspot' : 'unworked', material: r[2], confidence: r[3], name: r[9] || '', district: r[10] || '', grid: 1, tile: r[7] };
      if (String(r[0]).indexOf('q-') === 0) { p.estimate = true; p.estimate_label = 'Estimate: model prediction, not a recorded find'; }
      if (r[1] === 'h') p.score = r[4]; else p.similarity = r[4]; return { p: p, c: [r[5], r[6]] }; });
  }
  function urlsFor(bb) { return keysFor(bb).map(function (k) { return new URL(tileUrl(k), location.href).href; }).concat(IX ? [new URL('data/grid/index.json?v=' + V, location.href).href] : []); }
  function onChange(fn) { listeners.push(fn); }
  var seq = 0, viewBounds = null;
  function viewport(map) {
    if (!map) return; var z = map.getZoom(); viewBounds = [0, 0, 0, 0]; if (z < 7) { if (T.size) { T.clear(); ++seq; listeners.forEach(function (fn) { try { fn([]); } catch (e) { console.warn('grid listener', e); } }); } return; }
    var b = map.getBounds(), my = ++seq, bb = [b.getWest() - 0.1, b.getSouth() - 0.1, b.getEast() + 0.1, b.getNorth() + 0.1];
    viewBounds = bb; loadBBox(bb).then(function () { if (my !== seq) return; var wanted = new Set(keysFor(bb)); Array.from(T.keys()).forEach(function (k) { if (!wanted.has(k)) T.delete(k); }); listeners.forEach(function (fn) { try { fn(features()); } catch (e) { console.warn('grid listener', e); } }); }).catch(function (e) { console.warn('grid', e.message); });
  }
  G.gfGrid = { version: V, index: idx, indexSync: function () { return IX; }, tile: tile, loadBBox: loadBBox, features: features, cell: cell, cellSync: cellSync, cells: cells, rows: rows, urlsFor: urlsFor, onChange: onChange, viewport: viewport, loaded: function () { return Array.from(T.keys()); }, MAXT: MAXT };
})(window);
