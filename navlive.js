/* Outdoor Adventure Oz 20261229b: live traffic, webcams, TMR cameras, TomTom BYO key and route-avoidance prefs.
   Loaded by nav.html ONLY (never index.html / log.html / weather.html). navsight.js, findlog.js and personal.js stay zero-network.
   - QLDTraffic v2 events (State of Queensland, TMR, CC BY 4.0): fetched only while the "live events" layer is on or you are
     driving / following, refreshed every 5 min, never cached to disk (a stale event is worse than none); offline = flagged, no errors.
   - TMR traffic & flood webcams: positions bundled (data/nav-qld/tmr_webcams.geojson, refreshed from the v1 webcams API when it
     answers); the snapshot image itself is only requested when you tap a webcam.
   - TMR fixed / red-light / combined / point-to-point camera sites: bundled data/nav-qld/tmr_fixed_cameras.geojson (the State
     publishes road + suburb only, so every pin carries its geocoding precision).
   - TomTom: Bring-your-own free key kept in localStorage only; zero TomTom requests while the key is empty. */
(function () {
  'use strict';
  var V = '20270102a';
  /* public open-data key TMR publishes for the QLDTraffic API (https://qldtraffic.qld.gov.au/more/Developers.html) */
  var QT_KEY = '3e83add325cbb69ac4d8e5bf433d770b';
  /* 20270102a E-06: only the open-data GeoJSON (ACAO *). The v2 API answers browsers with 429 and no CORS header, so it is no longer tried */
  var EVENTS_URLS = ['https://data.qldtraffic.qld.gov.au/events_v2.geojson'];
  var WEBCAMS_API = 'https://api.qldtraffic.qld.gov.au/v1/webcams?apikey=' + QT_KEY;
  var WEBCAMS_LOCAL = 'data/nav-qld/tmr_webcams.geojson';
  var TMR_URL = 'data/nav-qld/tmr_fixed_cameras.geojson';
  var TOLL_URL = 'data/nav-qld/toll_roads_seq.geojson';
  var TT_FLOW = 'https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=';
  var LS_KEY = 'oao-tomtom-key', LS_LAYERS = 'oao-live-layers', LS_AVOID = 'oao-route-avoid';
  /* 20270102a E-07: refresh every 10 min (was 5) and only while the layer is on or you are driving; the browser revalidates the
     2.6 MB feed with If-Modified-Since / If-None-Match (cache: 'no-cache'), so an unchanged feed costs a 304, not a re-download */
  var REFRESH_MS = 600000, STALE_MS = 1800000;
  var QT_ATTR = 'QLDTraffic, State of Queensland (Department of Transport and Main Roads) · CC BY 4.0';
  var TMR_ATTR = 'State of Queensland (TMR) camera locations table · CC BY 4.0';
  var CATS = {
    Crash: { e: '💥', c: '#d6336c', label: 'Crash' }, Congestion: { e: '🚗', c: '#f08c00', label: 'Congestion' },
    Hazard: { e: '⚠️', c: '#e8590c', label: 'Hazard' }, Flooding: { e: '🌊', c: '#1971c2', label: 'Flooding' },
    Roadworks: { e: '🚧', c: '#d9a400', label: 'Roadworks' }, 'Special event': { e: '🎪', c: '#7048e8', label: 'Special event' }
  };
  var KINDS = {
    fixed: { e: '📸', c: '#c92a2a', label: 'Fixed speed camera', src: 'tmr-fixed' },
    redlight: { e: '🚦', c: '#e67700', label: 'Red-light camera', src: 'tmr-red' },
    combined: { e: '🚦', c: '#ae3ec9', label: 'Combined red-light & speed camera', src: 'tmr-combined' },
    p2p: { e: '⏱️', c: '#4263eb', label: 'Point-to-point average speed section', src: 'tmr-p2p' }
  };
  var EMPTY = { type: 'FeatureCollection', features: [] };
  function $(id) { return document.getElementById(id); }
  function map() { return window.navMap; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (_) { return d; } }
  function lsSet(k, v) { try { if (v == null || v === '') localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) {} }
  function lsJson(k, d) { try { var v = JSON.parse(lsGet(k, '')); return v && typeof v === 'object' ? v : d; } catch (_) { return d; } }
  function hm(t) { try { return new Date(t).toLocaleTimeString('en-AU', { timeZone: 'Australia/Brisbane', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (_) { return ''; } }
  function dmy(t) { try { return new Date(t).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (_) { return ''; } }
  function online() { return navigator.onLine !== false; }
  function walk(g, out) { (function w(x) { if (typeof x[0] === 'number') out.push([x[0], x[1]]); else x.forEach(w); })(g); return out; }
  function geomPts(g) { if (!g) return []; if (g.type === 'GeometryCollection') { var o = []; (g.geometries || []).forEach(function (x) { walk(x.coordinates, o); }); return o; } return walk(g.coordinates, []); }
  function bbox(cs) { var b = [999, 999, -999, -999]; cs.forEach(function (c) { if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1]; }); return b; }

  var layersPref = lsJson(LS_LAYERS, {});
  var L = { events: layersPref.events !== false, webcams: layersPref.webcams === true, tmr: layersPref.tmr !== false, flow: layersPref.flow !== false };
  var avoidPref = lsJson(LS_AVOID, {});
  var AV = { tolls: !!avoidPref.tolls, mobile: !!avoidPref.mobile, fixed: !!avoidPref.fixed, red: !!avoidPref.red };
  var S = {
    ev: { list: [], at: 0, state: 'idle', err: null, src: null, timer: 0, reqs: 0 },
    cams: { feats: null, meta: null, p: null }, tolls: { list: null, p: null },
    web: { feats: null, src: null, p: null }, tt: { downUntil: 0, why: '', flow: false, reqs: 0, checked: '' }, layers: false
  };

  /* ---------- QLDTraffic live events ---------- */
  function wantEvents() { var G = window.__navGo || {}; return L.events || !!(G.nav && G.nav.on) || !!G.drive; }
  function normEvent(f) {
    var p = f.properties || {}, cat = CATS[p.event_type] ? p.event_type : 'Hazard', pts = geomPts(f.geometry);
    if (!pts.length) return null;
    var imp = p.impact || {}, rs = p.road_summary || {}, du = p.duration || {};
    var closed = /closed/i.test((imp.impact_subtype || '') + ' ' + (imp.impact_type || ''));
    return { id: String(p.id), cat: cat, type: p.event_type || 'Hazard', sub: p.event_subtype || '', road: rs.road_name || '', loc: rs.locality || '', lga: rs.local_government_area || '',
      desc: p.description || '', advice: p.advice || '', impact: [imp.impact_type, imp.impact_subtype].filter(Boolean).join(': '), dir: imp.direction || '', delay: imp.delay || '',
      closed: closed, start: du.start || '', end: du.end || '', updated: p.last_updated || '', prio: p.event_priority || '', pts: pts, c: pts[Math.floor(pts.length / 2)], bb: bbox(pts), geom: f.geometry };
  }
  function fetchJson(u, ms, mode) {
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 15000), o = { cache: mode || 'no-store' }; if (ctl) o.signal = ctl.signal;
    return fetch(u, o).then(function (r) { clearTimeout(to); if (!r.ok) throw new Error('HTTP ' + r.status); var lm = r.headers.get('Last-Modified') || r.headers.get('ETag') || ''; if (lm && mode === 'no-cache' && lm === S.ev.lm && S.ev.list.length && S.ev.state === 'ok') { S.ev.same = (S.ev.same || 0) + 1; return { features: null, same: true }; } S.ev.lm = lm; return r.json(); }, function (e) { clearTimeout(to); throw e; });
  }
  function loadEvents(force) {
    clearTimeout(S.ev.timer); S.ev.timer = 0;
    if (!wantEvents()) { renderStatus(); return Promise.resolve(S.ev.list); }
    if (!online()) { S.ev.state = 'offline'; S.ev.list = S.ev.at && Date.now() - S.ev.at < STALE_MS ? S.ev.list : []; drawEvents(); renderStatus(); schedule(); return Promise.resolve(S.ev.list); }
    if (!force && S.ev.at && Date.now() - S.ev.at < REFRESH_MS - 5000) { schedule(); return Promise.resolve(S.ev.list); }
    S.ev.state = 'loading'; renderStatus();
    var i = 0;
    function next() {
      var u = EVENTS_URLS[i++]; if (!u) return Promise.reject(new Error(S.ev.err || 'feed unavailable'));
      S.ev.reqs++;
      return fetchJson(u, 20000, 'no-cache').then(function (j) { if (j && j.same) return j; if (!j || !j.features) throw new Error('bad feed'); S.ev.src = u.split('?')[0]; return j; }).catch(function (e) { S.ev.err = (e && e.message) || String(e); return next(); });
    }
    return next().then(function (j) {
      if (j && j.same) return S.ev.list; /* feed unchanged since the last fetch (same Last-Modified / ETag): keep the parsed list */
      /* 20261229b: normalise the statewide feed in <= 8 ms slices so the UI never stalls while it arrives */
      var src = j.features.filter(function (f) { return f && f.properties && (f.properties.status || 'Published') === 'Published'; }), out = [], k = 0;
      return new Promise(function (ok) { (function run() { var t0 = performance.now(); for (; k < src.length; k++) { var e = normEvent(src[k]); if (e) out.push(e); if (performance.now() - t0 > 8 && k + 1 < src.length) { k++; setTimeout(run, 0); return; } } ok(out); })(); });
    }).then(function (list) {
      S.ev.list = list;
      S.ev.at = Date.now(); S.ev.state = 'ok'; S.ev.err = null;
      drawEvents(); renderStatus(); schedule(); fire('oao-live-events'); return S.ev.list;
    }).catch(function (e) {
      S.ev.state = online() ? 'error' : 'offline'; S.ev.err = (e && e.message) || String(e);
      /* 20270102a M-6: after a feed error the old events are cleared (a stale closure is worse than none); route cards say "Live traffic unavailable" */
      if (S.ev.state === 'error' || !(S.ev.at && Date.now() - S.ev.at < STALE_MS)) S.ev.list = [];
      drawEvents(); renderStatus(); schedule(); return S.ev.list;
    });
  }
  function schedule() { clearTimeout(S.ev.timer); if (wantEvents()) S.ev.timer = setTimeout(function () { if (document.visibilityState !== 'hidden') loadEvents(false); else schedule(); }, REFRESH_MS); }
  function freshEvents() { return S.ev.state === 'ok' && S.ev.at && Date.now() - S.ev.at < STALE_MS ? S.ev.list : []; }
  function fire(n) { try { document.dispatchEvent(new CustomEvent(n)); } catch (_) {} }

  /* ---------- bundled TMR cameras, toll roads, webcams ---------- */
  function ensureCams() {
    if (S.cams.feats) return Promise.resolve(S.cams.feats);
    /* 20270102a E-01: a failed load is remembered as an error (S.cams.err) so routes say "cameras not checked", and retried next time */
    if (!S.cams.p) S.cams.p = fetchJson(TMR_URL + '?v=' + V, 20000).then(function (d) { S.cams.meta = d.meta || {}; S.cams.feats = d.features || []; S.cams.err = false; drawCams(); fire('oao-live-cams'); return S.cams.feats; }).catch(function () { S.cams.p = null; S.cams.err = true; return []; });
    return S.cams.p;
  }
  function ensureTolls() {
    if (S.tolls.list) return Promise.resolve(S.tolls.list);
    if (!S.tolls.p) S.tolls.p = fetchJson(TOLL_URL + '?v=' + V, 20000).then(function (d) {
      S.tolls.list = (d.features || []).map(function (f) { var cs = geomPts(f.geometry); return { name: (f.properties || {}).name || 'Toll road', coords: cs, bb: bbox(cs) }; });
      return S.tolls.list;
    }).catch(function () { S.tolls.p = null; return []; });
    return S.tolls.p;
  }
  function ensureWebcams() {
    if (S.web.feats) return Promise.resolve(S.web.feats);
    if (!S.web.p) S.web.p = (online() ? fetchJson(WEBCAMS_API, 12000).then(function (j) { if (!j || !j.features || !j.features.length) throw new Error('empty'); S.web.src = 'live'; return j; }) : Promise.reject(new Error('offline')))
      .catch(function () { return fetchJson(WEBCAMS_LOCAL + '?v=' + V, 15000).then(function (j) { S.web.src = 'bundled'; return j; }); })
      .then(function (j) { S.web.feats = (j.features || []).filter(function (f) { return f.geometry && f.properties && f.properties.image_url; }); drawWebcams(); renderStatus(); return S.web.feats; })
      .catch(function () { S.web.p = null; return []; });
    return S.web.p;
  }
  function tmrPoints() {
    return (S.cams.feats || []).filter(function (f) { return f.geometry.type === 'Point'; }).map(function (f) {
      var p = f.properties, k = KINDS[p.kind] || KINDS.fixed, exact = /^intersection/.test(p.precision || '');
      return { c: f.geometry.coordinates, src: k.src, kind: p.kind, road: p.road, suburb: p.suburb, precision: p.precision, exact: exact, id: p.id };
    });
  }
  function tmrSections() {
    return (S.cams.feats || []).filter(function (f) { return f.geometry.type === 'LineString'; }).map(function (f) { var p = f.properties; return { coords: f.geometry.coordinates, src: 'tmr-p2p', kind: 'p2p', road: p.road, suburb: p.suburb, precision: p.precision, id: p.id, bb: bbox(f.geometry.coordinates) }; });
  }

  /* ---------- map layers ---------- */
  function ensureLayers() {
    var m = map(); if (!m || !m.getStyle || !m.getStyle()) return false;
    if (S.layers && m.getSource('oao-live-ev')) return true;
    S.layers = true;
    m.addSource('oao-live-ev', { type: 'geojson', data: EMPTY, attribution: 'QLDTraffic © State of Queensland (TMR) CC BY 4.0' });
    m.addLayer({ id: 'lyr-oao-ev-line', type: 'line', source: 'oao-live-ev', filter: ['==', ['get', 'g'], 'line'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'col'], 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 15, 7], 'line-opacity': 0.85, 'line-dasharray': [2, 1] } });
    m.addLayer({ id: 'lyr-oao-ev', type: 'circle', source: 'oao-live-ev', filter: ['==', ['get', 'g'], 'pt'],
      paint: { 'circle-color': ['get', 'col'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4, 12, 7, 16, 10], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    m.addSource('oao-tmr-cam', { type: 'geojson', data: EMPTY, attribution: 'Camera sites © State of Queensland (TMR) CC BY 4.0, geocoded with OpenStreetMap (ODbL)' });
    m.addLayer({ id: 'lyr-oao-tmr-p2p', type: 'line', source: 'oao-tmr-cam', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': '#4263eb', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 2, 14, 6], 'line-opacity': 0.7, 'line-dasharray': [1, 1.2] } });
    m.addLayer({ id: 'lyr-oao-tmr', type: 'circle', source: 'oao-tmr-cam', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-color': ['get', 'col'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3.5, 12, 6.5, 16, 9], 'circle-stroke-color': ['case', ['get', 'exact'], '#ffffff', '#ffe066'], 'circle-stroke-width': 2 } });
    m.addSource('oao-webcam', { type: 'geojson', data: EMPTY, attribution: 'Webcams © State of Queensland (TMR) CC BY 4.0' });
    m.addLayer({ id: 'lyr-oao-webcam', type: 'circle', source: 'oao-webcam',
      paint: { 'circle-color': '#0b7285', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4, 12, 7, 16, 10], 'circle-stroke-color': '#e3fafc', 'circle-stroke-width': 2.5 } });
    ['lyr-oao-ev', 'lyr-oao-ev-line', 'lyr-oao-tmr', 'lyr-oao-tmr-p2p', 'lyr-oao-webcam'].forEach(function (id) {
      m.on('click', id, onLayerClick);
      m.on('mouseenter', id, function () { m.getCanvas().style.cursor = 'pointer'; });
      m.on('mouseleave', id, function () { m.getCanvas().style.cursor = ''; });
    });
    return true;
  }
  var lastPop = 0;
  function onLayerClick(e) {
    var now = performance.now(); if (now - lastPop < 250) return; lastPop = now;
    var f = e.features && e.features[0]; if (!f) return;
    /* an Outdoor Adventure Oz POI (fuel, camp, waterhole ...) under the finger wins: nav.js opens its popup, this layer stays quiet */
    try {
      var pt = e.point, m = map(), box = [[pt.x - 14, pt.y - 14], [pt.x + 14, pt.y + 14]];
      if (m.queryRenderedFeatures(box).some(function (x) { var id = x.layer && x.layer.id || ''; return id.indexOf('lyr-oao-') !== 0 && id.indexOf('lyr-go-') !== 0 && id.indexOf('lyr-me-') !== 0 && x.geometry && x.geometry.type === 'Point' && /^lyr-(seq|qld|poi|nsw|private|towns)/.test(id); })) return;
    } catch (_) {}
    window.__navEatClickUntil = now + 450; window.__navPoiAt = now;
    var lid = f.layer.id, html = '', ll = e.lngLat;
    if (lid === 'lyr-oao-ev' || lid === 'lyr-oao-ev-line') { var ev = S.ev.list.filter(function (x) { return x.id === String(f.properties.id); })[0]; if (ev) html = eventHtml(ev); }
    else if (lid === 'lyr-oao-tmr' || lid === 'lyr-oao-tmr-p2p') html = camHtml(f.properties);
    else if (lid === 'lyr-oao-webcam') html = webcamHtml(f.properties);
    if (!html) return;
    var pop = new maplibregl.Popup({ maxWidth: '300px', className: 'oao-live-pop' }).setLngLat(f.geometry.type === 'Point' ? f.geometry.coordinates : ll).setHTML(html).addTo(map());
    var img = pop.getElement() && pop.getElement().querySelector('img[data-webcam]');
    if (img) {
      img.addEventListener('load', function () { var t = pop.getElement().querySelector('.oao-wc-time'); if (t) t.textContent = 'Snapshot loaded ' + hm(Date.now()) + ' AEST (latest image TMR is publishing)'; });
      img.addEventListener('error', function () { var t = pop.getElement().querySelector('.oao-wc-time'); if (t) t.textContent = online() ? 'Snapshot unavailable right now (TMR camera offline or not updating).' : 'Snapshot needs signal: you are offline.'; img.remove(); });
    }
    window.__oaoLastPopup = { layer: lid, text: (pop.getElement() || {}).textContent || '' };
  }
  function eventHtml(ev) {
    var k = CATS[ev.cat] || CATS.Hazard;
    return '<div class="oao-pop"><b>' + k.e + ' ' + esc(ev.type) + (ev.sub && ev.sub !== 'N/A' ? ' — ' + esc(ev.sub) : '') + '</b>' +
      '<div>' + esc([ev.road, ev.loc].filter(Boolean).join(', ')) + (ev.dir ? ' · ' + esc(ev.dir) : '') + '</div>' +
      (ev.impact ? '<div class="oao-imp' + (ev.closed ? ' closed' : '') + '">' + esc(ev.impact) + (ev.delay ? ' · delay ' + esc(ev.delay) : '') + '</div>' : '') +
      (ev.desc ? '<div>' + esc(ev.desc) + '</div>' : '') + (ev.advice ? '<div><i>' + esc(ev.advice) + '</i></div>' : '') +
      '<div class="nav-small">Since ' + esc(dmy(ev.start)) + ' AEST · updated ' + esc(dmy(ev.updated)) + ' AEST · feed fetched ' + esc(hm(S.ev.at)) + ' AEST</div>' +
      '<div class="nav-small">Source ▸ ' + QT_ATTR + '</div>' +
      '<button type="button" class="ngs-link" data-nav-dir="1" data-lon="' + ev.c[0] + '" data-lat="' + ev.c[1] + '" data-label="' + esc(k.e + ' ' + ev.type + ' — ' + ev.road) + '">🧭 Directions</button></div>';
  }
  function camHtml(p) {
    var k = KINDS[p.kind] || KINDS.fixed, m = S.cams.meta || {};
    return '<div class="oao-pop"><b>' + k.e + ' ' + esc(k.label) + '</b><div>' + esc(p.road) + ' · ' + esc(p.suburb) + '</div>' +
      '<div class="nav-small">Position: ' + esc(p.precision || 'approximate') + '.</div>' +
      '<div class="nav-small">Source ▸ ' + TMR_ATTR + ' (page updated ' + esc(m.data_as_of || '2026-08-31') + '). The State publishes road + suburb only; pin geocoded with OpenStreetMap (ODbL).</div></div>';
  }
  function webcamHtml(p) {
    var u = String(p.image_url || ''), bust = u + (u.indexOf('?') < 0 ? '?' : '&') + 't=' + Math.floor(Date.now() / 60000);
    return '<div class="oao-pop oao-wc"><b>📹 ' + esc(p.description || 'TMR webcam') + '</b>' +
      '<div class="nav-small">' + esc([p.locality, p.district].filter(Boolean).join(' · ')) + (p.direction ? ' · facing ' + esc(p.direction) : '') + '</div>' +
      (online() ? '<img data-webcam="1" alt="Latest public snapshot from this TMR webcam" src="' + esc(bust) + '" referrerpolicy="no-referrer">' : '') +
      '<div class="nav-small oao-wc-time">' + (online() ? 'Loading the latest snapshot…' : 'Snapshot needs signal: you are offline.') + '</div>' +
      '<div class="nav-small">Source ▸ TMR traffic &amp; flood webcams, State of Queensland · CC BY 4.0</div></div>';
  }
  function setData(id, fc) { var m = map(), s = m && m.getSource(id); if (s) s.setData(fc); }
  function vis(id, on) { var m = map(); if (m && m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); }
  function drawEvents() {
    if (!ensureLayers()) return;
    var fs = [];
    if (L.events) freshEvents().forEach(function (ev) {
      var k = CATS[ev.cat] || CATS.Hazard;
      if (ev.geom && /LineString/.test(JSON.stringify(ev.geom.type)) || (ev.geom && ev.geom.type === 'GeometryCollection')) {
        var lines = []; (function w(g) { if (!g) return; if (g.type === 'GeometryCollection') g.geometries.forEach(w); else if (g.type === 'LineString') lines.push(g.coordinates); else if (g.type === 'MultiLineString') lines = lines.concat(g.coordinates); })(ev.geom);
        lines.forEach(function (l) { fs.push({ type: 'Feature', properties: { id: ev.id, g: 'line', col: k.c }, geometry: { type: 'LineString', coordinates: l } }); });
      }
      fs.push({ type: 'Feature', properties: { id: ev.id, g: 'pt', col: k.c, cat: ev.cat }, geometry: { type: 'Point', coordinates: ev.c } });
    });
    setData('oao-live-ev', { type: 'FeatureCollection', features: fs });
    window.__oaoLive = info();
  }
  function drawCams() {
    if (!ensureLayers()) return;
    var fs = L.tmr ? (S.cams.feats || []).map(function (f) { var p = f.properties, k = KINDS[p.kind] || KINDS.fixed; return { type: 'Feature', geometry: f.geometry, properties: { id: p.id, kind: p.kind, road: p.road, suburb: p.suburb, precision: p.precision, col: k.c, exact: /^intersection/.test(p.precision || '') } }; }) : [];
    setData('oao-tmr-cam', { type: 'FeatureCollection', features: fs });
    window.__oaoLive = info();
  }
  function drawWebcams() {
    if (!ensureLayers()) return;
    var fs = L.webcams ? (S.web.feats || []).map(function (f) { return { type: 'Feature', geometry: { type: 'Point', coordinates: f.geometry.coordinates.slice(0, 2) }, properties: f.properties }; }) : [];
    setData('oao-webcam', { type: 'FeatureCollection', features: fs });
    window.__oaoLive = info();
  }

  /* ---------- TomTom BYO key: flow overlay + routing hooks ---------- */
  function ttKey() { var k = lsGet(LS_KEY, '').trim(); return /^[A-Za-z0-9_-]{16,64}$/.test(k) ? k : ''; }
  function ttUsable() { return !!ttKey() && online() && Date.now() > S.tt.downUntil; }
  function ttFail(status) {
    S.tt.why = status === 403 || status === 401 ? 'TomTom rejected the key (HTTP ' + status + ')' : status === 429 ? 'TomTom free daily cap reached (HTTP 429)' : 'TomTom unavailable (' + status + ')';
    S.tt.downUntil = Date.now() + (status === 403 || status === 401 ? 3600000 : 900000); renderStatus();
  }
  function drawFlow() {
    var m = map(); if (!m || !m.getStyle || !m.getStyle()) return;
    var want = L.flow && !!ttKey() && online();
    if (m.getLayer('lyr-oao-flow')) m.removeLayer('lyr-oao-flow');
    if (m.getSource('oao-tt-flow')) m.removeSource('oao-tt-flow');
    S.tt.flow = false;
    if (!want) { window.__oaoLive = info(); return; }
    m.addSource('oao-tt-flow', { type: 'raster', tiles: [TT_FLOW + encodeURIComponent(ttKey())], tileSize: 256, maxzoom: 18, attribution: 'Live traffic flow © TomTom' });
    var before = m.getLayer('lyr-go-alt') ? 'lyr-go-alt' : undefined;
    m.addLayer({ id: 'lyr-oao-flow', type: 'raster', source: 'oao-tt-flow', paint: { 'raster-opacity': 0.85 } }, before);
    S.tt.flow = true; window.__oaoLive = info();
  }
  function checkKey() {
    var k = ttKey(); if (!k) { S.tt.checked = ''; renderStatus(); return Promise.resolve(false); }
    if (!online()) { S.tt.checked = 'offline'; renderStatus(); return Promise.resolve(false); }
    S.tt.reqs++;
    return fetch(TT_FLOW.replace('{z}', '10').replace('{x}', '949').replace('{y}', '594') + encodeURIComponent(k), { cache: 'no-store' }).then(function (r) {
      if (r.ok) { S.tt.checked = 'ok'; S.tt.downUntil = 0; } else { S.tt.checked = 'HTTP ' + r.status; ttFail(r.status); }
      renderStatus(); return r.ok;
    }).catch(function (e) { S.tt.checked = 'error'; renderStatus(); return false; });
  }

  /* ---------- route avoidance prefs ---------- */
  var AVOID_LABELS = { tolls: '💳 Tolls', mobile: '📷 Mobile cams', fixed: '📸 Fixed / P2P', red: '🚦 Red-light' };
  var AVOID_TITLES = {
    tolls: 'Avoid toll roads (Gateway, Logan Motorway, CLEM7, AirportlinkM7, Legacy Way, Go Between Bridge)',
    mobile: 'Avoid QPS mobile speed camera & trailer candidate zones', fixed: 'Avoid TMR fixed speed and point-to-point average-speed cameras', red: 'Avoid TMR red-light and combined red-light/speed cameras'
  };
  function setAvoid(k, v) {
    if (!(k in AV)) return;
    AV[k] = v == null ? !AV[k] : !!v; lsSet(LS_AVOID, JSON.stringify(AV));
    if (k === 'fixed' || k === 'red') ensureCams();
    if (k === 'tolls') ensureTolls();
    renderAvoid(); fire('oao-avoid-change');
  }
  function avoidChips() {
    return '<div class="ngs-avoid" role="group" aria-label="Route avoidance">' + Object.keys(AVOID_LABELS).map(function (k) {
      return '<button type="button" class="ngs-av" data-avoid="' + k + '" aria-pressed="' + AV[k] + '" title="' + esc(AVOID_TITLES[k]) + '">' + (AV[k] ? '✓ ' : '') + 'Avoid ' + AVOID_LABELS[k] + '</button>'; }).join('') + '</div>';
  }
  function renderAvoid() {
    document.querySelectorAll('[data-avoid-set]').forEach(function (c) { c.checked = !!AV[c.dataset.avoidSet]; });
    document.querySelectorAll('[data-avoid]').forEach(function (b) { var k = b.dataset.avoid; b.setAttribute('aria-pressed', String(!!AV[k])); b.textContent = (AV[k] ? '✓ ' : '') + 'Avoid ' + AVOID_LABELS[k]; });
  }

  /* ---------- drawer UI ---------- */
  function renderStatus() {
    var el = $('nav-live-status'); if (!el) return;
    var ev = S.ev, t;
    if (!L.events && !wantEvents()) t = '🚧 Live events off.';
    else if (ev.state === 'offline') t = ev.list.length ? '📴 Live traffic feed OFFLINE — still showing the ' + ev.list.length + ' events fetched ' + hm(ev.at) + ' AEST (dropped once 30 min old; no new updates without signal).' : '📴 Live traffic feed OFFLINE — no signal, so no live events are shown.';
    else if (ev.state === 'loading') t = '⏳ Fetching QLDTraffic live events…';
    else if (ev.state === 'error') t = '⚠️ Live traffic feed unavailable (' + esc(ev.err || 'error') + ') — no live events shown.';
    else if (ev.state === 'ok') { var c = {}; ev.list.forEach(function (x) { c[x.cat] = (c[x.cat] || 0) + 1; }); t = '🟢 Live: ' + ev.list.length + ' QLDTraffic events (' + Object.keys(c).map(function (k) { return (CATS[k] || CATS.Hazard).e + ' ' + c[k]; }).join(' · ') + ') · fetched ' + hm(ev.at) + ' AEST, refreshes every 5 min.'; }
    else t = '🚧 Live events load when the layer is on.';
    var k = ttKey();
    var tt = !k ? 'TomTom: no key saved, so routes use OSRM + QLDTraffic and no TomTom request is made.' : (S.tt.downUntil > Date.now() ? 'TomTom: ' + S.tt.why + ' — falling back to OSRM + QLDTraffic.' : 'TomTom key saved' + (S.tt.checked === 'ok' ? ' and working' : S.tt.checked ? ' (check: ' + S.tt.checked + ')' : '') + ': live flow overlay + traffic-aware routes.');
    el.innerHTML = t + '<br>' + esc(tt) + (L.webcams ? '<br>📹 Webcams: ' + (S.web.feats ? S.web.feats.length + ' (' + (S.web.src === 'live' ? 'positions from the live TMR API' : 'bundled positions; snapshots load on tap') + ')' : 'loading…') : '');
    window.__oaoLive = info();
  }
  function initUi() {
    var anchor = $('nav-alerts-sec') || ($('nav-loc-search') && $('nav-loc-search').closest('.nav-sec'));
    if (!anchor || $('nav-live-sec')) return !!$('nav-live-sec');
    var d = document.createElement('div'); d.className = 'nav-sec'; d.id = 'nav-live-sec';
    d.innerHTML = '<h2>Live Traffic &amp; Cameras</h2>' +
      '<div id="nav-live-status" class="nav-small" role="status" aria-live="polite"></div>' +
      '<label class="nav-chk"><input type="checkbox" data-live-layer="events" id="nav-live-events"> <span class="nav-sw nav-sw-dot" style="background:#e8590c"></span> 🚧 Live traffic events (QLDTraffic: crashes, congestion, hazards, flooding, roadworks)</label>' +
      '<label class="nav-chk"><input type="checkbox" data-live-layer="webcams" id="nav-live-webcams"> <span class="nav-sw nav-sw-dot" style="background:#0b7285"></span> 📹 TMR traffic &amp; flood webcams (tap for the latest snapshot)</label>' +
      '<label class="nav-chk"><input type="checkbox" data-live-layer="tmr" id="nav-live-tmr"> <span class="nav-sw nav-sw-dot" style="background:#c92a2a"></span> 📸 TMR fixed (red) · 🚦 red-light (amber) · combined (magenta) · ⏱️ point-to-point (blue dashed) cameras</label>' +
      '<label class="nav-chk"><input type="checkbox" data-live-layer="flow" id="nav-live-flow"> <span class="nav-sw nav-sw-dot" style="background:linear-gradient(90deg,#2f9e44,#f08c00,#e03131)"></span> Live traffic flow overlay (needs your TomTom key)</label>' +
      '<h3 class="nav-h3">Route avoidance</h3>' +
      Object.keys(AVOID_LABELS).map(function (k) { return '<label class="nav-chk"><input type="checkbox" data-avoid-set="' + k + '" id="nav-avoid-' + k + '"> ' + esc(AVOID_TITLES[k]) + '</label>'; }).join('') +
      '<p class="nav-small">Saved on this phone. Every route option is scored against these; the cleanest route is picked first and, if every option still hits one, a short bounded detour is tried. Avoid zones stay a hard no-go regardless.</p>' +
      '<h3 class="nav-h3">Live Traffic (TomTom Free Key)</h3>' +
      '<div class="nav-tt-row"><input type="password" id="nav-tt-key" autocomplete="off" spellcheck="false" placeholder="Paste your free TomTom API key" aria-label="TomTom API key"><button type="button" id="nav-tt-save" class="nav-btn">Save</button><button type="button" id="nav-tt-clear" class="nav-btn">Clear</button></div>' +
      '<p class="nav-small">Optional. Get a free personal key at developer.tomtom.com (no credit card). It is stored only on this phone and sent only to api.tomtom.com; while the box is empty the app makes no TomTom request at all. With a key: Waze-style green/orange/red live flow + traffic-aware ETAs and rerouting (TomTom Routing, traffic=true). Without a key, offline, or past the free daily cap: OSRM routes + QLDTraffic events.</p>' +
      '<p class="nav-small">Sources: ' + QT_ATTR + ' · TMR webcams (CC BY 4.0) · ' + TMR_ATTR + ', pins geocoded from road + suburb (OSM, ODbL) · QPS mobile camera candidate zones (CC BY 4.0) · toll roads: OpenStreetMap toll=yes (ODbL).</p>';
    anchor.parentNode.insertBefore(d, anchor.nextSibling);
    d.querySelectorAll('[data-live-layer]').forEach(function (c) { c.checked = !!L[c.dataset.liveLayer]; });
    var inp = $('nav-tt-key'); inp.value = lsGet(LS_KEY, '');
    $('nav-tt-save').addEventListener('click', function () { saveKey(inp.value); });
    $('nav-tt-clear').addEventListener('click', function () { inp.value = ''; saveKey(''); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveKey(inp.value); } });
    renderAvoid(); renderStatus();
    return true;
  }
  function saveKey(v) {
    v = String(v || '').trim();
    if (v && !/^[A-Za-z0-9_-]{16,64}$/.test(v)) { var s = $('nav-live-status'); if (s) s.innerHTML += '<br>⚠️ That does not look like a TomTom key (letters/digits, 16-64 characters). Not saved.'; return false; }
    lsSet(LS_KEY, v); S.tt.downUntil = 0; S.tt.checked = ''; S.tt.why = '';
    drawFlow(); renderStatus(); fire('oao-tt-change');
    if (v) checkKey();
    return true;
  }
  function setLayer(k, on) {
    if (!(k in L)) return;
    L[k] = !!on; lsSet(LS_LAYERS, JSON.stringify(L));
    document.querySelectorAll('[data-live-layer="' + k + '"]').forEach(function (c) { c.checked = L[k]; });
    if (k === 'events') { if (L.events) loadEvents(false); drawEvents(); }
    else if (k === 'tmr') { ensureCams().then(drawCams); drawCams(); }
    else if (k === 'webcams') { if (L.webcams) ensureWebcams().then(drawWebcams); drawWebcams(); }
    else if (k === 'flow') drawFlow();
    renderStatus();
  }
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.dataset) return;
    if (t.dataset.liveLayer) setLayer(t.dataset.liveLayer, t.checked);
    else if (t.dataset.avoidSet) setAvoid(t.dataset.avoidSet, t.checked);
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-avoid]'); if (!b) return;
    e.preventDefault(); setAvoid(b.dataset.avoid);
  });
  addEventListener('online', function () { loadEvents(true); drawFlow(); renderStatus(); });
  addEventListener('offline', function () { S.ev.state = 'offline'; drawFlow(); renderStatus(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && wantEvents() && Date.now() - S.ev.at > REFRESH_MS) loadEvents(false); });

  function info() {
    var c = {}; S.ev.list.forEach(function (x) { c[x.cat] = (c[x.cat] || 0) + 1; });
    return { version: V, layers: { events: L.events, webcams: L.webcams, tmr: L.tmr, flow: L.flow }, avoid: { tolls: AV.tolls, mobile: AV.mobile, fixed: AV.fixed, red: AV.red },
      events: { state: S.ev.state, n: S.ev.list.length, cats: c, at: S.ev.at, src: S.ev.src, err: S.ev.err, reqs: S.ev.reqs, same: S.ev.same || 0, refreshMs: REFRESH_MS, urls: EVENTS_URLS.slice() }, camErr: !!S.cams.err,
      tmr: { n: (S.cams.feats || []).length, meta: S.cams.meta ? { data_as_of: S.cams.meta.data_as_of, count_published: S.cams.meta.count_published } : null },
      webcams: { n: (S.web.feats || []).length, src: S.web.src }, tolls: (S.tolls.list || []).length,
      tomtom: { key: !!ttKey(), usable: ttUsable(), flow: S.tt.flow, down: S.tt.downUntil > Date.now() ? S.tt.why : '', checked: S.tt.checked, reqs: S.tt.reqs } };
  }
  window.gfNavLive = {
    VERSION: V, info: info, loadEvents: loadEvents, events: freshEvents, ensureCams: ensureCams, ensureTolls: ensureTolls, ensureWebcams: ensureWebcams,
    tmrPoints: tmrPoints, tmrSections: tmrSections, camErr: function () { return !!S.cams.err && (AV.fixed || AV.red || L.tmr); }, tolls: function () { return S.tolls.list || []; },
    avoid: function () { return { tolls: AV.tolls, mobile: AV.mobile, fixed: AV.fixed, red: AV.red }; }, setAvoid: setAvoid, avoidChips: avoidChips,
    ttKey: ttKey, ttUsable: ttUsable, ttFail: ttFail, ttCount: function () { S.tt.reqs++; }, saveKey: saveKey, setLayer: setLayer, checkKey: checkKey,
    KINDS: KINDS, CATS: CATS, QT_ATTR: QT_ATTR, TMR_ATTR: TMR_ATTR, eventHtml: eventHtml,
    wakeEvents: function () { if (!S.ev.at || Date.now() - S.ev.at > REFRESH_MS) loadEvents(false); else schedule(); }
  };
  function start() {
    var m = map(); if (!m) { setTimeout(start, 300); return; }
    /* 20261229b: start-up work is split over separate tasks (layers, panel UI, data) so launch never blocks the UI in one go */
    var go = function () {
      ensureLayers();
      setTimeout(function () {
        initUi() || setTimeout(initUi, 800);
        /* 20261229d: one data job per task (each parses its own JSON), so a slow phone never sees one long start-up task */
        var jobs = [function () { if (L.tmr || AV.fixed || AV.red) ensureCams(); }, function () { if (AV.tolls) ensureTolls(); }, function () { if (L.webcams) ensureWebcams(); },
          function () { if (L.events) loadEvents(false); }, function () { drawFlow(); }, function () { renderStatus(); }];
        (function nextJob() { var f = jobs.shift(); if (!f) return; f(); setTimeout(nextJob, 0); })();
      }, 0);
    };
    if (window.__navReady || (m.isStyleLoaded && m.isStyleLoaded())) go(); else m.once('load', function () { setTimeout(go, 50); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
