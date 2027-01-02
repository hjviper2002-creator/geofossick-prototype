/* Outdoor Adventure Oz — Google-Maps-style navigation (v=20270102a). Loaded by nav.html ONLY.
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
   attribution, no background polling (GPS is watched only after the user taps My Location / Directions / Start).
   20261229b (Waze / Google Maps style): "Where to?" search (navwhere.js) opens this sheet; Start and My Location follow
   live GPS heading-up with a slight 3D driving pitch (2D north-up toggle, one-tap Recentre), keep the screen awake
   (Screen Wake Lock + the Android app's FLAG_KEEP_SCREEN_ON bridge), show live speed, speak turn callouts and warn about
   QPS speed camera candidate zones, Avoid zones, tagged 4WD / unsealed / steep sections, protected-area entry and severe
   forecast weather. One-tap Alerts toggle: On (banner + voice + chime) / Silent (banner only) / Off (no alerts). */
(function () {
  'use strict';
  var V = '20270102a';
  var R = window.gfRules, E = window.gfEngine;
  var SEQ_BB = [151.15, -28.95, 154.46, -25.29];
  var OSRM = 'https://router.project-osrm.org/route/v1/driving/';
  var CAM_URL = 'data/nav-seq/cameras/qld_speed_camera_zones.json';
  var CAM_NOTICE = 'Approved mobile speed camera candidate zone — not a live deployment';
  var CAM_ATTR = 'QPS Road Safety Camera Office · CC BY 4.0';
  var SNAP_NOTE_M = 150, SNAP_REFUSE_M = 5000;
  var CAM_NEAR_M = 150, CAM_AHEAD_M = 600, CAM_HALF_M = 250, LONG_MS = 550;
  var TRAVEL = { drive: '🚗 Drive', '4wd': '🚙 4WD', mtb: '🚵 MTB / Push Bike', bike: '🏍️ Trail Bike', roadbike: '🚴 Road Cycling', walk: '🥾 Walk' };
  var OSRM_BIKE = 'https://routing.openstreetmap.de/routed-bike/route/v1/bike/';
  var OSRM_FOOT = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/';
  var TRAIL_INDEX = 'data/nav-seq/trails/index.json';
  var TT_ROUTE = 'https://api.tomtom.com/routing/1/calculateRoute/'; /* only with the user's own key (navlive.js) */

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
  /* 20261229b: spatial grid over each route's segments (~250 m cells) so scoring a camera / toll / event point only
     tests the few nearby segments instead of every vertex. Same answer as project() whenever the nearest point is within maxD. */
  var GRID = 0.0025;
  function gridOf(r) {
    if (r._grid) return r._grid; prep(r);
    var g = Object.create(null), cs = r.coords;
    for (var i = 1; i < cs.length; i++) {
      var a = cs[i - 1], b = cs[i], n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / (GRID / 2))), last = '';
      for (var k = 0; k <= n; k++) { var key = Math.floor((a[0] + (b[0] - a[0]) * k / n) / GRID) + ':' + Math.floor((a[1] + (b[1] - a[1]) * k / n) / GRID); if (key === last) continue; last = key; var L = g[key] || (g[key] = []); if (L[L.length - 1] !== i) L.push(i); }
    }
    r._grid = g; return g;
  }
  function projectNear(r, p, maxD) {
    var g = gridOf(r), cs = r.coords, kx = 111320 * Math.cos(p[1] * Math.PI / 180), ky = 110574, best = { d: Infinity, along: 0, i: 0 };
    var rx = Math.ceil(maxD / kx / GRID) + 1, ry = Math.ceil(maxD / ky / GRID) + 1, cx = Math.floor(p[0] / GRID), cy = Math.floor(p[1] / GRID), seen = {};
    for (var x = cx - rx; x <= cx + rx; x++) for (var y = cy - ry; y <= cy + ry; y++) {
      var L = g[x + ':' + y]; if (!L) continue;
      for (var j = 0; j < L.length; j++) {
        var i = L[j]; if (seen[i]) continue; seen[i] = 1;
        var a = cs[i - 1], b = cs[i], ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky, bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky,
          dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < best.d || (d === best.d && i < best.i)) best = { d: d, along: r.cum[i - 1] + t * (r.cum[i] - r.cum[i - 1]), i: i, t: t };
      }
    }
    return best.d <= maxD ? best : { d: Infinity, along: 0, i: 0 };
  }
  /* run fn over items in <= 8 ms slices, yielding to the UI between slices (keeps Go / Directions responsive) */
  function sliced(items, fn, budget) {
    var i = 0; budget = budget || 8;
    return new Promise(function (ok, no) {
      (function run() { var t0 = performance.now(); try { while (i < items.length) { fn(items[i], i); i++; if (performance.now() - t0 > budget && i < items.length) { setTimeout(run, 0); return; } } ok(); } catch (e) { no(e); } })();
    });
  }
  function tick() { return new Promise(function (ok) { setTimeout(ok, 0); }); }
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
      paint: { 'line-color': ['case', ['==', ['get', 'src'], 'private'], '#c026d3', ['==', ['get', 'src'], 'tmr-red'], '#e67700', ['==', ['get', 'src'], 'tmr-combined'], '#ae3ec9', ['==', ['get', 'src'], 'tmr-p2p'], '#4263eb', '#c92a2a'], 'line-width': ['case', ['==', ['get', 'active'], 1], 9, 6.5] } });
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
    publish(); renderDrive();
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
    else if (st.loc.follow && m) followCam(c, first);
    if (!st.nav.on) freeCamCheck();
    renderDrive();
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
    st.loc.follow = true; st.loc.drive = true; keepAwake(true); renderDrive(); publish(); if (window.gfNavLive) window.gfNavLive.wakeEvents();
    if (st.nav.on) { recentre(); return; }
    if (st.loc.fix) { m.easeTo({ center: st.loc.fix.c, zoom: Math.max(m.getZoom(), 15), duration: 600 }); setLocState('follow'); }
    startWatch(); watchdog();
  }

  /* ---------- 2. Long-press + destination sheet ---------- */
  var lastLP = 0;
  function longPressAt(point, holdStart) {
    var S = window.__navState || {};
    if (S.tapStage || st.nav.on || document.getElementById('nav-sight-tapnote')) return false;
    /* 20270102a: a POI popup opened by this same hold keeps priority even when a busy main thread fires this timer late
       (the 650 ms window alone let a delayed timer replace the crag popup with a dropped pin) */
    if (holdStart && (window.__navPoiAt || 0) >= holdStart) return false;
    if (performance.now() - (window.__navPoiAt || 0) < 650) return false; // a popup opened by this hold: its Directions button routes there
    lastLP = performance.now();
    window.__navEatClickUntil = performance.now() + 500;
    var ll = map().unproject([point.x, point.y]);
    openDest([ll.lng, ll.lat], null);
    return true;
  }
  function bindLongPress() {
    var m = map(), cv = m.getCanvas(), timer = 0, sx = 0, sy = 0, active = false, t0 = 0;
    function pt(ev) { var r = cv.getBoundingClientRect(), t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]) || ev; return { x: t.clientX - r.left, y: t.clientY - r.top }; }
    function cancel() { if (timer) clearTimeout(timer); timer = 0; active = false; }
    function start(ev) {
      if (ev.touches && ev.touches.length > 1) { cancel(); return; }
      if (!ev.touches && ev.button !== 0) return;
      var p = pt(ev); sx = p.x; sy = p.y; active = true; t0 = ev.timeStamp || performance.now();
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { timer = 0; if (!active) return; active = false; longPressAt({ x: sx, y: sy }, t0); }, LONG_MS);
    }
    function move(ev) { if (!active) return; var p = pt(ev); if (Math.hypot(p.x - sx, p.y - sy) > 12) cancel(); }
    cv.addEventListener('touchstart', start, { passive: true });
    cv.addEventListener('touchmove', move, { passive: true });
    /* 20270102a: honour a hold that really lasted LONG_MS even when a busy main thread delivered touchend before the timer; deferred one
       tick so nav.js's 200 ms POI hold (which also fires on release) claims a POI first and its __navPoiAt guard applies */
    function end(ev) { var due = active && timer && ev && (ev.timeStamp - t0) >= LONG_MS, x = sx, y = sy, h0 = t0; cancel(); if (due) setTimeout(function () { longPressAt({ x: x, y: y }, h0); }, 0); }
    cv.addEventListener('touchend', end, { passive: true });
    cv.addEventListener('touchcancel', cancel, { passive: true });
    cv.addEventListener('mousedown', start);
    cv.addEventListener('mousemove', move);
    cv.addEventListener('mouseup', cancel);
    cv.addEventListener('mouseleave', cancel);
    m.on('dragstart', cancel); m.on('zoomstart', cancel);
    m.on('contextmenu', function (e) { if (performance.now() - lastLP < 1000) return; longPressAt(e.point); });
  }
  function closeDrawerOnPhone() { var d = $('nav-drawer'); if (phone() && d && !d.classList.contains('collapsed')) { var x = $('nav-drawer-close'); if (x) x.click(); } }
  /* 20270102a P1-1: the route sheet opens in the travel mode of the activity chip the user picked (Hike = Walk, 4WD, MTB, Trail Bike,
     Road Cycling); Drive only when no travel chip is on. A mode picked in the sheet itself wins until the next destination. */
  var CHIP_TRAVEL = { walk: 'walk', '4wd': '4wd', mtb: 'mtb', bike: 'bike', roadbike: 'roadbike' };
  function chipTravel() {
    var S = window.__navState || {}, am = S.activeModes || {};
    if (S.mode && am[S.mode] && CHIP_TRAVEL[S.mode]) return CHIP_TRAVEL[S.mode];
    var ks = ['walk', '4wd', 'mtb', 'bike', 'roadbike']; for (var i = 0; i < ks.length; i++) if (am[ks[i]]) return CHIP_TRAVEL[ks[i]];
    return null;
  }
  function syncTravel() { var c = chipTravel(); if (!st.userTravel && c) st.travel = c; }
  function openDest(c, label) {
    var m = map();
    st.userTravel = false; syncTravel();
    st.dest = c; st.destLabel = label || null; st.routes = []; st.sel = 0; st.msg = ''; st.routeCams = []; st.seq++; abortAll(); st.computing = false; st.more = false; st.tried = false;
    if (st.loc.follow && !st.nav.on) { st.loc.follow = false; setLocState(st.loc.fix ? 'located' : st.loc.state); } /* 20261229b: route overview, like Google Maps */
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
    st.seq++; abortAll(); st.dest = null; st.routes = []; st.routeCams = []; st.start = null; st.computing = false; st.more = false;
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
    var sel = st.routes[st.sel], canStart = !!(sel && !sel.blocked && !st.computing), ob = sheet.querySelector('.ngs-body'), keepTop = ob ? ob.scrollTop : 0;
    sheet.innerHTML =
      '<div class="ngs-hd"><div class="ngs-ttl"><b>' + esc(st.destLabel || '📍 Dropped pin') + '</b><div class="nav-small">' + st.dest[1].toFixed(5) + ', ' + st.dest[0].toFixed(5) + '</div></div>' +
      '<button type="button" class="ngs-x" data-go="close" aria-label="Close directions">×</button></div>' +
      '<div class="ngs-from nav-small"><span>From: <b class="ngs-from-lbl">' + esc(fromLabel()) + '</b></span>' +
      (st.start ? '<button type="button" class="ngs-link" data-go="usegps">Use my GPS</button>' : '<button type="button" class="ngs-link" data-go="pickstart">Choose start on map</button>') + '</div>' +
      '<div class="ngs-modes" role="group" aria-label="Travel mode">' + Object.keys(TRAVEL).map(function (k) {
        return '<button type="button" class="ngs-mode" data-travel="' + k + '" aria-pressed="' + (st.travel === k) + '">' + TRAVEL[k] + '</button>'; }).join('') + '</div>' +
      (st.travel === 'drive' && window.gfNavLive ? window.gfNavLive.avoidChips() : '') +
      '<div class="ngs-acts"><button type="button" id="nav-go-dirs" class="ngs-btn ngs-primary" data-go="dirs">🧭 ' + (st.routes.length ? 'Refresh routes' : 'Directions') + '</button>' +
      '<button type="button" id="nav-go-start" class="ngs-btn ngs-start" data-go="start"' + (canStart ? '' : ' disabled') + '>▶ Start route</button></div>' +
      '<div id="nav-go-status" class="nav-small ngs-status" role="status" aria-live="polite">' + (st.computing || st.more ? esc(st.computing ? 'Finding routes…' : st.msg + ' Finding more options…') + ' <button type="button" class="ngs-link ngs-cancel" data-go="cancel">Cancel</button>' : esc(st.msg)) + '</div>' +
      '<div id="nav-go-cards" class="ngs-cards" role="listbox" aria-label="Route options">' + st.routes.map(cardHtml).join('') + '</div>' +
      (st.routes.length ? '<div class="ngs-note">Check amber tenure before entering: protected land is observe-and-identify only; private land needs the landholder\'s permission. ' +
        (sel && sel.kind === 'road' ? '' + (sel.bike ? 'Road cycling routes: OSRM bicycle profile (routing.openstreetmap.de) / OpenStreetMap contributors (ODbL).' : 'Road routes: OSRM / OpenStreetMap contributors (ODbL).') + '' : 'Trail routes are computed on this phone from QPWS / QLD Roads &amp; Tracks (CC BY 4.0) and OpenStreetMap (ODbL).') + '</div>' : '');
    var hd = sheet.querySelector('.ngs-hd'), body = document.createElement('div'); body.className = 'ngs-body';
    while (hd && hd.nextSibling) body.appendChild(hd.nextSibling);
    sheet.appendChild(body); body.scrollTop = keepTop;
    sheet.hidden = false; document.body.classList.add('nav-sheet-open');
    /* 20270102a P2-6: when a new set of routes arrives, bring the first route card fully into view inside the sheet (once per set) */
    if (st.routes.length && st.cardScrollSeq !== st.seq) {
      st.cardScrollSeq = st.seq;
      var fc = body.querySelector('.ngs-card');
      if (fc) { var bb = body.getBoundingClientRect(), cb = fc.getBoundingClientRect(); if (cb.bottom > bb.bottom) body.scrollTop += Math.min(cb.top - bb.top - 6, cb.bottom - bb.bottom + 6); }
    }
    publish();
  }
  function cardHtml(r, i) {
    var on = i === st.sel;
    return '<button type="button" class="ngs-card' + (on ? ' on' : '') + (r.blocked ? ' blocked' : '') + '" role="option" aria-selected="' + on + '" data-i="' + i + '">' +
      '<span class="ngs-card-top"><b>' + esc(fmtT(r.s)) + '</b> · ' + esc(fmtD(r.m)) + '</span>' +
      '<span class="ngs-card-lbl">' + esc(r.label) + (r.via ? ' · via ' + esc(r.via) : '') + '</span>' +
      (r.note ? '<span class="ngs-card-note">' + esc(r.note) + '</span>' : '') +
      (r.badge ? '<span class="ngs-card-badge ' + (r.score && (r.score.hits || r.score.camUnchecked) ? 'warn' : 'ok') + '"' + (r.score && r.score.camUnchecked ? ' data-cam-unchecked="1"' : '') + '>' + (r.score && !r.score.hits && !r.score.camUnchecked && anyAvoid() ? '✓ ' : '') + esc(r.badge) + '</span>' :
        (r.cams ? '<span class="ngs-card-cam">📷 ' + r.cams + ' speed camera candidate zone' + (r.cams === 1 ? '' : 's') + ' on this route (not live deployments)</span>' : '')) +
      (r.score && r.score.events.length ? '<span class="ngs-card-ev">🚧 ' + r.score.events.length + ' live QLDTraffic event' + (r.score.events.length === 1 ? '' : 's') + ' on this route' + (r.score.closures ? ' (' + r.score.closures + ' road closure' + (r.score.closures === 1 ? '' : 's') + ')' : '') + '</span>' : '') +
      (r.kind === 'road' && !r.bike && liveDown() ? '<span class="ngs-card-ev" data-live-down="1">⚠ Live traffic unavailable — QLDTraffic events not checked (' + esc(liveDown()) + ')</span>' : '') +
      (r.offTrackM > 100 ? '<span class="ngs-card-block" data-offtrack="1">⚠ ' + esc(fmtD(r.offTrackM)) + ' cross-country with no mapped track (dashed straight line, unverified): terrain, creeks, cliffs, fences and land tenure are not checked. Protected land is observe-and-identify only; private land needs the landholder\'s permission.</span>' : '') +
      (r.softKm > 0.01 ? '<span class="ngs-card-block" data-soft="1">⚠ ' + esc(r.softKm.toFixed(2)) + ' km on private / permit-access tracks' + (r.softNames && r.softNames.length ? ' (' + esc(r.softNames.slice(0, 3).join(', ')) + ')' : '') + ', used only because no public track joins: landholder\'s or leaseholder\'s permission needed.</span>' : '') +
      (r.blocked ? '<span class="ngs-card-block">Refused: crosses an official Avoid zone (' + esc(r.blocked) + ')</span>' : '') + '</button>';
  }
  /* 20270102a E-06 / M-6: '' when live QLDTraffic events are current, else why they are not */
  function liveDown() { var L = LV(); if (!L || !L.info) return ''; var e = L.info().events || {}; return e.state === 'error' ? 'feed unavailable' : e.state === 'offline' ? 'offline' : '';
  }
  function onSheetClick(e) {
    var b = e.target.closest('button'); if (!b || b.dataset.avoid) return;
    if (b.dataset.travel) { st.travel = b.dataset.travel; st.userTravel = true; if (st.routes.length || st.computing || st.tried) directions(); else renderSheet(); return; }
    if (b.dataset.i != null) { select(Number(b.dataset.i)); return; }
    var a = b.dataset.go;
    if (a === 'close') closeSheet();
    else if (a === 'dirs') directions();
    else if (a === 'cancel') cancelRoutes();
    else if (a === 'start') startNav();
    else if (a === 'pickstart') pickStart();
    else if (a === 'usegps') { st.start = null; if (startMarker) { startMarker.remove(); startMarker = null; } if (st.routes.length) directions(); else renderSheet(); }
  }
  /* 20261229b: Cancel while routes are being found: keep whatever options already arrived */
  function cancelRoutes() {
    st.seq++; abortAll(); var had = st.routes.length;
    st.computing = false; st.more = false;
    st.msg = had ? 'Stopped looking for more options. ' + st.routes.filter(function (r) { return !r.blocked; }).length + ' route option(s) shown.' : 'Route search cancelled. Tap Directions to try again.';
    renderSheet(); publish();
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
  /* 20270102a E-03: an Avoid zone blocks off-road destinations and tracks, never a gazetted public road through it. A road route whose
     every sampled point inside a zone lies on a numbered route (ref) or a highway / motorway / freeway / bypass step is offered, with
     a "public road through …" note and the zone's as-of date (flagged stale when over 10 years old). Trail / walk routes and any
     road route that leaves the public road inside the zone are still refused. */
  var MAJOR_RD = /\b(highway|hwy|motorway|mwy|freeway|fwy|bypass|ring road|expressway)\b/i;
  function ptInRing(p, ring) { var x = p[0], y = p[1], inside = false; for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) { var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside; } return inside; }
  function ptInGeom(p, g) { var ps = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []; for (var k = 0; k < ps.length; k++) { if (!ptInRing(p, ps[k][0])) continue; var hole = false; for (var h = 1; h < ps[k].length; h++) if (ptInRing(p, ps[k][h])) { hole = true; break; } if (!hole) return true; } return false; }
  function staleAsof(d) { var t = Date.parse((d || '') + 'T00:00:00+10:00'); return isFinite(t) && Date.now() - t > 10 * 365.25 * 864e5; }
  function avoidHitsR(r) {
    if (r.kind !== 'road' || !r.steps || !r.steps.length || r.provider === 'tomtom') return avoidHits(r.coords);
    var A = (window.__navState || {}).avoidData; if (!A || !A.features || !R || !R.checkAvoidIntersection) return [];
    prep(r); var bb = r.bb, fs = A.features.filter(function (f) { if (!f._bb) { var cs = []; (function walk(x) { if (typeof x[0] === 'number') cs.push(x); else x.forEach(walk); })(f.geometry.coordinates); f._bb = bbox(cs); } return bbHit(f._bb, bb); });
    if (!fs.length) { r.publicRoadAvoid = []; return []; }
    var cum = [], acc = 0; r.steps.forEach(function (s) { cum.push(acc); acc += s.m || 0; });
    var scale = acc > 0 ? r.len / acc : 1;
    function stepAt(along) { var a = along / scale, i = 0; while (i + 1 < cum.length && cum[i + 1] <= a) i++; return r.steps[i]; }
    var out = [], pass = [];
    fs.forEach(function (f) {
      if (!R.checkAvoidIntersection(r.coords, { type: 'FeatureCollection', features: [f] }).hits.length) return;
      var p = f.properties || {}, nm = p.n || p.name || 'Official Avoid zone', ins = 0, offRoad = 0, roads = {};
      for (var at = 0; at <= r.len; at += 25) {
        var q = pointAt(r, at); if (!inBB(q, f._bb) || !ptInGeom(q, f.geometry)) continue;
        ins++; var s = stepAt(at), rn = s && (s.ref || s.name) || '';
        if (s && (s.ref || MAJOR_RD.test(s.name || ''))) roads[s.ref ? s.ref + (s.name && s.name !== s.ref ? ' ' + s.name : '') : s.name] = 1; else offRoad++;
      }
      if (ins && !offRoad) pass.push({ name: nm, roads: Object.keys(roads).slice(0, 2), asof: p.asof || '', stale: staleAsof(p.asof), defence: /defence|military/i.test(nm + ' ' + (p.cat || '') + ' ' + (p.k || '')) });
      else out.push(nm);
    });
    r.publicRoadAvoid = pass;
    return out;
  }
  function publicRoadNote(r) {
    return (r.publicRoadAvoid || []).map(function (z) {
      return 'Passes through ' + z.name + ' on a public road' + (z.roads.length ? ' (' + z.roads.join(', ') + ')' : '') + (z.defence ? ': public road through Defence land, stay on the road' : ': stay on the road') +
        '; the Avoid zone still applies off the road' + (z.asof ? ' · zone data as of ' + z.asof + (z.stale ? ' (stale: over 10 years old, check current status)' : '') : '');
    }).join(' · ');
  }
  var inflight = [];
  function track(ctl) { if (ctl) inflight.push(ctl); return ctl; }
  function untrack(ctl) { var k = inflight.indexOf(ctl); if (k >= 0) inflight.splice(k, 1); }
  function abortAll() { inflight.splice(0).forEach(function (c) { try { c.abort(); } catch (_) {} }); }
  /* 20270102a E-04: the public OSRM demo (router.project-osrm.org) and FOSSGIS (routing.openstreetmap.de) servers allow about one
     request a second and no heavy use. Every request waits for its host's token (1 req/s, burst 1); an HTTP 429 backs that host off
     (Retry-After when exposed, else 30 s doubling to 5 min) and the user sees "Routing service busy" instead of a generic failure. */
  var RL = {};
  function hostOf(u) { var m = /^https?:\/\/([^/]+)/.exec(u); return m ? m[1] : ''; }
  function rlState(h) { return RL[h] || (RL[h] = { next: 0, busyUntil: 0, backoff: 30000, n: 0, waits: 0 }); }
  function busyErr(h) { var s = rlState(h), sec = Math.max(1, Math.ceil((s.busyUntil - Date.now()) / 1000)); var e = new Error('Routing service busy (the free public routing server asked us to slow down) — try again in about ' + sec + ' s.'); e.code = 'busy'; e.retryIn = sec; return e; }
  function rlSlot(h, ctl) {
    var s = rlState(h), now = Date.now();
    if (s.busyUntil > now) return Promise.reject(busyErr(h));
    var at = Math.max(now, s.next); s.next = at + 1000; s.n++;
    if (at <= now) return Promise.resolve();
    s.waits++;
    return new Promise(function (ok, no) { setTimeout(function () { if (ctl && ctl.signal && ctl.signal.aborted) { var e = new Error('aborted'); e.name = 'AbortError'; no(e); } else ok(); }, at - now); });
  }
  function rl429(h, r) {
    var s = rlState(h), ra = parseInt(r && r.headers && r.headers.get && r.headers.get('Retry-After'), 10);
    var ms = isFinite(ra) && ra > 0 ? Math.min(600, ra) * 1000 : s.backoff; s.backoff = Math.min(300000, s.backoff * 2);
    s.busyUntil = Date.now() + ms; return busyErr(h);
  }
  function osrmRoutes(a, b, bike, via, opt) {
    if (navigator.onLine === false) return Promise.reject(new Error('offline'));
    opt = opt || {};
    var pts = [a].concat(via ? [via] : []).concat([b]), brs = pts.map(function () { return ''; });
    if (opt.bear != null && isFinite(opt.bear)) brs[0] = Math.round((opt.bear + 360) % 360) + ',60';
    if (via && opt.viaBrg != null && isFinite(opt.viaBrg)) brs[1] = Math.round((opt.viaBrg + 360) % 360) + ',45';
    var useBr = brs.some(function (x) { return x; });
    var url = (bike === 'foot' ? OSRM_FOOT : bike ? OSRM_BIKE : OSRM) + pts.map(function (p) { return p[0].toFixed(6) + ',' + p[1].toFixed(6); }).join(';') + '?alternatives=' + (via || opt.alts === false ? 'false' : '3') + '&overview=full&geometries=geojson&steps=true' + (opt.exclude ? '&exclude=' + opt.exclude : '') +
      (useBr ? '&bearings=' + brs.join(';') : '') + (via && opt.straight ? '&continue_straight=true' : '');
    var host = hostOf(url), ctl = track(window.AbortController ? new AbortController() : null), to = 0;
    return rlSlot(host, ctl).then(function () {
      to = setTimeout(function () { if (ctl) ctl.abort(); }, 10000);
      return fetch(url, ctl ? { signal: ctl.signal } : {});
    }).then(function (r) { clearTimeout(to); untrack(ctl); if (r.status === 429) throw rl429(host, r); if (!r.ok) throw new Error('HTTP ' + r.status); rlState(host).backoff = 30000; return r.json(); }).then(function (j) {
      if (!j || j.code !== 'Ok' || !j.routes || !j.routes.length) { var er = new Error((j && j.code) || 'no route'); er.code = j && j.code; throw er; }
      /* 20270102a E-02: how far OSRM had to move the start / destination to reach its road network (metres) */
      var wps = j.waypoints || [], snapA = wps.length ? wps[0].distance : null, snapB = wps.length ? wps[wps.length - 1].distance : null;
      return j.routes.map(function (rt, i) {
        var nl = (rt.legs || []).length, legSteps = [], ut = 0, utl = [], lastIn = null; (rt.legs || []).forEach(function (l, li) { (l.steps || []).forEach(function (s) {
          /* 20261229d: a turn-around at a via point never shows as a step (the arrive / depart pair is dropped): compare headings */
          if (s.maneuver.type === 'arrive' && li < nl - 1) { lastIn = s.maneuver.bearing_before; return; }
          if (s.maneuver.type === 'depart' && li > 0) { if (lastIn != null && s.maneuver.bearing_after != null && angDiff(lastIn, s.maneuver.bearing_after) > 150) { ut++; utl.push(s.maneuver.location); } return; }
          if (s.maneuver.modifier === 'uturn') { ut++; utl.push(s.maneuver.location); }
          legSteps.push(s); }); });
        var steps = legSteps.map(function (s) { return { name: s.name || s.ref || '', ref: s.ref || '', type: s.maneuver.type, mod: s.maneuver.modifier || '', exit: s.maneuver.exit, loc: s.maneuver.location, m: s.distance }; });
        var byLen = steps.filter(function (s) { return s.name; }).slice().sort(function (x, y) { return y.m - x.m; }), via = [];
        byLen.forEach(function (s) { if (via.length < 2 && via.indexOf(s.name) < 0) via.push(s.name); });
        return { kind: 'road', label: i === 0 ? 'Fastest' : 'Alternative ' + i, coords: rt.geometry.coordinates, m: rt.distance, s: rt.duration, steps: steps, via: via.join(', '), uturns: ut, utLocs: utl, snapA: snapA, snapB: snapB };
      });
    }, function (e) { clearTimeout(to); untrack(ctl); throw e; }).catch(function (e) {
      if (e && e.code === 'busy') throw e;
      /* a bearing the road network cannot match (GPS heading across a car park, via on a one-way): retry once without bearings */
      if (useBr && e && e.code === 'NoSegment') { var o2 = {}; for (var k in opt) o2[k] = opt[k]; o2.bear = null; o2.viaBrg = null; return osrmRoutes(a, b, bike, via, o2); }
      throw e;
    });
  }
  /* ---------- 2b. 20261229b: TomTom (BYO key) traffic-aware routing, route avoidance scoring, bounded detours ---------- */
  function LV() { return window.gfNavLive || null; }
  function avoidOn() { var L = LV(); return L ? L.avoid() : { tolls: false, mobile: false, fixed: false, red: false }; }
  function anyAvoid() { var a = avoidOn(); return a.tolls || a.mobile || a.fixed || a.red; }
  function destPt(c, brg, m) { var b = brg * Math.PI / 180, kx = 111320 * Math.cos(c[1] * Math.PI / 180); return [c[0] + Math.sin(b) * m / kx, c[1] + Math.cos(b) * m / 110574]; }
  /* TomTom (BYO key) routing lives in navroute.js too: online only, loaded with the first route request */
  function ttRoutes(a, b, via, opt) { return loadNR().then(function (m) { if (!m) throw new Error('TomTom routing module unavailable'); return m.ttRoutes(a, b, via, opt); }); }
  /* Drive candidates: TomTom live traffic when the user saved a key (and it is online / under the cap), else OSRM + QLDTraffic */
  function routeVia(a, b, via, opt) { var L = LV(); return (L && L.ttUsable() && !(opt && opt.straight)) ? ttRoutes(a, b, via, opt).catch(function () { return osrmRoutes(a, b, false, via, opt); }) : osrmRoutes(a, b, false, via, opt); }
  function driveRoutes(a, b, opt) {
    var L = LV();
    if (L && L.ttUsable()) return ttRoutes(a, b, null, opt).then(function (rs) { rs.note = 'Live-traffic routes & ETAs: TomTom (your key).'; return rs; }, function () {
      return osrmRoutes(a, b, false, null, opt).then(function (rs) { rs.note = (L.info().tomtom.down || 'TomTom unavailable') + ': using OSRM + QLDTraffic live events instead.'; return rs; });
    });
    return osrmRoutes(a, b, false, null, opt).then(function (rs) { if (L && L.ttKey() && navigator.onLine !== false) rs.note = (L.info().tomtom.down || 'TomTom paused') + ': using OSRM + QLDTraffic live events.'; return rs; });
  }
  function tmrInfo(c) {
    var L = LV(), K = L ? L.KINDS : {}, k = null; for (var x in K) if (K[x].src === c.src) k = K[x];
    k = k || { e: '📸', label: 'Camera' };
    return { e: k.e, label: k.label, speech: c.src === 'tmr-p2p' ? 'Average speed camera section' : c.src === 'tmr-fixed' ? 'Fixed speed camera' : c.src === 'tmr-red' ? 'Red light camera' : 'Red light and speed camera' };
  }
  /* TMR point cameras (+ point-to-point section ends for free-drive heading alerts) */
  function tmrPts(withP2P) {
    var L = LV(); if (!L) return [];
    var pts = L.tmrPoints();
    if (withP2P) L.tmrSections().forEach(function (s) { var cs = s.coords; [cs[0], cs[cs.length - 1]].forEach(function (c) { pts.push({ c: c, src: 'tmr-p2p', kind: 'p2p', road: s.road, suburb: s.suburb, exact: false }); }); });
    return pts;
  }
  function p2pHits(r, bb) {
    var L = LV(), out = []; if (!L) return out;
    L.tmrSections().forEach(function (sec) {
      if (!bbHit(sec.bb, bb)) return;
      var cs = sec.coords, samp = [];
      for (var i = 1; i < cs.length; i++) { var d = dist(cs[i - 1], cs[i]), n = Math.max(1, Math.ceil(d / 400)); for (var k = 0; k < n; k++) samp.push([cs[i - 1][0] + (cs[i][0] - cs[i - 1][0]) * k / n, cs[i - 1][1] + (cs[i][1] - cs[i - 1][1]) * k / n]); }
      samp.push(cs[cs.length - 1]);
      var cov = 0, a0 = Infinity, a1 = -Infinity;
      samp.forEach(function (p) { if (!inBB(p, bb)) return; var pr = projectNear(r, p, 200); if (pr.d < 200) { cov++; if (pr.along < a0) a0 = pr.along; if (pr.along > a1) a1 = pr.along; } });
      if (cov >= samp.length * 0.6 && cov * 400 >= 2000) out.push({ z: sec, src: 'tmr-p2p', road: sec.road, suburb: sec.suburb, along: a0, off: 0, a0: a0, a1: Math.max(a1, a0 + 400) });
    });
    return out;
  }
  function tollHits(r) {
    var L = LV(), out = {}; if (!L || r.kind !== 'road') return [];
    prep(r); var pad = 0.003, bb = [r.bb[0] - pad, r.bb[1] - pad, r.bb[2] + pad, r.bb[3] + pad];
    L.tolls().forEach(function (t) {
      if (!bbHit(t.bb, bb)) return;
      var run = 0, prev = null, prevIn = false, along = null;
      t.coords.forEach(function (c) {
        if (!inBB(c, bb)) { prevIn = false; prev = c; return; }
        var p = projectNear(r, c, 25), inside = p.d < 25;
        if (inside && prevIn && prev) run += dist(prev, c);
        if (inside && (along == null || p.along < along)) along = p.along;
        prevIn = inside; prev = c;
      });
      if (run >= 120) { var o = out[t.name] || (out[t.name] = { name: t.name, m: 0, along: along }); o.m += run; if (along < o.along) o.along = along; }
    });
    var arr = Object.keys(out).map(function (k) { return out[k]; });
    if (!arr.length && r.ttTolls) arr.push({ name: 'toll section flagged by TomTom', m: 0, along: r.ttTollIdx != null && r.cum ? r.cum[Math.min(r.cum.length - 1, r.ttTollIdx)] : 0 });
    return arr.sort(function (a, b) { return a.along - b.along; });
  }
  function evNear(r) {
    var L = LV(), out = []; if (!L || r.kind !== 'road') return out;
    prep(r); var pad = 0.002, bb = [r.bb[0] - pad, r.bb[1] - pad, r.bb[2] + pad, r.bb[3] + pad];
    L.events().forEach(function (ev) {
      if (!bbHit(ev.bb, bb)) return;
      var step = Math.max(1, Math.floor(ev.pts.length / 40)), best = null;
      for (var i = 0; i < ev.pts.length; i += step) { if (!inBB(ev.pts[i], bb)) continue; var p = projectNear(r, ev.pts[i], 60); if (p.d < 60 && (!best || p.along < best.along)) best = p; }
      if (best) out.push({ ev: ev, along: best.along });
    });
    return out.sort(function (a, b) { return a.along - b.along; });
  }
  function evHz(x) {
    var L = LV(), ev = x.ev, k = (L && (L.CATS[ev.cat] || L.CATS.Hazard)) || { e: '⚠️' };
    return { kind: 'traffic', key: 'ev' + ev.id, along: Math.max(0, x.along - 60),
      text: k.e + ' ' + ev.type + (ev.sub && ev.sub !== 'N/A' ? ' — ' + ev.sub : '') + ': ' + [ev.road, ev.loc].filter(Boolean).join(', ') + (ev.impact ? ' · ' + ev.impact : '') + ' (QLDTraffic live, CC BY 4.0)',
      speech: (ev.type === 'Crash' ? 'Crash reported ahead' : ev.type === 'Flooding' ? 'Flooding reported ahead' : ev.type === 'Roadworks' ? 'Roadworks ahead' : ev.type === 'Congestion' ? 'Congestion ahead' : 'Hazard ahead') + (ev.road ? ' on ' + ev.road : '') + (ev.closed ? '. Road closed.' : '.') };
  }
  function scoreRoute(r) {
    var sc = { tolls: [], mobile: 0, fixed: 0, p2p: 0, red: 0, events: [], closures: 0, hits: 0 };
    if (r.kind !== 'road') { r.score = sc; return sc; }
    prep(r);
    r.camList = matchCams(r);
    sc.tolls = tollHits(r);
    sc.events = evNear(r); sc.closures = sc.events.filter(function (x) { return x.ev.closed; }).length;
    return finishScore(r, sc);
  }
  /* which camera files failed to load: QPS mobile zones (navgo) and TMR fixed / red-light / point-to-point (navlive) */
  function camsUnchecked() { var L = LV(), t = !!(L && L.camErr && L.camErr()); return st.camErr || t ? { qps: !!st.camErr, tmr: t } : null; }
  var CAM_ERR_TXT = '⚠ Camera data unavailable — cameras not checked';
  function badge(sc) {
    var n = sc.tolls.length, parts = [n ? n + ' toll' + (n === 1 ? '' : 's') + ' (' + sc.tolls.map(function (t) { return t.name; }).join(', ') + ')' : '0 tolls'];
    var cams = sc.mobile + sc.fixed + sc.p2p + sc.red;
    if (sc.camUnchecked) parts.push(cams ? cams + ' camera' + (cams === 1 ? '' : 's') + ' found in the data that did load · ' + CAM_ERR_TXT : CAM_ERR_TXT);
    else if (!cams) parts.push('0 cameras');
    else {
      if (sc.fixed) parts.push(sc.fixed + ' fixed camera' + (sc.fixed === 1 ? '' : 's'));
      if (sc.p2p) parts.push(sc.p2p + ' point-to-point section' + (sc.p2p === 1 ? '' : 's'));
      if (sc.red) parts.push(sc.red + ' red-light camera' + (sc.red === 1 ? '' : 's'));
      if (sc.mobile) parts.push(sc.mobile + ' mobile camera zone' + (sc.mobile === 1 ? '' : 's'));
    }
    return parts.join(' · ') + (sc.noDetour ? ' — no shorter detour' : '');
  }
  function finishScore(r, sc) {
    r.cams = r.camList.length;
    r.camList.forEach(function (c) { if (c.src === 'qps') sc.mobile++; else if (c.src === 'tmr-fixed') sc.fixed++; else if (c.src === 'tmr-p2p') sc.p2p++; else if (c.src === 'tmr-red' || c.src === 'tmr-combined') sc.red++; });
    var A = avoidOn();
    /* 20270102a E-01: a camera file that failed to load is "not checked", never "0 cameras"; cameras then do not rank (time only) */
    sc.camUnchecked = camsUnchecked();
    sc.hits = (A.tolls ? sc.tolls.length : 0) + (sc.camUnchecked ? 0 : (A.mobile ? sc.mobile : 0) + (A.fixed ? sc.fixed + sc.p2p : 0) + (A.red ? sc.red : 0));
    r.score = sc; r.badge = badge(sc); return sc;
  }
  /* 20261229b: scoring yields to the UI between stages (cameras, tolls, live events) */
  function scoreRouteAsync(r) {
    var sc = { tolls: [], mobile: 0, fixed: 0, p2p: 0, red: 0, events: [], closures: 0, hits: 0 };
    if (r.kind !== 'road') { r.score = sc; return Promise.resolve(sc); }
    prep(r);
    return matchCamsAsync(r).then(function (cl) { r.camList = cl; return tick(); }).then(function () { sc.tolls = tollHits(r); return tick(); })
      .then(function () { sc.events = evNear(r); sc.closures = sc.events.filter(function (x) { return x.ev.closed; }).length; return finishScore(r, sc); });
  }
  function camCount(r) { var sc = r.score; return sc ? sc.mobile + sc.fixed + sc.p2p + sc.red : (r.cams || 0); }
  function tollCount(r) { return r.score ? r.score.tolls.length : 0; }
  /* share of a's length that runs along b (within 35 m), sampled every ~60 m */
  function share(a, b) {
    prep(a); prep(b); var n = Math.max(10, Math.min(320, Math.ceil(a.len / 60))), on = 0, cs = a.coords, cum = a.cum, i = 1;
    for (var k = 0; k <= n; k++) {
      var at = a.len * k / n; while (i < cs.length - 1 && cum[i] < at) i++;
      var t = (at - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1), p = [cs[i - 1][0] + t * (cs[i][0] - cs[i - 1][0]), cs[i - 1][1] + t * (cs[i][1] - cs[i - 1][1])];
      if (projectNear(b, p, 35).d <= 35) on++;
    }
    return on / (n + 1);
  }
  var MAX_OPTS = 5, DUP_SHARE = 0.83, MAX_SLOWER = 1.35, MAX_PROBES = 2, MAX_PROBES_AVOID = 4; /* 20270102a E-04: 2 probes per search; 4 only while an Avoid is on and no option clears it (the demo router has no exclude=toll) */ /* 0.83: 2 points of sampling margin under the 85 % rule */
  /* byHits: a detour that clears more of what the user asked to avoid is never a duplicate of a dirtier route (a toll skip can share
     90 %+ of a 100 km trip); it is only a duplicate of a kept route that is at least as clean */
  function isDupAsync(r, kept, byHits) {
    var k = 0, ks = kept.slice();
    return new Promise(function (ok) { (function step() {
      while (k < ks.length) { var o = ks[k++]; if (o === r) continue; if (byHits && r.score && o.score && r.score.hits < o.score.hits) continue; if (share(r, o) > DUP_SHARE || share(o, r) > DUP_SHARE) { ok(true); return; } setTimeout(step, 0); return; }
      ok(false); })(); });
  }
  /* 20270102a E-09: the overlap test runs both ways (a short option lying almost entirely on a longer one is a duplicate even when
     the longer one is mostly elsewhere); the byHits exception above is unchanged */
  function isDup(r, kept, byHits) { for (var k = 0; k < kept.length; k++) { var o = kept[k]; if (o === r) continue; if (byHits && r.score && o.score && r.score.hits < o.score.hits) continue; if (share(r, o) > DUP_SHARE || share(o, r) > DUP_SHARE) return true; } return false; }
  /* Fastest / No tolls / Fewest cameras / Shortest / Alternative N, from the scored options */
  function labelRoutes(rs) {
    var ok = rs.filter(function (r) { return !r.blocked && r.kind === 'road'; }); if (!ok.length) return rs;
    var fast = ok.reduce(function (a, b) { return b.s < a.s ? b : a; }), shortR = ok.reduce(function (a, b) { return b.m < a.m ? b : a; }), few = ok.reduce(function (a, b) { return camCount(b) < camCount(a) ? b : a; });
    var noToll = tollCount(fast) ? ok.filter(function (r) { return !tollCount(r); }).sort(function (a, b) { return a.s - b.s; })[0] : null, n = 0;
    /* 20270102a E-10: under avoid, "Fastest" is only the true fastest; the quickest of the cleanest options says what it avoids */
    var av = anyAvoid() && fast.score && fast.score.hits > 0, minH = av ? Math.min.apply(null, ok.map(function (r) { return r.score ? r.score.hits : 0; })) : 0;
    var cleanFast = av ? ok.filter(function (r) { return (r.score ? r.score.hits : 0) === minH; }).sort(function (a, b) { return a.s - b.s; })[0] : null;
    rs.forEach(function (r) {
      if (r.kind !== 'road' || r.bike) return;
      if (av && r === fast) { r.label = (r.provider === 'tomtom' ? 'Fastest (live traffic)' : 'Fastest') + ' — does not avoid (' + r.score.hits + ' hit' + (r.score.hits === 1 ? '' : 's') + ')'; return; }
      if (av && r === cleanFast) { var A = avoidOn(), what = [A.tolls && 'tolls', (A.mobile || A.fixed || A.red) && 'cameras'].filter(Boolean).join(' & '); r.label = 'Fastest avoiding ' + what + ' (+' + fmtT(Math.max(60, r.s - fast.s)) + ', ' + (fast.score.hits - minH) + ' fewer hit' + (fast.score.hits - minH === 1 ? '' : 's') + ')'; return; }
      r.label = r === fast ? (r.provider === 'tomtom' ? 'Fastest (live traffic)' : 'Fastest') : r === noToll ? 'No tolls' : (r === few && camCount(r) < camCount(fast)) ? 'Fewest cameras' : (r === shortR && r.m < fast.m - 200) ? 'Shortest' : 'Alternative ' + (++n);
    });
    return rs;
  }
  function firstHitAlong(r) {
    var A = avoidOn(), sc = r.score, al = [];
    if (A.tolls) sc.tolls.forEach(function (t) { al.push(t.along); });
    (r.camList || []).forEach(function (c) { if ((A.mobile && c.src === 'qps') || (A.fixed && (c.src === 'tmr-fixed' || c.src === 'tmr-p2p')) || (A.red && (c.src === 'tmr-red' || c.src === 'tmr-combined'))) al.push(c.along); });
    return al.length ? Math.min.apply(null, al) : null;
  }
  function lateral(base, along, offs, why) {
    var P = pointAt(base, along), brg = bearing(pointAt(base, Math.max(0, along - 400)), pointAt(base, Math.min(base.len, along + 400)));
    return offs.map(function (o) { return { via: destPt(P, brg + (o > 0 ? 90 : -90), Math.abs(o)), why: why }; });
  }
  function rankRoutes(routes) {
    routes.forEach(function (r, i) { if (r._i == null) r._i = i; });
    routes.sort(function (a, b) {
      var sa = a.score || { hits: 0, closures: 0 }, sb = b.score || { hits: 0, closures: 0 };
      return (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0) || sa.hits - sb.hits || (sa.closures ? 1 : 0) - (sb.closures ? 1 : 0) || a.s - b.s || a._i - b._i;
    });
    var clean = routes.some(function (r) { return !r.blocked && r.score && r.score.hits === 0; });
    routes.forEach(function (r) { if (r.score) { r.score.noDetour = anyAvoid() && !clean && r.score.hits > 0; r.badge = badge(r.score); } });
    return labelRoutes(routes);
  }
  /* 20261229d: retrace (double-back) detection + spur repair and street walking live in navroute.js, loaded on the first
     online route request (they only matter when an online router answers), so the offline app shell stays small */
  var NRm = null, NRp = null;
  function loadNR() {
    if (NRm) return Promise.resolve(NRm); if (NRp) return NRp;
    NRp = new Promise(function (ok) {
      if (window.gfNavRouteInit) { try { NRm = window.gfNavRouteInit(K_NR()); } catch (_) {} ok(NRm); return; }
      var s = document.createElement('script'); s.src = 'navroute.js?v=' + V; s.async = true;
      s.onload = function () { try { NRm = window.gfNavRouteInit(K_NR()); } catch (e) { NRm = null; } ok(NRm); };
      s.onerror = function () { NRp = null; ok(null); };
      document.head.appendChild(s);
    });
    return NRp;
  }
  function K_NR() { return { V: V, LV: LV, avoidOn: avoidOn, track: track, untrack: untrack, TT_ROUTE: TT_ROUTE, dist: dist, bearing: bearing, angDiff: angDiff, prep: prep, pointAt: pointAt, projectNear: projectNear, osrmRoutes: osrmRoutes, trailRoutes: trailRoutes, share: share, fmtD: fmtD, fmtT: fmtT }; }
  function retraceInfo(r) { return NRm ? NRm.retraceInfo(r) : { m: 0, runs: [], ut: r.uturns || 0 }; }
  function retraces(r) { return NRm ? NRm.retraces(r) : r.kind === 'road' && (r.uturns || 0) > 0; }
  function turnBackNote(r, why) { return NRm ? NRm.turnBackNote(r, why) : 'Includes a turn-back' + (why ? ' ' + why : ''); }
  function repairVia(r, fast) { return NRm ? NRm.repairVia(r, fast) : null; }
  function despur(r) { return NRm && r.kind === 'road' && r.provider !== 'tomtom' ? NRm.despur(r) : null; }
  /* Score the router's options, then (drive, online) build extra genuinely different candidates in parallel:
     via points left / right of the corridor at 1/3 and 2/3 of the way, plus lateral detours beside the first thing the user
     asked to avoid. Each is kept only if Avoid-zone free, at most +35 % time, and shares <= 85 % of its length with an option
     already kept. onUpdate(routes) fires as options arrive; isStale() stops the work (new search / Cancel). */
  function prepDrive(routes, from, onUpdate, isStale) {
    if (!routes || !routes.length || routes[0].kind !== 'road') return Promise.resolve(routes);
    isStale = isStale || function () { return false; };
    var L = LV(), need = [ensureCams()], note = routes.note, dest = st.dest;
    if (L) { need.push(L.ensureCams(), L.ensureTolls()); L.wakeEvents(); }
    var kept = [];
    st.candTried = 0; st.candKept = 0; st.candRepaired = 0; st.candDespurred = 0; st.candDropped = { dup: 0, slow: 0, avoid: 0, fail: 0, retrace: 0 };
    var spurs = [];
    return Promise.all(need).then(function () {
      /* router alternatives that drive in and back out: cut the spur first, then score what is left */
      /* one route per task, yielding between them: a 100 km route's retrace check is tens of ms on a slow phone */
      return routes.reduce(function (p, r, i) { return p.then(function () { if (isStale()) return; if (retraces(r)) { var ds = despur(r); if (ds) routes[i] = ds; } return tick(); }); }, Promise.resolve()).then(function () {
      return routes.reduce(function (p, r) { return p.then(function () { if (isStale()) return; prep(r); var h = avoidHitsR(r); if (h.length) r.blocked = h.slice(0, 3).join(', '); return scoreRouteAsync(r); }); }, Promise.resolve()); });
    }).then(function () {
      /* router alternatives that double back are dropped while a clean one exists; if every one does, keep them, labelled */
      var cleanBase = routes.filter(function (r) { return !retraces(r); });
      if (cleanBase.length) { st.candDropped.retrace += routes.length - cleanBase.length; routes.forEach(function (r) { if (retraces(r)) spurs.push(r); }); routes = cleanBase; }
      else routes.forEach(function (r) { r.turnBack = true; r.note = (r.note ? r.note + ' · ' : '') + turnBackNote(r, '(the router found no through-route)'); });
      routes.forEach(function (r) { if (r.blocked || !isDup(r, kept)) kept.push(r); else st.candDropped.dup++; });
      rankRoutes(kept); kept.note = note;
      if (isStale()) return kept;
      if (onUpdate) onUpdate(kept, true);
      var ok = kept.filter(function (r) { return !r.blocked; }), clean = ok.some(function (r) { return r.score.hits === 0; });
      var wantAvoid = anyAvoid() && !clean, fast = ok.slice().sort(function (a, b) { return a.s - b.s; })[0];
      if (fast) fast.isRef = true; /* 20270102a E-10: the true fastest stays as a reference card (never trimmed) */
      if (!fast || routes[0].bike || navigator.onLine === false || !dest) return kept;
      var cands = [];
      if (onUpdate) { var off = Math.max(1500, Math.min(15000, fast.len * 0.18)); cands = cands.concat(lateral(fast, fast.len / 3, [off, -off], 'corridor'), lateral(fast, fast.len * 2 / 3, [off, -off], 'corridor'), lateral(fast, fast.len / 2, [off / 2, -off / 2], 'corridor'), lateral(fast, fast.len / 4, [off * 0.6, -off * 0.6], 'corridor'), lateral(fast, fast.len * 3 / 4, [off * 0.6, -off * 0.6], 'corridor'), lateral(fast, fast.len / 2, [off, -off], 'corridor')); }
      if (wantAvoid) { var best = ok[0], h = firstHitAlong(best); if (h != null) { var av = lateral(best, h, [2500, -2500, 6000, -6000, 12000, -12000], 'avoid'); /* 20270102a E-04: with only MAX_PROBES_AVOID probes, spend 2 on detours round the first hit and 2 on corridor alternatives */ cands = av.slice(0, 2).concat(cands.slice(0, 2), av.slice(2), cands.slice(2)); } }
      if (!cands.length) return kept;
      /* 20270102a E-04: one router request (alternatives=3) plus at most MAX_PROBES via / exclude probes per search */
      var qi = 0, active = 0, probes = 0, PB = wantAvoid ? MAX_PROBES_AVOID : MAX_PROBES;
      function enough() { var okN = kept.filter(function (r) { return !r.blocked; }); return okN.length >= MAX_OPTS && (!anyAvoid() || okN.some(function (r) { return r.score.hits === 0; })); }
      return new Promise(function (done) {
        function next() {
          if (isStale() || enough()) { if (!active) done(kept); return; }
          if (qi >= cands.length || probes >= PB) { if (!active) done(kept); return; }
          var c = cands[qi++]; active++; st.candTried++; probes++; st.probes = probes;
          (c.excl ? osrmRoutes(from, dest, false, null, { exclude: c.excl }) : routeVia(from, dest, c.via, c.straight ? { viaBrg: c.viaBrg, straight: true } : null)).then(function (rs) {
            var r = rs && rs[0]; if (!r || isStale()) return;
            /* 20261229d: every stage in its own task (JSON parse / retrace check / spur cut / scoring / duplicate test) */
            return tick().then(function () { prep(r); retraces(r); return tick(); }).then(function () {
            if (isStale()) return;
            /* 20261229d: a via point off to the side usually lands on a side street or dead end, and the route drives in and
               back out ("kick out"). Never show that as an option: repair it once (via on the route's own road, straight through)
               or drop it; an avoid detour that doubles back is held back and only offered, labelled, if nothing clean clears */
            if (retraces(r)) { var ds = despur(r); if (ds) { r = ds; st.candDespurred = (st.candDespurred || 0) + 1; } }
            return tick().then(function () {
            if (isStale()) return;
            if (retraces(r)) {
              st.candDropped.retrace++;
              var fx = repairVia(r, fast); if (fx && !c.repair && probes < PB) { cands.splice(qi, 0, { via: fx.via, viaBrg: fx.viaBrg, straight: true, why: c.why, repair: true }); st.candRepaired++; }
              if (c.why === 'avoid') spurs.push(r);
              return;
            }
            /* plain alternatives: at most +35 % time; detours around something the user asked to avoid: at most +60 % / +40 km (as in 20261229a) */
            if (c.why === 'avoid' ? (r.s > fast.s * 1.6 + 600 || r.m > fast.m + 40000) : (r.s > fast.s * MAX_SLOWER + 60 || r.m > fast.m * 1.6 + 5000)) { st.candDropped.slow++; return; }
            if (avoidHitsR(r).length) { st.candDropped.avoid++; return; }
            return scoreRouteAsync(r).then(function () { return isStale() ? true : isDupAsync(r, kept, c.why === 'avoid'); }).then(function (dup) {
              if (isStale()) return;
              if (dup) { st.candDropped.dup++; return; }
              var base = kept.filter(function (x) { return !x.blocked; })[0];
              var cleaner = c.why === 'avoid' && base && r.score.hits < base.score.hits;
              /* an avoid candidate that does not actually clear more is just an alternative: hold it to the +35 % cap */
              if (!cleaner && (r.s > fast.s * MAX_SLOWER + 60 || r.m > fast.m * 1.6 + 5000)) { st.candDropped.slow++; return; }
              if (cleaner) { r.detour = true; r.note = 'Bounded detour: +' + fmtT(Math.max(60, r.s - fast.s)) + (r.m - fast.m >= 100 ? ', +' + fmtD(r.m - fast.m) : '') + ' to skip ' + (fast.score.hits - r.score.hits) + ' of ' + fast.score.hits + ' things you asked to avoid'; }
              kept.push(r); st.candKept++;
              rankRoutes(kept);
              var okN = kept.filter(function (x) { return !x.blocked; });
              if (okN.length > MAX_OPTS) { var drop = okN.filter(function (x) { return !x.isRef; }).pop(); if (drop) { kept.splice(kept.indexOf(drop), 1); rankRoutes(kept); } }
              if (onUpdate) onUpdate(kept, false);
            });
            }); });
          }, function () { st.candDropped.fail++; }).then(function () { active--; next(); }, function () { active--; next(); });
          if (active < 3) setTimeout(next, 120);
        }
        next();
      }).then(function (ks) {
        if (enough()) abortAll(); ks.note = note;
        if (isStale() || !anyAvoid() || !spurs.length) return ks;
        var okK = ks.filter(function (r) { return !r.blocked; }), minHits = okK.length ? Math.min.apply(null, okK.map(function (r) { return r.score.hits; })) : Infinity;
        if (minHits === 0) return ks;
        /* last resort, labelled: a doubling-back detour is shown only if it clears more of the avoid list than every through-route */
        return spurs.reduce(function (p, r) { return p.then(function () { if (r.score || isStale()) return; if (avoidHitsR(r).length) { r.blocked = 'avoid'; return; } if (r.s > fast.s * 1.6 + 600 || r.m > fast.m + 40000) { r.blocked = 'slow'; return; } return scoreRouteAsync(r); }); }, Promise.resolve()).then(function () {
          var best = spurs.filter(function (r) { return !r.blocked && r.score && r.score.hits < minHits; }).sort(function (a, b) { return a.score.hits - b.score.hits || a.s - b.s; })[0];
          if (best && !isStale()) {
            best.detour = true; best.turnBack = true;
            best.note = turnBackNote(best, '— the only way found to skip what you asked to avoid') + ' · Bounded detour: +' + fmtT(Math.max(60, best.s - fast.s)) + ', +' + fmtD(Math.max(0, best.m - fast.m));
            ks.push(best); rankRoutes(ks); if (onUpdate) onUpdate(ks, false);
          }
          return ks;
        });
      });
    });
  }
  function avoidMsg(routes) {
    if (!anyAvoid() || !routes.length || !routes[0].score) return '';
    var A = avoidOn(), on = [A.tolls && 'tolls', A.mobile && 'mobile camera zones', A.fixed && 'fixed / point-to-point cameras', A.red && 'red-light cameras'].filter(Boolean).join(', ');
    var b = routes.filter(function (r) { return !r.blocked; })[0];
    var camAv = A.mobile || A.fixed || A.red, cu = b && b.score && b.score.camUnchecked;
    if (b && cu && camAv) return CAM_ERR_TXT + ' (the camera file did not load: weak signal or not downloaded). Routes are ranked by time only' + (A.tolls ? ' and tolls' : '') + '; cameras are re-checked on the next search. ';
    return b ? (b.score.hits ? 'Avoiding ' + on + ': no option is fully clear, showing the fewest hits first. ' : 'Avoiding ' + on + ': cleanest route first' + (b.detour ? ' (bounded detour)' : '') + '. ') : '';
  }
  function onAvoidChange() {
    if (st.nav.on) {
      var n = st.nav;
      if (n.route.kind === 'road' && navigator.onLine !== false) { var from = st.loc.fix ? st.loc.fix.c : pointAt(n.route, n.along || 0); reroute(from, 'avoid'); }
      return;
    }
    if (st.dest && st.travel === 'drive' && (st.routes.length || st.tried)) directions();
    else if (sheet && !sheet.hidden) renderSheet();
  }
  function onLiveEvents() {
    if (st.routes.length && !st.nav.on) { st.routes.forEach(function (r) { if (r.kind === 'road' && r.score) { r.score.events = evNear(r); r.score.closures = r.score.events.filter(function (x) { return x.ev.closed; }).length; } }); if (sheet && !sheet.hidden) renderSheet(); }
    if (!st.nav.on || st.nav.route.kind !== 'road') return;
    var have = {}; (st.nav.hz || []).forEach(function (h) { if (h.key) have[h.key] = 1; });
    evNear(st.nav.route).forEach(function (x) { var h = evHz(x); if (!have[h.key]) st.nav.hz.push(h); });
    st.nav.hz.sort(function (a, b) { return a.along - b.along; });
  }
  function freeEvCheck(f) {
    var L = LV(); if (!L || AL.mode === 'off') return;
    var best = null;
    L.events().forEach(function (ev) {
      var d = dist(f.c, ev.c); if (d > 1500 || d < 1) return;
      if (angDiff(bearing(f.c, ev.c), f.heading) > 30) return;
      if (!best || d < best.d) best = { ev: ev, d: d };
    });
    if (best) { var h = evHz({ ev: best.ev, along: 0 }); notify('free-ev:' + best.ev.id, 'traffic', h.text + ' · ' + fmtD(best.d) + ' ahead on your heading', h.speech); }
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
        out.push({ kind: 'trail', mode: mode, label: (apprM > 100 && apprM > r.km * 1000 ? 'Mostly cross-country, no track — ' : '') + (i === 0 ? 'Trail route — shortest' : 'Trail route — easiest grade') + ' (' + (T.MODES[mode] ? T.MODES[mode].label : mode) + ')', coords: coords, appr: appr,
          m: r.km * 1000 + apprM, s: r.hours * 3600 + off, steps: steps, via: (r.steps.filter(function (s) { return s.name && !/^Connector/.test(s.name); }).map(function (s) { return s.name; })[0] || ''),
          offTrackM: apprM, softKm: r.soft_km || 0, softNames: r.softNames || [],
          note: 'Hardest section: ' + (apprM > 100 ? 'cross-country, no track: check terrain, creeks and tenure (not graded); mapped track only: ' : '') + (r.worstLabel || '—') + (r.park_km > 0.05 ? ' · ' + r.park_km.toFixed(1) + ' km in protected areas (amber)' : '') + (apprM > 1 ? ' · ' + fmtD(apprM) + ' cross-country, no track (dashed)' : '') + (r.detour ? ' · detours around an Avoid zone' : '') });
      });
      if (!out.length) throw new Error('No trail route.');
      return out;
    });
  }
  /* GPS heading for the start when the user is moving (never for a tapped start): the router then begins in the direction of
     travel instead of sending the driver around the block or back down the road (bearing window 60 deg) */
  function startHeading(nav) {
    var f = st.loc.fix; if ((st.start && !nav) || !f) return null;
    var h = f.heading; if (h == null || !isFinite(h)) return null;
    if (f.speed != null && isFinite(f.speed) && f.speed < 1.5) return null;
    return h;
  }
  /* 20270102a E-08: raw browser exceptions ("Unexpected end of JSON input", "Failed to execute 'json'…") never reach the user */
  var RAW_ERR_T = /Unexpected end of JSON input|Unexpected token|JSON\.parse|is not valid JSON|Failed to fetch|NetworkError|Load failed/;
  var RAW_ERR = /(Failed to execute '[^']*' on '[^']*': )?(Unexpected end of JSON input|Unexpected token[^.]*|JSON\.parse[^.]*|[^.]*is not valid JSON|Failed to fetch|NetworkError[^.]*|Load failed)\.?/g;
  function friendlyErr(s) {
    s = String(s || ''); if (!RAW_ERR_T.test(s)) return s;
    var once = false, msg = navigator.onLine === false ? 'No trail packs downloaded for this area — download one from Packs while online.' : 'Trail data could not be read (weak signal?) — try again.';
    return s.replace(RAW_ERR, function () { if (once) return ''; once = true; return msg; }).replace(/\s{2,}/g, ' ').trim();
  }
  function walkRoutes(a, b) { return (navigator.onLine === false ? Promise.resolve(null) : loadNR()).then(function (m) { return m ? m.walkRoutes(a, b) : trailRoutes(a, b, 'walk').catch(function (e) { throw new Error(((e && e.message) || 'No trail route.') + ' Street-level walking needs signal (online foot router).'); }); }); }
  function directions() {
    if (!st.dest) return;
    st.tried = true; syncTravel();
    var from = st.start ? st.start.c : (st.loc.fix ? st.loc.fix.c : null);
    var seq = ++st.seq;
    abortAll(); st.userSel = false; st.more = false;
    st.computing = true; st.msg = ''; st.routes = []; st.routeCams = []; renderSheet(); drawRoutes(); drawCams();
    if (!from) {
      st.pending = function () { if (seq === st.seq) directions(); };
      if (!startWatch()) { st.pending = null; st.computing = false; st.msg = 'GPS is not available on this device: tap "Choose start on map".'; renderSheet(); }
      else { var s = $('nav-go-status'); if (s) s.textContent = 'Getting your GPS position…'; }
      return;
    }
    var mode = st.travel, note = '';
    try { document.querySelectorAll('[data-toast-id="mode-empty"], #gf-toast-mode-empty').forEach(function (x) { x.remove(); }); } catch (_) {}
    if (dist(from, st.dest) < 30) { st.computing = false; st.routes = []; st.msg = 'You\'re already here: the destination is within 30 m of ' + (st.start ? 'your start' : 'your GPS position') + '.'; drawRoutes(); renderSheet(); return; }
    var rs = $('nav-route-status'); if (rs) rs.textContent = 'Finding routes to ' + st.dest[1].toFixed(4) + ', ' + st.dest[0].toFixed(4) + ' from ' + (st.start ? 'the tapped start' : 'your GPS position') + '…';
    var p = mode === 'roadbike'
      ? osrmRoutes(from, st.dest, true).then(function (rs) { rs.forEach(function (r, i) { r.label = (i === 0 ? 'Fastest cycling route' : 'Alternative cycling route ' + i); r.bike = true; }); return rs; }).catch(function (e) {
          throw new Error((navigator.onLine === false || /offline|abort|fetch|network/i.test(String(e && e.message))) ? 'Road cycling routes need signal (online bicycle router). Try 🚵 MTB / Push Bike for on-device bush trails.' : 'Bicycle router unavailable (' + ((e && e.message) || e) + ').');
        })
      : mode === 'drive'
      ? Promise.all([driveRoutes(from, st.dest, { bear: startHeading() }), loadNR()]).then(function (x) { var rs = x[0]; if (rs.note) note = rs.note; return prepDrive(rs, from, function (ks, first) { showRoutes(ks, true); }, function () { return seq !== st.seq || !!st.nav.on; }); }).catch(function (e) {
          note = (e && e.code === 'busy') ? e.message + ' Meanwhile these are on-device 4WD / track routes from the saved trail packs.' : (navigator.onLine === false || /offline|abort|fetch|network/i.test(String(e && e.message))) ? 'Road routing needs signal, so these are on-device 4WD / track routes from the saved trail packs.' : 'Road router unavailable (' + ((e && e.message) || e) + '), so these are on-device 4WD / track routes.';
          return trailRoutes(from, st.dest, '4wd');
        })
      : mode === 'walk' ? walkRoutes(from, st.dest) : trailRoutes(from, st.dest, mode);
    var fitted = false;
    function showRoutes(routes, more) {
      if (seq !== st.seq || st.nav.on) return;
      /* 20270102a E-02: OSRM moves an unroutable pin to its nearest road. Over 150 m the card says so; over 5 km nothing is offered */
      var sn = routes.filter(function (r) { return r.snapB != null || r.snapA != null; })[0];
      if (sn) {
        var gB = sn.snapB || 0, gA = sn.snapA || 0, allFar = routes.every(function (r) { return (r.snapB || 0) > SNAP_REFUSE_M || (r.snapA || 0) > SNAP_REFUSE_M; });
        if (allFar) {
          st.seq++; abortAll(); st.computing = false; st.more = false; st.routes = []; st.routeCams = [];
          st.msg = (gB > SNAP_REFUSE_M ? 'No ' + (mode === 'walk' ? 'mapped street or path' : 'road') + ' reaches this point: the nearest one is ' + fmtD(gB) + ' from your pin.' : 'Your start is ' + fmtD(gA) + ' from the nearest ' + (mode === 'walk' ? 'mapped street or path' : 'road') + '.') +
            ' No route is offered' + (mode === 'drive' ? ': try 🥾 Walk or 🚙 4WD for on-device tracks, or move the pin.' : ': move the pin closer to a mapped track or road.');
          window.__navSnapRefused = { a: Math.round(gA), b: Math.round(gB) };
          drawRoutes(); drawCams(); renderSheet(); publish(); return;
        }
        routes.forEach(function (r) {
          if (r._snapNoted || (r.snapB == null && r.snapA == null)) return; r._snapNoted = 1;
          var parts = [];
          if ((r.snapA || 0) > SNAP_NOTE_M) parts.push('Route starts at the nearest road, ' + fmtD(r.snapA) + ' from your start');
          if ((r.snapB || 0) > SNAP_NOTE_M) parts.push('Route ends at nearest road, ' + fmtD(r.snapB) + ' from your pin — the rest is on foot / off-road and not routed');
          if (parts.length) { r.snapNote = parts.join(' · '); r.note = r.snapNote + (r.note ? ' · ' + r.note : ''); }
        });
      }
      st.lastRanked = routes.map(function (r) { return { label: r.label, hits: r.score ? r.score.hits : null, badge: r.badge || null, s: Math.round(r.s) }; });
      routes.forEach(function (r) { if (r.blocked == null) { prep(r); var h = avoidHitsR(r); if (h.length) r.blocked = h.slice(0, 3).join(', '); } });
      routes.forEach(function (r) { if (!r._prNoted && r.publicRoadAvoid && r.publicRoadAvoid.length && !r.blocked) { r._prNoted = 1; r.note = (r.note ? r.note + ' · ' : '') + publicRoadNote(r); } });
      var keep = st.userSel && st.routes[st.sel] && routes.indexOf(st.routes[st.sel]) >= 0 ? st.routes[st.sel] : null;
      st.routes = routes.slice(); st.sel = 0;
      if (keep) st.sel = st.routes.indexOf(keep); else for (var i = 0; i < st.routes.length; i++) if (!st.routes[i].blocked) { st.sel = i; break; }
      st.routeCams = (st.routes[st.sel] || {}).camList || [];
      st.computing = false; st.more = !!more;
      var ok = st.routes.filter(function (r) { return !r.blocked; }).length, kinds = st.routes[0] && st.routes[0].kind === 'road';
      var few = !more && kinds && ok > 0 && ok < 3 && mode === 'drive' ? ' Only ' + ok + ' genuinely different road route' + (ok === 1 ? '' : 's') + ' for this trip: the other candidates overlapped an option by more than 85 %, added over 35 % time or doubled back on themselves.' : '';
      st.msg = (note ? note + ' ' : '') + avoidMsg(st.routes) + (ok ? ok + ' route option' + (ok === 1 ? '' : 's') + (more ? ' so far' : '') + '.' + few + ' Tap a card or a grey line to choose, then Start route.' : (more ? '' : 'Every route found crosses an official Avoid zone, so none is offered. Move the pin outside the hatched area.'));
      drawRoutes(); drawCams(); if (!fitted || !more) { fitRoutes(); fitted = true; } renderSheet();
      var sr = st.routes[st.sel];
      if (rs) rs.innerHTML = sr && !sr.blocked ? '<b>' + esc(fmtD(sr.m)) + '</b> (' + esc(sr.label) + ', ~' + esc(fmtT(sr.s)) + ') · Clear of Avoid zones. Check amber tenure before entering.' : 'Route refused (Avoid zone).';
    }
    p.then(function (routes) {
      if (seq !== st.seq || st.nav.on) return;
      showRoutes(routes, false);
      if (routes[0] && routes[0].kind !== 'road') ensureCams().then(function () { if (seq !== st.seq) return; st.routes.forEach(function (r) { r.camList = matchCams(r); r.cams = r.camList.length; }); st.routeCams = (st.routes[st.sel] || {}).camList || []; drawCams(); renderSheet(); });
    }).catch(function (e) {
      if (seq !== st.seq) return;
      st.computing = false; st.more = false; st.routes = [];
      st.msg = friendlyErr((note ? note + ' ' : '') + ((e && e.message) || 'No route found.') + (mode !== 'drive' ? ' Try 🚗 Drive.' : ''));
      if (rs) rs.textContent = 'No route: ' + st.msg;
      drawRoutes(); renderSheet();
    });
  }
  function select(i) {
    if (!st.routes[i] || st.nav.on) return;
    st.sel = i; st.userSel = true; st.routeCams = st.routes[i].camList || [];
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
      if (!st.nav.on && (Math.abs(m.getBearing()) > 0.5 || m.getPitch() > 0.5)) try { m.jumpTo({ bearing: 0, pitch: 0 }); } catch (_) {} /* 20261229b: route overview is north-up and flat */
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
      window.__navGoCams = { loaded: st.cams.length }; st.camErr = false;
      return st.cams;
    }).catch(function () { st.camP = null; st.cams = null; st.camErr = true; window.__navGoCams = { loaded: 0, error: true }; return []; });
    return st.camP.then(function (c) { return c || []; });
  }
  function privateCams() {
    var NS = window.gfNavSight; if (!NS || !NS.list) return [];
    var chk = $('nav-sight-chk'); if (chk && !chk.checked) return [];
    return NS.list().map(function (s) { return { c: [+s.lng, +s.lat], road: s.label || s.type || 'Private sighting', suburb: '', src: 'private', type: s.type, t: s.t }; });
  }
  function stepNameAt(r, along) { if (r.kind !== 'road' || !r.steps) return null; var nm = null; for (var i = 0; i < r.steps.length; i++) { if (r.steps[i].along == null) { var pn = projectNear(r, r.steps[i].loc, 80); r.steps[i].along = (pn.d < Infinity ? pn : project(r, r.steps[i].loc)).along; } if (r.steps[i].along <= along + 1) nm = r.steps[i].name; } return nm; }
  function camZones() { return (st.cams || []).concat(privateCams()).concat(tmrPts(false)); }
  function camHit(r, bb, out, z) {
    if (z.c[0] < bb[0] || z.c[0] > bb[2] || z.c[1] < bb[1] || z.c[1] > bb[3]) return;
    var isT = z.src.indexOf('tmr-') === 0, lim = isT && z.exact ? 50 : CAM_NEAR_M;
    var p = projectNear(r, z.c, lim); if (p.d > lim) return;
    if ((z.src === 'qps' || (isT && !z.exact)) && r.kind === 'road') { var nm = stepNameAt(r, p.along); if (nm && normRoad(nm) && normRoad(z.road) && normRoad(nm).indexOf(normRoad(z.road)) < 0 && normRoad(z.road).indexOf(normRoad(nm)) < 0 && p.d > 40) return; } // crosses the camera road, does not drive along it
    if (out.some(function (o) { return Math.abs(o.along - p.along) < 120 && o.src === z.src; })) return;
    out.push({ z: z, src: z.src, road: z.road, suburb: z.suburb, along: p.along, off: Math.round(p.d), a0: p.along - CAM_HALF_M, a1: p.along + CAM_HALF_M });
  }
  function camBB(r) { prep(r); var pad = 0.004; return [r.bb[0] - pad, r.bb[1] - pad, r.bb[2] + pad, r.bb[3] + pad]; }
  function camDone(r, bb, out) { if (r.kind === 'road') p2pHits(r, bb).forEach(function (h) { out.push(h); }); out.sort(function (a, b) { return a.along - b.along; }); return out; }
  function matchCams(r) {
    var bb = camBB(r), out = [];
    camZones().forEach(function (z) { camHit(r, bb, out, z); });
    return camDone(r, bb, out);
  }
  /* same as matchCams, time-sliced so thousands of zones never block the UI */
  function matchCamsAsync(r) {
    var bb = camBB(r), out = [], zs = camZones().filter(function (z) { return !(z.c[0] < bb[0] || z.c[0] > bb[2] || z.c[1] < bb[1] || z.c[1] > bb[3]); });
    return sliced(zs, function (z) { camHit(r, bb, out, z); }).then(function () { return camDone(r, bb, out); });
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
      case 'turn': case 'end of road': return (s.mod === 'straight' ? 'Continue' : s.mod === 'uturn' ? 'Make a U-turn' : 'Turn ' + s.mod) + on;
      case 'roundabout': case 'rotary': case 'roundabout turn': return 'At the roundabout take exit ' + (s.exit || 1) + on;
      case 'fork': return 'Keep ' + (s.mod || 'straight') + ' at the fork' + on;
      case 'merge': return 'Merge ' + (s.mod || '') + on;
      case 'on ramp': return 'Take the ramp' + on;
      case 'off ramp': return 'Take the exit' + on;
      case 'trail': return 'Follow ' + (s.name || 'the track') + (s.grade ? ' (' + s.grade + ')' : '');
      default: return (s.mod === 'uturn' ? 'Make a U-turn' : 'Continue') + on;
    }
  }
  function stepArrow(s) { if (!s) return '⬆'; if (s.type === 'arrive') return '🏁'; if (/roundabout|rotary/.test(s.type)) return '↻'; if (s.type === 'trail') return '🥾'; return ARROW[s.mod] || '⬆'; }
  function ensureHud() {
    if (hud) return hud;
    hud = document.createElement('section'); hud.id = 'nav-go-hud'; hud.setAttribute('aria-label', 'Navigation'); hud.hidden = true;
    hud.innerHTML = '<div id="nav-go-camalert" class="ngh-cam" role="alert" hidden></div>' +
      '<div class="ngh-step"><span class="ngh-arrow" aria-hidden="true">⬆</span><div class="ngh-txt"><div class="ngh-dist"></div><div class="ngh-road"></div></div></div>' +
      '<div class="ngh-bar"><div class="ngh-rem" aria-live="polite"></div><button type="button" id="nav-go-recentre" class="ngh-btn" hidden>◎ Recentre</button><button type="button" id="nav-go-stop" class="ngh-btn ngh-stop">✕ Stop</button></div>' +
      '<div class="ngh-tools"><span class="ngh-spd" id="nav-go-speed" aria-label="Current speed"><b>—</b><small>km/h</small></span>' +
      '<button type="button" class="ngh-btn ngh-alerts" id="nav-go-alerts" data-alerts-toggle="1"></button>' +
      '<button type="button" class="ngh-btn ngh-view" id="nav-go-view" data-view-toggle="1"></button></div>';
    document.body.appendChild(hud);
    hud.querySelector('#nav-go-recentre').addEventListener('click', recentre);
    hud.querySelector('#nav-go-stop').addEventListener('click', stopNav);
    renderAlertBtns();
    return hud;
  }
  function startNav() {
    var r = st.routes[st.sel]; if (!r || r.blocked || st.computing) return;
    prep(r);
    if (r.kind === 'road') r.steps.forEach(function (s) { if (s.along == null) s.along = project(r, s.loc).along; });
    else { var a = r.appr && r.appr.length && r.coords[0] === r.appr[0][0] ? dist(r.appr[0][0], r.appr[0][1]) : 0; r.steps.forEach(function (s) { s.along = s.alongHint + a; }); r.steps.push({ type: 'arrive', name: '', along: r.len }); }
    abortAll(); st.more = false;
    st.nav = { on: true, follow: true, route: r, offCount: 0, lastReroute: 0, arrived: false, along: 0, remM: r.len, remS: r.s, id: ++navIds, hz: [] };
    buildHazards(r); weatherHazards(r);
    st.loc.follow = true; st.alert = null;
    document.body.classList.add('nav-navigating');
    if (sheet) sheet.hidden = true; document.body.classList.remove('nav-sheet-open');
    ensureHud().hidden = false;
    hudCtrl(); setTimeout(hudCtrl, 120);
    drawRoutes(); drawCams();
    ensureCams().then(function () { if (!st.nav.on) return; r.camList = matchCams(r); r.cams = r.camList.length; st.routeCams = r.camList; drawCams(); navTick(); });
    if (st.loc.watchId == null) startWatch();
    watchdog();
    keepAwake(true); renderDrive(); publish(); if (window.gfNavLive) window.gfNavLive.wakeEvents();
    notify('start:' + st.nav.id, 'turn', 'Navigation started: ' + fmtD(r.len) + ', about ' + fmtT(r.s) + '.', 'Starting route. ' + spokenD(r.len) + ' to go.');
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
        if (DV.view === '2d') m.easeTo({ center: f.c, bearing: 0, pitch: 0, zoom: r.kind === 'road' ? 16.3 : 16.8, duration: 900 });
        else m.easeTo({ center: f.c, bearing: hd, pitch: r.kind === 'road' ? 55 : 40, zoom: r.kind === 'road' ? 16.3 : 16.8, duration: 900 });
      }
      drawCams();
      navAlerts();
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
    if (c.src && c.src.indexOf('tmr-') === 0) { var k = tmrInfo(c); return '<b>' + k.e + ' ' + esc(k.label) + ' — ' + esc(c.road) + (c.suburb ? ', ' + esc(c.suburb) : '') + ' · ' + esc(where) + '</b><div>Official TMR camera site' + (c.z && c.z.exact ? ' (at the intersection)' : ' (position approximate: TMR publishes road + suburb only)') + '</div><div class="ngh-cam-attr">State of Queensland (TMR) · CC BY 4.0' + (free ? ' · no route: camera ahead on your heading' : '') + '</div>'; }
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
    renderSpeed(hud.querySelector('#nav-go-speed')); renderAlertBtns();
    var ca = hud.querySelector('#nav-go-camalert');
    if (st.alert && AL.mode !== 'off') { ca.innerHTML = alertHtml(st.alert); ca.hidden = false; ca.dataset.src = st.alert.c.src; } else { ca.hidden = true; ca.innerHTML = ''; }
    publish();
  }
  function reroute(from, why) {
    var n = st.nav, seq = ++st.seq; n.lastReroute = Date.now(); n.offCount = 0; n.rerouting = why || 'off';
    var bike = st.travel === 'roadbike';
    var p = bike ? osrmRoutes(from, st.dest, true, null, { bear: startHeading(true) }) : Promise.all([driveRoutes(from, st.dest, { bear: startHeading(true) }), loadNR()]).then(function (x) { var rs = x[0]; return prepDrive(rs, from, null, function () { return seq !== st.seq || !st.nav.on; }); });
    p.then(function (rs) {
      if (seq !== st.seq || !st.nav.on) return;
      /* 20270102a E-11: take the first candidate that is clear of Avoid zones; if none is, say so instead of silently staying off-route */
      var r = rs.filter(function (x) { if (x.blocked) return false; prep(x); return !avoidHitsR(x).length; })[0];
      if (!r) { n.rerouting = null; n.rerouteRefused = (n.rerouteRefused || 0) + 1; var m0 = 'No route back avoids the restricted area — head back to the blue line.'; toast(m0, 'warn', 'navgo'); notify('reroute-refused:' + Math.floor(Date.now() / 60000), 'turn', m0, 'No route back avoids the restricted area. Head back to the blue line.'); publish(); return; }
      if (bike) { r.bike = true; r.label = 'Fastest cycling route'; }
      r.steps.forEach(function (s) { s.along = project(r, s.loc).along; });
      st.routes = [r]; st.sel = 0; n.route = r; if (!r.camList) { r.camList = matchCams(r); r.cams = r.camList.length; } st.routeCams = r.camList;
      n.rerouting = null; n.reroutes = (n.reroutes || 0) + 1; n.lastWhy = why || 'off';
      buildHazards(r); drawRoutes(); drawCams(); navTick();
      var msg = why === 'avoid' ? 'Route recalculated for your avoid settings: ' + (r.badge || 'clear') + ' · ' + fmtD(r.len) + ' to go.' : 'Rerouted: ' + fmtD(r.len) + ' to go.';
      toast(msg, 'info', 'navgo'); notify('reroute:' + Date.now(), 'turn', msg, 'Route recalculated.');
    }).catch(function (e) { n.rerouting = null; if (e && e.code === 'busy') toast(e.message + ' Rerouting will retry; keep heading for the blue line.', 'warn', 'navgo'); });
  }
  function recentre() {
    st.loc.follow = true;
    if (st.nav.on) { st.nav.follow = true; navTick(); } else locate();
    setLocState(st.loc.fix ? 'follow' : st.loc.state);
  }
  function stopNav() {
    if (!st.nav.on) return;
    st.nav = { on: false }; st.alert = null; st.loc.follow = false; st.loc.drive = false;
    document.body.classList.remove('nav-navigating');
    if (hud) hud.hidden = true;
    hudCtrl();
    keepAwake(!!st.loc.drive && st.loc.watchId != null); hush(); hideAlertBar();
    var m = map(); m.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    drawRoutes(); drawCams(); renderSheet(); setLocState(st.loc.fix ? 'located' : st.loc.state);
  }
  /* GPS follow without a route: alert on a candidate zone ahead on the current heading (no road section to highlight) */
  var freeBanner = null;
  function freeCamCheck() {
    var f = st.loc.fix; if (!f || !st.loc.follow || st.nav.on || AL.mode === 'off') { if (freeBanner) freeBanner.hidden = true; return; }
    if (!(f.speed > 4) || f.heading == null) { if (freeBanner) freeBanner.hidden = true; return; }
    ensureCams().then(function () {
      var best = null;
      freeEvCheck(f);
      (st.cams || []).concat(privateCams()).concat(tmrPts(true)).forEach(function (z) { var d = dist(f.c, z.c); if (d > CAM_AHEAD_M || d < 1) return; if (angDiff(bearing(f.c, z.c), f.heading) > 35) return; if (!best || d < best.ahead) best = { c: { src: z.src, road: z.road, suburb: z.suburb }, ahead: d }; });
      if (!freeBanner) { freeBanner = document.createElement('div'); freeBanner.id = 'nav-go-freecam'; freeBanner.className = 'ngh-cam'; freeBanner.setAttribute('role', 'alert'); document.body.appendChild(freeBanner); }
      if (AL.mode === 'off' || st.nav.on) { freeBanner.hidden = true; return; }
      if (best) { freeBanner.innerHTML = alertHtml(best, true); freeBanner.hidden = false; camNotify(best.c, best.ahead, 'free:' + best.c.road + ':' + (best.c.suburb || '')); } else freeBanner.hidden = true;
    });
  }

  /* ---------- 5. 20261229b: driving alerts (On / Silent / Off), voice + chime, drive view, live speed, keep-awake ---------- */
  var ALERT_KEY = 'oao-alerts-mode', VIEW_KEY = 'oao-drive-view', navIds = 0;
  function lsGet(k, d) { try { return localStorage.getItem(k) || d; } catch (_) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  var ALERT_MODES = {
    on: { icon: '🔔', label: 'Alerts On', title: 'Alerts On: banner + voice + chime. Tap for Silent.', next: 'silent' },
    silent: { icon: '🔕', label: 'Silent', title: 'Alerts Silent: banner only, no voice or chime. Tap for Off.', next: 'off' },
    off: { icon: '🚫', label: 'Alerts Off', title: 'Alerts Off: no alerts at all. Tap to turn On.', next: 'on' }
  };
  var AL = { mode: ALERT_MODES[lsGet(ALERT_KEY, 'on')] ? lsGet(ALERT_KEY, 'on') : 'on', log: [], said: {}, ctx: null, suppressed: 0 };
  var DV = { view: lsGet(VIEW_KEY, '3d') === '2d' ? '2d' : '3d' };
  var AW = { want: false, lock: null, native: false };
  var alertBar = null, alertBarT = 0, drivePanel = null;
  function spokenD(m) { return m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' kilometres' : (m >= 100 ? Math.round(m / 50) * 50 : Math.max(10, Math.round(m / 10) * 10)) + ' metres'; }
  function hush() { try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (_) {} }
  function chime(kind) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
      if (!AL.ctx) AL.ctx = new AC();
      var c = AL.ctx; if (c.state === 'suspended' && c.resume) c.resume();
      var t = c.currentTime, tones = kind === 'cam' ? [988, 1319] : kind === 'weather' ? [523, 659] : [740, 988];
      tones.forEach(function (fq, i) {
        var o = c.createOscillator(), g = c.createGain(), t0 = t + i * 0.2;
        o.type = 'sine'; o.frequency.value = fq;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
        o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + 0.36);
      });
      return true;
    } catch (_) { return false; }
  }
  function speak(text) {
    try {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return false;
      var u = new SpeechSynthesisUtterance(String(text).replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, '').trim()); u.lang = 'en-AU'; u.rate = 1;
      var vs = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      var v = (vs || []).filter(function (x) { return /en[-_]AU/i.test(x.lang); })[0] || (vs || []).filter(function (x) { return /^en/i.test(x.lang); })[0];
      if (v) u.voice = v;
      window.speechSynthesis.speak(u);
      return true;
    } catch (_) { return false; }
  }
  function showAlertBar(kind, text) {
    if (!alertBar) return;
    alertBar.className = 'ngh-alertbar k-' + kind; alertBar.textContent = text; alertBar.hidden = false;
    var top = 130;
    if (st.nav.on && hud && !hud.hidden) top = hud.getBoundingClientRect().bottom + 6;
    else if (freeBanner && !freeBanner.hidden) top = freeBanner.getBoundingClientRect().bottom + 6;
    else { var tb = $('nav-topbar'); if (tb) top = tb.getBoundingClientRect().bottom + 8; }
    alertBar.style.top = Math.round(top) + 'px';
    clearTimeout(alertBarT); alertBarT = setTimeout(hideAlertBar, kind === 'turn' ? 6000 : 9000);
  }
  function hideAlertBar() { clearTimeout(alertBarT); if (alertBar) alertBar.hidden = true; }
  /* one alert: Off = nothing at all; Silent = banner only; On = banner + chime (not for turn callouts) + voice */
  function notify(key, kind, text, speech) {
    if (AL.mode === 'off') { AL.suppressed++; return null; }
    var now = Date.now(); if (AL.said[key] && now - AL.said[key] < 180000) return null; AL.said[key] = now;
    var rec = { key: key, kind: kind, text: text, t: now, mode: AL.mode, chimed: false, spoken: false };
    if (AL.mode === 'on') { if (kind !== 'turn') rec.chimed = chime(kind); rec.spoken = speak(speech || text); }
    showAlertBar(kind, text);
    AL.log.push(rec); if (AL.log.length > 40) AL.log.shift();
    publish();
    return rec;
  }
  function camNotify(c, ahead, key) {
    var where = ahead > 15 ? fmtD(ahead) + ' ahead' : 'in the zone now';
    if (c.src === 'private') return notify(key, 'cam', '📍 Your private camera sighting: ' + c.road + ' · ' + where, 'Your saved camera sighting ' + (ahead > 15 ? 'in ' + spokenD(ahead) : 'here') + '.');
    if (c.src && c.src.indexOf('tmr-') === 0) { var k = tmrInfo(c); return notify(key, 'cam', k.e + ' ' + k.label + ': ' + c.road + (c.suburb ? ', ' + c.suburb : '') + ' · ' + where + ' (TMR · CC BY 4.0)', k.speech + (ahead > 15 ? ' in ' + spokenD(ahead) : ' here') + (c.road ? ', ' + c.road : '') + '. Check your speed.'); }
    return notify(key, 'cam', '📷 Speed camera zone: ' + c.road + (c.suburb ? ', ' + c.suburb : '') + ' · ' + where + ' — approved candidate zone, not a live deployment (QPS · CC BY 4.0)',
      'Speed camera zone ' + (ahead > 15 ? 'in ' + spokenD(ahead) : 'here') + (c.road ? ', ' + c.road : '') + '. Check your speed.');
  }
  function nextStep(n) {
    var r = n.route;
    for (var i = 0; i < r.steps.length; i++) { var s = r.steps[i]; if (s.type === 'depart' && i === 0 && n.along > 30) continue; if (s.along > n.along + 8 || s.type === 'arrive') return s; }
    return null;
  }
  function navAlerts() {
    var n = st.nav; if (!n.on || !st.loc.fix) return;
    var r = n.route;
    if (n.arrived) { notify('arrive:' + n.id, 'turn', '🏁 You have arrived at your destination.', 'You have arrived at your destination.'); return; }
    var nx = nextStep(n);
    if (nx && nx.type !== 'depart' && nx.type !== 'arrive') {
      var i = r.steps.indexOf(nx), d = nx.along - n.along, far = r.kind === 'road' ? 500 : 150, near = r.kind === 'road' ? 90 : 35;
      if (d <= near) notify('turn:' + n.id + ':' + i + ':n', 'turn', stepArrow(nx) + ' ' + stepText(nx), stepText(nx));
      else if (d <= far && d > near + 20) notify('turn:' + n.id + ':' + i + ':f', 'turn', stepArrow(nx) + ' In ' + fmtD(d) + ': ' + stepText(nx), 'In ' + spokenD(d) + ', ' + stepText(nx));
    }
    if (st.alert) camNotify(st.alert.c, st.alert.ahead, 'cam:' + n.id + ':' + Math.round(st.alert.c.along));
    var win = r.kind === 'road' ? 800 : 250;
    (n.hz || []).forEach(function (h, k) {
      var a = h.along - n.along;
      if (h.done || a > win || a < -60) return;
      h.done = true; notify('hz:' + n.id + ':' + (h.key || k) + ':' + h.kind, h.kind, h.text + (a > 30 ? ' (' + fmtD(a) + ' ahead)' : ''), h.speech);
    });
  }
  function featCoords(f) { var cs = []; (function walk(x) { if (typeof x[0] === 'number') cs.push(x); else x.forEach(walk); })(f.geometry.coordinates); return cs; }
  /* hazards along the active route: Avoid zones close to it (a route never crosses one), tagged 4WD / unsealed / hard
     sections, protected-area entry (amber tenure) and severe forecast weather */
  function buildHazards(r) {
    var hz = [];
    var A = (window.__navState || {}).avoidData;
    if (A && A.features) {
      prep(r); var pad = 0.006, bb = [r.bb[0] - pad, r.bb[1] - pad, r.bb[2] + pad, r.bb[3] + pad];
      A.features.forEach(function (f) {
        if (!f.geometry) return;
        var cs = featCoords(f); if (!f._bb) f._bb = bbox(cs); if (!bbHit(f._bb, bb)) return;
        var step = Math.max(1, Math.floor(cs.length / 120)), best = null;
        for (var i = 0; i < cs.length; i += step) { var p = project(r, cs[i]); if (p.d < 400 && (!best || p.d < best.d)) best = p; }
        if (!best) return;
        var pr = f.properties || {}, nm = pr.name || pr.NAME || pr.label || 'official Avoid zone';
        hz.push({ kind: 'hazard', along: Math.max(0, best.along - 250), text: '⛔ Avoid zone ' + Math.round(best.d) + ' m from the route: ' + nm + '. Stay on the route, do not enter.', speech: 'Caution. Avoid zone near the route. Do not enter.' });
      });
    }
    if (r.kind === 'road') evNear(r).forEach(function (x) { hz.push(evHz(x)); });
    var prevG = '', prevPark = false, unsealed = false;
    (r.steps || []).forEach(function (s) {
      if (r.kind === 'trail') {
        if (s.type !== 'trail') return;
        var g = s.grade || '', hard = /Difficult|Extreme|Hard/.test(g);
        if ((r.mode === '4wd' || r.mode === 'bike') && !unsealed) { unsealed = true; hz.push({ kind: 'surface', along: s.along || 0, text: '🚙 Unsealed track: ' + (s.name || 'track') + '. 4WD / high clearance, check track conditions.', speech: 'Unsealed track ahead. High clearance recommended.' }); }
        if (hard && g !== prevG) hz.push({ kind: 'surface', along: s.along || 0, text: '⚠️ ' + g + ' section: ' + (s.name || 'track') + (r.mode === '4wd' ? '. Low range, high clearance, walk it first if unsure.' : '. Take it slowly.'), speech: g + ' section ahead.' });
        prevG = g;
        if (s.park && !prevPark) hz.push({ kind: 'tenure', along: s.along || 0, text: '🟧 Entering protected land' + (typeof s.park === 'string' ? ': ' + s.park : '') + '. Observe and identify only, no specimen removal.', speech: 'Entering protected land. Observe and identify only.' });
        prevPark = !!s.park;
      } else if (/\b(track|fire trail|fire road|4wd|forestry road)\b/i.test(s.name || '')) {
        hz.push({ kind: 'surface', along: s.along || 0, text: '🚙 ' + s.name + ': mapped as a track, may be unsealed. Check clearance and conditions.', speech: 'Track ahead, may be unsealed.' });
      }
    });
    hz.sort(function (a, b) { return a.along - b.along; });
    st.nav.hz = hz;
  }
  function weatherHazards(r) {
    if (navigator.onLine === false) return;
    var id = st.nav.id, pts = [pointAt(r, r.len / 2), r.coords[r.coords.length - 1]];
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + pts.map(function (p) { return p[1].toFixed(3); }).join(',') + '&longitude=' + pts.map(function (p) { return p[0].toFixed(3); }).join(',') + '&current=weather_code,wind_gusts_10m,precipitation&timezone=Australia%2FBrisbane';
    fetch(url).then(function (x) { return x.ok ? x.json() : null; }).then(function (j) {
      if (!j || !st.nav.on || st.nav.id !== id) return;
      (Array.isArray(j) ? j : [j]).forEach(function (w, k) {
        var c = (w && w.current) || {}, code = c.weather_code, g = c.wind_gusts_10m;
        var what = code >= 95 ? 'Thunderstorm' : ([65, 67, 75, 82, 86].indexOf(code) >= 0 ? 'Heavy rain' : null);
        if (!what && g >= 60) what = 'Damaging wind gusts ' + Math.round(g) + ' km/h';
        if (!what) return;
        st.nav.hz.push({ kind: 'weather', along: k === 0 ? Math.max(0, r.len / 2 - 2000) : Math.max(0, r.len - 3000), text: '🌩️ ' + what + ' now ' + (k ? 'at your destination' : 'mid-route') + '. Open-Meteo model (CC BY 4.0), not an official BoM warning: drive to conditions.', speech: what + ' along your route. Drive to conditions.' });
      });
      st.nav.hz.sort(function (a, b) { return a.along - b.along; }); publish();
    }).catch(function () {});
  }
  function followCam(c, first) {
    var m = map(), f = st.loc.fix, z = m.getZoom();
    if (DV.view === '3d' && f && f.heading != null && f.speed > 1.5) m.easeTo({ center: c, bearing: f.heading, pitch: 55, zoom: first ? Math.max(z, 16) : z, duration: 800 });
    else if (DV.view === '2d' && (Math.abs(m.getBearing()) > 0.5 || m.getPitch() > 0.5)) m.easeTo({ center: c, bearing: 0, pitch: 0, zoom: first ? Math.max(z, 15) : z, duration: 600 });
    else m.easeTo({ center: c, zoom: first ? Math.max(z, 15) : z, duration: first ? 700 : 500 });
  }
  function setView(v) {
    if (v !== '2d' && v !== '3d') return;
    DV.view = v; lsSet(VIEW_KEY, v);
    var m = map();
    if (st.nav.on) navTick();
    else if (st.loc.follow && st.loc.fix) followCam(st.loc.fix.c, false);
    else if (v === '2d' && m) m.easeTo({ bearing: 0, pitch: 0, duration: 400 });
    renderAlertBtns(); publish();
  }
  function keepAwake(on) {
    AW.want = !!on;
    try { if (window.OAOAndroid && window.OAOAndroid.keepScreenOn) { window.OAOAndroid.keepScreenOn(!!on); AW.native = !!on; } } catch (_) {}
    if (on) {
      if (!AW.lock && navigator.wakeLock && document.visibilityState === 'visible') {
        try { navigator.wakeLock.request('screen').then(function (l) {
          if (!AW.want) { l.release(); return; }
          AW.lock = l; st.wake = l;
          if (l.addEventListener) l.addEventListener('release', function () { if (AW.lock === l) { AW.lock = null; st.wake = null; } publish(); });
          publish();
        }).catch(function () {}); } catch (_) {}
      }
    } else { try { if (AW.lock) AW.lock.release(); } catch (_) {} AW.lock = null; st.wake = null; }
    publish();
  }
  function renderSpeed(el) {
    if (!el) return;
    var f = st.loc.fix, v = f && f.speed != null && isFinite(f.speed) ? Math.round(f.speed * 3.6) : null;
    el.innerHTML = '<b>' + (v == null ? '—' : v) + '</b><small>km/h</small>';
    el.setAttribute('aria-label', v == null ? 'Speed: waiting for GPS' : 'Speed ' + v + ' kilometres per hour (GPS)');
  }
  function renderAlertBtns() {
    var A = ALERT_MODES[AL.mode];
    document.querySelectorAll('[data-alerts-toggle]').forEach(function (b) { b.textContent = A.icon + ' ' + A.label; b.title = A.title; b.dataset.mode = AL.mode; b.setAttribute('aria-label', A.title); });
    document.querySelectorAll('[data-alerts-set]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.alertsSet === AL.mode)); });
    document.querySelectorAll('[data-view-toggle]').forEach(function (b) { b.textContent = DV.view === '3d' ? '🧭 3D' : '🗺️ 2D'; b.title = DV.view === '3d' ? 'Heading-up 3D driving view. Tap for 2D north-up.' : '2D north-up view. Tap for heading-up 3D driving view.'; b.dataset.view = DV.view; });
  }
  function cycleAlerts() { setAlertMode(ALERT_MODES[AL.mode].next); }
  function setAlertMode(m) {
    if (!ALERT_MODES[m]) return;
    AL.mode = m; lsSet(ALERT_KEY, m);
    if (m !== 'on') hush();
    if (m === 'off') { hideAlertBar(); if (freeBanner) freeBanner.hidden = true; }
    renderAlertBtns(); renderHud(); if (m !== 'off') freeCamCheck();
    toast(ALERT_MODES[m].title.split('.')[0] + '.', 'info', 'navgo-alerts');
    publish();
  }
  function renderDrive() {
    if (!drivePanel) return;
    var show = !!st.loc.drive && !st.nav.on && st.loc.watchId != null;
    drivePanel.hidden = !show; document.body.classList.toggle('nav-driving', show);
    if (!show) return;
    renderSpeed(drivePanel.querySelector('.ngh-spd'));
    drivePanel.querySelector('#nav-go-drive-recentre').hidden = !!st.loc.follow;
    var ft = $('nav-footer'); drivePanel.style.bottom = Math.round((ft ? ft.getBoundingClientRect().height : 44) + 12) + 'px';
  }
  function endDrive() {
    st.loc.drive = false; st.loc.follow = false; keepAwake(false); hush(); hideAlertBar();
    if (freeBanner) freeBanner.hidden = true;
    var m = map(); if (m) m.easeTo({ pitch: 0, bearing: 0, duration: 400 });
    setLocState(st.loc.fix ? 'located' : st.loc.state); renderDrive();
  }
  function initAlertsUi() {
    alertBar = document.createElement('div'); alertBar.id = 'nav-go-alertbar'; alertBar.className = 'ngh-alertbar'; alertBar.setAttribute('role', 'status'); alertBar.setAttribute('aria-live', 'assertive'); alertBar.hidden = true;
    alertBar.addEventListener('click', hideAlertBar);
    document.body.appendChild(alertBar);
    drivePanel = document.createElement('div'); drivePanel.id = 'nav-go-drive'; drivePanel.setAttribute('aria-label', 'Driving'); drivePanel.hidden = true;
    drivePanel.innerHTML = '<span class="ngh-spd" aria-label="Current speed"><b>—</b><small>km/h</small></span>' +
      '<button type="button" class="ngh-btn ngh-alerts" data-alerts-toggle="1"></button>' +
      '<button type="button" class="ngh-btn ngh-view" data-view-toggle="1"></button>' +
      '<button type="button" class="ngh-btn" id="nav-go-drive-recentre" hidden>◎ Recentre</button>' +
      '<button type="button" class="ngh-btn ngh-stop" id="nav-go-drive-end" title="Stop following my location">✕</button>';
    document.body.appendChild(drivePanel);
    drivePanel.querySelector('#nav-go-drive-recentre').addEventListener('click', recentre);
    drivePanel.querySelector('#nav-go-drive-end').addEventListener('click', endDrive);
    var ls = $('nav-loc-search'), sec = ls && ls.closest('.nav-sec');
    if (sec && !$('nav-alerts-sec')) {
      var d = document.createElement('div'); d.className = 'nav-sec'; d.id = 'nav-alerts-sec';
      d.innerHTML = '<h2>Driving Alerts &amp; Notifications</h2>' +
        '<div class="nav-alerts-seg" role="group" aria-label="Driving alerts"><button type="button" data-alerts-set="on">🔔 On</button><button type="button" data-alerts-set="silent">🔕 Silent</button><button type="button" data-alerts-set="off">🚫 Off</button></div>' +
        '<p class="nav-small">On = banner + spoken voice + chime · Silent = banner only · Off = no alerts. Also one tap on the 🔔 button while driving. Saved on this phone.</p>' +
        '<p class="nav-small">Alerts: turn callouts, QPS approved mobile speed camera &amp; camera-trailer <b>candidate zones</b> (QLD Open Data, CC BY 4.0; never live deployments) and your private sightings, Avoid zones near the route, tagged 4WD / unsealed / hard track sections, protected-land entry and severe forecast weather (Open-Meteo, CC BY 4.0, not BoM warnings). ' +
        'TMR fixed, red-light, combined and point-to-point camera sites (191, qld.gov.au table, CC BY 4.0) alert too: TMR lists them by road and suburb only, so each pin is geocoded and labelled exact-intersection or approximate. QLDTraffic live events (CC BY 4.0) alert on approach. Voice uses the phone\'s own speech engine; nothing is uploaded.</p>';
      sec.parentNode.insertBefore(d, sec.nextSibling);
    }
    document.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-alerts-toggle],[data-alerts-set],[data-view-toggle]'); if (!t) return;
      if (t.dataset.alertsToggle) cycleAlerts();
      else if (t.dataset.alertsSet) setAlertMode(t.dataset.alertsSet);
      else if (t.dataset.viewToggle) setView(DV.view === '3d' ? '2d' : '3d');
    });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && AW.want && !AW.lock) keepAwake(true); });
    try { if (window.speechSynthesis && window.speechSynthesis.getVoices) window.speechSynthesis.getVoices(); } catch (_) {}
    renderAlertBtns();
  }

  /* ---------- public test / integration hooks ---------- */
  function publish() {
    var n = st.nav;
    window.__navGo = {
      sheet: !!(sheet && !sheet.hidden), dest: st.dest, travel: st.travel, computing: st.computing, more: !!st.more, msg: st.msg, sel: st.sel, probes: st.probes || 0, rl: RL, camErr: !!st.camErr, userTravel: !!st.userTravel, cand: { tried: st.candTried || 0, kept: st.candKept || 0, repaired: st.candRepaired || 0, despurred: st.candDespurred || 0, dropped: st.candDropped || null },
      routes: st.routes.map(function (r) { var sc = r.score; return { label: r.label, kind: r.kind, km: Math.round(r.m) / 1000, min: Math.round(r.s / 60), vertices: r.coords.length, blocked: r.blocked || null, cams: r.cams || 0,
        badge: r.badge || null, hits: sc ? sc.hits : null, tolls: sc ? sc.tolls.map(function (t) { return t.name; }) : [], by: sc ? { mobile: sc.mobile, fixed: sc.fixed, p2p: sc.p2p, red: sc.red } : null, events: sc ? sc.events.length : 0, provider: r.provider || (r.kind === 'road' ? 'osrm' : 'device'), detour: !!r.detour, traffic: r.traffic || 0, turnBack: !!r.turnBack, note: r.note || '', retraceM: r.kind === 'road' ? retraceInfo(r).m : null, uturns: r.kind === 'road' ? retraceInfo(r).ut : null, street: !!r.street, roadEdge: r.roadEdge || null,
        camUnchecked: !!(sc && sc.camUnchecked), offTrackM: Math.round(r.offTrackM || 0), softKm: r.softKm || 0, softNames: r.softNames || [], snapNote: r.snapNote || '', snapA: r.snapA == null ? null : Math.round(r.snapA), snapB: r.snapB == null ? null : Math.round(r.snapB), publicRoad: (r.publicRoadAvoid || []).length, isRef: !!r.isRef }; }),
      avoid: window.gfNavLive ? window.gfNavLive.avoid() : null, ranked: st.lastRanked || null,
      loc: { state: st.loc.state, follow: st.loc.follow, fix: st.loc.fix ? { c: st.loc.fix.c, acc: st.loc.fix.acc, heading: st.loc.fix.heading } : null, outside: st.loc.outside, watching: st.loc.watchId != null },
      nav: n.on ? { on: true, reroutes: n.reroutes || 0, lastWhy: n.lastWhy || null, rerouting: n.rerouting || null, provider: n.route.provider || 'osrm', badge: n.route.badge || null, follow: n.follow, remM: Math.round(n.remM), remS: Math.round(n.remS), along: Math.round(n.along || 0), arrived: n.arrived, step: hud ? hud.querySelector('.ngh-road').textContent : '' } : { on: false },
      alert: st.alert ? { road: st.alert.c.road, src: st.alert.c.src, ahead: Math.round(st.alert.ahead) } : null,
      routeCams: st.routeCams.map(function (c) { return { road: c.road, src: c.src, along: Math.round(c.along), off: c.off }; }),
      alerts: { mode: AL.mode, count: AL.log.length, last: AL.log.slice(-8).map(function (a) { return { kind: a.kind, text: a.text, chimed: a.chimed, spoken: a.spoken, mode: a.mode }; }), suppressed: AL.suppressed, banner: !!(alertBar && !alertBar.hidden) },
      view: DV.view, speedKmh: st.loc.fix && st.loc.fix.speed != null ? Math.round(st.loc.fix.speed * 3.6) : null, drive: !!st.loc.drive,
      awake: { want: !!AW.want, lock: !!AW.lock, native: !!AW.native },
      hazards: n.on ? (n.hz || []).map(function (h) { return { kind: h.kind, along: Math.round(h.along), text: h.text, done: !!h.done }; }) : [],
      camera: (function () { var m = map(); return m ? { bearing: Math.round(m.getBearing()), pitch: Math.round(m.getPitch()) } : null; })()
    };
  }
  window.gfNavGo = {
    routeGeo: function () { return st.routes.map(function (r) { return r.coords; }); },
    VERSION: V, locate: locate, recentre: recentre,
    showLinkedPin: function () {
      if (st.nav.on) stopNav();
      if (st.loc.drive) endDrive();
      st.loc.follow = false;
      if (st.dest) closeSheet();
    }, longPressAt: longPressAt, openDest: openDest, close: closeSheet, directions: directions,
    setTravel: function (t) { if (TRAVEL[t]) { st.travel = t; renderSheet(); } }, select: select, start: startNav, stop: stopNav, setStart: setStart, ensureCams: ensureCams,
    planBetween: function (a, b, label) { setStart(a, 'Route start ' + a[1].toFixed(5) + ', ' + a[0].toFixed(5)); openDest(b, label || null); directions(); },
    routeTo: function (c, label) { openDest(c, label || null); directions(); },
    info: function () { publish(); return window.__navGo; },
    /* automated checks feed positions here (same path as a real GPS fix) */
    simulateFix: function (lon, lat, acc, heading, speed) { onFix({ coords: { longitude: lon, latitude: lat, accuracy: acc == null ? 8 : acc, heading: heading == null ? null : heading, speed: speed == null ? null : speed }, timestamp: Date.now() }); },
    routeCoords: function () { var r = st.nav.on ? st.nav.route : st.routes[st.sel]; return r ? r.coords : null; }, CAM_NOTICE: CAM_NOTICE,
    scoreRoute: scoreRoute, driveRoutes: driveRoutes, onAvoidChange: onAvoidChange,
    setAlertMode: setAlertMode, alertMode: function () { return AL.mode; }, cycleAlerts: cycleAlerts, setView: setView, notify: notify, keepAwake: keepAwake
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
    placeFab(); setTimeout(placeFab, 300); m.once('load', placeFab); var fabRaf = 0; addEventListener('resize', function () { if (fabRaf) return; fabRaf = requestAnimationFrame(function () { fabRaf = 0; placeFab(); }); }); addEventListener('gf-offline-change', placeFab);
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
    initAlertsUi();
    document.addEventListener('oao-avoid-change', onAvoidChange);
    document.addEventListener('oao-live-events', onLiveEvents);
    document.addEventListener('oao-tt-change', function () { if (st.dest && st.travel === 'drive' && st.routes.length && !st.nav.on) directions(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
