/* GeoFossick core/qld_tiles.js (v=20261228a) — statewide Queensland viewport tile manager for Outdoor Adventure Oz.
   Loaded ONLY by nav.html. GeoFossick (index.html), Log (log.html) and 3D Weather (weather.html) never load it or data/nav-qld/.
   - Queensland is cut into 1 x 1 degree tiles (data/nav-qld/index.json lists the non-empty ones per layer, with bytes and counts).
   - On moveend (debounced, no timers left running, no background polling) only the tiles that intersect the current view
     (+ a small buffer) are fetched for each switched-on layer; tiles that fall outside are evicted from the in-memory GeoJSON.
   - Tiles come from the persistent pack cache (gf-packs-v1) first when the region was downloaded, then the network.
   - Real official data only (QSpatial / QPWS / QLD Place Names / DPI / DETSI CC BY 4.0; OpenStreetMap ODbL 1.0). */
(function () {
  'use strict';
  var V = '20261228a';
  var BASE = 'data/nav-qld/';
  var PACK_CACHE = 'gf-packs-v1';
  var QBB = [137.9, -29.2, 153.6, -10.0];
  var MAXT = 36;           // never hold more than 36 tiles per layer (~ a 6 x 6 degree view)
  var BUF = 0.15;          // keep tiles within 15% of the view span beyond the edges
  var map = null, opts = {}, IDX = null, idxPromise = null;
  var LAYERS = {
    walks: { groups: ['qld_walks'], src: 'qld-walks' },
    fire: { groups: ['qld_fire'], src: 'qld-fire' },
    water: { groups: ['seq_waterholes'], src: 'qld-water' },
    undisc: { groups: ['seq_undiscovered_waterholes'], src: 'qld-undisc' },
    fuel: { groups: ['seq_fuel'], src: 'qld-fuel' },
    camp: { groups: ['seq_camp_sites'], src: 'qld-camp' },
    fish: { groups: ['seq_fish_sips', 'seq_fish_closures', 'seq_fish_access', 'seq_fish_fha'], src: 'qld-fish' }
  };
  var groupsOn = {};
  var loaded = {};       // layer -> { tileKey: [features] }
  var pending = {};      // layer|key -> promise
  var gen = 0, timer = null;
  var stats = window.__navTileStats = { version: V, ready: false, gen: 0, zoom: null, region: null, regionName: null, viewportTiles: 0,
    active: {}, activeTiles: 0, loadedFeatures: 0, perLayer: {}, evicted: 0, evictedLast: [], fetched: 0, cacheHits: 0, netFetches: 0,
    failed: 0, offlineMissing: 0, belowMinzoom: {}, capped: {}, bbox: null, history: [] };
  Object.keys(LAYERS).forEach(function (l) { loaded[l] = {}; });

  var FIRE_LABEL = {
    fire: ['Fire trail / firebreak', 'Often gated and management-only. Public vehicle access is not stated in the source data: check the land manager (QPWS park alerts, forestry or council) before driving it. Walkers may be allowed.'],
    mgmt: ['Management track — authorised vehicles only', 'QPWS access flag: Management only. Gated or signposted; no public vehicles. Walkers: check QPWS park alerts.'],
    emerg: ['Emergency access only', 'QPWS access flag: Emergency only. No public vehicles.'],
    permit: ['Permit required', 'QPWS access flag: Permit. Book or obtain the permit from QPWS before using it.'],
    closed: ['Closed', 'Marked closed in the source data. Do not use it.'],
    mgmt_named: ['Management / service road (by name)', 'Named as a management or service road; public access not stated. Expect gates.'],
    park4wd_pub: ['Public 4WD road in a park or forest', 'QPWS access flag: Public. Check QPWS park alerts for seasonal or wet-weather closures.'],
    park4wd: ['4WD road in a park or forest — access not stated', 'No QPWS access flag in the data. Many park and forestry tracks are gated; check QPWS park alerts.'],
    restricted: ['Restricted access road', 'QSpatial user access: Restricted. Not open to the public without the owner or manager’s authority.'],
    private: ['Private track', 'QSpatial user access: Private. Landholder permission needed.'],
    '4wd_pub': ['Public 4WD track', 'QSpatial sub-class 4WD, user access Public. Conditions change: check local closures.'],
    track_pub: ['Public track (unclassified)', 'QSpatial class Track, user access Public.'],
    '4wd': ['4WD track — access not stated', 'QSpatial user access Unknown. May cross private land or leasehold: confirm access before using it.'],
    track: ['Track — access not stated', 'QSpatial user access Unknown. May cross private land or leasehold: confirm access before using it.']
  };
  var FIRE_COLOR = ['match', ['get', 'c'], 'fire', '#e8590c', ['mgmt', 'emerg', 'restricted', 'mgmt_named'], '#9c36b5', 'closed', '#495057', 'private', '#a61e4d', 'permit', '#1971c2', '#8d5524'];
  var WALK_LABEL = { gw: 'Great Walk', walk: 'Walking track (QPWS)', mtb: 'Mountain bike trail (QPWS)', tb: 'Trail bike trail (QPWS)', horse: 'Horse trail (QPWS)', nvt: 'Non-vehicular track (walkers / cyclists only)', shared: 'Shared-use track' };
  var WALK_ACC = { closed: 'Closed in the source data — do not use.', mgmt: 'QPWS access: Management only.', emerg: 'QPWS access: Emergency only.', permit: 'QPWS access: Permit required.',
    public: 'Public access.', unstated: 'Access not stated: check QPWS park alerts before you go.', private: 'Private: landholder permission needed.', restricted: 'Restricted access.' };
  var WALK_COLOR = ['match', ['get', 'k'], 'gw', '#7048e8', 'walk', '#2b8a3e', 'nvt', '#2b8a3e', 'mtb', '#e8590c', 'tb', '#c2255c', 'horse', '#8d6e63', 'shared', '#1098ad', '#2b8a3e'];

  function esc(s) { return opts.esc ? opts.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function absUrl(u) { return new URL(u, location.href).href; }
  function tileUrl(layer, k) { return BASE + 'tiles/' + layer + '/' + k + '.json'; }
  function regionOf(k) {
    var p = k.split('_'), cx = +p[0] + 0.5, cy = +p[1] + 0.5;
    if (cy <= -26.5 && cx >= 150.5) return 'seq';
    if (cy >= -25.5 && cy <= -24.5 && cx >= 150.5) return 'wbb';
    if (cx >= 147.5 && cy >= -22.5 && cy <= -19.5) return 'mw';
    if (cy >= -26.5 && cy <= -21.5 && cx >= 146.5) return 'cq';
    if (cy >= -20.5 && cx >= 141.5) return 'nq';
    return 'oq';
  }
  function regionName(id) { var r = IDX && IDX.regions.filter(function (x) { return x.id === id; })[0]; return r ? r.name : id; }
  function inQld(lng, lat) { return lng >= QBB[0] && lng <= QBB[2] && lat >= QBB[1] && lat <= QBB[3]; }

  function loadIndex() {
    if (!idxPromise) idxPromise = cachedFetch(BASE + 'index.json').then(function (j) { IDX = j; window.__navQldIndex = { built: j.built, totals: j.totals, regions: j.regions.map(function (r) { return { id: r.id, name: r.name, files: r.files, bytes: r.bytes, features: r.features }; }), layers: Object.keys(j.layers).reduce(function (o, k) { o[k] = { features: j.layers[k].features, bytes: j.layers[k].bytes, tiles: j.layers[k].tiles }; return o; }, {}) }; return j; })
      .catch(function (e) { idxPromise = null; throw e; });
    return idxPromise;
  }
  /* pack cache first (downloaded region), then network (the service worker also keeps viewed tiles in the pack cache) */
  function cachedFetch(rel) {
    var key = absUrl(rel);
    var fromCache = (window.caches ? caches.open(PACK_CACHE).then(function (c) { return c.match(key); }).catch(function () { return null; }) : Promise.resolve(null));
    return fromCache.then(function (hit) {
      if (hit) { stats.cacheHits++; return hit.json(); }
      stats.netFetches++;
      return fetch(rel + '?v=' + V).then(function (r) {
        if (!r.ok) { var e = new Error(r.status === 504 ? 'offline' : 'HTTP ' + r.status); e.offline = r.status === 504; throw e; }
        return r.json();
      });
    });
  }
  /* compact tile -> GeoJSON features (see index.json "encoding") */
  function decode(doc) {
    var ox = doc.o[0], oy = doc.o[1], qL = doc.qL, qP = doc.qP, P = doc.p, out = [];
    function line(a, s) { var x = a[s], y = a[s + 1], c = [[ox + x / qL, oy + y / qL]]; for (var i = s + 2; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; c.push([ox + x / qL, oy + y / qL]); } return c; }
    (doc.L || []).forEach(function (f) { out.push({ type: 'Feature', properties: P[f[0]], geometry: { type: 'LineString', coordinates: line(f, 1) } }); });
    (doc.A || []).forEach(function (f) {
      var rings = []; for (var i = 1; i < f.length; i++) { var r = line(f[i], 0); var a = r[0], b = r[r.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) r.push([a[0], a[1]]); rings.push(r); }
      out.push({ type: 'Feature', properties: P[f[0]], geometry: { type: 'Polygon', coordinates: rings } });
    });
    (doc.P || []).forEach(function (f) { out.push({ type: 'Feature', properties: P[f[2]], geometry: { type: 'Point', coordinates: [ox + f[0] / qP, oy + f[1] / qP] } }); });
    return out;
  }
  function layerOn(l) { return LAYERS[l].groups.some(function (g) { return groupsOn[g]; }); }
  function viewBox() {
    var b = map.getBounds(), w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
    var bx = Math.max((e - w) * BUF, 0.05), by = Math.max((n - s) * BUF, 0.05);
    return [w - bx, s - by, e + bx, n + by];
  }
  function tilesFor(layer, bb) {
    var out = [];
    Object.keys(IDX.tiles).forEach(function (k) {
      var t = IDX.tiles[k];
      if (!t.counts[layer]) return;
      if (t.bbox[2] < bb[0] || t.bbox[0] > bb[2] || t.bbox[3] < bb[1] || t.bbox[1] > bb[3]) return;
      out.push(k);
    });
    if (out.length > MAXT) {
      var c = map.getCenter();
      out.sort(function (a, b) { var A = IDX.tiles[a].bbox, B = IDX.tiles[b].bbox; return Math.hypot(A[0] + 0.5 - c.lng, A[1] + 0.5 - c.lat) - Math.hypot(B[0] + 0.5 - c.lng, B[1] + 0.5 - c.lat); });
      stats.capped[layer] = out.length; out = out.slice(0, MAXT);
    } else delete stats.capped[layer];
    return out;
  }
  function push(layer) {
    var src = map.getSource(LAYERS[layer].src); if (!src) return;
    var feats = [];
    Object.keys(loaded[layer]).forEach(function (k) { var a = loaded[layer][k]; for (var i = 0; i < a.length; i++) feats.push(a[i]); });
    var fc = { type: 'FeatureCollection', features: feats };
    src.setData(fc);
    if (opts.onData) opts.onData(LAYERS[layer].src, fc);
  }
  function refreshStats(bb) {
    var c = map.getCenter(), z = map.getZoom(), ck = Math.floor(c.lng) + '_' + Math.floor(c.lat);
    stats.zoom = Math.round(z * 100) / 100; stats.bbox = bb.map(function (v) { return Math.round(v * 1000) / 1000; });
    stats.region = inQld(c.lng, c.lat) ? ((IDX.tiles[ck] && IDX.tiles[ck].region) || regionOf(ck)) : 'outside';
    stats.regionName = stats.region === 'outside' ? 'Outside Queensland' : regionName(stats.region);
    stats.viewportTiles = Object.keys(IDX.tiles).filter(function (k) { var t = IDX.tiles[k].bbox; return !(t[2] < bb[0] || t[0] > bb[2] || t[3] < bb[1] || t[1] > bb[3]); }).length;
    var at = 0, lf = 0; stats.active = {}; stats.perLayer = {};
    Object.keys(loaded).forEach(function (l) {
      var ks = Object.keys(loaded[l]); if (!ks.length) return;
      stats.active[l] = ks.sort(); at += ks.length;
      var n = 0; ks.forEach(function (k) { n += loaded[l][k].length; }); stats.perLayer[l] = n; lf += n;
    });
    stats.activeTiles = at; stats.loadedFeatures = lf; stats.gen = gen;
    stats.history.push({ gen: gen, z: stats.zoom, c: [Math.round(c.lng * 100) / 100, Math.round(c.lat * 100) / 100], region: stats.region, activeTiles: at, features: lf, evicted: stats.evicted });
    if (stats.history.length > 40) stats.history.shift();
  }
  function update() {
    timer = null;
    if (!map || !IDX) return Promise.resolve();
    var my = ++gen, bb = viewBox(), z = map.getZoom(), jobs = [], evictedNow = [];
    Object.keys(LAYERS).forEach(function (layer) {
      var meta = IDX.layers[layer] || {}, want = [];
      var on = layerOn(layer);
      if (on && z >= (meta.minzoom || 0)) { want = tilesFor(layer, bb); delete stats.belowMinzoom[layer]; }
      else if (on) stats.belowMinzoom[layer] = meta.minzoom;
      else delete stats.belowMinzoom[layer];
      var keep = {}; want.forEach(function (k) { keep[k] = 1; });
      var changed = false;
      Object.keys(loaded[layer]).forEach(function (k) { if (!keep[k]) { delete loaded[layer][k]; evictedNow.push(layer + ':' + k); changed = true; } });
      var missing = want.filter(function (k) { return !loaded[layer][k]; });
      if (changed && !missing.length) push(layer);
      if (missing.length) jobs.push({ layer: layer, keys: missing });
    });
    if (evictedNow.length) { stats.evicted += evictedNow.length; stats.evictedLast = evictedNow.slice(0, 50); }
    refreshStats(bb);
    if (!jobs.length) return Promise.resolve();
    var all = [], offlineMiss = 0;
    jobs.forEach(function (j) {
      j.keys.forEach(function (k) {
        var pk = j.layer + '|' + k;
        var p = pending[pk] || (pending[pk] = cachedFetch(tileUrl(j.layer, k)).then(function (doc) { stats.fetched++; return decode(doc); }).then(function (f) { delete pending[pk]; return f; }, function (e) { delete pending[pk]; throw e; }));
        all.push(p.then(function (feats) { if (my === gen || layerStillWants(j.layer, k)) loaded[j.layer][k] = feats; }, function (e) { stats.failed++; if (e && e.offline || navigator.onLine === false) offlineMiss++; }));
      });
    });
    return Promise.all(all).then(function () {
      jobs.forEach(function (j) { push(j.layer); });
      refreshStats(bb);
      if (offlineMiss) { stats.offlineMissing += offlineMiss; if (opts.toast) opts.toast('Offline — ' + offlineMiss + ' Queensland tile(s) for this area are not saved. Download the ' + (stats.regionName || 'regional') + ' pack while online.', 'warn'); }
      stats.ready = true;
      window.dispatchEvent(new CustomEvent('gf-qld-tiles', { detail: { gen: my } }));
    });
  }
  function layerStillWants(layer, k) {
    if (!layerOn(layer)) return false;
    var bb = viewBox(), t = IDX.tiles[k]; if (!t) return false;
    return !(t.bbox[2] < bb[0] || t.bbox[0] > bb[2] || t.bbox[3] < bb[1] || t.bbox[1] > bb[3]);
  }
  function schedule() { if (timer) clearTimeout(timer); timer = setTimeout(update, 180); }

  function addLayers() {
    var empty = { type: 'FeatureCollection', features: [] };
    Object.keys(LAYERS).forEach(function (l) { if (!map.getSource(LAYERS[l].src)) map.addSource(LAYERS[l].src, { type: 'geojson', data: empty, attribution: '' }); });
    var H = { visibility: 'none' };
    map.addLayer({ id: 'lyr-qld-fish-closure', type: 'fill', source: 'qld-fish', filter: ['==', ['get', 'fk'], 'closure'], layout: H, paint: { 'fill-color': '#be123c', 'fill-opacity': 0.07 } });
    map.addLayer({ id: 'lyr-qld-fish-fha-fill', type: 'fill', source: 'qld-fish', filter: ['==', ['get', 'fk'], 'fha'], layout: H, paint: { 'fill-color': '#0e7490', 'fill-opacity': 0.25 } });
    map.addLayer({ id: 'lyr-qld-fish-fha-line', type: 'line', source: 'qld-fish', filter: ['==', ['get', 'fk'], 'fha'], layout: H, paint: { 'line-color': '#0e7490', 'line-width': 1.2 } });
    map.addLayer({ id: 'lyr-qld-fire', type: 'line', source: 'qld-fire', minzoom: 9, layout: { visibility: 'none', 'line-cap': 'round' },
      paint: { 'line-color': FIRE_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 14, 3], 'line-dasharray': ['match', ['get', 'c'], ['mgmt', 'emerg', 'restricted', 'closed', 'private'], ['literal', [2, 1.5]], ['literal', [1, 0]]], 'line-opacity': 0.9 } });
    map.addLayer({ id: 'lyr-qld-walks', type: 'line', source: 'qld-walks', minzoom: 9, layout: { visibility: 'none', 'line-cap': 'round' },
      paint: { 'line-color': WALK_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.4, 14, 3.4], 'line-dasharray': [2, 1.2], 'line-opacity': ['match', ['get', 'a'], 'closed', 0.45, 0.95] } });
    map.addLayer({ id: 'lyr-qld-walks-lbl', type: 'symbol', source: 'qld-walks', minzoom: 12.5, filter: ['has', 'n'], layout: { visibility: 'none', 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-size': 11, 'text-font': ['Open Sans Regular'] }, paint: { 'text-color': '#1b4332', 'text-halo-color': '#fff', 'text-halo-width': 1.4 } });
    map.addLayer({ id: 'lyr-qld-fire-lbl', type: 'symbol', source: 'qld-fire', minzoom: 13, filter: ['has', 'n'], layout: { visibility: 'none', 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-size': 10.5, 'text-font': ['Open Sans Regular'] }, paint: { 'text-color': '#5c2b00', 'text-halo-color': '#fff', 'text-halo-width': 1.4 } });
    map.addLayer({ id: 'lyr-qld-camp', type: 'circle', source: 'qld-camp', layout: H, paint: { 'circle-radius': 6, 'circle-color': '#7c3aed', 'circle-stroke-width': ['case', ['get', 'qpws'], 2, 1.2], 'circle-stroke-color': ['case', ['get', 'qpws'], '#d97b00', '#ffffff'] } });
    map.addLayer({ id: 'lyr-qld-water', type: 'circle', source: 'qld-water', layout: H, paint: { 'circle-radius': 6, 'circle-color': opts.waterColorExpr || '#1971c2', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' } });
    map.addLayer({ id: 'lyr-qld-fuel', type: 'circle', source: 'qld-fuel', layout: H, paint: { 'circle-radius': 6, 'circle-color': '#c92a2a', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' } });
    map.addLayer({ id: 'lyr-qld-fish-sips', type: 'circle', source: 'qld-fish', filter: ['==', ['get', 'fk'], 'sips'], layout: H, paint: { 'circle-radius': 7, 'circle-color': '#0284c7', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#fff' } });
    map.addLayer({ id: 'lyr-qld-fish-ramp', type: 'circle', source: 'qld-fish', filter: ['in', ['get', 'fk'], ['literal', ['ramp', 'spot']]], layout: H, paint: { 'circle-radius': 5, 'circle-color': '#0d9488', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#fff' } });
    var uc = opts.uwhColorExpr || '#f03e3e';
    map.addLayer({ id: 'lyr-qld-undisc-halo', type: 'circle', source: 'qld-undisc', layout: { visibility: 'none', 'circle-sort-key': ['get', 'score'] }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 6.5, 13, 10], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 1.4, 'circle-stroke-color': '#212529' } });
    map.addLayer({ id: 'lyr-qld-undisc', type: 'circle', source: 'qld-undisc', layout: { visibility: 'none', 'circle-sort-key': ['get', 'score'] }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 5, 13, 8.5], 'circle-color': 'rgba(255,255,255,0.18)', 'circle-stroke-width': 3, 'circle-stroke-color': uc } });
    map.addLayer({ id: 'lyr-qld-undisc-dot', type: 'circle', source: 'qld-undisc', layout: H, paint: { 'circle-radius': 1.8, 'circle-color': uc } });
  }

  function src(i) { var s = IDX && IDX.layers; return s; }
  function popSrcFor(layer, url) {
    var m = IDX && IDX.layers[layer]; if (!m) return '';
    var s = m.sources.map(function (x) { return x.name; }).join('; '), lic = m.sources.map(function (x) { return x.licence; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(' / ');
    return opts.popSrc ? opts.popSrc(s, lic, IDX.data_as_of + staleNote(layer), url || (m.sources[0] && m.sources[0].url)) : '';
  }
  function staleNote(layer) {
    var d = Date.parse(IDX.data_as_of), lim = (IDX.stale_days || {})[layer];
    if (!d || !lim) return '';
    var age = Math.floor((Date.now() - d) / 864e5);
    return age > lim ? ' — STALE (' + age + ' days old; refresh due every ' + lim + ' days)' : '';
  }
  function coords(ll) { if (!ll || ll.lat == null) return ''; return '<div class="nav-small">' + Number(ll.lat).toFixed(5) + ', ' + Number(ll.lng).toFixed(5) + '</div>'; }
  function popupHtml(layerId, p, ll) {
    p = p || {};
    if (layerId === 'lyr-qld-fire') {
      var f = FIRE_LABEL[p.c] || FIRE_LABEL.track;
      return '<b>' + esc(p.n || 'Unnamed track') + '</b><div style="margin:3px 0"><span class="nav-badge nav-qld-acc nav-qld-acc-' + esc(p.c) + '">' + esc(f[0]) + '</span></div>' +
        '<div class="nav-small nav-qld-access">' + esc(f[1]) + '</div>' + (p.t ? '<div class="nav-small">Source class: ' + esc(p.t) + '</div>' : '') +
        '<div class="nav-small">Fire trails and management tracks can be closed at short notice (fire, wet weather, logging). Mapped ≠ permission.</div>' +
        coords(ll) + popSrcFor('fire', p.s === 'qpws' ? 'https://parks.desi.qld.gov.au/park-alerts' : null);
    }
    if (layerId === 'lyr-qld-walks' || layerId === 'lyr-qld-walks-lbl') {
      return '<b>' + esc(p.n || 'Unnamed track') + '</b><div style="margin:3px 0"><span class="nav-badge" style="background:#2b8a3e">' + esc(WALK_LABEL[p.k] || 'Track') + '</span></div>' +
        '<div class="nav-small nav-qld-access">' + esc(WALK_ACC[p.a] || WALK_ACC.unstated) + '</div>' + (p.t ? '<div class="nav-small">Allowed uses (QPWS layers): ' + esc(String(p.t).replace(/,/g, ', ')) + '</div>' : '') +
        coords(ll) + popSrcFor('walks', 'https://parks.desi.qld.gov.au/park-alerts');
    }
    if (layerId === 'lyr-qld-camp') {
      var fac = []; try { fac = typeof p.fac === 'string' ? JSON.parse(p.fac) : (p.fac || []); } catch (_) {}
      return '<b>🏕️ ' + esc(p.name || 'Camp site') + '</b>' +
        (p.qpws ? '<div class="gf-tenure-banner" style="margin:5px 0"><b>' + esc(p.tenure || 'Protected area') + ': ' + esc(p.park || '') + '</b><br>QPWS camping permit needed before you camp. Observe only: no specimen removal.</div>' :
          '<div class="nav-small" style="margin:3px 0">Outside mapped QPWS estate: council, private or other tenure. Check fees and rules with the operator.</div>') +
        (p.fee ? '<div>Fee: ' + esc(p.fee) + '</div>' : '') + (fac.length ? '<div>Facilities (OSM): ' + esc(fac.join(', ')) + '</div>' : '') +
        (p.caravans || p.tents ? '<div class="nav-small">' + (p.tents ? 'Tents: ' + esc(p.tents) + ' ' : '') + (p.caravans ? 'Caravans: ' + esc(p.caravans) : '') + '</div>' : '') +
        (p.lga ? '<div class="nav-small">' + esc(p.lga) + '</div>' : '') +
        '<div class="nav-small" style="margin-top:4px">' + (p.qpws ? '<a href="https://parks.qld.gov.au/camping/bookings" target="_blank" rel="noopener">QPWS Permits ↗</a> · <a href="https://parks.qld.gov.au/park-alerts" target="_blank" rel="noopener">Park Alerts ↗</a>' : (p.website ? '<a href="' + esc(p.website) + '" target="_blank" rel="noopener">Operator website ↗</a>' : 'No official booking link in the data')) + '</div>' +
        coords(ll) + popSrcFor('camp', p.osm ? 'https://www.openstreetmap.org/' + p.osm : null);
    }
    if (layerId === 'lyr-qld-fish-sips') {
      var sp = []; try { sp = typeof p.species === 'string' ? JSON.parse(p.species) : (p.species || []); } catch (_) {}
      return '<b>🎣 ' + esc(p.name) + '</b><div style="margin:3px 0"><span class="nav-badge" style="background:#0284c7">SIPS stocked impoundment</span></div>' +
        '<div>You need a Stocked Impoundment Permit Scheme (SIPS) permit to fish with a line here.</div>' +
        (sp.length ? '<div class="nav-small">Species stocked (official SIPS list): ' + esc(sp.join(', ')) + '</div>' : '') +
        '<div class="nav-small">SIPS region: ' + esc(p.cat) + (p.stock_n ? ' · stocking records: ' + esc(p.stock_n) + (p.stock_last ? ' (latest ' + esc(p.stock_last) + ')' : '') : '') + '</div>' +
        '<div class="nav-small">Located by name match: ' + esc(p.match) + ' (' + esc(p.match_src || 'QSpatial Reservoir layer 28') + ').</div>' +
        '<div class="nav-small"><a href="https://www.qld.gov.au/recreation/activities/boating-fishing/rec-fishing/dams/stocked-impoundment-permits" target="_blank" rel="noopener">Buy a SIPS permit ↗</a></div>' +
        coords(ll) + popSrcFor('fish', 'https://www.qld.gov.au/recreation/activities/boating-fishing/rec-fishing/dams/stocked-impoundment-permits/locations');
    }
    if (layerId === 'lyr-qld-fish-ramp') {
      return '<b>' + esc(p.name || (p.fk === 'ramp' ? 'Boat ramp' : 'Fishing spot')) + '</b><div>' + (p.fk === 'ramp' ? 'Boat ramp / slipway' : 'Fishing platform or spot') + (p.access ? ' · access: ' + esc(p.access) : '') + (p.surface ? ' · ' + esc(p.surface) : '') + '</div>' +
        '<div class="nav-small">Check size and bag limits and closed seasons in the Qld Fishing 2.0 app.</div>' + coords(ll) + popSrcFor('fish', p.osm ? 'https://www.openstreetmap.org/' + p.osm : null);
    }
    if (layerId === 'lyr-qld-fish-fha-fill') {
      return '<b>🐟 ' + esc(p.name) + ' Fish Habitat Area</b><div class="nav-small">' + esc(p.plan || '') + (p.loc ? ' · ' + esc(p.loc) : '') + ' · management ' + esc(p.mgmt || '?') + '</div>' +
        '<div class="nav-small">Fishing is allowed in Fish Habitat Areas, but works and habitat disturbance are restricted.</div>' +
        (p.url ? '<div class="nav-small"><a href="' + esc(p.url) + '" target="_blank" rel="noopener">Declared plan (PDF) ↗</a></div>' : '') + coords(ll) + popSrcFor('fish', 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/ParksMarineProtectedAreas/MapServer/7');
    }
    if (layerId === 'lyr-qld-fish-closure') {
      return '<b>⛔ ' + esc(p.species) + ' closed season</b><div style="margin:3px 0"><span class="nav-badge" style="background:#be123c">' + esc(p.period) + '</span></div>' +
        '<div class="nav-small"><b>Fisheries Declaration 2019 ' + esc(p.section) + ' (verbatim):</b> ' + esc(p.rule) + '</div>' +
        '<div class="nav-small">' + esc(p.note) + '</div>' +
        '<div class="nav-small"><a href="https://www.legislation.qld.gov.au/view/whole/html/inforce/current/sl-2019-0076" target="_blank" rel="noopener">Fisheries Declaration 2019 ↗</a> · <a href="https://www.qld.gov.au/recreation/activities/boating-fishing/rec-fishing/qld-fishing-app" target="_blank" rel="noopener">Qld Fishing 2.0 ↗</a></div>' +
        coords(ll) + popSrcFor('fish', 'https://www.legislation.qld.gov.au/view/whole/html/inforce/current/sl-2019-0076');
    }
    if (layerId === 'lyr-qld-water') {
      return null; // nav.js renders mapped waterholes (shared colour key) and adds popSrcFor('water')
    }
    return null;
  }

  /* ---------- regional offline packs ---------- */
  function regionFiles(rid) {
    var r = IDX.regions.filter(function (x) { return x.id === rid; })[0]; if (!r) return [];
    var files = [BASE + 'index.json'];
    r.tiles.forEach(function (k) { Object.keys(IDX.tiles[k].counts).forEach(function (l) { files.push(tileUrl(l, k)); }); });
    return files;
  }
  function regionState(rid) {
    var files = regionFiles(rid);
    if (!window.caches) return Promise.resolve({ id: rid, files: files.length, have: 0 });
    return caches.open(PACK_CACHE).then(function (c) {
      return Promise.all(files.map(function (f) { return c.match(absUrl(f)).then(function (h) { return h ? 1 : 0; }); }));
    }).then(function (a) { return { id: rid, files: files.length, have: a.reduce(function (s, v) { return s + v; }, 0) }; });
  }
  function downloadRegion(rid, onProgress) {
    var files = regionFiles(rid), done = 0, errors = 0, i = 0;
    return caches.open(PACK_CACHE).then(function (c) {
      function worker() {
        if (i >= files.length) return Promise.resolve();
        var f = files[i++];
        return fetch(f + '?v=' + V, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return c.put(absUrl(f), r); })
          .then(function () { done++; }, function () { errors++; }).then(function () { if (onProgress) onProgress(done + errors, files.length); return worker(); });
      }
      return Promise.all([worker(), worker(), worker(), worker()]);
    }).then(function () { var res = { id: rid, done: done, errors: errors, files: files.length }; (window.__navQldPackDone = window.__navQldPackDone || {})[rid] = res; return res; });
  }

  function setGroup(group, on) {
    var known = Object.keys(LAYERS).some(function (l) { return LAYERS[l].groups.indexOf(group) >= 0; });
    if (!known) return;
    groupsOn[group] = !!on;
    if (map && IDX) schedule();
  }
  function init(m, o) {
    map = m; opts = o || {};
    (opts.groupsOn || []).forEach(function (g) { groupsOn[g] = true; });
    addLayers();
    return loadIndex().then(function () {
      map.on('moveend', schedule);
      stats.ready = true;
      return update();
    }).catch(function (e) { stats.error = String((e && e.message) || e); });
  }
  window.gfQldTiles = {
    VERSION: V, init: init, setGroup: setGroup, update: update, popupHtml: popupHtml, popSrcFor: popSrcFor, decode: decode,
    index: function () { return IDX; }, loadIndex: loadIndex, regionState: regionState, downloadRegion: downloadRegion, regionOf: regionOf,
    stats: function () { return stats; }, FIRE_LABEL: FIRE_LABEL, layers: LAYERS
  };
})();
