/* Outdoor Adventure Oz — Private first-party speed camera sighting log (v=20261227b).
   STRICTLY ZERO-NETWORK: sightings live only in this phone's localStorage. This file makes no network request of any
   kind (no requests, beacons, sockets or remote URLs). Export / Import is a local JSON file the user saves
   or picks. Loaded by nav.html ONLY (never by index.html, log.html or weather.html). */
(function () {
  'use strict';

  var V = '20261227b';
  var KEY = 'gf-nav-private-sightings-v1', SHOW_KEY = 'gf-nav-private-sightings-show';
  var TYPES = ['Mobile Van', 'Camera Trailer', 'Handheld Radar', 'Other'];
  var PRIVATE_NOTE = 'Private on-device sightings — stored on this phone only, never uploaded.';
  var SRC = 'ov-private-sight', LYR = 'lyr-private-sight';
  var E = window.gfEngine, R = window.gfRules;
  var esc = (R && R.esc) || function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  function $(id) { return document.getElementById(id); }
  function toast(msg, kind) { if (E && E.toast) E.toast(msg, { kind: kind || 'info', id: 'sight' }); }

  /* ---- storage (localStorage only) ---- */
  function load() {
    try {
      var a = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(a) ? a.filter(valid) : [];
    } catch (_) { return []; }
  }
  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; }
    catch (_) { toast('Could not save on this phone (storage full or blocked).', 'error'); return false; }
  }
  /* 20261227b M7: strict import validation. Coordinates must be real numbers (blank, missing or text never becomes 0,0),
     the time must be a real date, and a 0,0 "null island" point is rejected. */
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return +v;
    return NaN;
  }
  function valid(s) {
    if (!s || typeof s !== 'object') return false;
    var la = num(s.lat), lo = num(s.lng);
    if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return false;
    if (Math.abs(la) < 1e-6 && Math.abs(lo) < 1e-6) return false;
    return typeof s.t === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s.t) && isFinite(Date.parse(s.t));
  }
  /* same place (about 1 m), same minute and same type = same sighting, even when a file has no ids */
  function sameKey(s) { return (+s.lat).toFixed(5) + ',' + (+s.lng).toFixed(5) + ',' + String(s.t).slice(0, 16) + ',' + (TYPES.indexOf(s.type) >= 0 ? s.type : 'Other'); }
  function uid() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function clean(s) {
    return {
      id: String(s.id || uid()).slice(0, 40),
      t: String(s.t),
      lat: Math.round(+s.lat * 1e6) / 1e6,
      lng: Math.round(+s.lng * 1e6) / 1e6,
      label: String(s.label || '').slice(0, 120),
      type: TYPES.indexOf(s.type) >= 0 ? s.type : 'Other',
      note: String(s.note || '').slice(0, 500),
      src: s.src === 'gps' ? 'gps' : 'map'
    };
  }

  /* ---- AEST (Australia/Brisbane, UTC+10, no daylight saving) ---- */
  function fmtAEST(iso) {
    var d = new Date(iso);
    if (!isFinite(d)) return iso;
    try {
      return d.toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + ' AEST';
    } catch (_) { return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; }
  }
  function toLocalInput(iso) { // datetime-local value in AEST
    var d = new Date(Date.parse(iso) + 10 * 36e5);
    return d.toISOString().slice(0, 16);
  }
  function fromLocalInput(v) { // AEST wall time -> ISO UTC (20261227b L5: blank or partial input = now, never 1 Jan 2000)
    if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v).slice(0, 16))) return new Date().toISOString();
    var t = Date.parse(String(v).slice(0, 16) + ':00Z');
    return isFinite(t) ? new Date(t - 10 * 36e5).toISOString() : new Date().toISOString();
  }

  /* ---- map layer ---- */
  function getMap() { return window.navMap; }
  var mapReady = false;
  function toGeo(list) {
    return { type: 'FeatureCollection', features: list.map(function (s) {
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [s.lng, s.lat] }, properties: { id: s.id, t: s.t, label: s.label, type: s.type, note: s.note } };
    }) };
  }
  function layerOn() { var c = $('nav-sight-chk'); return !c || c.checked; }
  function syncMap() {
    var map = getMap();
    if (!map || !mapReady) return;
    var gj = toGeo(load());
    var src = map.getSource(SRC);
    if (src) src.setData(gj);
    else {
      map.addSource(SRC, { type: 'geojson', data: gj });
      map.addLayer({
        id: LYR, type: 'circle', source: SRC,
        layout: { visibility: layerOn() ? 'visible' : 'none' },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 6, 14, 9],
          'circle-color': '#c026d3', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff'
        }
      });
      map.addLayer({
        id: LYR + '-ring', type: 'circle', source: SRC,
        layout: { visibility: layerOn() ? 'visible' : 'none' },
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 9, 14, 12.5], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#701a75' }
      });
    }
    [LYR, LYR + '-ring'].forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', layerOn() ? 'visible' : 'none'); });
  }

  /* ---- UI ---- */
  var editing = null; // {id?, lat, lng, src}
  function status(msg) { var el = $('nav-sight-status'); if (el) el.textContent = msg; }
  function renderList() {
    var list = load().sort(function (a, b) { return b.t < a.t ? -1 : 1; });
    var el = $('nav-sight-list');
    if (!el) return;
    status(list.length ? list.length + ' private sighting' + (list.length === 1 ? '' : 's') + ' on this phone.' : 'No sightings logged yet.');
    el.innerHTML = list.map(function (s) {
      return '<div class="nav-sight-item" data-id="' + esc(s.id) + '">' +
        '<b>' + esc(s.type) + '</b> · ' + esc(fmtAEST(s.t)) + '<br>' +
        (s.label ? esc(s.label) + '<br>' : '') +
        (s.note ? '<span class="nav-small">' + esc(s.note) + '</span><br>' : '') +
        '<span class="nav-small">' + s.lat.toFixed(5) + ', ' + s.lng.toFixed(5) + ' · ' + (s.src === 'gps' ? 'GPS' : 'map tap') + '</span>' +
        '<div class="nav-row">' +
          '<button type="button" class="nav-btn" data-act="show">Show</button>' +
          '<button type="button" class="nav-btn" data-act="edit">Edit</button>' +
          '<button type="button" class="nav-btn" data-act="del">Delete</button>' +
        '</div></div>';
    }).join('');
  }
  function openForm(rec) {
    editing = rec;
    var slot = $('nav-sight-form-slot');
    if (!slot) return;
    var t = rec.t || new Date().toISOString();
    slot.innerHTML = '<form class="nav-sight-form" id="nav-sight-form">' +
      '<b>' + (rec.id ? 'Edit sighting' : 'New sighting') + '</b>' +
      '<span class="nav-small">' + rec.lat.toFixed(5) + ', ' + rec.lng.toFixed(5) + ' (' + (rec.src === 'gps' ? 'GPS' : 'map tap') + ')</span>' +
      '<label>Time (AEST)<input type="datetime-local" id="nav-sight-time" value="' + esc(toLocalInput(t)) + '" required></label>' +
      '<label>Road / location<input type="text" id="nav-sight-label" maxlength="120" placeholder="e.g. Nambour Connection Rd, Woombye" value="' + esc(rec.label || '') + '"></label>' +
      '<label>Type<select id="nav-sight-type">' + TYPES.map(function (x) { return '<option' + (x === (rec.type || 'Mobile Van') ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></label>' +
      '<label>Note (optional)<textarea id="nav-sight-note" maxlength="500">' + esc(rec.note || '') + '</textarea></label>' +
      '<div class="nav-row"><button type="submit" class="nav-btn" id="nav-sight-save">Save</button><button type="button" class="nav-btn" id="nav-sight-cancel">Cancel</button></div>' +
      '<span class="nav-small">' + esc(PRIVATE_NOTE) + '</span>' +
      '</form>';
    $('nav-sight-form').addEventListener('submit', function (ev) { ev.preventDefault(); saveForm(); });
    $('nav-sight-cancel').addEventListener('click', closeForm);
    try { slot.scrollIntoView({ block: 'nearest' }); } catch (_) {}
  }
  function closeForm() { editing = null; var slot = $('nav-sight-form-slot'); if (slot) slot.innerHTML = ''; }
  function saveForm() {
    if (!editing) return;
    var rec = clean({
      id: editing.id, lat: editing.lat, lng: editing.lng, src: editing.src,
      t: fromLocalInput($('nav-sight-time').value),
      label: $('nav-sight-label').value.trim(), type: $('nav-sight-type').value, note: $('nav-sight-note').value.trim()
    });
    var list = load(), i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === rec.id) i = k;
    if (i >= 0) list[i] = rec; else list.push(rec);
    if (save(list)) { closeForm(); renderList(); syncMap(); toast('Sighting saved on this phone only.'); }
  }
  function del(id) {
    var list = load().filter(function (s) { return s.id !== id; });
    if (save(list)) { renderList(); syncMap(); closePopup(); toast('Sighting deleted from this phone.'); }
  }
  function edit(id) {
    var s = load().filter(function (x) { return x.id === id; })[0];
    if (s) { openDrawer(); openForm(s); closePopup(); }
  }
  function show(id) {
    var s = load().filter(function (x) { return x.id === id; })[0], map = getMap();
    if (s && map) map.flyTo({ center: [s.lng, s.lat], zoom: Math.max(map.getZoom(), 15), duration: 500 });
  }
  function openDrawer() {
    var d = $('nav-drawer'), b = $('nav-toggle-drawer');
    if (d && d.classList.contains('collapsed') && b) b.click();
  }

  /* ---- add at GPS (single-shot fix, no polling) ---- */
  function logAtGps() {
    if (!navigator.geolocation) { toast('GPS is not available on this device. Use “Tap map to log”.', 'error'); return; }
    status('Getting a single GPS fix…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      openForm({ lat: pos.coords.latitude, lng: pos.coords.longitude, src: 'gps', t: new Date().toISOString() });
      status('GPS fix ±' + Math.round(pos.coords.accuracy || 0) + ' m. Fill in the details and Save.');
    }, function (err) {
      status('');
      toast(E && E.gpsErrorMessage ? E.gpsErrorMessage(err) : 'Could not get a GPS fix. Use “Tap map to log”.', 'error');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }

  /* ---- add by tapping the map ---- */
  var tapNote = null, tapHandler = null;
  function endTap() {
    var map = getMap(), st = window.__navState;
    if (map && tapHandler) map.off('click', tapHandler);
    tapHandler = null;
    if (st && st.tapStage === 'sighting') st.tapStage = null;
    if (tapNote && tapNote.parentNode) tapNote.parentNode.removeChild(tapNote);
    tapNote = null;
  }
  function startTap() {
    var map = getMap(), st = window.__navState;
    if (!map) return;
    endTap();
    if (st) st.tapStage = 'sighting'; // route planner + POI popups stand aside while picking
    var d = $('nav-drawer'), b = $('nav-toggle-drawer');
    if (window.innerWidth <= 640 && d && !d.classList.contains('collapsed') && b) b.click();
    tapNote = document.createElement('div');
    tapNote.className = 'nav-sight-tapnote';
    tapNote.id = 'nav-sight-tapnote';
    tapNote.innerHTML = '<span>Tap the map where you saw the camera</span><button type="button" id="nav-sight-tapcancel">Cancel</button>';
    document.body.appendChild(tapNote);
    $('nav-sight-tapcancel').addEventListener('click', endTap);
    tapHandler = function (e) {
      var ll = e.lngLat;
      endTap();
      openDrawer();
      openForm({ lat: ll.lat, lng: ll.lng, src: 'map', t: new Date().toISOString() });
    };
    map.on('click', tapHandler);
  }

  /* ---- export / import (local file only) ---- */
  function exportJson() {
    var list = load();
    var doc = { schema: 'geofossick.private_sightings/1', app: 'Outdoor Adventure Oz', exported: new Date().toISOString(), note: PRIVATE_NOTE, sightings: list };
    var blob = new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'oao-private-camera-sightings-' + new Date(Date.now() + 10 * 36e5).toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.parentNode && a.parentNode.removeChild(a); }, 1000);
    window.__navSightLastExport = doc;
    status('Exported ' + list.length + ' sighting' + (list.length === 1 ? '' : 's') + ' to a JSON file on this phone.');
  }
  function importText(txt) {
    var doc;
    try { doc = JSON.parse(txt); } catch (_) { toast('That file is not valid JSON.', 'error'); return 0; }
    var arr = Array.isArray(doc) ? doc : (doc && Array.isArray(doc.sightings) ? doc.sightings : null);
    if (!arr) { toast('No sightings found in that file.', 'error'); return 0; }
    var list = load(), ids = {}, keys = {}, added = 0, bad = 0;
    list.forEach(function (s) { ids[s.id] = true; keys[sameKey(s)] = true; });
    arr.forEach(function (s) {
      if (!valid(s)) { bad++; return; }
      var c = clean(s), k = sameKey(c);
      if ((s.id && ids[c.id]) || keys[k]) return;
      if (ids[c.id]) c.id = uid();
      ids[c.id] = true; keys[k] = true; list.push(c); added++;
    });
    if (save(list)) {
      renderList(); syncMap();
      var msg = 'Imported ' + added + ' new sighting' + (added === 1 ? '' : 's') + ' (' + (arr.length - added - bad) + ' duplicate' + ((arr.length - added - bad) === 1 ? '' : 's') + ' skipped, ' + bad + ' invalid rejected).';
      status(msg);
      // the shared toast id replaces any earlier error toast (e.g. "No sightings found") so a stale error never lingers
      toast(msg, added ? 'ok' : (bad ? 'warn' : 'info'));
    }
    return added;
  }
  function importFile(f) {
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () { importText(String(rd.result || '')); };
    rd.readAsText(f);
  }

  /* ---- popup (opened by nav.js unified tap / press-and-hold inspect) ---- */
  function closePopup() { document.querySelectorAll('.maplibregl-popup .nav-sight-pop').forEach(function (el) { var p = el.closest('.maplibregl-popup'); if (p) p.remove(); }); }
  function popupHtml(p, ll) {
    return '<div class="nav-sight-pop" data-id="' + esc(p.id) + '"><b>My sighting: ' + esc(p.type) + '</b>' +
      '<div class="nav-small">' + esc(fmtAEST(p.t)) + '</div>' +
      (p.label ? '<div>' + esc(p.label) + '</div>' : '') + (p.note ? '<div class="nav-small">' + esc(p.note) + '</div>' : '') +
      '<div class="nav-sight-private">' + esc(PRIVATE_NOTE) + '</div>' +
      '<div class="nav-row"><button type="button" class="nav-btn" data-sight-act="edit" data-id="' + esc(p.id) + '">Edit</button>' +
      '<button type="button" class="nav-btn" data-sight-act="del" data-id="' + esc(p.id) + '">Delete</button></div>' +
      '<div class="nav-small">' + Number(ll.lat).toFixed(5) + ', ' + Number(ll.lng).toFixed(5) + '</div></div>';
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-sight-act]');
    if (!b) return;
    if (b.dataset.sightAct === 'edit') edit(b.dataset.id);
    else if (b.dataset.sightAct === 'del' && confirm('Delete this private sighting from this phone?')) del(b.dataset.id);
  });

  function init() {
    var list = $('nav-sight-list');
    if (!list) return;
    list.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-act]'); if (!b) return;
      var id = b.closest('.nav-sight-item').dataset.id;
      if (b.dataset.act === 'del') { if (confirm('Delete this private sighting from this phone?')) del(id); }
      else if (b.dataset.act === 'edit') openForm(load().filter(function (x) { return x.id === id; })[0]);
      else show(id);
    });
    $('nav-sight-gps').addEventListener('click', logAtGps);
    $('nav-sight-tap').addEventListener('click', startTap);
    $('nav-sight-export').addEventListener('click', exportJson);
    $('nav-sight-import').addEventListener('click', function () { $('nav-sight-file').click(); });
    $('nav-sight-file').addEventListener('change', function (ev) { importFile(ev.target.files && ev.target.files[0]); ev.target.value = ''; });
    /* 20261227b L3: remember the "Show my private sightings" choice on this phone */
    var chk = $('nav-sight-chk');
    try { var pref = localStorage.getItem(SHOW_KEY); if (pref === '0') chk.checked = false; else if (pref === '1') chk.checked = true; } catch (_) {}
    chk.addEventListener('change', function () { try { localStorage.setItem(SHOW_KEY, chk.checked ? '1' : '0'); } catch (_) {} syncMap(); });
    renderList();
    var map = getMap();
    if (map) {
      if (map.loaded() || window.__navReady) { mapReady = true; syncMap(); }
      map.on('load', function () { mapReady = true; syncMap(); });
    }
  }

  window.gfNavSight = {
    VERSION: V, KEY: KEY, TYPES: TYPES, PRIVATE_NOTE: PRIVATE_NOTE,
    list: load, valid: valid, fromLocalInput: fromLocalInput, popupHtml: popupHtml, importText: importText, exportJson: exportJson,
    startTap: startTap, endTap: endTap, logAtGps: logAtGps, syncMap: syncMap, fmtAEST: fmtAEST,
    add: function (s) { var l = load(); var c = clean(s); l.push(c); save(l); renderList(); syncMap(); return c; },
    remove: del
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
