/* GeoFossick 3D Weather — Standalone Volumetric 3D Weather App (v=20261222a).
   Runs on the shared GeoFossick core (core/rules.js, core/storage.js, core/engine.js,
   core/search.js, core/quickrail.js, core/lidar_lod.js).
   - Hero 3D Volumetric Weather mode active by default, with clean 2D Survey Sheet toggle.
   - Multi-tier volumetric cloud & rain columns, animated wind streamlines, extruded hazard spikes,
     on-demand RainViewer radar deck, and 48 h forecast scrubber from a single payload.
   - Zero background polling. Zero prospecting/fossicking clutter. Zero nav-seq references.
   - Strict attribution hard rule: Source, Licence, and Data-as-of on every dataset.
   - Honest offline fallback: never fabricates weather readings when offline. */
(function () {
  'use strict';

  var V = '20261222a';
  var E = window.gfEngine;
  var R = window.gfRules;
  var S = window.gfStorage;

  if (S) S.touchMeta('weather');

  var suiteSlot = document.getElementById('wx-suite-slot');
  if (suiteSlot && E) suiteSlot.innerHTML = E.renderSuiteSwitcherHtml('weather');

  var HORIZONS = [
    { offsetH: 0, label: 'Now' },
    { offsetH: 3, label: '+3h' },
    { offsetH: 6, label: '+6h' },
    { offsetH: 12, label: '+12h' },
    { offsetH: 24, label: '+24h' },
    { offsetH: 48, label: '+48h' }
  ];

  var SOURCES = [
    {
      name: 'Live Volumetric Forecast, Wind & UV (Open-Meteo BOM ACCESS-G / ECMWF)',
      source: 'Open-Meteo Weather API (Australian Bureau of Meteorology ACCESS-G & ECMWF IFS)',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      asOf: 'live on-demand'
    },
    {
      name: 'Rain Radar Deck (on-demand toggle)',
      source: 'RainViewer Weather Radar API',
      licence: 'RainViewer Free API Attribution',
      licenceUrl: 'https://www.rainviewer.com/api.html',
      asOf: 'live on-demand'
    },
    {
      name: 'AWS Terrarium 3D Elevation DEM',
      source: 'Mapzen / AWS Terrain Tiles (SRTM, Geoscience Australia, USGS)',
      licence: 'Open Data / Public Domain',
      asOf: '2026-12-16'
    },
    {
      name: 'QLD & NSW Basemaps & Viewport LiDAR LOD Registry',
      source: (E ? E.ATTR_QLD + ' / ' + E.ATTR_SIX : 'State of Queensland / Spatial Services NSW'),
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      asOf: '2026-12-20'
    },
    {
      name: 'Official Weather & Bushfire Warnings (Direct Links)',
      source: 'Bureau of Meteorology (BOM), Queensland Fire Department (QFES), NSW RFS',
      licence: 'CC BY 4.0 / Official Government Feeds',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      asOf: 'live on-demand'
    }
  ];

  function renderAttribution() {
    var html = R ? SOURCES.map(function (s) { return R.formatAttribution(s); }).join('') : '';
    var srcList = document.getElementById('wx-src-list');
    if (srcList) srcList.innerHTML = html;
    var attrBody = document.getElementById('wx-attr-body');
    if (attrBody) {
      attrBody.innerHTML = SOURCES.map(function (s) {
        return '<div style="margin-bottom:5px;padding-bottom:4px;border-bottom:1px solid rgba(43,32,21,0.14)">' +
          '<b>' + esc(s.name) + '</b><br>' +
          'Source: ' + esc(s.source) + ' · Licence: ' + esc(s.licence) + ' · Data as of: ' + esc(s.asOf) +
          '</div>';
      }).join('');
    }
  }
  renderAttribution();

  // Parse optional ?lat=&lon=&zoom= deep links
  var params = new URLSearchParams(location.search || '');
  var hasParamCoords = params.get('lat') !== null && params.get('lon') !== null;
  var startLat = hasParamCoords ? Number(params.get('lat')) : -26.69;
  var startLon = hasParamCoords ? Number(params.get('lon')) : 152.96;
  var startZoom = params.get('zoom') ? Number(params.get('zoom')) : (hasParamCoords ? 11.5 : 10.5);

  var state = {
    mode3d: true,
    baseId: 'sat',
    orbiting: false,
    orbitRaf: 0,
    windRaf: 0,
    horizonIdx: 0,
    center: [startLon, startLat],
    locLabel: hasParamCoords ? (startLat.toFixed(3) + ', ' + startLon.toFixed(3)) : 'Sunshine Coast · SE Queensland',
    showClouds: true,
    showWind: true,
    showHazards: true,
    showRadar: false,
    radarLoaded: false,
    payload: null, // single Open-Meteo response
    fetchedAt: null,
    offline: false,
    fetching: false,
    fetchCount: 0
  };

  var map = window.wxMap = new maplibregl.Map({
    container: 'wx-map',
    center: state.center,
    zoom: startZoom,
    pitch: 60,
    bearing: -18,
    maxPitch: 80,
    style: {
      version: 8,
      sources: {},
      glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
      layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#18222c' } }]
    },
    attributionControl: false
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  // Populate base selector
  var baseSel = document.getElementById('wx-base-sel');
  if (baseSel && E) {
    Object.keys(E.BASES).forEach(function (k) {
      var opt = document.createElement('option');
      opt.value = k;
      opt.textContent = E.BASES[k].name;
      if (k === state.baseId) opt.selected = true;
      baseSel.appendChild(opt);
    });
  }

  // Populate SEQ & corridor region jumps
  var regBox = document.getElementById('wx-regions');
  if (regBox && E) {
    E.REGIONS.forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = r[0];
      b.addEventListener('click', function () {
        state.center = [r[1][0], r[1][1]];
        state.locLabel = r[0];
        map.flyTo({ center: state.center, zoom: Math.max(9.5, r[2]), pitch: state.mode3d ? 60 : 0, duration: 750 });
        fetchWeather(state.center[0], state.center[1], r[0]);
      });
      regBox.appendChild(b);
    });
  }

  function esc(s) {
    return (R && R.esc) ? R.esc(s) : String(s == null ? '' : s);
  }

  function degToCompass(deg) {
    var dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
  }

  function makeHexPoly(lng, lat, rDeg) {
    var ring = [];
    for (var i = 0; i <= 6; i++) {
      var a = (i * Math.PI) / 3;
      ring.push([lng + Math.cos(a) * rDeg, lat + Math.sin(a) * rDeg * 0.88]);
    }
    return [ring];
  }

  function setBase(id) {
    state.baseId = id;
    if (!E) return;
    Object.keys(E.BASES).forEach(function (k) {
      if (E.BASES[k].none) return;
      if (E.BASES[k].hillshade) {
        if (map.getLayer('base-dem')) map.setLayoutProperty('base-dem', 'visibility', k === id ? 'visible' : 'none');
      } else if (map.getLayer('base-' + k)) {
        map.setLayoutProperty('base-' + k, 'visibility', k === id ? 'visible' : 'none');
      }
    });
    if (baseSel && baseSel.value !== id) baseSel.value = id;
  }

  function updateCredits() {
    if (!E) return;
    var c = E.computeRegionCredits(map.getBounds());
    var el = document.getElementById('wx-credits');
    if (el) el.textContent = c.text + ' · Forecast: Open-Meteo (CC BY 4.0)';
  }

  function removeLayerSafe(id) {
    try { if (map.getLayer(id)) map.removeLayer(id); } catch (_) {}
  }
  function removeSourceSafe(id) {
    try { if (map.getSource(id)) map.removeSource(id); } catch (_) {}
  }

  /* ==== Wind Streamline Animation (rAF only when visible, active & in 3D mode) ==== */
  var windCanvas = document.getElementById('wx-wind-canvas');
  var windParticles = [];

  function stopWindAnim() {
    if (state.windRaf) {
      cancelAnimationFrame(state.windRaf);
      state.windRaf = 0;
    }
    if (windCanvas) windCanvas.hidden = true;
  }

  function startWindAnim(speedKmh, dirDeg) {
    if (!windCanvas || !state.mode3d || !state.showWind || document.hidden || state.offline) {
      stopWindAnim();
      return;
    }
    windCanvas.hidden = false;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = window.innerWidth;
    var H = window.innerHeight;
    windCanvas.width = Math.round(W * dpr);
    windCanvas.height = Math.round(H * dpr);
    var ctx = windCanvas.getContext('2d');

    if (!windParticles.length) {
      for (var i = 0; i < 56; i++) {
        windParticles.push({
          x: Math.random() * W,
          y: Math.random() * H,
          len: 20 + Math.random() * 28,
          alpha: 0.28 + Math.random() * 0.34
        });
      }
    }

    cancelAnimationFrame(state.windRaf);
    function frame() {
      if (!state.mode3d || !state.showWind || document.hidden || state.offline) {
        stopWindAnim();
        return;
      }
      var bearing = 0;
      try { bearing = map.getBearing() || 0; } catch (_) {}
      // Direction wind blows TOWARD adjusted by camera bearing
      var rad = ((dirDeg + 180 - bearing) * Math.PI) / 180;
      var spd = Math.max(0.9, Math.min(4.8, (speedKmh || 8) * 0.095));
      var vx = Math.sin(rad) * spd;
      var vy = -Math.cos(rad) * spd;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);
      ctx.lineWidth = 1.65;
      ctx.lineCap = 'round';
      for (var j = 0; j < windParticles.length; j++) {
        var pt = windParticles[j];
        pt.x += vx;
        pt.y += vy;
        if (pt.x < -36) pt.x = W + 24;
        if (pt.x > W + 36) pt.x = -24;
        if (pt.y < -36) pt.y = H + 24;
        if (pt.y > H + 36) pt.y = -24;
        ctx.strokeStyle = 'rgba(224, 242, 254, ' + pt.alpha.toFixed(2) + ')';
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

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopWindAnim();
      stopOrbit();
    } else if (state.mode3d && state.showWind && state.payload) {
      var snap = getHorizonSnapshot(state.horizonIdx);
      if (snap) startWindAnim(snap.windKmh, snap.windDir);
    }
  });

  /* ==== Orbit helper ==== */
  function stopOrbit() {
    state.orbiting = false;
    if (state.orbitRaf) { cancelAnimationFrame(state.orbitRaf); state.orbitRaf = 0; }
    var ob = document.getElementById('wx-orbit-btn');
    if (ob) { ob.setAttribute('aria-pressed', 'false'); ob.classList.remove('active'); }
  }

  function toggleOrbit() {
    if (!state.mode3d) return;
    state.orbiting = !state.orbiting;
    var ob = document.getElementById('wx-orbit-btn');
    if (ob) { ob.setAttribute('aria-pressed', String(state.orbiting)); ob.classList.toggle('active', state.orbiting); }
    if (state.orbiting) {
      var last = performance.now();
      function step(now) {
        if (!state.orbiting || !state.mode3d || document.hidden) { stopOrbit(); return; }
        var dt = Math.min(50, now - last);
        last = now;
        try { map.setBearing(map.getBearing() + dt * 0.011); } catch (_) {}
        state.orbitRaf = requestAnimationFrame(step);
      }
      state.orbitRaf = requestAnimationFrame(step);
    } else {
      stopOrbit();
    }
  }

  /* ==== Extract horizon snapshot from the single Open-Meteo payload ==== */
  function getHorizonSnapshot(hIdx) {
    if (!state.payload) return null;
    var p = state.payload;
    var hCfg = HORIZONS[hIdx] || HORIZONS[0];
    var hr = p.hourly || {};
    var times = hr.time || [];
    var nowIdx = 0;
    if (p.current && p.current.time && times.length) {
      var curPrefix = p.current.time.slice(0, 13);
      for (var i = 0; i < times.length; i++) {
        if (times[i].slice(0, 13) === curPrefix) { nowIdx = i; break; }
      }
    }
    var idx = Math.min(Math.max(0, nowIdx + hCfg.offsetH), Math.max(0, times.length - 1));
    var useCurrent = (hCfg.offsetH === 0 && p.current);

    var tempC = useCurrent ? Number(p.current.temperature_2m) : Number(hr.temperature_2m && hr.temperature_2m[idx]);
    var rainMm = useCurrent ? Number(p.current.precipitation) : Number(hr.precipitation && hr.precipitation[idx]);
    var rainProb = Number(hr.precipitation_probability && hr.precipitation_probability[idx]);
    var cloudPct = useCurrent ? Number(p.current.cloud_cover) : Number(hr.cloud_cover && hr.cloud_cover[idx]);
    var cloudLow = Number(hr.cloud_cover_low && hr.cloud_cover_low[idx]);
    var cloudMid = Number(hr.cloud_cover_mid && hr.cloud_cover_mid[idx]);
    var cloudHigh = Number(hr.cloud_cover_high && hr.cloud_cover_high[idx]);
    var windKmh = useCurrent ? Number(p.current.wind_speed_10m) : Number(hr.wind_speed_10m && hr.wind_speed_10m[idx]);
    var windDir = useCurrent ? Number(p.current.wind_direction_10m) : Number(hr.wind_direction_10m && hr.wind_direction_10m[idx]);
    var gustKmh = useCurrent ? Number(p.current.wind_gusts_10m) : Number(hr.wind_gusts_10m && hr.wind_gusts_10m[idx]);
    var uvIdx = Number(hr.uv_index && hr.uv_index[idx]);
    var stamp = useCurrent ? (p.current.time || '') : (times[idx] || '');

    return {
      offsetH: hCfg.offsetH,
      label: hCfg.label,
      stamp: stamp ? stamp.replace('T', ' ') + ' AEST' : hCfg.label,
      tempC: isFinite(tempC) ? tempC : 0,
      rainMm: isFinite(rainMm) ? rainMm : 0,
      rainProb: isFinite(rainProb) ? rainProb : 0,
      cloudPct: isFinite(cloudPct) ? cloudPct : 0,
      cloudLow: isFinite(cloudLow) ? cloudLow : (isFinite(cloudPct) ? cloudPct * 0.6 : 0),
      cloudMid: isFinite(cloudMid) ? cloudMid : (isFinite(cloudPct) ? cloudPct * 0.5 : 0),
      cloudHigh: isFinite(cloudHigh) ? cloudHigh : (isFinite(cloudPct) ? cloudPct * 0.4 : 0),
      windKmh: isFinite(windKmh) ? windKmh : 0,
      windDir: isFinite(windDir) ? windDir : 0,
      gustKmh: isFinite(gustKmh) ? gustKmh : 0,
      uvIdx: isFinite(uvIdx) ? uvIdx : 0
    };
  }

  function classifyHazards(snap) {
    var heatSev = snap.tempC >= 36 ? 3 : snap.tempC >= 32 ? 2 : snap.tempC >= 28 ? 1 : 0;
    var floodSev = snap.rainMm >= 12 ? 3 : snap.rainMm >= 4 ? 2 : snap.rainMm >= 1 ? 1 : 0;
    var fireSev = (snap.tempC >= 32 && snap.windKmh >= 25 && snap.rainMm < 0.2) ? 3
      : (snap.tempC >= 29 && snap.windKmh >= 18 && snap.rainMm < 0.5) ? 2
      : (snap.tempC >= 26 && snap.rainMm < 0.2) ? 1 : 0;
    var windSev = snap.gustKmh >= 55 || snap.windKmh >= 40 ? 3
      : snap.gustKmh >= 35 || snap.windKmh >= 25 ? 2
      : snap.windKmh >= 15 ? 1 : 0;
    var uvSev = snap.uvIdx >= 11 ? 3 : snap.uvIdx >= 8 ? 2 : snap.uvIdx >= 6 ? 1 : 0;

    var LABELS = ['Low', 'Moderate', 'High', 'Severe'];
    var COLS = ['#3b5bdb', '#f59f00', '#e8590c', '#d90429'];
    var CLS = ['wx-sev-low', 'wx-sev-mod', 'wx-sev-high', 'wx-sev-sev'];

    return [
      { id: 'heat', name: 'Heat', sev: heatSev, label: LABELS[heatSev], col: COLS[heatSev], cls: CLS[heatSev], height: 180 + heatSev * 210, dx: -0.022, dy: 0.011, detail: snap.tempC.toFixed(1) + ' °C' },
      { id: 'flood', name: 'Flood / Creek', sev: floodSev, label: LABELS[floodSev], col: COLS[floodSev], cls: CLS[floodSev], height: 180 + floodSev * 230 + snap.rainMm * 28, dx: 0.020, dy: -0.012, detail: snap.rainMm.toFixed(1) + ' mm/h' },
      { id: 'fire', name: 'Fire Wx', sev: fireSev, label: LABELS[fireSev], col: COLS[fireSev], cls: CLS[fireSev], height: 180 + fireSev * 220, dx: 0.004, dy: 0.022, detail: snap.tempC.toFixed(0) + '° / ' + Math.round(snap.windKmh) + ' km/h' },
      { id: 'wind', name: 'Storm / Wind', sev: windSev, label: LABELS[windSev], col: COLS[windSev], cls: CLS[windSev], height: 160 + windSev * 200, dx: -0.014, dy: -0.018, detail: 'Gust ' + Math.round(snap.gustKmh) + ' km/h' },
      { id: 'uv', name: 'UV', sev: uvSev, label: LABELS[uvSev], col: COLS[uvSev], cls: CLS[uvSev], height: 140 + uvSev * 160, dx: 0.026, dy: 0.014, detail: 'UV ' + snap.uvIdx.toFixed(1) }
    ];
  }

  /* ==== Render Volumetric 3D Cloud & Rain Columns + Hazard Spikes ==== */
  function clearVolumetricLayers() {
    removeLayerSafe('wx-clouds-low');
    removeLayerSafe('wx-clouds-high');
    removeLayerSafe('wx-rain-cols');
    removeLayerSafe('wx-hazard-spikes');
    removeLayerSafe('wx-hazard-labels');
    removeSourceSafe('wx-clouds-low-src');
    removeSourceSafe('wx-clouds-high-src');
    removeSourceSafe('wx-rain-cols-src');
    removeSourceSafe('wx-hazard-src');
  }

  function renderVolumetricLayers(snap) {
    clearVolumetricLayers();
    if (!state.mode3d || !snap || state.offline || !map.getStyle()) return;

    var c = state.center;
    var haz = classifyHazards(snap);

    if (state.showClouds) {
      // Multi-tier volumetric cloud decks + vertical rain-intensity columns
      var cellOffsets = [
        [-0.036, 0.020, 1.05, 0.013], [-0.012, 0.028, 0.92, 0.012], [0.018, 0.024, 1.00, 0.013],
        [-0.028, -0.004, 1.15, 0.014], [0.000, 0.002, 1.25, 0.015], [0.030, -0.002, 0.95, 0.013],
        [-0.032, -0.026, 0.85, 0.012], [0.004, -0.028, 1.08, 0.013], [0.034, -0.022, 0.88, 0.012]
      ];
      var lowFeats = [];
      var highFeats = [];
      var rainFeats = [];
      var isRain = snap.rainMm > 0.05 || snap.rainProb >= 40;
      var lowThickness = Math.round(140 + (Math.max(12, snap.cloudLow || snap.cloudPct) / 100) * 520);
      var highThickness = Math.round(180 + (Math.max(10, snap.cloudHigh || snap.cloudPct) / 100) * 680);

      cellOffsets.forEach(function (o, idx) {
        var lng = c[0] + o[0];
        var lat = c[1] + o[1];
        var scale = o[2];
        var rad = o[3];

        // Low-to-mid volumetric cloud deck
        var baseLow = 420 + (idx % 3) * 75;
        lowFeats.push({
          type: 'Feature',
          properties: {
            base: baseLow,
            h: Math.round(baseLow + lowThickness * scale),
            col: isRain ? '#4c8ec9' : '#cfdce8'
          },
          geometry: { type: 'Polygon', coordinates: makeHexPoly(lng, lat, rad) }
        });

        // Upper anvil / cirrus cloud deck
        var baseHigh = baseLow + lowThickness + 160;
        highFeats.push({
          type: 'Feature',
          properties: {
            base: baseHigh,
            h: Math.round(baseHigh + highThickness * scale * 0.65),
            col: isRain ? '#8ecae6' : '#f1f5f9'
          },
          geometry: { type: 'Polygon', coordinates: makeHexPoly(lng + 0.004, lat - 0.003, rad * 0.82) }
        });

        // Vertical translucent rain-intensity column from cloud base down to terrain
        if (isRain || idx % 2 === 0) {
          var rainH = Math.round(baseLow * (snap.rainMm > 0.1 ? 0.98 : 0.68));
          var rainCol = snap.rainMm >= 8 ? '#1864ab' : snap.rainMm >= 2 ? '#1c7ed6' : '#4dabf7';
          rainFeats.push({
            type: 'Feature',
            properties: {
              base: 10,
              h: Math.max(120, rainH),
              col: rainCol
            },
            geometry: { type: 'Polygon', coordinates: makeHexPoly(lng, lat, rad * 0.42) }
          });
        }
      });

      map.addSource('wx-clouds-low-src', { type: 'geojson', data: { type: 'FeatureCollection', features: lowFeats } });
      map.addLayer({
        id: 'wx-clouds-low',
        type: 'fill-extrusion',
        source: 'wx-clouds-low-src',
        paint: {
          'fill-extrusion-color': ['get', 'col'],
          'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-opacity': isRain ? 0.36 : 0.24
        }
      });

      map.addSource('wx-clouds-high-src', { type: 'geojson', data: { type: 'FeatureCollection', features: highFeats } });
      map.addLayer({
        id: 'wx-clouds-high',
        type: 'fill-extrusion',
        source: 'wx-clouds-high-src',
        paint: {
          'fill-extrusion-color': ['get', 'col'],
          'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-opacity': 0.20
        }
      });

      map.addSource('wx-rain-cols-src', { type: 'geojson', data: { type: 'FeatureCollection', features: rainFeats } });
      map.addLayer({
        id: 'wx-rain-cols',
        type: 'fill-extrusion',
        source: 'wx-rain-cols-src',
        paint: {
          'fill-extrusion-color': ['get', 'col'],
          'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-opacity': snap.rainMm > 0.1 ? 0.44 : 0.16
        }
      });
    }

    if (state.showHazards) {
      var hazFeats = haz.map(function (h) {
        return {
          type: 'Feature',
          properties: {
            name: h.name,
            label: h.name + ': ' + h.label,
            detail: h.detail,
            col: h.col,
            h: h.height
          },
          geometry: { type: 'Polygon', coordinates: makeHexPoly(c[0] + h.dx, c[1] + h.dy, 0.0038) }
        };
      });
      map.addSource('wx-hazard-src', { type: 'geojson', data: { type: 'FeatureCollection', features: hazFeats } });
      map.addLayer({
        id: 'wx-hazard-spikes',
        type: 'fill-extrusion',
        source: 'wx-hazard-src',
        paint: {
          'fill-extrusion-color': ['get', 'col'],
          'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.86
        }
      });
      map.addLayer({
        id: 'wx-hazard-labels',
        type: 'symbol',
        source: 'wx-hazard-src',
        layout: {
          'text-field': ['get', 'label'],
          'text-size': 11,
          'text-offset': [0, -1.2],
          'text-anchor': 'bottom'
        },
        paint: {
          'text-color': '#fbf6e8',
          'text-halo-color': '#1b1713',
          'text-halo-width': 1.5
        }
      });
    }
  }

  /* ==== On-Demand RainViewer Radar Deck ==== */
  function toggleRadarDeck(on) {
    state.showRadar = on;
    if (!on) {
      if (map.getLayer('wx-radar-deck')) map.setLayoutProperty('wx-radar-deck', 'visibility', 'none');
      return;
    }
    if (state.radarLoaded && map.getLayer('wx-radar-deck')) {
      map.setLayoutProperty('wx-radar-deck', 'visibility', 'visible');
      return;
    }
    fetch('https://api.rainviewer.com/public/weather-maps.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.radar || !d.radar.past || !d.radar.past.length) return;
        var latest = d.radar.past[d.radar.past.length - 1];
        var tileUrl = (d.host || 'https://tilecache.rainviewer.com') + latest.path + '/256/{z}/{x}/{y}/2/1_1.png';
        removeLayerSafe('wx-radar-deck');
        removeSourceSafe('wx-radar-deck-src');
        map.addSource('wx-radar-deck-src', {
          type: 'raster',
          tiles: [tileUrl],
          tileSize: 256,
          maxzoom: 7,
          attribution: 'Weather radar by RainViewer'
        });
        var beforeId = map.getLayer('wx-clouds-low') ? 'wx-clouds-low' : undefined;
        map.addLayer({
          id: 'wx-radar-deck',
          type: 'raster',
          source: 'wx-radar-deck-src',
          paint: { 'raster-opacity': 0.58 }
        }, beforeId);
        state.radarLoaded = true;
      })
      .catch(function () {});
  }

  /* ==== Render Forecast Summary Card & Scrubber ==== */
  function renderSnapshot(hIdx) {
    state.horizonIdx = hIdx;
    document.querySelectorAll('.wx-h-btn').forEach(function (b) {
      b.classList.toggle('active', Number(b.dataset.hIdx) === hIdx);
    });
    var rangeEl = document.getElementById('wx-scrub-range');
    if (rangeEl && Number(rangeEl.value) !== hIdx) rangeEl.value = String(hIdx);

    var offBanner = document.getElementById('wx-offline-banner');
    if (offBanner) offBanner.hidden = !state.offline;

    var locEl = document.getElementById('wx-loc-title');
    if (locEl) locEl.textContent = state.locLabel;

    var snap = getHorizonSnapshot(hIdx);
    if (!snap || state.offline) {
      document.getElementById('wx-horizon-stamp').textContent = state.offline ? 'Offline · no live feed' : 'Loading…';
      document.getElementById('wx-m-temp').textContent = '—';
      document.getElementById('wx-m-rain').textContent = '—';
      document.getElementById('wx-m-wind').textContent = '—';
      document.getElementById('wx-m-cloud').textContent = '—';
      document.getElementById('wx-haz-row').innerHTML = '';
      clearVolumetricLayers();
      stopWindAnim();
      return;
    }

    document.getElementById('wx-horizon-stamp').textContent = snap.label + ' · ' + snap.stamp;
    document.getElementById('wx-m-temp').textContent = snap.tempC.toFixed(1) + ' °C';
    document.getElementById('wx-m-rain').textContent = snap.rainMm.toFixed(1) + ' mm (' + Math.round(snap.rainProb) + '%)';
    document.getElementById('wx-m-wind').textContent = Math.round(snap.windKmh) + ' km/h ' + degToCompass(snap.windDir);
    document.getElementById('wx-m-cloud').textContent = Math.round(snap.cloudPct) + '%';

    var haz = classifyHazards(snap);
    document.getElementById('wx-haz-row').innerHTML = haz.map(function (h) {
      return '<span class="wx-pill ' + h.cls + '"><i style="background:' + h.col + '"></i>' +
        esc(h.name) + ': ' + esc(h.label) + '</span>';
    }).join('');

    renderVolumetricLayers(snap);
    if (state.mode3d && state.showWind) startWindAnim(snap.windKmh, snap.windDir);
    else stopWindAnim();
  }

  /* ==== On-Demand Single-Payload Forecast Fetch (ZERO polling) ==== */
  function fetchWeather(lng, lat, label) {
    if (state.fetching) return Promise.resolve();
    state.fetching = true;
    state.center = [lng, lat];
    if (label) state.locLabel = label;

    var btn = document.getElementById('wx-refresh-btn');
    if (btn) btn.disabled = true;

    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(4) +
      '&longitude=' + lng.toFixed(4) +
      '&current=temperature_2m,precipitation,rain,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code' +
      '&hourly=temperature_2m,precipitation,precipitation_probability,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,weather_code' +
      '&forecast_days=3&timezone=Australia%2FBrisbane';

    return fetch(url)
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        if (!d || (!d.current && !d.hourly)) throw new Error('Empty payload');
        state.payload = d;
        state.offline = false;
        state.fetchedAt = new Date().toLocaleString('en-AU', { timeZone: 'Australia/Brisbane' }) + ' AEST';
        state.fetchCount += 1;
        SOURCES[0].asOf = state.fetchedAt;
        renderAttribution();
        renderSnapshot(state.horizonIdx);
      })
      .catch(function () {
        state.offline = true;
        state.payload = null;
        renderSnapshot(state.horizonIdx);
      })
      .finally(function () {
        state.fetching = false;
        if (btn) btn.disabled = false;
      });
  }

  /* ==== 3D Volumetric / 2D Survey Sheet Mode Toggle ==== */
  function set3DMode(on) {
    state.mode3d = !!on;
    var modeBtn = document.getElementById('wx-mode-btn');
    var badge = document.getElementById('wx-mode-badge');
    var orbitBtn = document.getElementById('wx-orbit-btn');
    if (modeBtn) {
      modeBtn.classList.toggle('active', state.mode3d);
      modeBtn.setAttribute('aria-pressed', String(state.mode3d));
    }
    if (badge) {
      badge.textContent = state.mode3d ? '3D VOL' : '2D SHEET';
      badge.classList.toggle('is-2d', !state.mode3d);
    }
    if (orbitBtn) orbitBtn.disabled = !state.mode3d;

    if (state.mode3d) {
      try { if (map.getSource('dem-src')) map.setTerrain({ source: 'dem-src', exaggeration: 1.4 }); } catch (_) {}
      map.easeTo({ pitch: 60, bearing: -18, duration: 480 });
      renderSnapshot(state.horizonIdx);
    } else {
      stopOrbit();
      stopWindAnim();
      clearVolumetricLayers();
      try { map.setTerrain(null); } catch (_) {}
      map.easeTo({ pitch: 0, bearing: 0, duration: 420 });
    }
  }

  /* ==== Map Load: Basemaps, DEM Terrain, Shared Core Widgets ==== */
  map.on('load', function () {
    if (E) {
      map.addSource('dem-src', E.DEM);
      Object.keys(E.BASES).forEach(function (k) {
        var b = E.BASES[k];
        if (b.none) return;
        if (b.hillshade) {
          map.addLayer({
            id: 'base-dem',
            type: 'hillshade',
            source: 'dem-src',
            layout: { visibility: k === state.baseId ? 'visible' : 'none' },
            paint: { 'hillshade-exaggeration': 0.55 }
          });
        } else {
          map.addSource('base-' + k, b.src);
          map.addLayer({
            id: 'base-' + k,
            type: 'raster',
            source: 'base-' + k,
            layout: { visibility: k === state.baseId ? 'visible' : 'none' }
          });
        }
      });
    }

    if (state.mode3d && map.getSource('dem-src')) {
      map.setTerrain({ source: 'dem-src', exaggeration: 1.4 });
    }

    updateCredits();

    // Shared Location & Coordinate Search
    if (window.gfLocSearch) {
      window.__wxLocSearch = window.gfLocSearch.mount({
        container: document.getElementById('wx-search-slot'),
        map: map,
        placeholder: 'Search town or DD/DMS coords…',
        onSelect: function (res) {
          if (!res) return;
          state.center = [res.lon, res.lat];
          state.locLabel = res.label || (res.lat.toFixed(3) + ', ' + res.lon.toFixed(3));
          map.flyTo({ center: state.center, zoom: Math.max(10.5, map.getZoom()), pitch: state.mode3d ? 60 : 0, duration: 750 });
          fetchWeather(res.lon, res.lat, state.locLabel);
        }
      });
    }

    // Shared Quick-Switch Base-Layer Rail
    if (window.gfQuickRail) {
      window.__wxQuickRail = window.gfQuickRail.mount({
        map: function () { return map; },
        setBase: function (id) { setBase(id); },
        getBaseId: function () { return state.baseId; }
      });
    }

    // Shared Viewport LiDAR LOD Badge & Popover
    if (window.gfLidarLOD) {
      window.__wxLidarLOD = window.gfLidarLOD.mount({
        map: function () { return map; }
      });
    }

    // Single-shot GPS origin if no explicit ?lat=&lon= params, falling back cleanly to SEQ default
    if (!hasParamCoords && navigator.geolocation && navigator.geolocation.getCurrentPosition) {
      var gpsSettled = false;
      var fallbackTimer = setTimeout(function () {
        if (!gpsSettled) {
          gpsSettled = true;
          fetchWeather(state.center[0], state.center[1], state.locLabel);
        }
      }, 1500);
      navigator.geolocation.getCurrentPosition(function (pos) {
        if (gpsSettled) return;
        gpsSettled = true;
        clearTimeout(fallbackTimer);
        var glon = pos.coords.longitude;
        var glat = pos.coords.latitude;
        if (isFinite(glon) && isFinite(glat)) {
          state.center = [glon, glat];
          state.locLabel = 'Current GPS · ' + glat.toFixed(3) + ', ' + glon.toFixed(3);
          map.easeTo({ center: state.center, pitch: state.mode3d ? 60 : 0, duration: 500 });
        }
        fetchWeather(state.center[0], state.center[1], state.locLabel);
      }, function () {
        if (gpsSettled) return;
        gpsSettled = true;
        clearTimeout(fallbackTimer);
        fetchWeather(state.center[0], state.center[1], state.locLabel);
      }, { enableHighAccuracy: false, timeout: 1400, maximumAge: 300000 });
    } else {
      fetchWeather(state.center[0], state.center[1], state.locLabel);
    }

    window.__wxReady = true;
  });

  map.on('moveend', updateCredits);
  map.on('dragstart', stopOrbit);

  /* ==== UI Event Bindings ==== */
  document.getElementById('wx-mode-btn').addEventListener('click', function () { set3DMode(!state.mode3d); });
  document.getElementById('wx-orbit-btn').addEventListener('click', toggleOrbit);
  document.getElementById('wx-refresh-btn').addEventListener('click', function () {
    var c = map.getCenter();
    fetchWeather(c.lng, c.lat, state.locLabel);
  });

  var drawer = document.getElementById('wx-drawer');
  var drawerBtn = document.getElementById('wx-drawer-btn');
  drawerBtn.addEventListener('click', function () {
    var hidden = drawer.classList.toggle('collapsed');
    drawerBtn.classList.toggle('active', !hidden);
    drawerBtn.setAttribute('aria-expanded', String(!hidden));
  });

  var srcPop = document.getElementById('wx-src-pop');
  var srcBtn = document.getElementById('wx-src-btn');
  srcBtn.addEventListener('click', function () {
    srcPop.hidden = !srcPop.hidden;
    srcBtn.classList.toggle('active', !srcPop.hidden);
    srcBtn.setAttribute('aria-expanded', String(!srcPop.hidden));
  });
  document.getElementById('wx-src-close').addEventListener('click', function () {
    srcPop.hidden = true;
    srcBtn.classList.remove('active');
    srcBtn.setAttribute('aria-expanded', 'false');
  });

  document.getElementById('wx-tog-clouds').addEventListener('change', function (e) {
    state.showClouds = e.target.checked;
    renderSnapshot(state.horizonIdx);
  });
  document.getElementById('wx-tog-wind').addEventListener('change', function (e) {
    state.showWind = e.target.checked;
    renderSnapshot(state.horizonIdx);
  });
  document.getElementById('wx-tog-hazards').addEventListener('change', function (e) {
    state.showHazards = e.target.checked;
    renderSnapshot(state.horizonIdx);
  });
  document.getElementById('wx-tog-radar').addEventListener('change', function (e) {
    toggleRadarDeck(e.target.checked);
  });

  if (baseSel) {
    baseSel.addEventListener('change', function () {
      setBase(baseSel.value);
      if (window.__wxQuickRail) window.__wxQuickRail.syncExternalBase(baseSel.value);
    });
  }

  document.querySelectorAll('.wx-h-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      renderSnapshot(Number(b.dataset.hIdx) || 0);
    });
  });
  document.getElementById('wx-scrub-range').addEventListener('input', function (e) {
    renderSnapshot(Number(e.target.value) || 0);
  });

  window.addEventListener('resize', function () {
    if (state.mode3d && state.showWind && state.payload && !document.hidden) {
      var snap = getHorizonSnapshot(state.horizonIdx);
      if (snap) startWindAnim(snap.windKmh, snap.windDir);
    }
  });

  // Register shared service worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  window.wxApp = {
    VERSION: V,
    set3DMode: set3DMode,
    setHorizon: renderSnapshot,
    refresh: function () { return fetchWeather(state.center[0], state.center[1], state.locLabel); },
    getState: function () {
      return {
        version: V,
        mode3d: state.mode3d,
        baseId: state.baseId,
        horizonIdx: state.horizonIdx,
        horizonLabel: (HORIZONS[state.horizonIdx] || HORIZONS[0]).label,
        showClouds: state.showClouds,
        showWind: state.showWind,
        showHazards: state.showHazards,
        showRadar: state.showRadar,
        offline: state.offline,
        hasPayload: !!state.payload,
        fetchCount: state.fetchCount,
        center: state.center,
        locLabel: state.locLabel
      };
    }
  };
})();
