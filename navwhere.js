/* Outdoor Adventure Oz — "Where to?" search bar (v=20261230a). Loaded by nav.html ONLY.
   Always-visible search at the top of the map, Google Maps / Waze style:
   - Offline, instantly while typing: coordinates (Decimal Degrees, DMS, DDM via core/search.js parseCoords), the bundled
     Outdoor Adventure Oz place index (waterholes, waterfalls, lookouts, camps, day-use areas, boat ramps, fuel, crags,
     stocked dams; data/nav-seq/where_index.json) and the built-in town list. No network while typing.
   - Online, only when the user presses Enter / taps Go: OpenStreetMap Nominatim, with Photon (komoot, OSM data) as the
     fallback geocoder. Both ODbL 1.0, OpenStreetMap contributors.
   Picking a result (or Enter / Go) drops the destination pin, flies the map there and opens the Directions / Start sheet
   from the live GPS position (navgo.js). Recent destinations stay on this phone only (localStorage). */
(function () {
  'use strict';
  var V = '20261230a';
  var IDX = 'data/nav-seq/where_index.json';
  var PHOTON = 'https://photon.komoot.io/api/';
  var RECENT_KEY = 'oao-where-recent';
  var KIND = { water: '💧 Waterhole', fall: '🌊 Waterfall', lookout: '👀 Lookout', camp: '⛺ Camping', dayuse: '🧺 Day-use area', ramp: '🎣 Boat ramp', fuel: '⛽ Fuel', crag: '🪨 Climbing', dam: '🐟 Stocked dam', access: '🚪 Access point', town: '🏘️ Town', coord: '📍 Coordinates', addr: '📍 Place', recent: '🕘 Recent' };
  var idx = null, idxP = null, st = { q: '', results: [], picked: null, busy: false, msg: '', online: null }, seq = 0;
  function $(id) { return document.getElementById(id); }
  function L() { return window.gfLocSearch; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function centre() { var m = window.navMap; if (!m) return [153, -26.6]; var c = m.getCenter(); return [c.lng, c.lat]; }
  function d2(a, b) { var kx = Math.cos(a[1] * Math.PI / 180); return Math.pow((a[0] - b[0]) * kx, 2) + Math.pow(a[1] - b[1], 2); }
  function loadIdx() {
    if (idx) return Promise.resolve(idx);
    if (!idxP) idxP = fetch(IDX + '?v=' + V).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (d) {
      idx = (d.rows || []).map(function (r) { return { n: r[0], k: r[1], lon: r[2], lat: r[3], s: norm(r[0]) }; }); return idx;
    }).catch(function () { idxP = null; return []; });
    return idxP;
  }
  function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').slice(0, 8); } catch (_) { return []; } }
  function remember(r) {
    try { var a = recent().filter(function (x) { return !(Math.abs(x.lon - r.lon) < 1e-5 && Math.abs(x.lat - r.lat) < 1e-5); });
      a.unshift({ label: r.label, lon: r.lon, lat: r.lat, kind: r.kind === 'recent' ? r.rk || 'addr' : r.kind }); localStorage.setItem(RECENT_KEY, JSON.stringify(a.slice(0, 8))); } catch (_) {}
  }
  /* offline candidates: coordinates, bundled place index, built-in towns */
  function local(q) {
    var out = [], Ls = L(), qn = norm(q);
    var c = Ls && Ls.parseCoords ? Ls.parseCoords(q) : null;
    if (c) out.push({ kind: 'coord', label: (c.formatted || (c.lat.toFixed(5) + ', ' + c.lon.toFixed(5))), sub: c.format ? c.format + ' coordinates (offline)' : 'Coordinates (offline)', lat: c.lat, lon: c.lon, src: 'coords', exact: true });
    if (qn.length >= 2 && idx) {
      var ws = qn.split(' '), ctr = centre(), hits = [];
      for (var i = 0; i < idx.length; i++) {
        var r = idx[i], s = r.s; if (!s) continue;
        var ok = true; for (var j = 0; j < ws.length; j++) if (s.indexOf(ws[j]) < 0) { ok = false; break; }
        if (!ok) continue;
        hits.push({ r: r, sc: (s === qn ? 0 : s.indexOf(qn) === 0 ? 1 : s.indexOf(qn) >= 0 ? 2 : 3), d: d2([r.lon, r.lat], ctr) });
      }
      hits.sort(function (a, b) { return a.sc - b.sc || a.d - b.d; });
      hits.slice(0, 7).forEach(function (h) { out.push({ kind: h.r.k, label: h.r.n, sub: (KIND[h.r.k] || '📍') + ' · offline place index', lat: h.r.lat, lon: h.r.lon, src: 'local', exact: h.sc === 0 }); });
    }
    /* 20261230a: "Imbil" resolved to a campground/forest place near the town because any place within 0.01 deg hid the built-in
       town. A town is now dropped only when a place with the same name sits within 0.01 deg, and a town whose name is exactly
       the query goes first (after typed coordinates). */
    if (qn.length >= 3 && Ls && Ls.fuzzyPlaces) (Ls.fuzzyPlaces(q) || []).slice(0, 3).forEach(function (t) {
      var tn = norm(String(t.label).split(',')[0]).trim();
      if (out.some(function (o) { return norm(String(o.label).split(',')[0]).trim() === tn && Math.abs(o.lat - t.lat) < 0.01 && Math.abs(o.lon - t.lon) < 0.01; })) return;
      var ex = tn === qn, row = { kind: 'town', label: t.label, sub: '🏘️ Town · built-in list (offline)', lat: t.lat, lon: t.lon, src: 'town', exact: ex || tn.indexOf(qn) === 0 };
      if (ex) { var at = out.length && out[0].kind === 'coord' ? 1 : 0; out.forEach(function (o) { if (o.kind !== 'town' && o.kind !== 'coord' && norm(o.label) !== qn) o.exact = false; }); out.splice(at, 0, row); }
      else out.push(row);
    });
    return out;
  }
  /* 20261229b: every online geocode has an AbortController + timeout, and a new search / Cancel aborts it */
  var geoCtl = [];
  function abortGeo() { geoCtl.splice(0).forEach(function (c) { try { c.abort(); } catch (_) {} }); }
  function timedFetch(url, ms, opts) {
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, ms);
    if (ctl) geoCtl.push(ctl);
    var o = Object.assign({}, opts || {}); if (ctl) o.signal = ctl.signal;
    function done() { clearTimeout(to); var k = geoCtl.indexOf(ctl); if (k >= 0) geoCtl.splice(k, 1); }
    return fetch(url, o).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
  }
  function photon(q) {
    var c = centre(), url = PHOTON + '?q=' + encodeURIComponent(q) + '&limit=5&lang=en&lat=' + c[1].toFixed(3) + '&lon=' + c[0].toFixed(3) + '&bbox=112.9,-43.7,153.7,-9.1';
    return timedFetch(url, 7000).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      return (j.features || []).filter(function (f) { var p = f.properties || {}; return !p.countrycode || p.countrycode === 'AU'; }).map(function (f) {
        var p = f.properties || {}, g = f.geometry.coordinates, parts = [p.name, p.street && (p.housenumber ? p.housenumber + ' ' : '') + p.street, p.city || p.county, p.state].filter(Boolean);
        return { kind: 'addr', label: parts.slice(0, 3).join(', ') || q, sub: '📍 Photon geocoder · OpenStreetMap contributors (ODbL 1.0)', lat: g[1], lon: g[0], src: 'photon' };
      });
    });
  }
  /* 20261229d: online answers are ranked by distance from the user (GPS, else the map centre), not by the geocoder's global
     prominence: '28 Dawn Street' typed near Palmwoods used to jump to Melbourne (Photon's top hit) and route 1,885 km.
     Nominatim (AU) and Photon run in parallel; if the house number is not mapped anywhere near, the street itself is used. */
  function here() { var g = window.__navGo, f = g && g.loc && g.loc.fix; return f && f.c ? f.c : centre(); }
  function km(a, b) { var kx = 111.32 * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180); return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 110.574); }
  function nominatim(q) {
    var Ls = L(); if (!Ls || !Ls.searchAddress) return Promise.reject(new Error('no geocoder'));
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    if (ctl) geoCtl.push(ctl);
    return Ls.searchAddress(q, { signal: ctl ? ctl.signal : undefined }).then(function (res) {
      clearTimeout(to);
      return (res.results || []).filter(function (x) { return x.source === 'nominatim'; }).map(function (x) { return { kind: 'addr', label: x.label, sub: '📍 OpenStreetMap Nominatim (ODbL 1.0)', lat: x.lat, lon: x.lon, src: 'nominatim' }; });
    }, function (e) { clearTimeout(to); throw e; });
  }
  function both(q) {
    var n = nominatim(q).then(function (r) { return r; }, function () { return null; }), ph = photon(q).then(function (r) { return r; }, function () { return null; });
    return Promise.all([n, ph]).then(function (x) {
      var c = here(), rs = merge((x[0] || []).concat(x[1] || []), []);
      rs.forEach(function (r) { r.km = km(c, [Number(r.lon), Number(r.lat)]); });
      rs.sort(function (a, b) { return a.km - b.km; });
      return { results: rs, failed: !x[0] && !x[1] };
    });
  }
  function online(q) {
    if (navigator.onLine === false || !L() || !L().searchAddress) return Promise.resolve({ results: [], offline: true });
    var HN = /^\s*\d+[a-z]?(\/\d+)?\s+/i;
    return both(q).then(function (o) {
      if (!HN.test(q) || (o.results[0] && o.results[0].km <= 150)) return { results: o.results, offline: o.failed };
      var street = q.replace(HN, '');
      return both(street).then(function (o2) {
        var near = o2.results.filter(function (r) { return r.km <= 150 && (!o.results[0] || r.km < o.results[0].km); });
        near.forEach(function (r) { r.sub = (r.sub || '') + ' · house number not mapped: street shown'; });
        return { results: near.concat(o.results).slice(0, 10), offline: o.failed && o2.failed };
      });
    });
  }
  function merge(a, b) {
    var out = []; a.concat(b).forEach(function (r) { if (!isFinite(r.lat) || !isFinite(r.lon)) return; if (out.some(function (o) { return Math.abs(o.lat - r.lat) < 0.0005 && Math.abs(o.lon - r.lon) < 0.0005; })) return; out.push(r); });
    return out.slice(0, 10);
  }
  /* search(q, {online}) -> Promise<results>; used by the UI and by the automated checks */
  function search(q, opts) {
    q = String(q || '').trim(); st.q = q;
    var my = ++seq, wantOnline = opts && opts.online;
    return loadIdx().then(function () {
      var loc = local(q);
      if (!wantOnline || loc.some(function (r) { return r.src === 'coords'; })) return { results: loc, offline: false };
      return online(q).then(function (o) { return { results: merge(o.results.length && !loc.some(function (r) { return r.exact; }) ? o.results.concat(loc) : loc.concat(o.results), []), offline: o.offline }; });
    }).then(function (res) { if (my === seq) { st.results = res.results; st.offline = !!res.offline; } return res.results; });
  }
  function pick(r) {
    if (!r) return false;
    var c = [Number(r.lon), Number(r.lat)]; if (!isFinite(c[0]) || !isFinite(c[1])) return false;
    st.picked = { label: r.label, lon: c[0], lat: c[1], kind: r.kind, src: r.src };
    var inp = $('nav-where-q'); if (inp) { inp.value = r.label; inp.blur(); }
    hideList(); remember(r);
    var G = window.gfNavGo; if (G && G.openDest) G.openDest(c, r.label);
    publish();
    /* 20261229b: the Android soft keyboard is closing (viewport resize) right now: start the camera move and Directions on
       the next frames instead of in the same task, so the resize, the map and the route search never pile up */
    requestAnimationFrame(function () { setTimeout(function () {
      var m = window.navMap; if (m) try { m.easeTo({ center: c, zoom: Math.max(m.getZoom(), 13.5), duration: 300 }); } catch (_) {}
      if (G && G.directions && G.info && (G.info().dest || [])[0] === c[0]) G.directions();
    }, 60); });
    return true;
  }
  function best(rs, q) {
    if (!rs.length) return null;
    var qn = norm(q);
    return rs.filter(function (r) { return r.src === 'coords'; })[0] || rs.filter(function (r) { return r.exact || norm(r.label) === qn; })[0] || rs[0];
  }
  function go(q) {
    q = q == null ? ($('nav-where-q') || {}).value : q; q = String(q || '').trim();
    if (!q) { showRecent(); return Promise.resolve(null); }
    abortGeo(); var my = ++goSeq;
    st.busy = true; st.msg = navigator.onLine === false ? 'Offline: searching coordinates and the saved place index…' : 'Searching…'; render(true); publish();
    /* hard cap: whatever happens online, Go answers within 12 s with the offline results */
    var cap = new Promise(function (ok) { setTimeout(function () { ok('cap'); }, 12000); });
    return Promise.race([search(q, { online: true }), cap]).then(function (rs) {
      if (my !== goSeq) return null;
      if (rs === 'cap') { abortGeo(); rs = local(q); st.offline = true; }
      st.busy = false;
      var b = best(rs, q);
      if (!b) { st.msg = 'No match for "' + q + '".' + (navigator.onLine === false ? ' Offline: try coordinates (-26.69, 152.96) or a saved place name.' : ' Try a town, address or coordinates.'); render(true); publish(); return null; }
      st.msg = ''; pick(b); return b;
    }, function () { if (my !== goSeq) return null; st.busy = false; st.msg = 'Search failed. Try again, or use coordinates / a saved place name.'; render(true); publish(); return null; });
  }
  /* ---------- UI ---------- */
  var listEl = null, inputT = 0, goSeq = 0, composing = false;
  function render(force) {
    if (!listEl) return;
    var rs = st.results, inp = $('nav-where-q'), focused = document.activeElement === inp;
    if (!force && !focused && !st.busy) { hideList(); return; }
    var html = rs.map(function (r, i) { return '<button type="button" class="nw-res" role="option" data-i="' + i + '"><b>' + esc(r.label) + '</b><span>' + esc(r.sub || KIND[r.kind] || '') + '</span></button>'; }).join('');
    if (st.msg) html = '<div class="nw-msg" role="status">' + esc(st.msg) + '</div>' + html;
    if (rs.length) html += '<div class="nw-attr">Offline: coordinates + bundled place index. Online (Enter / Go): OpenStreetMap Nominatim · Photon — ODbL 1.0, © OpenStreetMap contributors.</div>';
    listEl.innerHTML = html; listEl.hidden = !html;
  }
  function hideList() { if (listEl) { listEl.hidden = true; } }
  function showRecent() {
    var rc = recent(); if (!rc.length) { hideList(); return; }
    st.results = rc.map(function (r) { return { kind: 'recent', rk: r.kind, label: r.label, sub: '🕘 Recent destination (saved on this phone only)', lat: r.lat, lon: r.lon, src: 'recent' }; });
    st.msg = ''; render(true);
  }
  var lastQ = null;
  function onInput(e) {
    clearTimeout(inputT);
    if (composing || (e && e.isComposing)) { inputT = setTimeout(onInputNow, 400); return; } /* Gboard composition: wait for a pause */
    onInputNow();
  }
  function onInputNow() {
    clearTimeout(inputT);
    var q = $('nav-where-q').value;
    var clr = $('nav-where-clear'); if (clr) clr.hidden = !q;
    if (!q.trim()) { showRecent(); return; }
    inputT = setTimeout(function () { if (q === lastQ && st.results.length) { render(true); return; } lastQ = q; st.msg = ''; search(q).then(function () { render(true); publish(); }); }, 180);
  }
  function publish() {
    window.__navWhere = { q: st.q, busy: st.busy, msg: st.msg, results: st.results.map(function (r) { return { label: r.label, kind: r.kind, src: r.src, lat: r.lat, lon: r.lon }; }), picked: st.picked, indexed: idx ? idx.length : 0 };
  }
  function init() {
    var host = $('nav-where-wrap'); if (!host) return;
    var form = $('nav-where'), inp = $('nav-where-q');
    listEl = $('nav-where-res');
    form.addEventListener('submit', function (e) { e.preventDefault(); clearTimeout(inputT); go(inp.value); });
    inp.addEventListener('input', onInput);
    inp.addEventListener('compositionstart', function () { composing = true; });
    inp.addEventListener('compositionend', function () { composing = false; onInput(); });
    inp.addEventListener('focus', function () { loadIdx(); if (!inp.value.trim()) showRecent(); else render(true); document.body.classList.add('nav-where-focus'); });
    inp.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== inp) { hideList(); document.body.classList.remove('nav-where-focus'); } }, 180); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (st.busy) { abortGeo(); goSeq++; st.busy = false; st.msg = ''; } inp.blur(); hideList(); } });
    listEl.addEventListener('mousedown', function (e) { e.preventDefault(); });
    listEl.addEventListener('click', function (e) { var b = e.target.closest('.nw-res'); if (!b) return; pick(st.results[Number(b.dataset.i)]); });
    var clr = $('nav-where-clear'); if (clr) clr.addEventListener('click', function () { abortGeo(); goSeq++; st.busy = false; st.msg = ''; inp.value = ''; clr.hidden = true; st.results = []; st.picked = null; hideList(); inp.focus(); publish(); });
    publish();
  }
  window.gfNavWhere = { VERSION: V, search: search, go: go, pick: function (i) { return pick(st.results[i]); }, pickResult: pick, loadIndex: loadIdx, info: function () { publish(); return window.__navWhere; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
