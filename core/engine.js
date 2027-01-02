/* GeoFossick Suite — Shared Core Map, Terrain, Tenure & Avoid Engine (v=20270102a).
   Shared by GeoFossick (index.html) and Outdoor Adventure Oz (nav.html).
   Provides canonical government service endpoints, base layers, DEM config, amber-only tenure rendering,
   red/black Avoid hatch pattern, region-aware attribution, and the subtle suite switcher. */
(function (G) {
  'use strict';

  var VERSION = (G.gfRules && G.gfRules.VERSION) || '20270102a';
  // H1 warm-up reads this page's resource list: keep more than the default 250 entries
  try { if (G.performance && performance.setResourceTimingBufferSize) performance.setResourceTimingBufferSize(1500); } catch (_) {}
  var QG = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/';
  var QI = 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/';
  var SIXP = 'https://maps.six.nsw.gov.au/arcgis/rest/services/public/';
  var PGW = 'https://public-gs.geoscience.nsw.gov.au/geoserver/ows';
  var SGW = 'https://gs-seamless.geoscience.nsw.gov.au/geoserver/ows';

  var ATTR_QLD = '© State of Queensland (DNRMMRRD / DES / RDMW), CC BY 4.0';
  var ATTR_NSW = '© State of New South Wales (NSW Resources, Spatial Services, DCCEEW), CC BY 4.0';
  var ATTR_DPIRD = '© State of New South Wales (DPIRD Forest Science), CC BY 4.0';
  var ATTR_SIX = '© Spatial Services, NSW Department of Customer Service, CC BY 4.0';

  var REGIONS = [
    ['Sunshine Coast / Palmwoods', [152.96, -26.69], 11],
    ['Gympie goldfield', [152.67, -26.19], 11.5],
    ['Mary Valley', [152.67, -26.43], 11],
    ["Brisbane / D'Aguilar / Moreton", [152.95, -27.45], 10],
    ['Gold Coast / Scenic Rim', [153.10, -28.18], 10],
    ['Ipswich / Lockyer / Somerset', [152.55, -27.55], 10],
    ['Toowoomba / Darling Downs', [151.85, -27.56], 9.5],
    ['Stanthorpe / Granite Belt', [151.93, -28.65], 10.5],
    ['SE Queensland (all)', [152.80, -27.12], 7.5],
    ['Tenterfield / NSW corridor', [152.0, -28.93], 10.5]
  ];

  function srcAttr(a) {
    return (a === ATTR_QLD || /^© (State of New South Wales|Spatial Services)/.test(a || '')) ? undefined : a;
  }

  function wmsT(base, layers) {
    return base + '?service=WMS&version=1.3.0&request=GetMap&layers=' + layers +
      '&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=512&height=512&format=image/png&transparent=true';
  }

  function ras(tiles, o) {
    o = o || {};
    var r = {
      type: 'raster',
      tiles: Array.isArray(tiles) ? tiles : [tiles],
      tileSize: o.tileSize || 256,
      maxzoom: o.maxzoom || 19,
      attribution: srcAttr(o.attr) || ''
    };
    if (o.bounds) r.bounds = o.bounds;
    return r;
  }

  function arcExport(svc, layers, extra) {
    return svc + '/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&layers=show:' +
      layers + '&format=png32&transparent=true&dpi=96&f=image' + (extra || '');
  }

  /* Standing invariant: QLD Protected Areas & Forests MUST be drawn amber (#d97b00), never green. */
  var QPWS_AMBER_DYNAMIC = '&dynamicLayers=%5B%7B%22id%22%3A10%2C%22source%22%3A%7B%22type%22%3A%22mapLayer%22%2C%22mapLayerId%22%3A10%7D%2C%22drawingInfo%22%3A%7B%22renderer%22%3A%7B%22type%22%3A%22simple%22%2C%22symbol%22%3A%7B%22type%22%3A%22esriSFS%22%2C%22style%22%3A%22esriSFSSolid%22%2C%22color%22%3A%5B255%2C176%2C0%2C64%5D%2C%22outline%22%3A%7B%22type%22%3A%22esriSLS%22%2C%22style%22%3A%22esriSLSSolid%22%2C%22color%22%3A%5B217%2C123%2C0%2C255%5D%2C%22width%22%3A1.5%7D%7D%7D%2C%22showLabels%22%3Afalse%7D%7D%5D';

  /* 20261227a high-zoom imagery fix: each aerial source stops at its highest REAL imagery zoom and MapLibre
     overzooms that real imagery up to z22. Esri World Imagery answers z19+ in rural SEQ (Gympie, Mary Valley,
     Stanthorpe; z20 at Palmwoods) with a grey "Map data not yet available" placeholder (HTTP 200, 2,521-byte JPEG),
     tested 24 Dec 2026, so it is clamped to z18 (real everywhere sampled). QLD/NSW state imagery is clipped to its
     own state with source bounds so no out-of-coverage tile is ever requested. */
  var SAT_REAL_MAXZOOM = 18, QAER_REAL_MAXZOOM = 19, NSWIMG_REAL_MAXZOOM = 20;
  /* 20261227b M6: QldMap_Relief serves real tiles to z14 only (z15-z18 return HTTP 404, tested 27 Dec 2026), so MapLibre overzooms z14 */
  var QREL_REAL_MAXZOOM = 14;
  var QLD_BOUNDS = [137.9, -29.2, 153.6, -9.0], NSW_BOUNDS = [140.9, -37.6, 153.7, -28.1];
  var BASES = {
    sat: { name: 'Satellite (Esri World Imagery)', src: ras('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxzoom: SAT_REAL_MAXZOOM, attr: 'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community' }) },
    qaer: { name: 'QLD aerial (State imagery program)', src: ras(QI + 'Basemaps/LatestStateProgram_AllUsers/ImageServer/tile/{z}/{y}/{x}', { maxzoom: QAER_REAL_MAXZOOM, bounds: QLD_BOUNDS, attr: ATTR_QLD }) },
    qrel: { name: 'QLD Relief basemap', src: ras(QG + 'Basemaps/QldMap_Relief/MapServer/tile/{z}/{y}/{x}', { maxzoom: QREL_REAL_MAXZOOM, attr: ATTR_QLD }) },
    otm: { name: 'OpenTopoMap (topo, online only)', src: ras('https://tile.opentopomap.org/{z}/{x}/{y}.png', { maxzoom: 17, attr: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)' }) },
    nsw_topo: { name: 'NSW Topographic map (Spatial Services, NSW only)', src: ras(SIXP + 'NSW_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxzoom: 16, bounds: NSW_BOUNDS, attr: ATTR_SIX }) },
    nsw_img: { name: 'NSW imagery (Spatial Services, NSW only)', src: ras(SIXP + 'NSW_Imagery/MapServer/tile/{z}/{y}/{x}', { maxzoom: NSWIMG_REAL_MAXZOOM, bounds: NSW_BOUNDS, attr: ATTR_SIX }) },
    hill: { name: 'Hillshade (Esri World Hillshade)', src: ras('https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}', { maxzoom: 16, attr: 'Sources: Esri, Vantor, Airbus DS, USGS, NGA, NASA, CGIAR and others' }) },
    dem: { name: 'Terrain shading (live from DEM tiles)', hillshade: true },
    none: { name: 'None (plain background)', none: true }
  };

  var DEM = {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    tileSize: 256,
    maxzoom: 15,
    encoding: 'terrarium',
    attribution: 'Terrain: Mapzen/AWS Terrain Tiles (SRTM, GA, USGS 3DEP etc.)'
  };

  /* Create canonical red/black diagonal hatch image for Avoid routing-only hard no-go layer. */
  function ensureAvoidHatchImage(map, id) {
    var imgId = id || 'gf-avoid-hatch';
    if (map.hasImage && map.hasImage(imgId)) return imgId;
    var sz = 16;
    var cv = document.createElement('canvas');
    cv.width = sz;
    cv.height = sz;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = 'rgba(217, 4, 41, 0.22)';
    ctx.fillRect(0, 0, sz, sz);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-2, sz + 2); ctx.lineTo(sz + 2, -2);
    ctx.moveTo(-2, 2); ctx.lineTo(2, -2);
    ctx.moveTo(sz - 2, sz + 2); ctx.lineTo(sz + 2, sz - 2);
    ctx.stroke();
    ctx.strokeStyle = '#d90429';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-2, sz - 4); ctx.lineTo(sz - 4, -2);
    ctx.moveTo(4, sz + 2); ctx.lineTo(sz + 2, 4);
    ctx.stroke();
    var data = ctx.getImageData(0, 0, sz, sz);
    map.addImage(imgId, { width: sz, height: sz, data: data.data });
    return imgId;
  }

  function haversineKm(a, b) {
    var R = 6371;
    var dLat = (b[1] - a[1]) * Math.PI / 180;
    var dLon = (b[0] - a[0]) * Math.PI / 180;
    var s1 = Math.sin(dLat / 2), s2 = Math.sin(dLon / 2);
    var h = s1 * s1 + Math.cos(a[1] * Math.PI / 180) * Math.cos(b[1] * Math.PI / 180) * s2 * s2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function routeDistanceKm(coords) {
    var d = 0;
    for (var i = 0; i < coords.length - 1; i++) d += haversineKm(coords[i], coords[i + 1]);
    return d;
  }

  function computeRegionCredits(bounds) {
    var GOV = {
      qld: ATTR_QLD,
      nsw: '© State of New South Wales (NSW Resources, Spatial Services, DCCEEW, DPIRD), CC BY 4.0'
    };
    if (!bounds) return { region: 'qld', text: GOV.qld };
    var w = bounds.getWest(), e = bounds.getEast(), s = bounds.getSouth(), n = bounds.getNorth();
    /* 20261227b: outside QLD/NSW (e.g. a GPS fix in Perth) the state credits do not apply; the worldwide base imagery is Esri's */
    var OTHER = 'Base imagery © Esri, Maxar, Earthstar Geographics · QLD/NSW government layers do not cover this area';
    var q = 0, nw = 0, ot = 0;
    for (var i = 0; i <= 4; i++) {
      for (var j = 0; j <= 4; j++) {
        var p = [w + (e - w) * i / 4, s + (n - s) * j / 4];
        if (p[0] < 137.9 || p[0] > 159.5 || p[1] > -9 || p[1] < -37.6 || (p[1] < -28.2 && p[0] < 140.95)) ot++;
        else if ((G.gfNSW && G.gfNSW.inCorridor(p)) || p[1] < -28.88) nw++;
        else q++;
      }
    }
    var parts = [];
    if (q) parts.push(GOV.qld); if (nw) parts.push(GOV.nsw); if (ot) parts.push(OTHER);
    var r = ot && !q && !nw ? 'other' : nw && q ? 'both' : nw ? 'nsw' : 'qld';
    return { region: r, text: parts.join(' · ') || GOV.qld };
  }

  /* Subtle suite switcher HTML shared across all three apps. */
  function renderSuiteSwitcherHtml(activeId) {
    var suite = (G.gfRules && G.gfRules.APP_SUITE) || [];
    var esc = (G.gfRules && G.gfRules.esc) || function (s) { return String(s); };
    return '<nav class="gf-suite-nav" aria-label="GeoFossick app suite">' +
      suite.map(function (a) {
        var active = a.id === activeId;
        return active
          ? '<span class="gf-suite-pill gf-suite-active" aria-current="page">' + esc(a.shortName) + '</span>'
          : '<a class="gf-suite-pill" href="' + esc(a.href) + '">' + esc(a.shortName) + '</a>';
      }).join('') +
      '</nav>';
  }


  /* ==== Shared toast, offline banner & GPS error copy (C3/C4, 20261227a) ====
     One accessible notification component for all four apps: role="status", aria-live="polite",
     auto-dismiss with a manual close. Event-driven only (online/offline events), never polled. */
  var toastTimers = {};
  function toastHost() {
    var host = document.getElementById('gf-toast-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'gf-toast-host';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      host.setAttribute('aria-atomic', 'false');
      (document.body || document.documentElement).appendChild(host);
    }
    return host;
  }
  function toast(msg, opts) {
    opts = opts || {};
    if (!document.body) return null;
    var host = toastHost();
    var id = opts.id || String(msg);
    var el = null;
    for (var i = 0; i < host.children.length; i++) if (host.children[i].dataset.toastId === id) el = host.children[i];
    if (!el) {
      el = document.createElement('div');
      el.dataset.toastId = id;
      el.innerHTML = '<span class="gf-toast-msg"></span><button type="button" class="gf-toast-x" aria-label="Dismiss message">×</button>';
      el.querySelector('.gf-toast-x').addEventListener('click', function () { dismiss(); });
      host.appendChild(el);
    }
    el.className = 'gf-toast gf-toast-' + (opts.kind || 'info');
    el.querySelector('.gf-toast-msg').textContent = String(msg);
    function dismiss() { clearTimeout(toastTimers[id]); delete toastTimers[id]; if (el.parentNode) el.parentNode.removeChild(el); }
    clearTimeout(toastTimers[id]);
    var ms = opts.ms == null ? 8000 : opts.ms;
    if (ms > 0) toastTimers[id] = setTimeout(dismiss, ms);
    return el;
  }
  function gpsErrorMessage(err) {
    var code = err && (err.code != null ? err.code : (err.error && err.error.code));
    var m = String((err && (err.message || (err.error && err.error.message))) || '');
    if (code === 1 || /denied|permission/i.test(m)) return 'Location permission denied — enable GPS in browser settings to centre on your position.';
    if (code === 3 || /timeout|timed out/i.test(m)) return 'GPS timed out — no fix yet. Move to open sky and try again.';
    if (/unavailable on this device|not supported/i.test(m)) return 'GPS unavailable on this device or browser.';
    return 'GPS unavailable — check device location settings.';
  }
  var offlineMsg = 'Offline — cached data only. Layers and map areas not opened online or downloaded as packs won\'t draw until you reconnect.';
  function setOffline(on, msg) {
    if (!document.body) return;
    var b = document.getElementById('gf-offline-banner');
    if (!b) {
      b = document.createElement('div');
      b.id = 'gf-offline-banner';
      b.setAttribute('role', 'status');
      b.setAttribute('aria-live', 'polite');
      b.hidden = true;
      document.body.appendChild(b);
    }
    if (msg) b.textContent = msg; else if (!b.textContent) b.textContent = offlineMsg;
    b.hidden = !on;
    document.body.classList.toggle('gf-is-offline', !!on);
    document.documentElement.style.setProperty('--gf-offline-h', on ? (b.offsetHeight || 40) + 'px' : '0px');
    try { window.dispatchEvent(new Event('gf-offline-change')); } catch (_) {}
  }
  function isOffline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  /* A critical fetch failed: show the banner when we are (or look) offline, plus a toast naming the layer. */
  function reportFetchFail(what, err) {
    var off = isOffline() || (err && /Failed to fetch|NetworkError|offline|504/i.test(String(err.message || err)));
    if (off) setOffline(true, offlineMsg);
    toast((off ? 'Offline — ' : 'Could not load ') + what + (off ? ' is not cached on this device yet.' : '. Try again when you have signal.'), { kind: 'error', id: 'fetch-' + what });
  }
  function initOfflineWatch() {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    var go = function () { setOffline(isOffline(), isOffline() ? offlineMsg : null); };
    window.addEventListener('offline', function () { setOffline(true, offlineMsg); });
    window.addEventListener('online', function () { setOffline(false); toast('Back online.', { kind: 'ok', id: 'net', ms: 3000 }); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  }
  initOfflineWatch();
  /* H1 (20261227a): the service worker precaches only small app shells. Once it is active, hand it the
     same-origin files this page actually used so they work offline next time (no extra datasets). */
  function warmServiceWorker() {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker || !G.performance || !performance.getEntriesByType) return;
    navigator.serviceWorker.ready.then(function (reg) {
      var origin = location.origin;
      var urls = performance.getEntriesByType('resource').map(function (e) { return e.name; })
        .filter(function (u) { return u.indexOf(origin + '/') === 0 && !/\/proxy\//.test(u); });
      urls.push(location.href.split('#')[0]);
      if (reg.active) reg.active.postMessage({ type: 'gf-warm', urls: urls.slice(0, 400) });
    }).catch(function () {});
  }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('load', function () { setTimeout(warmServiceWorker, 4000); });

  /* 20261227a: graceful imagery tile-error handling. A failed aerial tile (no signal, server hiccup) never blanks the
     map silently: errors are counted per source (window.__gfImgErr) and the user gets one plain toast per source. */
  function watchImageryErrors(map) {
    if (!map || !map.on || map.__gfImgWatch) return;
    map.__gfImgWatch = true;
    var errs = G.__gfImgErr = G.__gfImgErr || {}, told = {};
    map.on('error', function (e) {
      var sid = e && e.sourceId;
      if (!sid || !/^base-(sat|qaer|nsw_img)$/.test(sid)) return;
      errs[sid] = (errs[sid] || 0) + 1;
      if (navigator.onLine === false || isOffline()) return; // the offline banner already explains missing tiles
      if (errs[sid] >= 4 && !told[sid]) {
        told[sid] = true;
        toast('Some aerial imagery tiles could not load here. Tiles you viewed before still show from the offline cache; try another base layer if this area stays blank.', { kind: 'info', id: 'img-' + sid });
      }
    });
  }

  G.gfEngine = {
    VERSION: VERSION,
    QG: QG,
    QI: QI,
    SIXP: SIXP,
    PGW: PGW,
    SGW: SGW,
    ATTR_QLD: ATTR_QLD,
    ATTR_NSW: ATTR_NSW,
    ATTR_DPIRD: ATTR_DPIRD,
    ATTR_SIX: ATTR_SIX,
    REGIONS: REGIONS,
    BASES: BASES,
    DEM: DEM,
    QPWS_AMBER_DYNAMIC: QPWS_AMBER_DYNAMIC,
    srcAttr: srcAttr,
    wmsT: wmsT,
    ras: ras,
    arcExport: arcExport,
    ensureAvoidHatchImage: ensureAvoidHatchImage,
    haversineKm: haversineKm,
    routeDistanceKm: routeDistanceKm,
    computeRegionCredits: computeRegionCredits,
    renderSuiteSwitcherHtml: renderSuiteSwitcherHtml,
    toast: toast,
    gpsErrorMessage: gpsErrorMessage,
    setOffline: setOffline,
    isOffline: isOffline,
    reportFetchFail: reportFetchFail,
    warmServiceWorker: warmServiceWorker,
    watchImageryErrors: watchImageryErrors,
    SAT_REAL_MAXZOOM: SAT_REAL_MAXZOOM,
    QAER_REAL_MAXZOOM: QAER_REAL_MAXZOOM,
    NSWIMG_REAL_MAXZOOM: NSWIMG_REAL_MAXZOOM
  };
})(typeof window !== 'undefined' ? window : globalThis);
