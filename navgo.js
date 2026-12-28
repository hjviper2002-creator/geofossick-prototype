/* Outdoor Adventure Oz — Google-Maps-style navigation (v=20261228f). Loaded by nav.html ONLY.
   1. My Location: always-visible floating GPS button, live blue dot + accuracy ring + heading cone (watchPosition while
      the user has asked for location), follow-me, one-tap Recentre, honest out-of-SEQ notice. Never drops stacking pins.
   2. Long-press (about 0.55 s, touch or mouse) or "Directions" on any popup drops a destination pin and opens a bottom sheet:
      real routes only (never a two-point straight line). Drive = public OSRM road router with alternatives when online;
      4WD / Trail bike / Bushwalk (and Drive when offline) = the on-device trail router (core/trail_router.js) over the
      graded trail packs, which also work offline from the SEQ outdoor pack.
   3. Start route: compact HUD (next step, remaining distance and ETA, Recentre, Stop), follows live GPS and travel heading,
      pauses follow when the map is dragged.
   4. Speed camera candidate zones (QPS, CC BY 4.0) and the user's private on-device sightings near the route: the road
      section through each zone is highlighted and an approach banner shows, with the mandatory honest wording.
   Standing rules kept: Avoid zones are a hard no-go (a route crossing one is refused, never offered), amber tenure notice,
   attribution, no background polling (GPS is watched only after the user taps My Location / Directions / Start). */
(function () {
  'use strict';
  var V = '20261228f';
  var R = window.gfRules, E = window.gfEngine;
  var SEQ_BB = [151.15, -28.95, 154.46, -25.29];
  var OSRM = 'https://router.project-osrm.org/route/v1/driving/';
  var CAM_URL = 'data/nav-seq/cameras/qld_speed_camera_zones.json';
  var CAM_NOTICE = 'Approved mobile speed camera candidate zone — not a live deployment';
  var CAM_ATTR = 'QPS Road Safety Camera Office · CC BY 4.0';
  var CAM_NEAR_M = 150, CAM_AHEAD_M = 600, CAM_HALF_M = 250, LONG_MS = 550;
  var TRAVEL = { drive: '🚗 Drive', '4wd': '🚙 4WD', mtb: '🚵 MTB / Push Bike', bike: '🏍️ Trail Bike', roadbike: '🚴 Road Cycling', walk: '🥾 Walk' };
  var OSRM_BIKE = 'https://routing.openstreetmap.de/routed-bike/route/v1/bike/';
  var TRAIL_INDEX = 'data/nav-seq/trails/index.json';

  function map() { return window.navMap; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return R && R.esc ? R.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(msg, kind, id) { if (E && E.toast) E.toast(msg, { kind: kind || 'info', id: id || 'navgo' }); }
  function phone() { return window.innerWidth <= 640; }

  /* ---------- geometry ---------- */
  function dist(a, b) { var kx = 111320 * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180); return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 110574); }
  function bearing(a, b) { var f1 = a[1] * Math.PI / 180, f2 = b[1] * Math.PI / 180, dl = (b[0] - a[0]) * Math.PI / 180;
    var y = Math.sin(dl) * Math.cos(f2), x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl); return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360; }
  function angDiff(a, b) { var d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
  function bbox(cs) { var b = [999, 999, -999, -999]; cs.forEach(function (c) { if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1]; }); return b; }
  function bbHit(a, b) { return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]); }
  var QLD_BB = [137.9, -29.2, 153.6, -10.0], NSW_BB = [140.99, -37.6, 153.7, -28.1];
  function inBB(c, b) { return c[0] >= b[0] && c[0] <= b[2] && c[1] >= b[1] && c[1] <= b[3]; }
  function inCov(c) { return inBB(c, QLD_BB) || inBB(c, NSW_BB); }
  function inSeq(c) { return c[0] >= SEQ_BB[0] && c[0] <= SEQ_BB[2] && c[1] >= SEQ_BB[1] && c[1] <= SEQ_BB[3]; }
  function prep(r) { if (r.cum) return r; var cum = [0], L = 0; for (var i = 1; i < r.coords.length; i++) { L += dist(r.coords[i - 1], r.coords[i]); cum.push(L); } r.cum = cum; r.len = L || 1; r.bb = bbox(r.coords); return r; }
  /* nearest point on the polyline: perpendicular distance (m) and distance along the route (m) */
  function project(r, p) { prep(r); var cs = r.coords, best = { d: Infinity, along: 0, i: 0 }, kx = 111320 * Math.cos(p[1] * Math.PI / 180), ky = 110574;
    for (var i = 1; i < cs.length; i++) { var a = cs[i - 1], b = cs[i], ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky, bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky,
      dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, qx = ax + t * dx, qy = ay + t * dy, d = Math.hypot(qx, qy);
      if (d < best.d) best = { d: d, along: r.cum[i - 1] + t * (r.cum[i] - r.cum[i - 1]), i: i, t: t }; }
    return best; }
  function pointAt(r, along) { prep(r); var cs = r.coords, cum = r.cum; if (along <= 0) return cs[0]; if (along >= r.len) return cs[cs.length - 1];
    for (var i = 1; i < cs.length; i++) if (cum[i] >= along) { var t = (along - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); return [cs[i - 1][0] + t * (cs[i][0] - cs[i - 1][0]), cs[i - 1][1] + t * (cs[i][1] - cs[i - 1][1])]; }
    return cs[cs.length - 1]; }
  function slice(r, a0, a1) { prep(r); a0 = Math.max(0, a0); a1 = Math.min(r.len, a1); var out = [pointAt(r, a0)];
    for (var i = 0; i < r.coords.length; i++) if (r.cum[i] > a0 && r.cum[i] < a1) out.push(r.coords[i]); out.push(pointAt(r, a1)); return out; }
  function circle(c, m) { var pts = [], kx = 111320 * Math.cos(c[1] * Math.PI / 180); for (var i = 0; i <= 48; i++) { var a = i / 48 * Math.PI * 2; pts.push([c[0] + Math.cos(a) * m / kx, c[1] + Math.sin(a) * m / 110574]); } return pts; }
  function fmtD(m) { return m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' km' : (m >= 100 ? Math.round(m / 10) * 10 : Math.max(0, Math.round(m))) + ' m'; }
  function fmtT(s) { var m = Math.max(1, Math.round(s / 60)); return m >= 60 ? Math.floor(m / 60) + ' h ' + ('0' + m % 60).slice(-2) + ' min' : m + ' min'; }
  function arrive(s) { try { return new Date(Date.now() + s * 1000).toLocaleTimeString('en-AU', { timeZone: 'Australia/Brisbane', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (_) { return ''; } }
  function normRoad(s) { return String(s || '').toLowerCase().replace(/\b(road|rd|street|st|highway|hwy|drive|dr|avenue|ave|parade|pde|lane|ln|motorway|mwy|connection|conn|court|ct|crescent|cres|terrace|tce|boulevard|bvd|way|place|pl)\b/g, '').replace(/[^a-z0-9]/g, ''); }

  /* ---------- state ---------- */
  var st = {
    loc: { state: 'off', follow: false, fix: null, watchId: null, hadFix: false, outside: false, err: null },
    dest: null, destLabel: null, start: null, travel: 'drive', routes: [], sel: 0, computing: false, seq: 0, msg: '',
    nav: { on: false }, cams: null, camP: null, routeCams: [], alert: null, pending: null
  };
  var meMarker = null, destMarker = null, startMarker = null, sheet = null, hud = null, fab = null, covChip = null, layersOn = false;

  /* ---------- map layers ---------- */
  function ready(fn) { var m = map(); if (!m) return; if (window.__navReady || (m.isStyleLoaded && m.isStyleLoaded())) fn(); else m.once('load', function () { setTimeout(fn, 0); }); }
  var EMPTY = { type: 'FeatureCollection', features: [] };
  function ensureLayers() {
    var m = map(); if (!m || layersOn || !m.getStyle()) return;
    layersOn = true;
    m.addSource('nav-me-acc', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'lyr-me-acc-fill', type: 'fill', source: 'nav-me-acc', paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.14 } });
    m.addLayer({ id: 'lyr-me-acc-line', type: 'line', source: 'nav-me-acc', paint: { 'line-color': '#1a73e8', 'line-width': 1.2, 'line-opacity': 0.55 } });
    m.addSource('nav-go-routes', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'lyr-go-alt', type: 'line', source: 'nav-go-routes', filter: ['all', ['==', ['get', 'sel'], 0], ['==', ['get', 'appr'], 0]], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['case', ['==', ['get', 'blocked'], 1], '#c9a3a3', '#7d9cc4'], 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 15, 6], 'line-opacity': 0.85 } });
    m.addLayer({ id: 'lyr-go-sel-casing', type: 'line', source: 'nav-go-routes', filter: ['all', ['==', ['get', 'sel'], 1], ['==', ['get', 'appr'], 0]], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#0b3d91', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 8, 15, 14] } });
    m.addLayer({ id: 'lyr-go-sel', type: 'line', source: 'nav-go-routes', filter: ['all', ['==', ['get', 'sel'], 1], ['==', ['get', 'appr'], 0]], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#1a73e8', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 5, 15, 9] } });
    m.addLayer({ id: 'lyr-go-appr', type: 'line', source: 'nav-go-routes', filter: ['all', ['==', ['get', 'sel'], 1], ['==', ['get', 'appr'], 1]],
      paint: { 'line-color': '#1a73e8', 'line-width': 3, 'line-dasharray': [1.2, 1.4] } });
    m.addSource('nav-go-cam', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'lyr-go-cam-glow', type: 'line', source: 'nav-go-cam', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffa94d', 'line-width': ['case', ['==', ['get', 'active'], 1], 26, 18], 'line-blur': 6, 'line-opacity': 0.75 } });
    m.addLayer({ id: 'lyr-go-cam', type: 'line', source: 'nav-go-cam', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['case', ['==', ['get', 'src'], 'private'], '#c026d3', '#c92a2a'], 'line-width': ['case', ['==', ['get', 'active'], 1], 9, 6.5] } });
    m.on('click', 'lyr-go-alt', function (e) { var f = e.features && e.features[0]; if (f && !st.nav.on) { window.__navEatClickUntil = performance.now() + 400; select(Number(f.properties.i)); } });
    m.on('mouseenter', 'lyr-go-alt', function () { m.getCanvas().style.cursor = 'pointer'; });
    m.on('mouseleave', 'lyr-go-alt', function () { m.getCanvas().style.cursor = ''; });
  }
  var TOP = ['lyr-go-alt', 'lyr-go-sel-casing', 'lyr-go-sel', 'lyr-go-appr', 'lyr-go-cam-glow', 'lyr-go-cam', 'lyr-me-acc-fill', 'lyr-me-acc-line'];
  function raise() { var m = map(); TOP.forEach(function (id) { if (m.getLayer(id)) try { m.moveLayer(id); } catch (_) {} }); }

  /* ---------- 1. My Location ---------- */
  function setLocState(s) {
    st.loc.state = s;
    if (fab) { fab.dataset.state = s; fab.setAttribute('aria-pressed', String(s === 'follow')); fab.title = s === 'follow' ? 'Following your location' : s === 'located' ? 'Recentre on my location' : s === 'locating' ? 'Finding your location…' : 'Show my location'; }
    publish();
  }
  function drawMe() {
    var f = st.loc.fix, m = map(); if (!f || !m) return;
    ready(function () {
      ensureLayers();
      if (!meMarker) {
        var el = document.createElement('div'); el.className = 'nav-me'; el.setAttribute('aria-label', 'My location');
        el.innerHTML = '<div class="nav-me-cone"></div><div class="nav-me-dot"></div>';
        meMarker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(f.c).addTo(m);
      }
      meMarker.setLngLat(f.c);
      meMarker.getElement().classList.toggle('has-heading', f.heading != null);
      meMarker.setRotation(f.heading != null ? f.heading : 0);
      var src = m.getSource('nav-me-acc');
      drawAcc();
    });
  }
  /* accuracy ring: skipped when it would be under ~3 px (a sub-pixel polygon at low zoom upsets some GPU drivers and blanks a map tile) */
  var accKey = '';
  function drawAcc() {
    var f = st.loc.fix, m = map(); if (!f || !m) return;
    var src = m.getSource('nav-me-acc'); if (!src) return;
    var mpp = 156543.03 * Math.cos(f.c[1] * Math.PI / 180) / Math.pow(2, m.getZoom());
    var show = f.acc > 3 && f.acc / mpp >= 3;
    var key = show ? f.c.join(',') + ':' + f.acc : 'none';
    if (key === accKey) return; accKey = key;
    src.setData({ type: 'FeatureCollection', features: show ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle(f.c, Math.min(f.acc, 5000))] } }] : [] });
  }
  function coverage(c) {
    var out = !inCov(c);
    if (out && !st.loc.outside) toast('You are outside Queensland and NSW. Outdoor Adventure Oz layers (tracks, fire trails, camping, fishing, waterholes) do not cover this spot; base maps, parks and roads still work.', 'warn', 'gps-cov');
    st.loc.outside = out;
    if (covChip) covChip.hidden = !out || covChip.dataset.dismissed === '1';
    if (!out && covChip) covChip.dataset.dismissed = '';
  }
  function onFix(p) {
    var c = [p.coords.longitude, p.coords.latitude], prev = st.loc.fix, t = p.timestamp || Date.now();
    var moved = prev ? dist(prev.c, c) : 0, dt = prev ? Math.max(0.5, (t - prev.t) / 1000) : 1;
    var spd = (p.coords.speed != null && isFinite(p.coords.speed)) ? p.coords.speed : (prev ? moved / dt : 0);
    var hd = (p.coords.heading != null && isFinite(p.coords.heading) && spd > 0.7) ? p.coords.heading : (prev && moved > 4 ? bearing(prev.c, c) : (prev ? prev.heading : null));
    if (prev && prev.c[0] === c[0] && prev.c[1] === c[1] && Math.round(p.coords.accuracy || 0) === prev.acc && !st.loc.err) { prev.wall = Date.now(); return; } // repeat of the same fix
    st.loc.fix = { c: c, acc: Math.round(p.coords.accuracy || 0), heading: hd, speed: spd, t: t, wall: Date.now() };
    st.loc.err = null;
    var first = !st.loc.hadFix; st.loc.hadFix = true;
    drawMe(); coverage(c);
    var m = map();
    if (st.nav.on) navTick();
    else if (st.loc.follow && m) m.easeTo({ center: c, zoom: first ? Math.max(m.getZoom(), 15) : m.getZoom(), duration: first ? 700 : 500 });
    if (!st.nav.on) freeCamCheck();
    setLocState(st.loc.follow ? 'follow' : 'located');
    renderFrom();
    if (st.pending) { var fn = st.pending; st.pending = null; fn(); }
  }
  function onFixErr(err) {
    if (err && err.code === 3 && st.loc.hadFix) return; // a slow fix keeps the last good position
    stopWatch();
    st.loc.err = err; st.loc.follow = false; setLocState('off');
    toast(E && E.gpsErrorMessage ? E.gpsErrorMessage(err) : 'Could not get your GPS position.', 'error', 'gps');
    var rs = $('nav-route-status'); if (rs) rs.textContent = 'GPS unavailable (' + ((err && err.message) || 'no fix') + '). Long-press a start point or use "Choose start on map".';
    if (st.pending) { st.pending = null; st.computing = false; st.msg = 'GPS unavailable — tap "Choose start on map", then tap where you are starting from.'; renderSheet(); }
  }
  function startWatch() {
    if (!navigator.geolocation) { toast('GPS is not available on this device.', 'error', 'gps'); return false; }
    if (st.loc.watchId != null) return true;
    if (!st.loc.fix) setLocState('locating');
    st.loc.watchId = navigator.geolocation.watchPosition(onFix, onFixErr, { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
    watchdog();
    return true;
  }
  /* Some phones (and emulators) pause watchPosition updates; while the user is following or navigating, ask for a fresh
     fix if none has arrived for 4 s. Device GPS only, no network; stops as soon as follow / navigation stops. */
  var dog = 0;
  function watchdog() {
    clearInterval(dog); dog = 0;
    if (!navigator.geolocation) return;
    dog = setInterval(function () {
      if (st.loc.watchId == null || !(st.loc.follow || st.nav.on)) { clearInterval(dog); dog = 0; return; }
      if (st.loc.fix && Date.now() - st.loc.fix.wall < 4000) return;
      navigator.geolocation.getCurrentPosition(onFix, function () {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 });
    }, 4000);
  }
  function stopWatch() { if (st.loc.watchId != null) { try { navigator.geolocation.clearWatch(st.loc.watchId); } catch (_) {} } st.loc.watchId = null; }
  function locate() {
    var m = map();
    st.loc.follow = true;
    if (st.nav.on) { recentre(); return; }
    if (st.loc.fix) { m.easeTo({ center: st.loc.fix.c, zoom: Math.max(m.getZoom(), 15), duration: 600 }); setLocState('follow'); }
    startWatch(); watchdog();
  }

  /* ---------- 2. Long-press + destination sheet ---------- */
  var lastLP = 0;
  function longPressAt(point) {
    var S = window.__navState || {};
    if (S.tapStage || st.nav.on || document.getElementById('nav-sight-tapnote')) return false;
    if (performance.now() - (window.__navPoiAt || 0) < 650) return false; // a popup opened by this hold: its Directions button routes there
    lastLP = performance.now();
    window.__navEatClickUntil = performance.now() + 500;
    var ll = map().unproject([point.x, point.y]);
    openDest([ll.lng, ll.lat], null);
    return true;
  }
  function bindLongPress() {
    var m = map(), cv = m.getCanvas(), timer = 0, sx = 0, sy = 0, active = false;
    function pt(ev) { var r = cv.getBoundingClientRect(), t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]) || ev; return { x: t.clientX - r.left, y: t.clientY - r.top }; }
    function cancel() { if (timer) clearTimeout(timer); timer = 0; active = false; }
    function start(ev) {
      if (ev.touches && ev.touches.length > 1) { cancel(); return; }
      if (!ev.touches && ev.button !== 0) return;
      var p = pt(ev); sx = p.x; sy = p.y; active = true;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { timer = 0; if (!active) return; active = false; longPressAt({ x: sx, y: sy }); }, LONG_MS);
    }
    function move(ev) { if (!active) return; var p = pt(ev); if (Math.hypot(p.x - sx, p.y - sy) > 12) cancel(); }
    cv.addEventListener('touchstart', start, { passive: true });
    cv.addEventListener('touchmove', move, { passive: true });
    cv.addEventListener('touchend', cancel, { passive: true });
    cv.addEventListener('touchcancel', cancel, { passive: true });
    cv.addEventListener('mousedown', start);
    cv.addEventListener('mousemove', move);
    cv.addEventListener('mouseup', cancel);
    cv.addEventListener('mouseleave', cancel);
    m.on('dragstart', cancel); m.on('zoomstart', cancel);
    m.on('contextmenu', function (e) { if (performance.now() - lastLP < 1000) return; longPressAt(e.point); });
  }
  function closeDrawerOnPhone() { var d = $('nav-drawer'); if (phone() && d && !d.classList.contains('collapsed')) { var x = $('nav-drawer-close'); if (x) x.click(); } }
  function openDest(c, label) {
    var m = map();
    st.dest = c; st.destLabel = label || null; st.routes = []; st.sel = 0; st.msg = ''; st.routeCams = []; st.seq++; st.computing = false; st.tried = false;
    if (destMarker) destMarker.remove();
    var el = document.createElement('div'); el.className = 'nav-dest-pin'; el.setAttribute('aria-label', 'Destination');
    destMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(c).addTo(m);
    document.querySelectorAll('.maplibregl-popup').forEach(function (p) { p.remove(); });
    closeDrawerOnPhone();
    ready(function () { ensureLayers(); drawRoutes(); drawCams(); });
    renderSheet();
    publish();
  }
  function closeSheet() {
    st.seq++; st.dest = null; st.routes = []; st.routeCams = []; st.start = null; st.computing = false;
    if (destMarker) { destMarker.remove(); destMarker = null; }
    if (startMarker) { startMarker.remove(); startMarker = null; }
    if (sheet) sheet.hidden = true; document.body.classList.remove('nav-sheet-open');
    var S = window.__navState; if (S && S.tapStage === 'gostart') S.tapStage = null;
    ready(function () { drawRoutes(); drawCams(); });
    publish();
  }
  function fromLabel() {
    if (st.start) return st.start.label;
    if (st.loc.fix) return 'My location (GPS ±' + st.loc.fix.acc + ' m)';
    if (st.loc.state === 'locating') return 'Finding your GPS position…';
    return 'My location (GPS, asked when you tap Directions)';
  }
  function renderFrom() { var el = sheet && sheet.querySelector('.ngs-from-lbl'); if (el) el.textContent = fromLabel(); }
  function renderSheet() {
    if (!st.dest) return;
    if (!sheet) {
      sheet = document.createElement('section'); sheet.id = 'nav-go-sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Directions');
      document.body.appendChild(sheet);
      sheet.addEventListener('click', onSheetClick);
    }
    var sel = st.routes[st.sel], canStart = !!(sel && !sel.blocked && !st.computing);
    sheet.innerHTML =
      '<div class="ngs-hd"><div class="ngs-ttl"><b>' + esc(st.destLabel || '📍 Dropped pin') + '</b><div class="nav-small">' + st.dest[1].toFixed(5) + ', ' + st.dest[0].toFixed(5) + '</div></div>' +
      '<button type="button" class="ngs-x" data-go="close" aria-label="Close directions">×</button></div>' +
      '<div class="ngs-from nav-small"><span>From: <b class="ngs-from-lbl">' + esc(fromLabel()) + '</b></span>' +
      (st.start ? '<button type="button" class="ngs-link" data-go="usegps">Use my GPS</button>' : '<button type="button" class="ngs-link" data-go="pickstart">Choose start on map</button>') + '</div>' +
      '<div class="ngs-modes" role="group" aria-label="Travel mode">' + Object.keys(TRAVEL).map(function (k) {
        return '<button type="button" class="ngs-mode" data-travel="' + k + '" aria-pressed="' + (st.travel === k) + '">' + TRAVEL[k] + '</button>'; }).join('') + '</div>' +
      '<div class="ngs-acts"><button type="button" id="nav-go-dirs" class="ngs-btn ngs-primary" data-go="dirs">🧭 ' + (st.routes.length ? 'Refresh routes' : 'Directions') + '</button>' +
      '<button type="button" id="nav-go-start" class="ngs-btn ngs-start" data-go="start"' + (canStart ? '' : ' disabled') + '>▶ Start route</button></div>' +
      '<div id="nav-go-status" class="nav-small ngs-status" role="status" aria-live="polite">' + esc(st.computing ? 'Finding routes…' : st.msg) + '</div>' +
      '<div id="nav-go-cards" class="ngs-cards" role="listbox" aria-label="Route options">' + st.routes.map(cardHtml).join('') + '</div>' +
      (st.routes.length ? '<div class="ngs-note">Check amber tenure before entering: protected land is observe-and-identify only; private land needs the landholder\'s permission. ' +
        (sel && sel.kind === 'road' ? '' + (sel.bike ? 'Road cycling routes: OSRM bicycle profile (routing.openstreetmap.de) / OpenStreetMap contributors (ODbL).' : 'Road routes: OSRM / OpenStreetMap contributors (ODbL).') + '' : 'Trail routes are computed on this phone from QPWS / QLD Roads &amp; Tracks (CC BY 4.0) and OpenStreetMap (ODbL).') + '</div>' : '');
    sheet.hidden = false; document.body.classList.add('nav-sheet-open');
    publish();
  }
  function cardHtml(r, i) {
    var on = i === st.sel;
    return '<button type="button" class="ngs-card' + (on ? ' on' : '') + (r.blocked ? ' blocked' : '') + '" role="option" aria-selected="' + on + '" data-i="' + i + '">' +
      '<span class="ngs-card-top"><b>' + esc(fmtT(r.s)) + '</b> · ' + esc(fmtD(r.m)) + '</span>' +
      '<span class="ngs-card-lbl">' + esc(r.label) + (r.via ? ' · via ' + esc(r.via) : '') + '</span>' +
      (r.note ? '<span class="ngs-card-note">' + esc(r.note) + '</span>' : '') +
      (r.cams ? '<span class="ngs-card-cam">📷 ' + r.cams + ' speed camera candidate zone' + (r.cams === 1 ? '' : 's') + ' on this route (not live deployments)</span>' : '') +
      (r.blocked ? '<span class="ngs-card-block">Refused: crosses an official Avoid zone (' + esc(r.blocked) + ')</span>' : '') + '</button>';
  }
  function onSheetClick(e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.travel) { st.travel = b.dataset.travel; if (st.routes.length || st.computing || st.tried) directions(); else renderSheet(); return; }
    if (b.dataset.i != null) { select(Number(b.dataset.i)); return; }
    var a = b.dataset.go;
    if (a === 'close') closeSheet();
    else if (a === 'dirs') directions();
    else if (a === 'start') startNav();
    else if (a === 'pickstart') pickStart();
    else if (a === 'usegps') { st.start = null; if (startMarker) { startMarker.remove(); startMarker = null; } if (st.routes.length) directions(); else renderSheet(); }
  }
  function pickStart() {
    var S = window.__navState || {}; S.tapStage = 'gostart';
    st.msg = 'Tap the map where you are starting from.'; renderSheet();
    toast('Tap the map where you are starting from.', 'info', 'navgo-start');
    map().once('click', function (e) {
      if (S.tapStage !== 'gostart') return;
      S.tapStage = null; setStart([e.lngLat.lng, e.lngLat.lat], 'Tapped start ' + e.lngLat.lat.toFixed(5) + ', ' + e.lngLat.lng.toFixed(5));
      directions();
    });
  }
  function setStart(c, label) {
    st.start = { c: c, label: label || 'Start ' + c[1].toFixed(5) + ', ' + c[0].toFixed(5) };
    if (startMarker) startMarker.remove();
    var el = document.createElement('div'); el.className = 'nav-start-pin'; el.setAttribute('aria-label', 'Route start');
    startMarker = new maplibregl.Marker({ element: el }).setLngLat(c).addTo(map());
  }

  /* ---------- routing ---------- */
  function avoidHits(coords) {
    var A = (window.__navState || {}).avoidData; if (!A || !A.features || !R || !R.checkAvoidIntersection) return [];
    var bb = bbox(coords), fs = A.features.filter(function (f) { if (!f._bb) { var cs = []; (function walk(x) { if (typeof x[0] === 'number') cs.push(x); else x.forEach(walk); })(f.geometry.coordinates); f._bb = bbox(cs); } return bbHit(f._bb, bb); });
    if (!fs.length) return [];
    return R.checkAvoidIntersection(coords, { type: 'FeatureCollection', features: fs }).hits.map(function (h) { return h.name; });
  }
  function osrmRoutes(a, b, bike) {
    if (navigator.onLine === false) return Promise.reject(new Error('offline'));
    var url = (bike ? OSRM_BIKE : OSRM) + a[0].toFixed(6) + ',' + a[1].toFixed(6) + ';' + b[0].toFixed(6) + ',' + b[1].toFixed(6) + '?alternatives=3&overview=full&geometries=geojson&steps=true';
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 10000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { clearTimeout(to); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      if (!j || j.code !== 'Ok' || !j.routes || !j.routes.length) throw new Error((j && j.code) || 'no route');
      return j.routes.map(function (rt, i) {
        var steps = (rt.legs[0] && rt.legs[0].steps || []).map(function (s) { return { name: s.name || s.ref || '', ref: s.ref || '', type: s.maneuver.type, mod: s.maneuver.modifier || '', exit: s.maneuver.exit, loc: s.maneuver.location, m: s.distance }; });
        var byLen = steps.filter(function (s) { return s.name; }).slice().sort(function (x, y) { return y.m - x.m; }), via = [];
        byLen.forEach(function (s) { if (via.length < 2 && via.indexOf(s.name) < 0) via.push(s.name); });
        return { kind: 'road', label: i === 0 ? 'Fastest' : 'Alternative ' + i, coords: rt.geometry.coordinates, m: rt.distance, s: rt.duration, steps: steps, via: via.join(', ') };
      });
    }, function (e) { clearTimeout(to); throw e; });
  }
  var TRR_MSG = {
    no_data: 'No mapped tracks for this mode in this area.', off_network: 'The start or destination is more than 3 km from any mapped track for this mode.',
    too_far: 'Over 60 km apart: on-device trail routing covers trips up to 60 km. Use Drive for longer trips.', no_path: 'No connected track path joins these two points.',
    at_destination: 'You are already at this spot.', cap_blocked: 'Every path is steeper than the grade cap.'
  };
  function trailRoutes(a, b, mode) {
    var T = window.gfTrailRouter;
    if (!T || !T.compute) return Promise.reject(new Error('The on-device trail router did not load.'));
    if (window.gfTrails && window.gfTrails.setIndex) window.gfTrails.setIndex(TRAIL_INDEX);
    function one(pref) { return T.compute(a, b, { mode: mode, pref: pref, cap: 3 }); }
    return one('shortest').then(function (r1) {
      if (r1.status !== 'ok') {
        var why = /avoid/.test(r1.status) ? 'Refused: every track path crosses an official Avoid zone' + (r1.zones && r1.zones.length ? ' (' + r1.zones.slice(0, 3).join(', ') + ')' : '') + '. Avoid zones are a hard no-go.' : (TRR_MSG[r1.status] || ('No trail route (' + r1.status + ').'));
        throw new Error(why);
      }
      return one('easiest').then(function (r2) { return [r1, r2]; }, function () { return [r1]; });
    }).then(function (rs) {
      var out = [];
      rs.forEach(function (r, i) {
        if (!r || r.status !== 'ok') return;
        if (i && out.length && Math.abs(r.km - rs[0].km) < Math.max(0.05, rs[0].km * 0.01)) return; // same path as the shortest
        var coords = r.coords.slice(), appr = [];
        if (r.snapA_m > 1) { coords.unshift(r.a); appr.push([r.a, r.coords[0]]); }
        if (r.snapB_m > 1) { coords.push(r.b); appr.push([r.coords[r.coords.length - 1], r.b]); }
        var apprM = (r.snapA_m > 1 ? r.snapA_m : 0) + (r.snapB_m > 1 ? r.snapB_m : 0), off = apprM / 1000 / 3.5 * 3600;
        var steps = [], acc = 0;
        r.steps.forEach(function (s) { steps.push({ name: s.name, type: 'trail', grade: (window.gfTrails && window.gfTrails.TYPES && window.gfTrails.TYPES[mode] && window.gfTrails.TYPES[mode].grades) ? window.gfTrails.TYPES[mode].grades[s.g] : '', alongHint: acc, m: s.m, park: s.park, b: s.b }); acc += s.m; });
        out.push({ kind: 'trail', mode: mode, label: (i === 0 ? 'Trail route — shortest' : 'Trail route — easiest grade') + ' (' + (T.MODES[mode] ? T.MODES[mode].label : mode) + ')', coords: coords, appr: appr,
          m: r.km * 1000 + apprM, s: r.hours * 3600 + off, steps: steps, via: (r.steps.filter(function (s) { return s.name && !/^Connector/.test(s.name); }).map(function (s) { return s.name; })[0] || ''),
          note: 'Hardest section: ' + (r.worstLabel || '—') + (r.park_km > 0.05 ? ' · ' + r.park_km.toFixed(1) + ' km in protected areas (amber)' : '') + (apprM > 1 ? ' · ' + fmtD(apprM) + ' off-track approach (dashed)' : '') + (r.detour ? ' · detours around an Avoid zone' : '') });
      });
      if (!out.length) throw new Error('No trail route.');
      return out;
    });
  }
  function directions() {
    if (!st.dest) return;
    st.tried = true;
    var from = st.start ? st.start.c : (st.loc.fix ? st.loc.fix.c : null);
    var seq = ++st.seq;
    st.computing = true; st.msg = ''; st.routes = []; st.routeCams = []; renderSheet(); drawRoutes(); drawCams();
    if (!from) {
      st.pending = function () { if (seq === st.seq) directions(); };
      if (!startWatch()) { st.pending = null; st.computing = false; st.msg = 'GPS is not available on this device: tap "Choose start on map".'; renderSheet(); }
      else { var s = $('nav-go-status'); if (s) s.textContent = 'Getting your GPS position…'; }
      return;
    }
    var mode = st.travel, note = '';
    var rs = $('nav-route-status'); if (rs) rs.textContent = 'Finding routes to ' + st.dest[1].toFixed(4) + ', ' + st.dest[0].toFixed(4) + ' from ' + (st.start ? 'the tapped start' : 'your GPS position') + '…';
    var p = mode === 'roadbike'
      ? osrmRoutes(from, st.dest, true).then(function (rs) { rs.forEach(function (r, i) { r.label = (i === 0 ? 'Fastest cycling route' : 'Alternative cycling route ' + i); r.bike = true; }); return rs; }).catch(function (e) {
          throw new Error((navigator.onLine === false || /offline|abort|fetch|network/i.test(String(e && e.message))) ? 'Road cycling routes need signal (online bicycle router). Try 🚵 MTB / Push Bike for on-device bush trails.' : 'Bicycle router unavailable (' + ((e && e.message) || e) + ').');
        })
      : mode === 'drive'
      ? osrmRoutes(from, st.dest).catch(function (e) {
          note = (navigator.onLine === false || /offline|abort|fetch|network/i.test(String(e && e.message))) ? 'Road routing needs signal, so these are on-device 4WD / track routes from the saved trail packs.' : 'Road router unavailable (' + ((e && e.message) || e) + '), so these are on-device 4WD / track routes.';
          return trailRoutes(from, st.dest, '4wd');
        })
      : trailRoutes(from, st.dest, mode);
    p.then(function (routes) {
      if (seq !== st.seq) return;
      routes.forEach(function (r) { prep(r); var h = avoidHits(r.coords); if (h.length) r.blocked = h.slice(0, 3).join(', '); });
      st.routes = routes; st.sel = 0;
      for (var i = 0; i < routes.length; i++) if (!routes[i].blocked) { st.sel = i; break; }
      st.computing = false;
      var ok = routes.filter(function (r) { return !r.blocked; }).length;
      st.msg = (note ? note + ' ' : '') + (ok ? routes.length + ' route option' + (routes.length === 1 ? '' : 's') + '. Tap a card or a grey line to choose, then Start route.' : 'Every route found crosses an official Avoid zone, so none is offered. Move the pin outside the hatched area.');
      drawRoutes(); fitRoutes(); renderSheet();
      var sr = st.routes[st.sel];
      if (rs) rs.innerHTML = sr && !sr.blocked ? '<b>' + esc(fmtD(sr.m)) + '</b> (' + esc(sr.label) + ', ~' + esc(fmtT(sr.s)) + ') · Clear of Avoid zones. Check amber tenure before entering.' : 'Route refused (Avoid zone).';
      ensureCams().then(function () { if (seq !== st.seq) return; st.routes.forEach(function (r) { r.camList = matchCams(r); r.cams = r.camList.length; }); st.routeCams = (st.routes[st.sel] || {}).camList || []; drawCams(); renderSheet(); });
    }).catch(function (e) {
      if (seq !== st.seq) return;
      st.computing = false; st.routes = [];
      st.msg = (note ? note + ' ' : '') + ((e && e.message) || 'No route found.') + (mode !== 'drive' ? ' Try 🚗 Drive.' : '');
      if (rs) rs.textContent = 'No route: ' + st.msg;
      drawRoutes(); renderSheet();
    });
  }
  function select(i) {
    if (!st.routes[i] || st.nav.on) return;
    st.sel = i; st.routeCams = st.routes[i].camList || [];
    drawRoutes(); drawCams(); renderSheet();
  }
  function drawRoutes() {
    var m = map(); if (!m || !layersOn) return; var src = m.getSource('nav-go-routes'); if (!src) return;
    var fs = [];
    st.routes.forEach(function (r, i) {
      if (st.nav.on && i !== st.sel) return;
      var sel = i === st.sel ? 1 : 0;
      var core = r.kind === 'trail' && r.appr && r.appr.length ? r.coords.slice(r.appr.length && dist(r.coords[0], r.appr[0][0]) < 0.5 ? 1 : 0, r.coords.length - (r.appr.length && dist(r.coords[r.coords.length - 1], r.appr[r.appr.length - 1][1]) < 0.5 ? 1 : 0)) : r.coords;
      fs.push({ type: 'Feature', properties: { i: i, sel: sel, appr: 0, blocked: r.blocked ? 1 : 0 }, geometry: { type: 'LineString', coordinates: core } });
      (r.appr || []).forEach(function (a) { fs.push({ type: 'Feature', properties: { i: i, sel: sel, appr: 1, blocked: 0 }, geometry: { type: 'LineString', coordinates: a } }); });
    });
    fs.sort(function (a, b) { return a.properties.sel - b.properties.sel; });
    src.setData({ type: 'FeatureCollection', features: fs }); raise();
    window.__navGoDrawn = { routes: st.nav.on ? 1 : st.routes.length, sel: st.sel, vertices: fs.filter(function (f) { return f.properties.sel === 1 && !f.properties.appr; }).map(function (f) { return f.geometry.coordinates.length; })[0] || 0 };
  }
  function fitRoutes() {
    var m = map(); if (!st.routes.length) return;
    var pts = []; st.routes.forEach(function (r) { pts = pts.concat(r.coords); }); pts.push(st.dest); if (st.loc.fix && !st.start) pts.push(st.loc.fix.c);
    var b = bbox(pts);
    /* measure after the cards have laid out so the whole route sits in the map area above the sheet */
    requestAnimationFrame(function () {
      var H = m.getContainer().getBoundingClientRect(), pad;
      if (phone()) {
        var chips = document.getElementById('nav-modes'), topY = chips ? chips.getBoundingClientRect().bottom - H.top : 100;
        var sTop = sheet && !sheet.hidden ? sheet.getBoundingClientRect().top - H.top : H.height - 60;
        var top = Math.max(60, topY + 28), bottom = Math.max(40, H.height - sTop + 18);
        if (H.height - top - bottom < 140) bottom = Math.max(40, H.height - top - 140);
        pad = { top: top, bottom: bottom, left: 36, right: 72 };
      } else pad = { top: 80, bottom: 80, left: 80, right: 440 };
      try { m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad, maxZoom: 16, duration: 0 }); } catch (_) {}
    });
  }

  /* ---------- 4. speed camera candidate zones ---------- */
  function ensureCams() {
    if (st.cams) return Promise.resolve(st.cams);
    if (!st.camP) st.camP = fetch(CAM_URL + '?v=' + V).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (d) {
      var c = d.cols, ix = {}; c.forEach(function (k, i) { ix[k] = i; });
      st.camMeta = d.meta || {};
      st.cams = d.rows.filter(function (row) { return row[ix.prec] !== 'locality-centroid' && row[ix.status] !== 'Parked' && isFinite(row[0]) && isFinite(row[1]); }).map(function (row) {
        return { c: [row[0], row[1]], road: row[ix.road] || 'Road', suburb: row[ix.suburb] || '', prog: row[ix.prog], n: row[ix.n] || 1, src: 'qps' };
      });
      window.__navGoCams = { loaded: st.cams.length };
      return st.cams;
    }).catch(function () { st.camP = null; st.cams = null; return []; });
    return st.camP.then(function (c) { return c || []; });
  }
  function privateCams() {
    var NS = window.gfNavSight; if (!NS || !NS.list) return [];
    var chk = $('nav-sight-chk'); if (chk && !chk.checked) return [];
    return NS.list().map(function (s) { return { c: [+s.lng, +s.lat], road: s.label || s.type || 'Private sighting', suburb: '', src: 'private', type: s.type, t: s.t }; });
  }
  function stepNameAt(r, along) { if (r.kind !== 'road' || !r.steps) return null; var nm = null; for (var i = 0; i < r.steps.length; i++) { if (r.steps[i].along == null) r.steps[i].along = project(r, r.steps[i].loc).along; if (r.steps[i].along <= along + 1) nm = r.steps[i].name; } return nm; }
  function matchCams(r) {
    prep(r);
    var pad = 0.004, bb = [r.bb[0] - pad, r.bb[1] - pad, r.bb[2] + pad, r.bb[3] + pad], out = [];
    (st.cams || []).concat(privateCams()).forEach(function (z) {
      if (z.c[0] < bb[0] || z.c[0] > bb[2] || z.c[1] < bb[1] || z.c[1] > bb[3]) return;
      var p = project(r, z.c); if (p.d > CAM_NEAR_M) return;
      if (z.src === 'qps' && r.kind === 'road') { var nm = stepNameAt(r, p.along); if (nm && normRoad(nm) && normRoad(z.road) && normRoad(nm).indexOf(normRoad(z.road)) < 0 && normRoad(z.road).indexOf(normRoad(nm)) < 0 && p.d > 40) return; } // crosses the camera road, does not drive along it
      if (out.some(function (o) { return Math.abs(o.along - p.along) < 120 && o.src === z.src; })) return;
      out.push({ z: z, src: z.src, road: z.road, suburb: z.suburb, along: p.along, off: Math.round(p.d), a0: p.along - CAM_HALF_M, a1: p.along + CAM_HALF_M });
    });
    out.sort(function (a, b) { return a.along - b.along; });
    return out;
  }
  function drawCams() {
    var m = map(); if (!m || !layersOn) return; var src = m.getSource('nav-go-cam'); if (!src) return;
    var r = st.routes[st.sel], fs = [];
    if (r && st.dest) st.routeCams.forEach(function (c, i) { fs.push({ type: 'Feature', properties: { i: i, src: c.src, active: st.alert && st.alert.c === c ? 1 : 0, road: c.road }, geometry: { type: 'LineString', coordinates: slice(r, c.a0, c.a1) } }); });
    src.setData({ type: 'FeatureCollection', features: fs }); raise();
    window.__navGoCamDrawn = fs.length;
  }

  /* ---------- 3. active navigation ---------- */
  var ARROW = { left: '↰', right: '↱', 'slight left': '↖', 'slight right': '↗', 'sharp left': '↲', 'sharp right': '↳', uturn: '↩', straight: '⬆' };
  function stepText(s) {
    if (!s) return 'Head to the destination';
    var on = s.name ? ' onto ' + s.name : '';
    switch (s.type) {
      case 'depart': return 'Head ' + (s.mod ? s.mod + ' ' : '') + (s.name ? 'on ' + s.name : 'out');
      case 'arrive': return 'Arrive at your destination';
      case 'turn': case 'end of road': return (s.mod === 'straight' ? 'Continue' : 'Turn ' + s.mod) + on;
      case 'roundabout': case 'rotary': case 'roundabout turn': return 'At the roundabout take exit ' + (s.exit || 1) + on;
      case 'fork': return 'Keep ' + (s.mod || 'straight') + ' at the fork' + on;
      case 'merge': return 'Merge ' + (s.mod || '') + on;
      case 'on ramp': return 'Take the ramp' + on;
      case 'off ramp': return 'Take the exit' + on;
      case 'trail': return 'Follow ' + (s.name || 'the track') + (s.grade ? ' (' + s.grade + ')' : '');
      default: return 'Continue' + on;
    }
  }
  function stepArrow(s) { if (!s) return '⬆'; if (s.type === 'arrive') return '🏁'; if (/roundabout|rotary/.test(s.type)) return '↻'; if (s.type === 'trail') return '🥾'; return ARROW[s.mod] || '⬆'; }
  function ensureHud() {
    if (hud) return hud;
    hud = document.createElement('section'); hud.id = 'nav-go-hud'; hud.setAttribute('aria-label', 'Navigation'); hud.hidden = true;
    hud.innerHTML = '<div id="nav-go-camalert" class="ngh-cam" role="alert" hidden></div>' +
      '<div class="ngh-step"><span class="ngh-arrow" aria-hidden="true">⬆</span><div class="ngh-txt"><div class="ngh-dist"></div><div class="ngh-road"></div></div></div>' +
      '<div class="ngh-bar"><div class="ngh-rem" aria-live="polite"></div><button type="button" id="nav-go-recentre" class="ngh-btn" hidden>◎ Recentre</button><button type="button" id="nav-go-stop" class="ngh-btn ngh-stop">✕ Stop</button></div>';
    document.body.appendChild(hud);
    hud.querySelector('#nav-go-recentre').addEventListener('click', recentre);
    hud.querySelector('#nav-go-stop').addEventListener('click', stopNav);
    return hud;
  }
  function startNav() {
    var r = st.routes[st.sel]; if (!r || r.blocked || st.computing) return;
    prep(r);
    if (r.kind === 'road') r.steps.forEach(function (s) { if (s.along == null) s.along = project(r, s.loc).along; });
    else { var a = r.appr && r.appr.length && r.coords[0] === r.appr[0][0] ? dist(r.appr[0][0], r.appr[0][1]) : 0; r.steps.forEach(function (s) { s.along = s.alongHint + a; }); r.steps.push({ type: 'arrive', name: '', along: r.len }); }
    st.nav = { on: true, follow: true, route: r, offCount: 0, lastReroute: 0, arrived: false, along: 0, remM: r.len, remS: r.s };
    st.loc.follow = true; st.alert = null;
    document.body.classList.add('nav-navigating');
    if (sheet) sheet.hidden = true; document.body.classList.remove('nav-sheet-open');
    ensureHud().hidden = false;
    hudCtrl(); setTimeout(hudCtrl, 120);
    drawRoutes(); drawCams();
    ensureCams().then(function () { if (!st.nav.on) return; r.camList = matchCams(r); r.cams = r.camList.length; st.routeCams = r.camList; drawCams(); navTick(); });
    if (st.loc.watchId == null) startWatch();
    watchdog();
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { st.wake = l; }).catch(function () {}); } catch (_) {}
    navTick();
  }
  function navTick() {
    var n = st.nav; if (!n.on) return;
    var r = n.route, f = st.loc.fix, m = map();
    if (f) {
      var pr = project(r, f.c); n.along = pr.along; n.off = pr.d;
      n.remM = Math.max(0, r.len - pr.along); n.remS = r.s * n.remM / r.len;
      if (dist(f.c, r.coords[r.coords.length - 1]) < 35 || n.remM < 25) n.arrived = true;
      if (pr.d > 80 && f.acc < 120 && !n.arrived) n.offCount++; else n.offCount = 0;
      if (n.offCount >= 3 && r.kind === 'road' && navigator.onLine !== false && Date.now() - n.lastReroute > 15000) reroute(f.c);
      st.alert = camAlert(n.along);
      if (n.follow) {
        var hd = (f.heading != null && f.speed > 1.5) ? f.heading : bearing(pointAt(r, Math.max(0, n.along - 5)), pointAt(r, n.along + 40));
        m.easeTo({ center: f.c, bearing: hd, pitch: r.kind === 'road' ? 50 : 35, zoom: r.kind === 'road' ? 16.3 : 16.8, duration: 900 });
      }
      drawCams();
    }
    renderHud();
  }
  function camAlert(along) {
    var best = null;
    st.routeCams.forEach(function (c) { var ahead = c.along - along; if (ahead >= -CAM_HALF_M && ahead <= CAM_AHEAD_M && (!best || ahead < best.ahead)) best = { c: c, ahead: ahead }; });
    return best ? { c: best.c, ahead: best.ahead } : null;
  }
  function alertHtml(a, free) {
    var c = a.c, ahead = a.ahead;
    var where = ahead > 15 ? fmtD(ahead) + ' ahead' : 'in the zone now';
    if (c.src === 'private') return '<b>📍 Private sighting — ' + esc(c.road) + ' · ' + esc(where) + '</b><div>Your own on-device log entry (never uploaded).</div>';
    return '<b>📷 ' + esc(c.road) + (c.suburb ? ', ' + esc(c.suburb) : '') + ' · ' + esc(where) + '</b><div>' + esc(CAM_NOTICE) + '</div><div class="ngh-cam-attr">' + esc(CAM_ATTR) + (free ? ' · no route: zone ahead on your heading' : '') + '</div>';
  }
  function renderHud() {
    var n = st.nav; if (!hud || !n.on) return;
    var r = n.route, next = null;
    for (var i = 0; i < r.steps.length; i++) { var s = r.steps[i]; if (s.type === 'depart' && i === 0 && n.along > 30) continue; if (s.along > n.along + 8 || s.type === 'arrive') { next = s; break; } }
    var dNext = next ? Math.max(0, next.along - n.along) : n.remM;
    hud.querySelector('.ngh-arrow').textContent = n.arrived ? '🏁' : stepArrow(next);
    hud.querySelector('.ngh-dist').textContent = n.arrived ? 'Arrived' : (st.loc.fix ? fmtD(dNext) : 'Waiting for GPS…');
    hud.querySelector('.ngh-road').textContent = n.arrived ? 'You have arrived at your destination' : (n.off > 80 && n.offCount >= 2 ? 'Off route — ' + (r.kind === 'road' && navigator.onLine !== false ? 'rerouting…' : 'head back to the blue line') : stepText(next));
    hud.querySelector('.ngh-rem').innerHTML = '<b>' + esc(fmtT(n.remS)) + '</b> · ' + esc(fmtD(n.remM)) + (arrive(n.remS) ? ' · arrive ' + esc(arrive(n.remS)) + ' AEST' : '');
    hud.querySelector('#nav-go-recentre').hidden = !!n.follow;
    var ca = hud.querySelector('#nav-go-camalert');
    if (st.alert) { ca.innerHTML = alertHtml(st.alert); ca.hidden = false; ca.dataset.src = st.alert.c.src; } else { ca.hidden = true; ca.innerHTML = ''; }
    publish();
  }
  function reroute(from) {
    var n = st.nav, seq = ++st.seq; n.lastReroute = Date.now(); n.offCount = 0;
    osrmRoutes(from, st.dest, st.travel === 'roadbike').then(function (rs) {
      if (seq !== st.seq || !st.nav.on) return;
      var r = rs[0]; if (st.travel === 'roadbike') { r.bike = true; r.label = 'Fastest cycling route'; } prep(r); var h = avoidHits(r.coords); if (h.length) return;
      r.steps.forEach(function (s) { s.along = project(r, s.loc).along; });
      st.routes = [r]; st.sel = 0; n.route = r; r.camList = matchCams(r); r.cams = r.camList.length; st.routeCams = r.camList;
      drawRoutes(); drawCams(); navTick(); toast('Rerouted.', 'info', 'navgo');
    }).catch(function () {});
  }
  function recentre() {
    st.loc.follow = true;
    if (st.nav.on) { st.nav.follow = true; navTick(); } else locate();
    setLocState(st.loc.fix ? 'follow' : st.loc.state);
  }
  function stopNav() {
    if (!st.nav.on) return;
    st.nav = { on: false }; st.alert = null; st.loc.follow = false;
    document.body.classList.remove('nav-navigating');
    if (hud) hud.hidden = true;
    hudCtrl();
    try { if (st.wake) st.wake.release(); } catch (_) {} st.wake = null;
    var m = map(); m.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    drawRoutes(); drawCams(); renderSheet(); setLocState(st.loc.fix ? 'located' : st.loc.state);
  }
  /* GPS follow without a route: alert on a candidate zone ahead on the current heading (no road section to highlight) */
  var freeBanner = null;
  function freeCamCheck() {
    var f = st.loc.fix; if (!f || !st.loc.follow || st.nav.on) { if (freeBanner) freeBanner.hidden = true; return; }
    if (!(f.speed > 4) || f.heading == null) { if (freeBanner) freeBanner.hidden = true; return; }
    ensureCams().then(function () {
      var best = null;
      (st.cams || []).concat(privateCams()).forEach(function (z) { var d = dist(f.c, z.c); if (d > CAM_AHEAD_M || d < 1) return; if (angDiff(bearing(f.c, z.c), f.heading) > 35) return; if (!best || d < best.ahead) best = { c: { src: z.src, road: z.road, suburb: z.suburb }, ahead: d }; });
      if (!freeBanner) { freeBanner = document.createElement('div'); freeBanner.id = 'nav-go-freecam'; freeBanner.className = 'ngh-cam'; freeBanner.setAttribute('role', 'alert'); document.body.appendChild(freeBanner); }
      if (best) { freeBanner.innerHTML = alertHtml(best, true); freeBanner.hidden = false; } else freeBanner.hidden = true;
    });
  }

  /* ---------- public test / integration hooks ---------- */
  function publish() {
    var n = st.nav;
    window.__navGo = {
      sheet: !!(sheet && !sheet.hidden), dest: st.dest, travel: st.travel, computing: st.computing, msg: st.msg, sel: st.sel,
      routes: st.routes.map(function (r) { return { label: r.label, kind: r.kind, km: Math.round(r.m) / 1000, min: Math.round(r.s / 60), vertices: r.coords.length, blocked: r.blocked || null, cams: r.cams || 0 }; }),
      loc: { state: st.loc.state, follow: st.loc.follow, fix: st.loc.fix ? { c: st.loc.fix.c, acc: st.loc.fix.acc, heading: st.loc.fix.heading } : null, outside: st.loc.outside, watching: st.loc.watchId != null },
      nav: n.on ? { on: true, follow: n.follow, remM: Math.round(n.remM), remS: Math.round(n.remS), along: Math.round(n.along || 0), arrived: n.arrived, step: hud ? hud.querySelector('.ngh-road').textContent : '' } : { on: false },
      alert: st.alert ? { road: st.alert.c.road, src: st.alert.c.src, ahead: Math.round(st.alert.ahead) } : null,
      routeCams: st.routeCams.map(function (c) { return { road: c.road, src: c.src, along: Math.round(c.along), off: c.off }; })
    };
  }
  window.gfNavGo = {
    VERSION: V, locate: locate, recentre: recentre, longPressAt: longPressAt, openDest: openDest, close: closeSheet, directions: directions,
    setTravel: function (t) { if (TRAVEL[t]) { st.travel = t; renderSheet(); } }, select: select, start: startNav, stop: stopNav, setStart: setStart, ensureCams: ensureCams,
    planBetween: function (a, b, label) { setStart(a, 'Route start ' + a[1].toFixed(5) + ', ' + a[0].toFixed(5)); openDest(b, label || null); directions(); },
    routeTo: function (c, label) { openDest(c, label || null); directions(); },
    info: function () { publish(); return window.__navGo; },
    /* automated checks feed positions here (same path as a real GPS fix) */
    simulateFix: function (lon, lat, acc, heading, speed) { onFix({ coords: { longitude: lon, latitude: lat, accuracy: acc == null ? 8 : acc, heading: heading == null ? null : heading, speed: speed == null ? null : speed }, timestamp: Date.now() }); },
    routeCoords: function () { var r = st.nav.on ? st.nav.route : st.routes[st.sel]; return r ? r.coords : null; }, CAM_NOTICE: CAM_NOTICE
  };

  /* ---------- UI wiring ---------- */
  /* 20261228b: on a phone the turn-by-turn HUD spans the top of the screen; push the zoom / compass controls below it */
  function hudCtrl() {
    var c = document.querySelector('#nav-map .maplibregl-ctrl-top-right'); if (!c) return;
    c.style.marginTop = '';
    if (hud && !hud.hidden && st.nav && st.nav.on && window.innerWidth < 700) {
      var hb = hud.getBoundingClientRect().bottom, ct = c.getBoundingClientRect().top;
      if (hb > ct) c.style.marginTop = Math.round(hb - ct + 6) + 'px';
    }
    placeFab();
  }
  function placeFab() {
    if (!fab) return;
    var c = document.querySelector('#nav-map .maplibregl-ctrl-top-right');
    var b = c ? c.getBoundingClientRect().bottom : 0;
    fab.style.top = Math.round(Math.max(b, 60) + 10) + 'px';
    var fc = document.getElementById('nav-go-freecam'); if (fc) fc.style.top = Math.round(Math.max(b, 60) + 6) + 'px';
  }
  /* 20261227b H5: on a phone, nudge the map so an opened popup sits between the mode chips and the footer */
  function fitPopup(pop, m) {
    try {
      if (!pop.isOpen()) return; /* 20261228b: desktop too (tall popups ran past the bottom / under the top bar at 1280x800) */
      var el = pop.getElement(); if (!el) return;
      var r = el.getBoundingClientRect(), chips = $('nav-modes'), foot = $('nav-footer');
      var top = (chips ? chips.getBoundingClientRect().bottom : 100) + 8, bottom = (foot ? foot.getBoundingClientRect().top : window.innerHeight) - 8;
      var dy = r.top < top ? r.top - top : (r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : 0);
      if (Math.abs(dy) > 2) m.panBy([0, dy], { duration: 250 });
    } catch (_) {}
  }
  if (window.maplibregl && maplibregl.Popup && !maplibregl.Popup.prototype.__gfFit) {
    var _pAdd = maplibregl.Popup.prototype.addTo;
    maplibregl.Popup.prototype.addTo = function (m) { var r = _pAdd.apply(this, arguments), self = this; if (m && m === map()) setTimeout(function () { fitPopup(self, m); }, 60); return r; };
    maplibregl.Popup.prototype.__gfFit = true;
  }
  function init() {
    var m = map(); if (!m) return;
    fab = document.getElementById('nav-gps-btn');
    m.on('zoomend', drawAcc);
    placeFab(); setTimeout(placeFab, 300); m.once('load', placeFab); addEventListener('resize', placeFab); addEventListener('gf-offline-change', placeFab);
    if (fab) fab.addEventListener('click', locate);
    covChip = document.getElementById('nav-cov-chip');
    if (covChip) covChip.addEventListener('click', function () { covChip.dataset.dismissed = '1'; covChip.hidden = true; });
    bindLongPress();
    m.on('dragstart', function (e) {
      if (!e.originalEvent) return;
      if (st.loc.follow) { st.loc.follow = false; setLocState(st.loc.fix ? 'located' : st.loc.state); }
      if (st.nav.on && st.nav.follow) { st.nav.follow = false; renderHud(); }
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-nav-dir]'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      var c = [Number(b.dataset.lon), Number(b.dataset.lat)]; if (!isFinite(c[0]) || !isFinite(c[1])) return;
      openDest(c, b.dataset.label || null); directions();
    }, true);
    setLocState('off');
    if (window.gfTrails && window.gfTrails.setIndex) window.gfTrails.setIndex(TRAIL_INDEX);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
