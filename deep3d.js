/* GeoFossick — DrillResults-inspired 3D Deep-Dive Mode, Interactive Cross-Section Slice
   & 3D Weather Aesthetic (v=20261230a).
   - Preserves the 2D Survey Sheet map as default; 3D Deep-Dive opens on demand.
   - 60 fps hardware-accelerated MapLibre GL terrain + lightweight canvas cross-section & wind streamlines.
   - Zero background polling: weather fetches only when user toggles 3D Weather or clicks Refresh.
   - Every record displays source, licence, and data-as-of date. */
(function (G) {
  'use strict';

  var VERSION = '20261230a';
  var state = {
    active: false,
    orbiting: false,
    orbitRaf: 0,
    tiltHigh: false,
    sliceOpen: true,
    wxOpen: false,
    windRaf: 0,
    center: null, // [lng, lat]
    focusLabel: '',
    azimuth: 55, // degrees 0-180
    spanKm: 3.0, // 1.0 - 6.0 km
    vexag: 2.0,  // 1.0 - 4.0x
    datasets: null,
    loadingData: null,
    projected: [],
    selectedRec: null,
    wxData: null,
    wxFetching: false
  };

  var WORLD_POLY = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[140, -35], [160, -35], [160, -15], [140, -15], [140, -35]]]
      }
    }]
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function getMap() { return G.map || null; }

  function fetchJsonSafe(url) {
    return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  function ensureDatasets() {
    if (state.datasets) return Promise.resolve(state.datasets);
    if (state.loadingData) return state.loadingData;
    var q = '?v=' + VERSION;
    state.loadingData = Promise.all([
      fetchJsonSafe('data/boreholes.geojson' + q),
      fetchJsonSafe('data/minocc_local.geojson' + q),
      fetchJsonSafe('data/hotspots.geojson' + q),
      fetchJsonSafe('data/veins.geojson' + q)
    ]).then(function (res) {
      state.datasets = {
        coreHotspots: (res[2] && res[2].features) || [],
        boreholes: (res[0] && res[0].features) || [],
        minocc: (res[1] && res[1].features) || [],
        hotspots: ((res[2] && res[2].features) || []).concat(window.gfGrid ? window.gfGrid.features() : []),
        veins: (res[3] && res[3].features) || [],
        bhAsOf: (res[0] && res[0].meta && res[0].meta.data_as_of) || '2026-12-15',
        veinAsOf: (res[3] && res[3].meta && res[3].meta.built) || '2026-12-16'
      };
      return state.datasets;
    });
    return state.loadingData;
  }

  function featureCentroid(f) {
    if (!f || !f.geometry) return null;
    var g = f.geometry;
    if (g.type === 'Point') return g.coordinates;
    if (g.type === 'Polygon' && g.coordinates[0] && g.coordinates[0].length) {
      var ring = g.coordinates[0], x = 0, y = 0;
      for (var i = 0; i < ring.length; i++) { x += ring[i][0]; y += ring[i][1]; }
      return [x / ring.length, y / ring.length];
    }
    if (g.type === 'LineString' && g.coordinates.length) {
      return g.coordinates[Math.floor(g.coordinates.length / 2)];
    }
    if (g.type === 'MultiLineString' && g.coordinates[0] && g.coordinates[0].length) {
      return g.coordinates[0][0];
    }
    return null;
  }

  function distKm(a, b) {
    var dLat = (b[1] - a[1]) * 111.32;
    var dLng = (b[0] - a[0]) * 111.32 * Math.cos(a[1] * Math.PI / 180);
    return Math.hypot(dLng, dLat);
  }

  function offsetLngLat(origin, dxKm, dyKm) {
    var lat = origin[1] + dyKm / 111.32;
    var lng = origin[0] + dxKm / (111.32 * Math.cos(origin[1] * Math.PI / 180));
    return [lng, lat];
  }

  function sliceEndpoints() {
    var c = state.center || [152.669, -26.191];
    var rad = state.azimuth * Math.PI / 180;
    var half = state.spanKm / 2;
    var ux = Math.sin(rad), uy = Math.cos(rad);
    return {
      a: offsetLngLat(c, -ux * half, -uy * half),
      b: offsetLngLat(c, ux * half, uy * half),
      ux: ux,
      uy: uy,
      half: half
    };
  }

  function ensureUI() {
    if (document.getElementById('gf-3d-btn')) return;

    // 1. Survey Sheet 3D toggle button
    var btn = document.createElement('button');
    btn.id = 'gf-3d-btn';
    btn.type = 'button';
    btn.setAttribute('aria-pressed', 'false');
    btn.title = 'Enter DrillResults-inspired 3D Deep-Dive Mode (terrain, glowing intercepts, cross-section slice & 3D weather)';
    btn.innerHTML = '<span>⛰</span><span>3D</span>';
    btn.onclick = function () { toggle(); };
    document.body.appendChild(btn);

    // 2. Floating 3D Instrument Bar
    var bar = document.createElement('div');
    bar.id = 'gf-3d-bar';
    bar.hidden = true;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '3D Deep-Dive Controls');
    bar.innerHTML =
      '<div class="gf-3d-title">3D Deep-Dive<small id="gf-3d-focus">Survey Sheet Relief</small></div>' +
      '<button type="button" id="gf-3d-orbit" aria-pressed="false" title="Smooth orbital camera rotation">Orbit ↻</button>' +
      '<button type="button" id="gf-3d-tilt" aria-pressed="false" title="Toggle pitch angle (62° / 74°)">Tilt 62°</button>' +
      '<button type="button" id="gf-3d-slice-btn" aria-pressed="true" title="Show or hide Cross-Section Slice Plate">Slice A–A′</button>' +
      '<button type="button" id="gf-3d-wx-btn" aria-pressed="false" title="Toggle user-triggered 3D Weather (clouds, wind streamlines & hazards)">3D Weather</button>' +
      '<button type="button" id="gf-3d-exit" class="gf-3d-exit" title="Return to 2D Survey Sheet">Exit 3D</button>';
    document.body.appendChild(bar);

    // 3. Cross-Section Slice Plate Drawer
    var slice = document.createElement('section');
    slice.id = 'gf-3d-slice';
    slice.hidden = true;
    slice.setAttribute('aria-label', 'Geological Cross-Section Slice');
    slice.innerHTML =
      '<div class="gf-sl-hd">' +
        '<div><h3>Cross-Section Plate A–A′ <small id="gf-sl-meta">Azimuth 055° · 3.0 km</small></h3></div>' +
        '<button type="button" class="gf-wx-btn" id="gf-sl-hide" aria-label="Collapse slice">Hide ▾</button>' +
      '</div>' +
      '<div class="gf-sl-ctrls">' +
        '<label>Azimuth <input type="range" id="gf-sl-az" min="0" max="180" step="5" value="55"><span id="gf-sl-az-v">055°</span></label>' +
        '<label>Span <input type="range" id="gf-sl-span" min="1" max="6" step="0.5" value="3"><span id="gf-sl-span-v">3.0 km</span></label>' +
        '<label>V. Exag <input type="range" id="gf-sl-vex" min="1" max="4" step="0.5" value="2"><span id="gf-sl-vex-v">2.0×</span></label>' +
      '</div>' +
      '<div class="gf-sl-canvas-wrap"><canvas id="gf-3d-slice-canvas" width="700" height="168"></canvas></div>' +
      '<div class="gf-sl-legend" id="gf-sl-chips"></div>' +
      '<div class="gf-sl-rec" id="gf-sl-rec">Tap any glowing borehole, MinOcc, or hotspot intercept above to inspect its depth stack and source attribution.</div>';
    document.body.appendChild(slice);

    // 4. 3D Weather Survey Sheet Scale Card
    var wx = document.createElement('aside');
    wx.id = 'gf-3d-wx-card';
    wx.hidden = true;
    wx.setAttribute('aria-label', '3D Weather & Hazard Scale');
    wx.innerHTML =
      '<div class="gf-wx-hd">' +
        '<b>3D Weather &amp; Hazards</b>' +
        '<button type="button" class="gf-wx-btn" id="gf-wx-refresh" title="Fetch current conditions (user-triggered, no polling)">Refresh ↻</button>' +
      '</div>' +
      '<div id="gf-wx-body"><div class="gf-wx-src">Toggle active — fetching current conditions…</div></div>';
    document.body.appendChild(wx);

    // 5. Wind streamlines overlay canvas
    var wc = document.createElement('canvas');
    wc.id = 'gf-3d-wind-canvas';
    wc.hidden = true;
    document.body.appendChild(wc);

    // Bind controls
    document.getElementById('gf-3d-orbit').onclick = toggleOrbit;
    document.getElementById('gf-3d-tilt').onclick = toggleTilt;
    document.getElementById('gf-3d-slice-btn').onclick = function () { toggleSlice(); };
    document.getElementById('gf-sl-hide').onclick = function () { toggleSlice(false); };
    document.getElementById('gf-3d-wx-btn').onclick = function () { toggleWeather(); };
    document.getElementById('gf-wx-refresh').onclick = function () { refreshWeather(); };
    document.getElementById('gf-3d-exit').onclick = function () { exit(); };

    var azEl = document.getElementById('gf-sl-az');
    var spEl = document.getElementById('gf-sl-span');
    var vxEl = document.getElementById('gf-sl-vex');
    azEl.oninput = function () { setSliceAzimuth(+azEl.value); };
    spEl.oninput = function () { setSliceLength(+spEl.value); };
    vxEl.oninput = function () {
      state.vexag = +vxEl.value;
      document.getElementById('gf-sl-vex-v').textContent = state.vexag.toFixed(1) + '×';
      drawSlice();
    };

    var sc = document.getElementById('gf-3d-slice-canvas');
    sc.addEventListener('click', function (ev) {
      var rect = sc.getBoundingClientRect();
      var x = ev.clientX - rect.left;
      var y = ev.clientY - rect.top;
      var best = null, bestD = 26;
      for (var i = 0; i < state.projected.length; i++) {
        var p = state.projected[i];
        var d = Math.hypot(x - p.cx, y - p.cy);
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) showRecord(best);
    });
  }

  function removeLayerSafe(m, id) { try { if (m.getLayer(id)) m.removeLayer(id); } catch (_) {} }
  function removeSourceSafe(m, id) { try { if (m.getSource(id)) m.removeSource(id); } catch (_) {} }

  function clear3DLayers() {
    var m = getMap();
    if (!m) return;
    ['gf-3d-wx-hazards', 'gf-3d-wx-clouds', 'gf-3d-slice-ends', 'gf-3d-slice-line',
     'gf-3d-core', 'gf-3d-glow', 'gf-3d-vein-glow', 'gf-3d-dim'].forEach(function (id) { removeLayerSafe(m, id); });
    ['gf-3d-wx-haz-src', 'gf-3d-wx-cld-src', 'gf-3d-slice-src', 'gf-3d-intercepts-src',
     'gf-3d-veins-src', 'gf-3d-dim-src'].forEach(function (id) { removeSourceSafe(m, id); });
  }

  function collectNearbyIntercepts(ds, center, radiusKm) {
    var pts = [];
    var veins = [];
    function pushPt(coords, kind, title, subtitle, depthM, source, licence, asof, url) {
      if (!coords || coords.length < 2) return;
      var d = distKm(center, coords);
      if (d > radiusKm) return;
      pts.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: coords },
        properties: {
          kind: kind,
          title: title,
          subtitle: subtitle,
          depthM: depthM || 0,
          source: source,
          licence: licence,
          asof: asof,
          url: url || ''
        }
      });
    }

    (ds.boreholes || []).forEach(function (f) {
      var c = featureCentroid(f), p = f.properties || {};
      var depth = Number(p.total_depth_driller || p.total_depth_logger || 0);
      pushPt(c, 'borehole',
        p.bore_name || ('Borehole ' + (p.bore_no || p.borehole_pid || '')),
        (p.bore_type || 'Borehole') + (depth ? ' · ' + depth + ' m TD' : ' · depth not recorded (drawn length is schematic)') + (p.held ? ' · ' + p.held : ''),
        depth || 85,
        'GSQ Boreholes MapServer (State of Queensland)',
        'CC BY 4.0',
        p.statewide3d ? '2026-12-29' : ds.bhAsOf,
        p.qdex_data_link || 'https://www.data.qld.gov.au/dataset/queensland-borehole-series'
      );
    });

    (ds.minocc || []).forEach(function (f) {
      var c = featureCentroid(f), p = f.properties || {};
      pushPt(c, 'minocc',
        p.occur_name || ('MinOcc #' + (p.site_no || '')),
        (p.main_commodity || 'Mineral') + (p.mine_status ? ' · ' + p.mine_status : '') + (p.work_extent ? ' · ' + p.work_extent : ''),
        45,
        'GSQ Mineral Occurrences (MinOcc, State of Queensland)',
        'CC BY 4.0',
        p.statewide3d ? '2026-12-29 (stale: newest records July 2020)' : '2026-12-11',
        'https://www.data.qld.gov.au/dataset/queensland-coal-petroleum-mineral-occurrence-series'
      );
    });

    (ds.hotspots || []).forEach(function (f) {
      var c = featureCentroid(f), p = f.properties || {};
      pushPt(c, 'hotspot',
        (p.material || 'Hotspot') + ' (' + (p.id || '') + ')',
        'Estimate · model confidence: ' + (p.confidence || '—') + ' · Score ' + (p.score != null ? Number(p.score).toFixed(2) : '—') + (p.stream ? ' · ' + p.stream : ''),
        25,
        'GeoFossick Composite Hotspot Model (GSQ geology + MinOcc + terrain)',
        'Derived product · Inputs CC BY 4.0',
        p.data_as_of || '2026-12-20',
        ''
      );
    });

    (ds.veins || []).forEach(function (f) {
      var c = featureCentroid(f);
      if (c && distKm(center, c) <= radiusKm) veins.push(f);
    });

    return {
      points: { type: 'FeatureCollection', features: pts },
      veins: { type: 'FeatureCollection', features: veins }
    };
  }

  function updateSliceMapLayer() {
    var m = getMap();
    if (!m || !state.active) return;
    var ep = sliceEndpoints();
    var gj = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { role: 'line' }, geometry: { type: 'LineString', coordinates: [ep.a, ep.b] } },
        { type: 'Feature', properties: { role: 'end', lbl: 'A' }, geometry: { type: 'Point', coordinates: ep.a } },
        { type: 'Feature', properties: { role: 'end', lbl: "A'" }, geometry: { type: 'Point', coordinates: ep.b } }
      ]
    };
    var src = m.getSource('gf-3d-slice-src');
    if (src) src.setData(gj);
  }

  function install3DLayers(nearby) {
    var m = getMap();
    if (!m) return;
    clear3DLayers();

    // 1. Dimmed historical context veil (DrillResults high-contrast backdrop)
    m.addSource('gf-3d-dim-src', { type: 'geojson', data: WORLD_POLY });
    m.addLayer({
      id: 'gf-3d-dim',
      type: 'fill',
      source: 'gf-3d-dim-src',
      paint: { 'fill-color': '#14100b', 'fill-opacity': 0.34 }
    });

    // 2. Glowing veins / dykes
    m.addSource('gf-3d-veins-src', { type: 'geojson', data: nearby.veins });
    m.addLayer({
      id: 'gf-3d-vein-glow',
      type: 'line',
      source: 'gf-3d-veins-src',
      paint: { 'line-color': '#ffcf4d', 'line-width': 2.6, 'line-opacity': 0.85, 'line-blur': 1.5 }
    });

    // 3. Glowing gold active intercepts (boreholes, MinOcc, hotspots)
    m.addSource('gf-3d-intercepts-src', { type: 'geojson', data: nearby.points });
    m.addLayer({
      id: 'gf-3d-glow',
      type: 'circle',
      source: 'gf-3d-intercepts-src',
      paint: {
        'circle-radius': ['match', ['get', 'kind'], 'borehole', 13, 'minocc', 11, 10],
        'circle-color': ['match', ['get', 'kind'], 'borehole', '#ffd43b', 'minocc', '#ff922b', '#ff6b6b'],
        'circle-opacity': 0.38,
        'circle-blur': 0.75
      }
    });
    m.addLayer({
      id: 'gf-3d-core',
      type: 'circle',
      source: 'gf-3d-intercepts-src',
      paint: {
        'circle-radius': ['match', ['get', 'kind'], 'borehole', 5.5, 'minocc', 4.8, 4.5],
        'circle-color': ['match', ['get', 'kind'], 'borehole', '#fff3bf', 'minocc', '#ffd43b', '#ffa8a8'],
        'circle-stroke-color': '#2b2015',
        'circle-stroke-width': 1.5
      }
    });

    // 4. Cross-section slice line A-A'
    m.addSource('gf-3d-slice-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({
      id: 'gf-3d-slice-line',
      type: 'line',
      source: 'gf-3d-slice-src',
      filter: ['==', ['get', 'role'], 'line'],
      paint: { 'line-color': '#ffd43b', 'line-width': 3, 'line-dasharray': [2.5, 1.5] }
    });
    m.addLayer({
      id: 'gf-3d-slice-ends',
      type: 'circle',
      source: 'gf-3d-slice-src',
      filter: ['==', ['get', 'role'], 'end'],
      paint: { 'circle-radius': 6, 'circle-color': '#F4EBD3', 'circle-stroke-color': '#2B2015', 'circle-stroke-width': 2 }
    });

    updateSliceMapLayer();
  }

  function sampleElevation(lng, lat, idx) {
    var m = getMap();
    if (m && typeof m.queryTerrainElevation === 'function') {
      try {
        var e = m.queryTerrainElevation([lng, lat], { exaggerated: false });
        if (typeof e === 'number' && isFinite(e) && e > -50 && e < 2500) return e;
      } catch (_) {}
    }
    // Smooth deterministic fallback relief when terrain tiles are still streaming
    var base = 135 + Math.sin(lng * 42 + lat * 28) * 38 + Math.cos(idx * 0.24) * 22;
    return Math.max(15, base);
  }

  function showRecord(rec) {
    state.selectedRec = rec;
    var box = document.getElementById('gf-sl-rec');
    if (!box) return;
    var p = rec.props;
    var linkHtml = p.url ? ' · <a href="' + esc(p.url) + '" target="_blank" rel="noopener">Open official record ↗</a>' : '';
    box.innerHTML =
      '<b>' + esc(p.title) + '</b> (' + esc(p.kind.toUpperCase()) + ') — ' + esc(p.subtitle) +
      ' · Offset ' + rec.alongKm.toFixed(2) + ' km along A–A′' +
      '<div class="gf-sl-src"><b>Source:</b> ' + esc(p.source) + ' · <b>Licence:</b> ' + esc(p.licence) + ' · <b>Data as of:</b> ' + esc(p.asof) + linkHtml + '</div>';
  }

  function drawSlice() {
    var canvas = document.getElementById('gf-3d-slice-canvas');
    if (!canvas || !state.active) return;
    var rect = canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = Math.max(320, Math.round(rect.width || 680));
    var H = Math.max(120, Math.round(rect.height || 168));
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);

    // Dark obsidian-sepia geological section plate (DrillResults contrast)
    ctx.fillStyle = '#181410';
    ctx.fillRect(0, 0, W, H);

    var padL = 44, padR = 16, padT = 18, padB = 24;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var ep = sliceEndpoints();
    var N = 48;
    var elevs = [];
    var minE = Infinity, maxE = -Infinity;
    for (var i = 0; i <= N; i++) {
      var t = i / N;
      var lng = ep.a[0] + (ep.b[0] - ep.a[0]) * t;
      var lat = ep.a[1] + (ep.b[1] - ep.a[1]) * t;
      var ev = sampleElevation(lng, lat, i);
      elevs.push(ev);
      if (ev < minE) minE = ev;
      if (ev > maxE) maxE = ev;
    }

    var reliefRange = Math.max(35, (maxE - minE) * state.vexag);
    var topE = maxE + Math.max(20, reliefRange * 0.18);
    var botE = minE - Math.max(140, reliefRange * 0.9);
    function yOf(elev) {
      return padT + ((topE - elev) / (topE - botE)) * plotH;
    }
    function xOf(t) { return padL + t * plotW; }

    // Grid lines & elevation scale (m AHD)
    ctx.strokeStyle = 'rgba(244, 235, 211, 0.14)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#d7ccb4';
    ctx.font = '10px system-ui, sans-serif';
    for (var g = 0; g <= 3; g++) {
      var gy = padT + (plotH * g) / 3;
      var ge = Math.round(topE - ((topE - botE) * g) / 3);
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(W - padR, gy); ctx.stroke();
      ctx.fillText(ge + 'm', 4, gy + 3);
    }

    // Subsurface geological strata bands beneath terrain profile
    var strata = [
      { depth: 0, color: '#5c4b37' },      // Regolith / alluvial
      { depth: 28, color: '#463829' },     // Weathered saprolite
      { depth: 75, color: '#33291f' },     // Fractured host rock / veining
      { depth: 150, color: '#241e18' }     // Basement
    ];
    for (var s = 0; s < strata.length; s++) {
      ctx.beginPath();
      for (var k = 0; k <= N; k++) {
        var sx = xOf(k / N);
        var sy = Math.min(padT + plotH, yOf(elevs[k] - strata[s].depth));
        if (k === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.lineTo(padL, padT + plotH);
      ctx.closePath();
      ctx.fillStyle = strata[s].color;
      ctx.fill();
    }

    // Crisp topographic surface line (Survey Sheet parchment-gold)
    ctx.beginPath();
    for (var p = 0; p <= N; p++) {
      var px = xOf(p / N), py = yOf(elevs[p]);
      if (p === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#f4ebd3';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Project boreholes, MinOcc, hotspots within corridor (±0.85 km perpendicular to slice)
    state.projected = [];
    var ds = state.datasets;
    var c = state.center || [152.669, -26.191];
    var corridorKm = Math.max(0.75, state.spanKm * 0.35);
    var nearby = ds ? collectNearbyIntercepts(ds, c, state.spanKm * 0.85).points.features : [];

    nearby.forEach(function (f) {
      var pt = f.geometry.coordinates;
      var dxKm = (pt[0] - c[0]) * 111.32 * Math.cos(c[1] * Math.PI / 180);
      var dyKm = (pt[1] - c[1]) * 111.32;
      var along = dxKm * ep.ux + dyKm * ep.uy; // -half .. +half
      var perp = Math.abs(-dxKm * ep.uy + dyKm * ep.ux);
      if (Math.abs(along) > ep.half || perp > corridorKm) return;
      var t = (along + ep.half) / state.spanKm;
      var idx = Math.max(0, Math.min(N, Math.round(t * N)));
      var surfE = elevs[idx];
      var cx = xOf(t);
      var cy = yOf(surfE);
      var props = f.properties;
      var botY = Math.min(padT + plotH - 2, yOf(surfE - (props.depthM || 40)));

      if (props.kind === 'borehole') {
        // Vertical drill-hole stick with glowing gold intercept ticks
        ctx.strokeStyle = 'rgba(255, 212, 59, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, botY); ctx.stroke();
        // Glow collar
        ctx.fillStyle = 'rgba(255, 212, 59, 0.35)';
        ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff3bf';
        ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
      } else if (props.kind === 'minocc') {
        ctx.strokeStyle = 'rgba(255, 146, 43, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, Math.min(padT + plotH - 4, cy + 28)); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255, 146, 43, 0.35)';
        ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffd43b';
        ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255, 107, 107, 0.38)';
        ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff8787';
        ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, Math.PI * 2); ctx.fill();
      }

      state.projected.push({
        cx: cx,
        cy: cy,
        alongKm: along + ep.half,
        props: props
      });
    });

    // Axis labels A and A'
    ctx.fillStyle = '#f4ebd3';
    ctx.font = '700 11px Georgia, serif';
    ctx.fillText('A (0.0 km)', padL, H - 6);
    var endLbl = "A′ (" + state.spanKm.toFixed(1) + ' km)';
    ctx.fillText(endLbl, W - padR - ctx.measureText(endLbl).width, H - 6);
    ctx.restore();

    // Update meta & clickable chips
    var meta = document.getElementById('gf-sl-meta');
    if (meta) {
      meta.textContent = 'Azimuth ' + String(state.azimuth).padStart(3, '0') + '° · ' +
        state.spanKm.toFixed(1) + ' km · ' + state.projected.length + ' mapped feature' + (state.projected.length === 1 ? '' : 's') + ' · Schematic cross-section: hotspots are estimates; depths are unknown for surface mineral records and hotspots.' + (state.datasets && state.datasets.statewideMissing ? ' Some statewide data could not be loaded.' : '');
    }
    var chips = document.getElementById('gf-sl-chips');
    if (chips) {
      var legendHtml =
        '<span><i class="gf-sl-dot" style="background:#ffd43b"></i> Borehole</span>' +
        '<span><i class="gf-sl-dot" style="background:#ff922b"></i> MinOcc</span>' +
        '<span><i class="gf-sl-dot" style="background:#ff6b6b"></i> Hotspot</span>';
      state.projected.slice(0, 6).forEach(function (rec, idx) {
        var col = rec.props.kind === 'borehole' ? '#ffd43b' : rec.props.kind === 'minocc' ? '#ff922b' : '#ff6b6b';
        legendHtml += '<button type="button" class="gf-sl-chip" data-sl-idx="' + idx + '">' +
          '<i class="gf-sl-dot" style="background:' + col + '"></i>' + esc(rec.props.title.slice(0, 24)) +
          '</button>';
      });
      chips.innerHTML = legendHtml;
      chips.querySelectorAll('[data-sl-idx]').forEach(function (b) {
        b.onclick = function () {
          var rec = state.projected[+b.dataset.slIdx];
          if (rec) showRecord(rec);
        };
      });
    }
    if (state.projected.length && !state.selectedRec) {
      showRecord(state.projected[0]);
    }
  }

  function setSliceAzimuth(deg) {
    state.azimuth = Math.max(0, Math.min(180, Number(deg) || 0));
    var el = document.getElementById('gf-sl-az-v');
    if (el) el.textContent = String(state.azimuth).padStart(3, '0') + '°';
    updateSliceMapLayer();
    drawSlice();
  }

  function setSliceLength(km) {
    state.spanKm = Math.max(1, Math.min(6, Number(km) || 3));
    var el = document.getElementById('gf-sl-span-v');
    if (el) el.textContent = state.spanKm.toFixed(1) + ' km';
    updateSliceMapLayer();
    drawSlice();
  }

  function toggleOrbit() {
    var m = getMap();
    if (!m || !state.active) return;
    state.orbiting = !state.orbiting;
    var b = document.getElementById('gf-3d-orbit');
    if (b) b.setAttribute('aria-pressed', String(state.orbiting));
    if (state.orbiting) {
      var last = performance.now();
      function step(now) {
        if (!state.orbiting || !state.active) return;
        var dt = Math.min(50, now - last);
        last = now;
        try { m.setBearing(m.getBearing() + dt * 0.012); } catch (_) {}
        state.orbitRaf = requestAnimationFrame(step);
      }
      state.orbitRaf = requestAnimationFrame(step);
    } else {
      cancelAnimationFrame(state.orbitRaf);
    }
  }

  function stopOrbit() {
    state.orbiting = false;
    cancelAnimationFrame(state.orbitRaf);
    var b = document.getElementById('gf-3d-orbit');
    if (b) b.setAttribute('aria-pressed', 'false');
  }

  function toggleTilt() {
    var m = getMap();
    if (!m || !state.active) return;
    state.tiltHigh = !state.tiltHigh;
    var pitch = state.tiltHigh ? 74 : 62;
    var b = document.getElementById('gf-3d-tilt');
    if (b) {
      b.setAttribute('aria-pressed', String(state.tiltHigh));
      b.textContent = 'Tilt ' + pitch + '°';
    }
    m.easeTo({ pitch: pitch, duration: 450 });
  }

  function toggleSlice(force) {
    state.sliceOpen = typeof force === 'boolean' ? force : !state.sliceOpen;
    var el = document.getElementById('gf-3d-slice');
    var b = document.getElementById('gf-3d-slice-btn');
    if (el) el.hidden = !state.sliceOpen;
    if (b) b.setAttribute('aria-pressed', String(state.sliceOpen));
    if (state.sliceOpen && state.active) drawSlice();
  }

  /* ==== Upgrade #2: 3D Weather Aesthetic inside 3D Mode (user-triggered only, zero polling) ==== */
  function makeHexPoly(lng, lat, rDeg) {
    var ring = [];
    for (var i = 0; i <= 6; i++) {
      var a = (i * Math.PI) / 3;
      ring.push([lng + Math.cos(a) * rDeg, lat + Math.sin(a) * rDeg * 0.88]);
    }
    return [ring];
  }

  function stopWindAnim() {
    cancelAnimationFrame(state.windRaf);
    state.windRaf = 0;
    var wc = document.getElementById('gf-3d-wind-canvas');
    if (wc) wc.hidden = true;
  }

  function startWindAnim(speedKmh, dirDeg) {
    var wc = document.getElementById('gf-3d-wind-canvas');
    if (!wc || !state.wxOpen || !state.active) return;
    wc.hidden = false;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = window.innerWidth, H = window.innerHeight;
    wc.width = Math.round(W * dpr);
    wc.height = Math.round(H * dpr);
    var ctx = wc.getContext('2d');
    var rad = ((dirDeg + 180) * Math.PI) / 180; // direction wind blows TOWARD
    var vx = Math.sin(rad) * Math.max(0.8, Math.min(4.2, speedKmh * 0.08));
    var vy = -Math.cos(rad) * Math.max(0.8, Math.min(4.2, speedKmh * 0.08));

    var particles = [];
    for (var i = 0; i < 42; i++) {
      particles.push({ x: Math.random() * W, y: Math.random() * H, len: 18 + Math.random() * 24, life: Math.random() });
    }

    cancelAnimationFrame(state.windRaf);
    function frame() {
      if (!state.wxOpen || !state.active) { stopWindAnim(); return; }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      for (var j = 0; j < particles.length; j++) {
        var pt = particles[j];
        pt.x += vx; pt.y += vy;
        if (pt.x < -30) pt.x = W + 20; if (pt.x > W + 30) pt.x = -20;
        if (pt.y < -30) pt.y = H + 20; if (pt.y > H + 30) pt.y = -20;
        ctx.strokeStyle = 'rgba(244, 235, 211, 0.42)';
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x - vx * (pt.len * 0.45), pt.y - vy * (pt.len * 0.45));
        ctx.stroke();
      }
      ctx.restore();
      state.windRaf = requestAnimationFrame(frame);
    }
    state.windRaf = requestAnimationFrame(frame);
  }

  function render3DWeatherLayers(wx) {
    var m = getMap();
    if (!m || !state.active || !state.wxOpen) return;
    removeLayerSafe(m, 'gf-3d-wx-clouds');
    removeLayerSafe(m, 'gf-3d-wx-hazards');
    removeSourceSafe(m, 'gf-3d-wx-cld-src');
    removeSourceSafe(m, 'gf-3d-wx-haz-src');

    var c = state.center || [m.getCenter().lng, m.getCenter().lat];
    var cloudCells = [];
    var offsets = [
      [-0.012, 0.008, 1.0], [0.009, 0.011, 0.85], [0.0, -0.002, 1.1],
      [-0.015, -0.010, 0.78], [0.014, -0.009, 0.9]
    ];
    var cloudHeight = Math.round(180 + (wx.cloudPct / 100) * 650 + wx.rainMm * 90);
    var isRain = wx.rainMm > 0.1;

    offsets.forEach(function (o, idx) {
      cloudCells.push({
        type: 'Feature',
        properties: {
          h: Math.round(cloudHeight * o[2]),
          base: 140 + (idx % 2) * 35,
          col: isRain ? '#4dabf7' : '#d8e2dc'
        },
        geometry: { type: 'Polygon', coordinates: makeHexPoly(c[0] + o[0], c[1] + o[1], 0.0055) }
      });
    });

    m.addSource('gf-3d-wx-cld-src', { type: 'geojson', data: { type: 'FeatureCollection', features: cloudCells } });
    m.addLayer({
      id: 'gf-3d-wx-clouds',
      type: 'fill-extrusion',
      source: 'gf-3d-wx-cld-src',
      paint: {
        'fill-extrusion-color': ['get', 'col'],
        'fill-extrusion-height': ['get', 'h'],
        'fill-extrusion-base': ['get', 'base'],
        'fill-extrusion-opacity': isRain ? 0.34 : 0.24
      }
    });

    // Extruded hazard spikes (Heat / Fire / Flood indices)
    var hazFeats = [
      { kind: 'Heat', dx: -0.008, dy: 0.003, val: wx.tempC >= 33 ? 520 : wx.tempC >= 28 ? 300 : 140, col: '#f08c00' },
      { kind: 'Flood', dx: 0.007, dy: -0.004, val: wx.rainMm >= 5 ? 560 : wx.rainMm >= 1 ? 290 : 120, col: '#1971c2' },
      { kind: 'Fire', dx: 0.002, dy: 0.008, val: (wx.tempC >= 30 && wx.windKmh >= 20) ? 580 : 180, col: '#d90429' }
    ].map(function (h) {
      return {
        type: 'Feature',
        properties: { kind: h.kind, h: h.val, col: h.col },
        geometry: { type: 'Polygon', coordinates: makeHexPoly(c[0] + h.dx, c[1] + h.dy, 0.0014) }
      };
    });

    m.addSource('gf-3d-wx-haz-src', { type: 'geojson', data: { type: 'FeatureCollection', features: hazFeats } });
    m.addLayer({
      id: 'gf-3d-wx-hazards',
      type: 'fill-extrusion',
      source: 'gf-3d-wx-haz-src',
      paint: {
        'fill-extrusion-color': ['get', 'col'],
        'fill-extrusion-height': ['get', 'h'],
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0.72
      }
    });

    startWindAnim(wx.windKmh, wx.windDir);
  }

  function renderWxCard(wx) {
    var body = document.getElementById('gf-wx-body');
    if (!body) return;
    body.innerHTML =
      '<div class="gf-wx-grid">' +
        '<div class="gf-wx-cell"><span>Temp</span><strong>' + wx.tempC.toFixed(1) + ' °C</strong></div>' +
        '<div class="gf-wx-cell"><span>Rain</span><strong>' + wx.rainMm.toFixed(1) + ' mm/h</strong></div>' +
        '<div class="gf-wx-cell"><span>Cloud</span><strong>' + Math.round(wx.cloudPct) + '%</strong></div>' +
        '<div class="gf-wx-cell"><span>Wind</span><strong>' + Math.round(wx.windKmh) + ' km/h · ' + Math.round(wx.windDir) + '°</strong></div>' +
      '</div>' +
      '<div class="gf-wx-scale">' +
        '<div><i style="background:' + (wx.rainMm > 0.1 ? '#4dabf7' : '#d8e2dc') + '"></i> Translucent Cloud / Rain Columns</div>' +
        '<div><i style="background:#f08c00"></i> Heat Spike · <i style="background:#d90429"></i> Fire Spike · <i style="background:#1971c2"></i> Flood Spike</div>' +
      '</div>' +
      (wx.offlineNote ? '<div class="gf-wx-src" style="color:#7c241b"><b>Offline / proxy caveat:</b> ' + esc(wx.offlineNote) + '</div>' : '') +
      '<div class="gf-wx-src"><b>Source:</b> ' + esc(wx.source) + '<br><b>Licence:</b> ' + esc(wx.licence) + '<br><b>Data as of:</b> ' + esc(wx.asof) + ' (user-triggered, zero polling)</div>';
  }

  function refreshWeather() {
    var m = getMap();
    if (!m || !state.active || !state.wxOpen || state.wxFetching) return;
    state.wxFetching = true;
    var c = state.center || [m.getCenter().lng, m.getCenter().lat];
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + c[1].toFixed(4) +
      '&longitude=' + c[0].toFixed(4) +
      '&current=temperature_2m,precipitation,rain,cloud_cover,wind_speed_10m,wind_direction_10m&timezone=Australia%2FBrisbane';

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tId = controller ? setTimeout(function () { controller.abort(); }, 6000) : null;

    fetch(url, controller ? { signal: controller.signal } : {})
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        if (tId) clearTimeout(tId);
        var cur = (d && d.current) || {};
        var wx = {
          tempC: Number(cur.temperature_2m != null ? cur.temperature_2m : 24),
          rainMm: Number(cur.rain != null ? cur.rain : (cur.precipitation || 0)),
          cloudPct: Number(cur.cloud_cover != null ? cur.cloud_cover : 30),
          windKmh: Number(cur.wind_speed_10m != null ? cur.wind_speed_10m : 12),
          windDir: Number(cur.wind_direction_10m != null ? cur.wind_direction_10m : 115),
          source: 'Open-Meteo (BoM ACCESS-G / ECMWF) + QFES/BoM hazard context',
          licence: 'CC BY 4.0',
          asof: cur.time ? cur.time.replace('T', ' ') + ' AEST' : new Date().toISOString().slice(0, 16) + 'Z',
          offlineNote: ''
        };
        state.wxData = wx;
        state.wxFetching = false;
        renderWxCard(wx);
        render3DWeatherLayers(wx);
      })
      .catch(function () {
        if (tId) clearTimeout(tId);
        state.wxFetching = false;
        var fallback = {
          tempC: 24.0,
          rainMm: 0.0,
          cloudPct: 25,
          windKmh: 10,
          windDir: 110,
          source: 'Survey Sheet calm baseline (live Open-Meteo / BoM feed unreachable)',
          licence: 'CC BY 4.0 when online',
          asof: 'Offline fallback (' + new Date().toISOString().slice(0, 10) + ')',
          offlineNote: 'Live weather API unavailable offline or blocked; showing calm baseline without errors.'
        };
        state.wxData = fallback;
        renderWxCard(fallback);
        render3DWeatherLayers(fallback);
      });
  }

  function toggleWeather(force) {
    if (!state.active) return;
    state.wxOpen = typeof force === 'boolean' ? force : !state.wxOpen;
    var card = document.getElementById('gf-3d-wx-card');
    var btn = document.getElementById('gf-3d-wx-btn');
    if (card) card.hidden = !state.wxOpen;
    if (btn) btn.setAttribute('aria-pressed', String(state.wxOpen));

    if (state.wxOpen) {
      refreshWeather();
    } else {
      stopWindAnim();
      var m = getMap();
      if (m) {
        removeLayerSafe(m, 'gf-3d-wx-clouds');
        removeLayerSafe(m, 'gf-3d-wx-hazards');
        removeSourceSafe(m, 'gf-3d-wx-cld-src');
        removeSourceSafe(m, 'gf-3d-wx-haz-src');
      }
    }
  }

  function enter(opts) {
    var m = getMap();
    if (!m) return;
    ensureUI();
    opts = opts || {};
    var c = (opts.lng != null && opts.lat != null) ? [Number(opts.lng), Number(opts.lat)] : [m.getCenter().lng, m.getCenter().lat];
    state.center = c;
    state.focusLabel = opts.title || (c[1].toFixed(4) + ', ' + c[0].toFixed(4));
    state.active = true;
    state.selectedRec = null;

    document.body.classList.add('gf-3d-active');
    var btn = document.getElementById('gf-3d-btn');
    if (btn) btn.setAttribute('aria-pressed', 'true');
    var bar = document.getElementById('gf-3d-bar');
    if (bar) bar.hidden = false;
    var foc = document.getElementById('gf-3d-focus');
    if (foc) foc.textContent = state.focusLabel;

    // Enable 3D terrain & sync #t3d checkbox
    try {
      if (m.getSource('dem')) {
        m.setTerrain({ source: (window.gfVeg && window.gfVeg.terrainSource()) || 'dem', exaggeration: 1.75 });
      }
    } catch (_) {}
    var t3d = document.getElementById('t3d');
    if (t3d && !t3d.checked) t3d.checked = true;

    var targetZoom = Math.max(m.getZoom(), 13.4);
    m.easeTo({ center: c, zoom: targetZoom, pitch: state.tiltHigh ? 74 : 62, bearing: -26, duration: 750 });

    ensureDatasets().then(function (ds) {
      if (!window.gfQld) return ds;
      var bb = [c[0] - 0.12, c[1] - 0.10, c[0] + 0.12, c[1] + 0.10];
      if (!ds.base) ds.base = { boreholes: ds.boreholes, minocc: ds.minocc, hotspots: ds.coreHotspots || [], veins: ds.veins };
      return window.gfQld.query(['boreholes','boreholes_core','minocc','veins'], bb).then(function (q) {
        var grid = window.gfGrid ? window.gfGrid.loadBBox(bb) : Promise.resolve([]);
        return grid.then(function (ts) {
          if (state.center !== c) return ds;
          var base = ds.base;
          function merge(original, added, key) {
            var out = original.slice(), seen = new Set(original.map(key));
            added.forEach(function (f) { var k = key(f); if (!seen.has(k)) { seen.add(k); out.push(f); } });
            return out;
          }
          var mark = function (fs) { return (fs || []).map(function (f) { return { type: f.type, geometry: f.geometry, properties: Object.assign({}, f.properties, { statewide3d: true }) }; }); };
          var pt = function (f) { return f.geometry.type + ':' + (f.geometry.type === 'Point' ? f.geometry.coordinates.map(function (v) { return Number(v).toFixed(4); }).join(',') : JSON.stringify(f.geometry.coordinates[0])); };
          ds.boreholes = merge(base.boreholes, mark((q.boreholes || []).concat(q.boreholes_core || [])), function (f) { return f.properties.bore_no != null ? String(f.properties.bore_no) : pt(f); });
          ds.minocc = merge(base.minocc, mark(q.minocc), function (f) { return f.properties.site_no != null ? String(f.properties.site_no) : pt(f); });
          var vs = [];
          mark(q.veins).forEach(function (f) {
            var g = f.geometry, lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
            lines.forEach(function (l) { vs.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: l }, properties: Object.assign({}, f.properties, { kind: 'mapped', desc: f.properties.id_desc || 'Dyke or vein' }) }); });
          });
          ds.veins = merge(base.veins, vs, pt);
          var hs = []; ts.forEach(function (t) { hs = hs.concat(t.hot.features); });
          ds.hotspots = merge(base.hotspots, hs, function (f) { return String(f.properties.id); });
          ds.statewideMissing = false;
          return ds;
        });
      }).catch(function (e) {
        console.warn('3D statewide data', e);
        ds.statewideMissing = true;
        return ds;
      });
    }).then(function (ds) {
      if (!state.active || state.center !== c) return;
      var nearby = collectNearbyIntercepts(ds, c, 8.0);
      install3DLayers(nearby);
      toggleSlice(true);
    });
  }

  function exit() {
    var m = getMap();
    stopOrbit();
    if (state.wxOpen) toggleWeather(false);
    state.active = false;

    document.body.classList.remove('gf-3d-active');
    var btn = document.getElementById('gf-3d-btn');
    if (btn) btn.setAttribute('aria-pressed', 'false');
    var bar = document.getElementById('gf-3d-bar');
    if (bar) bar.hidden = true;
    var slice = document.getElementById('gf-3d-slice');
    if (slice) slice.hidden = true;
    var wx = document.getElementById('gf-3d-wx-card');
    if (wx) wx.hidden = true;

    clear3DLayers();
    if (m) {
      try { m.setTerrain(null); } catch (_) {}
      m.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    }
    var t3d = document.getElementById('t3d');
    if (t3d && t3d.checked) t3d.checked = false;
  }

  function toggle(opts) {
    if (state.active) exit();
    else enter(opts);
  }

  function init() {
    ensureUI();
    var m = getMap();
    if (m && m.on) {
      m.on('dragstart', stopOrbit);
      m.on('moveend', function () {
        if (state.active && state.sliceOpen) drawSlice();
      });
    }
    // Global delegation for "Inspect in 3D" buttons inside hotspot, borehole, MinOcc & map popups
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-inspect3d]') : null;
      if (!btn) return;
      ev.preventDefault();
      var lng = parseFloat(btn.getAttribute('data-lng'));
      var lat = parseFloat(btn.getAttribute('data-lat'));
      var title = btn.getAttribute('data-title') || '';
      if (isFinite(lng) && isFinite(lat)) {
        enter({ lng: lng, lat: lat, title: title });
      } else {
        enter({ title: title });
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 150); });
  } else {
    setTimeout(init, 150);
  }

  G.gfDeep3D = {
    VERSION: VERSION,
    enter: enter,
    exit: exit,
    toggle: toggle,
    isActive: function () { return state.active; },
    toggleSlice: toggleSlice,
    toggleWeather: toggleWeather,
    refreshWeather: refreshWeather,
    setSliceAzimuth: setSliceAzimuth,
    setSliceLength: setSliceLength,
    getState: function () {
      return {
        active: state.active,
        orbiting: state.orbiting,
        sliceOpen: state.sliceOpen,
        wxOpen: state.wxOpen,
        azimuth: state.azimuth,
        spanKm: state.spanKm,
        interceptCount: state.projected.length,
        wxData: state.wxData
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
