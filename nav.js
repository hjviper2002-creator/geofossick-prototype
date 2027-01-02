/* Outdoor Adventure Oz — Standalone Navigation & Field-Trip App (v=20270102a).
   Runs on the shared GeoFossick core (core/rules.js, core/storage.js, core/engine.js).
   Zero prospecting clutter (no drill cores, probability surfaces, mine-shaft analysis, or valuation logging).
   Enforces standing invariants: amber-only tenure, verbatim labels, non-dismissible observe-only/permission notices,
   red/black Avoid routing hard no-go, verified attribution (collapsed Source ▸ chevron), GPS-origin routing, no background polling. */
(function () {
  'use strict';

  var V = '20270102a';
  var E = window.gfEngine;
  var R = window.gfRules;
  var S = window.gfStorage;

  /* C3 (20261227a): every SEQ bundle fetch records failures so a layer toggle never ticks on silently with
     nothing drawn. Failures (offline + not cached = 504, network error, HTTP error) are surfaced per row. */
  var seqFail = window.__navSeqFail = [];
  function navSeqFetch(url, opts) {
    return fetch(url, opts).then(function (r) {
      if (!r.ok) seqFail.push({ url: url, t: Date.now(), why: r.status === 504 ? 'offline' : 'HTTP ' + r.status });
      return r;
    }, function (err) {
      seqFail.push({ url: url, t: Date.now(), why: (navigator.onLine === false) ? 'offline' : String((err && err.message) || err) });
      throw err;
    });
  }

  // Tell trails.js that nav.js owns unified tap + 0.2 s press-and-hold popups
  window.__navHandlesTrailPopups = true;

  if (S) S.touchMeta('nav');

  var slot = document.getElementById('nav-suite-slot');
  if (slot && E) slot.innerHTML = E.renderSuiteSwitcherHtml('nav');

  var SOURCES = [
    { name: 'QPWS Protected Areas & Walking Tracks', source: E.ATTR_QLD, licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: 'live' },
    { name: 'QLD Watercourses & Bodies (Hydrography)', source: E.ATTR_QLD, licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: 'live' },
    { name: 'NSW NPWS Estate, DPIRD Land Tenure & POIs', source: E.ATTR_NSW + ' / ' + E.ATTR_DPIRD, licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2024-12 / 2026-12-16' },
    { name: 'Official Avoid Zones (Defence, Prohibited, Open Shafts)', source: 'Geoscience Australia; State of Queensland', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-20' },
    { name: 'QLD statewide walking, Great Walk, MTB, trail-bike & horse trails (QPWS)', source: E.ATTR_QLD + ' (QPWS recreation layers)', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-28' },
    { name: 'QLD statewide fire trails & management tracks (QPWS park roads + QSpatial tracks)', source: E.ATTR_QLD + ' (QPWS park roads; Queensland roads and tracks)', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-28' },
    { name: 'Road Cycling: paved cycleways, shared paths & cycle lanes; OSM MTB trails (mtb:scale)', source: 'OpenStreetMap contributors (Geofabrik Queensland extract)', licence: 'ODbL 1.0', licenceUrl: 'https://www.openstreetmap.org/copyright', asOf: '2026-12-27' },
    { name: 'QLD statewide waterholes, falls, camps, lookouts & caves', source: 'QLD Place Names (CC BY 4.0) & OpenStreetMap contributors (ODbL 1.0)', licence: 'CC BY 4.0 / ODbL 1.0', licenceUrl: 'https://opendatacommons.org/licenses/odbl/', asOf: '2026-12-28' },
    { name: 'QLD statewide undiscovered waterhole candidates (rel27a DEM knickpoint model)', source: 'Derived from Geoscience Australia SRTM 1" DEM-H & QLD hydrography (CC BY 4.0)', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-28' },
    { name: 'QLD statewide fuel, QPWS camping, SIPS, boat ramps, FHAs & closed seasons', source: 'OpenStreetMap contributors (ODbL 1.0); ' + E.ATTR_QLD + ' (QPWS, DAF Fisheries)', licence: 'CC BY 4.0 / ODbL 1.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-28' },
    { name: 'SEQ Waterholes, Falls, Camps & Trailheads (Outdoor Adventure Oz)', source: 'QLD Place Names (CC BY 4.0) & OpenStreetMap contributors (ODbL 1.0)', licence: 'CC BY 4.0 / ODbL 1.0', licenceUrl: 'https://opendatacommons.org/licenses/odbl/', asOf: '2026-12-20' },
    { name: 'Undiscovered Waterholes & Falls (SEQ terrain/hydrology model, unverified)', source: 'GeoFossick model from QSpatial Watercourse lines & Water bodies (State of Queensland), AWS Terrain Tiles DEM (SRTM / Geoscience Australia), DEA WOfS (Geoscience Australia), RDMW gauging stations & QPWS estate (State of Queensland)', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-27' },
    { name: 'SEQ Fuel Stations & Trail Packs (r31, r30, r20_w)', source: 'QPWS / QLD Roads & Tracks (CC BY 4.0) & OpenStreetMap contributors (ODbL 1.0)', licence: 'CC BY 4.0 / ODbL 1.0', licenceUrl: 'https://opendatacommons.org/licenses/odbl/', asOf: '2026-12-20' },
    { name: 'SEQ Local Government Boundaries (14 LGAs)', source: E.ATTR_QLD, licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-20' },
    { name: 'AWS Terrarium Elevation Tiles (3D DEM & On-Device Grading)', source: 'Mapzen / AWS Terrain Tiles (SRTM, GA, USGS)', licence: 'Open Data / Public Domain', asOf: '2026-12-16' },
    { name: 'SEQ Rock Climbing Crags (13 licence-verified sites)', source: 'OpenStreetMap (ODbL 1.0), QPWS / DETSI / QLD Place Names Gazetteer & Brisbane City Council (CC BY 4.0)', licence: 'ODbL 1.0 / CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-22' },
    { name: 'SEQ Park Camping Status, Designated Campsites, Day-Use & Free Gov Camps', source: 'QPWS Camping Permits & Park Pages (CC BY 4.0), Brisbane City Council (CC BY 4.0), QSpatial Tenure (CC BY 4.0), OpenStreetMap contributors (ODbL 1.0)', licence: 'CC BY 4.0 / ODbL 1.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-22' },
    { name: 'SEQ Fishing Waters (WildNet Species Grid, SIPS Dams, DAF QLD Closures, Boat Ramps, FHAs)', source: 'State of Queensland (DETSI WildNet, DPI SIPS & Stocking Records, Fisheries Declaration 2019, QSpatial) CC BY 4.0; OpenStreetMap contributors (ODbL 1.0)', licence: 'CC BY 4.0 / ODbL 1.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', asOf: '2026-12-22' }
  ];

  /* 20261227b: named source lookups (a row inserted in 20261227a had shifted the numeric SOURCES[...] indices, so fuel,
     climbing, camping and fishing popups were crediting the wrong dataset) */
  function srcBy(re) { for (var i = 0; i < SOURCES.length; i++) if (re.test(SOURCES[i].name)) return SOURCES[i]; return SOURCES[0]; }
  var SRCX = { water: srcBy(/^SEQ Waterholes/), fuel: srcBy(/^SEQ Fuel/), climb: srcBy(/Climbing/), camp: srcBy(/Camping Status/), fish: srcBy(/Fishing Waters/), nsw: srcBy(/^NSW NPWS/), avoid: srcBy(/Avoid/) };
  /* 20261227b M3: freshness comes from each dataset's own metadata (data_as_of / meta.data_as_of), recorded when it loads */
  var ASOF = window.__navAsOf = {};
  function docAsOf(d) { return d && (d.data_as_of || (d.meta && (d.meta.data_as_of || d.meta.built)) || d.built) || null; }
  function asOfFor(layerId) {
    try { var l = map.getLayer(layerId); if (l && ASOF[l.source]) return ASOF[l.source]; } catch (_) {}
    return null;
  }
  function trailAsOf(p) {
    var ix = window.gfTrails && window.gfTrails.index && window.gfTrails.index();
    if (!ix || !ix.sources) return null;
    var src = String((p && p.src) || ''), hit = ix.sources.filter(function (x) { return src.toLowerCase().indexOf(x.id) >= 0; });
    var list = (hit.length ? hit : ix.sources).map(function (x) { return x.as_of; }).filter(Boolean).sort();
    return list.length ? list[0] + (list.length > 1 ? ' (oldest of ' + list.length + ' sources)' : '') : null;
  }

  var srcListEl = document.getElementById('nav-src-list');
  if (srcListEl && R) {
    srcListEl.innerHTML = SOURCES.map(function (s) { return R.formatAttribution(s); }).join('');
  }

  // Collapsed Source ▸ chevron pattern inside every popup
  function popSrc(source, licence, asOf, url) {
    var esc = R.esc;
    return '<details class="nav-pop-src"><summary>Source ▸</summary><div class="nav-pop-src-body">' +
      '<div><b>Source:</b> ' + esc(source || 'Verified open dataset') + '</div>' +
      '<div><b>Licence:</b> ' + esc(licence || 'CC BY 4.0') + '</div>' +
      '<div><b>Data as of:</b> ' + esc(asOf || 'not published by the source') + '</div>' +
      (url ? '<div><a href="' + esc(url) + '" target="_blank" rel="noopener">Official source ↗</a></div>' : '') +
      '</div></details>';
  }

  function parseJsonProp(val) {
    if (Array.isArray(val) || (val && typeof val === 'object')) return val;
    if (typeof val === 'string' && (val[0] === '[' || val[0] === '{')) {
      try { return JSON.parse(val); } catch (_) { return null; }
    }
    return null;
  }

  // Parse optional ?lat=&lon=&zoom= deep links (e.g. from Log app "Open in Adventure Oz")
  /* 20261228a: coordinate deep links ?lat=&lng=&z=&label= (also ?lat=&lon=&zoom=) fly to the spot and drop a labelled red pin */
  var params = new URLSearchParams(location.search || '');
  var dlLat = parseFloat(params.get('lat')), dlLon = parseFloat(params.get('lng') || params.get('lon') || params.get('long'));
  var dlZoom = parseFloat(params.get('z') || params.get('zoom'));
  var deepLink = (isFinite(dlLat) && isFinite(dlLon) && dlLat >= -45 && dlLat <= -9 && dlLon >= 112 && dlLon <= 155) ? { lat: dlLat, lon: dlLon, zoom: isFinite(dlZoom) ? Math.max(3, Math.min(19, dlZoom)) : 14, label: (params.get('label') || '').slice(0, 80) } : null;
  if (deepLink && params.get('access') === 'permission') deepLink.permission = true;
  window.__navDeepLink = deepLink;
  var startLat = deepLink ? deepLink.lat : -26.69;
  var startLon = deepLink ? deepLink.lon : 152.96;
  var startZoom = deepLink ? deepLink.zoom : 10;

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

  var LAYER_GROUPS = {
    parks: ['lyr-parks-qld'],
    nsw_tenure: ['lyr-nsw-tenure-fill', 'lyr-nsw-tenure-line'],
    avoid: ['lyr-avoid-fill', 'lyr-avoid-line'],
    streams: ['lyr-streams-qld', 'lyr-streams-nsw'],
    trails: ['lyr-trails-qld', 'lyr-poi-nsw'],
    roads: ['lyr-roads', 'lyr-towns'],
    seq_waterholes: ['lyr-seq-waterholes', 'lyr-qld-water'],
    seq_undiscovered_waterholes: ['lyr-seq-undisc-halo', 'lyr-seq-undisc', 'lyr-seq-undisc-dot', 'lyr-qld-undisc-halo', 'lyr-qld-undisc', 'lyr-qld-undisc-dot'],
    qld_walks: ['lyr-qld-walks', 'lyr-qld-walks-lbl'],
    qld_fire: ['lyr-qld-fire', 'lyr-qld-fire-lbl'],
    seq_access: ['lyr-seq-access'],
    seq_fuel: ['lyr-seq-fuel', 'lyr-qld-fuel'],
    seq_lgas: ['lyr-seq-lgas'],
    seq_climbing: ['lyr-seq-climbing', 'lyr-seq-climbing-lbl'],
    seq_cameras: ['lyr-seq-cameras'],
    seq_park_camping: ['lyr-seq-park-camping-fill', 'lyr-seq-park-camping-line'],
    seq_camp_sites: ['lyr-seq-camp-sites', 'lyr-qld-camp'],
    seq_day_use: ['lyr-seq-day-use'],
    seq_free_camps: ['lyr-seq-free-camps'],
    seq_rest_areas: ['lyr-seq-rest-areas'],
    seq_fish_sips: ['lyr-seq-fish-sips-fill', 'lyr-seq-fish-sips-line', 'lyr-seq-fish-sips-pt', 'lyr-qld-fish-sips'],
    seq_fish_closures: ['lyr-seq-fish-closures', 'lyr-qld-fish-closure'],
    seq_fish_species: ['lyr-seq-fish-species-fill', 'lyr-seq-fish-species-line'],
    seq_fish_access: ['lyr-seq-fish-access', 'lyr-qld-fish-ramp'],
    seq_fish_fha: ['lyr-seq-fish-fha-fill', 'lyr-seq-fish-fha-line', 'lyr-qld-fish-fha-fill', 'lyr-qld-fish-fha-line']
  };
  var LAYER_TO_GROUP = {};
  Object.keys(LAYER_GROUPS).forEach(function (g) { LAYER_GROUPS[g].forEach(function (l) { LAYER_TO_GROUP[l] = g; }); });
  /* 20261227b H8: a SEQ layer whose fetch finishes after its box was unticked is added hidden (never drawn while unticked) */
  var _addLayer = map.addLayer.bind(map), _addSource = map.addSource.bind(map);
  map.addLayer = function (spec, before) {
    var g = spec && LAYER_TO_GROUP[spec.id];
    if (g && g.indexOf('seq_') === 0) {
      var c = document.querySelector('#nav-drawer input[data-layer="' + g + '"]');
      if (c && !c.checked) spec = Object.assign({}, spec, { layout: Object.assign({}, spec.layout || {}, { visibility: 'none' }) });
    }
    return _addLayer(spec, before);
  };
  var SRCDOC = {};
  map.addSource = function (id, spec) {
    if (spec && spec.type === 'geojson' && spec.data && typeof spec.data === 'object') { var a = docAsOf(spec.data); if (a) ASOF[id] = a; SRCDOC[id] = spec.data; }
    return _addSource(id, spec);
  };

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  var state = window.__navState = {
    mode: 'walk',
    gradingOn: false,
    campFilter: 'all',
    baseId: 'sat',
    avoidData: null,
    parkLookup: null,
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

  /* 20261227b C2: no straight lines. With a start and a destination the planner hands over to navgo.js (OSRM road routes with
     alternatives online, the on-device trail router for 4WD / bike / bushwalk and offline), with the Avoid hard no-go kept. */
  function updateRoute() {
    var statusEl = document.getElementById('nav-route-status');
    var alertEl = document.getElementById('nav-avoid-alert');
    alertEl.hidden = true;
    if (map.getSource('nav-route')) map.getSource('nav-route').setData({ type: 'FeatureCollection', features: [] });
    if (!state.routeStart || !state.routeEnd) {
      statusEl.textContent = state.routeStart ? 'Start pinned. Tap destination on map.' : 'No active route. Long-press the map (about half a second) to drop a destination.';
      return;
    }
    if (window.gfNavGo) {
      clearRouteMarkers();
      window.gfNavGo.planBetween(state.routeStart, state.routeEnd);
      statusEl.textContent = 'Finding real routes (road or graded track) between your two points…';
    }
  }

  function addMarker(lngLat, color, label) {
    var m = new maplibregl.Marker({ color: color }).setLngLat(lngLat).setPopup(new maplibregl.Popup().setText(label)).addTo(map);
    state.markers.push(m);
  }

  // Render difficulty grading legend inside drawer (4WD / Hiking / Trail Bike)
  function renderGradeLegend(stats, activeMap) {
    var el = document.getElementById('nav-grade-legend');
    if (!el) return;
    if (!state.gradingOn || !window.gfTrails) {
      el.hidden = true;
      return;
    }
    var T = window.gfTrails.TYPES;
    var C = window.gfTrails.COLORS || ['#2f9e44', '#f59f00', '#e8590c', '#c92a2a'];
    var activeTypes = Object.keys(T).filter(function (k) { return activeMap ? activeMap[k] : (k === state.mode); });
    if (!activeTypes.length) activeTypes = [state.mode === '4wd' || state.mode === 'bike' || state.mode === 'mtb' ? state.mode : 'walk'];
    var t = activeTypes[0];
    var info = T[t] || T.walk;
    var st = stats || window.gfTrails.stats || { sections: 0, tracks: 0 };
    el.innerHTML =
      '<b>' + R.esc(info.name) + ' — On-Device Difficulty</b>' +
      '<div class="nav-leg-row">' +
      '<span><span class="nav-sw" style="background:' + C[0] + '"></span>Easy (&lt;' + info.slope[0] + '%)</span>' +
      '<span><span class="nav-sw" style="background:' + C[1] + '"></span>Moderate (&lt;' + info.slope[1] + '%)</span>' +
      '<span><span class="nav-sw" style="background:' + C[2] + '"></span>Hard (&lt;' + info.slope[2] + '%)</span>' +
      '<span><span class="nav-sw" style="background:' + C[3] + '"></span>Expert (≥' + info.slope[2] + '%)</span>' +
      '<span><span class="nav-sw" style="background:#64748b"></span>Ungraded</span>' +
      '</div>' +
      '<div class="nav-small">Computed on device from 30 m DEM + track surface/class (zoom 11+): <b>' + st.sections + '</b> sections on <b>' + st.tracks + '</b> tracks graded. Tap or 0.2 s hold any track for section grade.</div>';
    el.hidden = false;
  }

  /* ==== 20261227a: QLD approved mobile speed camera & camera trailer candidate zones (Outdoor Adventure Oz only) ==== */
  var CAM = { meta: null, typeCodes: { P: 'Primary', S: 'School', K: 'Stake Holder', C: 'Public Complaint', R: 'Road Safety Camera Trailer', O: 'Other' }, statusCodes: { A: 'Active', P: 'Parked' } };
  var CAM_NOTICE = 'Approved candidate zone where QPS mobile speed cameras or trailers are permitted to operate — NOT a live deployment location. Pin marks the road/locality zone centre.';
  function camAgeDays(iso) {
    var t = Date.parse(iso + 'T00:00:00+10:00');
    return isFinite(t) ? Math.floor((Date.now() - t) / 864e5) : null;
  }
  function camAsOfHtml(label, iso) {
    var d = camAgeDays(iso);
    var stale = d != null && d > 90;
    return '<div class="nav-cam-asof">' + label + ' data as of <b>' + R.esc(iso) + '</b>' +
      (d != null ? ' · <span class="' + (stale ? 'nav-cam-stale' : '') + '">' + (stale ? '⚠ STALE: ' : '') + d + ' days old</span>' : '') + '</div>';
  }
  function camMetaHtml() {
    var m = CAM.meta || {};
    var mob = m.mobile || { data_as_of: '2026-07-06' }, trl = m.trailer || { data_as_of: '2026-03-17' };
    return '<div class="nav-small">Custodian: <b>Queensland Police Service — Road Safety Camera Office</b> · Licence: <b>CC BY 4.0</b> (zone centres matched with QSpatial Locality &amp; Roads, CC BY 4.0)</div>' +
      camAsOfHtml('Mobile camera sites', mob.data_as_of) + camAsOfHtml('Camera trailer sites', trl.data_as_of);
  }
  function camPopupHtml(p, ll) {
    var esc = R.esc;
    var n = Number(p.n) || 1;
    var sites = String(p.sites || '').split(',').filter(Boolean).map(function (x) {
      var a = x.split(':');
      return '<li>' + esc(a[0]) + ' · ' + esc(CAM.typeCodes[a[1]] || a[1]) + ' · ' + esc(CAM.statusCodes[a[2]] || a[2]) + (a[3] ? ' · ' + esc(a[3]) : '') + '</li>';
    }).join('');
    var prog = p.prog === 'trailer' ? 'Road safety camera trailer site' : p.prog === 'both' ? 'Mobile speed camera + camera trailer sites' : 'Mobile speed camera site';
    var prec = p.prec === 'locality-centroid' ? 'locality-centroid (road not matched: pin is the suburb centre)' : 'road-in-locality (pin is the road’s midpoint inside the suburb)';
    return '<b>' + esc(p.road || 'Road') + ', ' + esc(p.suburb || '') + '</b>' +
      '<div><span class="nav-badge nav-badge-amber">' + esc(prog) + '</span> <span class="nav-badge ' + (p.status === 'Parked' ? 'nav-badge-slate' : 'nav-badge-blue') + '">' + esc(p.status || '') + '</span></div>' +
      '<div class="nav-small">LGA: ' + esc(p.lga || '—') + ' · Site type: ' + esc(p.types || '—') + '</div>' +
      '<div class="nav-small"><b>' + n + '</b> approved site' + (n === 1 ? '' : 's') + ' at this zone centre' + (n > 1 ? ' (grouped)' : '') + ':</div><ul class="nav-pop-list">' + sites + '</ul>' +
      '<div class="nav-small">Coordinate precision: ' + esc(prec) + '</div>' +
      '<div class="nav-cam-notice">' + esc(CAM_NOTICE) + '</div>' + camMetaHtml() +
      '<div class="nav-small">' + Number(ll.lat).toFixed(5) + ', ' + Number(ll.lng).toFixed(5) + '</div>';
  }
  function renderCamLegend(on) {
    var el = document.getElementById('nav-cam-legend');
    if (!el) return;
    if (!on) { el.hidden = true; return; }
    var m = CAM.meta || {};
    var un = Array.isArray(m.unlocated_sites) ? m.unlocated_sites : [];
    el.innerHTML =
      '<b>QLD Mobile Speed Camera &amp; Trailer Candidate Zones</b>' +
      '<div class="nav-leg-row">' +
      '<span><span class="nav-cam-sw nav-cam-sw-m"></span>Mobile camera zone</span>' +
      '<span><span class="nav-cam-sw nav-cam-sw-t"></span>Camera trailer zone</span>' +
      '<span><span class="nav-cam-sw nav-cam-sw-b"></span>Both</span>' +
      '<span><span class="nav-cam-sw nav-cam-sw-m nav-cam-sw-p"></span>Parked only (faded)</span>' +
      '</div>' +
      '<div class="nav-cam-notice">' + R.esc(CAM_NOTICE) + '</div>' +
      '<div class="nav-small">' + (m.grouped_points ? Number(m.grouped_points).toLocaleString('en-AU') + ' zone pins for ' + (m.mobile ? Number(m.mobile.total_sites).toLocaleString('en-AU') : '3,606') + ' mobile + ' + (m.trailer ? m.trailer.total_sites : 125) + ' trailer sites (statewide; a number on a pin = sites grouped at the same zone centre).' : 'Loading…') +
      (un.length ? ' ' + un.length + ' sites have no matchable location and are not pinned: ' + un.map(function (u) { return R.esc(u.loc + ' (' + u.id + ')'); }).join('; ') + '.' : '') + '</div>' +
      camMetaHtml() +
      '<div class="nav-small"><a href="https://www.data.qld.gov.au/dataset/active-mobile-speed-camera-sites" target="_blank" rel="noopener">QLD Open Data source ↗</a></div>';
    el.hidden = false;
  }
  function camChkOn() {
    var c = document.querySelector('#nav-drawer input[data-layer="seq_cameras"]');
    return !!(c && c.checked);
  }
  function camIcon(id, fill, stroke, alpha) {
    if (map.hasImage(id)) return;
    var S = 40, c = document.createElement('canvas'); c.width = c.height = S;
    var g = c.getContext('2d');
    g.globalAlpha = alpha;
    g.beginPath(); g.moveTo(S / 2, 3); g.lineTo(S - 3, S / 2); g.lineTo(S / 2, S - 3); g.lineTo(3, S / 2); g.closePath();
    g.fillStyle = fill; g.fill(); g.lineWidth = 4; g.strokeStyle = stroke; g.setLineDash([5, 3]); g.stroke();
    g.setLineDash([]); g.beginPath(); g.arc(S / 2, S / 2, 4.5, 0, Math.PI * 2); g.fillStyle = stroke; g.fill();
    map.addImage(id, g.getImageData(0, 0, S, S), { pixelRatio: 2 });
  }

  function renderClimbLegend(on) {
    var el = document.getElementById('nav-climb-legend');
    if (!el) return;
    if (!on) { el.hidden = true; return; }
    el.innerHTML =
      '<b>Rock Climbing — Ewbank Rubric (13 SEQ crags)</b>' +
      '<div class="nav-leg-row">' +
      '<span><span class="nav-sw nav-sw-dot" style="background:#2e8b57"></span>Easy (≤15)</span>' +
      '<span><span class="nav-sw nav-sw-dot" style="background:#1e88e5"></span>Moderate (16–20)</span>' +
      '<span><span class="nav-sw nav-sw-dot" style="background:#d32f2f"></span>Hard (21–25)</span>' +
      '<span><span class="nav-sw nav-sw-dot" style="background:#1a1a1a"></span>Extreme (26+)</span>' +
      '<span><span class="nav-sw nav-sw-dot" style="background:#64748b"></span>Ungraded</span>' +
      '</div>' +
      '<div class="nav-alert-closed"><b>Active Closure:</b> Mount Beerwah CLOSED 22–29 Dec 2026 (QPWS park alert). Respect Gubbi Gubbi / Jinibara cultural guidance at Glass House Mountains.</div>' +
      '<div class="nav-small">All 13 SEQ crags are honestly tagged <b>Ungraded</b> (0 open-licence Ewbank grades in OSM). Amber ring = protected area (7 sites). <a href="https://www.thecrag.com/" target="_blank" rel="noopener">TheCrag (external link only) ↗</a> · <a href="https://parks.qld.gov.au/park-alerts" target="_blank" rel="noopener">QPWS Alerts ↗</a></div>';
    el.hidden = false;
  }

  function renderCampLegend(on) {
    var el = document.getElementById('nav-camp-legend');
    var filt = document.getElementById('nav-camp-filter');
    if (filt) filt.hidden = !on;
    if (!el) return;
    if (!on) { el.hidden = true; return; }
    el.innerHTML =
      '<b>Park Camping Status (Amber Protected Estate)</b>' +
      '<div class="nav-leg-row">' +
      '<span class="nav-badge nav-badge-blue">Bush camping (8)</span>' +
      '<span class="nav-badge nav-badge-purple">Designated only (24)</span>' +
      '<span class="nav-badge nav-badge-red">No camping (24)</span>' +
      '<span class="nav-badge nav-badge-slate">Check QPWS (308)</span>' +
      '</div>' +
      '<div class="nav-small">Protected land stays <b>amber (#d97b00, never green)</b>. Tap or 0.2 s hold a park for camping rules &amp; the 36 official QPWS camping areas without published coordinates (listed without fake points). <a href="https://parks.qld.gov.au/camping/bookings" target="_blank" rel="noopener">QPWS camping bookings ↗</a></div>';
    el.hidden = false;
  }

  function updateFishLegend() {
    var el = document.getElementById('nav-fish-legend');
    if (!el) return;
    var any = ['seq_fish_sips', 'seq_fish_closures', 'seq_fish_species', 'seq_fish_access', 'seq_fish_fha'].some(function (k) {
      var c = document.querySelector('#nav-drawer input[data-layer="' + k + '"]');
      return c && c.checked;
    });
    if (!any) { el.hidden = true; return; }
    el.innerHTML =
      '<b>SEQ Fishing Waters &amp; DAF QLD Rules</b>' +
      '<div class="nav-alert-warn"><b>No-take:</b> Australian lungfish &amp; Mary River cod (release immediately). <b>Noxious pests:</b> tilapia, carp, gambusia, weatherloach — must NOT be returned to water or used as bait.</div>' +
      '<div class="nav-small">SIPS dams require a <a href="https://www.qld.gov.au/recreation/activities/boating-fishing/rec-fishing/dams/stocked-impoundment-permits/locations" target="_blank" rel="noopener">SIPS permit ↗</a>. Closures are approximate traces from the <a href="https://www.legislation.qld.gov.au/view/whole/html/inforce/current/sl-2019-0076" target="_blank" rel="noopener">Fisheries Declaration 2019 ↗</a> — check <a href="https://www.qld.gov.au/recreation/activities/boating-fishing/rec-fishing/rules" target="_blank" rel="noopener">QLD recreational fishing rules ↗</a> before fishing.</div>';
    el.hidden = false;
  }

  function setGrading(on, modeOverride) {
    if (on && !modeOverride) { var tm = ['walk', '4wd', 'bike', 'mtb'].filter(function (m) { return state.activeModes && state.activeModes[m]; }); if (tm.length) modeOverride = tm; }
    state.gradingOn = !!on;
    var chk = document.getElementById('nav-grading-chk');
    if (chk) chk.checked = state.gradingOn;
    if (!window.gfTrails) return;
    if (!state.gradingOn) {
      window.gfTrails.close();
      renderGradeLegend(null, null);
      return;
    }
    var types = Array.isArray(modeOverride) ? modeOverride.slice() : [modeOverride || state.mode];
    types = types.map(function (t) { return t === 'moto' || t === 'trailbike' ? 'bike' : t; }).filter(function (t) { return t === 'walk' || t === '4wd' || t === 'bike' || t === 'mtb'; });
    if (!types.length) types = ['walk'];
    window.gfTrails.open(types, {
      indexUrl: 'data/nav-seq/trails/index.json',
      replace: true,
      suppressFloatingPanel: true,
      onUpdate: function (stats, activeMap) { renderGradeLegend(stats, activeMap); }
    }).then(function () {
      renderGradeLegend(window.gfTrails.stats, window.gfTrails.active);
    }).catch(function () {});
  }

  map.on('load', function () {
    if (E && E.watchImageryErrors) E.watchImageryErrors(map);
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
          popSrc(SOURCES[2].source, SOURCES[2].licence, SOURCES[2].asOf)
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
          popSrc(SOURCES[3].source, SOURCES[3].licence, SOURCES[3].asOf)
        ).addTo(map);
      });
    }).catch(function () {});

    // 7. Route layer
    map.addSource('nav-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: 'lyr-route', type: 'line', source: 'nav-route',
      paint: { 'line-color': '#1d5b79', 'line-width': 4, 'line-dasharray': [2, 1.2] }
    });


    updateCredits();
    if (window.gfLocSearch) {
      window.__navLocSearch = window.gfLocSearch.mount({
        container: '#nav-loc-search',
        map: map,
        showRouteHere: true,
        onSelect: function () {
          /* 20261228a: a selected place is never hidden under the Source popover */
          var sp = document.getElementById('nav-src-pop'), sb = document.getElementById('nav-src-btn');
          if (sp && !sp.hidden) { sp.hidden = true; if (sb) { sb.setAttribute('aria-expanded', 'false'); sb.textContent = 'Source ▸'; } }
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
          var statusEl = document.getElementById('nav-route-status');
          statusEl.textContent = 'Finding a route to ' + res.formatted + ' from your GPS position…';
          if (window.gfNavGo) window.gfNavGo.routeTo([res.lon, res.lat], res.label || null);
        }
      });
    }
    if (deepLink) {
      var dl = window.gfLocSearch ? window.gfLocSearch.deepLinkResult(deepLink) : null;
      if (dl && window.__navLocSearch) window.__navLocSearch.selectResult(dl);
      else addMarker([deepLink.lon, deepLink.lat], '#c92a2a', deepLink.label || 'Opened location');
      window.__navDeepLinkPinned = { lat: deepLink.lat, lon: deepLink.lon, zoom: deepLink.zoom, label: deepLink.label };
    }
    /* 20261228a: statewide Queensland viewport tiles (core/qld_tiles.js, nav.html only) */
    if (window.gfQldTiles) {
      var qOn = [].slice.call(document.querySelectorAll('#nav-drawer input[data-layer]')).filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.layer; });
      window.gfQldTiles.init(map, { esc: R.esc, popSrc: popSrc, groupsOn: qOn,
        waterColorExpr: ['match', ['get', 'k'], 'cave', '#7a4f2a'].concat(WH_MAPPED_COLOR_EXPR.slice(2)),
        uwhColorExpr: UWH_COLOR_EXPR,
        onData: function (id, fc) { SRCDOC[id] = fc; if (window.navApplyRideFilters) window.navApplyRideFilters(); },
        toast: function (m, k) { if (E && E.toast) E.toast(m, { kind: k || 'warn', id: 'qld-tiles' }); } }).then(function () { renderQldPacks(); });
      qOn.forEach(function (g) { (LAYER_GROUPS[g] || []).forEach(function (l) { if (/^lyr-qld-/.test(l) && map.getLayer(l)) map.setLayoutProperty(l, 'visibility', 'visible'); }); });
    }
    window.__navReady = true;
  });

  map.on('moveend', updateCredits);

  /* ==== 20261227a: unified POI / feature inspect (tap + 200 ms press-and-hold, 22 px touch hit-slop) ==== */
  /* ==== 20261227a: colour-coded mapped waterholes + undiscovered (unmapped) waterhole & waterfall candidates ==== */
  var WH_MAPPED_COLOURS = { falls: '#1971c2', holes: '#22b8cf', camps: '#7048e8', lookouts: '#495057' };
  var WH_MAPPED_KIND = {
    waterfall: 'falls', rapids: 'falls',
    waterhole: 'holes', swimming_hole: 'holes', rockhole: 'holes', lagoon: 'holes', spring: 'holes', pool: 'holes',
    camp_site: 'camps',
    viewpoint: 'lookouts', lookout: 'lookouts', gorge: 'lookouts'
  };
  var WH_MAPPED_LABEL = { falls: 'Waterfall / rapids (mapped)', holes: 'Waterhole / swimming spot (mapped)', camps: 'Camp site (mapped)', lookouts: 'Lookout / viewpoint / gorge (mapped)' };
  var WH_MAPPED_COLOR_EXPR = ['match', ['get', 'k'],
    ['waterfall', 'rapids'], WH_MAPPED_COLOURS.falls,
    ['waterhole', 'swimming_hole', 'rockhole', 'lagoon', 'spring', 'pool'], WH_MAPPED_COLOURS.holes,
    ['camp_site'], WH_MAPPED_COLOURS.camps,
    ['viewpoint', 'lookout', 'gorge'], WH_MAPPED_COLOURS.lookouts,
    '#868e96'];
  var UWH_COLOURS = { fall_hi: '#f03e3e', fall_med: '#f783ac', hole: '#fcc419', explore: '#adb5bd' };
  var UWH_LABEL = { fall_hi: 'High-confidence waterfall / plunge pool', fall_med: 'Medium waterfall / plunge-pool candidate', hole: 'High / Medium creek waterhole / rockpool', explore: 'Exploratory gorge / drop' };
  var UWH_COLOR_EXPR = ['match', ['get', 'cls'], 'fall_hi', UWH_COLOURS.fall_hi, 'fall_med', UWH_COLOURS.fall_med, 'hole', UWH_COLOURS.hole, 'explore', UWH_COLOURS.explore, '#adb5bd'];
  window.__navWaterColours = { mapped: WH_MAPPED_COLOURS, undiscovered: UWH_COLOURS };
  function UWH_SRC() { for (var i = 0; i < SOURCES.length; i++) { if (/^Undiscovered Waterholes/.test(SOURCES[i].name)) return SOURCES[i]; } return SOURCES[0]; }
  var UWH_BADGE = 'Unmapped candidate — terrain/hydrology model (unverified on the ground)';

  function uwhPopupHtml(p, coords) {
    var esc = R.esc;
    var col = UWH_COLOURS[p.cls] || '#adb5bd';
    var isHole = p.typ === 'waterhole';
    var num = function (v, d) { var n = Number(v); return isFinite(n) ? n.toFixed(d) : '—'; };
    var dm = Number(p.d_mapped_m);
    var dmTxt = isFinite(dm) ? (dm >= 1000 ? (dm / 1000).toFixed(1) + ' km' : Math.round(dm) + ' m') : '—';
    var wofs = (p.wofs_freq === null || p.wofs_freq === undefined || p.wofs_freq === '') ? null : Number(p.wofs_freq);
    var park = p.access === 'park';
    var lip = parseJsonProp(p.lip);
    return '<div class="nav-uwh-pop">' +
      '<b>' + (isHole ? '💧 ' : '🏞️ ') + esc(p.type_label || 'Unmapped water feature candidate') + '</b>' +
      '<div class="nav-uwh-badge">' + esc(UWH_BADGE) + '</div>' +
      '<div style="margin:3px 0"><span class="nav-badge" style="background:' + col + ';color:' + (p.cls === 'hole' || p.cls === 'explore' || p.cls === 'fall_med' ? '#212529' : '#fff') + '">' + esc(p.tier || 'Exploratory') + ' confidence</span> ' +
        '<span class="nav-small">score ' + esc(num(p.score, 0)) + '/100 · ' + esc(p.id || '') + '</span></div>' +
      (park
        ? '<div class="nav-uwh-access nav-uwh-park"><b>' + esc(p.access_name || 'Protected area') + '</b> (' + esc(p.access_type || 'QPWS estate') + '): QPWS rules apply — use open tracks and areas only, check park alerts and closures, no specimen removal.</div>'
        : '<div class="nav-uwh-access nav-uwh-private"><b>Tenure not verified:</b> ' + esc(p.access_type || 'Outside mapped QPWS estate') + '. Landholder\'s or leaseholder\'s permission needed before you enter.</div>') +
      '<div class="nav-uwh-access nav-uwh-safety">Check current water levels and flash-flood risk before going. Depth unknown — never jump or dive.</div>' +
      '<div class="nav-small"><b>Creek:</b> ' + esc(p.creek || 'Unnamed creek') + (p.lga ? ' · ' + esc(p.lga) : '') + '</div>' +
      '<div class="nav-small"><b>Computed drop:</b> ' + esc(num(p.drop_m, 1)) + ' m over ' + esc(p.drop_window_m || 100) + ' m of creek (gradient ' + esc(num(Number(p.grad_drop) * 100, 0)) + '%)</div>' +
      '<div class="nav-small"><b>Gradient break:</b> ' + (isHole
        ? 'drops into a flat bench (' + esc(num(Number(p.grad_below) * 100, 1)) + '% grade for 200 m) — ' + esc(num(p.slope_break, 1)) + '× steeper above'
        : esc(num(p.slope_break, 1)) + '× the 300 m reach above (' + esc(num(Number(p.grad_above) * 100, 1)) + '% grade)') + '</div>' +
      '<div class="nav-small"><b>Stream:</b> order ' + esc(p.stream_order) + ' · ' + (String(p.perennial) === 'true' ? 'perennial' : 'non-perennial / intermittent') + ' (QSpatial) · ~' + esc(p.elev_m) + ' m elevation</div>' +
      '<div class="nav-small"><b>Nearest mapped waterhole/fall:</b> ' + esc(dmTxt) + (p.nearest_mapped ? ' (' + esc(p.nearest_mapped) + ')' : '') + '</div>' +
      '<div class="nav-small"><b>Surface water (DEA WOfS 1987–2026):</b> ' + (wofs !== null && isFinite(wofs) && wofs > 0.005
        ? 'wet in ' + esc((wofs * 100).toFixed(wofs < 0.1 ? 1 : 0)) + '% of clear Landsat looks'
        : 'not detected') + ' — WOfS misses creeks narrower than ~50 m</div>' +
      '<div class="nav-small"><b>LiDAR:</b> ' + (p.lidar ? 'open capture ' + esc(p.lidar) + ' covers this spot (not yet processed for this pin; model uses the ~30 m DEM)' : 'no open CC BY 4.0 capture in the registry here (~30 m DEM only)') + '</div>' +
      '<div class="nav-small"><b>Nearest gauge:</b> ' + (p.gauge_id
        ? esc(p.gauge_id) + ' ' + esc(p.gauge_name || '') + ' (' + esc(num(p.gauge_km, 1)) + ' km)' + (p.gauge_url ? ' <a href="' + esc(p.gauge_url) + '" target="_blank" rel="noopener">Live gauge ↗</a>' : '')
        : 'no open RDMW gauging station within 15 km') + '</div>' +
      '<div class="nav-small">No depth, flow or water quality is measured or implied.</div>' +
      '<div class="nav-small nav-uwh-attr">Model: QSpatial watercourses + AWS Terrain Tiles DEM · CC BY 4.0 · data as of ' + esc(p.data_as_of || UWH_SRC().asOf) + '</div>' +
      coords + popSrc(UWH_SRC().source, UWH_SRC().licence, p.data_as_of || UWH_SRC().asOf, 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/InlandWaters/WaterCoursesAndBodies/MapServer') +
      '</div>';
  }

  var POINT_LAYERS = [
    'lyr-private-sight',
    'lyr-seq-cameras',
    'lyr-seq-climbing',
    'lyr-seq-camp-sites',
    'lyr-seq-free-camps',
    'lyr-seq-rest-areas',
    'lyr-seq-day-use',
    'lyr-seq-fish-sips-pt',
    'lyr-seq-fish-access',
    'lyr-seq-undisc',
    'lyr-seq-waterholes',
    'lyr-seq-access',
    'lyr-seq-fuel',
    'lyr-qld-undisc',
    'lyr-qld-water',
    'lyr-qld-fuel',
    'lyr-qld-camp',
    'lyr-qld-fish-sips',
    'lyr-qld-fish-ramp',
    'lyr-poi-nsw'
  ];
  var LINE_LAYERS = [
    'lyr-ride-road',
    'lyr-ride-mtb',
    'lyr-seq-fish-closures',
    'gf-trails-graded',
    'gf-trails-base',
    'lyr-qld-walks',
    'lyr-qld-fire'
  ];
  var POLY_LAYERS = [
    'lyr-seq-fish-sips-fill',
    'lyr-seq-fish-fha-fill',
    'lyr-seq-fish-species-fill',
    'lyr-seq-park-camping-fill',
    'lyr-qld-fish-fha-fill',
    'lyr-qld-fish-closure'
  ];
  var poiPopup = null;
  var poiShownAt = 0;

  function poiLatLon(f, lngLat) {
    var ll = lngLat;
    try {
      if (f && f.geometry && f.geometry.type === 'Point') ll = { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
    } catch (_) {}
    return ll;
  }

  function campBadgeClass(status) {
    if (status === 'bush_camping_allowed') return 'nav-badge-blue';
    if (status === 'designated_only') return 'nav-badge-purple';
    if (status === 'no_camping') return 'nav-badge-red';
    return 'nav-badge-slate';
  }

  function findUnlocatedForPark(p) {
    if (!state.parkLookup || !Array.isArray(state.parkLookup.unlocated_official_camping_areas)) return [];
    var url = p.qpws_park_url || '';
    var pname = String(p.name || '').toLowerCase();
    return state.parkLookup.unlocated_official_camping_areas.filter(function (u) {
      if (url && u.qpws_url && u.qpws_url.indexOf(url + '/') === 0) return true;
      if (u.park_hint && pname && pname.indexOf(String(u.park_hint).toLowerCase()) >= 0) return true;
      return false;
    });
  }

  function poiHtml(layerId, p, ll) {
    var esc = R.esc;
    var coords = '<div class="nav-small">' + Number(ll.lat).toFixed(5) + ', ' + Number(ll.lng).toFixed(5) + '</div>';

    // 0a. Private on-device speed camera sightings (20261227a, never uploaded)
    if (layerId === 'lyr-private-sight' && window.gfNavSight) return window.gfNavSight.popupHtml(p, ll);
    // 0b. QLD approved mobile speed camera / camera trailer candidate zones (20261227a)
    if (layerId === 'lyr-seq-cameras') return camPopupHtml(p, ll);

    // 1. Rock Climbing crags (GEO-65)
    if (layerId === 'lyr-seq-climbing') {
      var styles = parseJsonProp(p.styles) || [];
      var isProt = p.is_protected_area === true || p.is_protected_area === 'true';
      var isClosed = p.closure_status === 'closed';
      var statusBadge = isClosed
        ? '<span class="nav-badge nav-badge-red">CLOSED (QPWS Alert)</span>'
        : p.closure_status === 'open'
          ? '<span class="nav-badge nav-badge-blue">No Active Park Alerts</span>'
          : '<span class="nav-badge nav-badge-slate">Check Park Alerts</span>';
      var gradeBadge = '<span class="nav-badge" style="background:' + esc(p.difficulty_color || '#64748b') + '">' + esc(p.difficulty_label || 'Ungraded') + '</span>';
      var tenureHtml = isProt
        ? '<div class="gf-tenure-banner" style="margin:5px 0"><b>' + esc(p.tenure_verbatim || 'Protected Area') + (p.tenure_name ? ' · ' + esc(p.tenure_name) : '') + '</b><br>Observe and identify only, specimen removal prohibited.</div>'
        : '<div class="nav-small" style="margin:3px 0">Tenure: <b>' + esc(p.tenure_verbatim || 'Tenure unverified — check land access') + '</b></div>';
      return '<b>🪨 ' + esc(p.name || 'Climbing Crag') + '</b>' +
        '<div class="nav-small">' + esc((p.region || '') + (p.lga ? ' · ' + p.lga : '')) + '</div>' +
        '<div style="margin:4px 0">' + gradeBadge + ' ' + statusBadge + '</div>' +
        '<div class="nav-small">Ewbank grades: <b>Ungraded</b> (0 open-licence grades in OSM)' + (styles.length ? ' · Styles: ' + esc(styles.join(', ')) : '') + '</div>' +
        (isClosed && p.closure_detail ? '<div class="nav-alert-closed"><b>' + esc(p.closure_detail) + '</b></div>' : '') +
        (p.access_notice ? '<div class="nav-alert-warn">' + esc(p.access_notice) + '</div>' : '') +
        tenureHtml +
        '<div class="nav-small">' +
        (p.official_url ? '<a href="' + esc(p.official_url) + '" target="_blank" rel="noopener">Official page ↗</a> · ' : '') +
        (p.park_alerts_url ? '<a href="' + esc(p.park_alerts_url) + '" target="_blank" rel="noopener">QPWS Alerts ↗</a> · ' : '') +
        '<a href="https://www.thecrag.com/" target="_blank" rel="noopener">TheCrag (link only) ↗</a></div>' +
        coords + popSrc(p.source || SRCX.climb.source, p.licence || SRCX.climb.licence, p.data_as_of || asOfFor(layerId), p.official_url);
    }

    // 20261228f: Road Cycling cycleways / shared paths and OSM MTB trails
    if (layerId === 'lyr-ride-road' || layerId === 'lyr-ride-road-casing' || layerId === 'lyr-ride-mtb') return ridePopupHtml(layerId, p, ll);

    // 2. Graded & ungraded track sections (GEO-65)
    if (layerId === 'gf-trails-graded' || layerId === 'gf-trails-base') {
      var T = (window.gfTrails && window.gfTrails.TYPES) || {};
      var C = (window.gfTrails && window.gfTrails.COLORS) || ['#2f9e44', '#f59f00', '#e8590c', '#c92a2a'];
      var tInfo = T[p.t] || { name: 'Track' };
      var isGraded = layerId === 'gf-trails-graded' && p.g != null && Number(p.g) >= 0;
      var gCol = isGraded ? (C[Number(p.g)] || '#64748b') : '#64748b';
      var gLbl = isGraded ? (p.gl || 'Graded') : 'Ungraded (zoom 11+ for on-device DEM grading)';
      var basis = [];
      if (p.slope != null) basis.push('Steepest pitch ≈ ' + esc(p.slope) + '% (on-device 30 m DEM)');
      if (p.surface) basis.push('Surface: ' + esc(p.surface));
      if (p.tracktype) basis.push('Track class: ' + esc(p.tracktype));
      return '<b>' + esc(p.name || 'Unnamed track') + '</b>' +
        '<div class="nav-small">' + esc(tInfo.name) + '</div>' +
        '<div style="margin:4px 0"><span class="nav-badge" style="background:' + gCol + '">' + esc(gLbl) + '</span></div>' +
        (basis.length ? '<div class="nav-small">' + basis.join(' · ') + '</div>' : '') +
        (Number(p.r) === 1 ? '<div class="nav-alert-closed">Access restricted: no public ' + (p.t === 'walk' ? 'foot' : 'vehicle') + ' access recorded.</div>' : '') +
        (Number(p.park) === 1 ? '<div class="gf-tenure-banner" style="margin:5px 0">Inside a protected area: observe and identify only, specimen removal prohibited. Check QPWS park alerts &amp; permits.</div>' : '') +
        (activeModes.bike && (Number(p.rb) === 1 || p.t === 'bike' || (p.rb == null && window.gfTrails && gfTrails.isMoto && gfTrails.isMoto(p))) ? trailBikeNote(p) : '') +
        (activeModes.mtb && (Number(p.rm) === 1 || (p.rm == null && window.gfTrails && gfTrails.isMtb && gfTrails.isMtb(p))) ? mtbNote(p) : '') +
        coords + popSrc((p.src || 'QPWS / QLD Roads & Tracks / OSM') + ' + AWS Terrarium DEM', 'CC BY 4.0 / ODbL 1.0', trailAsOf(p));
    }

    // 3. Park camping status polygons (GEO-66 — amber invariant!)
    if (layerId === 'lyr-seq-park-camping-fill') {
      var names = parseJsonProp(p.designated_site_names) || [];
      var unlocList = findUnlocatedForPark(p);
      var unlocCount = Number(p.unlocated_site_count || 0);
      var listHtml = '';
      if (names.length) {
        listHtml += '<div class="nav-small" style="margin-top:4px"><b>Designated sites (' + names.length + '):</b> ' +
          esc(names.slice(0, 8).join(', ')) + (names.length > 8 ? ' (+' + (names.length - 8) + ' more)' : '') + '</div>';
      }
      if (unlocList.length || unlocCount > 0) {
        listHtml += '<div class="nav-alert-warn"><b>Unlocated official QPWS camping areas (' + (unlocList.length || unlocCount) + '):</b> Coordinates not published (not plotted as fake points).';
        if (unlocList.length) {
          listHtml += '<ul class="nav-pop-list">' + unlocList.slice(0, 6).map(function (u) {
            return '<li>' + (u.qpws_url ? '<a href="' + esc(u.qpws_url) + '" target="_blank" rel="noopener">' + esc(u.name) + ' ↗</a>' : esc(u.name)) + '</li>';
          }).join('') + '</ul>';
        }
        listHtml += '</div>';
      }
      return '<b>🏕️ ' + esc(p.name || 'Protected Area') + '</b>' +
        '<div class="gf-tenure-banner" style="margin:5px 0"><b>' + esc(p.tenure_verbatim || 'Protected Area') + '</b><br>Observe and identify only, specimen removal prohibited.</div>' +
        '<div><span class="nav-badge ' + campBadgeClass(p.camping_status) + '">' + esc(p.status_badge || 'Check QPWS') + '</span>' +
        (p.confidence ? ' <span class="nav-small">(' + esc(p.confidence) + ' confidence)</span>' : '') + '</div>' +
        (p.status_basis ? '<div class="nav-small" style="margin-top:3px">' + esc(String(p.status_basis).slice(0, 220)) + '</div>' : '') +
        listHtml +
        '<div class="nav-small" style="margin-top:4px">' +
        (p.qpws_camping_url ? '<a href="' + esc(p.qpws_camping_url) + '" target="_blank" rel="noopener">QPWS Camping ↗</a> · ' : (p.qpws_park_url ? '<a href="' + esc(p.qpws_park_url) + '" target="_blank" rel="noopener">QPWS Park ↗</a> · ' : '')) +
        '<a href="https://parks.qld.gov.au/camping/bookings" target="_blank" rel="noopener">QPWS Permits ↗</a> · ' +
        '<a href="https://parks.qld.gov.au/park-alerts" target="_blank" rel="noopener">Park Alerts ↗</a></div>' +
        coords + popSrc(p.source || SRCX.camp.source, p.licence || 'CC BY 4.0', p.data_as_of || asOfFor(layerId), p.qpws_camping_url || p.qpws_park_url);
    }

    // 4. Designated camping areas (142 points, GEO-66)
    if (layerId === 'lyr-seq-camp-sites') {
      var fac = parseJsonProp(p.facilities) || [];
      var acc = parseJsonProp(p.access_qpws) || [];
      var srcArr = parseJsonProp(p.source);
      var licArr = parseJsonProp(p.licence);
      var inside = p.inside_protected_polygon === true || p.inside_protected_polygon === 'true';
      return '<b>⛺ ' + esc(p.name || 'Designated Camping Area') + '</b>' +
        (p.park_name ? '<div class="nav-small">' + esc(p.park_name) + (p.lga ? ' · ' + esc(p.lga) : '') + '</div>' : '') +
        (inside ? '<div class="gf-tenure-banner" style="margin:5px 0"><b>' + esc(p.tenure_verbatim || 'Protected Area') + '</b> — Observe and identify only, specimen removal prohibited.</div>' : '') +
        '<div style="margin:4px 0"><span class="nav-badge ' + (p.bush_remote ? 'nav-badge-blue' : 'nav-badge-purple') + '">' + esc(String(p.camping_style || 'designated').replace(/_/g, ' ')) + '</span>' +
        (p.confidence ? ' <span class="nav-small">(' + esc(p.confidence) + ')</span>' : '') + '</div>' +
        (acc.length ? '<div class="nav-small"><b>Access:</b> ' + esc(acc.join(', ')) + '</div>' : '') +
        (fac.length ? '<div class="nav-small"><b>Facilities:</b> ' + esc(fac.slice(0, 6).join(', ')) + '</div>' : '') +
        (p.permit_note ? '<div class="nav-alert-warn">' + esc(p.permit_note) + '</div>' : '') +
        '<div class="nav-small">' +
        (p.booking_url ? '<a href="' + esc(p.booking_url) + '" target="_blank" rel="noopener">Book QPWS Permit ↗</a> · ' : '') +
        (p.official_url ? '<a href="' + esc(p.official_url) + '" target="_blank" rel="noopener">QPWS Page ↗</a> · ' : '') +
        '<a href="https://parks.qld.gov.au/park-alerts" target="_blank" rel="noopener">Park Alerts ↗</a></div>' +
        coords + popSrc(Array.isArray(srcArr) ? srcArr.join('; ') : (p.source || SRCX.camp.source), Array.isArray(licArr) ? licArr.join(', ') : (p.licence || 'CC BY 4.0'), p.data_as_of || asOfFor(layerId), p.official_url);
    }

    // 5. Public day-use & picnic areas (561 points, GEO-66)
    if (layerId === 'lyr-seq-day-use') {
      var kindLbl = p.kind === 'qpws_day_use' ? 'QPWS Day-Use Area' : p.kind === 'council_park_with_bbq' ? 'Council Park with BBQ' : 'Public Picnic Site';
      var fac2 = parseJsonProp(p.facilities) || [];
      return '<b>🧺 ' + esc(p.name || kindLbl) + '</b>' +
        '<div style="margin:3px 0"><span class="nav-badge nav-badge-teal">' + esc(kindLbl) + '</span></div>' +
        (p.park_name || p.lga ? '<div class="nav-small">' + esc([p.park_name, p.lga].filter(Boolean).join(' · ')) + '</div>' : '') +
        (p.tenure_verbatim ? '<div class="gf-tenure-banner" style="margin:4px 0"><b>' + esc(p.tenure_verbatim) + '</b> — Observe and identify only, specimen removal prohibited.</div>' : '') +
        (fac2.length ? '<div class="nav-small"><b>Facilities:</b> ' + esc(fac2.join(', ')) + '</div>' : '') +
        '<div class="nav-small">Camping: <b>Not stated</b> (day-use site; check local signage).</div>' +
        coords + popSrc(p.source || SRCX.camp.source, p.licence || 'CC BY 4.0 / ODbL 1.0', p.data_as_of || asOfFor(layerId));
    }

    // 6. Free gov/council camps (22) & Roadside rest areas (84, distinct!) (GEO-66)
    if (layerId === 'lyr-seq-free-camps' || layerId === 'lyr-seq-rest-areas') {
      var isRest = layerId === 'lyr-seq-rest-areas' || p.kind === 'roadside_rest_area';
      var fac3 = parseJsonProp(p.facilities) || [];
      return '<b>' + (isRest ? '🅿️ ' : '🏕️ ') + esc(p.name || (isRest ? 'Roadside Rest Area' : 'Free Gov / Council Camp')) + '</b>' +
        '<div style="margin:3px 0"><span class="nav-badge ' + (isRest ? 'nav-badge-slate' : 'nav-badge-blue') + '">' +
        (isRest ? 'Roadside Rest Area (Overnight NOT Stated)' : 'Free Public / Council Camp') + '</span></div>' +
        (p.operator || p.lga ? '<div class="nav-small">' + esc([p.operator, p.lga].filter(Boolean).join(' · ')) + '</div>' : '') +
        (isRest
          ? '<div class="nav-alert-warn">' + esc(p.overnight_rule || 'Overnight permission is NOT explicitly stated. Rest areas are primarily for fatigue breaks — check roadside signage.') + '</div>'
          : '<div class="nav-small"><b>Fee:</b> ' + esc(p.fee || 'Free (OSM fee=no)') + ' · <b>Max stay:</b> ' + esc(p.max_stay || 'Not stated — check signage') + '</div>') +
        (fac3.length ? '<div class="nav-small"><b>Facilities:</b> ' + esc(fac3.join(', ')) + '</div>' : '') +
        coords + popSrc(p.source || 'OpenStreetMap', p.licence || 'ODbL 1.0, © OpenStreetMap contributors', p.data_as_of || asOfFor(layerId));
    }

    // 7. SIPS Stocked Dams & Weirs (21 total: 17 SEQ + 4 MD; Woodford Weir Point) (GEO-67)
    if (layerId === 'lyr-seq-fish-sips-fill' || layerId === 'lyr-seq-fish-sips-pt') {
      var sp = parseJsonProp(p.stocked_species) || [];
      var mrc = p.mary_river_cod_stocked === true || p.mary_river_cod_stocked === 'true';
      return '<b>🎣 ' + esc(p.name || 'SIPS Stocked Dam') + '</b>' +
        '<div class="nav-small">' + esc([p.sips_scope, p.lga].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="nav-alert-warn"><b>SIPS Permit Required:</b> ' + esc(p.permit_note || 'Stocked Impoundment Permit required to fish with a line.') +
        (p.sips_url ? ' <a href="' + esc(p.sips_url) + '" target="_blank" rel="noopener">Official SIPS info ↗</a>' : '') + '</div>' +
        (sp.length ? '<div class="nav-small"><b>Stocked species:</b> ' + esc(sp.join(', ')) + '</div>' : '') +
        (p.stocking_records_2009_2025 ? '<div class="nav-small"><b>2009–2025 stocking records:</b> ' + esc(p.stocking_records_2009_2025) + (p.stocking_latest_year ? ' (latest ' + esc(p.stocking_latest_year) + ')' : '') + '</div>' : '') +
        (mrc ? '<div class="nav-alert-closed"><b>Mary River Cod Notice:</b> ' + esc(p.mary_river_cod_note || 'Mary River cod is no-take — release immediately; check Qld Fishing 2.0.') + '</div>' : '') +
        (p.geometry_note ? '<div class="nav-small">' + esc(p.geometry_note) + '</div>' : '') +
        coords + popSrc(p.attribution || SRCX.fish.source, p.licence || 'CC BY 4.0', asOfFor(layerId), p.sips_url);
    }

    // 8. DAF QLD Fishing Closures & Regulated Waters (29) (GEO-67)
    if (layerId === 'lyr-seq-fish-closures') {
      return '<b>🚫 ' + esc((p.closure_id ? p.closure_id + ' · ' : '') + (p.name || 'DAF QLD Regulated Waters')) + '</b>' +
        '<div style="margin:3px 0"><span class="nav-badge nav-badge-red">' + esc(p.period || 'Closure / Regulated Waters') + '</span></div>' +
        (p.regulated_waters_description_verbatim ? '<div class="nav-small"><b>Regulated waters:</b> ' + esc(p.regulated_waters_description_verbatim) + '</div>' : '') +
        (p.rule_text_verbatim ? '<div class="nav-alert-closed"><b>Rule (verbatim):</b> ' + esc(p.rule_text_verbatim) + '</div>' : '') +
        '<div class="nav-alert-warn">' + esc(p.disclaimer || 'Approximate geometry traced from Fisheries Declaration 2019 — not a legal boundary. Check Qld Fishing 2.0 before fishing.') + '</div>' +
        '<div class="nav-small">' +
        (p.legal_rules_url ? '<a href="' + esc(p.legal_rules_url) + '" target="_blank" rel="noopener">Qld Fishing 2.0 ↗</a> · ' : '') +
        (p.declaration_url ? '<a href="' + esc(p.declaration_url) + '" target="_blank" rel="noopener">Fisheries Declaration 2019 ↗</a>' : '') + '</div>' +
        coords + popSrc(p.attribution || SRCX.fish.source, p.licence || 'CC BY 4.0 / ODbL 1.0', asOfFor(layerId), p.declaration_url);
    }

    // 9. WildNet Fish Species Grid (734 cells) (GEO-67)
    if (layerId === 'lyr-seq-fish-species-fill') {
      var nat = parseJsonProp(p.native_targets_species) || [];
      var nox = parseJsonProp(p.noxious_pest_fish_species) || [];
      var prot = parseJsonProp(p.protected_no_take_species) || [];
      return '<b>🐟 WildNet Fish Records · Cell ' + esc(p.cell_id || '') + '</b>' +
        '<div class="nav-small">' + esc((p.lga || 'SEQ') + ' · ' + (p.records_total || 0) + ' records · Confidence: ' + (p.confidence || 'LOW')) + '</div>' +
        (nat.length ? '<div class="nav-small" style="margin-top:4px"><b>Native targets:</b> ' + esc(nat.join(', ')) + '</div>' : '') +
        (prot.length ? '<div class="nav-alert-closed"><b>Protected No-Take (' + esc(prot.join(', ')) + '):</b> Never target; release immediately.</div>' : '') +
        (nox.length ? '<div class="nav-alert-warn"><b>Restricted Noxious Pests (' + esc(nox.join(', ')) + '):</b> Must NOT be returned to water or used as bait.</div>' : '') +
        '<div class="nav-small">Recorded presence is not a catch guarantee; blank cells = unknown, not no fish.</div>' +
        coords + popSrc(p.attribution || SRCX.fish.source, p.licence || 'CC BY 4.0', asOfFor(layerId));
    }

    // 10. Boat Ramps & Fishing Access (523 OSM points) (GEO-67)
    if (layerId === 'lyr-seq-fish-access') {
      var kindF = String(p.kind || 'access').replace(/_/g, ' ');
      var pub = p.public_access === 'no' ? 'Private / No public access' : p.public_access === 'restricted' ? 'Restricted / permit' : 'Public / unspecified';
      return '<b>🚤 ' + esc(p.name || kindF) + '</b>' +
        '<div style="margin:3px 0"><span class="nav-badge ' + (p.public_access === 'no' ? 'nav-badge-slate' : 'nav-badge-teal') + '">' + esc(kindF) + '</span> <span class="nav-small">' + esc(pub) + '</span></div>' +
        (p.lga || p.drainage_basin ? '<div class="nav-small">' + esc([p.lga, p.drainage_basin].filter(Boolean).join(' · ')) + '</div>' : '') +
        (p.surface || p.fee || p.operator ? '<div class="nav-small">' + esc([p.surface ? 'Surface: ' + p.surface : '', p.fee ? 'Fee: ' + p.fee : '', p.operator ? 'Operator: ' + p.operator : ''].filter(Boolean).join(' · ')) + '</div>' : '') +
        coords + popSrc(p.attribution || 'OpenStreetMap contributors', p.licence || 'ODbL 1.0', asOfFor(layerId), p.osm_url);
    }

    // 11. Fish Habitat Areas — coastal/estuarine (28) (GEO-67)
    if (layerId === 'lyr-seq-fish-fha-fill') {
      return '<b>🌊 Fish Habitat Area: ' + esc(p.name || '') + '</b>' +
        '<div style="margin:3px 0"><span class="nav-badge nav-badge-teal">Coastal / Estuarine (Marine)</span></div>' +
        (p.locality || p.plan_num ? '<div class="nav-small">' + esc([p.locality, p.plan_num, p.management ? 'Management ' + p.management : ''].filter(Boolean).join(' · ')) + '</div>' : '') +
        '<div class="nav-small">' + esc(p.note || 'Fishing is allowed in FHAs, but works and habitat disturbance are restricted.') + '</div>' +
        (p.plan_url ? '<div class="nav-small"><a href="' + esc(p.plan_url) + '" target="_blank" rel="noopener">Official FHA Plan PDF ↗</a></div>' : '') +
        coords + popSrc(p.attribution || SRCX.fish.source, p.licence || 'CC BY 4.0', asOfFor(layerId), p.plan_url);
    }

    // 20261228a: statewide Queensland tiles (same colour keys and popups as the SEQ layers, statewide sources)
    if (layerId && layerId.indexOf('lyr-qld-') === 0 && window.gfQldTiles) {
      if (layerId === 'lyr-qld-undisc') return uwhPopupHtml(p, coords);
      if (layerId === 'lyr-qld-water') {
        var qg = p.k === 'cave' ? null : (WH_MAPPED_KIND[p.k] || '');
        return '<b>' + esc(p.name || 'Outdoor POI') + '</b>' +
          (qg ? '<div style="margin:3px 0"><span class="nav-badge" style="background:' + WH_MAPPED_COLOURS[qg] + '">' + esc(WH_MAPPED_LABEL[qg]) + '</span></div>' : (p.k === 'cave' ? '<div style="margin:3px 0"><span class="nav-badge" style="background:#7a4f2a">Cave (mapped name or entrance)</span></div><div class="nav-small">Caves can be unstable, flood fast and shelter bats: do not enter without the right gear and the land manager’s OK.</div>' : '')) +
          (p.k ? '<div>' + esc(String(p.k).replace(/_/g, ' ')) + (p.toilets ? ' · toilets: ' + esc(p.toilets) : '') + (p.drinking_water ? ' · water: ' + esc(p.drinking_water) : '') + '</div>' : '') +
          (p.lga ? '<div class="nav-small">' + esc(p.lga) + '</div>' : '') + '<div class="nav-small">Source: ' + esc(p.src || '') + ' (' + esc(p.licence || '') + ')</div>' +
          coords + window.gfQldTiles.popSrcFor('water', p.osm ? 'https://www.openstreetmap.org/' + p.osm : 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Location/QldPlaceNames/MapServer/0');
      }
      if (layerId === 'lyr-qld-fuel') {
        return '<b>' + esc(p.name || p.brand || 'Fuel Station') + '</b>' +
          (p.diesel || p.hours ? '<div>' + (p.diesel ? 'Diesel: ' + esc(p.diesel) : '') + (p.hours ? ' · ' + esc(p.hours) : '') + '</div>' : '') +
          '<div class="nav-small">Live bowser prices are not shown: the QLD Fuel Price Reporting feed needs a registered publisher token.</div>' +
          coords + window.gfQldTiles.popSrcFor('fuel', 'https://www.openstreetmap.org/copyright');
      }
      var qh = window.gfQldTiles.popupHtml(layerId, p, ll);
      if (qh && (layerId === 'lyr-qld-walks' || layerId === 'lyr-qld-walks-lbl' || layerId === 'lyr-qld-fire' || layerId === 'lyr-qld-fire-lbl')) {
        var tk = String(p.t || ''), isFire = layerId.indexOf('lyr-qld-fire') === 0;
        if (activeModes.bike && (isFire || p.k === 'tb' || (',' + tk + ',').indexOf(',tb,') >= 0)) qh += trailBikeNote({ qtb: p.k === 'tb' || (',' + tk + ',').indexOf(',tb,') >= 0 ? 'Yes (QPWS trail bike trail)' : '' });
        if (activeModes.mtb && (isFire || p.k === 'mtb' || p.k === 'nvt' || p.k === 'shared' || (',' + tk + ',').indexOf(',mtb,') >= 0)) qh += mtbNote({});
      }
      if (qh) return qh;
    }
    // Existing SEQ & NSW POIs
    if (layerId === 'lyr-seq-undisc') {
      return uwhPopupHtml(p, coords);
    }
    if (layerId === 'lyr-seq-waterholes') {
      var whg = WH_MAPPED_KIND[p.k] || '';
      return '<b>' + esc(p.name || 'Outdoor POI') + '</b>' +
        (whg ? '<div style="margin:3px 0"><span class="nav-badge" style="background:' + WH_MAPPED_COLOURS[whg] + '">' + esc(WH_MAPPED_LABEL[whg]) + '</span></div>' : '') +
        (p.k ? '<div>' + esc(String(p.k).replace(/_/g, ' ')) + (p.toilets ? ' · toilets: ' + esc(p.toilets) : '') + (p.drinking_water ? ' · water: ' + esc(p.drinking_water) : '') + '</div>' : '') +
        coords + popSrc(SRCX.water.source, SRCX.water.licence, asOfFor(layerId) || SRCX.water.asOf);
    }
    if (layerId === 'lyr-seq-access') {
      return '<b>' + esc(p.name || 'Trailhead / Access Point') + '</b>' +
        (p.kind ? '<div>' + esc(String(p.kind).replace(/_/g, ' ')) + '</div>' : '') +
        coords + popSrc(SRCX.water.source, SRCX.water.licence, asOfFor(layerId) || SRCX.water.asOf);
    }
    if (layerId === 'lyr-seq-fuel') {
      return '<b>' + esc(p.name || p.brand || 'Fuel Station') + '</b>' +
        (p.diesel || p.hours ? '<div>' + (p.diesel ? 'Diesel: ' + esc(p.diesel) : '') + (p.hours ? ' · ' + esc(p.hours) : '') + '</div>' : '') +
        '<div class="nav-small">Live bowser prices are not shown: the QLD Fuel Price Reporting feed needs a registered publisher token.</div>' +
        coords + popSrc('OpenStreetMap contributors (amenity=fuel)', 'ODbL 1.0', asOfFor(layerId) || SRCX.fuel.asOf);
    }
    return '<b>' + esc(p.name || p.title || 'Point of Interest') + '</b>' +
      (p.category || p.type ? '<div>' + esc(p.category || p.type) + '</div>' : '') +
      coords + popSrc(SOURCES[2].source, SOURCES[2].licence, SOURCES[2].asOf);
  }

  function activeVisible(list) {
    return list.filter(function (id) {
      try { return map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none'; } catch (_) { return false; }
    });
  }

  function inspectPoiAt(point) {
    if (state.tapStage) return false; // route-tap mode keeps priority
    var x = point.x, y = point.y;
    var best = null;

    // 1. Points first (22 px touch hit-slop, nearest centre)
    var ptLyrs = activeVisible(POINT_LAYERS);
    if (ptLyrs.length) {
      var ptFeats = [];
      try { ptFeats = map.queryRenderedFeatures([[x - 22, y - 22], [x + 22, y + 22]], { layers: ptLyrs }); } catch (_) {}
      if (ptFeats.length) {
        var bd = Infinity;
        ptFeats.forEach(function (f) {
          try {
            if (f.geometry && f.geometry.type === 'Point') {
              var sp = map.project(f.geometry.coordinates);
              var d = Math.hypot(sp.x - x, sp.y - y);
              if (d < bd) { bd = d; best = f; }
            }
          } catch (_) {}
        });
        if (!best) best = ptFeats[0];
      }
    }

    // 2. Lines second (14 px slop: DAF closures, graded/ungraded tracks)
    if (!best) {
      var lnLyrs = activeVisible(LINE_LAYERS);
      if (lnLyrs.length) {
        var lnFeats = [];
        try { lnFeats = map.queryRenderedFeatures([[x - 14, y - 14], [x + 14, y + 14]], { layers: lnLyrs }); } catch (_) {}
        if (lnFeats.length) best = lnFeats[0];
      }
    }

    // 3. Polygons third (exact point: SIPS dams, FHAs, fish species grid, park camping status)
    if (!best) {
      var pyLyrs = activeVisible(POLY_LAYERS);
      if (pyLyrs.length) {
        var pyFeats = [];
        try { pyFeats = map.queryRenderedFeatures([x, y], { layers: pyLyrs }); } catch (_) {}
        if (pyFeats.length) best = pyFeats[0];
      }
    }

    if (!best) {
      if (poiPopup) { try { poiPopup.remove(); } catch (_) {} poiPopup = null; }
      return false;
    }

    var ll = poiLatLon(best, map.unproject([x, y]));
    if (poiPopup) { try { poiPopup.remove(); } catch (_) {} }
    // 20261227a: undiscovered candidate popups open scrolled to the top (no auto-focus jump to a link further down) and scroll
    // inside their own body (an inner scroller avoids a grey compositing band below an overflowing popup on phones)
    var isUwh = !!(best.layer && (best.layer.id === 'lyr-seq-undisc' || best.layer.id === 'lyr-qld-undisc'));
    poiPopup = new maplibregl.Popup({ maxWidth: '300px', closeOnClick: false, focusAfterOpen: !isUwh, className: isUwh ? 'nav-uwh-popup' : '' })
      .setLngLat([ll.lng, ll.lat])
      .setHTML(poiHtml(best.layer && best.layer.id, best.properties || {}, ll) + (window.gfPhotos && !isUwh ? gfPhotos.navSlot(best.layer && best.layer.id, best.properties || {}, ll) : '') + dirBtn(ll, best.properties || {})).addTo(map);
    if (window.gfPhotos) { try { gfPhotos.hydrate(poiPopup.getElement()); } catch (_) {} } /* 20261228f: open-licensed landmark photo */
    poiShownAt = window.__navPoiAt = performance.now();
    window.__navLastPoi = { layer: best.layer && best.layer.id, name: (best.properties || {}).name || (best.properties || {}).cell_id || null };
    return true;
  }

  /* 20261227b: every map popup offers Google-Maps-style Directions (navgo.js picks it up) */
  function dirBtn(ll, p) {
    var lbl = String(p.name || p.road || p.cell_id || 'Selected place').slice(0, 80);
    return '<div class="nav-dir-wrap"><button type="button" class="nav-btn nav-dir-btn" data-nav-dir="1" data-lon="' + Number(ll.lng).toFixed(6) + '" data-lat="' + Number(ll.lat).toFixed(6) + '" data-label="' + R.esc(lbl) + '">🧭 Directions</button></div>';
  }
  function bindPoiInspect() {
    var canvas = map.getCanvas();
    map.on('click', function (e) {
      if (state.tapStage) return;
      if (performance.now() - poiShownAt < 700) return; // already opened by press-and-hold
      if (performance.now() < (window.__navEatClickUntil || 0)) return; // a long-press just dropped a destination pin
      inspectPoiAt(e.point);
    });
    var holdTimer = 0, sx = 0, sy = 0, active = false, holdT0 = 0;
    function cancelHold() { if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; } active = false; }
    /* 20270102a: a busy main thread (tile decode, grading) runs queued input before the 200 ms timer, so touchend used to cancel a
       hold that had really lasted >= 200 ms. Hold length is now measured from the events' own timestamps and honoured on release. */
    function endHold(ev) {
      var due = active && holdTimer && ev && (ev.timeStamp - holdT0) >= 200;
      cancelHold();
      if (due) inspectPoiAt({ x: sx, y: sy });
    }
    function ptFrom(ev) {
      var rect = canvas.getBoundingClientRect();
      var t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]) || ev;
      return { x: t.clientX - rect.left, y: t.clientY - rect.top };
    }
    function startHold(ev) {
      if (ev.touches && ev.touches.length > 1) { cancelHold(); return; }
      var p = ptFrom(ev);
      sx = p.x; sy = p.y; active = true; holdT0 = ev.timeStamp || performance.now();
      if (holdTimer) clearTimeout(holdTimer);
      holdTimer = setTimeout(function () {
        holdTimer = 0;
        if (!active) return;
        active = false;
        inspectPoiAt({ x: sx, y: sy });
      }, 200);
    }
    function moveHold(ev) {
      if (!active) return;
      var p = ptFrom(ev);
      if (Math.hypot(p.x - sx, p.y - sy) > 10) cancelHold();
    }
    canvas.addEventListener('touchstart', startHold, { passive: true });
    canvas.addEventListener('touchmove', moveHold, { passive: true });
    canvas.addEventListener('touchend', endHold, { passive: true });
    canvas.addEventListener('touchcancel', cancelHold, { passive: true });
    canvas.addEventListener('mousedown', function (ev) { if (ev.button === 0) startHold(ev); });
    canvas.addEventListener('mousemove', moveHold);
    canvas.addEventListener('mouseup', endHold);
    canvas.addEventListener('mouseleave', cancelHold);
  }
  bindPoiInspect();

  map.on('click', function (e) {
    if (!state.tapStage || state.tapStage === 'gostart') return;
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
      state.tapStage = null;
      setTimeout(function () { map.doubleClickZoom.enable(); }, 400);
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
  function setDrawerOpen(open) {
    drawer.classList.toggle('collapsed', !open);
    document.body.classList.toggle('nav-drawer-open', !!open);
    toggleBtn.classList.toggle('active', open);
    toggleBtn.setAttribute('aria-expanded', String(open));
    if (open) placeDrawerBelowTopbar();
  }
  // 20261227a: keep the drawer below the (possibly wrapped) top bar so Menu is never covered
  var topbar = document.getElementById('nav-topbar');
  function placeDrawerBelowTopbar() {
    if (!topbar) return;
    var bottom = topbar.getBoundingClientRect().bottom;
    topbar.querySelectorAll('*').forEach(function (el) { bottom = Math.max(bottom, el.getBoundingClientRect().bottom); });
    drawer.style.setProperty('--nav-drawer-top', Math.round(bottom + 8) + 'px');
  }
  toggleBtn.addEventListener('click', function () {
    setDrawerOpen(drawer.classList.contains('collapsed'));
  });
  var drawerClose = document.getElementById('nav-drawer-close');
  if (drawerClose) drawerClose.addEventListener('click', function () { setDrawerOpen(false); });
  var placeRaf = 0; /* 20261229b: the Android soft keyboard fires a burst of resize events: lay out once per frame */
  window.addEventListener('resize', function () { if (placeRaf) return; placeRaf = requestAnimationFrame(function () { placeRaf = 0; placeDrawerBelowTopbar(); }); });
  window.addEventListener('gf-offline-change', placeDrawerBelowTopbar);
  placeDrawerBelowTopbar();
  // 20261227a: on phones the options drawer starts collapsed so the map and top bar are clear
  // 20270102a P1-3: nav.html now ships the drawer collapsed (it can never cover Where to? / Go while scripts load on a weak signal);
  // wider screens open it here. navboot.js handled Menu / × until now.
  window.__navDrawerReady = true;
  setDrawerOpen(!drawer.classList.contains('collapsed') || (window.innerWidth > 640 && !drawer.classList.contains('nav-user-closed')));

  function setCheckboxLayer(group, on) {
    var chk = document.querySelector('#nav-drawer input[data-layer="' + group + '"]');
    if (chk) chk.checked = on;
    setLayerGroup(group, on);
  }

  document.getElementById('nav-grading-chk').addEventListener('change', function (e) {
    setGrading(e.target.checked);
  });

  document.getElementById('nav-camp-filter').addEventListener('change', function (e) {
    state.campFilter = e.target.value;
    var filt = state.campFilter === 'all' ? null : ['==', ['get', 'camping_status'], state.campFilter];
    ['lyr-seq-park-camping-fill', 'lyr-seq-park-camping-line'].forEach(function (lid) {
      if (map.getLayer(lid)) map.setFilter(lid, filt);
    });
  });

  /* 20261227b H7: true multi-select activity modes. Each mode owns the layers it switched on; turning a mode off hides only
     the layers no other active mode needs, and a box the user ticks or unticks by hand is theirs (modes leave it alone). */
  /* ==== 20261228f: three riding modes — MTB / Bush Push Bike (mtb), Trail Bike / Dirt Bike (bike, legacy key), Road Cycling (roadbike) ====
     Statewide QPWS walks + fire trails are filtered per active riding mode; paved cycleways and OSM mtb:scale trails come from
     data/nav-qld/ride (viewport 1-degree tiles, OpenStreetMap ODbL, nav.html only). Filters are recomputed from the active set on
     every change, so turning any combination off leaves no stale riding lines behind. */
  var RIDE_BASE = 'data/nav-qld/ride/';
  var rideIdx = null, rideIdxP = null, rideLoaded = {}, ridePending = {}, rideGen = 0, rideTimer = null;
  var MTB_FIRE_NO = ['closed', 'private', 'restricted', 'emerg'];
  var MOTO_FIRE_NO = ['closed', 'private', 'restricted', 'emerg', 'mgmt', 'mgmt_named'];
  function rideModes() { return { mtb: !!activeModes.mtb, moto: !!activeModes.bike, road: !!activeModes.roadbike, walk: !!activeModes.walk, wd: !!activeModes['4wd'] }; }
  function manualOn(g) { var c = document.querySelector('#nav-drawer input[data-layer="' + g + '"]'); return !!(c && c.checked && !modeOwned[g]); }
  function anyOf(list) { return ['any'].concat(list); }
  function applyRideFilters() {
    if (!map.getStyle || !map.getStyle()) return;
    var m = rideModes();
    var walksManual = manualOn('qld_walks'), fireManual = manualOn('qld_fire');
    // walks layer: union of what each active mode wants
    var wf = null;
    if (!walksManual && (m.mtb || m.moto || m.walk)) {
      if (m.walk) wf = null; // Hike shows the full QPWS recreation set as before
      else {
        var parts = [];
        if (m.mtb) parts.push(['==', ['get', 'k'], 'mtb'], ['==', ['get', 'k'], 'nvt'], ['==', ['get', 'k'], 'shared'], ['>=', ['index-of', ',mtb,', ['concat', ',', ['coalesce', ['get', 't'], ''], ',']], 0]);
        if (m.moto) parts.push(['all', ['any', ['==', ['get', 'k'], 'tb'], ['>=', ['index-of', ',tb,', ['concat', ',', ['coalesce', ['get', 't'], ''], ',']], 0]], ['!=', ['get', 'a'], 'closed']]);
        wf = parts.length ? anyOf(parts) : null;
      }
    }
    ['lyr-qld-walks', 'lyr-qld-walks-lbl'].forEach(function (l) {
      if (!map.getLayer(l)) return;
      var base = l === 'lyr-qld-walks-lbl' ? ['has', 'n'] : null;
      map.setFilter(l, wf ? (base ? ['all', base, wf] : wf) : base);
    });
    // fire trails: bush push bike / dirt bike use off-road fire trails; closed, private and restricted stay hidden unless 4WD or hand-ticked
    var ff = null;
    if (!fireManual && !m.wd && (m.mtb || m.moto)) {
      var ok = [];
      if (m.mtb) ok.push(['!', ['in', ['coalesce', ['get', 'c'], ''], ['literal', MTB_FIRE_NO]]]);
      if (m.moto) ok.push(['!', ['in', ['coalesce', ['get', 'c'], ''], ['literal', MOTO_FIRE_NO]]]);
      ff = anyOf(ok);
    }
    ['lyr-qld-fire', 'lyr-qld-fire-lbl'].forEach(function (l) {
      if (!map.getLayer(l)) return;
      var base = l === 'lyr-qld-fire-lbl' ? ['has', 'n'] : null;
      map.setFilter(l, ff ? (base ? ['all', base, ff] : ff) : base);
    });
    syncRideTiles();
    window.__navRide = { modes: m, walksFilter: wf, fireFilter: ff };
  }
  window.navApplyRideFilters = applyRideFilters;
  function rideWanted() { var m = rideModes(); return { mtb: m.mtb, road: m.road }; }
  function rideLoadIndex() {
    if (rideIdx) return Promise.resolve(rideIdx);
    if (!rideIdxP) rideIdxP = fetch(RIDE_BASE + 'index.json?v=' + V).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) { rideIdx = j; return j; }, function (e) { rideIdxP = null; throw e; });
    return rideIdxP;
  }
  function ensureRideLayers() {
    if (map.getSource('ride-src')) return;
    map.addSource('ride-src', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    var ROAD = ['in', ['get', 'k'], ['literal', ['cycleway', 'shared', 'road_lane', 'road_track']]];
    map.addLayer({ id: 'lyr-ride-road-casing', type: 'line', source: 'ride-src', minzoom: 9, filter: ROAD, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.6, 15, 6], 'line-opacity': 0.85 } });
    map.addLayer({ id: 'lyr-ride-road', type: 'line', source: 'ride-src', minzoom: 9, filter: ROAD, layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'k'], 'cycleway', '#1c4fd6', 'shared', '#1c7ed6', 'road_track', '#1864ab', '#4dabf7'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.3, 15, 3.6],
        'line-dasharray': ['match', ['get', 'k'], 'road_lane', ['literal', [2, 1.4]], ['literal', [1, 0]]] } });
    map.addLayer({ id: 'lyr-ride-mtb', type: 'line', source: 'ride-src', minzoom: 9, filter: ['==', ['get', 'k'], 'mtb'], layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#d9480f', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.6, 15, 4], 'line-dasharray': [1.5, 1] } });
    map.addLayer({ id: 'lyr-ride-road-lbl', type: 'symbol', source: 'ride-src', minzoom: 13, filter: ['all', ROAD, ['has', 'n']], layout: { visibility: 'none', 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-size': 11, 'text-font': ['Open Sans Regular'] },
      paint: { 'text-color': '#1c4fd6', 'text-halo-color': '#fff', 'text-halo-width': 1.4 } });
    LAYER_GROUPS.ride_road = ['lyr-ride-road-casing', 'lyr-ride-road', 'lyr-ride-road-lbl'];
    LAYER_GROUPS.ride_mtb = ['lyr-ride-mtb'];
    ['lyr-ride-road-casing', 'lyr-ride-road', 'lyr-ride-road-lbl', 'lyr-ride-mtb'].forEach(function (l) { LAYER_TO_GROUP[l] = l === 'lyr-ride-mtb' ? 'ride_mtb' : 'ride_road'; });
  }
  function decodeRide(doc) {
    var ox = doc.o[0], oy = doc.o[1], q = doc.qL, P = doc.p;
    return (doc.L || []).map(function (a) {
      var x = a[1], y = a[2], c = [[ox + x / q, oy + y / q]];
      for (var i = 3; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; c.push([ox + x / q, oy + y / q]); }
      return { type: 'Feature', properties: P[a[0]], geometry: { type: 'LineString', coordinates: c } };
    });
  }
  function setRideVis() {
    var w = rideWanted();
    (LAYER_GROUPS.ride_road || []).forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', w.road ? 'visible' : 'none'); });
    (LAYER_GROUPS.ride_mtb || []).forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', w.mtb ? 'visible' : 'none'); });
  }
  function pushRide() {
    var src = map.getSource('ride-src'); if (!src) return;
    var w = rideWanted(), feats = [];
    Object.keys(rideLoaded).forEach(function (k) { rideLoaded[k].forEach(function (f) { var kk = f.properties.k; if ((kk === 'mtb' && w.mtb) || (kk !== 'mtb' && w.road)) feats.push(f); }); });
    src.setData({ type: 'FeatureCollection', features: feats });
    window.__navRideFeatures = feats.length;
  }
  function syncRideTiles() {
    var w = rideWanted();
    if (!w.mtb && !w.road) {
      rideLoaded = {}; rideGen++;
      if (map.getSource('ride-src')) map.getSource('ride-src').setData({ type: 'FeatureCollection', features: [] });
      window.__navRideFeatures = 0;
      setRideVis();
      return;
    }
    rideLoadIndex().then(function (ix) {
      if (!map.getStyle()) return;
      ensureRideLayers(); setRideVis();
      var ww = rideWanted(); if (!ww.mtb && !ww.road) return;
      var b = map.getBounds(), bb = [b.getWest() - 0.1, b.getSouth() - 0.1, b.getEast() + 0.1, b.getNorth() + 0.1];
      var want = Object.keys(ix.tiles).filter(function (k) { var t = ix.tiles[k].bbox; if (t[2] < bb[0] || t[0] > bb[2] || t[3] < bb[1] || t[1] > bb[3]) return false; var c = ix.tiles[k].counts || {}; return (ww.road && (c.cycleway || c.shared || c.road_lane || c.road_track)) || (ww.mtb && c.mtb); });
      if (want.length > 16) want = want.slice(0, 16);
      var keep = {}; want.forEach(function (k) { keep[k] = 1; });
      Object.keys(rideLoaded).forEach(function (k) { if (!keep[k]) delete rideLoaded[k]; });
      var my = ++rideGen;
      var miss = want.filter(function (k) { return !rideLoaded[k]; });
      Promise.all(miss.map(function (k) {
        var p = ridePending[k] || (ridePending[k] = fetch(RIDE_BASE + 'tiles/' + k + '.json?v=' + V).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (d) { delete ridePending[k]; return decodeRide(d); }, function (e) { delete ridePending[k]; throw e; }));
        return p.then(function (f) { if (keep[k]) rideLoaded[k] = f; }, function () {});
      })).then(function () { if (my !== rideGen && !Object.keys(rideLoaded).length) return; pushRide(); setRideVis(); });
      pushRide();
    }).catch(function () {});
  }
  map.on('moveend', function () { var w = rideWanted(); if (w.mtb || w.road) { clearTimeout(rideTimer); rideTimer = setTimeout(syncRideTiles, 150); } });
  var RIDE_KIND = { cycleway: 'Paved cycleway (OpenStreetMap)', shared: 'Shared path — walkers and cyclists (OpenStreetMap)', road_track: 'Road with a separated cycle track (OpenStreetMap)', road_lane: 'Road with a marked cycle lane (OpenStreetMap)', mtb: 'MTB trail — mtb:scale graded (OpenStreetMap)' };
  function ridePopupHtml(layerId, p, ll) {
    p = p || {};
    var h = '<b>' + esc(p.n || (p.k === 'mtb' ? 'Unnamed MTB trail' : 'Unnamed cycleway')) + '</b><div style="margin:3px 0"><span class="nav-badge" style="background:' + (p.k === 'mtb' ? '#d9480f' : '#1c4fd6') + '">' + esc(RIDE_KIND[p.k] || 'Cycling route') + '</span></div>';
    if (p.ms != null && p.ms !== '') h += '<div class="nav-small">MTB difficulty (mtb:scale): ' + esc(p.ms) + ' of 6</div>';
    if (p.sf) h += '<div class="nav-small">Surface: ' + esc(p.sf) + '</div>';
    if (p.k !== 'mtb') h += '<div class="nav-small">Road Cycling layer: paved cycleways, shared paths and signed road cycling routes. Follow road rules and local signs.</div>';
    else h += '<div class="nav-small">Off-road MTB / bush push bike trail. Check local access and trail conditions before riding.</div>';
    var c = ll && ll.lat != null ? '<div class="nav-small">' + Number(ll.lat).toFixed(5) + ', ' + Number(ll.lng).toFixed(5) + '</div>' : '';
    return h + c + popSrc('OpenStreetMap contributors (Geofabrik Queensland extract)', 'ODbL 1.0', (rideIdx && rideIdx.data_as_of) || 'not published by the source', 'https://www.openstreetmap.org/copyright');
  }
  function trailBikeNote(p) {
    var bits = [];
    if (p.qtb) bits.push('QPWS trail bikes: ' + esc(p.qtb));
    if (p.mc) bits.push('OSM motorcycle: ' + esc(p.mc));
    if (p.mv) bits.push('motor vehicle: ' + esc(p.mv));
    return '<div class="nav-small nav-ride-note" data-ride="moto"><b>Trail Bike / Dirt Bike:</b> ride only a road-registered motorbike with a licensed rider, wear an approved helmet, and obey QPWS / forestry signs and closures. ' +
      (bits.length ? bits.join(' · ') + '. ' : 'Motorcycle access is not stated in the source data: confirm with the land manager. ') +
      'Trail bikes are not allowed on national park walking tracks or singletrack unless QPWS signs it as a trail-bike trail.</div>';
  }
  function mtbNote(p) {
    var bits = [];
    if (p.qmtb && !/^unclassified$/i.test(p.qmtb)) bits.push('QPWS MTB grade: ' + esc(p.qmtb));
    if (p.ms !== '' && p.ms != null) bits.push('mtb:scale ' + esc(p.ms));
    if (p.bc) bits.push('OSM bicycle: ' + esc(p.bc));
    return '<div class="nav-small nav-ride-note" data-ride="mtb"><b>MTB / Bush Push Bike:</b> off-road singletrack and bush / fire trails' + (bits.length ? ' · ' + bits.join(' · ') : '') + '. Give way to walkers and horses; check QPWS park alerts.</div>';
  }

  var MODE_LAYERS = { walk: ['qld_walks'], '4wd': ['qld_fire'], bike: ['qld_walks', 'qld_fire'], mtb: ['qld_walks', 'qld_fire'], roadbike: [], camp: ['seq_camp_sites', 'seq_free_camps'], climb: ['seq_climbing'],
    water: ['seq_waterholes', 'seq_undiscovered_waterholes'], fish: ['seq_fish_sips', 'seq_fish_closures', 'seq_fish_access'], fuel: ['seq_fuel'] };
  var TRAIL_MODES = ['walk', '4wd', 'bike', 'mtb'];
  var activeModes = state.activeModes = {}, modeOwned = window.__navModeOwned = {}, gradingByMode = false;
  function modeNeeds(group, except) { return Object.keys(activeModes).some(function (m) { return m !== except && MODE_LAYERS[m] && MODE_LAYERS[m].indexOf(group) >= 0; }); }
  function syncTrailGrading() {
    var t = TRAIL_MODES.filter(function (m) { return activeModes[m]; });
    if (t.length) { gradingByMode = true; setGrading(true, t); }
    else if (gradingByMode) { gradingByMode = false; setGrading(false); }
  }
  function setMode(mode, on) {
    if (!MODE_LAYERS[mode]) return;
    if (on) activeModes[mode] = true; else delete activeModes[mode];
    var b = document.querySelector('.nav-mode-btn[data-mode="' + mode + '"]');
    if (b) { b.classList.toggle('active', !!on); b.setAttribute('aria-pressed', String(!!on)); }
    if (on) state.mode = mode;
    else if (state.mode === mode) { var left = Object.keys(activeModes); state.mode = left.filter(function (m) { return TRAIL_MODES.indexOf(m) >= 0; })[0] || left[0] || 'walk'; }
    if (TRAIL_MODES.indexOf(mode) >= 0) syncTrailGrading();
    MODE_LAYERS[mode].forEach(function (g) {
      var chk = document.querySelector('#nav-drawer input[data-layer="' + g + '"]');
      if (on) { if (chk && !chk.checked) { modeOwned[g] = true; setCheckboxLayer(g, true); guardSeqToggle(chk); } }
      else if (modeOwned[g] && !modeNeeds(g, mode)) { delete modeOwned[g]; setCheckboxLayer(g, false); if (chk) clearRowError(chk); }
    });
    window.__navModes = Object.keys(activeModes);
    applyRideFilters();
    if (on && (MODE_LAYERS[mode].length || mode === 'roadbike')) modeFeedback(mode);
  }
  window.navSetMode = setMode;
  /* 20261227b H6: a mode that finds nothing in the current view says so, names the nearest spot and offers to show it */
  var MODE_NAME = { walk: 'walking tracks', '4wd': '4WD or fire trails', bike: 'trail bike / dirt bike trails', mtb: 'MTB / bush push bike trails', roadbike: 'paved cycleways or road cycling routes', camp: 'camping spots', climb: 'climbing crags', water: 'waterholes or falls', fish: 'fishing spots', fuel: 'fuel stations' };
  function featPt(f) { var g = f && f.geometry; if (!g) return null; var c = g.coordinates; while (c && Array.isArray(c[0])) c = c[0]; return c && typeof c[0] === 'number' ? c : null; }
  function modeFeedback(mode) {
    var groups = MODE_LAYERS[mode], t0 = Date.now();
    window.__navModeFeedback = window.__navModeFeedback || {};
    (function wait() {
      if (!activeModes[mode]) return;
      /* 20270102a P2-4: no "No walking tracks in this view" while a route sheet (e.g. a walk route) is open */
      if (document.body.classList.contains('nav-sheet-open')) return;
      var pending = groups.some(function (g) { return seqLoaded[g] === 'loading'; });
      if (pending && Date.now() - t0 < 20000) { setTimeout(wait, 300); return; }
      map.once('idle', function () {
        if (!activeModes[mode]) return;
        var lyrs = [];
        groups.forEach(function (g) { (LAYER_GROUPS[g] || []).forEach(function (l) { if (map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none') lyrs.push(l); }); });
        /* 20261228f: in SEQ the QPWS statewide walks tiles are absent, so riding modes also count the on-device graded trail packs */
        if (mode === 'mtb' || mode === 'bike') ['gf-trails-base', 'gf-trails-graded'].forEach(function (l) { if (map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none' && lyrs.indexOf(l) < 0) lyrs.push(l); });
        if (mode === 'mtb' && map.getLayer('lyr-ride-mtb') && map.getLayoutProperty('lyr-ride-mtb', 'visibility') !== 'none') lyrs.push('lyr-ride-mtb');
        if (mode === 'roadbike') ['lyr-ride-road'].forEach(function (l) { if (map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none') lyrs.push(l); });
        if (!lyrs.length || document.body.classList.contains('nav-sheet-open')) return;
        var n = map.queryRenderedFeatures({ layers: lyrs }).length;
        var res = { n: n, nearest: null };
        if (!n) {
          var c = map.getCenter(), best = null;
          lyrs.forEach(function (l) {
            var src = map.getLayer(l).source, doc = SRCDOC[src];
            ((doc && doc.features) || []).forEach(function (f) {
              var q = featPt(f); if (!q) return;
              var d = E.haversineKm ? E.haversineKm([c.lng, c.lat], q) * 1000 : Math.hypot((q[0] - c.lng) * 99.6, (q[1] - c.lat) * 111.2) * 1000;
              if (!best || d < best.d) best = { d: d, c: q, name: (f.properties && (f.properties.name || f.properties.title)) || '' };
            });
          });
          res.nearest = best ? { km: Math.round(best.d / 100) / 10, name: best.name, c: best.c } : null;
          var dir = '';
          if (best) { var b = (Math.atan2((best.c[0] - c.lng) * Math.cos(c.lat * Math.PI / 180), best.c[1] - c.lat) * 180 / Math.PI + 360) % 360; dir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8]; }
          var msg = 'No ' + (MODE_NAME[mode] || 'spots') + ' in this view.' + (best ? ' Nearest: ' + (best.name ? best.name + ', ' : '') + res.nearest.km + ' km ' + dir + '.' : '');
          var el = E && E.toast ? E.toast(msg, { kind: 'info', id: 'mode-empty', ms: 12000 }) : null;
          if (el && best && !el.querySelector('.nav-toast-go')) {
            var go = document.createElement('button'); go.type = 'button'; go.className = 'nav-toast-go'; go.textContent = 'Show it';
            go.addEventListener('click', function () { map.easeTo({ center: best.c, zoom: Math.max(map.getZoom(), 13), duration: 700 }); if (el.parentNode) el.parentNode.removeChild(el); });
            el.insertBefore(go, el.querySelector('.gf-toast-x'));
          }
        }
        window.__navModeFeedback[mode] = res;
      });
      map.triggerRepaint();
    })();
  }
  document.querySelectorAll('.nav-mode-btn').forEach(function (btn) {
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', function () { setMode(btn.dataset.mode, !activeModes[btn.dataset.mode]); });
  });
  window.__navModes = [];

  var seqLoaded = window.__navSeqLoaded = {};
  var freeCampsPromise = null;
  function loadFreeCampsDoc() {
    if (!freeCampsPromise) {
      freeCampsPromise = navSeqFetch('data/nav-seq/camping/free_gov_camps_seq.geojson?v=' + V)
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    }
    return freeCampsPromise;
  }

  function ensureSeqLayer(group, on) {
    if (!on || seqLoaded[group]) return;
    /* 20261228b: statewide qld_* groups are loaded by core/qld_tiles.js; marking them 'loading' here left them stuck (mode feedback waited 20 s) */
    if (/^qld_/.test(group)) return;
    seqLoaded[group] = 'loading';

    if (group === 'seq_waterholes') {
      navSeqFetch('data/nav-seq/safety/waterholes_pois.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        /* 20261227b H6: OSM often maps the same fall / lookout twice; keep one pin per name within 150 m */
        var kept = [], seen = {}, dropped = 0;
        gj.features.forEach(function (f) {
          var nm = String((f.properties && f.properties.name) || '').trim().toLowerCase(), q = featPt(f);
          if (nm && q) {
            var list = seen[nm] || (seen[nm] = []);
            if (list.some(function (o) { return Math.hypot((o[0] - q[0]) * 99.6, (o[1] - q[1]) * 111.2) < 0.15; })) { dropped++; return; }
            list.push(q);
          }
          kept.push(f);
        });
        gj = Object.assign({}, gj, { features: kept }); window.__navWhDeduped = dropped;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-waterholes', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-waterholes', type: 'circle', source: 'ov-seq-waterholes',
          paint: { 'circle-radius': 6, 'circle-color': WH_MAPPED_COLOR_EXPR, 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' } });
        // undiscovered candidate rings always draw above the solid mapped dots
        if (map.getLayer('lyr-seq-undisc-halo')) ['lyr-seq-undisc-halo', 'lyr-seq-undisc', 'lyr-seq-undisc-dot'].forEach(function (l) { map.moveLayer(l); });
      }).catch(function () {});

    } else if (group === 'seq_undiscovered_waterholes') {
      // 20261227a: unmapped waterhole / waterfall candidates (terrain + hydrology model). Outdoor Adventure Oz only, lazy-loaded.
      navSeqFetch('data/nav-seq/waterholes/undiscovered_waterholes_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) { seqLoaded[group] = 0; return; }
        seqLoaded[group] = gj.features.length;
        window.__navUndiscMeta = gj.meta || null;
        var vis = (document.querySelector('#nav-drawer input[data-layer="seq_undiscovered_waterholes"]') || {}).checked === false ? 'none' : 'visible';
        map.addSource('ov-seq-undisc', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-undisc-halo', type: 'circle', source: 'ov-seq-undisc', layout: { visibility: vis, 'circle-sort-key': ['get', 'score'] },
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 6.5, 13, 10], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 1.4, 'circle-stroke-color': '#212529' } });
        map.addLayer({ id: 'lyr-seq-undisc', type: 'circle', source: 'ov-seq-undisc', layout: { visibility: vis, 'circle-sort-key': ['get', 'score'] },
          paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 5, 13, 8.5], 'circle-color': 'rgba(255,255,255,0.18)', 'circle-stroke-width': 3, 'circle-stroke-color': UWH_COLOR_EXPR } });
        map.addLayer({ id: 'lyr-seq-undisc-dot', type: 'circle', source: 'ov-seq-undisc', layout: { visibility: vis },
          paint: { 'circle-radius': 1.8, 'circle-color': UWH_COLOR_EXPR } });
      }).catch(function () { seqLoaded[group] = 0; });

    } else if (group === 'seq_access') {
      navSeqFetch('data/nav-seq/access_points_seq.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d || !d.points || !map.getStyle()) return;
        seqLoaded[group] = d.points.length;
        if (docAsOf(d)) ASOF['ov-seq-access'] = docAsOf(d);
        var gj = { type: 'FeatureCollection', features: d.points.map(function (pt) {
          return { type: 'Feature', geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] }, properties: pt };
        }) };
        map.addSource('ov-seq-access', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-access', type: 'circle', source: 'ov-seq-access',
          paint: { 'circle-radius': 6, 'circle-color': '#2b8a3e', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' } });
      }).catch(function () {});

    } else if (group === 'seq_fuel') {
      navSeqFetch('data/nav-seq/safety/fuel.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-fuel', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-fuel', type: 'circle', source: 'ov-seq-fuel',
          paint: { 'circle-radius': 6, 'circle-color': '#c92a2a', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#ffffff' } });
      }).catch(function () {});

    } else if (group === 'seq_lgas') {
      navSeqFetch('data/seq_lgas.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-lgas', { type: 'geojson', data: gj });
        map.addLayer({ id: 'lyr-seq-lgas', type: 'line', source: 'ov-seq-lgas',
          paint: { 'line-color': '#495057', 'line-width': 1.4, 'line-dasharray': [4, 3], 'line-opacity': 0.8 } });
      }).catch(function () {});

    } else if (group === 'seq_cameras') {
      navSeqFetch('data/nav-seq/cameras/qld_speed_camera_zones.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d || !Array.isArray(d.rows) || !map.getStyle()) return;
        CAM.meta = d.meta || null;
        if (d.meta && d.meta.mobile && d.meta.mobile.data_as_of) ASOF['ov-seq-cameras'] = d.meta.mobile.data_as_of;
        if (d.meta && d.meta.site_type_codes) CAM.typeCodes = d.meta.site_type_codes;
        if (d.meta && d.meta.site_status_codes) CAM.statusCodes = d.meta.site_status_codes;
        var cols = d.cols;
        var gj = { type: 'FeatureCollection', features: d.rows.map(function (row) {
          var pr = {};
          for (var i = 2; i < cols.length; i++) pr[cols[i]] = row[i];
          return { type: 'Feature', geometry: { type: 'Point', coordinates: [row[0], row[1]] }, properties: pr };
        }) };
        camIcon('gf-cam-mobile', '#f59e0b', '#334155', 1);
        camIcon('gf-cam-trailer', '#334155', '#f59e0b', 1);
        camIcon('gf-cam-both', '#fbbf24', '#7c2d12', 1);
        camIcon('gf-cam-parked', '#f59e0b', '#334155', 0.55);
        if (!map.getSource('ov-seq-cameras')) map.addSource('ov-seq-cameras', { type: 'geojson', data: gj });
        if (!map.getLayer('lyr-seq-cameras')) map.addLayer({
          id: 'lyr-seq-cameras', type: 'symbol', source: 'ov-seq-cameras',
          layout: {
            'icon-image': ['case', ['==', ['get', 'prog'], 'trailer'], 'gf-cam-trailer', ['==', ['get', 'prog'], 'both'], 'gf-cam-both', ['==', ['get', 'status'], 'Parked'], 'gf-cam-parked', 'gf-cam-mobile'],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.75, 12, 1.05, 16, 1.25],
            'icon-allow-overlap': true, 'icon-ignore-placement': true,
            'text-field': ['case', ['>', ['get', 'n'], 1], ['to-string', ['get', 'n']], ''],
            'text-font': ['Open Sans Regular,Arial Unicode MS Regular'], 'text-size': 10, 'text-allow-overlap': true, 'text-ignore-placement': true,
            visibility: camChkOn() ? 'visible' : 'none'
          },
          paint: { 'text-color': '#ffffff', 'text-halo-color': '#334155', 'text-halo-width': 1.4 }
        });
        seqLoaded[group] = gj.features.length;
        window.__navCamMeta = CAM.meta;
        renderCamLegend(camChkOn());
      }).catch(function () {});

    } else if (group === 'seq_climbing') {
      navSeqFetch('data/nav-seq/climbing/climbing_crags_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-climbing', { type: 'geojson', data: gj });
        map.addLayer({
          id: 'lyr-seq-climbing', type: 'circle', source: 'ov-seq-climbing',
          paint: {
            'circle-radius': ['case', ['==', ['get', 'closure_status'], 'closed'], 9, 7.5],
            'circle-color': ['coalesce', ['get', 'difficulty_color'], '#64748b'],
            'circle-stroke-width': ['case', ['==', ['get', 'closure_status'], 'closed'], 3, ['==', ['get', 'is_protected_area'], true], 2.5, 1.5],
            'circle-stroke-color': ['case', ['==', ['get', 'closure_status'], 'closed'], '#c92a2a', ['==', ['get', 'is_protected_area'], true], '#d97b00', '#ffffff']
          }
        });
        map.addLayer({
          id: 'lyr-seq-climbing-lbl', type: 'symbol', source: 'ov-seq-climbing', minzoom: 9,
          layout: {
            'text-field': ['case', ['==', ['get', 'closure_status'], 'closed'], ['concat', ['get', 'name'], ' (CLOSED)'], ['get', 'name']],
            'text-font': ['Open Sans Regular,Arial Unicode MS Regular'],
            'text-size': 11,
            'text-offset': [0, 1.3],
            'text-anchor': 'top'
          },
          paint: {
            'text-color': ['case', ['==', ['get', 'closure_status'], 'closed'], '#b91c1c', '#1f2937'],
            'text-halo-color': '#ffffff',
            'text-halo-width': 1.6
          }
        });
      }).catch(function () {});

    } else if (group === 'seq_park_camping') {
      Promise.all([
        navSeqFetch('data/nav-seq/camping/park_camping_status_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }),
        navSeqFetch('data/nav-seq/camping/park_camping_lookup_seq.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; })
      ]).then(function (res) {
        var gj = res[0], lookup = res[1];
        if (!gj || !map.getStyle()) return;
        state.parkLookup = lookup;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-park-camping', { type: 'geojson', data: gj });
        // HARD TENURE INVARIANT: amber (#d97b00) fill only — NEVER green!
        map.addLayer({
          id: 'lyr-seq-park-camping-fill', type: 'fill', source: 'ov-seq-park-camping',
          paint: { 'fill-color': '#d97b00', 'fill-opacity': 0.26 }
        });
        map.addLayer({
          id: 'lyr-seq-park-camping-line', type: 'line', source: 'ov-seq-park-camping',
          paint: {
            'line-color': ['match', ['get', 'camping_status'],
              'bush_camping_allowed', '#1d5b79',
              'designated_only', '#7c3aed',
              'no_camping', '#c92a2a',
              '#b45309'],
            'line-width': ['match', ['get', 'camping_status'], 'check_qpws', 1.2, 2.2]
          }
        });
        if (state.campFilter && state.campFilter !== 'all') {
          var filt = ['==', ['get', 'camping_status'], state.campFilter];
          map.setFilter('lyr-seq-park-camping-fill', filt);
          map.setFilter('lyr-seq-park-camping-line', filt);
        }
      }).catch(function () {});

    } else if (group === 'seq_camp_sites') {
      navSeqFetch('data/nav-seq/camping/designated_camping_areas_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-camp-sites', { type: 'geojson', data: gj });
        map.addLayer({
          id: 'lyr-seq-camp-sites', type: 'circle', source: 'ov-seq-camp-sites',
          paint: {
            'circle-radius': 6.5,
            'circle-color': ['case', ['==', ['get', 'bush_remote'], true], '#1d5b79', '#7c3aed'],
            'circle-stroke-width': 2,
            'circle-stroke-color': ['case', ['==', ['get', 'inside_protected_polygon'], true], '#d97b00', '#ffffff']
          }
        });
      }).catch(function () {});

    } else if (group === 'seq_day_use') {
      navSeqFetch('data/nav-seq/camping/public_day_use_areas_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-day-use', { type: 'geojson', data: gj });
        map.addLayer({
          id: 'lyr-seq-day-use', type: 'circle', source: 'ov-seq-day-use',
          paint: {
            'circle-radius': 5.5,
            'circle-color': '#0f766e',
            'circle-stroke-width': 1.5,
            'circle-stroke-color': ['case', ['==', ['get', 'draw_colour'], '#d97b00'], '#d97b00', '#ffffff']
          }
        });
      }).catch(function () {});

    } else if (group === 'seq_free_camps') {
      loadFreeCampsDoc().then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-free-camps', { type: 'geojson', data: { type: 'FeatureCollection', features: gj.features } });
        map.addLayer({
          id: 'lyr-seq-free-camps', type: 'circle', source: 'ov-seq-free-camps',
          paint: { 'circle-radius': 6.5, 'circle-color': '#4338ca', 'circle-stroke-width': 1.8, 'circle-stroke-color': '#ffffff' }
        });
      }).catch(function () {});

    } else if (group === 'seq_rest_areas') {
      loadFreeCampsDoc().then(function (gj) {
        if (!gj || !map.getStyle()) return;
        var rest = gj.rest_areas_overnight_not_stated || [];
        seqLoaded[group] = rest.length;
        map.addSource('ov-seq-rest-areas', { type: 'geojson', data: { type: 'FeatureCollection', features: rest } });
        map.addLayer({
          id: 'lyr-seq-rest-areas', type: 'circle', source: 'ov-seq-rest-areas',
          paint: { 'circle-radius': 4.8, 'circle-color': '#64748b', 'circle-stroke-width': 1.2, 'circle-stroke-color': '#f8fafc', 'circle-opacity': 0.85 }
        });
      }).catch(function () {});

    } else if (group === 'seq_fish_sips') {
      navSeqFetch('data/nav-seq/fishing/sips_stocked_dams_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-fish-sips', { type: 'geojson', data: gj });
        map.addLayer({
          id: 'lyr-seq-fish-sips-fill', type: 'fill', source: 'ov-seq-fish-sips',
          filter: ['!=', ['geometry-type'], 'Point'],
          paint: { 'fill-color': '#0284c7', 'fill-opacity': 0.35 }
        });
        map.addLayer({
          id: 'lyr-seq-fish-sips-line', type: 'line', source: 'ov-seq-fish-sips',
          filter: ['!=', ['geometry-type'], 'Point'],
          paint: { 'line-color': '#0369a1', 'line-width': 2 }
        });
        map.addLayer({
          id: 'lyr-seq-fish-sips-pt', type: 'circle', source: 'ov-seq-fish-sips',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: { 'circle-radius': 7, 'circle-color': '#0284c7', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' }
        });
      }).catch(function () {});

    } else if (group === 'seq_fish_closures') {
      navSeqFetch('data/nav-seq/fishing/fishing_closures_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-fish-closures', { type: 'geojson', data: gj });
        map.addLayer({
          id: 'lyr-seq-fish-closures', type: 'line', source: 'ov-seq-fish-closures',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['match', ['get', 'closure_type'],
              'dam_weir_exclusion_all_year', '#be123c',
              'no_taking_any_fish_all_year', '#9f1239',
              'no_fishing_lines_all_year', '#be123c',
              '#e11d48'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 13, 4.5],
            'line-opacity': 0.9
          }
        });
      }).catch(function () {});

    } else if (group === 'seq_fish_species') {
      navSeqFetch('data/nav-seq/fishing/fish_species_grid_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-fish-species', { type: 'geojson', data: gj });
        map.addLayer({
          id: 'lyr-seq-fish-species-fill', type: 'fill', source: 'ov-seq-fish-species',
          paint: {
            'fill-color': ['case',
              ['==', ['get', 'has_protected_no_take'], true], '#7e22ce',
              ['==', ['get', 'has_native_targets'], true], '#0284c7',
              ['==', ['get', 'has_noxious_pest_fish'], true], '#ea580c',
              '#64748b'],
            'fill-opacity': 0.24
          }
        });
        map.addLayer({
          id: 'lyr-seq-fish-species-line', type: 'line', source: 'ov-seq-fish-species',
          paint: { 'line-color': '#475569', 'line-width': 0.6, 'line-opacity': 0.45 }
        });
      }).catch(function () {});

    } else if (group === 'seq_fish_access') {
      navSeqFetch('data/nav-seq/fishing/fishing_access_ramps_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-fish-access', { type: 'geojson', data: gj });
        map.addLayer({
          id: 'lyr-seq-fish-access', type: 'circle', source: 'ov-seq-fish-access',
          paint: {
            'circle-radius': ['case', ['==', ['get', 'public_access'], 'no'], 4.2, 5.8],
            'circle-color': ['case',
              ['==', ['get', 'public_access'], 'no'], '#94a3b8',
              ['==', ['get', 'kind'], 'fishing_platform_or_spot'], '#0284c7',
              '#0d9488'],
            'circle-opacity': ['case', ['==', ['get', 'public_access'], 'no'], 0.55, 0.95],
            'circle-stroke-width': 1.2,
            'circle-stroke-color': '#ffffff'
          }
        });
      }).catch(function () {});

    } else if (group === 'seq_fish_fha') {
      navSeqFetch('data/nav-seq/fishing/fish_habitat_areas_seq.geojson?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (gj) {
        if (!gj || !map.getStyle()) return;
        seqLoaded[group] = gj.features.length;
        map.addSource('ov-seq-fish-fha', { type: 'geojson', data: gj });
        map.addLayer({
          id: 'lyr-seq-fish-fha-fill', type: 'fill', source: 'ov-seq-fish-fha',
          paint: { 'fill-color': '#0e7490', 'fill-opacity': 0.2 }
        });
        map.addLayer({
          id: 'lyr-seq-fish-fha-line', type: 'line', source: 'ov-seq-fish-fha',
          paint: { 'line-color': '#0e7490', 'line-width': 1.6, 'line-dasharray': [3, 2] }
        });
      }).catch(function () {});
    }
  }

  function setLayerGroup(group, on) {
    ensureSeqLayer(group, on);
    if (window.gfQldTiles) window.gfQldTiles.setGroup(group, on);
    var v = on ? 'visible' : 'none';
    var mapIds = LAYER_GROUPS;
    (mapIds[group] || []).forEach(function (lid) {
      if (map.getLayer(lid)) map.setLayoutProperty(lid, 'visibility', v);
    });
    if (group === 'seq_climbing') renderClimbLegend(on);
    if (group === 'seq_cameras') renderCamLegend(on);
    if (group === 'seq_park_camping') renderCampLegend(on);
    if (group.indexOf('seq_fish_') === 0) updateFishLegend();
  }

  // Load isolated Outdoor Adventure Oz SEQ hubs & pack metadata (never loaded by index.html or log.html)
  Promise.all([
    navSeqFetch('data/nav-seq/nav_hubs.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    navSeqFetch('data/nav-seq/nav_packs.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
  ]).then(function (res) {
    var hubsDoc = res[0], packsDoc = res[1];
    var hubsSlot = document.getElementById('nav-seq-hubs');
    var packsNote = document.getElementById('nav-seq-packs-note');
    if (packsNote && packsDoc && packsDoc.new_packs) {
      /* 20270102a P3-2: track counts live under counts.{walk,4wd,bike}.tracks */
      var names = packsDoc.new_packs.map(function (p) { var c = p.counts || {}, n = ['walk', '4wd', 'bike'].reduce(function (a, k) { return a + ((c[k] && c[k].tracks) || 0); }, 0); return (p.name || p.id) + (n ? ' (' + n.toLocaleString('en-AU') + ' tracks)' : ''); }).join(', ');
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

  /* C3: bounded post-toggle check (one-shot per toggle, not background polling). If the bundle failed or nothing
     loaded, untick the box, mark the row red and say why, instead of a silent tick with 0 features drawn. */
  function rowFor(chk) { return chk.closest('label') || chk.parentNode; }
  function clearRowError(chk) {
    var row = rowFor(chk); if (!row) return;
    row.classList.remove('nav-chk-err');
    var m = row.querySelector('.nav-chk-errmsg'); if (m) m.parentNode.removeChild(m);
  }
  function markRowError(chk, msg) {
    var row = rowFor(chk); if (!row) return;
    row.classList.add('nav-chk-err');
    var m = row.querySelector('.nav-chk-errmsg');
    if (!m) { m = document.createElement('span'); m.className = 'nav-chk-errmsg'; row.appendChild(m); }
    m.textContent = msg;
  }
  function guardSeqToggle(chk) {
    var g = chk.dataset.layer;
    if (g.indexOf('seq_') !== 0) return;
    var t0 = Date.now() - 50, tries = 0;
    (function check() {
      var st = seqLoaded[g];
      if (typeof st === 'number') { clearRowError(chk); return; }
      var failed = seqFail.some(function (f) { return f.t >= t0; });
      if (!failed && st === 'loading' && ++tries < 80) { setTimeout(check, 250); return; }
      if (!failed && st !== 'loading') return;
      var off = navigator.onLine === false || seqFail.some(function (f) { return f.t >= t0 && f.why === 'offline'; });
      delete seqLoaded[g];
      chk.checked = false;
      setLayerGroup(g, false);
      var name = (rowFor(chk).textContent || g).replace(/\s+/g, ' ').trim();
      var ps = window.__navPackState, saved = ps && ps.files && ps.have >= ps.files;
      var msg = off ? (saved ? 'Offline — not readable from the saved pack; update it next time you have signal' : 'Offline — download SEQ pack first') : 'Could not load — try again with signal';
      markRowError(chk, msg);
      if (off && E && E.setOffline) E.setOffline(true);
      if (E && E.toast) E.toast((off ? 'Offline — ' : 'Could not load ') + name.replace(/(Offline|Could not load) —.*$/, '').trim() + (off ? ': not saved on this device. Download the SEQ outdoor pack while online.' : '.'), { kind: 'error', id: 'seq-' + g });
    })();
  }
  document.querySelectorAll('#nav-drawer input[data-layer]').forEach(function (chk) {
    chk.addEventListener('change', function () {
      delete modeOwned[chk.dataset.layer];
      setLayerGroup(chk.dataset.layer, chk.checked);
      if (chk.checked) guardSeqToggle(chk); else clearRowError(chk);
      applyRideFilters();
    });
  });

  /* C3: "Download SEQ outdoor pack" — stores data/nav-seq/ in the persistent gf-packs-v1 cache (survives version bumps). */
  var PACK_CACHE = 'gf-packs-v1';
  var packBtn = document.getElementById('nav-pack-dl'), packStatusEl = document.getElementById('nav-pack-status');
  var packManifest = null;
  function seqAbs(f) { return new URL('data/nav-seq/' + f, location.href).href; }
  function mb(b) { return (b / 1048576).toFixed(1) + ' MB'; }
  function loadPackManifest() {
    if (packManifest) return Promise.resolve(packManifest);
    return navSeqFetch('data/nav-seq/pack_manifest.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; }).then(function (m) { packManifest = m; return m; });
  }
  function packState() {
    return loadPackManifest().then(function (m) {
      if (!m || !window.caches) return { m: m, have: 0, bytes: 0 };
      return caches.open(PACK_CACHE).then(function (c) {
        return Promise.all(m.files.map(function (f) { return c.match(seqAbs(f.f)).then(function (r) { return r ? f.bytes : -1; }); }));
      }).then(function (arr) {
        var have = arr.filter(function (x) { return x >= 0; });
        return { m: m, have: have.length, bytes: have.reduce(function (a, b) { return a + b; }, 0) };
      });
    }).catch(function () { return { m: packManifest, have: 0, bytes: 0 }; });
  }
  function renderPackStatus() {
    if (!packStatusEl) return Promise.resolve();
    return packState().then(function (s) {
      window.__navPackState = { files: s.m ? s.m.files.length : 0, have: s.have, bytes: s.bytes, total: s.m ? s.m.total_bytes : 0 };
      if (!s.m) { packStatusEl.textContent = navigator.onLine === false ? 'Offline — SEQ outdoor pack not downloaded on this device yet.' : 'SEQ outdoor pack list unavailable.'; packStatusEl.className = 'nav-small'; return; }
      var n = s.m.files.length;
      if (s.have >= n) { packStatusEl.textContent = 'Saved on this device: ' + n + '/' + n + ' files · ' + mb(s.bytes) + '. Camping, fishing, climbing, waterholes, council boundaries and every SEQ trail pack (Sunshine Coast, Gympie, Mary Valley, Brisbane, Gold Coast, Scenic Rim, Stanthorpe) work offline.'; packStatusEl.className = 'nav-small ok'; if (packBtn) packBtn.textContent = 'Update SEQ outdoor pack'; }
      else { packStatusEl.textContent = (s.have ? 'Partly saved: ' + s.have + '/' + n + ' files · ' : 'Not downloaded · ') + mb(s.m.total_bytes) + ' total.'; packStatusEl.className = 'nav-small'; if (packBtn) packBtn.textContent = 'Download SEQ outdoor pack (' + mb(s.m.total_bytes) + ')'; }
    });
  }
  /* 20270102a M-5: ask the browser to keep the offline packs (navigator.storage.persist) before saving them */
  function askPersist() { try { if (navigator.storage && navigator.storage.persist) return navigator.storage.persisted().then(function (p) { return p || navigator.storage.persist(); }).then(function (p) { window.__navPersist = !!p; return p; }).catch(function () { return false; }); } catch (_) {} return Promise.resolve(false); }
  window.navAskPersist = askPersist;
  function downloadSeqPack() {
    askPersist();
    if (!window.caches) { if (E && E.toast) E.toast('This browser cannot store offline packs.', { kind: 'error', id: 'seqpack' }); return Promise.resolve(false); }
    if (navigator.onLine === false) { if (E && E.toast) E.toast('Offline — connect to download the SEQ outdoor pack.', { kind: 'error', id: 'seqpack' }); return Promise.resolve(false); }
    if (packBtn) packBtn.disabled = true;
    var errors = 0, done = 0;
    return loadPackManifest().then(function (m) {
      if (!m) throw new Error('no manifest');
      return caches.open(PACK_CACHE).then(function (c) {
        var i = 0;
        function next() {
          if (i >= m.files.length) return Promise.resolve();
          var f = m.files[i++];
          return fetch('data/nav-seq/' + f.f + '?v=' + V, { cache: 'no-cache' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return c.put(seqAbs(f.f), r);
          }).then(function () { done++; }, function () { errors++; }).then(function () {
            if (packStatusEl) packStatusEl.textContent = 'Downloading SEQ outdoor pack… ' + (done + errors) + '/' + m.files.length + ' files';
            return next();
          });
        }
        return next();
      });
    }).then(function () {
      /* 20261228b: the SEQ pack also saves the statewide South East QLD tiles (fire trails, bushwalks, fuel, waterholes) so 4WD / Walk / Bike work offline too */
      if (!window.gfQldTiles) return null;
      if (packStatusEl) packStatusEl.textContent = 'Saving South East QLD fire trails, bushwalks and fuel tiles…';
      return downloadQldRegion('seq').then(function (res) { return res; }, function () { return { errors: 1 }; });
    }).then(function (qr) {
      var qerr = (qr && qr.errors) || 0;
      if (E && E.toast) E.toast((errors + qerr) ? 'SEQ outdoor pack saved with ' + (errors + qerr) + ' missing file(s). Try again with better signal.' : 'SEQ outdoor pack saved — camping, fishing, waterholes, trails, fire trails and bushwalks now work offline.', { kind: (errors + qerr) ? 'warn' : 'ok', id: 'seqpack' });
      window.__navPackDone = { done: done, errors: errors + qerr, qld: qr || null };
    }).catch(function (e) {
      if (E && E.toast) E.toast('Could not download the SEQ outdoor pack (' + ((e && e.message) || e) + ').', { kind: 'error', id: 'seqpack' });
      window.__navPackDone = { done: done, errors: errors + 1 };
    }).then(function () { if (packBtn) packBtn.disabled = false; return renderPackStatus(); });
  }
  window.navSeqPack = { download: downloadSeqPack, status: renderPackStatus };
  /* 20261228a: Queensland regional offline packs (statewide viewport tiles, gf-packs-v1, survive app updates) */
  function renderQldPacks() {
    var box = document.getElementById('nav-qld-packs'); if (!box || !window.gfQldTiles) return Promise.resolve();
    return window.gfQldTiles.loadIndex().then(function (ix) {
      return Promise.all(ix.regions.map(function (r) { return window.gfQldTiles.regionState(r.id); })).then(function (st) {
        var by = {}; st.forEach(function (x) { by[x.id] = x; });
        window.__navQldPackState = by;
        box.innerHTML = ix.regions.map(function (r) {
          var s = by[r.id] || { have: 0, files: r.files + 1 }, full = s.have >= s.files, part = s.have > 0 && !full;
          return '<div class="nav-qld-pack" data-region="' + r.id + '"><div class="nav-qld-pack-txt"><b>' + R.esc(r.name) + '</b><span class="nav-small">' + mb(r.bytes) + ' · ' + r.features.toLocaleString('en-AU') + ' features · ' + r.tiles.length + ' tiles</span>' +
            '<span class="nav-small nav-qld-pack-st' + (full ? ' ok' : '') + '">' + (full ? '✓ Saved for offline (' + s.have + '/' + s.files + ' files)' : part ? 'Partly saved (' + s.have + '/' + s.files + ' files) — tiles you viewed online' : 'Not downloaded') + '</span></div>' +
            '<button type="button" class="nav-btn nav-pack-btn nav-qld-pack-btn" data-region="' + r.id + '">' + (full ? 'Update' : 'Download') + '</button></div>';
        }).join('') + '<div class="nav-small">Statewide data as of ' + R.esc(ix.data_as_of) + ' · ' + ix.totals.features.toLocaleString('en-AU') + ' features in ' + ix.totals.files + ' tile files (' + mb(ix.totals.bytes) + ' for all of Queensland, well inside the 5 GB offline budget).</div>';
      });
    }).catch(function () { box.innerHTML = '<div class="nav-small">Queensland region list unavailable offline until it has been opened once online.</div>'; });
  }
  window.addEventListener('gf-qld-tiles', function () {
    var el = document.getElementById('nav-qld-tilestat'), t = window.__navTileStats; if (!el || !t) return;
    el.textContent = 'On screen: ' + (t.regionName || 'outside Queensland') + ' · ' + t.activeTiles + ' statewide tile(s) in memory · ' + (t.loadedFeatures || 0).toLocaleString('en-AU') + ' features' + (t.evicted ? ' · ' + t.evicted + ' dropped after panning away' : '') + (t.offlineMissing ? ' · ' + t.offlineMissing + ' not saved offline' : '');
  });
  window.navQldPacks = { render: renderQldPacks, download: function (rid) { return downloadQldRegion(rid); } };
  function downloadQldRegion(rid) {
    askPersist();
    var btn = document.querySelector('.nav-qld-pack-btn[data-region="' + rid + '"]'); if (btn) btn.disabled = true;
    var st = btn && btn.parentNode.querySelector('.nav-qld-pack-st');
    return window.gfQldTiles.downloadRegion(rid, function (n, t) { if (st) st.textContent = 'Downloading… ' + n + '/' + t + ' files'; }).then(function (res) {
      if (E && E.toast) E.toast(res.errors ? 'Region saved with ' + res.errors + ' missing file(s). Try again with better signal.' : 'Region saved — its statewide layers now work offline.', { kind: res.errors ? 'warn' : 'ok', id: 'qldpack' });
      return renderQldPacks().then(function () { return res; });
    });
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('.nav-qld-pack-btn'); if (b) previewQld(b.dataset.region).then(function (ok) { if (ok) downloadQldRegion(b.dataset.region); }); });
  /* 20270102a: download size preview (core/dlpreview.js) before the SEQ pack and regional packs; the programmatic APIs are unchanged */
  function previewSeq() {
    var P = window.gfDlPreview; if (!P) return Promise.resolve(true);
    return Promise.all([loadPackManifest().catch(function () { return null; }), window.gfQldTiles ? window.gfQldTiles.loadIndex().catch(function () { return null; }) : null]).then(function (a) {
      var m = a[0], ix = a[1]; if (!m || !m.files) return true;
      var cl = P.classify(m.files.map(function (f) { return [f.f, f.bytes]; })), seq = ix && ix.regions ? ix.regions.filter(function (r) { return r.id === 'seq'; })[0] : null;
      return P.confirm({ title: 'SEQ outdoor pack', tiles: 0, features: cl.features + (seq ? seq.bytes : 0), places: cl.places,
        counts: { tiles: 0, features: cl.nf + (seq ? seq.files : 0), places: cl.np },
        basis: { tiles: 'No map tiles in this pack: use "Save basemap for this view"', features: 'pack manifest file sizes (trails, fishing, cameras, waterholes, safety)' + (seq ? ' + South East QLD statewide tiles (' + seq.features.toLocaleString('en-AU') + ' features)' : ''), places: 'pack manifest file sizes (camping, climbing, trailheads, hubs)' },
        note: 'Pack built ' + (m.built || 'date not stated') + '. Kept across app updates.' });
    });
  }
  function previewQld(rid) {
    var P = window.gfDlPreview; if (!P || !window.gfQldTiles) return Promise.resolve(true);
    return window.gfQldTiles.loadIndex().then(function (ix) {
      var r = ix.regions.filter(function (x) { return x.id === rid; })[0]; if (!r) return true;
      return P.confirm({ title: r.name + ' regional pack', tiles: 0, features: r.bytes, places: 0, counts: { tiles: 0, features: r.files, places: null },
        basis: { tiles: 'No map tiles in this pack', features: r.features.toLocaleString('en-AU') + ' features in ' + r.tiles.length + ' one-degree tiles: tracks, fire trails, waterholes, fuel, camping (the pack index does not split them by type)', places: 'included in Features' },
        note: 'Statewide data as of ' + ix.data_as_of + '.' });
    }, function () { return true; });
  }
  if (packBtn) packBtn.addEventListener('click', function () { previewSeq().then(function (ok) { if (ok) downloadSeqPack(); }); });
  renderPackStatus();
  /* ===== 20270102a P1-4: offline basemap. Zoomed-in tiles the phone never viewed online used to come up blank even with the SEQ
     pack. Now: (1) Queensland topographic tiles saved on this phone (GeoFossick region downloads, or "Save basemap for this view"
     below, all in the shared gf-downloads-v1 cache inside the 5 GB budget) are drawn under the map whenever the phone is offline,
     enlarged past the highest saved zoom instead of blank; (2) a note says honestly when the basemap is not downloaded at this zoom. */
  var TOPO_URL = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldMap_Topo/MapServer/tile/{z}/{y}/{x}';
  var OFFB = { n: 0, maxZ: -1, at: 0 };
  function scanTopo() {
    if (!window.caches) return Promise.resolve(OFFB);
    if (OFFB.at && Date.now() - OFFB.at < 60000) return Promise.resolve(OFFB);
    return caches.open('gf-downloads-v1').then(function (c) { return c.keys(); }).then(function (ks) {
      var n = 0, mz = -1; ks.forEach(function (rq) { var m = /QldMap_Topo\/MapServer\/tile\/(\d+)\//.exec(rq.url); if (m) { n++; if (+m[1] > mz) mz = +m[1]; } });
      OFFB.n = n; OFFB.maxZ = mz; OFFB.at = Date.now(); return OFFB;
    }).catch(function () { return OFFB; });
  }
  function offNoteEl() {
    var el = document.getElementById('nav-offbase-note');
    if (!el) { el = document.createElement('div'); el.id = 'nav-offbase-note'; el.setAttribute('role', 'status'); el.hidden = true; document.body.appendChild(el); }
    return el;
  }
  function renderOffNote() {
    var el = offNoteEl(), off = navigator.onLine === false, z = map.getZoom(), t = '';
    if (off) {
      if (!OFFB.n) t = '📴 Basemap not downloaded: offline, only map areas you viewed online are saved, so other zoomed-in areas stay blank. While online, use Menu ▸ Offline ▸ "Save basemap for this view".';
      else if (z > OFFB.maxZ + 0.5) t = '📴 Basemap not downloaded at this zoom: showing the saved topographic map (to zoom ' + OFFB.maxZ + ') enlarged, with less detail.';
    }
    el.textContent = t; el.hidden = !t;
    window.__navOffBase = { offline: off, saved: OFFB.n, maxZ: OFFB.maxZ, zoom: Math.round(z * 10) / 10, note: t };
  }
  function applyOfflineBase() {
    var off = navigator.onLine === false;
    if (!off) { if (map.getLayer('base-offline-topo')) map.setLayoutProperty('base-offline-topo', 'visibility', 'none'); renderOffNote(); return Promise.resolve(); }
    OFFB.at = 0;
    return scanTopo().then(function () {
      if (OFFB.n && !map.getSource('base-offline-topo')) {
        var ls = (map.getStyle().layers || []), first = ls.filter(function (l) { return l.id !== 'bg'; })[0];
        map.addSource('base-offline-topo', { type: 'raster', tiles: [TOPO_URL], tileSize: 256, maxzoom: Math.max(4, OFFB.maxZ), attribution: 'Queensland topographic basemap (saved on this phone), State of Queensland, CC BY 4.0' });
        map.addLayer({ id: 'base-offline-topo', type: 'raster', source: 'base-offline-topo' }, first ? first.id : undefined);
      }
      if (map.getLayer('base-offline-topo')) map.setLayoutProperty('base-offline-topo', 'visibility', 'visible');
      renderOffNote();
    });
  }
  window.addEventListener('offline', function () { applyOfflineBase(); });
  window.addEventListener('online', function () { applyOfflineBase(); });
  map.on('zoomend', renderOffNote);
  if (map.loaded()) applyOfflineBase(); else map.once('load', function () { applyOfflineBase(); });
  /* "Save basemap for this view": QLD topographic tiles for the area on screen (zoom 8 to 15), capped at 2,500 tiles, checked against the 5 GB budget */
  function tilesForView(z0, z1, cap) {
    var b = map.getBounds(), out = [];
    function tx(lon, z) { return Math.floor((lon + 180) / 360 * Math.pow(2, z)); }
    function ty(lat, z) { var r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z)); }
    for (var z = z0; z <= z1; z++) {
      var x0 = tx(Math.max(137.9, b.getWest()), z), x1 = tx(Math.min(153.6, b.getEast()), z), y0 = ty(Math.min(-9, b.getNorth()), z), y1 = ty(Math.max(-29.2, b.getSouth()), z);
      for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) { out.push(TOPO_URL.replace('{z}', z).replace('{y}', y).replace('{x}', x)); if (out.length > cap) return null; }
    }
    return out;
  }
  function saveViewBasemap() {
    var st = document.getElementById('nav-basemap-st'), btn = document.getElementById('nav-basemap-dl');
    if (navigator.onLine === false) { if (st) st.textContent = 'Offline: connect to save the basemap.'; return Promise.resolve(false); }
    var z1 = Math.min(15, Math.ceil(map.getZoom()) + 2), list = null;
    while (z1 >= 10 && !(list = tilesForView(8, z1, 2500))) z1--;
    if (!list) { if (st) st.textContent = 'This view is too large: zoom in to an area you plan to visit, then try again.'; return Promise.resolve(false); }
    askPersist(); if (btn) btn.disabled = true;
    var est = list.length * 20000;
    return (navigator.storage && navigator.storage.estimate ? navigator.storage.estimate() : Promise.resolve({ usage: 0 })).then(function (e) {
      if ((e.usage || 0) + est > 5368709120) throw new Error('that would exceed the 5 GB offline budget');
      return caches.open('gf-downloads-v1');
    }).then(function (c) {
      var i = 0, ok = 0, bad = 0, bytes = 0;
      function next() {
        if (i >= list.length) return Promise.resolve();
        var u = list[i++];
        return c.match(u).then(function (hit) {
          if (hit) { ok++; return; }
          return fetch(u, { mode: 'cors', cache: 'no-store' }).then(function (r) {
            if (!r.ok || !/^image\//.test(r.headers.get('Content-Type') || '')) throw new Error('HTTP ' + r.status);
            return r.arrayBuffer().then(function (buf) { bytes += buf.byteLength; ok++; return c.put(u, new Response(buf, { status: 200, headers: { 'Content-Type': r.headers.get('Content-Type') || 'image/png', 'X-GF-Bytes': String(buf.byteLength), 'X-GF-Saved': new Date().toISOString(), 'X-GF-Version': V } })); });
          }).catch(function () { bad++; });
        }).then(function () { if (st && i % 20 === 0) st.textContent = 'Saving basemap… ' + i + '/' + list.length + ' tiles'; return next(); });
      }
      return next().then(function () { OFFB.at = 0; if (st) st.textContent = 'Basemap saved for this view: ' + ok + ' tiles to zoom ' + z1 + ' (' + (bytes / 1e6).toFixed(1) + ' MB new)' + (bad ? ', ' + bad + ' failed (try again with better signal)' : '') + '. Queensland topographic basemap, CC BY 4.0.'; window.__navBasemapSaved = { tiles: list.length, ok: ok, bad: bad, z1: z1 }; return true; });
    }).catch(function (e) { if (st) st.textContent = 'Could not save the basemap (' + ((e && e.message) || e) + ').'; return false; }).then(function (r) { if (btn) btn.disabled = false; return r; });
  }
  window.navOfflineBase = { apply: applyOfflineBase, scan: scanTopo, save: saveViewBasemap, info: function () { return window.__navOffBase || null; } };
  function previewBasemap() {
    var P = window.gfDlPreview; if (!P || navigator.onLine === false) return Promise.resolve(true);
    var z1 = Math.min(15, Math.ceil(map.getZoom()) + 2), list = null;
    while (z1 >= 10 && !(list = tilesForView(8, z1, 2500))) z1--;
    if (!list) return Promise.resolve(true);
    return P.confirm({ title: 'Basemap for this view', tiles: list.length * 20000, features: 0, places: 0, counts: { tiles: list.length, features: 0, places: 0 },
      basis: { tiles: 'Queensland topographic tiles z8–' + z1 + ' at about 20 KB each (planning figure); tiles already saved are skipped', features: 'None', places: 'None' }, note: 'Queensland topographic basemap, State of Queensland, CC BY 4.0.' });
  }
  var bmBtn = document.getElementById('nav-basemap-dl'); if (bmBtn) bmBtn.addEventListener('click', function () { previewBasemap().then(function (ok) { if (ok) saveViewBasemap(); }); });
  /* 20270102a P1-3: the map has loaded: drop the start-up indicator */
  function mapReadyUi() { var l = document.getElementById('nav-loading'); if (l) l.remove(); }
  if (map.loaded()) mapReadyUi(); else map.once('load', mapReadyUi);


  /* 20261227b C1: My Location lives in navgo.js (floating button, live blue dot). "Start from GPS" routes from the live fix. */
  document.getElementById('nav-route-gps').addEventListener('click', function () {
    clearRouteMarkers();
    state.routeStart = null; state.routeEnd = null; state.tapStage = null;
    if (window.gfNavGo) window.gfNavGo.locate();
    document.getElementById('nav-route-status').textContent = 'Routing starts from your live GPS position: long-press (about half a second) the destination on the map, or tap Directions in any popup.';
    if (window.innerWidth <= 640) setDrawerOpen(false);
  });
  document.getElementById('nav-route-tap').addEventListener('click', function () {
    clearRouteMarkers();
    state.routeStart = null;
    state.routeEnd = null;
    state.tapStage = 'start';
    map.doubleClickZoom.disable();
    document.getElementById('nav-route-status').textContent = 'Tap the map for route start, then tap destination.';
    if (window.innerWidth <= 640) setDrawerOpen(false); // the phone drawer covers the map; get it out of the way for the taps
    if (E && E.toast) E.toast('Tap the map for the route start, then tap the destination.', { kind: 'info', id: 'routetap', ms: 6000 });
  });
  document.getElementById('nav-route-clear').addEventListener('click', function () {
    clearRouteMarkers();
    if (window.gfNavGo) { window.gfNavGo.stop(); window.gfNavGo.close(); }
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
