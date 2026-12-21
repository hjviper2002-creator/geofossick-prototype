/* Outdoor Adventure Oz — Standalone Navigation & Field-Trip App (v=20261222b).
   Runs on the shared GeoFossick core (core/rules.js, core/storage.js, core/engine.js).
   Zero prospecting clutter (no drill cores, probability surfaces, mine-shaft analysis, or valuation logging).
   Enforces standing invariants: amber-only tenure, verbatim labels, non-dismissible observe-only/permission notices,
   red/black Avoid routing hard no-go, verified attribution, GPS-origin routing, no background polling. */
(function () {
  'use strict';

  var V = '20261222b';
  var E = window.gfEngine;
  var R = window.gfRules;
  var S = window.gfStorage;

  if (S) S.touchMeta('nav');

  var slot = document.getElementById('nav-suite-slot');
  if (slot && E) slot.innerHTML = E.renderSuiteSwitcherHtml('nav');

  var SOURCES = [
    { name: 'QPWS Protected Areas & Walking Tracks', source: E.ATTR_QLD, licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: 'live' },
    { name: 'QLD Watercourses & Bodies (Hydrography)', source: E.ATTR_QLD, licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: 'live' },
    { name: 'NSW NPWS Estate, DPIRD Land Tenure & POIs', source: E.ATTR_NSW + ' / ' + E.ATTR_DPIRD, licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2024-12 / 2026-12-16' },
    { name: 'Official Avoid Zones (Defence, Prohibited, Open Shafts)', source: 'Geoscience Australia; State of Queensland', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-20' },
    { name: 'SEQ Waterholes, Falls, Camps & Trailheads (Outdoor Adventure Oz)', source: 'QLD Place Names (CC BY 4.0) & OpenStreetMap contributors (ODbL 1.0)', licence: 'CC BY 4.0 / ODbL 1.0', licenceUrl: 'https://opendatacommons.org/licenses/odbl/', asOf: '2026-12-20' },
    { name: 'SEQ Fuel Stations & Trail Packs (r31, r30, r20_w)', source: 'QPWS / QLD Roads & Tracks (CC BY 4.0) & OpenStreetMap contributors (ODbL 1.0)', licence: 'CC BY 4.0 / ODbL 1.0', licenceUrl: 'https://opendatacommons.org/licenses/odbl/', asOf: '2026-12-20' },
    { name: 'SEQ Local Government Boundaries (14 LGAs)', source: E.ATTR_QLD, licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-20' },
    { name: 'AWS Terrarium Elevation Tiles (3D DEM)', source: 'Mapzen / AWS Terrain Tiles (SRTM, GA, USGS)', licence: 'Open Data / Public Domain', asOf: '2026-12-16' }
  ];

  var srcListEl = document.getElementById('nav-src-list');
  if (srcListEl && R) {
    srcListEl.innerHTML = SOURCES.map(function (s) { return R.formatAttribution(s); }).join('');
  }

  // Parse optional ?lat=&lon=&zoom= deep links (e.g. from Log app "Open in Adventure Oz")
  var params = new URLSearchParams(location.search || '');
  var startLat = params.get('lat') ? Number(params.get('lat')) : -26.69;
  var startLon = params.get('lon') ? Number(params.get('lon')) : 152.96;
  var startZoom = params.get('zoom') ? Number(params.get('zoom')) : (params.get('lat') ? 13 : 10);

  var map = window.navMap = new maplibregl.Map({
    container: 'nav-map',
    center: [startLon, startLat],
    zoom: startZoom,
    maxPitch: 80,
    style: {
      version: 8,
      sources: {},
      glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
      layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e9e4d8' } }]
    },
    attributionControl: false
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  var state = {
    mode: 'walk',
    baseId: 'sat',
    avoidData: null,
    routeStart: null,
    routeEnd: null,
    tapStage: null, // 'start' | 'end' | null
    markers: []
  };

  // Populate base map selector
  var baseSel = document.getElementById('nav-base-sel');
  Object.keys(E.BASES).forEach(function (k) {
    var opt = document.createElement('option');
    opt.value = k;
    opt.textContent = E.BASES[k].name;
    if (k === state.baseId) opt.selected = true;
    baseSel.appendChild(opt);
  });

  // Populate regions
  var regBox = document.getElementById('nav-regions');
  E.REGIONS.forEach(function (r) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = r[0];
    b.addEventListener('click', function () {
      map.flyTo({ center: r[1], zoom: r[2], duration: 700 });
    });
    regBox.appendChild(b);
  });

  function setBase(id) {
    state.baseId = id;
    Object.keys(E.BASES).forEach(function (k) {
      if (E.BASES[k].none) return;
      if (E.BASES[k].hillshade) {
        if (map.getLayer('base-dem')) map.setLayoutProperty('base-dem', 'visibility', k === id ? 'visible' : 'none');
      } else if (map.getLayer('base-' + k)) {
        map.setLayoutProperty('base-' + k, 'visibility', k === id ? 'visible' : 'none');
      }
    });
  }

  function set3D(on) {
    if (on) {
      map.setTerrain({ source: 'dem-src', exaggeration: 1.35 });
      map.easeTo({ pitch: Math.max(map.getPitch(), 52), duration: 500 });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, duration: 400 });
    }
    document.getElementById('nav-3d-chk').checked = on;
    document.getElementById('nav-3d-btn').classList.toggle('active', on);
  }

  function updateCredits() {
    var c = E.computeRegionCredits(map.getBounds());
    var el = document.getElementById('nav-credits');
    if (el) el.textContent = c.text;
  }

  function clearRouteMarkers() {
    state.markers.forEach(function (m) { m.remove(); });
    state.markers = [];
  }

  function updateRoute() {
    var statusEl = document.getElementById('nav-route-status');
    var alertEl = document.getElementById('nav-avoid-alert');
    alertEl.hidden = true;
    if (!state.routeStart || !state.routeEnd) {
      if (map.getSource('nav-route')) map.getSource('nav-route').setData({ type: 'FeatureCollection', features: [] });
      statusEl.textContent = state.routeStart ? 'Start pinned. Tap destination on map.' : 'No active route.';
      return;
    }

    var coords = [state.routeStart, state.routeEnd];
    var check = R.checkAvoidIntersection(coords, state.avoidData);
    var distKm = E.routeDistanceKm(coords);

    if (check.blocked) {
      if (map.getSource('nav-route')) map.getSource('nav-route').setData({ type: 'FeatureCollection', features: [] });
      var names = check.hits.map(function (h) { return R.esc(h.name); }).join(', ');
      alertEl.innerHTML = '<b>Route refused (Avoid zone):</b> Direct path intersects official no-go zone (' + names + '). Avoid is a routing hard block. Choose waypoints around the hatched area.';
      alertEl.hidden = false;
      statusEl.textContent = 'Route blocked by Avoid zone (' + distKm.toFixed(2) + ' km straight-line).';
      return;
    }

    if (map.getSource('nav-route')) {
      map.getSource('nav-route').setData({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { mode: state.mode }, geometry: { type: 'LineString', coordinates: coords } }]
      });
    }
    var speedKmh = state.mode === '4wd' ? 28 : state.mode === 'bike' ? 35 : 4.2;
    var estMin = Math.max(1, Math.round((distKm / speedKmh) * 60));
    statusEl.innerHTML = '<b>' + distKm.toFixed(2) + ' km</b> (' + state.mode + ', ~' + estMin + ' min est.) · Clear of Avoid zones. Check amber tenure before entering.';
  }

  function addMarker(lngLat, color, label) {
    var m = new maplibregl.Marker({ color: color }).setLngLat(lngLat).setPopup(new maplibregl.Popup().setText(label)).addTo(map);
    state.markers.push(m);
  }

  map.on('load', function () {
    // 1. Base layers from shared core
    map.addSource('dem-src', E.DEM);
    Object.keys(E.BASES).forEach(function (k) {
      var b = E.BASES[k];
      if (b.none) return;
      if (b.hillshade) {
        map.addLayer({ id: 'base-dem', type: 'hillshade', source: 'dem-src', layout: { visibility: 'none' }, paint: { 'hillshade-exaggeration': 0.5 } });
      } else {
        map.addSource('base-' + k, b.src);
        map.addLayer({ id: 'base-' + k, type: 'raster', source: 'base-' + k, layout: { visibility: k === state.baseId ? 'visible' : 'none' } });
      }
    });

    // 2. Shared reference (roads + townships)
    map.addSource('ov-roads', E.ras('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'));
    map.addLayer({ id: 'lyr-roads', type: 'raster', source: 'ov-roads', paint: { 'raster-opacity': 0.8 } });
    map.addSource('ov-towns', E.ras('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'));
    map.addLayer({ id: 'lyr-towns', type: 'raster', source: 'ov-towns' });

    // 3. Hydrology (QLD + NSW watercourses & waterfalls)
    map.addSource('ov-streams-qld', E.ras(E.arcExport(E.QG + 'InlandWaters/WaterCoursesAndBodies/MapServer', '33,22,23'), { tileSize: 512 }));
    map.addLayer({ id: 'lyr-streams-qld', type: 'raster', source: 'ov-streams-qld', minzoom: 10, paint: { 'raster-opacity': 0.9 } });
    map.addSource('ov-streams-nsw', E.ras(E.arcExport(E.SIXP + 'NSW_Hydrography/MapServer', '1,3'), { tileSize: 512 }));
    map.addLayer({ id: 'lyr-streams-nsw', type: 'raster', source: 'ov-streams-nsw', minzoom: 10, paint: { 'raster-opacity': 0.9 } });

    // 4. Protected land & Tenure (AMBER ONLY — NEVER GREEN)
    map.addSource('ov-parks-qld', E.ras(E.arcExport(E.QG + 'Environment/ParksTerrestrialProtectedAreas/MapServer', '10', E.QPWS_AMBER_DYNAMIC), { tileSize: 512 }));
    map.addLayer({ id: 'lyr-parks-qld', type: 'raster', source: 'ov-parks-qld', minzoom: 7, paint: { 'raster-opacity': 0.55 } });

    fetch('data/nsw/landtenure_nsw.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
      if (!gj) return;
      map.addSource('ov-nsw-tenure', { type: 'geojson', data: gj });
      map.addLayer({ id: 'lyr-nsw-tenure-fill', type: 'fill', source: 'ov-nsw-tenure', paint: { 'fill-color': '#ffb000', 'fill-opacity': 0.25 } });
      map.addLayer({ id: 'lyr-nsw-tenure-line', type: 'line', source: 'ov-nsw-tenure', paint: { 'line-color': '#d97b00', 'line-width': 1.4 } });
      map.on('click', 'lyr-nsw-tenure-fill', function (e) {
        var p = (e.features && e.features[0] && e.features[0].properties) || {};
        var verbatim = p.tenure || p.category || p.name || p.class || 'NSW Land Tenure';
        var cls = R.classifyTenure(verbatim);
        new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(e.lngLat).setHTML(
          '<div class="gf-tenure-banner"><b>' + R.esc(cls.verbatim) + '</b><br>' + R.esc(cls.notice) + '</div>' +
          R.formatAttribution(SOURCES[2])
        ).addTo(map);
      });
    }).catch(function () {});

    // 5. Walking tracks & POIs (QPWS tracks + NSW POIs + QLD access points)
    map.addSource('ov-trails-qld', E.ras(E.arcExport(E.QG + 'Environment/ParksTerrestrialProtectedAreas/MapServer', '5,6'), { tileSize: 512 }));
    map.addLayer({ id: 'lyr-trails-qld', type: 'raster', source: 'ov-trails-qld', minzoom: 10, paint: { 'raster-opacity': 0.9 } });

    fetch('data/nsw/poi_nsw.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
      if (!gj) return;
      map.addSource('ov-poi-nsw', { type: 'geojson', data: gj });
      map.addLayer({
        id: 'lyr-poi-nsw', type: 'circle', source: 'ov-poi-nsw',
        paint: { 'circle-radius': 5, 'circle-color': '#1d5b79', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#ffffff' }
      });
      map.on('click', 'lyr-poi-nsw', function (e) {
        var p = (e.features && e.features[0] && e.features[0].properties) || {};
        new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(
          '<b>' + R.esc(p.name || p.title || 'Point of Interest') + '</b>' +
          (p.category || p.type ? '<div>' + R.esc(p.category || p.type) + '</div>' : '') +
          R.formatAttribution(SOURCES[2])
        ).addTo(map);
      });
    }).catch(function () {});

    // 6. Avoid layer (red/black hatch, routing-only hard no-go, never masks tenure/POIs)
    var hatchId = E.ensureAvoidHatchImage(map, 'nav-avoid-hatch');
    fetch('data/avoid/avoid.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
      if (!gj) return;
      state.avoidData = gj;
      map.addSource('ov-avoid', { type: 'geojson', data: gj });
      map.addLayer({ id: 'lyr-avoid-fill', type: 'fill', source: 'ov-avoid', paint: { 'fill-pattern': hatchId, 'fill-opacity': 0.85 } });
      map.addLayer({ id: 'lyr-avoid-line', type: 'line', source: 'ov-avoid', paint: { 'line-color': '#d90429', 'line-width': 2 } });
      map.on('click', 'lyr-avoid-fill', function (e) {
        var p = (e.features && e.features[0] && e.features[0].properties) || {};
        new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(e.lngLat).setHTML(
          '<div class="gf-avoid-banner"><b>Avoid Zone (Routing No-Go)</b><br>' + R.esc(p.name || p.reason || 'Official restricted or open-shaft area') + '</div>' +
          R.formatAttribution(SOURCES[3])
        ).addTo(map);
      });
    }).catch(function () {});

    // 7. Route layer
    map.addSource('nav-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: 'lyr-route', type: 'line', source: 'nav-route',
      paint: { 'line-color': '#1d5b79', 'line-width': 4, 'line-dasharray': [2, 1.2] }
    });

    // Pin target if launched with ?lat=&lon=
    if (params.get('lat') && params.get('lon')) {
      addMarker([startLon, startLat], '#6b4423', params.get('label') || 'Opened location');
    }

    updateCredits();
    if (window.gfLocSearch) {
      window.__navLocSearch = window.gfLocSearch.mount({
        container: '#nav-loc-search',
        map: map,
        showRouteHere: true,
        onSelect: function () {
          if (window.innerWidth < 700) {
            var dr = document.getElementById('nav-drawer');
            var tb = document.getElementById('nav-toggle-drawer');
            if (dr && !dr.classList.contains('collapsed')) {
              dr.classList.add('collapsed');
              if (tb) { tb.classList.remove('active'); tb.setAttribute('aria-expanded', 'false'); }
            }
          }
        },
        onRouteHere: function (res) {
          var dest = [res.lon, res.lat];
          if (state.routeStart) {
            state.routeEnd = dest;
            addMarker(dest, '#1d5b79', res.label || 'Destination');
            updateRoute();
          } else {
            var statusEl = document.getElementById('nav-route-status');
            statusEl.textContent = 'Getting GPS origin for route to ' + res.formatted + '…';
            R.getGpsOrigin().then(function (pos) {
              clearRouteMarkers();
              state.routeStart = [pos.lon, pos.lat];
              state.routeEnd = dest;
              addMarker(state.routeStart, '#1b6b2d', 'GPS Origin (±' + pos.accuracy_m + ' m)');
              addMarker(dest, '#1d5b79', res.label || 'Destination');
              updateRoute();
            }).catch(function () {
              clearRouteMarkers();
              var c = map.getCenter();
              state.routeStart = [c.lng, c.lat];
              state.routeEnd = dest;
              addMarker(state.routeStart, '#1b6b2d', 'Map Centre Start');
              addMarker(dest, '#1d5b79', res.label || 'Destination');
              updateRoute();
            });
          }
        }
      });
    }
    window.__navReady = true;
  });

  map.on('moveend', updateCredits);

  map.on('click', function (e) {
    if (!state.tapStage) return;
    var pt = [e.lngLat.lng, e.lngLat.lat];
    if (state.tapStage === 'start') {
      clearRouteMarkers();
      state.routeStart = pt;
      state.routeEnd = null;
      addMarker(pt, '#1b6b2d', 'Route Start');
      state.tapStage = 'end';
      updateRoute();
    } else if (state.tapStage === 'end') {
      state.routeEnd = pt;
      addMarker(pt, '#1d5b79', 'Destination');
      state.tapStage = null;
      updateRoute();
    }
  });

  // UI bindings
  baseSel.addEventListener('change', function () { setBase(baseSel.value); if (window.__navQuickRail) window.__navQuickRail.syncExternalBase(baseSel.value); });
  if (window.gfQuickRail) {
    window.__navQuickRail = window.gfQuickRail.mount({
      map: function () { return map; },
      setBase: function (id) { setBase(id); },
      getBaseId: function () { return state.baseId; }
    });
  }
  if (window.gfLidarLOD) {
    window.__navLidarLOD = window.gfLidarLOD.mount({ map: function () { return map; } });
  }
  document.getElementById('nav-3d-chk').addEventListener('change', function (e) { set3D(e.target.checked); });
  document.getElementById('nav-3d-btn').addEventListener('click', function () { set3D(!document.getElementById('nav-3d-chk').checked); });

  var drawer = document.getElementById('nav-drawer');
  var toggleBtn = document.getElementById('nav-toggle-drawer');
  toggleBtn.addEventListener('click', function () {
    var hidden = drawer.classList.toggle('collapsed');
    toggleBtn.classList.toggle('active', !hidden);
    toggleBtn.setAttribute('aria-expanded', String(!hidden));
  });

  document.querySelectorAll('.nav-mode-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.mode = btn.dataset.mode;
      document.querySelectorAll('.nav-mode-btn').forEach(function (b) { b.classList.toggle('active', b === btn); });
      updateRoute();
    });
  });

  var seqLoaded = {};
  function ensureSeqLayer(group, on) {
    if (!on || seqLoaded[group]) return;
    seqLoaded[group] = true;
    if (group === 'seq_waterholes') {
      fetch('data/nav-seq/safety/waterholes_pois.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        map.addSource('ov-seq-waterholes', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-waterholes', type: 'circle', source: 'ov-seq-waterholes',
          paint: { 'circle-radius': 4.5, 'circle-color': '#0b7285', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' } });
        map.on('click', 'lyr-seq-waterholes', function (e) {
          var p = (e.features && e.features[0] && e.features[0].properties) || {};
          new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(
            '<b>' + R.esc(p.name || 'Outdoor POI') + '</b>' +
            (p.k ? '<div>' + R.esc(p.k) + (p.toilets ? ' · toilets: ' + R.esc(p.toilets) : '') + (p.drinking_water ? ' · water: ' + R.esc(p.drinking_water) : '') + '</div>' : '') +
            R.formatAttribution(SOURCES[4])
          ).addTo(map);
        });
      }).catch(function () {});
    } else if (group === 'seq_access') {
      fetch('data/nav-seq/access_points_seq.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d || !d.points || !map.getStyle()) return;
        var gj = { type: 'FeatureCollection', features: d.points.map(function (pt) {
          return { type: 'Feature', geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] }, properties: pt };
        }) };
        map.addSource('ov-seq-access', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-access', type: 'circle', source: 'ov-seq-access',
          paint: { 'circle-radius': 4.5, 'circle-color': '#2b8a3e', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' } });
        map.on('click', 'lyr-seq-access', function (e) {
          var p = (e.features && e.features[0] && e.features[0].properties) || {};
          new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(
            '<b>' + R.esc(p.name || 'Trailhead / Access Point') + '</b>' +
            (p.kind ? '<div>' + R.esc(p.kind.replace(/_/g, ' ')) + '</div>' : '') +
            R.formatAttribution(SOURCES[4])
          ).addTo(map);
        });
      }).catch(function () {});
    } else if (group === 'seq_fuel') {
      fetch('data/nav-seq/safety/fuel.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        map.addSource('ov-seq-fuel', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-fuel', type: 'circle', source: 'ov-seq-fuel',
          paint: { 'circle-radius': 4, 'circle-color': '#c92a2a', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' } });
        map.on('click', 'lyr-seq-fuel', function (e) {
          var p = (e.features && e.features[0] && e.features[0].properties) || {};
          new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(
            '<b>' + R.esc(p.name || p.brand || 'Fuel Station') + '</b>' +
            (p.diesel || p.hours ? '<div>' + (p.diesel ? 'Diesel: ' + R.esc(p.diesel) : '') + (p.hours ? ' · ' + R.esc(p.hours) : '') + '</div>' : '') +
            R.formatAttribution(SOURCES[5])
          ).addTo(map);
        });
      }).catch(function () {});
    } else if (group === 'seq_lgas') {
      fetch('data/seq_lgas.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        map.addSource('ov-seq-lgas', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-lgas', type: 'line', source: 'ov-seq-lgas',
          paint: { 'line-color': '#495057', 'line-width': 1.4, 'line-dasharray': [4, 3], 'line-opacity': 0.8 } });
      }).catch(function () {});
    }
  }

  function setLayerGroup(group, on) {
    ensureSeqLayer(group, on);
    var v = on ? 'visible' : 'none';
    var mapIds = {
      parks: ['lyr-parks-qld'],
      nsw_tenure: ['lyr-nsw-tenure-fill', 'lyr-nsw-tenure-line'],
      avoid: ['lyr-avoid-fill', 'lyr-avoid-line'],
      streams: ['lyr-streams-qld', 'lyr-streams-nsw'],
      trails: ['lyr-trails-qld', 'lyr-poi-nsw'],
      roads: ['lyr-roads', 'lyr-towns'],
      seq_waterholes: ['lyr-seq-waterholes'],
      seq_access: ['lyr-seq-access'],
      seq_fuel: ['lyr-seq-fuel'],
      seq_lgas: ['lyr-seq-lgas']
    };
    (mapIds[group] || []).forEach(function (lid) {
      if (map.getLayer(lid)) map.setLayoutProperty(lid, 'visibility', v);
    });
  }

  // Load isolated Outdoor Adventure Oz SEQ hubs & pack metadata (never loaded by index.html or log.html)
  Promise.all([
    fetch('data/nav-seq/nav_hubs.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    fetch('data/nav-seq/nav_packs.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
  ]).then(function (res) {
    var hubsDoc = res[0], packsDoc = res[1];
    var hubsSlot = document.getElementById('nav-seq-hubs');
    var packsNote = document.getElementById('nav-seq-packs-note');
    if (packsNote && packsDoc && packsDoc.new_packs) {
      var names = packsDoc.new_packs.map(function (p) { return p.id + ' (' + p.tracks + ' tracks)'; }).join(', ');
      packsNote.textContent = 'Isolated SEQ trail packs ready on demand: ' + names + '.';
    }
    if (hubsSlot && hubsDoc && Array.isArray(hubsDoc.hubs)) {
      hubsDoc.hubs.forEach(function (h) {
        if (!Array.isArray(h.centre)) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = h.name;
        b.addEventListener('click', function () {
          map.flyTo({ center: h.centre, zoom: h.zoom || 11, duration: 600 });
        });
        hubsSlot.appendChild(b);
      });
    }
  });

  document.querySelectorAll('#nav-drawer input[data-layer]').forEach(function (chk) {
    chk.addEventListener('change', function () { setLayerGroup(chk.dataset.layer, chk.checked); });
  });

  function requestGps(asRouteStart) {
    var statusEl = document.getElementById('nav-route-status');
    statusEl.textContent = 'Getting single-shot GPS fix…';
    R.getGpsOrigin().then(function (pos) {
      map.flyTo({ center: [pos.lon, pos.lat], zoom: Math.max(map.getZoom(), 13), duration: 700 });
      if (asRouteStart) {
        clearRouteMarkers();
        state.routeStart = [pos.lon, pos.lat];
        state.routeEnd = null;
        addMarker(state.routeStart, '#1b6b2d', 'GPS Origin (±' + pos.accuracy_m + ' m)');
        state.tapStage = 'end';
        updateRoute();
      } else {
        addMarker([pos.lon, pos.lat], '#1b6b2d', 'Current GPS (±' + pos.accuracy_m + ' m)');
        statusEl.textContent = 'GPS centred (' + pos.lat.toFixed(4) + ', ' + pos.lon.toFixed(4) + ' ±' + pos.accuracy_m + ' m).';
      }
    }).catch(function (err) {
      statusEl.textContent = 'GPS unavailable (' + err.message + '). Use "Tap Start / End" instead.';
    });
  }

  document.getElementById('nav-gps-btn').addEventListener('click', function () { requestGps(false); });
  document.getElementById('nav-route-gps').addEventListener('click', function () { requestGps(true); });
  document.getElementById('nav-route-tap').addEventListener('click', function () {
    clearRouteMarkers();
    state.routeStart = null;
    state.routeEnd = null;
    state.tapStage = 'start';
    document.getElementById('nav-route-status').textContent = 'Tap the map for route start, then tap destination.';
  });
  document.getElementById('nav-route-clear').addEventListener('click', function () {
    clearRouteMarkers();
    state.routeStart = null;
    state.routeEnd = null;
    state.tapStage = null;
    updateRoute();
  });

  // Attribution popover
  var srcBtn = document.getElementById('nav-src-btn');
  var srcPop = document.getElementById('nav-src-pop');
  srcBtn.addEventListener('click', function () {
    var open = srcPop.hidden;
    srcPop.hidden = !open;
    srcBtn.setAttribute('aria-expanded', String(open));
    srcBtn.textContent = open ? 'Source ▾' : 'Source ▸';
  });
  document.getElementById('nav-src-close').addEventListener('click', function () {
    srcPop.hidden = true;
    srcBtn.setAttribute('aria-expanded', 'false');
    srcBtn.textContent = 'Source ▸';
  });

  // Shared offline cache summary (zero pack duplication)
  if (S) {
    S.getCacheSummary().then(function (info) {
      var el = document.getElementById('nav-cache-info');
      if (el) {
        el.innerHTML = 'Namespace <code>' + R.esc(info.namespace) + '</code> · ' +
          S.formatBytes(info.estimatedUsageBytes) + ' used of ' + S.formatBytes(info.maxBudgetBytes) + ' budget · ' +
          info.downloadedPackCount + ' shared offline pack' + (info.downloadedPackCount === 1 ? '' : 's') + ' (0 duplicated tiles).';
      }
    });
  }
})();
