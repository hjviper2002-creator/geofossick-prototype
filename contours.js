/* GeoFossick offline contour lines (v=20270102a).
   20270102a: contour lines are drawn on this phone from the AWS Terrarium elevation tiles the app already caches
   (download regions, hub packs, nav packs and tiles viewed online), using maplibre-contour (BSD-3-Clause, vendored in
   vendor/maplibre-contour, no CDN) in a Web Worker. This replaces OpenTopoMap (online only) as the contour source:
   the lines work offline wherever the terrain tiles (z8-12) are saved. Loaded only when the toggle is switched on.
   No polling: tiles are requested only when the map shows a new area. */
(function (G) {
  'use strict';
  var V = '20270102a', LIB = 'vendor/maplibre-contour/maplibre-contour.min.js?v=' + V;
  var DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  var SRC = 'gf-contours', LINE = 'gf-contour-line', LBL = 'gf-contour-label', KEY = 'gf-contours-on';
  /* interval [minor, major] in metres per zoom; the DEM is ~30 m, so lines are approximate (not surveyed) */
  var THRESH = { 11: [50, 250], 12: [20, 100], 13: [20, 100], 14: [10, 50], 15: [10, 50] };
  var libP = null, dem = null, state = { on: false, error: '', maps: [] };
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) { return null; } }
  function loadLib() {
    if (G.mlcontour) return Promise.resolve(G.mlcontour);
    if (libP) return libP;
    libP = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = LIB; s.async = true;
      s.onload = function () { if (G.mlcontour) res(G.mlcontour); else { libP = null; rej(new Error('contour library did not load')); } };
      s.onerror = function () { libP = null; rej(new Error('contour library is not saved on this phone yet; open once online')); };
      document.head.appendChild(s);
    });
    return libP;
  }
  function demSource(ml) {
    if (dem) return dem;
    dem = new ml.DemSource({ url: DEM_URL, encoding: 'terrarium', maxzoom: 12, worker: true, cacheSize: 64, timeoutMs: 12000 });
    dem.setupMaplibre(G.maplibregl);
    return dem;
  }
  function beforeId(map) {
    var ls2 = (map.getStyle() && map.getStyle().layers) || [];
    for (var i = 0; i < ls2.length; i++) if (ls2[i].type === 'symbol' || ls2[i].type === 'circle') return ls2[i].id;
    return undefined;
  }
  function addLayers(map) {
    if (!dem) return;
    if (!map.getSource(SRC)) map.addSource(SRC, {
      type: 'vector', maxzoom: 15,
      tiles: [dem.contourProtocolUrl({ multiplier: 1, thresholds: THRESH, elevationKey: 'ele', levelKey: 'level', contourLayer: 'contours', buffer: 1 })],
      attribution: 'Contours: computed on this phone from AWS Terrain Tiles (GA CC BY 4.0, SRTM) with maplibre-contour (BSD-3-Clause)'
    });
    var b = beforeId(map), vis = state.on ? 'visible' : 'none';
    if (!map.getLayer(LINE)) map.addLayer({ id: LINE, type: 'line', source: SRC, 'source-layer': 'contours', minzoom: 11, layout: { visibility: vis, 'line-join': 'round' },
      paint: { 'line-color': '#5a3310', 'line-opacity': ['match', ['get', 'level'], 1, 0.95, 0.75], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['match', ['get', 'level'], 1, 1.4, 0.7], 15, ['match', ['get', 'level'], 1, 2.4, 1.1]] } }, b); /* darker and wider for sunlight readability */
    if (!map.getLayer(LBL)) map.addLayer({ id: LBL, type: 'symbol', source: SRC, 'source-layer': 'contours', minzoom: 12, filter: ['>', ['get', 'level'], 0],
      layout: { visibility: vis, 'symbol-placement': 'line', 'text-field': ['concat', ['number-format', ['get', 'ele'], {}], ' m'], 'text-size': 11, 'text-font': ['Open Sans Regular,Arial Unicode MS Regular'], 'text-max-angle': 30 },
      paint: { 'text-color': '#4a2a0c', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } }, b);
  }
  function setVis(map) { [LINE, LBL].forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', state.on ? 'visible' : 'none'); }); }
  function note(map) {
    var el = document.getElementById('gf-contour-note'); if (!el) return;
    var z = map.getZoom(), t = '';
    if (state.error) t = 'Contours unavailable: ' + state.error + '.';
    else if (state.on) {
      var k = Math.max(11, Math.min(15, Math.floor(z))), iv = THRESH[k];
      t = z < 11 ? 'Zoom in to 11+ to see contour lines.' : 'Contours every ' + iv[0] + ' m (bold every ' + iv[1] + ' m), from the ~30 m terrain grid: approximate, not surveyed.';
      t += ' Works offline where the terrain (z8–12) is saved: Offline downloads, hub packs or areas viewed online.';
    }
    el.textContent = t;
    var src = document.getElementById('gf-contour-src');
    if (src) src.innerHTML = state.on ? (G.gfSrc ? G.gfSrc(['contours', 'dem']) : 'Source: computed on this phone from AWS Terrain Tiles (Geoscience Australia CC BY 4.0; SRTM public domain) with maplibre-contour (BSD-3-Clause) · Data as of: computed when shown') : '';
  }
  function set(map, on) {
    state.on = !!on; state.error = ''; ls(KEY, on ? '1' : '0');
    if (!on) { setVis(map); note(map); publish(); return Promise.resolve(false); }
    return loadLib().then(function (ml) {
      demSource(ml);
      var go = function () { addLayers(map); setVis(map); note(map); publish(); };
      if (map.isStyleLoaded()) go(); else map.once('idle', go);
      return true;
    }).catch(function (e) { state.error = (e && e.message) || String(e); note(map); publish(); return false; });
  }
  function publish() { G.__gfContours = { on: state.on, error: state.error, lib: !!G.mlcontour, version: V }; }
  function attach(map) {
    if (!map || state.maps.indexOf(map) >= 0) return;
    state.maps.push(map);
    var cb = document.getElementById('gf-contour-toggle');
    if (cb) {
      cb.checked = ls(KEY) === '1';
      cb.addEventListener('change', function () { set(map, cb.checked); });
      if (cb.checked) set(map, true);
    }
    map.on('style.load', function () { if (state.on && dem) { addLayers(map); setVis(map); } });
    map.on('zoomend', function () { if (state.on) note(map); });
    publish();
  }
  G.gfContours = { attach: attach, set: function (on, map) { return set(map || G.map || G.navMap, on); }, thresholds: THRESH, state: function () { return { on: state.on, error: state.error }; } };
  var tries = 0;
  function boot() { var m = G.map || G.navMap; if (m) attach(m); else if (++tries < 40) setTimeout(boot, 250); } /* bounded wait for the page's map (10 s), not polling */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
