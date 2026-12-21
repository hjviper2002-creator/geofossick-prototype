/* GeoFossick Suite — Shared Core Map, Terrain, Tenure & Avoid Engine (v=20261222b).
   Shared by GeoFossick (index.html) and Outdoor Adventure Oz (nav.html).
   Provides canonical government service endpoints, base layers, DEM config, amber-only tenure rendering,
   red/black Avoid hatch pattern, region-aware attribution, and the subtle suite switcher. */
(function (G) {
  'use strict';

  var VERSION = (G.gfRules && G.gfRules.VERSION) || '20261222b';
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
    return {
      type: 'raster',
      tiles: Array.isArray(tiles) ? tiles : [tiles],
      tileSize: o.tileSize || 256,
      maxzoom: o.maxzoom || 19,
      attribution: srcAttr(o.attr) || ''
    };
  }

  function arcExport(svc, layers, extra) {
    return svc + '/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&layers=show:' +
      layers + '&format=png32&transparent=true&dpi=96&f=image' + (extra || '');
  }

  /* Standing invariant: QLD Protected Areas & Forests MUST be drawn amber (#d97b00), never green. */
  var QPWS_AMBER_DYNAMIC = '&dynamicLayers=%5B%7B%22id%22%3A10%2C%22source%22%3A%7B%22type%22%3A%22mapLayer%22%2C%22mapLayerId%22%3A10%7D%2C%22drawingInfo%22%3A%7B%22renderer%22%3A%7B%22type%22%3A%22simple%22%2C%22symbol%22%3A%7B%22type%22%3A%22esriSFS%22%2C%22style%22%3A%22esriSFSSolid%22%2C%22color%22%3A%5B255%2C176%2C0%2C64%5D%2C%22outline%22%3A%7B%22type%22%3A%22esriSLS%22%2C%22style%22%3A%22esriSLSSolid%22%2C%22color%22%3A%5B217%2C123%2C0%2C255%5D%2C%22width%22%3A1.5%7D%7D%7D%2C%22showLabels%22%3Atrue%7D%7D%5D';

  var BASES = {
    sat: { name: 'Satellite (Esri World Imagery)', src: ras('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attr: 'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community' }) },
    qaer: { name: 'QLD aerial (State imagery program)', src: ras(QI + 'Basemaps/LatestStateProgram_AllUsers/ImageServer/tile/{z}/{y}/{x}', { maxzoom: 19, attr: ATTR_QLD }) },
    qrel: { name: 'QLD Relief basemap', src: ras(QG + 'Basemaps/QldMap_Relief/MapServer/tile/{z}/{y}/{x}', { maxzoom: 18, attr: ATTR_QLD }) },
    otm: { name: 'OpenTopoMap (contours/topo)', src: ras('https://tile.opentopomap.org/{z}/{x}/{y}.png', { maxzoom: 17, attr: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)' }) },
    nsw_topo: { name: 'NSW Topographic map (Spatial Services, NSW only)', src: ras(SIXP + 'NSW_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxzoom: 16, attr: ATTR_SIX }) },
    nsw_img: { name: 'NSW imagery (Spatial Services, NSW only)', src: ras(SIXP + 'NSW_Imagery/MapServer/tile/{z}/{y}/{x}', { maxzoom: 20, attr: ATTR_SIX }) },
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
    var q = 0, nw = 0;
    for (var i = 0; i <= 4; i++) {
      for (var j = 0; j <= 4; j++) {
        var p = [w + (e - w) * i / 4, s + (n - s) * j / 4];
        if ((G.gfNSW && G.gfNSW.inCorridor(p)) || p[1] < -28.88) nw++;
        else q++;
      }
    }
    var r = nw && q ? 'both' : nw ? 'nsw' : 'qld';
    return { region: r, text: r === 'both' ? GOV.qld + ' · ' + GOV.nsw : GOV[r] };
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
    renderSuiteSwitcherHtml: renderSuiteSwitcherHtml
  };
})(typeof window !== 'undefined' ? window : globalThis);
