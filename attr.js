/* GeoFossick universal attribution (v=20261212a). One collapsed native <details> "Source ▸" chevron per item: source, credit, licence, data as of.
   Hard rule: every source here has a confirmed licence and credit text (data.qld.gov.au CKAN licence_title, service copyrightText, GA WFS AccessConstraints, provider pages, checked 2026-12-11).
   A layer whose licence can't be confirmed gets no entry and is hidden (see GF_HIDDEN). No listeners, no polling. */
(function(){
'use strict';
var QLD='© State of Queensland (Department of Natural Resources and Mines, Manufacturing and Regional and Rural Development) 2026';
var BY={t:'CC BY 4.0',u:'https://creativecommons.org/licenses/by/4.0/'},BYNC={t:'CC BY-NC 4.0 (non-commercial)',u:'https://creativecommons.org/licenses/by-nc/4.0/'},
    ESRI={t:'Esri terms of use: display with attribution, no offline caching or redistribution',u:'https://www.esri.com/en-us/legal/terms/full-master-agreement'},
    ODBL={t:'ODbL 1.0',u:'https://opendatacommons.org/licenses/odbl/1-0/'},OWN={t:'GeoFossick derived product (inputs credited here)',u:''};
var CK='https://www.data.qld.gov.au/dataset/';
var BUILT='2026-12-11',T0=new Date();
/* live:1 = fetched from the provider's service when shown; asof = date of the bundled copy (asofNote explains it); stale = days before a warning */
var S={
 geology:{n:'GSQ detailed surface geology 1:100k (GeologyDetailed MapServer)',c:QLD,l:BY,u:CK+'queensland-geology-detailed-web-map-service',live:1},
 minocc:{n:'GSQ mineral occurrences (MinOcc, MiningResources MapServer)',c:QLD,l:BY,u:CK+'queensland-coal-petroleum-mineral-occurrence-series',live:1},
 minocc_local:{n:'GSQ MinOcc, local copy on this phone (used by search)',c:QLD,l:BY,u:CK+'queensland-coal-petroleum-mineral-occurrence-series',asof:'2026-12-11',asofNote:'Stanthorpe part fetched 2026-12-11; SEQ part copied from the older private-app bundle, original fetch date unknown',warn:'SEQ part: data-as-of date unknown (older private-app copy). Check the live MinOcc layer.'},
 region_minocc:{n:'GSQ MinOcc layer 12, bundled for the focus square',c:QLD,l:BY,u:CK+'queensland-coal-petroleum-mineral-occurrence-series',asof:BUILT},
 fossick:{n:'Mining administrative areas: fossicking areas, designated fossicking land, general permission areas',c:QLD,l:BY,u:CK+'queensland-mines-administrative-areas-web-map-service',live:1},
 amp:{n:'Abandoned Mines Program: mine openings and workings (AbandonedMines MapServer)',c:QLD,l:BY,u:'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/AbandonedMines/MapServer',live:1},
 amp_b:{n:'Abandoned Mines Program openings (layer 45) and shallow workings (layer 75), bundled',c:QLD,l:BY,u:'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/AbandonedMines/MapServer',asof:BUILT},
 tenure:{n:'Current Queensland resource authorities (EPM, MDL, mining claims, ML)',c:QLD,l:BY,u:CK+'queensland-mining-and-exploration-tenure-series',live:1},
 parks:{n:'QPWS protected areas and State forests (Protected areas of Queensland series)',c:QLD,l:BY,u:CK+'protected-areas-of-queensland-series',live:1},
 streams:{n:'Queensland watercourses and water bodies (WaterCoursesAndBodies MapServer)',c:QLD,l:BY,u:CK+'queensland-watercourse-and-water-area-web-map-service',live:1},
 trails:{n:'QPWS walking tracks and great walks (Protected areas of Queensland series)',c:QLD,l:BY,u:CK+'protected-areas-of-queensland-series',live:1},
 bh:{n:'GSQ mineral boreholes (Queensland borehole series)',c:QLD,l:BY,u:CK+'queensland-borehole-series',live:1},
 gamin:{n:'Geoscience Australia mineral occurrences (earthresource WFS)',c:'Copyright Commonwealth of Australia (Geoscience Australia) 2022',l:BY,u:'https://services.ga.gov.au/gis/earthresource/ows?service=WFS&request=GetCapabilities',live:1},
 qfes:{n:'Queensland Fire Department current bushfire warnings',c:'© State of Queensland (Queensland Fire Department)',l:BY,u:CK+'queensland-fire-department-current-bushfire-incidents',live:1},
 hotspot:{n:'GeoFossick ranked hotspot model (inferred leads, prototype)',c:'GeoFossick, from GSQ geology, GSQ MinOcc, QLD hydrography and AMP data (© State of Queensland, CC BY 4.0)',l:OWN,u:'',asof:BUILT,asofNote:'model run 2026-12-11'},
 unworked:{n:'GeoFossick unworked-ground model (inferred, prototype)',c:'GeoFossick, from GSQ geology, GSQ MinOcc and QLD hydrography (© State of Queensland, CC BY 4.0)',l:OWN,u:'',asof:BUILT,asofNote:'model run 2026-12-11'},
 transport:{n:'GeoFossick inferred flow path (heuristic, no flow rates or depths)',c:'GeoFossick, from QLD watercourse lines and GSQ geology (© State of Queensland, CC BY 4.0)',l:OWN,u:'',asof:BUILT},
 explain:{n:'GeoFossick explanatory notes (mineral and rock-suite reasoning)',c:'GeoFossick; references listed in the notes',l:OWN,u:'',asof:BUILT},
 access:{n:'Nearest public road access points (OpenStreetMap via Overpass)',c:'© OpenStreetMap contributors',l:ODBL,u:'https://www.openstreetmap.org/copyright',asof:'2026-12-11',stale:60},
 roads:{n:'Esri World Transportation reference overlay',c:'Esri, HERE, Garmin, (c) OpenStreetMap contributors',l:ESRI,u:'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer',live:1},
 towns:{n:'Esri World Boundaries and Places reference overlay',c:'Esri, HERE, Garmin, (c) OpenStreetMap contributors, and the GIS user community',l:ESRI,u:'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer',live:1},
 sat:{n:'Esri World Imagery',c:'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',l:ESRI,u:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer',live:1},
 hill:{n:'Esri World Hillshade',c:'Sources: Esri, Vantor, Airbus DS, USGS, NGA, NASA, CGIAR, N Robinson, NCEAS, NLS, OS, NMA, Geodatastyrelsen, Rijkswaterstaat, GSA, Geoland, FEMA, Intermap, and the GIS user community',l:ESRI,u:'https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer',live:1},
 qaer:{n:'Queensland Imagery Latest State Program public basemap',c:'Includes material © State of Queensland (Department of Natural Resources and Mines, Manufacturing and Regional and Rural Development); © Planet Labs Netherlands B.V. reproduced under licence from Planet and Geoplex, all rights reserved, 2026.',l:BYNC,u:CK+'queensland-imagery-latest-state-program-public-basemap-service',live:1},
 qtopo:{n:'Queensland basemap topographic web service (QldMap_Topo)',c:QLD,l:BY,u:'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldMap_Topo/MapServer',live:1},
 qrel:{n:'Queensland map relief web service (QldMap_Relief)',c:QLD,l:BY,u:'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldMap_Relief/MapServer',live:1},
 otm:{n:'OpenTopoMap',c:'Map data © OpenStreetMap contributors, SRTM | map style © OpenTopoMap',l:{t:'CC-BY-SA (map style), ODbL (OSM data)',u:'https://opentopomap.org/about'},u:'https://opentopomap.org/about',live:1},
 dem:{n:'AWS Terrain Tiles (Terrarium), Registry of Open Data on AWS',c:'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017; SRTM and other terrain data courtesy of the U.S. Geological Survey',l:{t:'Open data, attribution per source (GA CC BY 4.0, SRTM public domain)',u:'https://github.com/tilezen/joerd/blob/master/docs/attribution.md'},u:'https://registry.opendata.aws/terrain-tiles/',live:1},
 lidar:{n:'LiDAR depression candidates (Gympie 1 m windows, Noosa-Gympie 2015 LiDAR via QldDem)',c:QLD+' (LiDAR); candidates derived by GeoFossick',l:BY,u:'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer',asof:'2015-01-01',asofNote:'LiDAR captured 2015; candidates computed 2026-12-11',stale:3650},
 lidcov:{n:'Elevation project extents (LiDAR capture footprints)',c:QLD,l:BY,u:'https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Elevation/ElevationProjectExtents/MapServer',asof:BUILT},
 qpws_tr:{n:'QPWS walking tracks, great walks and trail bike trails (bundled)',c:QLD,l:BY,u:CK+'protected-areas-of-queensland-series',asof:'2026-12-11',stale:90},
 qroads:{n:'Queensland roads and tracks, 4WD sub-class (layer 10, bundled)',c:QLD,l:BY,u:CK+'queensland-roads-and-tracks',asof:'2026-11-26',asofNote:'latest last_edited_date in the fetched features',stale:180},
 osm_tr:{n:'OpenStreetMap tracks and motorcycle-permitted paths (bundled)',c:'© OpenStreetMap contributors',l:ODBL,u:'https://www.openstreetmap.org/copyright',asof:'2026-12-11',stale:60},
 rainviewer:{n:'RainViewer Weather Maps API: past radar frames, 10-minute composites (Australian radar data from the Bureau of Meteorology)',c:'Weather data by RainViewer (rainviewer.com)',l:{t:'RainViewer API terms: free for personal and educational use only; commercial use needs a RainViewer agreement',u:'https://www.rainviewer.com/api.html'},u:'https://www.rainviewer.com/',asof:BUILT,asofNote:'set to the newest frame when the radar loads',stale:1},
 silo:{n:'SILO gridded daily rainfall (daily_rain, 0.05 deg), subset pack for the focus square and Stanthorpe',c:'SILO climate data, Queensland Government (Long Paddock); constructed from Bureau of Meteorology observations',l:BY,u:'https://www.longpaddock.qld.gov.au/silo/',asof:'2026-12-10',asofNote:'last day in the bundled pack',stale:3},
 s2_dea:{n:'DEA Surface Reflectance (Sentinel-2), Geoscience Australia web map service (layer ga_s2m_ard_3)',c:'Contains modified Copernicus Sentinel data 2026, processed by Geoscience Australia (Digital Earth Australia). © Commonwealth of Australia (Geoscience Australia)',l:BY,u:'https://knowledge.dea.ga.gov.au/data/product/dea-surface-reflectance-sentinel-2c-msi/',asof:BUILT,asofNote:'set to the pass date when the layer loads',stale:21},
 mars:{n:'UNEP IMEO Methane Alert and Response System (MARS) detected plumes, subset for the focus square and Stanthorpe',c:'UNEP International Methane Emissions Observatory (IMEO), Eye on Methane, https://methanedata.unep.org',l:{t:'CC BY-NC-SA 4.0 (non-commercial, share-alike)',u:'https://creativecommons.org/licenses/by-nc-sa/4.0/'},u:'https://methanedata.unep.org/download-dataset',asof:'2026-12-11',asofNote:'UNEP file updated 11 Dec 2026 1:03 pm AEST; newest plume worldwide 11 Nov 2026',stale:45},
 slats_woody:{n:'SLATS 2024 woody vegetation extent (Environment/SLATS MapServer layer 256), rasterised to woody % per 0.0025 deg (~250 m) cell for the focus square and Stanthorpe',c:'© State of Queensland (Department of the Environment, Tourism, Science and Innovation) 2026. Statewide Landcover and Trees Study (SLATS)',l:BY,u:'https://www.data.qld.gov.au/dataset/2023-24-slats-report',asof:'2026-11-03',asofNote:'woody extent mapped from 2024 Sentinel-2 imagery (2023-24 SLATS reporting period), published 3 Nov 2026; pack built 12 Dec 2026',stale:400,warn:'Mapped from 2024 imagery: clearing or regrowth since then is not shown.'},
 osm_fuel:{n:'Fuel stations: OpenStreetMap amenity=fuel (bundled for the focus square and Stanthorpe; Update fetches again on tap)',c:'© OpenStreetMap contributors',l:ODBL,u:'https://www.openstreetmap.org/copyright',asof:'2026-12-11',asofNote:'OSM database as of 11 Dec 2026 8:58 pm AEST (bundled copy)',stale:60},
 safety_model:{n:'GeoFossick hiker water, energy and timing model (estimate, documented in the Profiles tab)',c:'GeoFossick; Naismith rule for time; canopy from SLATS 2024 woody extent, with a labelled protected-area heuristic only outside SLATS coverage',l:OWN,u:'',asof:'2026-12-11',asofNote:'model version of 11 Dec 2026'},
 user:{n:'Your own records, saved only on this phone',c:'You',l:{t:'Your data (not shared)',u:''},u:'',own:1},
 demo:{n:'GeoFossick disturbance demo: invented example events (not real detections)',c:'GeoFossick (example data)',l:{t:'Example data, no external source',u:''},u:'',asof:'2026-12-11',asofNote:'invented for the demo'}
};
var GF_HIDDEN=[ /* feeds hidden because a keyless endpoint or the exact licence/credit text could not be confirmed (checked 2026-12-11) */
 {n:'Sentinel-5P NO2 and CH4',why:'No keyless tile service with confirmed terms. Copernicus Data Space needs a free account and OAuth token; the NASA GIBS TROPOMI NO2 tiles are keyless but their terms page could not be read to confirm the credit text; no keyless CH4 tiles found.'},
 {n:'Sentinel-1 radar backscatter (DEA)',why:'Keyless DEA web map exists, but its product licence page could not be read to confirm the licence and credit text.'},
 {n:'Sentinel-3',why:'No keyless tile service found; Copernicus Australasia DISCOVER and Copernicus Data Space are download portals or need an account.'},
 {n:'BoM radar images',why:'Need a paid BoM data licence to show inside an app; GeoFossick links to the BoM radar page instead.'}];
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function age(d){return Math.floor((Date.now()-new Date(d+'T00:00:00').getTime())/864e5);}
function hm(d){return d.toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit'});}
function asof(s,o){if(s.own)return 'Saved by you on this phone'+(o&&o.date?' ('+esc(o.date)+')':'');
  if(s.live){return navigator.onLine?'Live: fetched from the service when shown ('+hm(o&&o.at||new Date())+' today). The service publishes no edit date.':'<span class="gf-stale">⚠ Offline: live layer, nothing newer than what this phone already loaded.</span>';}
  var a=age(s.asof),lim=s.stale||90,old=a>lim,t=esc(s.asof)+' ('+a+' d old)'+(s.asofNote?', '+esc(s.asofNote):'');
  return (old||s.warn)?'<span class="gf-stale">⚠ '+t+(old?'. Older than '+lim+' days, check for updates.':'')+(s.warn?' '+esc(s.warn):'')+'</span>':t;}
function row(id,o){var s=S[id];if(!s)return '';
  return '<div class="gf-attr-r"><div><i>Source:</i> '+(s.u?'<a href="'+esc(s.u)+'" target="_blank" rel="noopener">'+esc(s.n)+'</a>':esc(s.n))+'</div><div><i>Credit:</i> '+esc(s.c)+'</div><div><i>Licence:</i> '+(s.l.u?'<a href="'+esc(s.l.u)+'" target="_blank" rel="noopener">'+esc(s.l.t)+'</a>':esc(s.l.t))+'</div><div><i>Data as of:</i> '+asof(s,o)+'</div></div>';}
/* gfSrc(['geology','minocc'], {at:Date}) -> one collapsed chevron covering every source of the item */
function gfSrc(ids,o){ids=(Array.isArray(ids)?ids:[ids]).filter(function(i){return S[i];});if(!ids.length)return '';
  return '<details class="gf-attr"><summary>Source <span class="gf-chev" aria-hidden="true">▸</span></summary><div class="gf-attr-b">'+ids.map(function(i){return row(i,o);}).join('')+'</div></details>';}
/* map layer id -> source ids */
var LAYER={'ov-geology':'geology','ov-minocc':'minocc','ov-fossick':'fossick','ov-amp':'amp','ov-tenure':'tenure','ov-parks':'parks','ov-streams':'streams','ov-trails':'trails','ov-bh':'bh','ov-gamin':'gamin','ov-qfes':'qfes','ov-hotspot':'hotspot','ov-unworked':'unworked','srch-occ':'minocc_local','sky-rv':'rainviewer','sky-silo':'silo','sky-s2':'s2_dea','sky-meth':'mars','sf-fuel':'osm_fuel','sf-perm':'fossick','sf-park':'parks','sf-flood':'streams','sf-route':'safety_model','sf-canopy':'slats_woody'};
window.GF_SRC=S;window.GF_HIDDEN=GF_HIDDEN;window.gfSrc=gfSrc;window.gfSrcLayer=function(l){return LAYER[l]||String(l).replace(/^ov-/,'');};
})();
