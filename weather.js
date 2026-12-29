/* GeoFossick 3D Weather — Standalone Volumetric 3D Weather App (v=20261229d).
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

  var V = '20261229d';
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
    hourOffset: 0,
    playT: 0,
    playing: false,
    speed: 1,
    playTimer: 0,
    playLast: 0,
    playSnapDirty: false,
    cloudFeatureCount: 0,
    cloudTypes: null,
    radarFrames: [],
    radarPastCount: 0,
    radarHost: 'https://tilecache.rainviewer.com',
    radarFrameIdx: -1,
    radarSlot: '',
    radarStep: -1,
    radarFrameSwitches: 0,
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
    fetchCount: 0,
    fieldBounds: null,   // anchored viewport {west,south,east,north,w,h,cx,cy}
    quadPayloads: null,  // [NW, NE, SW, SE] Open-Meteo payloads for wide viewports (single multi-point request)
    sampleMode: 'single'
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
  /* 20261227b C1: 3D Weather gets a real "My location" control (blue dot, accuracy ring, heading, tracking on request) */
  if (maplibregl.GeolocateControl) map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showAccuracyCircle: true, showUserHeading: true, fitBoundsOptions: { maxZoom: 11 } }), 'top-right');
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
        anchorAfterFlight();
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
      if (state.playTimer) { clearInterval(state.playTimer); state.playTimer = 0; } // auto-pause playback animation while hidden
    } else {
      if (state.playing && !state.playTimer) { state.playLast = performance.now(); state.playTimer = setInterval(playbackTick, FRAME_MS); }
      if (state.mode3d && state.showWind && state.payload) {
        var snap = getHourSnapshot(state.hourOffset);
        if (snap) startWindAnim(snap.windKmh, snap.windDir);
      }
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

  /* ==== 20261228a: Save PNG snapshot. Captures the WebGL canvas inside a render callback (no preserveDrawingBuffer cost
     on every frame), composites the wind-streamline canvas and a caption, and downloads it on-device. ==== */
  function savePngSnapshot() {
    var st = document.getElementById('wx-snap-status');
    return new Promise(function (resolve) {
      var finish = function (res) { window.__wxLastSnapshot = res; if (st) st.textContent = res.ok ? 'Saved ' + res.name + ' (' + res.width + '×' + res.height + ', ' + Math.round(res.bytes / 1024) + ' KB).' : 'Snapshot failed: ' + res.error; resolve(res); };
      var grab = function () {
        try {
          var gl = map.getCanvas(), W = gl.width, H = gl.height, line = Math.max(28, Math.round(Math.min(W, H) * 0.06));
          var c = map.getCenter(), d = new Date(), stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
          var parts = ['GeoFossick 3D Weather', stamp + ' AEST', c.lat.toFixed(4) + ', ' + c.lng.toFixed(4), '+' + (state.hourOffset || 0) + ' h forecast', 'Open-Meteo (CC BY 4.0)', 'BoM', 'basemap credits in app'];
          var mc = document.createElement('canvas').getContext('2d'), font = '600 ' + Math.round(line * 0.42) + 'px system-ui, sans-serif'; mc.font = font;
          var lines = [], cur = '';
          parts.forEach(function (t) { var nx = cur ? cur + ' · ' + t : t; if (cur && mc.measureText(nx).width > W - 16) { lines.push(cur); cur = t; } else cur = nx; }); if (cur) lines.push(cur);
          var cap = line * lines.length;
          var out = document.createElement('canvas'); out.width = W; out.height = H + cap;
          var cx = out.getContext('2d'); cx.fillStyle = '#e9e4d8'; cx.fillRect(0, 0, W, H + cap);
          cx.drawImage(gl, 0, 0, W, H);
          if (windCanvas && !windCanvas.hidden && windCanvas.width) cx.drawImage(windCanvas, 0, 0, W, H);
          cx.fillStyle = '#2B2015'; cx.fillRect(0, H, W, cap); cx.fillStyle = '#fbf6e8'; cx.font = font; cx.textBaseline = 'middle';
          lines.forEach(function (t, i) { cx.fillText(t, 8, H + line * i + line / 2); });
          var url = out.toDataURL('image/png'), name = 'geofossick-weather-' + stamp.replace(/[: ]/g, '-') + '.png';
          var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
          finish({ ok: true, name: name, width: out.width, height: out.height, bytes: Math.round((url.length - 22) * 3 / 4), dataUrlPrefix: url.slice(0, 22), at: Date.now() });
        } catch (err) { finish({ ok: false, error: (err && err.name === 'SecurityError') ? 'a map layer does not allow image export (CORS). Switch base layer and try again.' : String(err && err.message || err) }); }
      };
      map.once('render', grab); map.triggerRepaint();
      setTimeout(function () { if (!window.__wxLastSnapshot || Date.now() - (window.__wxLastSnapshot.at || 0) > 3000) { map.off('render', grab); grab(); } }, 2500);
    });
  }
  window.wxSavePng = savePngSnapshot;
  [].forEach.call(document.querySelectorAll('.wx-snap-trigger'), function (b) { b.addEventListener('click', function () { b.disabled = true; savePngSnapshot().then(function () { b.disabled = false; }); }); });

  /* ==== Extract hourly snapshot (0..48 h) from the single Open-Meteo payload ==== */
  var PRESET_HOURS = [0, 3, 6, 12, 24, 48];
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function findNowIdx(p) {
    var times = (p.hourly && p.hourly.time) || [];
    var nowIdx = 0;
    if (p.current && p.current.time && times.length) {
      var curPrefix = p.current.time.slice(0, 13);
      for (var i = 0; i < times.length; i++) {
        if (times[i].slice(0, 13) === curPrefix) { nowIdx = i; break; }
      }
    }
    return nowIdx;
  }

  function fmtClock(t) {
    if (!t || t.length < 13) return '';
    var y = Number(t.slice(0, 4)), mo = Number(t.slice(5, 7)), d = Number(t.slice(8, 10));
    var dow = DOW[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
    return dow + ' ' + t.slice(11, 16);
  }

  function getHourSnapshot(hour, payload) {
    if (!state.payload && !payload) return null;
    var p = payload || state.payload;
    if (!p) return null;
    var hr = p.hourly || {};
    var times = hr.time || [];
    var off = Math.max(0, Math.min(48, Math.round(hour)));
    var idx = Math.min(Math.max(0, findNowIdx(p) + off), Math.max(0, times.length - 1));
    var useCurrent = (off === 0 && p.current);
    function pick(curKey, hrKey) {
      var v = useCurrent ? Number(p.current[curKey]) : NaN;
      if (!isFinite(v)) v = Number(hr[hrKey] && hr[hrKey][idx]);
      return v;
    }
    var tempC = pick('temperature_2m', 'temperature_2m');
    var rainMm = pick('precipitation', 'precipitation');
    var rainProb = Number(hr.precipitation_probability && hr.precipitation_probability[idx]);
    var cloudPct = pick('cloud_cover', 'cloud_cover');
    var cloudLow = Number(hr.cloud_cover_low && hr.cloud_cover_low[idx]);
    var cloudMid = Number(hr.cloud_cover_mid && hr.cloud_cover_mid[idx]);
    var cloudHigh = Number(hr.cloud_cover_high && hr.cloud_cover_high[idx]);
    var windKmh = pick('wind_speed_10m', 'wind_speed_10m');
    var windDir = pick('wind_direction_10m', 'wind_direction_10m');
    var gustKmh = pick('wind_gusts_10m', 'wind_gusts_10m');
    var uvIdx = Number(hr.uv_index && hr.uv_index[idx]);
    var wcode = pick('weather_code', 'weather_code');
    var stamp = times[idx] || (p.current && p.current.time) || '';
    var label = off === 0 ? 'Now' : '+' + off + 'h';

    return {
      offsetH: off,
      label: label,
      clock: fmtClock(stamp),
      stamp: stamp ? stamp.replace('T', ' ') + ' AEST' : label,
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
      uvIdx: isFinite(uvIdx) ? uvIdx : 0,
      wcode: isFinite(wcode) ? wcode : 0
    };
  }
  // Back-compat alias (preset index -> hour)
  function getHorizonSnapshot(hIdx) { return getHourSnapshot(PRESET_HOURS[hIdx] != null ? PRESET_HOURS[hIdx] : hIdx); }

  function nearestPresetIdx(hour) {
    var best = 0, bd = Infinity;
    for (var i = 0; i < PRESET_HOURS.length; i++) {
      var d = Math.abs(PRESET_HOURS[i] - hour);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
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

  /* ==== Sculpted physically realistic 3D cloud formations (20261227a) ====
     Organic multi-lobed outlines, formation types from cloud_cover_low/mid/high,
     precipitation and weather_code, advected along the forecast wind vector.
     Layers: wx-clouds-low (low cumulus / stratocumulus / CB bodies + turrets),
             wx-clouds-high (mid-level bands, cirrus streaks, CB anvils),
             wx-rain-cols (rain curtain shafts under rain-bearing clouds). */
  var CLOUD_LAYERS = [
    { id: 'wx-clouds-low', src: 'wx-clouds-low-src' },
    { id: 'wx-clouds-high', src: 'wx-clouds-high-src' },
    { id: 'wx-rain-cols', src: 'wx-rain-cols-src' }
  ];
  var FIELD_W = 0.19;  // legacy/default degrees longitude of the drifting cloud field (used before first anchor)
  var FIELD_H = 0.145; // legacy/default degrees latitude
  var FIELD_MIN_W = 0.06, FIELD_MIN_H = 0.05;
  var FIELD_MAX_W = 8.0, FIELD_MAX_H = 6.0;
  var WIDE_W = 0.45, WIDE_H = 0.35; // viewport span above which 5-point multi-location sampling is used
  // Visible ground span of a pitched 3D camera is the trapezoid on screen; cap how far toward the horizon it reaches
  var VISIBLE_CAP = 2.4;
  // 20261227a: clouds/rain/hazards cover the whole anchored viewport (set by Refresh / Search / Region jump / initial load only)
  function fieldW() { return state.fieldBounds ? state.fieldBounds.w : FIELD_W; }
  function fieldH() { return state.fieldBounds ? state.fieldBounds.h : FIELD_H; }
  function fieldScaleK() {
    var k = Math.sqrt((fieldW() / FIELD_W) * (fieldH() / FIELD_H));
    return Math.max(0.6, Math.min(9, k));
  }
  // Screen-relative ground scale at the map centre (the pitched getBounds() reaches far toward the horizon,
  // so it overstates how much ground one screen pixel covers). Used to size individual formations.
  var REF_DEG_PER_PX = 0;
  function viewScaleK() {
    try {
      var cv = map.getCanvas();
      var W = cv.clientWidth || 412, H = cv.clientHeight || 915;
      var y = H * 0.55;
      var a = map.unproject([W * 0.5 - 50, y]), b = map.unproject([W * 0.5 + 50, y]);
      var cosLat = Math.cos(map.getCenter().lat * Math.PI / 180) || 1;
      var d = Math.hypot((b.lng - a.lng) * cosLat, b.lat - a.lat) / 100;
      if (!isFinite(d) || d <= 0) return 1;
      if (!REF_DEG_PER_PX) REF_DEG_PER_PX = d * Math.pow(2, map.getZoom() - 10.5); // ground degrees per px at default zoom 10.5
      return d / REF_DEG_PER_PX;
    } catch (_) { return 1; }
  }
  function clampN(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // Compute the visible ground area of the current view: unproject screen corners (handles pitch), clamped sensibly
  function computeViewportField() {
    var c = map.getCenter();
    var b = map.getBounds();
    var west = b.getWest(), east = b.getEast(), south = b.getSouth(), north = b.getNorth();
    var bw = Math.max(1e-6, east - west), bh = Math.max(1e-6, north - south);
    var w = clampN(bw, FIELD_MIN_W, FIELD_MAX_W), h = clampN(bh, FIELD_MIN_H, FIELD_MAX_H);
    // longitude: centre on the map centre, kept inside the viewport bounds
    var cx = clampN(c.lng, west + w / 2, east - w / 2);
    if (w >= bw) cx = (west + east) / 2;
    // latitude: a pitched 3D view reaches far toward the horizon, so when the span must be clamped,
    // keep the foreground (camera-side, southern) part of the viewport where most screen area lies
    var cy;
    if (h < bh) cy = south + h / 2;
    else cy = (south + north) / 2;
    return { west: cx - w / 2, east: cx + w / 2, south: cy - h / 2, north: cy + h / 2,
      w: w, h: h, cx: cx, cy: cy, rawW: bw, rawH: bh };
  }

  // Screen-space trapezoid of the visible map area at anchor time (TL, TR, BR, BL as lng/lat),
  // limited to the anchored field. Placing formations inside it spreads them evenly across the screen,
  // including the narrow horizon band of a pitched 3D view, instead of bunching them geographically.
  function captureViewQuad() {
    try {
      var cv = map.getCanvas();
      var W = cv.clientWidth || 412, H = cv.clientHeight || 915;
      var fb = state.fieldBounds;
      var pts = [[W * 0.03, H * 0.07], [W * 0.97, H * 0.07], [W * 0.97, H * 0.70], [W * 0.03, H * 0.70]].map(function (p) {
        var ll = map.unproject(p);
        if (!ll || !isFinite(ll.lng) || !isFinite(ll.lat)) return null;
        var lng = ll.lng, lat = ll.lat;
        if (fb) {
          lng = clampN(lng, fb.west, fb.east);
          lat = clampN(lat, fb.south, fb.north);
        }
        return [lng, lat];
      });
      if (pts.some(function (p) { return !p; })) return null;
      return pts;
    } catch (_) { return null; }
  }
  function quadPoint(q, u, v) {
    var top = [q[0][0] + (q[1][0] - q[0][0]) * u, q[0][1] + (q[1][1] - q[0][1]) * u];
    var bot = [q[3][0] + (q[2][0] - q[3][0]) * u, q[3][1] + (q[2][1] - q[3][1]) * u];
    return [top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v];
  }

  function anchorFieldToViewport() {
    state.fieldBounds = computeViewportField();
    state.fieldCenter = [state.fieldBounds.cx, state.fieldBounds.cy];
    state.viewQuad = captureViewQuad();
    cloudFieldCache.key = '';
    return state.fieldBounds;
  }

  /* ==== Rainfall-intensity colour coding (radar-style ramp, 20261227a) ==== */
  var RAIN_BANDS = [
    { id: 'dry', label: 'Dry', base: '#e2e8f0', mid: '#f1f5f9', crown: '#ffffff', shaft: '#e2e8f0' },
    { id: 'trace', label: 'Trace', base: '#60a5fa', mid: '#7db4fb', crown: '#ffffff', shaft: '#38bdf8' },
    { id: 'light', label: 'Light', base: '#22c55e', mid: '#4ade80', crown: '#f4fdf7', shaft: '#22c55e' },
    { id: 'moderate', label: 'Mod', base: '#eab308', mid: '#facc15', crown: '#fffdf0', shaft: '#eab308' },
    { id: 'heavy', label: 'Heavy', base: '#f97316', mid: '#fb923c', crown: '#fff8f1', shaft: '#f97316' },
    { id: 'intense', label: 'Intense', base: '#dc2626', mid: '#e5484d', crown: '#fff5f5', shaft: '#dc2626' },
    { id: 'extreme', label: 'Extreme', base: '#450a0a', mid: '#5c1414', crown: '#f5f0f0', shaft: '#1c1917' }
  ];
  function isRainCode(code) {
    code = code || 0;
    return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 85 && code <= 86) || code >= 95;
  }
  function rainBandIndex(rainMm, code) {
    var r = Number(rainMm) || 0;
    if (r <= 0.05 && !isRainCode(code)) return 0;
    if (r <= 0.05) r = 0.1; // weather code says rain/showers: treat as trace
    if (r <= 0.5) return 1;
    if (r <= 2.0) return 2;
    if (r <= 5.0) return 3;
    if (r <= 12.0) return 4;
    if (r <= 25.0) return 5;
    return 6;
  }
  function rainPalette(rainMm, code) { return RAIN_BANDS[rainBandIndex(rainMm, code)]; }
  function lighten(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.round(r + (255 - r) * f); g = Math.round(g + (255 - g) * f); b = Math.round(b + (255 - b) * f);
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }
  var KM_PER_DEG = 111.32;
  var DRIFT_GAIN = 1.8;
  var Z_SCALE = 0.42;  // vertical display scale so tall formations read as clouds, not towers
  var H_SCALE = 1.45;  // horizontal scale for broad billowy footprints // visual gain so hourly motion is legible at regional zoom

  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Organic scalloped outline: union-like silhouette of overlapping billows around an ellipse
  function scallopRing(lng, lat, rx, ry, lobes, depth, rotDeg, seed, n) {
    n = n || 40;
    var ring = [];
    var rot = (rotDeg || 0) * Math.PI / 180;
    var ph = (seed || 0) * 1.37;
    var cs = Math.cos(rot), sn = Math.sin(rot);
    var latScale = 0.92;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2;
      var bump = Math.pow(Math.abs(Math.cos(lobes * a * 0.5 + ph)), 0.65);
      var wob = 0.05 * Math.sin(3 * a + ph * 2.1) + 0.03 * Math.sin(7 * a + ph);
      var k = 1 - depth + depth * bump + wob;
      var x = Math.cos(a) * rx * k;
      var y = Math.sin(a) * ry * k;
      ring.push([lng + (x * cs - y * sn), lat + (x * sn + y * cs) * latScale]);
    }
    ring.push(ring[0].slice());
    return [ring];
  }

  function feat(ring, base, h, col) {
    return { type: 'Feature', properties: { base: Math.round(base), h: Math.round(Math.max(base + 40, h)), col: col }, geometry: { type: 'Polygon', coordinates: ring } };
  }

  function windVec(snap) {
    var toward = ((snap.windDir + 180) % 360) * Math.PI / 180;
    return { e: Math.sin(toward), n: Math.cos(toward), towardDeg: (snap.windDir + 180) % 360 };
  }

  function wrapField(v, span) {
    return ((v + span / 2) % span + span) % span - span / 2;
  }

  // Drift of a cloud deck after tH forecast hours, wrapped across the field box
  function deckDrift(snap, tH, speedFactor) {
    var w = windVec(snap);
    var km = (snap.windKmh || 0) * tH * DRIFT_GAIN * speedFactor;
    var cosLat = Math.cos(state.center[1] * Math.PI / 180) || 1;
    var dLon = wrapField((w.e * km) / (KM_PER_DEG * cosLat), fieldW());
    var dLat = wrapField((w.n * km) / KM_PER_DEG, fieldH());
    return { dLon: dLon, dLat: dLat };
  }

  var cloudFieldCache = { key: '', low: [], high: [], rain: [], types: {} };

  function snapSig(sn) {
    return [Math.round((sn.cloudLow || 0) / 5), Math.round((sn.cloudMid || 0) / 5), Math.round((sn.cloudHigh || 0) / 5),
      rainBandIndex(sn.rainMm, sn.wcode), sn.wcode || 0].join(',');
  }

  function buildCloudField(snap) {
    var FW = fieldW(), FH = fieldH(), K = clampN(viewScaleK(), 0.6, 12);
    var quads = (state.quadPayloads && state.quadPayloads.length === 4 && (FW > WIDE_W || FH > WIDE_H)) ? state.quadPayloads : null;
    var qSnaps = quads ? quads.map(function (qp) { return getHourSnapshot(snap.offsetH, qp) || snap; }) : null;
    var key = [snapSig(snap), FW.toFixed(3), FH.toFixed(3), qSnaps ? qSnaps.map(snapSig).join(';') : 'single'].join('|');
    if (cloudFieldCache.key === key) return cloudFieldCache;

    var L = [], Hh = [], Rn = [];
    var types = { cumulus: 0, stratocumulus: 0, cumulonimbus: 0, midlevel: 0, cirrus: 0, rainShafts: 0 };
    var bands = {};
    var anyRain = false;
    if (qSnaps) {
      // wide viewport: each quadrant is sculpted from that quadrant's own forecast (NW, NE, SW, SE)
      for (var qi = 0; qi < 4; qi++) {
        var rr = buildCloudGroup(qSnaps[qi], L, Hh, Rn, types, qi, FW, FH, K, 0.55);
        bands[['NW', 'NE', 'SW', 'SE'][qi]] = rr.band;
        anyRain = anyRain || rr.raining;
      }
    } else {
      var r0 = buildCloudGroup(snap, L, Hh, Rn, types, -1, FW, FH, K, 1.0);
      bands.centre = r0.band;
      anyRain = r0.raining;
    }
    bands.centre = RAIN_BANDS[rainBandIndex(snap.rainMm, snap.wcode)].id;

    // lean budget: cap ~200 sculpted polygons for 60 fps mobile
    var BUDGET = 200;
    var total = L.length + Hh.length + Rn.length;
    if (total > BUDGET) {
      // thin evenly (stride) so every quadrant keeps its share instead of dropping the last-built ones
      var strideThin = function (arr, keep) {
        if (keep >= arr.length) return arr;
        if (keep <= 0) return [];
        var out = [];
        for (var ti = 0; ti < keep; ti++) out.push(arr[Math.floor(ti * arr.length / keep)]);
        return out;
      };
      var f = BUDGET / total;
      Rn = strideThin(Rn, Math.round(Rn.length * f));
      Hh = strideThin(Hh, Math.round(Hh.length * f));
      L = strideThin(L, Math.max(0, BUDGET - Rn.length - Hh.length));
    }
    cloudFieldCache = { key: key, low: L, high: Hh, rain: Rn, types: types, raining: anyRain, bands: bands,
      multi: !!qSnaps, fw: FW, fh: FH, scaleK: K, count: L.length + Hh.length + Rn.length };
    return cloudFieldCache;
  }

  // Build one group of sculpted formations for a forecast snapshot.
  // quad = -1 -> whole anchored field; 0..3 -> NW, NE, SW, SE quadrant of the anchored field.
  function buildCloudGroup(snap, L, Hh, Rn, types, quad, FW, FH, K, dens) {
    var low = snap.cloudLow || 0, mid = snap.cloudMid || 0, high = snap.cloudHigh || 0;
    var code = snap.wcode || 0;
    var shower = (code >= 80 && code <= 82) || (code >= 85 && code <= 86) || code >= 95;
    var raining = snap.rainMm > 0.2 || shower || (code >= 61 && code <= 67) || (code >= 51 && code <= 57 && snap.rainMm > 0.1);
    var stormy = code >= 95 || snap.rainMm >= 4;
    var bandIdx = rainBandIndex(snap.rainMm, snap.wcode);
    var pal = RAIN_BANDS[bandIdx];
    var wet = bandIdx > 0;

    var rnd = mulberry(20261222 + Math.round(low) * 7 + Math.round(mid) * 13 + Math.round(high) * 17 + (quad + 1) * 101);
    var towardRot = windVec(snap).towardDeg;
    // compass bearing -> maths rotation (CCW from east)
    var windRot = 90 - towardRot;
    // radius scale: smooth with viewport span, damped on wide views and inside quadrants so formations stay distinct
    // keep on-screen formation size roughly constant (slightly smaller when zoomed out so many formations stay distinct)
    var RS = Math.pow(K, 0.92);
    RS = Math.max(0.6, Math.min(8.0, RS));
    // upper deck (mid bands, cirrus streaks, anvils) grows more slowly so streaks never smear across the screen
    var RSU = Math.pow(RS, 0.6);

    function pos(spread) {
      var vq = state.viewQuad;
      var fc = state.fieldCenter || state.center;
      if (vq) {
        var u0 = 0, u1 = 1, v0 = 0, v1 = 1;
        if (quad >= 0) {
          u0 = (quad % 2 === 0) ? 0 : 0.5; u1 = u0 + 0.5;
          v0 = (quad < 2) ? 0 : 0.5; v1 = v0 + 0.5;
        }
        var ins = (1 - Math.min(1, spread)) * 0.5;
        var u = u0 + (u1 - u0) * (ins + rnd() * (1 - 2 * ins) * 0.96 + 0.02);
        var v = v0 + (v1 - v0) * (ins + rnd() * (1 - 2 * ins) * 0.96 + 0.02);
        var ll = quadPoint(vq, u, v);
        return [ll[0] - fc[0], ll[1] - fc[1]];
      }
      if (quad < 0) return [(rnd() - 0.5) * FW * spread, (rnd() - 0.5) * FH * spread];
      var sx = (quad % 2 === 0) ? -1 : 1;   // 0 NW, 2 SW -> west
      var sy = (quad < 2) ? 1 : -1;         // 0 NW, 1 NE -> north
      var fx = 0.05 + rnd() * 0.40 * spread;
      var fy = 0.05 + rnd() * 0.40 * spread;
      return [sx * fx * FW, sy * fy * FH];
    }

    // --- Rain / convective cumulonimbus ---
    var nCb = raining ? Math.min(3, 1 + Math.round(low / 40) + (stormy ? 1 : 0)) : 0;
    if (quad >= 0 && nCb > 1) nCb = nCb > 2 ? 2 : 1;
    if (quad < 0 && K > 1.6 && nCb > 0) nCb = Math.min(5, nCb + Math.round(K));
    var wv = windVec(snap);
    for (var c = 0; c < nCb; c++) {
      var pc = pos(0.75);
      var rc = (0.012 + rnd() * 0.005) * RS;
      var cbBase = 700 + rnd() * 300;
      var top = (stormy ? 8400 : 6400) + rnd() * 1100;
      // darker slate-grey rain-bearing base: lumpy cauliflower skirt of overlapping lobes
      var skirt = 5;
      for (var sb = 0; sb < skirt; sb++) {
        var ab = (sb / skirt) * Math.PI * 2 + rnd() * 0.6;
        var rb = rc * (0.55 + rnd() * 0.2);
        L.push({ kind: 'cb', dx: pc[0] + Math.cos(ab) * rc * 0.75, dy: pc[1] + Math.sin(ab) * rc * 0.6, deck: 'low', speed: 1.0,
          ring: [rb * 1.1, rb * 0.9, 7, 0.26, rnd() * 60, rnd() * 6], base: cbBase - 80 + rnd() * 120, h: cbBase + 650 + rnd() * 250, col: pal.base });
      }
      L.push({ kind: 'cb', dx: pc[0], dy: pc[1], deck: 'low', speed: 1.0,
        ring: [rc * 1.05, rc * 0.85, 9, 0.24, rnd() * 60, rnd() * 6], base: cbBase, h: cbBase + 1100, col: wet ? pal.base : '#62728a' });
      // billowing convective turret: cauliflower bulges spiralling upward, widening toward the top
      var bulges = 7;
      for (var s = 0; s < bulges; s++) {
        var f = s / (bulges - 1);
        var zb = cbBase + 900 + f * (top - cbBase - 1700);
        var ang = s * 2.4 + rnd() * 0.8;
        var spread = rc * (0.25 + 0.45 * f);
        var rb2 = rc * (0.62 + 0.28 * f) * (0.9 + rnd() * 0.2);
        var shade = f < 0.34 ? (wet ? pal.mid : '#e2e8f0') : f < 0.67 ? (wet ? lighten(pal.mid, 0.45) : '#f1f5f9') : '#f8fafc';
        L.push({ kind: 'cb', dx: pc[0] + Math.cos(ang) * spread, dy: pc[1] + Math.sin(ang) * spread * 0.8, deck: 'low', speed: 1.0,
          ring: [rb2, rb2 * 0.82, 7, 0.28, rnd() * 60, rnd() * 6], base: zb, h: zb + 1500 + rnd() * 500, col: shade });
      }
      // flared bright-white anvil top spreading downwind (upper deck), lumpy edges
      Hh.push({ kind: 'anvil', dx: pc[0] + wv.e * rc * 1.1, dy: pc[1] + wv.n * rc * 1.1, deck: 'high', speed: 1.25,
        ring: [rc * 2.4, rc * 1.1, 12, 0.18, windRot, rnd() * 6], base: top - 450, h: top + 350, col: wet ? lighten(pal.mid, 0.82) : '#f6f8fb' });
      for (var av = -1; av <= 1; av++) {
        Hh.push({ kind: 'anvil', dx: pc[0] + wv.e * rc * (1.1 + av * 1.3) - wv.n * av * rc * 0.5, dy: pc[1] + wv.n * rc * (1.1 + av * 1.3) + wv.e * av * rc * 0.5, deck: 'high', speed: 1.25,
          ring: [rc * (0.9 + rnd() * 0.3), rc * 0.6, 8, 0.24, windRot, rnd() * 6], base: top - 200, h: top + 520 + rnd() * 200, col: '#ffffff' });
      }
      // translucent rain curtain shafts from cloud base down toward the terrain, slanted slightly downwind
      var nShaft = 3;
      for (var q = 0; q < nShaft; q++) {
        Rn.push({ kind: 'shaft', dx: pc[0] + (q - 1) * rc * 0.6 + wv.e * rc * 0.15, dy: pc[1] + (rnd() - 0.5) * rc * 0.5 + wv.n * rc * 0.15, deck: 'low', speed: 1.0,
          ring: [rc * 0.26, rc * 0.42, 7, 0.14, windRot, rnd() * 6], base: 15, h: cbBase * (0.98 - q * 0.05),
          col: pal.shaft });
        types.rainShafts++;
      }
      types.cumulonimbus++;
    }

    // --- Low-level cumulus / stratocumulus (~600–2,200 m) ---
    var stratiform = low >= 70;
    var nLow = low < 8 ? 0 : Math.min(8, Math.max(2, Math.round(low / 13)));
    if (raining) nLow = Math.max(2, nLow - nCb + 1);
    if (quad >= 0) nLow = Math.min(4, Math.ceil(nLow * dens) + (low >= 8 ? 1 : 0));
    else if (K > 1.6 && nLow > 0) nLow = Math.min(16, nLow + Math.round(K * 1.3));
    for (var i = 0; i < nLow; i++) {
      var p = pos(0.95);
      var r = ((stratiform ? 0.012 : 0.0095) + rnd() * 0.004) * RS;
      var baseL = 640 + rnd() * 320;
      var thick = (stratiform ? 420 : 650) + (low / 100) * (stratiform ? 380 : 650);
      // dry cover: neutral white / soft light-grey; rain-bearing: radar intensity colour on base + lower body
      var baseCol = wet ? pal.base : '#e2e8f0';
      var midCol = wet ? lighten(pal.mid, 0.35) : '#f1f5f9';
      var topCol = wet ? pal.crown : '#ffffff';
      if (stratiform) {
        // stratocumulus: lumpy sheet of merged rolls, soft shadowed base + dappled brighter tops
        var rolls = 4;
        for (var rr = 0; rr < rolls; rr++) {
          var rx0 = (rr - (rolls - 1) / 2) * r * 0.85;
          var ry0 = (rnd() - 0.5) * r * 0.7;
          L.push({ kind: 'sc', dx: p[0] + rx0, dy: p[1] + ry0, deck: 'low', speed: 1.0,
            ring: [r * (0.75 + rnd() * 0.2), r * (0.6 + rnd() * 0.15), 8, 0.24, windRot * 0.3 + rnd() * 30, rnd() * 6],
            base: baseL + rnd() * 60, h: baseL + thick * 0.55, col: baseCol });
          L.push({ kind: 'sc', dx: p[0] + rx0 + (rnd() - 0.5) * r * 0.3, dy: p[1] + ry0 + (rnd() - 0.5) * r * 0.3, deck: 'low', speed: 1.0,
            ring: [r * (0.5 + rnd() * 0.15), r * (0.4 + rnd() * 0.12), 6, 0.28, rnd() * 60, rnd() * 6],
            base: baseL + thick * 0.45, h: baseL + thick * (0.85 + rnd() * 0.3), col: rr % 2 ? topCol : midCol });
        }
        types.stratocumulus++;
      } else {
        // cumulus: flat shadowed base + ring of billows + domed sunlit crown
        L.push({ kind: 'cu', dx: p[0], dy: p[1], deck: 'low', speed: 1.0,
          ring: [r * 1.25, r * 0.9, 9, 0.22, rnd() * 60, rnd() * 6], base: baseL, h: baseL + thick * 0.4, col: baseCol });
        for (var bb = 0; bb < 3; bb++) {
          var ab2 = bb * 2.1 + rnd();
          L.push({ kind: 'cu', dx: p[0] + Math.cos(ab2) * r * 0.55, dy: p[1] + Math.sin(ab2) * r * 0.42, deck: 'low', speed: 1.0,
            ring: [r * (0.6 + rnd() * 0.15), r * 0.5, 7, 0.28, rnd() * 60, rnd() * 6],
            base: baseL + thick * 0.3, h: baseL + thick * (0.75 + rnd() * 0.15), col: midCol });
        }
        L.push({ kind: 'crown', dx: p[0] + (rnd() - 0.5) * r * 0.2, dy: p[1] + (rnd() - 0.5) * r * 0.2, deck: 'low', speed: 1.0,
          ring: [r * 0.62, r * 0.52, 7, 0.26, rnd() * 60, rnd() * 6], base: baseL + thick * 0.6, h: Math.min(2200, baseL + thick * 1.25), col: topCol });
        L.push({ kind: 'crown', dx: p[0] + r * 0.45, dy: p[1] - r * 0.2, deck: 'low', speed: 1.0,
          ring: [r * 0.4, r * 0.34, 6, 0.26, rnd() * 60, rnd() * 6], base: baseL + thick * 0.55, h: Math.min(2200, baseL + thick * 0.95), col: topCol });
        types.cumulus++;
      }
    }
    // --- Mid-level altocumulus / altostratus (~2,800–5,200 m): dappled elongated silver-white bands ---
    var nMid = mid < 10 ? 0 : Math.min(5, Math.max(1, Math.round(mid / 18)));
    if (quad >= 0) nMid = Math.min(3, Math.ceil(nMid * dens) + (mid >= 10 ? 1 : 0));
    else if (K > 1.6 && nMid > 0) nMid = Math.min(9, nMid + Math.round(K * 0.7));
    for (var m = 0; m < nMid; m++) {
      var pm = pos(0.9);
      var rm = (0.012 + rnd() * 0.006) * RSU;
      var bm = 2900 + rnd() * 900;
      var altostratus = mid >= 75;
      Hh.push({ kind: 'mid', dx: pm[0], dy: pm[1], deck: 'mid', speed: 1.15,
        ring: [rm * (altostratus ? 2.6 : 2.0), rm * (altostratus ? 0.75 : 0.55), altostratus ? 12 : 9, altostratus ? 0.1 : 0.22, windRot + (rnd() - 0.5) * 20, rnd() * 6],
        base: bm, h: bm + (altostratus ? 380 : 620), col: '#e3e9f0' });
      if (!altostratus) {
        for (var d2 = -1; d2 <= 1; d2 += 2) {
          Hh.push({ kind: 'mid', dx: pm[0] + d2 * rm * 0.9, dy: pm[1] + (rnd() - 0.5) * rm * 0.5, deck: 'mid', speed: 1.15,
            ring: [rm * 0.55, rm * 0.34, 6, 0.24, windRot, rnd() * 6], base: bm + 380, h: bm + 760, col: '#f4f6f9' });
        }
      }
      types.midlevel++;
    }

    // --- High-level cirrus (~7,500–10,500 m): thin wind-stretched wispy streaks ---
    var nHigh = high < 10 ? 0 : Math.min(6, Math.max(1, Math.round(high / 15)));
    if (quad >= 0) nHigh = Math.min(3, Math.ceil(nHigh * dens) + (high >= 10 ? 1 : 0));
    else if (K > 1.6 && nHigh > 0) nHigh = Math.min(10, nHigh + Math.round(K * 0.7));
    for (var hh = 0; hh < nHigh; hh++) {
      var ph2 = pos(0.95);
      var rh = (0.010 + rnd() * 0.006) * RSU;
      var bh = 7600 + rnd() * 1800;
      Hh.push({ kind: 'cirrus', dx: ph2[0], dy: ph2[1], deck: 'high', speed: 1.35,
        ring: [rh * 3.0, rh * 0.26, 5, 0.3, windRot + (rnd() - 0.5) * 14, rnd() * 6], base: bh, h: bh + 260, col: '#fbfdff' });
      Hh.push({ kind: 'cirrus', dx: ph2[0] + rh * 0.8, dy: ph2[1] + rh * 0.35, deck: 'high', speed: 1.35,
        ring: [rh * 1.8, rh * 0.2, 4, 0.32, windRot + 8 + (rnd() - 0.5) * 10, rnd() * 6], base: bh + 180, h: bh + 380, col: '#ffffff' });
      types.cirrus++;
    }

    return { raining: raining || wet, band: pal.id };
  }

  function deckSpeed(deck) { return deck === 'high' ? 1.35 : deck === 'mid' ? 1.15 : 1.0; }

  function realizeCells(cells, snap, tH) {
    var out = [];
    var drifts = { low: deckDrift(snap, tH, 1.0), mid: deckDrift(snap, tH, 1.15), high: deckDrift(snap, tH, 1.35) };
    var c = state.fieldCenter || state.center;
    for (var i = 0; i < cells.length; i++) {
      var cl = cells[i];
      var d = drifts[cl.deck] || drifts.low;
      var lng = c[0] + wrapField(cl.dx + d.dLon, fieldW());
      var lat = c[1] + wrapField(cl.dy + d.dLat, fieldH());
      var rg = cl.ring;
      out.push(feat(scallopRing(lng, lat, rg[0] * H_SCALE, rg[1] * H_SCALE, rg[2], rg[3], rg[4], rg[5]), cl.base * Z_SCALE, cl.h * Z_SCALE, cl.col));
    }
    return out;
  }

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

  function upsertSource(id, data) {
    var s = map.getSource(id);
    if (s) { s.setData(data); return false; }
    map.addSource(id, { type: 'geojson', data: data });
    return true;
  }

  function cloudOpacities(snap) {
    var cover = Math.max(snap.cloudPct || 0, snap.cloudLow || 0);
    var lowOp = Math.min(0.62, 0.40 + cover / 100 * 0.18 + (cloudFieldCache.raining ? 0.04 : 0));
    var highCover = Math.max(snap.cloudHigh || 0, snap.cloudMid || 0);
    // softened upper deck: never an opaque dark navy slab even at 100% overcast
    var highOp = Math.min(0.58, 0.32 + highCover / 100 * 0.24);
    return { low: lowOp, high: highOp, rain: cloudFieldCache.raining ? 0.46 : 0.0 };
  }

  var lastCloudPaintKey = '';

  function renderVolumetricLayers(snap, tH) {
    if (!state.mode3d || !snap || state.offline || !map.getStyle()) { clearVolumetricLayers(); return; }
    var c = state.fieldCenter || state.center;

    if (state.showClouds) {
      var field = buildCloudField(snap);
      var fcLow = { type: 'FeatureCollection', features: realizeCells(field.low, snap, tH) };
      var fcHigh = { type: 'FeatureCollection', features: realizeCells(field.high, snap, tH) };
      var fcRain = { type: 'FeatureCollection', features: realizeCells(field.rain, snap, tH) };
      var op = cloudOpacities(snap);
      state.cloudFeatureCount = fcLow.features.length + fcHigh.features.length + fcRain.features.length;
      state.cloudTypes = field.types;

      var newLow = upsertSource('wx-clouds-low-src', fcLow);
      if (newLow || !map.getLayer('wx-clouds-low')) {
        removeLayerSafe('wx-clouds-low');
        map.addLayer({
          id: 'wx-clouds-low', type: 'fill-extrusion', source: 'wx-clouds-low-src',
          paint: {
            'fill-extrusion-color': ['get', 'col'],
            'fill-extrusion-height': ['get', 'h'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': op.low,
            'fill-extrusion-vertical-gradient': true
          }
        });
      }
      var newHigh = upsertSource('wx-clouds-high-src', fcHigh);
      if (newHigh || !map.getLayer('wx-clouds-high')) {
        removeLayerSafe('wx-clouds-high');
        map.addLayer({
          id: 'wx-clouds-high', type: 'fill-extrusion', source: 'wx-clouds-high-src',
          paint: {
            'fill-extrusion-color': ['get', 'col'],
            'fill-extrusion-height': ['get', 'h'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': op.high,
            'fill-extrusion-vertical-gradient': true
          }
        }, undefined);
      }
      var newRain = upsertSource('wx-rain-cols-src', fcRain);
      if (newRain || !map.getLayer('wx-rain-cols')) {
        removeLayerSafe('wx-rain-cols');
        map.addLayer({
          id: 'wx-rain-cols', type: 'fill-extrusion', source: 'wx-rain-cols-src',
          paint: {
            'fill-extrusion-color': ['get', 'col'],
            'fill-extrusion-height': ['get', 'h'],
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-opacity': Math.max(0.18, op.rain)
          }
        });
      }
      var pk = op.low.toFixed(3) + '|' + op.high.toFixed(3) + '|' + op.rain.toFixed(3);
      if (pk !== lastCloudPaintKey && !newLow) {
        try {
          map.setPaintProperty('wx-clouds-low', 'fill-extrusion-opacity', op.low);
          map.setPaintProperty('wx-clouds-high', 'fill-extrusion-opacity', op.high);
          map.setPaintProperty('wx-rain-cols', 'fill-extrusion-opacity', Math.max(0.18, op.rain));
        } catch (_) {}
      }
      lastCloudPaintKey = pk;
      // keep radar beneath the cloud decks
      try {
        if (map.getLayer('wx-radar-deck') && map.getLayer('wx-clouds-low')) map.moveLayer('wx-radar-deck', 'wx-clouds-low');
      } catch (_) {}
    } else {
      ['wx-clouds-low', 'wx-clouds-high', 'wx-rain-cols'].forEach(removeLayerSafe);
      ['wx-clouds-low-src', 'wx-clouds-high-src', 'wx-rain-cols-src'].forEach(removeSourceSafe);
      state.cloudFeatureCount = 0;
    }

    if (state.showHazards) {
      var haz = classifyHazards(snap);
      var hk = fieldScaleK();
      var hspread = Math.max(1, Math.min(6, hk));
      var hrad = 0.0038 * Math.max(0.8, Math.min(7, Math.pow(hk, 0.85)));
      var hazFeats = haz.map(function (h) {
        var hx = clampN(h.dx * hspread, -fieldW() * 0.36, fieldW() * 0.36);
        var hy = clampN(h.dy * hspread, -fieldH() * 0.36, fieldH() * 0.36);
        return {
          type: 'Feature',
          properties: { name: h.name, label: h.name + ': ' + h.label, detail: h.detail, col: h.col, h: h.height },
          geometry: { type: 'Polygon', coordinates: makeHexPoly(c[0] + hx, c[1] + hy, hrad) }
        };
      });
      var fcH = { type: 'FeatureCollection', features: hazFeats };
      if (upsertSource('wx-hazard-src', fcH) || !map.getLayer('wx-hazard-spikes')) {
        removeLayerSafe('wx-hazard-spikes');
        removeLayerSafe('wx-hazard-labels');
        map.addLayer({
          id: 'wx-hazard-spikes', type: 'fill-extrusion', source: 'wx-hazard-src',
          paint: { 'fill-extrusion-color': ['get', 'col'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.86 }
        });
        map.addLayer({
          id: 'wx-hazard-labels', type: 'symbol', source: 'wx-hazard-src',
          layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-offset': [0, -1.2], 'text-anchor': 'bottom' },
          paint: { 'text-color': '#fbf6e8', 'text-halo-color': '#1b1713', 'text-halo-width': 1.5 }
        });
      }
    } else {
      removeLayerSafe('wx-hazard-spikes');
      removeLayerSafe('wx-hazard-labels');
      removeSourceSafe('wx-hazard-src');
    }
  }

  /* ==== On-Demand RainViewer Radar Deck + frame loop (single weather-maps.json call) ==== */
  function radarTileUrl(fr) {
    return state.radarHost + fr.path + '/256/{z}/{x}/{y}/2/1_1.png';
  }

  function ensureRadarLayer(slot, fr, opacity) {
    var sid = 'wx-radar-deck-src' + slot;
    var lid = slot === '' ? 'wx-radar-deck' : 'wx-radar-deck' + slot;
    removeLayerSafe(lid);
    removeSourceSafe(sid);
    map.addSource(sid, { type: 'raster', tiles: [radarTileUrl(fr)], tileSize: 256, maxzoom: 7, attribution: 'Weather radar by RainViewer' });
    var beforeId = map.getLayer('wx-clouds-low') ? 'wx-clouds-low' : undefined;
    map.addLayer({ id: lid, type: 'raster', source: sid, paint: { 'raster-opacity': opacity } }, beforeId);
  }

  function showRadarFrame(i) {
    var frames = state.radarFrames;
    if (!frames.length || !state.showRadar) return;
    i = ((i % frames.length) + frames.length) % frames.length;
    var prev = state.radarFrameIdx;
    if (prev === i && map.getLayer('wx-radar-deck')) return;
    // ping-pong two raster layers for a smooth crossfade-free swap (tiles cached by browser)
    var slot = state.radarSlot === 'b' ? '' : 'b';
    ensureRadarLayer(slot, frames[i], 0.58);
    var oldLid = state.radarSlot === 'b' ? 'wx-radar-deckb' : 'wx-radar-deck';
    var oldSid = state.radarSlot === 'b' ? 'wx-radar-deck-srcb' : 'wx-radar-deck-src';
    if (map.getLayer(oldLid)) { removeLayerSafe(oldLid); removeSourceSafe(oldSid); }
    state.radarSlot = slot;
    state.radarFrameIdx = i;
    state.radarFrameSwitches++;
  }

  function radarFrameForHour(hour) {
    var frames = state.radarFrames;
    if (!frames.length) return -1;
    // past frames cover ~ -2h..now, nowcast ~ now..+30/60 min; map 0..+2h across the loop
    var n = frames.length;
    if (hour <= 2) return Math.min(n - 1, Math.floor((hour / 2) * n));
    return n - 1;
  }

  function removeRadarLayers() {
    ['wx-radar-deck', 'wx-radar-deckb'].forEach(removeLayerSafe);
    ['wx-radar-deck-src', 'wx-radar-deck-srcb'].forEach(removeSourceSafe);
    state.radarSlot = '';
    state.radarFrameIdx = -1;
  }

  function toggleRadarDeck(on) {
    state.showRadar = on;
    if (!on) {
      ['wx-radar-deck', 'wx-radar-deckb'].forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none'); });
      return;
    }
    if (state.radarLoaded && state.radarFrames.length) {
      ['wx-radar-deck', 'wx-radar-deckb'].forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible'); });
      if (!map.getLayer('wx-radar-deck') && !map.getLayer('wx-radar-deckb')) showRadarFrame(Math.max(0, radarFrameForHour(state.playT)));
      return;
    }
    fetch('https://api.rainviewer.com/public/weather-maps.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.radar || !d.radar.past || !d.radar.past.length) return;
        state.radarFrames = d.radar.past.concat(d.radar.nowcast || []);
        state.radarPastCount = d.radar.past.length;
        state.radarHost = d.host || 'https://tilecache.rainviewer.com';
        state.radarLoaded = true;
        removeRadarLayers();
        if (!state.showRadar) return;
        var latest = state.radarPastCount - 1;
        showRadarFrame(state.playing ? 0 : latest);
      })
      .catch(function () {});
  }

  /* ==== Forecast Playback (48 h hourly, from the single payload — zero extra fetches) ==== */
  var HOUR_MS_1X = 650; // one forecast hour per 650 ms at 1×
  var FRAME_MS = 80;    // ~12.5 fps GeoJSON updates while playing

  function updatePlayUi() {
    var pb = document.getElementById('wx-play-btn');
    if (pb) {
      pb.textContent = state.playing ? '❚❚ Pause' : '▶ Play';
      pb.classList.toggle('playing', state.playing);
      pb.setAttribute('aria-pressed', String(state.playing));
      pb.setAttribute('aria-label', state.playing ? 'Pause forecast playback' : 'Play forecast into the future');
    }
    var sb = document.getElementById('wx-speed-btn');
    if (sb) { sb.textContent = state.speed + '×'; sb.setAttribute('aria-label', 'Playback speed ' + state.speed + '×, tap to change'); }
  }

  function stopPlayback() {
    state.playing = false;
    if (state.playTimer) { clearInterval(state.playTimer); state.playTimer = 0; }
    updatePlayUi();
  }

  function playbackTick() {
    if (!state.playing) return;
    if (document.hidden) return;
    var now = performance.now();
    var dt = Math.min(500, now - state.playLast);
    state.playLast = now;
    var t = state.playT + (dt / HOUR_MS_1X) * state.speed;
    if (t >= 48.999) t = 0; // loop cleanly back to Now after +48h
    state.playT = t;
    var hr = Math.min(48, Math.floor(t + 1e-6));
    if (hr !== state.hourOffset || state.playSnapDirty) {
      state.playSnapDirty = false;
      renderHour(hr, t);
    } else {
      var snap = getHourSnapshot(hr);
      if (snap && state.mode3d && state.showClouds) renderVolumetricLayers(snap, t);
    }
    if (state.showRadar && state.radarFrames.length) {
      var step = Math.floor(now / (520 / state.speed));
      if (step !== state.radarStep) { state.radarStep = step; showRadarFrame(state.radarFrameIdx + 1); }
    }
  }

  function startPlayback() {
    if (!state.payload || state.offline) return;
    if (state.playT >= 48.5 || state.hourOffset >= 48) state.playT = 0;
    state.playing = true;
    state.playLast = performance.now();
    if (state.playTimer) clearInterval(state.playTimer);
    state.playTimer = setInterval(playbackTick, FRAME_MS);
    if (state.showRadar && state.radarFrames.length) showRadarFrame(0);
    updatePlayUi();
  }

  function togglePlayback() { if (state.playing) stopPlayback(); else startPlayback(); }

  function cycleSpeed() {
    state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 4 : 1;
    updatePlayUi();
  }

  /* ==== Render Forecast Summary Card & Scrubber ==== */
  function renderHour(hour, tH) {
    var off = Math.max(0, Math.min(48, Math.round(hour)));
    state.hourOffset = off;
    if (tH == null) tH = off;
    state.playT = tH;
    var pIdx = nearestPresetIdx(off);
    state.horizonIdx = pIdx;
    document.querySelectorAll('.wx-h-btn').forEach(function (b) {
      b.classList.toggle('active', Number(b.dataset.hIdx) === pIdx);
    });
    var rangeEl = document.getElementById('wx-scrub-range');
    if (rangeEl && Number(rangeEl.value) !== off) rangeEl.value = String(off);
    var ro = document.getElementById('wx-hour-readout');
    if (ro) ro.textContent = '+' + off + 'h';

    var offBanner = document.getElementById('wx-offline-banner');
    if (offBanner) offBanner.hidden = !state.offline;

    var locEl = document.getElementById('wx-loc-title');
    if (locEl) locEl.textContent = state.locLabel;

    var snap = getHourSnapshot(off);
    if (!snap || state.offline) {
      stopPlayback();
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

    document.getElementById('wx-horizon-stamp').textContent = snap.label + (snap.clock ? ' · ' + snap.clock : '') + ' AEST';
    document.getElementById('wx-m-temp').textContent = snap.tempC.toFixed(1) + ' °C';
    document.getElementById('wx-m-rain').textContent = snap.rainMm.toFixed(1) + ' mm (' + Math.round(snap.rainProb) + '%)';
    document.getElementById('wx-m-wind').textContent = Math.round(snap.windKmh) + ' ' + degToCompass(snap.windDir) + ' · G' + Math.round(snap.gustKmh);
    document.getElementById('wx-m-cloud').textContent = Math.round(snap.cloudPct) + '%';

    var haz = classifyHazards(snap);
    document.getElementById('wx-haz-row').innerHTML = haz.map(function (h) {
      return '<span class="wx-pill ' + h.cls + '"><i style="background:' + h.col + '"></i>' +
        esc(h.name) + ': ' + esc(h.label) + '</span>';
    }).join('');

    renderVolumetricLayers(snap, tH);
    if (state.mode3d && state.showWind) startWindAnim(snap.windKmh, snap.windDir);
    else stopWindAnim();

    if (state.showRadar && state.radarFrames.length && !state.playing && off <= 2) {
      var fi = radarFrameForHour(off);
      if (fi >= 0) showRadarFrame(fi);
    }
  }

  // Back-compat: preset index (0..5) -> hour
  function renderSnapshot(hIdx) {
    var idx = Number(hIdx) || 0;
    renderHour(PRESET_HOURS[idx] != null ? PRESET_HOURS[idx] : 0);
  }

  /* ==== On-Demand Single-Payload Forecast Fetch (ZERO polling) ==== */
  function isWideField() {
    return !!state.fieldBounds && (state.fieldBounds.w > WIDE_W || state.fieldBounds.h > WIDE_H);
  }

  /* H6 (20261227a): last successful Open-Meteo forecast per area, kept on the phone only (localStorage, no network). */
  var WX_CACHE_KEY = 'gf-wx-forecast-cache-v1', WX_CACHE_MAX = 6;
  function wxCacheAll() { try { return JSON.parse(localStorage.getItem(WX_CACHE_KEY) || '[]') || []; } catch (_) { return []; } }
  function saveForecastCache(lng, lat, wide, payload, quad, mode, asOf) {
    try {
      var all = wxCacheAll().filter(function (e) { return !(Math.abs(e.lng - lng) < 0.05 && Math.abs(e.lat - lat) < 0.05); });
      all.unshift({ lng: lng, lat: lat, wide: !!wide, t: Date.now(), asOf: asOf, payload: payload, quad: quad || null, mode: mode });
      all = all.slice(0, WX_CACHE_MAX);
      for (;;) {
        try { localStorage.setItem(WX_CACHE_KEY, JSON.stringify(all)); break; }
        catch (e) { if (all.length <= 1) { all[0].quad = null; localStorage.setItem(WX_CACHE_KEY, JSON.stringify(all)); break; } all.pop(); }
      }
    } catch (_) {}
  }
  function loadForecastCache(lng, lat) {
    var best = null, bd = 1e9;
    wxCacheAll().forEach(function (e) {
      var d = Math.hypot(e.lng - lng, (e.lat - lat));
      if (d < bd && e.payload) { bd = d; best = e; }
    });
    return best && bd <= 0.3 ? best : null; // ~30 km: never show another region's weather as if it were here
  }
  function showCacheNote(txt) {
    var el = document.getElementById('wx-cache-note');
    if (!el) return;
    el.hidden = !txt;
    el.textContent = txt || '';
  }

  function fetchWeather(lng, lat, label, opts) {
    if (state.fetching) return Promise.resolve();
    state.fetching = true;
    state.center = [lng, lat];
    if (label) state.locLabel = label;
    if (!state.fieldBounds || (opts && opts.anchor)) anchorFieldToViewport();
    var fb = state.fieldBounds;
    var wide = isWideField();

    var btn = document.getElementById('wx-refresh-btn');
    if (btn) btn.disabled = true;

    // wide viewport: ONE request with 5 locations (centre + NW, NE, SW, SE quadrant centres)
    var latParam = lat.toFixed(4), lonParam = lng.toFixed(4);
    if (wide) {
      var qx = fb.w * 0.25, qy = fb.h * 0.25;
      latParam = [lat, lat + qy, lat + qy, lat - qy, lat - qy].map(function (v) { return v.toFixed(4); }).join(',');
      lonParam = [lng, lng - qx, lng + qx, lng - qx, lng + qx].map(function (v) { return v.toFixed(4); }).join(',');
    }
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + latParam +
      '&longitude=' + lonParam +
      '&current=temperature_2m,precipitation,rain,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code' +
      '&hourly=temperature_2m,precipitation,precipitation_probability,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,weather_code' +
      '&forecast_days=3&timezone=Australia%2FBrisbane';

    return fetch(url)
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        state.quadPayloads = null;
        state.sampleMode = 'single';
        if (Array.isArray(d)) {
          if (wide && d.length >= 5 && d.slice(0, 5).every(function (x) { return x && (x.current || x.hourly); })) {
            state.quadPayloads = d.slice(1, 5);
            state.sampleMode = 'multi5';
          }
          d = d[0];
        }
        if (!d || (!d.current && !d.hourly)) throw new Error('Empty payload');
        state.payload = d;
        cloudFieldCache.key = '';
        state.offline = false;
        state.cachedForecast = false;
        state.fetchedAt = new Date().toLocaleString('en-AU', { timeZone: 'Australia/Brisbane' }) + ' AEST';
        saveForecastCache(lng, lat, wide, d, state.quadPayloads, state.sampleMode, state.fetchedAt);
        showCacheNote(null);
        state.fetchCount += 1;
        SOURCES[0].asOf = state.fetchedAt;
        renderAttribution();
        renderHour(state.hourOffset);
      })
      .catch(function () {
        // H6: offline or feed failure -> last successful forecast for this area, clearly labelled; else honest empty state
        var hit = loadForecastCache(lng, lat);
        if (hit) {
          state.offline = false;
          state.cachedForecast = true;
          state.cachedAsOf = hit.asOf;
          state.payload = hit.payload;
          state.quadPayloads = hit.quad || null;
          state.sampleMode = hit.quad ? 'multi5' : 'single';
          cloudFieldCache.key = '';
          state.fetchedAt = 'Offline cached forecast — as of ' + hit.asOf;
          SOURCES[0].asOf = state.fetchedAt;
          renderAttribution();
          showCacheNote('Offline cached forecast — as of ' + hit.asOf + '. Tap ↻ when back online for a live update.');
          renderHour(state.hourOffset);
          return;
        }
        state.offline = true;
        state.cachedForecast = false;
        state.payload = null;
        state.quadPayloads = null;
        showCacheNote(null);
        renderHour(state.hourOffset);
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
      renderHour(state.hourOffset);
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
    if (E && E.watchImageryErrors) E.watchImageryErrors(map);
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
          anchorAfterFlight();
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

    // 20261227a mobile layout guard: the top bar and the bottom dock never cover the right-hand controls/rail.
    // Driven by ResizeObserver/resize events only (no polling).
    var layoutWx = window.__wxLayout = function () {
      var tb = document.getElementById('wx-topbar'), dock = document.getElementById('wx-dock');
      var rail = document.querySelector('.gf-quick-rail'), ctr = document.querySelector('.maplibregl-ctrl-top-right');
      var root = document.documentElement;
      var tbBottom = tb ? Math.ceil(tb.getBoundingClientRect().bottom) : 44;
      root.style.setProperty('--wx-topbar-h', tbBottom + 'px');
      if (!rail) return;
      var top = tbBottom + 8;
      if (ctr) { var cr = ctr.getBoundingClientRect(); if (cr.height > 0) top = Math.max(top, Math.ceil(cr.bottom) + 8); }
      var limit = window.innerHeight - 12;
      if (dock && !dock.hidden) {
        var dr = dock.getBoundingClientRect(), rr = rail.getBoundingClientRect();
        if (dr.height > 0 && dr.right > rr.left - 4) limit = Math.min(limit, Math.floor(dr.top) - 8);
      }
      root.style.setProperty('--wx-rail-top', top + 'px');
      root.style.setProperty('--wx-rail-maxh', Math.max(96, limit - top) + 'px');
    };
    if (window.ResizeObserver) {
      var wxRO = new ResizeObserver(function () { layoutWx(); });
      ['wx-topbar', 'wx-dock'].forEach(function (id) { var el = document.getElementById(id); if (el) wxRO.observe(el); });
      var ctrEl = document.querySelector('.maplibregl-ctrl-top-right'); if (ctrEl) wxRO.observe(ctrEl);
    }
    window.addEventListener('resize', layoutWx);
    window.addEventListener('gf-offline-change', layoutWx);
    setTimeout(layoutWx, 0);

    // Shared Viewport LiDAR LOD Badge & Popover
    if (window.gfLidarLOD) {
      window.__wxLidarLOD = window.gfLidarLOD.mount({
        map: function () { return map; }
      });
    }

    // Single-shot GPS origin if no explicit ?lat=&lon= params. H6 (20261227a): after 1.5 s we render the default
    // area so the screen is never empty, but a LATE GPS fix (up to 15 s) is no longer discarded: it re-centres
    // and re-fetches the forecast for the user's real position. One request each, never polled.
    if (!hasParamCoords && navigator.geolocation && navigator.geolocation.getCurrentPosition) {
      var gpsSettled = false, fallbackUsed = false;
      state.gps = 'pending';
      var fallbackTimer = setTimeout(function () {
        if (!gpsSettled) {
          fallbackUsed = true;
          fetchWeather(state.center[0], state.center[1], state.locLabel);
        }
      }, 1500);
      var applyFix = function (pos) {
        var glon = pos.coords.longitude;
        var glat = pos.coords.latitude;
        if (!isFinite(glon) || !isFinite(glat)) return;
        state.center = [glon, glat];
        state.locLabel = 'Current GPS · ' + glat.toFixed(3) + ', ' + glon.toFixed(3);
        map.easeTo({ center: state.center, pitch: state.mode3d ? 60 : 0, duration: 500 });
        var tries = 0;
        (function go() {
          if (state.fetching && ++tries < 60) { setTimeout(go, 250); return; }
          fetchWeather(state.center[0], state.center[1], state.locLabel, { anchor: true });
        })();
      };
      navigator.geolocation.getCurrentPosition(function (pos) {
        if (gpsSettled) return;
        gpsSettled = true;
        clearTimeout(fallbackTimer);
        state.gps = fallbackUsed ? 'late' : 'ok';
        state.gpsLate = fallbackUsed;
        applyFix(pos);
      }, function (err) {
        if (gpsSettled) return;
        gpsSettled = true;
        clearTimeout(fallbackTimer);
        state.gps = 'error';
        if (E && E.toast) E.toast(E.gpsErrorMessage(err) + ' Showing ' + state.locLabel + '.', { kind: 'error', id: 'gps' });
        if (!fallbackUsed) fetchWeather(state.center[0], state.center[1], state.locLabel);
      }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
    } else {
      fetchWeather(state.center[0], state.center[1], state.locLabel);
    }

    window.__wxReady = true;
  });

  // One-shot re-anchor after a programmatic Search / Region-jump flight. User pans never set this flag.
  var flightAnchorPending = false;
  function anchorAfterFlight() { flightAnchorPending = true; }
  function applyFlightAnchor() {
    if (!flightAnchorPending) return;
    flightAnchorPending = false;
    var fb = anchorFieldToViewport();
    renderHour(state.hourOffset);
  }
  map.on('moveend', function () {
    updateCredits();
    applyFlightAnchor();
  });
  map.on('dragstart', stopOrbit);

  /* ==== UI Event Bindings ==== */
  document.getElementById('wx-mode-btn').addEventListener('click', function () { set3DMode(!state.mode3d); });
  document.getElementById('wx-orbit-btn').addEventListener('click', toggleOrbit);
  document.getElementById('wx-refresh-btn').addEventListener('click', function () {
    var c = map.getCenter();
    var prev = state.center;
    var moved = Math.hypot(c.lng - prev[0], (c.lat - prev[1])) > 0.04;
    var label = moved ? ('Map View · ' + c.lat.toFixed(3) + ', ' + c.lng.toFixed(3)) : state.locLabel;
    flightAnchorPending = false;
    anchorFieldToViewport();
    fetchWeather(c.lng, c.lat, label);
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
    renderHour(state.hourOffset);
  });
  document.getElementById('wx-tog-wind').addEventListener('change', function (e) {
    state.showWind = e.target.checked;
    renderHour(state.hourOffset);
  });
  document.getElementById('wx-tog-hazards').addEventListener('change', function (e) {
    state.showHazards = e.target.checked;
    renderHour(state.hourOffset);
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
      var hr = b.dataset.hour != null ? Number(b.dataset.hour) : PRESET_HOURS[Number(b.dataset.hIdx) || 0];
      renderHour(hr);
    });
  });
  document.getElementById('wx-scrub-range').addEventListener('input', function (e) {
    renderHour(Number(e.target.value) || 0);
  });
  var playBtn = document.getElementById('wx-play-btn');
  if (playBtn) playBtn.addEventListener('click', togglePlayback);
  var speedBtn = document.getElementById('wx-speed-btn');
  if (speedBtn) speedBtn.addEventListener('click', cycleSpeed);
  updatePlayUi();

  window.addEventListener('resize', function () {
    if (state.mode3d && state.showWind && state.payload && !document.hidden) {
      var snap = getHourSnapshot(state.hourOffset);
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
    setHour: renderHour,
    play: startPlayback,
    pause: stopPlayback,
    refresh: function () { anchorFieldToViewport(); return fetchWeather(state.center[0], state.center[1], state.locLabel); },
    rainBand: function (mm, code) { var i = rainBandIndex(mm, code); return { index: i, id: RAIN_BANDS[i].id, palette: RAIN_BANDS[i] }; },
    rainBands: RAIN_BANDS,
    getCloudField: function () {
      return { bands: cloudFieldCache.bands, multi: cloudFieldCache.multi, fw: cloudFieldCache.fw, fh: cloudFieldCache.fh,
        scaleK: cloudFieldCache.scaleK, count: cloudFieldCache.count,
        low: cloudFieldCache.low.map(function (c) { return { kind: c.kind, col: c.col }; }),
        high: cloudFieldCache.high.map(function (c) { return { kind: c.kind, col: c.col }; }),
        rain: cloudFieldCache.rain.map(function (c) { return { kind: c.kind, col: c.col }; }) };
    },
    // synthetic: build the field for a given rain rate / code without network (verification)
    buildSynthetic: function (over) {
      var sn = getHourSnapshot(state.hourOffset);
      if (!sn) return null;
      var save = state.quadPayloads;
      state.quadPayloads = null;
      var syn = Object.assign({}, sn, over || {});
      cloudFieldCache.key = '';
      var f = buildCloudField(syn);
      var out = { bands: f.bands, raining: f.raining, count: f.low.length + f.high.length + f.rain.length,
        low: f.low.map(function (c) { return { kind: c.kind, col: c.col }; }),
        high: f.high.map(function (c) { return { kind: c.kind, col: c.col }; }),
        rain: f.rain.map(function (c) { return { kind: c.kind, col: c.col }; }) };
      state.quadPayloads = save;
      cloudFieldCache.key = '';
      return out;
    },
    getState: function () {
      return {
        version: V,
        mode3d: state.mode3d,
        baseId: state.baseId,
        horizonIdx: state.horizonIdx,
        horizonLabel: (HORIZONS[state.horizonIdx] || HORIZONS[0]).label,
        hourOffset: state.hourOffset,
        hourLabel: state.hourOffset === 0 ? 'Now' : '+' + state.hourOffset + 'h',
        playT: state.playT,
        playing: state.playing,
        speed: state.speed,
        cloudFeatureCount: state.cloudFeatureCount,
        cloudTypes: state.cloudTypes,
        radarFrames: state.radarFrames.length,
        radarFrameIdx: state.radarFrameIdx,
        radarFrameSwitches: state.radarFrameSwitches,
        showClouds: state.showClouds,
        showWind: state.showWind,
        showHazards: state.showHazards,
        showRadar: state.showRadar,
        offline: state.offline,
        cachedForecast: !!state.cachedForecast,
        cachedAsOf: state.cachedAsOf || null,
        gps: state.gps || null,
        gpsLate: !!state.gpsLate,
        hasPayload: !!state.payload,
        fetchCount: state.fetchCount,
        drift: (function () { var sn = getHourSnapshot(state.hourOffset); return sn ? deckDrift(sn, state.playT, 1.0) : null; })(),
        windTowardDeg: (function () { var sn = getHourSnapshot(state.hourOffset); return sn ? (sn.windDir + 180) % 360 : null; })(),
        center: state.center,
        locLabel: state.locLabel,
        fieldBounds: state.fieldBounds,
        sampleMode: state.sampleMode,
        cloudBands: cloudFieldCache.bands || null
      };
    }
  };
})();
