/* GeoFossick GPX / KML import (v=20270102a).
   20270102a: imports tracks and waypoints from a GPX or KML file the user picks on this device. The file is read with
   FileReader and converted with togeojson (BSD-2-Clause, vendored in vendor/togeojson). This file makes no network
   request of any kind. Used by Outdoor Adventure Oz (nav.html: draws the tracks and waypoints on the map) and the
   Find Log (log.html: waypoints become finds, tracks are kept as trip tracks in this browser). */
(function (G) {
  'use strict';
  var V = '20270102a', LIB = 'vendor/togeojson/togeojson.umd.js?v=' + V, MAX_BYTES = 25 * 1048576, MAX_PTS = 200000;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function lib() {
    if (G.toGeoJSON) return Promise.resolve(G.toGeoJSON);
    return new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = LIB;
      s.onload = function () { G.toGeoJSON ? res(G.toGeoJSON) : rej(new Error('GPX reader did not load')); };
      s.onerror = function () { rej(new Error('GPX reader is not saved on this phone yet; open once online')); };
      document.head.appendChild(s);
    });
  }
  function readFile(f) {
    return new Promise(function (res, rej) {
      if (!f) return rej(new Error('No file chosen'));
      if (/\.kmz$/i.test(f.name)) return rej(new Error('KMZ (zipped KML) is not supported yet: unzip it and import the .kml inside'));
      if (f.size > MAX_BYTES) return rej(new Error('File is larger than 25 MB'));
      var r = new FileReader(); r.onload = function () { res(String(r.result || '')); }; r.onerror = function () { rej(r.error || new Error('Could not read the file')); }; r.readAsText(f);
    });
  }
  function hav(a, b) { var R = 6371.0088, t = Math.PI / 180, dl = (b[1] - a[1]) * t, dn = (b[0] - a[0]) * t, x = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dn / 2) * Math.sin(dn / 2); return 2 * R * Math.asin(Math.min(1, Math.sqrt(x))); }
  function okPt(c) { return Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90 && !(c[0] === 0 && c[1] === 0); }
  function day(t) { var d = t ? new Date(t) : null; return d && !isNaN(d) ? d.toISOString().slice(0, 10) : ''; }
  /* Convert text -> { file, kind, tracks[], waypoints[], skipped, bbox, meta{source, licence, data_as_of} } */
  function parseText(text, name, lastModified) {
    return lib().then(function (tg) {
      var doc = new DOMParser().parseFromString(text, 'text/xml');
      if (doc.getElementsByTagName('parsererror').length) throw new Error('This is not a valid GPX or KML file');
      var root = (doc.documentElement.localName || doc.documentElement.nodeName || '').toLowerCase();
      var kind = root === 'gpx' ? 'gpx' : root === 'kml' ? 'kml' : null;
      if (!kind) throw new Error('This is not a GPX or KML file (root element <' + root + '>)');
      var fc = tg[kind](doc), tracks = [], wpts = [], skipped = 0, pts = 0, bb = [180, 90, -180, -90], times = [];
      function grow(c) { if (c[0] < bb[0]) bb[0] = c[0]; if (c[1] < bb[1]) bb[1] = c[1]; if (c[0] > bb[2]) bb[2] = c[0]; if (c[1] > bb[3]) bb[3] = c[1]; }
      (fc.features || []).forEach(function (f, i) {
        var g = f && f.geometry, p = (f && f.properties) || {}, nm = String(p.name || '').trim();
        if (!g) { skipped++; return; }
        if (g.type === 'Point') {
          if (!okPt(g.coordinates)) { skipped++; return; }
          grow(g.coordinates); pts++;
          var tm = p.time || p.timestamp || ''; if (tm) times.push(tm);
          wpts.push({ name: nm || 'Waypoint ' + (wpts.length + 1), lon: +g.coordinates[0], lat: +g.coordinates[1], ele: g.coordinates[2] != null && isFinite(g.coordinates[2]) ? +g.coordinates[2] : null, time: tm, desc: String(p.desc || p.description || p.cmt || '').replace(/<[^>]*>/g, ' ').trim().slice(0, 500) });
        } else if (g.type === 'LineString' || g.type === 'MultiLineString') {
          var lines = (g.type === 'LineString' ? [g.coordinates] : g.coordinates).map(function (l) { return (l || []).filter(okPt).map(function (c) { return [+c[0], +c[1]].concat(c[2] != null && isFinite(c[2]) ? [+c[2]] : []); }); }).filter(function (l) { return l.length > 1; });
          if (!lines.length) { skipped++; return; }
          var km = 0, n = 0; lines.forEach(function (l) { n += l.length; for (var k = 1; k < l.length; k++) km += hav(l[k - 1], l[k]); l.forEach(grow); });
          pts += n; if (pts > MAX_PTS) throw new Error('Too many points (over ' + MAX_PTS.toLocaleString('en-AU') + ')');
          var ts = (p.coordinateProperties && p.coordinateProperties.times) || p.coordTimes || [], flat = [].concat.apply([], ts.map(function (x) { return Array.isArray(x) ? x : [x]; })).filter(Boolean);
          if (flat.length) { times.push(flat[0]); times.push(flat[flat.length - 1]); } else if (p.time) times.push(p.time);
          tracks.push({ name: nm || 'Track ' + (tracks.length + 1), lines: lines, km: Math.round(km * 100) / 100, pts: n, start: flat[0] || p.time || '', end: flat.length ? flat[flat.length - 1] : '' });
        } else skipped++;
      });
      if (!tracks.length && !wpts.length) throw new Error('No tracks or waypoints found in this file');
      times.sort();
      var asof = day(times[times.length - 1]) || (lastModified ? day(lastModified) : '') || day(Date.now());
      return { file: name, kind: kind, tracks: tracks, waypoints: wpts, skipped: skipped, points: pts, bbox: bb,
        meta: { source: 'Your file: ' + name, licence: 'Your own data: stays on this device, not uploaded or shared', data_as_of: asof, data_as_of_basis: times.length ? 'latest time recorded in the file' : 'file date' } };
    });
  }
  function parseFile(f) { return readFile(f).then(function (t) { return parseText(t, f.name, f.lastModified); }); }
  function credit(m) { return '<div class="gf-imp-src">Source: ' + esc(m.source) + ' · Licence: ' + esc(m.licence) + ' · Data as of: ' + esc(m.data_as_of) + ' (' + esc(m.data_as_of_basis) + ') · Read with togeojson (BSD-2-Clause)</div>'; }
  G.gfImport = { parseFile: parseFile, parseText: parseText, credit: credit, esc: esc, km: hav, version: V };

  /* ---------- Outdoor Adventure Oz (nav.html): draw on the map ---------- */
  var NKEY = 'gf-nav-imports-v1', NAV_MAX = 5;
  function navLoad() { try { return JSON.parse(localStorage.getItem(NKEY) || '[]') || []; } catch (_) { return []; } }
  function navSave(list) { try { localStorage.setItem(NKEY, JSON.stringify(list)); return true; } catch (_) { return false; } }
  function navFC(list) {
    var fs = [];
    list.forEach(function (im, i) {
      if (im.hidden) return;
      im.tracks.forEach(function (t) { fs.push({ type: 'Feature', properties: { kind: 'track', name: t.name, imp: i }, geometry: { type: 'MultiLineString', coordinates: t.lines } }); });
      im.waypoints.forEach(function (w) { fs.push({ type: 'Feature', properties: { kind: 'wpt', name: w.name, imp: i }, geometry: { type: 'Point', coordinates: [w.lon, w.lat] } }); });
    });
    return { type: 'FeatureCollection', features: fs };
  }
  function navDraw(map, list) {
    if (!map || !map.isStyleLoaded()) { if (map) map.once('idle', function () { navDraw(map, list); }); return; }
    var fc = navFC(list);
    if (!map.getSource('gf-import')) {
      map.addSource('gf-import', { type: 'geojson', data: fc });
      map.addLayer({ id: 'gf-import-casing', type: 'line', source: 'gf-import', filter: ['==', ['get', 'kind'], 'track'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9 } });
      map.addLayer({ id: 'gf-import-line', type: 'line', source: 'gf-import', filter: ['==', ['get', 'kind'], 'track'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#7b2cbf', 'line-width': 4 } });
      map.addLayer({ id: 'gf-import-pt', type: 'circle', source: 'gf-import', filter: ['==', ['get', 'kind'], 'wpt'], paint: { 'circle-radius': 6, 'circle-color': '#7b2cbf', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
      map.addLayer({ id: 'gf-import-lbl', type: 'symbol', source: 'gf-import', filter: ['==', ['get', 'kind'], 'wpt'], minzoom: 11, layout: { 'text-field': ['get', 'name'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-font': ['Open Sans Regular,Arial Unicode MS Regular'] }, paint: { 'text-color': '#3c096c', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
      map.on('click', 'gf-import-pt', function (e) { var f = e.features && e.features[0]; if (!f) return; var im = navLoad()[f.properties.imp]; new G.maplibregl.Popup().setLngLat(e.lngLat).setHTML('<b>' + esc(f.properties.name) + '</b><div>Imported waypoint</div>' + (im ? credit(im.meta) : '')).addTo(map); });
      map.on('click', 'gf-import-line', function (e) { var f = e.features && e.features[0]; if (!f) return; var im = navLoad()[f.properties.imp]; new G.maplibregl.Popup().setLngLat(e.lngLat).setHTML('<b>' + esc(f.properties.name) + '</b><div>Imported track</div>' + (im ? credit(im.meta) : '')).addTo(map); });
    } else map.getSource('gf-import').setData(fc);
    G.__gfNavImport = { imports: list.length, tracks: fc.features.filter(function (f) { return f.properties.kind === 'track'; }).length, waypoints: fc.features.filter(function (f) { return f.properties.kind === 'wpt'; }).length };
  }
  function navList(map) {
    var box = document.getElementById('nav-import-list'); if (!box) return;
    var list = navLoad();
    box.innerHTML = list.map(function (im, i) {
      var km = im.tracks.reduce(function (a, t) { return a + t.km; }, 0);
      return '<div class="nav-imp-item" data-imp="' + i + '"><b>' + esc(im.file) + '</b><span class="nav-small"> · ' + im.tracks.length + ' track(s), ' + km.toFixed(1) + ' km · ' + im.waypoints.length + ' waypoint(s)' + (im.skipped ? ' · ' + im.skipped + ' item(s) skipped' : '') + '</span>' + credit(im.meta) +
        '<div class="nav-pack-row"><button type="button" class="nav-btn nav-pack-btn" data-imp-zoom="' + i + '">Show on map</button><button type="button" class="nav-btn nav-pack-btn" data-imp-del="' + i + '">Remove</button></div></div>';
    }).join('');
    navDraw(map, list);
  }
  function fit(map, bb) { if (bb && bb[0] <= bb[2]) map.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: 60, maxZoom: 15, duration: 600 }); }
  function navMount(map) {
    var inp = document.getElementById('nav-import-file'), st = document.getElementById('nav-import-st'); if (!inp) return;
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      if (st) st.textContent = 'Reading ' + f.name + '…';
      parseFile(f).then(function (im) {
        var list = navLoad(); list.unshift(im); while (list.length > NAV_MAX) list.pop();
        var kept = navSave(list);
        if (!kept) { G.__gfNavImportMem = list; }
        if (st) st.textContent = 'Imported ' + im.tracks.length + ' track(s) and ' + im.waypoints.length + ' waypoint(s) from ' + f.name + (kept ? ' (saved on this device).' : ' (too large to keep after a reload).');
        navList(map); fit(map, im.bbox);
      }).catch(function (e) { if (st) st.textContent = 'Could not import: ' + ((e && e.message) || e) + '.'; }).then(function () { inp.value = ''; });
    });
    document.getElementById('nav-import-list').addEventListener('click', function (e) {
      var z = e.target.closest('[data-imp-zoom]'), d = e.target.closest('[data-imp-del]'), list = navLoad();
      if (z) fit(map, list[+z.dataset.impZoom] && list[+z.dataset.impZoom].bbox);
      if (d) { list.splice(+d.dataset.impDel, 1); navSave(list); navList(map); }
    });
    map.on('style.load', function () { navDraw(map, navLoad()); });
    navList(map);
  }

  /* ---------- Find Log (log.html): waypoints -> finds, tracks -> trip tracks (zero network) ---------- */
  var TKEY = 'gfLogTracks', pending = null;
  function tLoad() { try { return JSON.parse(localStorage.getItem(TKEY) || '[]') || []; } catch (_) { return []; } }
  function tSave(l) { try { localStorage.setItem(TKEY, JSON.stringify(l)); return true; } catch (_) { return false; } }
  function thin(lines, cap) { var n = lines.reduce(function (a, l) { return a + l.length; }, 0), step = Math.max(1, Math.ceil(n / cap)); return lines.map(function (l) { return l.filter(function (_, i) { return i % step === 0 || i === l.length - 1; }).map(function (c) { return [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6]; }); }); }
  function logTracks() {
    var box = document.getElementById('log-tracks'); if (!box) return;
    var l = tLoad();
    box.innerHTML = l.length ? '<h3 style="margin:10px 0 4px;font-size:15px">Trip tracks (' + l.length + ')</h3>' + l.map(function (t, i) {
      return '<div class="log-imp-track"><b>' + esc(t.name) + '</b> · ' + t.km.toFixed(2) + ' km · ' + t.pts.toLocaleString('en-AU') + ' points' + (t.start ? ' · ' + esc(String(t.start).slice(0, 16).replace('T', ' ')) : '') + ' <button type="button" class="log-btn" data-trk-del="' + i + '">Remove</button>' + credit(t.meta) + '</div>';
    }).join('') : '';
    G.__gfLogTracks = l.length;
  }
  function logPreview(im) {
    var box = document.getElementById('log-gpx-box'); if (!box) return;
    pending = im; box.hidden = false;
    box.innerHTML = '<h2 style="margin:0 0 6px">Import from ' + esc(im.file) + '</h2>' + credit(im.meta) +
      (im.waypoints.length ? '<p class="small">Waypoints become finds (specimen name "Unclassified specimen", the waypoint name as locality, GPS, time and notes). Untick any you do not want.</p>' +
        '<div class="log-imp-wpts">' + im.waypoints.map(function (w, i) { return '<label class="log-imp-wpt"><input type="checkbox" data-wpt="' + i + '" checked> <b>' + esc(w.name) + '</b> <span class="small">' + w.lat.toFixed(5) + ', ' + w.lon.toFixed(5) + (w.time ? ' · ' + esc(String(w.time).slice(0, 10)) : '') + '</span></label>'; }).join('') + '</div>' : '<p class="small">No waypoints in this file.</p>') +
      (im.tracks.length ? '<p class="small">' + im.tracks.length + ' track(s) (' + im.tracks.reduce(function (a, t) { return a + t.km; }, 0).toFixed(2) + ' km) will be kept as trip tracks in this browser, simplified to at most 2,000 points each.</p>' : '') +
      (im.skipped ? '<p class="small">' + im.skipped + ' item(s) skipped (no usable coordinates, or shapes other than tracks and points).</p>' : '') +
      '<div><button type="button" class="log-btn log-btn-primary" id="log-gpx-go">Import</button> <button type="button" class="log-btn" id="log-gpx-cancel">Cancel</button></div>';
  }
  function logCommit() {
    var im = pending; if (!im) return { added: 0, tracks: 0 };
    var S = G.gfStorage, sel = [].slice.call(document.querySelectorAll('#log-gpx-box [data-wpt]')).filter(function (c) { return c.checked; }).map(function (c) { return im.waypoints[+c.dataset.wpt]; });
    var items = sel.map(function (w) {
      var t = Date.parse(w.time);
      return { mineral: 'Unclassified specimen', locality: w.name, lat: w.lat, lon: w.lon, collected_at: isFinite(t) ? t : Date.now(),
        notes: ('Imported from ' + im.kind.toUpperCase() + ' waypoint "' + w.name + '" in ' + im.file + ' (' + im.meta.source + '; ' + im.meta.licence + '; data as of ' + im.meta.data_as_of + ')' + (w.ele != null ? '. Elevation in file: ' + Math.round(w.ele) + ' m' : '') + (w.desc ? '. ' + w.desc : '')).slice(0, 900) };
    });
    var res = items.length && S ? S.importSpecimens(items, 'merge') : { added: 0 };
    var tl = tLoad(); im.tracks.forEach(function (t) { tl.unshift({ name: t.name, km: t.km, pts: t.pts, start: t.start, end: t.end, lines: thin(t.lines, 2000), meta: im.meta, file: im.file }); });
    while (tl.length > 50) tl.pop();
    var ok = tSave(tl);
    pending = null; var box = document.getElementById('log-gpx-box'); if (box) { box.hidden = true; box.innerHTML = ''; }
    logTracks();
    var r = { added: res.added || 0, tracks: im.tracks.length, saved: ok };
    G.__gfLogImport = r; return r;
  }
  function logMount() {
    var inp = document.getElementById('btn-imp-gpx'); if (!inp) return;
    var say = function (t) { var el = document.getElementById('log-gpx-st'); if (el) el.textContent = t; };
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      parseFile(f).then(logPreview, function (e) { say('Could not import: ' + ((e && e.message) || e) + '.'); }).then(function () { inp.value = ''; });
    });
    document.addEventListener('click', function (e) {
      if (e.target.closest('#log-gpx-go')) { var r = logCommit(); say('Imported ' + r.added + ' find(s) and ' + r.tracks + ' trip track(s).'); if (G.gfLogRefresh) G.gfLogRefresh(); }
      else if (e.target.closest('#log-gpx-cancel')) { pending = null; var b = document.getElementById('log-gpx-box'); b.hidden = true; b.innerHTML = ''; say('Import cancelled.'); }
      else { var d = e.target.closest('[data-trk-del]'); if (d) { var l = tLoad(); l.splice(+d.dataset.trkDel, 1); tSave(l); logTracks(); } }
    });
    logTracks();
  }
  var tries = 0;
  function boot() {
    if (document.getElementById('btn-imp-gpx')) return logMount();
    if (document.getElementById('nav-import-file')) { if (G.navMap) return navMount(G.navMap); if (++tries < 40) setTimeout(boot, 250); } /* bounded wait for the map, not polling */
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
