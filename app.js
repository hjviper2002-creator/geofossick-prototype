/* GeoFossick phase-1 prototype. Plain static MapLibre GL JS app; every overlay is pulled LIVE from a government service.
   Endpoints are the ones verified in ../DATA_SOURCES.md. */
const QG = 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/';
const QI = 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/';
const REGIONS = [
  ['Sunshine Coast / Palmwoods', [152.96, -26.69], 11],
  ['Gympie goldfield',           [152.67, -26.19], 11.5],
  ['Mary Valley',               [152.67, -26.43], 11],
  ['Stanthorpe / Granite Belt', [151.93, -28.65], 10.5],
  ['SE Queensland (all)',       [152.5, -27.3], 7],
  ['Tenterfield / NSW corridor', [152.0, -28.93], 10.5], /* 20261216d: about 50 km south of Stanthorpe into NSW */
  ["Queensland (all)", [145.6, -22.0], 4.3],
  ["Cairns / Far North", [145.7, -16.88], 10],
  ["Atherton Tablelands", [145.48, -17.27], 10.5],
  ["Cape York / Weipa", [142.0, -12.6], 10],
  ["Charters Towers", [146.26, -20.08], 10.5],
  ["Anakie / Rubyvale gemfields", [147.74, -23.55], 10.5],
  ["Longreach", [144.25, -23.44], 10],
  ["Mount Isa", [139.49, -20.73], 10.5],
  ["Normanton / Gulf", [141.08, -17.67], 10],
  ["Rockhampton", [150.51, -23.38], 10],
];
const ATTR_QLD = '© State of Queensland (DNRMMRRD / DES / RDMW), CC BY 4.0';
/* 20261227a: QLD/NSW government credits are shown by the region-aware credits line (setGov), not per source */
const srcAttr = a => (a === ATTR_QLD || /^© (State of New South Wales|Spatial Services)/.test(a || '')) ? undefined : a;
/* 20261216d NSW corridor sources (licences checked 16 Dec 2026: data.nsw.gov.au catalogue 'Creative Commons Attribution'; GSNSW services AccessConstraints CC-BY-4.0) */
const SIXP = 'https://maps.six.nsw.gov.au/arcgis/rest/services/public/', PGW = 'https://public-gs.geoscience.nsw.gov.au/geoserver/ows', SGW = 'https://gs-seamless.geoscience.nsw.gov.au/geoserver/ows';
const ATTR_NSW = '© State of New South Wales (NSW Resources, Spatial Services, DCCEEW), CC BY 4.0', ATTR_DPIRD = '© State of New South Wales (DPIRD Forest Science), CC BY 4.0', ATTR_SIX = '© Spatial Services, NSW Department of Customer Service, CC BY 4.0';
const wmsT = (base, layers) => base + '?service=WMS&version=1.3.0&request=GetMap&layers=' + layers + '&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=512&height=512&format=image/png&transparent=true';
const ras = (tiles, o = {}) => Object.assign({ type: 'raster', tiles: Array.isArray(tiles) ? tiles : [tiles], tileSize: o.tileSize || 256, maxzoom: o.maxzoom || 19, attribution: srcAttr(o.attr) || '' }, o.bounds ? { bounds: o.bounds } : {});
/* 20261227a high-zoom imagery fix: aerial sources stop at their highest REAL zoom and MapLibre overzooms real imagery to z22.
   Esri World Imagery returns a grey "Map data not yet available" placeholder at z19+ in rural SEQ, so it is clamped to z18;
   QLD / NSW state imagery is clipped to its state with source bounds. Same constants as core/engine.js. */
const SAT_REAL_MAXZOOM = 18, QAER_REAL_MAXZOOM = 19, NSWIMG_REAL_MAXZOOM = 20, QLD_BOUNDS = [137.9, -29.2, 153.6, -9.0], NSW_BOUNDS = [140.9, -37.6, 153.7, -28.1];
const BASES = {
  sat:   { name: 'Satellite (Esri World Imagery)', src: ras('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxzoom: SAT_REAL_MAXZOOM, attr: 'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community' }) },
  qaer:  { name: 'QLD aerial (State imagery program)', src: ras(QI + 'Basemaps/LatestStateProgram_AllUsers/ImageServer/tile/{z}/{y}/{x}', { maxzoom: QAER_REAL_MAXZOOM, bounds: QLD_BOUNDS, attr: '© State of Queensland; © Planet Labs Netherlands B.V. under licence from Planet and Geoplex; CC BY-NC 4.0' }) },
  qtopo: { name: 'QLD Topographic basemap', src: ras(QG + 'Basemaps/QldMap_Topo/MapServer/tile/{z}/{y}/{x}', { maxzoom: 18, attr: ATTR_QLD }) },
  qrel:  { name: 'QLD Relief basemap', src: ras(QG + 'Basemaps/QldMap_Relief/MapServer/tile/{z}/{y}/{x}', { maxzoom: 18, attr: ATTR_QLD }) },
  otm:   { name: 'OpenTopoMap (topo, online only)', src: ras('https://tile.opentopomap.org/{z}/{x}/{y}.png', { maxzoom: 17, attr: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)' }) },
  nsw_topo: { name: 'NSW Topographic map (Spatial Services, NSW only)', src: ras(SIXP + 'NSW_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxzoom: 16, bounds: NSW_BOUNDS, attr: ATTR_SIX }) },
  nsw_img:  { name: 'NSW imagery (Spatial Services, NSW only)', src: ras(SIXP + 'NSW_Imagery/MapServer/tile/{z}/{y}/{x}', { maxzoom: NSWIMG_REAL_MAXZOOM, bounds: NSW_BOUNDS, attr: ATTR_SIX }) },
  hill:  { name: 'Hillshade (Esri World Hillshade)', src: ras('https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}', { maxzoom: 16, attr: 'Sources: Esri, Vantor, Airbus DS, USGS, NGA, NASA, CGIAR and others' }) },
  dem:   { name: 'Terrain shading (live from DEM tiles)', hillshade: true },
  none:  { name: 'None (plain background)', none: true },
};
const DEM = { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 15, encoding: 'terrarium', attribution: 'Terrain: Mapzen/AWS Terrain Tiles (SRTM, GA, USGS 3DEP etc.)' };

const arcExport = (svc, layers, extra = '') => `${svc}/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&layers=show:${layers}&format=png32&transparent=true&dpi=96&f=image${extra}`;
const geomQ = (b) => `geometry=${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects`;
const POPFIELDS_SKIP = /^(shape|objectid|fid|globalid|st_area|st_length|st_perimeter)/i;
const OVERLAYS = [
  { id: 'geology', name: 'GSQ detailed surface geology (1:100k)', kind: 'export', opacity: .45, minzoom: 8,
    url: arcExport(QG + 'GeoscientificInformation/GeologyDetailed/MapServer', '15'), svc: QG + 'GeoscientificInformation/GeologyDetailed/MapServer', idLayers: '15', on: true,
    attr: ATTR_QLD, title: 'Geology (GSQ Detailed 1:100k)' },
  { id: 'minocc', name: 'GSQ mineral occurrences & mines (MinOcc)', kind: 'query', minzoom: 9, on: true,
    url: QG + 'GeoscientificInformation/MiningResources/MapServer/12', fields: 'occur_name,main_commodity,all_commodities,mine_status,site_type,work_extent,deposit_size,loc_accuracy,site_locality',
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 3, 15, 8], 'circle-color': '#e8590c', 'circle-stroke-width': 1, 'circle-stroke-color': '#fff' }, label: 'main_commodity', attr: ATTR_QLD },
  { id: 'fossick', name: 'Designated fossicking areas (Mines admin areas)', kind: 'fossick', on: true, attr: ATTR_QLD },
  { id: 'amp', name: 'Abandoned mine openings & workings (AMP)', kind: 'export', opacity: .95, minzoom: 10,
    url: arcExport(QG + 'GeoscientificInformation/AbandonedMines/MapServer', '45,75,63,110'), svc: QG + 'GeoscientificInformation/AbandonedMines/MapServer', idLayers: '45,75,63,110', attr: ATTR_QLD,
    note: 'raster: server rejects spatial queries on layer 45' },
  { id: 'tenure', name: 'Mining tenure (EPM / MDL / claims / ML)', kind: 'export', opacity: .6, minzoom: 8,
    url: arcExport(QG + 'Economy/CurrentQldResourceAuthorities/MapServer', '40,80,100,120'), svc: QG + 'Economy/CurrentQldResourceAuthorities/MapServer', idLayers: '40,80,100,120', attr: ATTR_QLD },
  { id: 'parks', name: 'Protected areas & forests (QPWS)', kind: 'export', opacity: .5, minzoom: 7,
    url: arcExport(QG + 'Environment/ParksTerrestrialProtectedAreas/MapServer', '10', '&dynamicLayers=%5B%7B%22id%22%3A10%2C%22source%22%3A%7B%22type%22%3A%22mapLayer%22%2C%22mapLayerId%22%3A10%7D%2C%22drawingInfo%22%3A%7B%22renderer%22%3A%7B%22type%22%3A%22simple%22%2C%22symbol%22%3A%7B%22type%22%3A%22esriSFS%22%2C%22style%22%3A%22esriSFSSolid%22%2C%22color%22%3A%5B255%2C176%2C0%2C64%5D%2C%22outline%22%3A%7B%22type%22%3A%22esriSLS%22%2C%22style%22%3A%22esriSLSSolid%22%2C%22color%22%3A%5B217%2C123%2C0%2C255%5D%2C%22width%22%3A1.5%7D%7D%7D%2C%22showLabels%22%3Atrue%7D%7D%5D'), /* amber renderer: protected land is never drawn green */ svc: QG + 'Environment/ParksTerrestrialProtectedAreas/MapServer', idLayers: '10', attr: ATTR_QLD },
  { id: 'avoid', name: 'Avoid zones: no-go for routing (Defence, prohibited areas, open mine shafts)', kind: 'avoid', layers: ['av-fill', 'av-casing', 'av-line', 'av-line2'], attr: 'Geoscience Australia; State of Queensland (CC BY 4.0)' },
  { id: 'streams', name: 'Watercourses (QLD hydrography)', kind: 'export', opacity: .9, minzoom: 11,
    url: arcExport(QG + 'InlandWaters/WaterCoursesAndBodies/MapServer', '33,22,23'), svc: QG + 'InlandWaters/WaterCoursesAndBodies/MapServer', idLayers: '33,22,23', attr: ATTR_QLD },
  { id: 'trails', name: 'QPWS walking tracks', kind: 'export', opacity: .9, minzoom: 11,
    url: arcExport(QG + 'Environment/ParksTerrestrialProtectedAreas/MapServer', '5,6'), svc: QG + 'Environment/ParksTerrestrialProtectedAreas/MapServer', idLayers: '5,6', attr: ATTR_QLD },
  { id: 'canopy', name: 'Tree Canopy Height (m, WRI/Meta, CC BY 4.0)', kind: 'tile', tileSize: 256, opacity: .75, minzoom: 12, srcMax: 14, bounds: [151.85, -28.75, 153.00, -26.10], url: 'gfcan://{z}/{x}/{y}', resampling: 'nearest',
    attr: 'Tree canopy height: High Resolution Canopy Height Maps by WRI and Meta (CC BY 4.0), imagery (c) Maxar' },
  { id: 're', name: 'Forest Type & Trees (QLD Regional Ecosystems)', kind: 'export', opacity: .5, minzoom: 12.5, noIdentify: true,
    url: arcExport('https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Biota/RegionalEcosystemMapping/MapServer', '7'), svc: 'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Biota/RegionalEcosystemMapping/MapServer', idLayers: '2',
    attr: 'Regional ecosystems and broad vegetation groups (c) State of Queensland (Queensland Herbarium), CC BY 4.0' },
  { id: 'hotspot', name: 'Ranked hotspots (estimates)', kind: 'hot', hk: 'hotspot', on: true, attr: 'GeoFossick ranked hotspot model (inferred, prototype data)' },
  { id: 'unworked', name: 'Unworked ground (estimates)', kind: 'hot', hk: 'unworked', on: true, attr: 'GeoFossick unworked-ground model (inferred, prototype data)' },
  { id: 'roads', name: 'Roads', kind: 'tile', tileSize: 256, opacity: .85, on: true, url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', attr: 'Esri, HERE, Garmin, (c) OpenStreetMap contributors' },
  { id: 'bh', name: 'GSQ mineral boreholes', kind: 'query', minzoom: 9,
    url: QG + 'GeoscientificInformation/Boreholes/MapServer/6', fields: '*',
    paint: { 'circle-radius': 4, 'circle-color': '#1971c2', 'circle-stroke-width': 1, 'circle-stroke-color': '#fff' }, attr: ATTR_QLD },
  { id: 'gamin', name: 'Geoscience Australia mineral occurrences (WFS)', kind: 'wfs', minzoom: 9,
    url: 'https://services.ga.gov.au/gis/earthresource/ows', typeName: 'ama:MineralOccurrences',
    paint: { 'circle-radius': 4, 'circle-color': '#7048e8', 'circle-stroke-width': 1, 'circle-stroke-color': '#fff' }, attr: 'Geoscience Australia, CC BY 4.0' },
  { id: 'towns', name: 'Townships (town & place names)', kind: 'tile', tileSize: 256, opacity: 1, on: true, url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', attr: 'Esri, HERE, Garmin, (c) OpenStreetMap contributors, and the GIS user community' },
  /* ---- 20261216d NSW corridor (GSQ stops at the border) ---- */
  { id: 'nsw_geol', name: 'NSW Seamless Geology (GSNSW)', kind: 'tile', tileSize: 512, opacity: .45, minzoom: 8, url: wmsT(SGW, 'geology:rock_units_nsw'), attr: ATTR_NSW },
  { id: 'nsw_minocc', name: 'NSW mineral occurrences (GSNSW)', kind: 'wfs', minzoom: 9, url: PGW, typeName: 'mineral-occurrence:mineral_occurrence',
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 3, 15, 8], 'circle-color': '#e8590c', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#2b2b2b' }, attr: ATTR_NSW },
  { id: 'nsw_drill', name: 'NSW mineral drillholes (GSNSW)', kind: 'wfs', minzoom: 10, url: PGW, typeName: 'drilling:drilling_drillholes_minerals',
    paint: { 'circle-radius': 4, 'circle-color': '#1971c2', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#2b2b2b' }, attr: ATTR_NSW },
  { id: 'nsw_titles', name: 'NSW exploration & mining titles (GSNSW)', kind: 'tile', tileSize: 512, opacity: .6, minzoom: 8, url: wmsT(PGW, 'mining-and-exploration:titles_title_granted,mining-and-exploration:titles_title_applications'), attr: ATTR_NSW },
  { id: 'active_mines', name: 'Active mines & quarries (operating + care and maintenance, QLD) — no entry', kind: 'gj', style: 'mines', url: 'data/active_mines_quarries.geojson', attr: 'Active mines & quarries: © State of Queensland (GSQ MinOcc), CC BY 4.0' },
  { id: 'nsw_tenure', name: 'NSW protected land: NPWS estate & State forests (amber)', kind: 'gj', style: 'tenure', url: 'data/nsw/tenure_nsw.geojson', attr: ATTR_NSW },
  { id: 'nsw_landten', name: 'NSW Land Tenure (DPIRD, Dec 2024): parks, State forest, Crown, leasehold, private (amber)', kind: 'gj', style: 'landten', url: 'data/nsw/landtenure_nsw.geojson', attr: ATTR_DPIRD },
  { id: 'nsw_lga', name: 'Tenterfield Shire (NSW download region)', kind: 'gj', style: 'outline', url: 'data/nsw/tenterfield_lga.geojson', attr: ATTR_SIX },
  { id: 'nsw_hydro', name: 'NSW watercourses & waterfalls (Spatial Services)', kind: 'export', opacity: .9, minzoom: 11,
    url: arcExport(SIXP + 'NSW_Hydrography/MapServer', '1,3'), svc: SIXP + 'NSW_Hydrography/MapServer', idLayers: '1,3', attr: ATTR_SIX },
  { id: 'nsw_poi', name: 'NSW points of interest (lookouts, camping, waterfalls)', kind: 'gj', style: 'poi', url: 'data/nsw/poi_nsw.geojson', attr: ATTR_SIX },
];
// layer-menu categories: [id, title, open by default, overlay ids in menu order]
const CATS = [
  ['hot', 'Hotspots', true, ['hotspot', 'unworked']],
  ['geo', 'Geology & minerals', false, ['geology', 'minocc', 'bh', 'gamin', 'amp', 'active_mines', 'nsw_geol', 'nsw_minocc', 'nsw_drill']],
  ['land', 'Land & access', false, ['fossick', 'tenure', 'parks', 'avoid', 'nsw_tenure', 'nsw_landten', 'nsw_titles', 'nsw_lga']],
  ['water', 'Water & tracks', false, ['streams', 'trails', 'nsw_hydro', 'nsw_poi']],
  ['veg', 'Trees & vegetation', false, ['canopy', 're']],
  ['ref', 'Reference', true, ['roads', 'towns']],
  ['haz', 'Hazards', false, []],
];
const lsGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

const map = window.map = new maplibregl.Map({
  container: 'map', center: REGIONS[4][1], zoom: REGIONS[4][2], maxPitch: 80,
  style: { version: 8, sources: {}, glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf', layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e9e4d8' } }] },
  attributionControl: false,
});
// Survey Sheet (v=20261213a): credits live in the margin under the map frame, one line + Source toggle, never over the map
(() => { const ac = new maplibregl.AttributionControl({ compact: false }); map.addControl(ac, 'bottom-left');
  const slot = document.getElementById('gf-mg-attr'), mg = document.getElementById('gf-margin');
  const move = () => { const el = map.getContainer().querySelector('.maplibregl-ctrl-attrib'); if (el && slot && el.parentNode !== slot) { slot.appendChild(el); } };
  move(); map.once('load', move);
  /* 20261227a: region-aware government credit. NSW wording in the NSW corridor, QLD wording elsewhere, both when the view straddles the border. Updated on moveend only (no polling). */
  const GOV = { qld: ATTR_QLD, nsw: '© State of New South Wales (NSW Resources, Spatial Services, DCCEEW, DPIRD), CC BY 4.0' };
  const govRegion = () => { const b = map.getBounds(), w = b.getWest(), e = b.getEast(), s0 = b.getSouth(), n0 = b.getNorth(); let q = 0, n = 0;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const p = [w + (e - w) * i / 4, s0 + (n0 - s0) * j / 4]; if ((window.gfNSW && gfNSW.inCorridor(p)) || p[1] < -29.12) n++; else q++; }
    return n && q ? 'both' : n ? 'nsw' : 'qld'; };
  const setGov = () => { const r = govRegion(), t = r === 'both' ? GOV.qld + ' · ' + GOV.nsw : GOV[r]; window.gfCredits = { region: r, text: t };
    if (ac.options && typeof ac._updateAttributions === 'function') { if (ac.options.customAttribution !== t) { ac.options.customAttribution = t; ac._updateAttributions(); } }
    if (slot) slot.dataset.gov = r; };
  /* QLD-only source credits (e.g. the local GSQ MinOcc copy) are dropped from a pure NSW view and NSW-only ones from a pure QLD view; a straddling view keeps both */
  if (typeof ac._updateAttributions === 'function') { const upd = ac._updateAttributions.bind(ac); ac._updateAttributions = function () { upd(); const el = this._innerContainer, r = window.gfCredits && gfCredits.region; if (!el || !r || r === 'both') return;
    const bad = r === 'nsw' ? /State of Queensland/ : /State of New South Wales|Spatial Services, NSW/, parts = el.innerHTML.split(' | '), keep = parts.filter(x => !bad.test(x)); if (keep.length !== parts.length) el.innerHTML = keep.join(' | '); }; }
  map.on('load', setGov); map.on('moveend', setGov);
  if (slot && !slot.querySelector('.gf-mg-src')) { const b = document.createElement('button'); b.type = 'button'; b.className = 'gf-mg-src'; b.setAttribute('aria-expanded', 'false'); b.innerHTML = 'Source <span aria-hidden="true">▸</span>';
    b.onclick = () => { const o = slot.classList.toggle('open'); b.setAttribute('aria-expanded', String(o)); b.innerHTML = 'Source <span aria-hidden="true">' + (o ? '▾' : '▸') + '</span>'; }; slot.appendChild(b); }
  if (mg && window.ResizeObserver) { let last = 0; new ResizeObserver(() => { const h = Math.ceil(mg.getBoundingClientRect().height) + 4; if (h !== last) { last = h; document.documentElement.style.setProperty('--gf-mg', h + 'px'); requestAnimationFrame(() => map.resize()); } }).observe(mg); }
})();
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
const gfGeo = new maplibregl.GeolocateControl({ trackUserLocation: true }); map.addControl(gfGeo, 'top-right');
// C4 (20261227a): a denied or failed GPS fix is shown on screen, not just in a tooltip
gfGeo.on('error', e => { if (window.gfEngine && window.gfEngine.toast) window.gfEngine.toast(window.gfEngine.gpsErrorMessage(e), { kind: 'error', id: 'gps' }); });
// once denied, MapLibre disables the button (tooltip only): a tap on it still explains what to do
(() => { const box = gfGeo._container; if (!box) return; const hint = () => { const b = box.querySelector('.maplibregl-ctrl-geolocate'); if (b && b.disabled && window.gfEngine && window.gfEngine.toast) window.gfEngine.toast('Location permission denied — enable GPS in browser settings to centre on your position.', { kind: 'error', id: 'gps' }); }; box.addEventListener('pointerup', hint); })();
gfGeo.on('outofmaxbounds', () => { if (window.gfEngine && window.gfEngine.toast) window.gfEngine.toast('Your GPS position is outside the map area.', { kind: 'warn', id: 'gps' }); });

const stat = {};            // overlay id -> state
const ovById = id => OVERLAYS.find(x => x.id === id);
const belowZoom = o => !!(o && o.minzoom && map.getZoom() < o.minzoom);
// a layer that is switched on but can't draw at this zoom never shows green: hollow grey "zoom in" dot instead
const dotState = id => { const s = stat[id]; return (s === 'ok' || s === 'loading') && belowZoom(ovById(id)) ? 'zoom' : s; };
function paintDot(id) { const d = document.querySelector(`#dot-${id}`); if (!d) return; const s = dotState(id); d.className = 'dot ' + s; if (s === 'zoom') d.title = 'On, but zoom in to level ' + ovById(id).minzoom + ' to see it'; }
const setStat = (id, s) => { stat[id] = s; paintDot(id); renderStatus(); };
const renderStatus = () => { const e = document.getElementById('status'); if (e) e.innerHTML = Object.keys(stat).map(k => { const v = dotState(k); return `${k}: ${v === 'zoom' ? 'zoom in (z≥' + ovById(k).minzoom + ')' : v}`; }).join(' · '); };
let baseId = 'sat';

function setBase(id) {
  baseId = id;
  for (const k in BASES) {
    if (BASES[k].none) continue;
    if (BASES[k].hillshade) { map.setLayoutProperty('base-dem', 'visibility', k === id ? 'visible' : 'none'); map.setLayoutProperty('base-dem-bg', 'visibility', k === id ? 'visible' : 'none'); }
    else map.setLayoutProperty('base-' + k, 'visibility', k === id ? 'visible' : 'none');
  }
  const n = document.getElementById('baseName'); if (n) n.textContent = BASES[id].name;
  if (window.__gfQuickRail) window.__gfQuickRail.syncExternalBase(id);
  keyRefresh();
}
window.setBase = setBase;
window.getBaseId = () => baseId;
function buildUI() {
  const j = document.getElementById('jump');
  REGIONS.forEach(([n, c, z]) => { const b = document.createElement('button'); b.textContent = n; b.onclick = () => map.flyTo({ center: c, zoom: z, pitch: document.getElementById('t3d').checked ? 60 : 0, duration: 1500 }); j.appendChild(b); });
  const bs = document.getElementById('bases');
  for (const k in BASES) { const l = document.createElement('label'); l.className = 'row'; l.innerHTML = `<input type="radio" name="base" value="${k}" ${k === 'sat' ? 'checked' : ''}> ${BASES[k].name}`; l.firstChild.onchange = () => setBase(k); bs.appendChild(l); }
  const bsec = document.getElementById('baseSec'), bs0 = lsGet('gf-cat-base');
  bsec.open = bs0 === '1'; bsec.addEventListener('toggle', () => lsSet('gf-cat-base', bsec.open ? '1' : '0'));
  document.getElementById('baseName').textContent = BASES[baseId].name;
  const os = document.getElementById('overlays');
  CATS.forEach(([cid, title, defOpen, ids]) => {
    const d = document.createElement('details'); d.className = 'cat'; d.dataset.cat = cid;
    const st0 = lsGet('gf-cat-' + cid); d.open = st0 === null ? defOpen : st0 === '1';
    d.innerHTML = `<summary>${title}</summary><div class="cat-body" id="cat-body-${cid}"></div>`;
    d.addEventListener('toggle', () => lsSet('gf-cat-' + cid, d.open ? '1' : '0'));
    os.appendChild(d); const body = d.querySelector('.cat-body');
    ids.forEach(id => {
      const o = ovById(id);
      const l = document.createElement('label'); l.className = 'row'; l.dataset.ov = o.id;
      l.innerHTML = `<span class="dot" id="dot-${o.id}"></span><input type="checkbox" ${o.on ? 'checked' : ''}><span class="n">${o.name}${o.minzoom ? ` <i class="small">(z≥${o.minzoom})</i><i class="zh">zoom in to see</i>` : ''}</span>` + ((o.kind === 'export' || o.kind === 'tile') ? `<input type="range" min="0.1" max="1" step="0.05" value="${o.opacity}">` : '');
      l.querySelector('input[type=checkbox]').onchange = e => toggle(o, e.target.checked);
      const r = l.querySelector('input[type=range]'); if (r) r.oninput = e => map.setPaintProperty('ov-' + o.id, 'raster-opacity', +e.target.value);
      body.appendChild(l);
      if (o.id === 'unworked') body.appendChild(hotLegend());
    });
    // H3 (20261227a): the hosted bushfire overlay needed a server proxy and always errored on GitHub Pages.
    // Official live incident maps open externally instead (no fabricated or stale hazard polygons on our map).
    if (cid === 'haz') body.innerHTML = '<p class="small gf-ext-note">Live bushfire and hazard incidents open on the official sites (external, need a connection):</p>' +
      '<a class="gf-ext-link" href="https://www.fire.qld.gov.au/Current-Incidents" target="_blank" rel="noopener">Queensland Fire Department: Current Incidents <span aria-hidden="true">↗</span><span class="gf-sr"> (opens external site)</span></a>' +
      '<a class="gf-ext-link" href="https://www.rfs.nsw.gov.au/fire-information/fires-near-me" target="_blank" rel="noopener">NSW RFS: Fires Near Me <span aria-hidden="true">↗</span><span class="gf-sr"> (opens external site)</span></a>';
  });
  document.getElementById('t3d').onchange = e => {
    if (e.target.checked) { map.setTerrain({ source: window.gfVeg ? gfVeg.terrainSource() : 'dem', exaggeration: 1.4 }); map.easeTo({ pitch: 60 }); } else { map.setTerrain(null); map.easeTo({ pitch: 0 }); }
    keyRefresh();
  };
  document.getElementById('keyToggle').onclick = () => (keySheet && keySheet.style.display === 'block') ? closeKey() : openKey();
}
// rows whose layer can't draw at this zoom are greyed with a "zoom in to see" hint
function updateZoom() {
  const z = map.getZoom();
  OVERLAYS.forEach(o => {
    if (!o.minzoom) return;
    const row = document.querySelector(`.row[data-ov="${o.id}"]`), below = z < o.minzoom;
    if (row) { row.classList.toggle('below-zoom', below); row.title = below ? `Zoom in to level ${o.minzoom} to see this layer (now ${z.toFixed(1)})` : ''; }
    paintDot(o.id);
  });
  renderStatus(); keyRefresh();
}
function updateHotLegend() { const e = document.getElementById('hot-legend'); if (e) e.style.display = OVERLAYS.some(o => o.kind === 'hot' && o.visible) ? '' : 'none'; }
function vis(o, on) { (o.layers || ['ov-' + o.id]).forEach(l => map.getLayer(l) && map.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none')); }
function toggle(o, on) { if (o.kind === 'avoid') { o.visible = on; const go = () => window.gfAvoid.show(on).then(() => setStat(o.id, on ? 'ok' : 'off')).catch(() => setStat(o.id, 'err')); if (window.gfAvoid) go(); else { const s = document.createElement('script'); s.src = 'avoid.js?v=20270102a'; s.onload = go; document.head.appendChild(s); } keyRefresh(); return; } o.visible = on; vis(o, on); if (!on) setStat(o.id, 'off'); else { setStat(o.id, o.kind === 'hot' ? 'ok' : 'loading'); if (o.kind !== 'export' && o.kind !== 'tile' && o.kind !== 'hot') refresh(o); } updateHotLegend(); keyRefresh(); if (window.gfSearchOnToggle) window.gfSearchOnToggle(); }

async function fetchJSON(u, o) { const r = await fetch(u, o); if (!r.ok) throw new Error(u + ' HTTP ' + r.status); return r.json(); }
const ctrl = {};
async function refresh(o) {
  if (!o.visible || o.kind === 'avoid') return;
  if (o.kind === 'gj') { /* 20261216d bundled NSW layer: one fetch on first toggle, no polling */ if (o.loaded) { setStat(o.id, 'ok'); return; } setStat(o.id, 'loading');
    try { const gj = await fetchJSON(o.url + '?v=20270102a'); map.getSource('ov-' + o.id).setData(gj); o.loaded = true; o.count = gj.features.length; o.meta = gj.meta || null; if (o.id === 'active_mines') window.__activeMinesMeta = Object.assign({ count: o.count }, gj.meta || {}); setStat(o.id, 'ok'); } catch (e) { console.error(o.id, e); setStat(o.id, 'err'); } return; }
  if (o.kind !== 'query' && o.kind !== 'wfs' && o.kind !== 'qfes') return; // fossick/export/tile/hot layers load elsewhere (fixes fossick TypeError on toggle)
  const z = map.getZoom(); if (o.minzoom && z < o.minzoom) { map.getSource('ov-' + o.id)?.setData({ type: 'FeatureCollection', features: [] }); setStat(o.id, 'ok'); return; }
  ctrl[o.id]?.abort(); const ac = ctrl[o.id] = new AbortController(); const b = map.getBounds(); setStat(o.id, 'loading');
  try {
    let gj;
    if (o.kind === 'query') gj = await fetchJSON(`${o.url}/query?f=geojson&where=1%3D1&${geomQ(b)}&outFields=${o.fields}&outSR=4326&resultRecordCount=2000`, { signal: ac.signal });
    else if (o.kind === 'wfs') gj = await fetchJSON(`${o.url}?service=WFS&version=2.0.0&request=GetFeature&typeNames=${o.typeName}&outputFormat=application/json&count=2000&bbox=${b.getSouth()},${b.getWest()},${b.getNorth()},${b.getEast()},urn:ogc:def:crs:EPSG::4326`, { signal: ac.signal });
    else if (o.kind === 'qfes') { if (location.hostname.endsWith('github.io')) { setStat(o.id, 'err'); return; } gj = await fetchJSON('/proxy/qfes', { signal: ac.signal }); }
    map.getSource('ov-' + o.id).setData(gj); o.count = gj.features.length; setStat(o.id, 'ok');
    const d = document.querySelector(`#dot-${o.id}`); if (d) d.title = `${o.count} features in view`;
  } catch (e) { if (e.name !== 'AbortError') { console.error(o.id, e); setStat(o.id, 'err'); } }
}
let fossGJ = null;
async function loadFossick() {
  const o = OVERLAYS.find(x => x.id === 'fossick'); setStat('fossick', 'loading');
  try {
    const base = QG + 'Boundaries/MiningAdministrativeAreas/MapServer/';
    const parts = await Promise.all([[11, 'Fossicking area'], [15, 'Designated fossicking land'], [20, 'General permission area']].map(async ([l, kind]) => {
      const g = await fetchJSON(`${base}${l}/query?f=geojson&where=1%3D1&outFields=parcel_name,lot_plan,status,assess_decis&outSR=4326&maxAllowableOffset=0.0003&geometryPrecision=5`);
      g.features.forEach(f => f.properties.kind = kind); return g.features;
    }));
    fossGJ = { type: 'FeatureCollection', features: parts.flat() };
    map.getSource('ov-fossick').setData(fossGJ); setStat('fossick', o.visible ? 'ok' : 'off');
  } catch (e) { console.error('fossick', e); setStat('fossick', 'err'); }
}

// ---- Ranked hotspots + unworked ground (data/hotspots.geojson, ported from the private app; model output, INFERRED not recorded) ----
const HOT_CONF = ['match', ['get', 'confidence'], 'HIGH', '#ff4d4d', 'MEDIUM', '#ffb000', '#d6d6d6'];
const HOT_BY_ID = {};
const hesc = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hlist = v => { if (typeof v === 'string') { try { v = JSON.parse(v); } catch (_) { v = [v]; } } return Array.isArray(v) ? v : (v ? [v] : []); };
const CONF_COL = { HIGH: '#ff4d4d', MEDIUM: '#ffb000' };
const CONF_TXT = { HIGH: 'High model confidence (estimate)', MEDIUM: 'Medium model confidence (estimate)' };
function hotLegend() {
  const d = document.createElement('div'); d.id = 'hot-legend';
  d.innerHTML = '<b>Hotspot colour key</b>' + [['#ff4d4d', 'Red', 'high-confidence hotspot'], ['#ffb000', 'Amber', 'medium-confidence hotspot'], ['#d6d6d6', 'Grey', 'low-confidence hotspot'], ['#00e0c6', 'Teal', 'unworked ground: similar geology and signals to productive ground, but no recorded workings']]
    .map(([c, n, t]) => '<div class="lg"><i style="background:' + c + '33;border-color:' + c + '"></i><span><b>' + n + '</b> – ' + t + '</span></div>').join('') + '<div class="small">Inferred from geology, drainage and records – a lead, not a recorded find. Tap a cell for the reasoning.</div>' + (window.gfSrc ? gfSrc(['hotspot', 'unworked']) : '');
  return d;
}
function hotHtml(p) { return '<div class="gf-item">' + hotHtml0(p) + (window.gfExplainButton ? window.gfExplainButton(p) : '') + (window.gfTransportSection ? window.gfTransportSection(p) : '') + (window.gfSearchSection ? window.gfSearchSection(p) : '') + (window.gfRouteButton ? window.gfRouteButton(p) : '') + (window.gfTrailRouteButton ? window.gfTrailRouteButton(p) : '') + '<button type="button" class="gf-inspect3d-btn" data-inspect3d="1" data-title="' + hesc((p.material || 'Hotspot') + ' ' + (p.id || '')) + '">⛰ Inspect in 3D</button>' + (window.gfSrc ? gfSrc([p.kind === 'unworked' ? 'unworked' : 'hotspot'].concat(window.gfTransportSection ? ['transport'] : [], window.gfSearch && gfSearch.state ? ['minocc_local'] : [])) : '') + '</div>'; }
// 20261228d lava-flow connectivity (data/lavaflow_connectivity.json): why a flow or creek cell is (or is not) lifted, with source, licence and data_as_of
function lavaLine(p, s) {
  if (!p.lava_group_id && !(s && s.via)) return '';
  const head = p.lava_group_id ? 'Lava: ' + hesc(p.lava_group_id) + (p.lava_field ? ' in ' + hesc(p.lava_field) : '') + ' (field grouping inferred; textbook potential, not recorded here). ' : '';
  if (!s || !s.text) return '<p class="hs-note hs-lava">' + head + '</p>';
  const d = s.delta ? ' <b>+' + s.delta + '</b>' + (s.via ? ' via ' + hesc(s.via) + (s.from_gid ? ' from ' + hesc(s.from_gid) : '') : '') : (s.tenure_guard ? ' (no lift: protected tenure, observe and identify only)' : '');
  return '<p class="hs-note hs-lava" data-lava-via="' + hesc(s.via || '') + '">' + head + 'Connectivity: ' + hesc(s.text) + d + '<br><small class="hs-src">Source: ' + hlist(s.src).map(hesc).join('; ') + ' · Licence: ' + hesc(s.licence || 'CC BY 4.0') + ' · data_as_of ' + hesc(s.data_as_of || '') + ' (MinOcc to July 2020, <span class="gf-stale">stale</span>)</small></p>';
}
// 20261216b: low-weight vegetation stress signal (GA DEA Sentinel-2, scene-dated); display of the delta that build_vegstress_signal.py added to the score
function vegSig(p) { const J = x => { if (typeof x === 'string') { try { return JSON.parse(x); } catch (_) { return null; } } return x; }; const f = J(p.forum_signal), lv = lavaLine(p, J(p.lava_signal)), ff = f && f.delta ? '<p class="hs-note">' + hesc(f.text) + '</p>' : '';
  return vegSig0(p) + lv + ff; }
function vegSig0(p) { let v = p.veg_signal; if (typeof v === 'string') { try { v = JSON.parse(v); } catch (_) { v = null; } } if (!v || !v.covered) return '';
  return '<p class="hs-note hs-veg">Vegetation stress (weak biogeochemical indicator): ' + (v.delta ? '+' + v.delta + ' from ' + v.n + ' zone' + (v.n === 1 ? '' : 's') + (v.st ? ' (' + hesc(v.st) + ')' : '') + ', ' + v.ha + ' ha; ' + hesc(v.text) : hesc(v.text)) + '. Sentinel-2 scene ' + hesc(v.scene) + ((Date.now() - new Date(v.scene + 'T00:00:00Z').getTime()) / 864e5 > 60 ? ' <span class="gf-stale">⚠ STALE: older than 60 days</span>' : '') + '.</p>'; }
function accessFromLegal(ls) {
  const t = ls.join(' | ');
  if (/Designated fossicking|General Permission Area|General permission area/i.test(t)) return 'QLD fossicking rules and licence apply; check specific area conditions';
  if (/National park|Conservation|State forest|Timber Reserve|\(NP\)|\(SF\)|\(CP\)|\(TR\)|Reserve/i.test(t)) return 'Observe and identify only, specimen removal prohibited';
  if (/Private|Freehold|Lease|Mining tenure/i.test(t)) return "Landholder's or leaseholder's permission needed";
  return 'Permission unknown: check tenure and landholder permission before entering or collecting';
}
function hotHtml0(p) {
  const gix = window.gfGrid && gfGrid.indexSync(), sm = gix && gix.meta && gix.meta.sources || {};
  const sourceNames = hlist(p.src).map(k => sm[k] ? sm[k].name : k);
  const truth = '<div class="hs-note" data-estimate="1"><b>Estimate:</b> model prediction, not a recorded find. Scores and confidence are model rankings, not measured probabilities.</div>' +
    /* 20270102a geology H2: a cell without a stored access rule still gets one, derived from its tenure label (never omitted) */
    '<div class="gf-protect" role="note" data-nodismiss="1" style="border-left:4px solid #d97b00;padding:4px"><b>' + hesc(hlist(p.tenure_verbatim).join('; ') || hlist(p.legal).join('; ') || 'Tenure unknown') + '</b><br>' + hesc(p.access_rule || accessFromLegal(hlist(p.legal).concat(hlist(p.legal_detail)))) + '</div>' +
    (p.site_note ? '<div class="gf-protect" role="note" data-nodismiss="1" style="border-left:4px solid #d97b00;padding:4px">' + hesc(p.site_note) + '</div>' : '') +
    (p.legal_detail ? '<details class="small"><summary>Land tenure details</summary>' + hlist(p.legal_detail).map(hesc).join('<br>') + '</details>' : '') +
    (p.confidence_note ? '<div class="small">' + hesc(p.confidence_note) + '</div>' : '') +
    (p.geology_source ? '<div class="small">Geology input: ' + hesc(p.geology_source) + '</div>' : '') +
    ((p.source || p.data_as_of) ? '<div class="small">Source: ' + hesc(p.source || sourceNames.join('; ')) + (p.source && sourceNames.length ? ' (' + hesc(sourceNames.join('; ')) + ')' : '') + ' · Licence: ' + hesc(p.licence || 'see source details') + ' · Data as of: ' + hesc(p.data_as_of || '') + '</div>' : '');
  return truth + hotHtmlBase(p);
}
function hotHtmlBase(p) {
  const conf = p.confidence, ct = CONF_TXT[conf] || 'Low model confidence (estimate)', cc = CONF_COL[conf] || '#9a9a9a';
  const badge = '<span class="hs-badge" style="background:' + cc + '">' + ct + '</span>';
  const kv = rows => '<dl>' + rows.filter(r => r[1] != null && r[1] !== '').map(r => '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>').join('') + '</dl>';
  const li = a => '<ul>' + a.map(x => '<li>' + hesc(x) + '</li>').join('') + '</ul>';
  if (p.kind === 'hotspot') {
    const strm = (p.stream ? hesc(p.stream) : 'unnamed watercourse') + (p.stream_order != null ? ' (order ' + p.stream_order + (p.stream_perenniality ? ', ' + hesc(p.stream_perenniality) : '') + ')' : '');
    return '<h3>Ranked hotspot (estimate)</h3>' + badge + '<div class="hs-mat">Likely material: <b>' + hesc(p.material) + '</b></div>' +
      kv([['Score', p.score], ['Cell', hesc(p.id)], ['Stream', strm], ['Slope / elevation', (p.slope_deg ?? '?') + '° / ' + (p.elev_m ?? '?') + ' m'], ['Legal workability', hesc(hlist(p.legal).join(' · '))]]) +
      '<div class="hs-k">Why it ranked (reasoning signals)</div>' + li(hlist(p.indicators)) + vegSig(p) + (p.cap_note ? '<p class="hs-note">' + hesc(p.cap_note) + '</p>' : '');
  }
  return '<h3>Unworked ground (estimate)</h3><span class="hs-badge" style="background:#00b8a2">Teal – unworked</span> ' + badge + '<div class="hs-mat">Likely material: <b>' + hesc(p.material) + '</b></div>' +
    kv([['Similarity', p.similarity], ['Cell', hesc(p.id)], ['Analogue (productive ground)', hesc(p.analogue)], ['Legal workability', hesc(hlist(p.legal).join(' · '))]]) +
    '<div class="hs-k">Why it was flagged (reasoning chain)</div>' + li(hlist(p.chain));
}
let hotSheet = null;
function closeHot() { if (hotSheet) hotSheet.style.display = 'none'; }
function openHot(props) {
  if (window.gfGrid && props.some(p => p && p.grid && (p.summary || !p.kind || (p.legal === undefined)))) {
    Promise.all(props.map(p => {
      if (!p || !p.grid || p.legal !== undefined) return p;
      return gfGrid.tile(p.tile || (gfGrid.indexSync().cells.find(r => r[0] === p.id) || [])[7]).then(d => {
        const f = d.hot.features.find(f => f.properties.id === p.id); return f ? f.properties : p;
      }).catch(() => p);
    })).then(openHotNow);
    return;
  }
  return openHotNow(props);
}
function openHotNow(props) {
  if (!hotSheet) { hotSheet = document.createElement('div'); hotSheet.id = 'hot-sheet'; document.body.appendChild(hotSheet); }
  hotSheet.innerHTML = '<button type="button" class="x" aria-label="Close hotspot info">&times;</button><div class="hbody">' + props.map(hotHtml).join('<hr>') + '<div class="small">Model-inferred lead, not a recorded find. Mapped ground does not mean permission to fossick: check tenure, landholder and legal workability.</div></div>';
  hotSheet.querySelector('.x').onclick = closeHot; hotSheet.querySelector('.hbody').scrollTop = 0; hotSheet.style.display = 'block';
  if (window.gfTransportOnOpen) window.gfTransportOnOpen(props);
}
function hotLayersVisible() { return ['ov-hotspot', 'ov-unworked'].filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') === 'visible'); }
function hotAt(pt, pad) { const L = hotLayersVisible(); if (!L.length) return []; const seen = new Set(); return map.queryRenderedFeatures([[pt.x - pad, pt.y - pad], [pt.x + pad, pt.y + pad]], { layers: L }).map(f => HOT_BY_ID[f.properties.id] || f.properties).filter(p => !seen.has(p.id) && seen.add(p.id)); }
// registered BEFORE the generic click handler so a long-press release (lpFired) can be told apart from a real tap
map.on('click', e => {
  if (lpFired || (window.gfTrr && gfTrr.eatClick()) || (window.gfRB && gfRB.eatClick()) || (window.gfArea && gfArea.eatClick()) || (window.gfPins && gfPins.eatClick())) return;
  if (map.getLayer('dst-hit') && map.queryRenderedFeatures(e.point, { layers: ['dst-hit'] }).length) return;
  /* 20261228b: tapping an Active mine / quarry dot opens its no-entry safety popup straight away (was press-and-hold only) */
  if (map.getLayer('ov-active_mines') && map.getLayoutProperty('ov-active_mines', 'visibility') === 'visible' && map.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: ['ov-active_mines'] }).length) { closeHot(); window.__amTap = (window.__amTap || 0) + 1; setTimeout(() => showInfo({ point: e.point, lngLat: e.lngLat }), 0); return; }
  const ps = hotAt(e.point, 4); if (ps.length) openHot(ps.slice(0, 3)); else closeHot();
});
let hotPromise = null;
async function loadHot() {
  try {
    const gj = await fetchJSON('data/hotspots.geojson?v=20270102a');
    gj.features.forEach(f => { HOT_BY_ID[f.properties.id] = f.properties; });
    /* 20261228d: expansion grid (data/grid/t_*.json, 14 SEQ LGAs + Stanthorpe) joins the core cells for the visible 1 degree tiles; LRU-evicted, no polling */
    if (window.gfGrid) {
      gfGrid.onChange(fs => { const keep = new Set(gj.features.map(f => f.properties.id)); fs.forEach(f => keep.add(f.properties.id)); const gi = gfGrid.indexSync(), compact = new Map((gi ? gi.cells : []).map(r => [r[0], r]));
        for (const id of Object.keys(HOT_BY_ID)) if (!keep.has(id)) {
          const r = compact.get(id);
          if (r && window.__gfListActive) { const p = { id: r[0], kind: r[1] === 'h' ? 'hotspot' : 'unworked', material: r[2], confidence: r[3], name: r[9] || '', district: r[10] || '', grid: 1, tile: r[7], summary: true }; if (r[1] === 'h') p.score = r[4]; else p.similarity = r[4]; HOT_BY_ID[id] = p; }
          else delete HOT_BY_ID[id];
        } fs.forEach(f => { HOT_BY_ID[f.properties.id] = f.properties; }); const all = { type: 'FeatureCollection', features: gj.features.concat(fs) };
        OVERLAYS.filter(o => o.kind === 'hot').forEach(o => { map.getSource('ov-' + o.id).setData(all); o.count = all.features.filter(f => f.properties.kind === o.hk).length; const d = document.querySelector('#dot-' + o.id); if (d) d.title = o.count + ' cells loaded'; });
        window.__gridLoaded = gfGrid.loaded(); });
      map.on('moveend', () => gfGrid.viewport(map)); setTimeout(() => gfGrid.viewport(map), 0);
    }
    OVERLAYS.filter(o => o.kind === 'hot').forEach(o => { map.getSource('ov-' + o.id).setData(gj); o.count = gj.features.filter(f => f.properties.kind === o.hk).length; const d = document.querySelector('#dot-' + o.id); if (d) d.title = o.count + ' cells'; setStat(o.id, o.visible ? 'ok' : 'off'); });
  } catch (e) { console.error('hotspots', e); OVERLAYS.filter(o => o.kind === 'hot').forEach(o => setStat(o.id, 'err')); }
}

function addOverlays() {
  OVERLAYS.forEach(o => {
    o.visible = !!o.on; const v = o.on ? 'visible' : 'none';
    if (o.kind === 'avoid') return; /* added on first toggle by avoid.js; routing block only, never filters predictions */
    if (o.kind === 'export' || o.kind === 'tile') {
      map.addSource('ov-' + o.id, Object.assign({ type: 'raster', tiles: [o.url], tileSize: o.tileSize || 512, maxzoom: o.srcMax || 19, attribution: srcAttr(o.attr) }, o.bounds ? { bounds: o.bounds } : {}));
      map.addLayer({ id: 'ov-' + o.id, type: 'raster', source: 'ov-' + o.id, minzoom: o.minzoom || 0, layout: { visibility: v }, paint: Object.assign({ 'raster-opacity': o.opacity, 'raster-fade-duration': 150 }, o.resampling ? { 'raster-resampling': o.resampling } : {}) });
    } else if (o.kind === 'fossick') {
      map.addSource('ov-fossick', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: srcAttr(o.attr) });
      map.addLayer({ id: 'ov-fossick', type: 'fill', source: 'ov-fossick', layout: { visibility: v }, paint: { 'fill-color': '#2f9e44', 'fill-opacity': .35 } });
      map.addLayer({ id: 'ov-fossick-line', type: 'line', source: 'ov-fossick', layout: { visibility: v }, paint: { 'line-color': '#1b6b2d', 'line-width': 2 } });
      map.addLayer({ id: 'ov-fossick-lbl', type: 'symbol', source: 'ov-fossick', minzoom: 8, layout: { visibility: v, 'text-field': ['get', 'parcel_name'], 'text-size': 12, 'text-font': ['Open Sans Regular,Arial Unicode MS Regular'] }, paint: { 'text-color': '#0b3d16', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
      o.layers = ['ov-fossick', 'ov-fossick-line', 'ov-fossick-lbl'];
    } else if (o.kind === 'hot') {
      const flt = ['==', ['get', 'kind'], o.hk], col = o.hk === 'unworked' ? '#00e0c6' : HOT_CONF;
      map.addSource('ov-' + o.id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: srcAttr(o.attr) });
      map.addLayer({ id: 'ov-' + o.id, type: 'fill', source: 'ov-' + o.id, filter: flt, layout: { visibility: v }, paint: { 'fill-color': col, 'fill-opacity': .32 } });
      map.addLayer({ id: 'ov-' + o.id + '-line', type: 'line', source: 'ov-' + o.id, filter: flt, layout: { visibility: v }, paint: { 'line-color': col, 'line-width': 2 } });
      o.layers = ['ov-' + o.id, 'ov-' + o.id + '-line'];
    } else if (o.kind === 'gj') { /* 20261216d: protected land amber (never green), outline, POI */
      map.addSource('ov-' + o.id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: srcAttr(o.attr) });
      if (o.style === 'tenure') {
        map.addLayer({ id: 'ov-' + o.id, type: 'fill', source: 'ov-' + o.id, layout: { visibility: v }, paint: { 'fill-color': '#ffb000', 'fill-opacity': .25 } });
        map.addLayer({ id: 'ov-' + o.id + '-line', type: 'line', source: 'ov-' + o.id, layout: { visibility: v }, paint: { 'line-color': '#d97b00', 'line-width': 1.5 } });
        map.addLayer({ id: 'ov-' + o.id + '-lbl', type: 'symbol', source: 'ov-' + o.id, minzoom: 9, layout: { visibility: v, 'text-field': ['concat', ['get', 'n'], '\n', ['get', 't'], ' · observe and identify only'], 'text-size': 11, 'text-font': ['Open Sans Regular,Arial Unicode MS Regular'] }, paint: { 'text-color': '#7a4300', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
        o.layers = ['ov-' + o.id, 'ov-' + o.id + '-line', 'ov-' + o.id + '-lbl'];
      } else if (o.style === 'landten') { /* 20261227a NSW Land Tenure (DPIRD): official class verbatim + access label; amber only, never green */
        map.addLayer({ id: 'ov-' + o.id, type: 'fill', source: 'ov-' + o.id, layout: { visibility: v }, paint: { 'fill-color': ['case', ['==', ['get', 'p'], 1], '#ffb000', '#f59f00'], 'fill-opacity': ['case', ['==', ['get', 'p'], 1], .3, .14] } });
        map.addLayer({ id: 'ov-' + o.id + '-line', type: 'line', source: 'ov-' + o.id, layout: { visibility: v }, paint: { 'line-color': '#d97b00', 'line-width': ['case', ['==', ['get', 'p'], 1], 1.5, .8] } });
        map.addLayer({ id: 'ov-' + o.id + '-lbl', type: 'symbol', source: 'ov-' + o.id, minzoom: 11, layout: { visibility: v, 'text-field': ['concat', ['get', 't'], '\n', ['get', 'lab']], 'text-size': 10, 'text-font': ['Open Sans Regular,Arial Unicode MS Regular'] }, paint: { 'text-color': '#7a4300', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
        o.layers = ['ov-' + o.id, 'ov-' + o.id + '-line', 'ov-' + o.id + '-lbl'];
      } else if (o.style === 'mines') { /* 20261228a: ACTIVE work sites. Squared-off dark-ringed dots (crimson mine, violet quarry, black coal; grey = care and maintenance), unlike the historic AMP openings */
        const kc = ['match', ['get', 'st'], 'care_maintenance', '#868e96', ['match', ['get', 'k'], 'quarry', '#6741d9', 'coal', '#212529', '#c2255c']];
        map.addLayer({ id: 'ov-' + o.id, type: 'circle', source: 'ov-' + o.id, layout: { visibility: v }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 10, 6, 15, 10], 'circle-color': kc, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#ffd43b', 'circle-pitch-alignment': 'map' } });
        map.addLayer({ id: 'ov-' + o.id + '-lbl', type: 'symbol', source: 'ov-' + o.id, minzoom: 10, layout: { visibility: v, 'text-field': ['concat', '⚒ ', ['get', 'n']], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-font': ['Open Sans Regular,Arial Unicode MS Regular'] }, paint: { 'text-color': '#5c0a2a', 'text-halo-color': '#fff', 'text-halo-width': 1.4 } });
        o.layers = ['ov-' + o.id, 'ov-' + o.id + '-lbl'];
      } else if (o.style === 'outline') {
        map.addLayer({ id: 'ov-' + o.id, type: 'line', source: 'ov-' + o.id, layout: { visibility: v }, paint: { 'line-color': '#5c4b8a', 'line-width': 2, 'line-dasharray': [3, 2] } });
      } else {
        map.addLayer({ id: 'ov-' + o.id, type: 'circle', source: 'ov-' + o.id, minzoom: 9, layout: { visibility: v }, paint: { 'circle-radius': 4, 'circle-color': '#0b7285', 'circle-stroke-width': 1, 'circle-stroke-color': '#fff' } });
        map.addLayer({ id: 'ov-' + o.id + '-lbl', type: 'symbol', source: 'ov-' + o.id, minzoom: 11, layout: { visibility: v, 'text-field': ['get', 'n'], 'text-size': 11, 'text-offset': [0, 1], 'text-font': ['Open Sans Regular,Arial Unicode MS Regular'] }, paint: { 'text-color': '#0b4f5c', 'text-halo-color': '#fff', 'text-halo-width': 1.2 } });
        o.layers = ['ov-' + o.id, 'ov-' + o.id + '-lbl'];
      }
    } else if (o.kind === 'qfes') {
      map.addSource('ov-qfes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: srcAttr(o.attr) });
      map.addLayer({ id: 'ov-qfes', type: 'fill', source: 'ov-qfes', layout: { visibility: 'none' }, paint: { 'fill-color': '#e03131', 'fill-opacity': .35 } });
      map.addLayer({ id: 'ov-qfes-line', type: 'line', source: 'ov-qfes', layout: { visibility: 'none' }, paint: { 'line-color': '#c92a2a', 'line-width': 2 } });
      o.layers = ['ov-qfes', 'ov-qfes-line'];
    } else { // query / wfs -> circles
      map.addSource('ov-' + o.id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: srcAttr(o.attr) });
      map.addLayer({ id: 'ov-' + o.id, type: 'circle', source: 'ov-' + o.id, layout: { visibility: v }, paint: o.paint });
    }
    setStat(o.id, o.on ? 'loading' : 'off');
  });
  // raster sources: track load state
  map.on('sourcedata', e => { const o = OVERLAYS.find(x => 'ov-' + x.id === e.sourceId && (x.kind === 'export' || x.kind === 'tile')); if (o && o.visible && e.isSourceLoaded && stat[o.id] !== 'ok') setStat(o.id, 'ok'); });
  map.on('error', e => { const id = e.sourceId || ''; const o = OVERLAYS.find(x => 'ov-' + x.id === id); if (o && o.visible) { console.warn('tile error', id, e.error?.message); setStat(o.id, 'err'); } });
  loadFossick();
  OVERLAYS.filter(o => o.on && o.kind !== 'export' && o.kind !== 'tile' && o.kind !== 'fossick' && o.kind !== 'hot').forEach(refresh);
  loadHot();
  let t; map.on('moveend', () => { clearTimeout(t); t = setTimeout(() => OVERLAYS.filter(o => o.kind === 'query' || o.kind === 'wfs').forEach(refresh), 350); });
}

function fmt(obj) {
  return Object.entries(obj).filter(([k, v]) => v != null && v !== '' && v !== ' ' && !POPFIELDS_SKIP.test(k)).slice(0, 12)
    .map(([k, v]) => `<div><b style="display:inline">${k.replace(/_/g, ' ')}:</b> ${String(v).replace(/</g, '&lt;').slice(0, 140)}</div>`).join('');
}
// Feature-info popup opens on press-and-hold (500 ms); a quick tap stays free for other map actions (pinning etc.).
let infoPopup = null, lpTimer = null, lpStart = null, lpFired = false;
const LP_MS = 500, LP_MOVE = 10;
function lpCancel() { clearTimeout(lpTimer); lpTimer = null; }
function lpBegin(pt) { if ((window.gfRB && gfRB.active()) || (window.gfArea && gfArea.active())) { lpCancel(); return; } lpCancel(); lpFired = false; lpStart = pt; lpTimer = setTimeout(() => { lpTimer = null; lpFired = true; showInfo({ point: lpStart, lngLat: map.unproject(lpStart) }); }, LP_MS); }
function lpMove(pt) { if (lpTimer && lpStart && Math.hypot(pt.x - lpStart.x, pt.y - lpStart.y) > LP_MOVE) lpCancel(); }
map.on('touchstart', e => { if (e.originalEvent.touches.length === 1) lpBegin(e.point); else lpCancel(); });
map.on('touchmove', e => lpMove(e.point));
map.on('touchend', lpCancel); map.on('touchcancel', lpCancel);
map.on('mousedown', e => { if (e.originalEvent.button === 0 && !('ontouchstart' in window && e.originalEvent.sourceCapabilities?.firesTouchEvents)) lpBegin(e.point); });
map.on('mousemove', e => lpMove(e.point)); map.on('mouseup', lpCancel);
map.on('dragstart', lpCancel); map.on('zoomstart', lpCancel); map.on('rotatestart', lpCancel); map.on('pitchstart', lpCancel);
map.getCanvasContainer().addEventListener('contextmenu', ev => ev.preventDefault());
// a normal tap closes an open info popup (but not the release of the long-press that opened it)
map.on('click', () => { if ((window.gfTrr && gfTrr.eatClick()) || (window.gfRB && gfRB.eatClick()) || (window.gfArea && gfArea.eatClick()) || (window.gfPins && gfPins.eatClick())) return; if (lpFired) { lpFired = false; return; } if (infoPopup) { infoPopup.remove(); infoPopup = null; } });
function activeMineHtml(p) {
  const m = window.__activeMinesMeta || {}, KN = { quarry: 'Active quarry', coal: 'Active coal mine', mine: 'Active mine' };
  const st = p.st === 'care_maintenance' ? 'Care and maintenance (controlled site)' : 'Operating';
  const loc = String(p.loc || '').replace(/^["'\s]+|["'\s]+$/g, '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
  const more = [['All commodities', p.all], ['Workings', p.exp], ['Deposit size', p.size], ['Location accuracy', p.acc_m != null ? p.acc_m + ' m' : null], ['GSQ site no.', p.site_no], ['Record updated', p.rec]].filter(r => r[1] != null && r[1] !== '');
  return '<div class="gf-item gf-active-mine" data-active-mine="1"><b>' + hesc(p.n) + '</b> (' + (KN[p.k] || 'Active mine') + ')'
    + '<div class="gf-protect gf-private" role="note" data-nodismiss="1">⛔ <b>Active work site: no entry, no fossicking, no trespass.</b> Blasting, haul trucks, pits and unstable faces. NOT a historic or abandoned mine: ask the operator, never enter.</div>'
    + '<div class="small"><b>' + hesc(st) + '</b>' + (p.c ? ' · ' + hesc(p.c) : '') + (loc ? '<br>' + hesc(loc) : '') + '</div>'
    + (more.length ? '<details class="small"><summary>More details</summary><table class="small">' + more.map(r => '<tr><td>' + hesc(r[0]) + '</td><td>' + hesc(String(r[1])) + '</td></tr>').join('') + '</table></details>' : '')
    + '<div class="gf-loc-attr small">Source: GSQ MinOcc, © State of Queensland, CC BY 4.0. Data as of ' + hesc(m.data_as_of || '2026-12-28') + '. <b>Stale source records: newest GSQ update May 2020.</b> Current operating status may have changed; do not enter.</div></div>';
}
/* 20261228b: the press-and-hold / tap info popup scrolls inside itself and the map pans so the whole popup is on screen (it could run 900 px past the bottom of a phone) */
function fitInfoPopup(pop) {
  setTimeout(() => { try {
    if (!pop || !pop.isOpen()) return; const el = pop.getElement(); if (!el) return;
    const c = el.querySelector('.maplibregl-popup-content'); if (c) c.scrollTop = 0;
    const r = el.getBoundingClientRect(), mr = map.getContainer().getBoundingClientRect();
    const top = Math.max(mr.top, 0) + 52, bottom = Math.min(mr.bottom, window.innerHeight) - 30;
    const dy = r.top < top ? r.top - top : (r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : 0);
    if (Math.abs(dy) > 2) map.panBy([0, dy], { duration: 250 });
  } catch (_) {} }, 60);
}
async function showInfo(e) {
  const hits = [];
  /* 20261228d: Trees here (canopy height from bundled tiles + live QLD Regional Ecosystem) runs alongside the other lookups */
  const vegP = window.gfVeg ? gfVeg.readout(e.lngLat).catch(() => '') : null;
  const circ = OVERLAYS.filter(o => (o.kind === 'query' || o.kind === 'wfs' || o.kind === 'gj') && o.visible).map(o => 'ov-' + o.id).concat(['ov-fossick', 'ov-qfes', 'srch-occ'].filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') === 'visible'));
  const pad = 6; const fs = map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: circ });
  hotAt(e.point, 6).slice(0, 3).forEach(p => hits.push('<div class="hs-pop">' + hotHtml(p) + '<button type="button" class="ar-act" data-favhot="' + p.id + '" data-c="' + e.lngLat.lng.toFixed(6) + ',' + e.lngLat.lat.toFixed(6) + '">☆ Save cell ' + p.id + '</button></div>'));
  const tRank = l => l === 'ov-nsw_tenure' ? 2 : l === 'ov-nsw_landten' ? 1 : 0;
  fs.sort((a, b) => tRank(b.layer.id) - tRank(a.layer.id)); /* protected label always shown first, then the NSW tenure class */
  fs.slice(0, 5).forEach(f => hits.push(f.layer.id === 'ov-nsw_landten' ? '<div class="gf-item" data-landten="1"><b>' + hesc(f.properties.t) + '</b> (NSW Land Tenure, DPIRD)' + (f.properties.p === 1 ? '<div class="gf-protect" role="note" data-nodismiss="1">🛡 <b>Protected land</b>. Observe and identify only, specimen removal prohibited. Visible and passable for routing; never green.</div>' : '<div class="gf-protect gf-private" role="note" data-nodismiss="1">🔒 <b>' + hesc(f.properties.lab.replace(/^./, c => c.toUpperCase())) + '</b>. Landholder\'s, leaseholder\'s or the Crown land manager\'s permission is needed before entering or collecting. Observe only until you have it.</div>') + (window.gfSrc ? gfSrc('nsw_landten') : '') + '</div>'
    : f.layer.id === 'ov-active_mines' ? activeMineHtml(f.properties)
    : f.layer.id === 'ov-nsw_tenure' ? '<div class="gf-item"><b>' + hesc(f.properties.n) + '</b> (' + hesc(f.properties.t) + ', NSW)<div class="gf-protect" role="note" data-nodismiss="1">🛡 <b>Protected land</b>. Observe and identify only, specimen removal prohibited. Visible and passable for routing; never green.</div>' + (window.gfSrc ? gfSrc(f.properties.src || 'nsw_tenure', { date: f.properties.asof }) : '') + '</div>'
    : `<div class="gf-item"><b>${f.layer.id.replace('ov-', '')}${f.properties.kind ? ' – ' + f.properties.kind : ''}</b>${fmt(f.properties)}${window.gfPhotos ? gfPhotos.indexSlot(f.layer.id, f.properties, f.geometry) : ''}${window.gfSrc ? gfSrc(gfSrcLayer(f.layer.id)) : ''}</div>`)); /* 20261228f: open-licensed landmark photo slot */
  const c = map.getCanvas(), b = map.getBounds();
  for (const o of OVERLAYS.filter(o => o.kind === 'export' && o.visible && !o.noIdentify && (!o.minzoom || map.getZoom() >= o.minzoom))) {
    try {
      const u = `${o.svc}/identify?f=json&geometry=${e.lngLat.lng},${e.lngLat.lat}&geometryType=esriGeometryPoint&sr=4326&layers=visible:${o.idLayers}&tolerance=4&mapExtent=${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}&imageDisplay=${c.clientWidth},${c.clientHeight},96&returnGeometry=false`;
      const d = await fetchJSON(u); (d.results || []).slice(0, 2).forEach(r => hits.push(`<div class="gf-item"><b>${o.name} – ${r.layerName}</b>${fmt(r.attributes)}${window.gfSrc ? gfSrc(o.id) : ''}</div>`));
    } catch (err) { console.warn('identify', o.id, err.message); }
  }
  if (window.gfQld) { try { const qi = await window.gfQld.info(e); hits.unshift(...qi); } catch (err) { console.warn('statewide info', err); } }
  let vegH = ''; if (vegP) { vegH = await vegP; } /* 20261228d: Trees here sits near the top of the popup (under any no-entry notice) */
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (_) {}
  infoPopup?.remove();
  // 20261216b: the long-press popup always opens so any map location can be saved to a favourite list
  const ll = e.lngLat, save = '<div class="gf-favsave"><b>' + ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5) + '</b><div class="ar-acts"><button type="button" class="ar-act" data-favsave="' + ll.lng.toFixed(6) + ',' + ll.lat.toFixed(6) + '">☆ Save this spot</button><button type="button" class="ar-act" data-favopen="1">Lists</button><button type="button" class="gf-inspect3d-btn" data-inspect3d="1" data-lng="' + ll.lng.toFixed(6) + '" data-lat="' + ll.lat.toFixed(6) + '" data-title="' + ll.lat.toFixed(4) + ', ' + ll.lng.toFixed(4) + '">⛰ Inspect in 3D</button></div></div>';
  /* 20261228b: an Active mine / quarry no-entry notice is listed right under the coordinates so it is on screen first */
  const am = hits.filter(h => h.indexOf('data-active-mine="1"') >= 0), rest = hits.filter(h => h.indexOf('data-active-mine="1"') < 0);
  infoPopup = new maplibregl.Popup({ maxWidth: '300px', closeOnClick: false, closeButton: true, className: 'gf-info-pop' }).setLngLat(e.lngLat).setHTML([save].concat(am, vegH ? [vegH] : [], rest).join('<hr>')).addTo(map);
  fitInfoPopup(infoPopup);
  if (window.gfPhotos) { try { gfPhotos.hydrate(infoPopup.getElement()); } catch (_) {} }
}


// ---- Map key (legend sheet): lists ONLY layers that are switched on. All content is local/static (data/legend.json is precached) so it works offline ----
let LEG = null, keySheet = null;
fetch('data/legend.json?v=20270102a').then(r => r.json()).then(j => { LEG = j; keyRefresh(); }).catch(e => console.warn('legend.json', e.message));
const hexA = (c, a) => c + Math.round(a * 255).toString(16).padStart(2, '0');
const KS = {
  fill: (c, l, a = .35) => `<i class="ks" style="background:${hexA(c, a)};border:2px solid ${l || c}"></i>`,
  dot: c => `<i class="ks ks-dot" style="background:${c}"></i>`,
  img: src => `<img class="ks" src="${src}" alt="">`,
  sym: t => `<i class="ks ks-sym">${t}</i>`,
};
const BASE_TXT = { sat: 'Satellite photo (Esri World Imagery).', qaer: 'Queensland Government aerial imagery.', qtopo: 'Queensland topographic map.', qrel: 'Queensland relief map: shaded landform with map detail.', otm: 'OpenTopoMap: topographic map (online only). For contour lines that also work offline, switch on Contour lines under Base layer.', hill: 'Grey hillshade: light and shadow show the shape of the land.', dem: 'Hillshade drawn live from elevation (DEM) tiles.', none: 'No base map: plain background only.' };
const OV_TXT = {
  amp: 'Recorded abandoned mine openings and workings. Treat every opening as dangerous.',
  tenure: 'Current mining and exploration tenures. Fossicking on these may need the holder\'s permission: check first.',
  parks: 'Always visible and passable for routing. Observe and identify only: removing specimens is prohibited. National parks never turn green.',
  avoid: 'Hard no-go for routing only (red and black hatch). Hotspots and predictions inside are still shown. Official sources only.',
  streams: 'Watercourses and waterbodies (Queensland hydrography).',
  trails: 'QPWS walking tracks.',
  active_mines: 'ACTIVE mines and quarries (GSQ MinOcc, CC BY 4.0). Crimson = operating mine, violet = quarry, black = coal, grey = care and maintenance; all ringed yellow. Private work sites: no entry, no fossicking, no trespass. Historic workings are the separate AMP layer.',
};
function legRows(id) {
  if (id === 'parks') return [[KS.sw ? KS.sw() : '<i class="ks ks-prot"></i>', 'National parks, conservation parks, State forests and reserves (amber: observe and identify only)']];
  const L = LEG && LEG[id]; if (!L) return [[KS.sym('?'), 'Symbol key not loaded yet.']];
  return L.map(e => [KS.img(e.img), hesc(e.group === e.label || id === 'parks' || !e.label ? e.label || e.group : e.group + ': ' + e.label)]);
}
function keyEntries() {
  const E = [], add = (k, title, rows, note, o) => E.push({ k, title, rows, note, o });
  add('base', 'Base map: ' + BASES[baseId].name, [[KS.sym('▦'), BASE_TXT[baseId] || '']]);
  if (window.gfSearchKey) window.gfSearchKey(add);
  if (document.getElementById('t3d')?.checked) add('3d', '3D terrain', [[KS.sym('⛰'), (window.gfVeg && gfVeg.surface() === 'canopy' ? 'Canopy surface: ground plus tree canopy height (WRI/Meta, CC BY 4.0) raised 1.4×.' : 'Bare earth: ground relief raised 1.4× (AWS Terrarium DEM), trees removed.') + ' Drag with two fingers to tilt.']]);
  const QGL = QG + 'GeoscientificInformation/GeologyDetailed/MapServer/legend';
  const D = {
    hotspot: () => ['Ranked hotspots', [[KS.fill('#ff4d4d'), 'Red: high-confidence hotspot'], [KS.fill('#ffb000'), 'Amber: medium confidence'], [KS.fill('#d6d6d6'), 'Grey: low confidence']], 'A model lead, not a recorded find. Tap a cell for why it ranked.'],
    unworked: () => ['Unworked ground', [[KS.fill('#00e0c6'), 'Teal: similar signals to productive ground, no recorded workings']]],
    geology: () => ['GSQ surface geology (1:100k)', [[KS.sym('▧'), 'Each colour is a mapped rock unit. Press and hold a spot for the unit name.']], `<a href="${QGL}" target="_blank" rel="noopener">Official GSQ legend</a> (needs internet)`],
    minocc: () => ['GSQ mineral occurrences (MinOcc)', [[KS.dot('#e8590c'), 'Recorded mineral occurrence, prospect or mine. Press and hold for details.']]],
    bh: () => ['GSQ mineral boreholes', [[KS.dot('#1971c2'), 'Mineral exploration borehole.']]],
    gamin: () => ['GA mineral occurrences', [[KS.dot('#7048e8'), 'Geoscience Australia mineral occurrence.']]],
    fossick: () => ['Designated fossicking areas', [[KS.fill('#2f9e44', '#1b6b2d'), 'Fossicking area, designated fossicking land or general permission area. A fossicking licence is still needed.']]],
    roads: () => ['Roads', [[KS.sym('═'), 'Road and street lines with road names (Esri reference overlay).']]],
    towns: () => ['Townships', [[KS.sym('Aa'), 'Town, locality and place names (Esri reference overlay).']]],
    avoid: () => ['Avoid zones (no-go for routing)', [[KS.sym('⛔'), 'Red and black hatch: official Defence and prohibited areas, Abandoned Mines Program priority sites and open or unknown unremediated mine openings. Routes never go into or through them.'], [KS.fill('#fff4e6', '#f08c00'), 'Amber outline (Permits, Route builder): protected land, leases, private land. Visible and passable; observe only, no specimen removal.']], 'Avoid blocks routing only: hotspots and predictions inside are still shown.'],
    nsw_tenure: () => ['NSW protected land (NPWS estate, State forests)', [[KS.fill('#ffb000', '#d97b00', .25), 'Amber: national parks, nature reserves, State conservation areas and State forests. Observe and identify only, specimen removal prohibited. Passable for routing; never green.']]],
    nsw_landten: () => ['NSW Land Tenure (DPIRD, Dec 2024)', [[KS.fill('#ffb000', '#d97b00', .3), 'Darker amber: National Park and State Forest. Observe and identify only, specimen removal prohibited.'], [KS.fill('#f59f00', '#d97b00', .14), 'Light amber: Private, Crownland-Leasehold, Crownland-Other, Unresolved Tenure. Permission needed (landholder, leaseholder or Crown land manager). Never green.']], 'Official tenure class shown verbatim. Data version Dec 2024.'],
    nsw_lga: () => ['Tenterfield Shire (NSW)', [[KS.sym('┄'), 'Dashed purple: the Tenterfield Shire LGA boundary used for the NSW download region.']]],
    active_mines: () => ['Active mines & quarries (no entry)', [[KS.dot('#c2255c'), 'Operating mine'], [KS.dot('#6741d9'), 'Operating quarry (rock, gravel, sand, stone, lime, clay)'], [KS.dot('#212529'), 'Operating coal mine'], [KS.dot('#868e96'), 'Care and maintenance']], OV_TXT.active_mines + ' Data as of ' + ((window.__activeMinesMeta || {}).data_as_of || '2026-12-28') + '.'],
    nsw_poi: () => ['NSW points of interest', [[KS.dot('#0b7285'), 'Lookouts, camping and picnic areas, rest areas, waterfalls, historic sites, quarries, peaks (NSW Spatial Services).']]],
    nsw_minocc: () => ['NSW mineral occurrences (GSNSW)', [[KS.dot('#e8590c'), 'Recorded NSW mineral occurrence (dark ring). Press and hold for details.']]],
    nsw_drill: () => ['NSW mineral drillholes (GSNSW)', [[KS.dot('#1971c2'), 'NSW mineral drillhole (dark ring).']]],
    canopy: () => ['Tree Canopy Height', [[KS.fill('#d2e28f'), 'Pale: low canopy (2-10 m)'], [KS.fill('#91b47a'), 'Mid green: 20-30 m'], [KS.fill('#4c8564'), 'Dark: tall forest, 40 m and over']], 'Press and hold for the height in metres. Modelled from satellite imagery 2017-2020 (WRI and Meta, CC BY 4.0), not LiDAR. Set 3D surface to Canopy to raise the trees, Bare earth to see the ground under them.'],
    re: () => ['Forest Type & Trees (QLD Regional Ecosystems)', [[KS.sym('▧'), 'Each colour is a Broad Vegetation Group (Queensland Herbarium, 1:1 million). Cleared (non-remnant) ground is left clear.']], 'Press and hold for the regional ecosystem code, description and dominant tree species. Live Queensland Government service, CC BY 4.0, v13.1 (May 2024). Shows from zoom 12.5.'],
    qfes: () => ['QFES bushfire warnings', [[KS.fill('#e03131', '#c92a2a'), 'Current bushfire warning area.']], stat.qfes === 'err' ? 'Not available right now (on the hosted test it needs the local server).' : ''],
  };
  for (const c of CATS) for (const id of c[3]) {
    const o = ovById(id); if (!o.visible) continue;
    const t = D[id] ? D[id]() : [o.name, legRows(id), OV_TXT[id]];
    add(id, t[0], t[1], t[2], o);
  }
  const ds = window.__dst && window.__dst.st;
  if (ds && ds.on) {
    const art = ty => { try { return KS.img(window.__dst.draw(ty, 'HIGH', 'A', false, 40).toDataURL()); } catch (_) { return KS.sym('◆'); } };
    const rows = [['burn', 'Burn or backburn'], ['slide', 'Ground movement: landslide, slump, rockfall'], ['clearing', 'Clearing, road cut or excavation']].filter(([ty]) => ds.types[ty]).map(([ty, t]) => [art(ty), t]);
    rows.push([KS.fill('#ff4d4d'), 'Outlined cells: ranked polygons near an event (hotspot colours)']);
    add('dst', 'Disturbance alerts (EXAMPLE DATA)', rows, 'Solid = high confidence, half = medium, hollow = low. Dashed rings show from zoom 11.' + (map.getZoom() < 11 ? ' Zoom in to see the rings.' : '') + ' Full symbol key in the Hazards menu.');
  }
  return E;
}
function keySrc(k) { if (!window.gfSrc) return ''; const ids = k === 'base' ? (baseId === 'none' ? [] : [baseId]) : k === 'srch' ? ['minocc_local', 'hotspot', 'unworked'] : k === '3d' ? ['dem'] : k === 'dst' ? ['demo'] : k === 'avoid' ? ['avoid_ga', 'avoid_lu', 'avoid_amp', 'avoid_amp_b'] : [k]; return ids.length ? gfSrc(ids) : '<span class="gf-nosrc" hidden></span>'; }
function renderKey() {
  const E = keyEntries();
  keySheet.innerHTML = '<button type="button" class="x" aria-label="Close map key">&times;</button><div class="kbody"><h3>Map key</h3><div class="small">Only the layers that are switched on (' + E.length + ').</div>' + E.map(e => {
    const bz = belowZoom(e.o);
    return `<div class="ke${bz ? ' ke-zoom' : ''}" data-k="${e.k}"><div class="kt">${hesc(e.title)}${bz ? ` <span class="zh" style="display:inline">zoom in to level ${e.o.minzoom} to see</span>` : ''}</div>` + e.rows.map(r => `<div class="kr">${r[0]}<span>${r[1]}</span></div>`).join('') + (e.note ? `<div class="kn">${e.note}</div>` : '') + keySrc(e.k) + '</div>';
  }).join('') + '</div>';
  keySheet.querySelector('.x').onclick = closeKey;
}
function openKey() { if (!keySheet) { keySheet = document.createElement('div'); keySheet.id = 'key-sheet'; document.body.appendChild(keySheet); } renderKey(); keySheet.style.display = 'block'; keySheet.querySelector('.kbody').scrollTop = 0; document.getElementById('keyToggle')?.setAttribute('aria-expanded', 'true'); }
function closeKey() { if (keySheet) keySheet.style.display = 'none'; document.getElementById('keyToggle')?.setAttribute('aria-expanded', 'false'); }
function keyRefresh() { if (keySheet && keySheet.style.display === 'block') renderKey(); }

map.on('load', () => {
  if (window.gfEngine && window.gfEngine.watchImageryErrors) window.gfEngine.watchImageryErrors(map);
  map.addSource('dem', DEM);
  for (const k in BASES) {
    const b = BASES[k];
    if (b.hillshade) {
      map.addLayer({ id: 'base-dem-bg', type: 'background', paint: { 'background-color': '#efe9d9' }, layout: { visibility: 'none' } });
      map.addLayer({ id: 'base-dem', type: 'hillshade', source: 'dem', layout: { visibility: 'none' }, paint: { 'hillshade-exaggeration': .7, 'hillshade-shadow-color': '#3b3320', 'hillshade-highlight-color': '#fff', 'hillshade-accent-color': '#5b4f30' } });
    } else if (!b.none) { map.addSource('base-' + k, b.src); map.addLayer({ id: 'base-' + k, type: 'raster', source: 'base-' + k, layout: { visibility: k === baseId ? 'visible' : 'none' } }); }
  }
  addOverlays(); buildUI(); Object.entries(stat).forEach(([k,v])=>setStat(k,v));
  updateZoom(); updateHotLegend(); map.on('zoomend', updateZoom);
  window.gfLayersChanged = keyRefresh;
  map.on('error', e => { if (!e.sourceId?.startsWith('ov-')) console.warn('map error', e.sourceId, e.error?.message); });
  window.__ready = true;
});

// ---- Favourite lists (20261216b): lazy-load favs.js on first use; personal and display only (never feeds scores) ----
function gfFavLoad() { return window.gfFavs ? Promise.resolve(window.gfFavs) : new Promise((ok, no) => { const e = document.createElement('script'); e.src = 'favs.js?v=20270102a'; e.onload = () => ok(window.gfFavs); e.onerror = no; document.head.appendChild(e); }); }
document.addEventListener('click', ev => {
  const t = ev.target.closest && ev.target.closest('[data-favsave],[data-favhot],[data-favopen]'); if (!t) return;
  if (t.dataset.favopen) { gfFavLoad().then(F => F.open()); return; }
  if (t.dataset.favsave) { const c = t.dataset.favsave.split(',').map(Number); gfFavLoad().then(F => F.save({ id: 'm:' + c[0].toFixed(5) + ',' + c[1].toFixed(5), name: 'Map spot ' + c[1].toFixed(4) + ', ' + c[0].toFixed(4), type: 'spot', kind: 'map location (saved by you)', c, score: null, src: ['user'], asof: new Date().toISOString().slice(0, 10) })); return; }
  if (t.dataset.favhot) { const h = HOT_BY_ID[t.dataset.favhot]; if (!h) return; const c = t.dataset.c ? t.dataset.c.split(',').map(Number) : null;
    gfFavLoad().then(F => F.save({ id: 'h:' + t.dataset.favhot, name: 'Cell ' + t.dataset.favhot + ' ' + (h.material || ''), type: window.gfPins ? gfPins.typeOfMaterial(h.material || '') : 'mineral', kind: 'model hotspot cell (' + (h.confidence || 'LOW').toLowerCase() + ' confidence)', c: c || [map.getCenter().lng, map.getCenter().lat], score: h.score, src: ['hotspots'], asof: '2026-12-11', legal: h.legal || null })); }
});
