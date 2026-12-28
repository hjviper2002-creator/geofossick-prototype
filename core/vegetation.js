/* GeoFossick Tree Canopy Height + Forest Type & Trees (QLD Regional Ecosystems) (v=20261228e)
   CANOPY: data/canopy/{z}/{x}/{y}.png (z12-14) built by scripts/build_canopy_height.py from the High Resolution Canopy Height Maps by
   WRI and Meta (alsgedi_global_v6_float, 1.2 m, CC BY 4.0, source imagery (c) Maxar). Palette index = canopy top height in whole metres,
   so heights are read straight back from the pixel on the phone (no server, no network beyond the same-origin tile).
   Modelled from satellite imagery taken 2017-05 to 2020-08: flagged stale, never presented as LiDAR.
   3D SURFACE: "Bare earth" = the normal ground DEM (trees removed: see creek benches and shafts); "Canopy" = ground DEM + canopy height,
   combined on the phone through a MapLibre protocol (gfdsm://), so trees have real vertical height in 3D.
   REGIONAL ECOSYSTEMS: live Queensland Herbarium Biota/RegionalEcosystemMapping MapServer (CC BY 4.0): layer 7 Remnant BVG 1:1M overlay,
   layer 2 remnant RE polygons queried on press-and-hold, joined with data/re_lookup.json (REDD v13.1 short description + trees named in it).
   No polling: nothing loads until a layer is switched on or a spot is pressed. */
(function (G) {
  'use strict';
  var V = '20261228e';
  var RE_SVC = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Biota/RegionalEcosystemMapping/MapServer';
  var TERR = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  var CAN_BOUNDS = [151.85, -28.75, 153.00, -26.10];
  var meta = null, metaP = null, have = null, idx = null, reLut = null, reLutP = null;
  var LS = 'gf-3d-surface';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function loadMeta() {
    if (metaP) return metaP;
    metaP = fetch('data/canopy/meta.json?v=' + V).then(function (r) { if (!r.ok) throw new Error('canopy meta HTTP ' + r.status); return r.json(); }).then(function (m) {
      meta = m; have = {}; Object.keys(m.tile_list || {}).forEach(function (z) { m.tile_list[z].forEach(function (k) { have[z + '/' + k] = 1; }); });
      idx = {}; (m.encoding.palette || []).forEach(function (c, i) { idx[(c[0] << 16) | (c[1] << 8) | c[2]] = i; });
      return m;
    }).catch(function (e) { metaP = null; throw e; });
    return metaP;
  }
  function loadLut() {
    if (reLutP) return reLutP;
    reLutP = fetch('data/re_lookup.json?v=' + V).then(function (r) { if (!r.ok) throw new Error('re_lookup HTTP ' + r.status); return r.json(); }).then(function (d) { reLut = d; return d; }).catch(function (e) { reLutP = null; throw e; });
    return reLutP;
  }
  var EMPTY = null;
  function emptyPng() {
    if (EMPTY) return Promise.resolve(EMPTY.slice(0));
    var c = new OffscreenCanvas(1, 1);
    return c.convertToBlob({ type: 'image/png' }).then(function (b) { return b.arrayBuffer(); }).then(function (a) { EMPTY = a; return a.slice(0); });
  }
  function tileUrl(z, x, y) { return 'data/canopy/' + z + '/' + x + '/' + y + '.png?v=' + V; }
  /* decoded canopy tiles: key -> Uint8Array(256*256) heights (m); small LRU */
  var DEC = new Map(), DEC_MAX = 24;
  function decodeTile(z, x, y, signal) {
    var k = z + '/' + x + '/' + y;
    if (DEC.has(k)) { var v = DEC.get(k); DEC.delete(k); DEC.set(k, v); return Promise.resolve(v); }
    return loadMeta().then(function () {
      if (!have[k]) return null;
      return fetch(tileUrl(z, x, y), { signal: signal }).then(function (r) { if (!r.ok) throw new Error('canopy tile HTTP ' + r.status); return r.blob(); })
        .then(function (b) { return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); })
        .then(function (bm) {
          var c = new OffscreenCanvas(256, 256), cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(bm, 0, 0); bm.close && bm.close();
          var d = cx.getImageData(0, 0, 256, 256).data, h = new Uint8Array(65536);
          for (var i = 0, j = 0; i < 65536; i++, j += 4) { if (d[j + 3] < 128) continue; var key = (d[j] << 16) | (d[j + 1] << 8) | d[j + 2]; var t = idx[key]; h[i] = t == null ? 0 : t; }
          DEC.set(k, h); if (DEC.size > DEC_MAX) DEC.delete(DEC.keys().next().value);
          return h;
        });
    });
  }
  function lonLatToPx(lon, lat, z) {
    var n = Math.pow(2, z), x = (lon + 180) / 360 * n, s = Math.sin(lat * Math.PI / 180), y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    return { tx: Math.floor(x), ty: Math.floor(y), px: Math.min(255, Math.floor((x - Math.floor(x)) * 256)), py: Math.min(255, Math.floor((y - Math.floor(y)) * 256)) };
  }
  /* canopy height (m) at a point, or null outside the canopy areas */
  function heightAt(lon, lat) {
    var p = lonLatToPx(lon, lat, 14);
    return decodeTile(14, p.tx, p.ty).then(function (h) { return h ? { m: h[p.py * 256 + p.px], tile: '14/' + p.tx + '/' + p.ty } : null; });
  }
  /* ---------- MapLibre protocols ---------- */
  function canopyProto(params, ac) {
    var m = /gfcan:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
    return loadMeta().then(function () {
      var z = +m[1], x = +m[2], y = +m[3];
      if (!have[z + '/' + x + '/' + y]) return emptyPng().then(function (a) { return { data: a }; });
      return fetch(tileUrl(z, x, y), { signal: ac && ac.signal }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(function (a) { return { data: a }; });
    });
  }
  function dsmProto(params, ac) {
    var m = /gfdsm:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url), z = +m[1], x = +m[2], y = +m[3];
    var base = fetch(TERR.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: ac && ac.signal }).then(function (r) { if (!r.ok) throw new Error('terrain HTTP ' + r.status); return r.arrayBuffer(); });
    if (z < 12) return base.then(function (a) { return { data: a }; });
    var cz = Math.min(z, 14), sh = z - cz, cx = x >> sh, cy = y >> sh;
    return Promise.all([base, loadMeta().then(function () { return have[cz + '/' + cx + '/' + cy] ? decodeTile(cz, cx, cy, ac && ac.signal) : null; })]).then(function (r) {
      var buf = r[0], h = r[1]; if (!h) return { data: buf };
      return createImageBitmap(new Blob([buf]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then(function (bm) {
        var W = bm.width, c = new OffscreenCanvas(W, W), ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(bm, 0, 0); bm.close && bm.close();
        var im = ctx.getImageData(0, 0, W, W), d = im.data, f = 256 / W / (1 << sh), ox = (x - (cx << sh)) * 256 / (1 << sh), oy = (y - (cy << sh)) * 256 / (1 << sh);
        for (var j = 0; j < W; j++) for (var i = 0; i < W; i++) {
          var hh = h[Math.min(255, Math.floor(oy + j * f)) * 256 + Math.min(255, Math.floor(ox + i * f))]; if (!hh) continue;
          var q = (j * W + i) * 4, v = d[q] * 256 + d[q + 1] + d[q + 2] / 256 + hh;
          d[q] = Math.floor(v / 256); d[q + 1] = Math.floor(v) % 256; d[q + 2] = Math.floor((v - Math.floor(v)) * 256); d[q + 3] = 255;
        }
        ctx.putImageData(im, 0, 0);
        return c.convertToBlob({ type: 'image/png' }).then(function (b) { return b.arrayBuffer(); }).then(function (a) { return { data: a }; });
      });
    });
  }
  if (G.maplibregl && maplibregl.addProtocol) { maplibregl.addProtocol('gfcan', canopyProto); maplibregl.addProtocol('gfdsm', dsmProto); }
  /* ---------- 3D surface: Bare earth vs Canopy ---------- */
  function surface() { try { return localStorage.getItem(LS) === 'canopy' ? 'canopy' : 'bare'; } catch (_) { return 'bare'; } }
  function terrainSource() { var m = G.map; return surface() === 'canopy' && m && m.getSource('dem-canopy') ? 'dem-canopy' : (m && m.getSource('dem') ? 'dem' : 'dem-src'); }
  function ensureSource() {
    var m = G.map; if (!m || !m.getStyle || m.getSource('dem-canopy')) return;
    try { m.addSource('dem-canopy', { type: 'raster-dem', tiles: ['gfdsm://{z}/{x}/{y}'], tileSize: 256, maxzoom: 15, encoding: 'terrarium', attribution: 'Canopy surface: ground DEM + High Resolution Canopy Height Maps by WRI and Meta (CC BY 4.0, imagery (c) Maxar)' }); } catch (_) {}
  }
  function setSurface(s) {
    try { localStorage.setItem(LS, s); } catch (_) {}
    var m = G.map; ensureSource();
    if (m && m.getTerrain && m.getTerrain()) { var ex = m.getTerrain().exaggeration || 1.4; m.setTerrain({ source: terrainSource(), exaggeration: ex }); }
    syncUI();
  }
  function syncUI() {
    var s = surface();
    Array.prototype.forEach.call(document.querySelectorAll('.gf-veg3d button'), function (b) { var on = b.dataset.surf === s; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    var t = document.querySelector('.gf-veg3d-note'); if (t) t.textContent = s === 'canopy' ? 'Trees stand at their canopy height in 3D (modelled, imagery 2017-2020).' : 'Bare earth: trees removed, see creek benches, cuttings and shafts under the canopy.';
  }
  function mountUI() {
    var row = document.querySelector('.row[data-ov="canopy"]'); if (!row || document.querySelector('.gf-veg3d')) return !!row;
    var d = document.createElement('div'); d.className = 'gf-veg3d-wrap';
    d.innerHTML = '<div class="gf-veg3d" role="radiogroup" aria-label="3D surface"><span class="gf-veg3d-lbl">3D surface</span><button type="button" role="radio" data-surf="bare">Bare earth</button><button type="button" role="radio" data-surf="canopy">Canopy</button></div><p class="small gf-veg3d-note"></p>';
    row.parentNode.insertBefore(d, row.nextSibling);
    d.querySelectorAll('button').forEach(function (b) { b.onclick = function () { setSurface(b.dataset.surf); }; });
    syncUI(); return true;
  }
  /* ---------- popup readout ---------- */
  function ago(ym) { var p = String(ym).split('-'), y = +p[0], mo = +(p[1] || 1), n = new Date(); return Math.max(0, Math.round(((n.getFullYear() - y) * 12 + n.getMonth() + 1 - mo) / 12)); }
  function canopyHtml(lon, lat) {
    return loadMeta().then(function (m) {
      return heightAt(lon, lat).then(function (r) {
        var a = m.acquisition || {}, s = '';
        if (!r) s = '<div><b>Tree canopy height:</b> no canopy data here (covered: Gympie, Mary Valley, Sunshine Coast hinterland, Stanthorpe).</div>';
        else s = '<div data-canopy-m="' + r.m + '"><b>Tree canopy height:</b> ' + (r.m <= 1 ? 'under 2 m (no tree canopy)' : (r.m >= 63 ? '63 m or more' : r.m + ' m')) + ' <span class="small">(tallest canopy in this ~9 m pixel)</span></div>';
        var asof = m.data_as_of_short || '2020-08';
        return s + '<div class="small gf-veg-src" data-src="canopy">Source: High Resolution Canopy Height Maps by WRI and Meta (2024), imagery © Maxar · Licence: CC BY 4.0 · data_as_of: imagery ' + esc(String(m.data_as_of || '').split(' (')[0]) +
          ' <span class="gf-stale">⚠ Modelled from satellite imagery about ' + ago(asof) + ' years old, not LiDAR: trees may have grown, been cleared or burnt.</span></div>';
      });
    }).catch(function () { return '<div><b>Tree canopy height:</b> not available offline yet (open a canopy area online once).</div>'; });
  }
  function reCodes(s) { return (String(s || '').match(/\d+\.\d+\.\d+[a-z]?/g) || []).filter(function (c, i, a) { return a.indexOf(c) === i; }); }
  function reHtml(lon, lat) {
    var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, 8000);
    var u = RE_SVC + '/2/query?f=json&geometry=' + lon.toFixed(6) + ',' + lat.toFixed(6) + '&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=re,re_label,bvg1m,dbvg1m,bd_status,vm_class,landzone,version&returnGeometry=false';
    return Promise.all([fetch(u, { signal: ac.signal }).then(function (r) { if (!r.ok) throw new Error('RE HTTP ' + r.status); return r.json(); }), loadLut().catch(function () { return null; })]).then(function (r) {
      clearTimeout(t); var d = r[0], L = r[1] || reLut || { re: {}, bvg: {}, meta: {} }, f = d.features && d.features[0] && d.features[0].attributes;
      var srcLine = '<div class="small gf-veg-src" data-src="re">Source: Queensland Herbarium, Regional Ecosystem mapping (Remnant 2021, v' + esc((f && f.version) || '13.1') + ') and REDD v13.1 · Licence: CC BY 4.0, © State of Queensland · data_as_of: 2024-05-15 (v13.1, May 2024) · live</div>';
      if (!f) return '<div data-re="none"><b>Forest type (QLD Regional Ecosystems):</b> no regional ecosystem mapped at this spot.</div>' + srcLine;
      if (/non-remnant/i.test(f.re || '')) return '<div data-re="non-remnant"><b>Forest type (QLD Regional Ecosystems):</b> non-remnant (cleared, regrowth, plantation, cultivated or built). No native forest type is mapped here.</div>' + srcLine;
      var codes = reCodes(f.re_label || f.re), main = codes[0], e = main ? (L.re[main] || L.re[main.replace(/[a-z]$/, '')]) : null;
      var bv = f.dbvg1m && L.bvg ? L.bvg[f.dbvg1m] : null, trees = e && e[4] && e[4].length ? e[4] : [];
      return '<div data-re="' + esc(main || f.re) + '"><b>Forest type (QLD Regional Ecosystems):</b> RE ' + esc(main || f.re) + (codes.length > 1 ? ' <span class="small">(mixed: ' + esc(codes.join(' / ')) + ')</span>' : '') +
        (e ? '<div>' + esc(e[0]) + '</div>' : '') +
        '<div><b>Broad vegetation group:</b> BVG ' + esc(f.dbvg1m || (e && e[1]) || '?') + (bv ? ', ' + esc(bv[0].split('. (')[0]) : '') + '</div>' +
        '<div data-re-trees="' + trees.length + '"><b>Dominant trees:</b> ' + (trees.length ? '<i>' + trees.map(esc).join('</i>, <i>') + '</i>' : 'none named in the description') + '</div>' +
        '<div class="small">Biodiversity status: ' + esc(f.bd_status || (e && e[2]) || '-') + ' · VM Act class: ' + esc(f.vm_class || (e && e[3]) || '-') + ' · land zone ' + esc(f.landzone || '-') + '. Trees are those the Herbarium description names for this ecosystem, not a survey of this exact spot.</div></div>' + srcLine;
    }).catch(function (e) { clearTimeout(t); return '<div data-re="err"><b>Forest type (QLD Regional Ecosystems):</b> ' + (navigator.onLine ? 'the Queensland Herbarium service did not answer' : 'needs a connection (live Queensland Government service)') + '.</div>'; });
  }
  function readout(ll) {
    var lon = ll.lng, lat = ll.lat;
    return Promise.all([canopyHtml(lon, lat), reHtml(lon, lat)]).then(function (r) { return '<div class="gf-item gf-veg-pop" data-veg="1"><b>🌳 Trees here</b>' + r[0] + r[1] + (G.gfSrc ? G.gfSrc(['canopy', 're']) : '') + '</div>'; });
  }
  /* overlay rows ask whether the RE readout should run on press-and-hold (only when either vegetation layer is on, or always: cheap single query) */
  function wanted() { return true; }
  function boot() {
    var m = G.map; if (!m) return setTimeout(boot, 250);
    var go = function () { ensureSource(); var n = 0, t = setInterval(function () { if (mountUI() || ++n > 40) clearInterval(t); }, 250); };
    if ((m.isStyleLoaded && m.isStyleLoaded()) || G.__ready) go(); else { m.once('load', go); var w = setInterval(function () { if (G.__ready) { clearInterval(w); go(); } }, 500); setTimeout(function () { clearInterval(w); }, 60000); }
    m.on('styledata', function () { if (!m.getSource('dem-canopy') && m.getSource('dem')) ensureSource(); });
  }
  G.gfVeg = { version: V, heightAt: heightAt, readout: readout, wanted: wanted, terrainSource: terrainSource, surface: surface, setSurface: setSurface, loadMeta: loadMeta, loadLut: loadLut, CAN_BOUNDS: CAN_BOUNDS, RE_SVC: RE_SVC, mountUI: mountUI };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
