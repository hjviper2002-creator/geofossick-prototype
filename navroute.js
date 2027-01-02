/* Outdoor Adventure Oz (v=20270102a): route-shape checks and street walking for navgo.js. Loaded by navgo.js on the first ONLINE
   route request only (nav.html; never index / log / weather): TomTom (user's own key) routing, retrace / U-turn checks, spur
   repair and street walking. Its only network calls are the TomTom route request and the OSRM foot router via navgo's
   osrmRoutes, both with AbortController + timeout and cancellable. */
window.gfNavRouteInit = function (K) {
  'use strict';
  var dist = K.dist, bearing = K.bearing, angDiff = K.angDiff, prep = K.prep, pointAt = K.pointAt, projectNear = K.projectNear,
    osrmRoutes = K.osrmRoutes, trailRoutes = K.trailRoutes, share = K.share, fmtD = K.fmtD, fmtT = K.fmtT;
  var LV = K.LV, avoidOn = K.avoidOn, track = K.track, untrack = K.untrack, TT_ROUTE = K.TT_ROUTE;
  function ttMan(m) {
    m = String(m || '');
    if (/^ARRIVE/.test(m)) return ['arrive', '']; if (m === 'DEPART') return ['depart', ''];
    if (/ROUNDABOUT/.test(m)) return ['roundabout', /LEFT/.test(m) ? 'left' : /RIGHT/.test(m) ? 'right' : 'straight'];
    if (/UTURN/.test(m)) return ['turn', 'uturn'];
    var side = /LEFT/.test(m) ? 'left' : /RIGHT/.test(m) ? 'right' : '';
    if (/^SHARP_/.test(m)) return ['turn', 'sharp ' + side]; if (/^BEAR_/.test(m)) return ['turn', 'slight ' + side]; if (/^TURN_/.test(m)) return ['turn', side];
    if (/^KEEP_/.test(m)) return ['fork', side]; if (/EXIT/.test(m)) return ['off ramp', side]; if (/ENTRANCE_RAMP/.test(m)) return ['on ramp', side];
    return ['continue', 'straight'];
  }
  function ttRoutes(a, b, via, opt) {
    var L = LV(), key = L && L.ttKey();
    if (!key) return Promise.reject(new Error('no TomTom key'));
    if (navigator.onLine === false) return Promise.reject(new Error('offline'));
    var pts = [a].concat(via ? [via] : []).concat([b]).map(function (p) { return p[1].toFixed(6) + ',' + p[0].toFixed(6); }).join(':');
    var url = TT_ROUTE + pts + '/json?key=' + encodeURIComponent(key) + '&traffic=true&travelMode=car&routeType=fastest&computeTravelTimeFor=all&instructionsType=coded&sectionType=toll&routeRepresentation=polyline' +
      (via ? '' : '&maxAlternatives=4') + (avoidOn().tolls ? '&avoid=tollRoads' : '') + (opt && opt.bear != null && isFinite(opt.bear) ? '&vehicleHeading=' + Math.round((opt.bear + 360) % 360) : '');
    L.ttCount();
    var ctl = track(window.AbortController ? new AbortController() : null), to = setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      clearTimeout(to); untrack(ctl); if (!r.ok) { L.ttFail(r.status); throw new Error('TomTom HTTP ' + r.status); } return r.json();
    }, function (e) { clearTimeout(to); untrack(ctl); L.ttFail('network'); throw e; }).then(function (j) {
      if (!j || !j.routes || !j.routes.length) throw new Error('TomTom: no route');
      return j.routes.map(function (rt, i) {
        var coords = []; (rt.legs || []).forEach(function (l) { (l.points || []).forEach(function (p) { coords.push([p.longitude, p.latitude]); }); });
        var sm = rt.summary || {}, ins = (rt.guidance && rt.guidance.instructions) || [];
        var steps = ins.filter(function (s) { return !/WAYPOINT/.test(s.maneuver || ''); }).map(function (s, k, arr) {
          var mm = ttMan(s.maneuver), nx = arr[k + 1];
          return { name: s.street || (s.roadNumbers && s.roadNumbers[0]) || '', ref: (s.roadNumbers || []).join(' '), type: mm[0], mod: mm[1], exit: s.roundaboutExitNumber, loc: [s.point.longitude, s.point.latitude], m: Math.max(0, (nx ? nx.routeOffsetInMeters : sm.lengthInMeters) - (s.routeOffsetInMeters || 0)) };
        });
        var byLen = steps.filter(function (s) { return s.name; }).slice().sort(function (x, y) { return y.m - x.m; }), vias = [];
        byLen.forEach(function (s) { if (vias.length < 2 && vias.indexOf(s.name) < 0) vias.push(s.name); });
        var tolls = (rt.sections || []).filter(function (x) { return /TOLL/.test(x.sectionType || ''); });
        var delay = sm.trafficDelayInSeconds || 0;
        return { kind: 'road', provider: 'tomtom', label: i === 0 ? 'Fastest (live traffic)' : 'Alternative ' + i, coords: coords, m: sm.lengthInMeters, s: sm.travelTimeInSeconds, traffic: delay,
          steps: steps, via: vias.join(', '), ttTolls: tolls.length, ttTollIdx: tolls.length ? tolls[0].startPointIndex : null,
          note: delay >= 60 ? '+' + fmtT(delay) + ' live traffic delay included (TomTom)' : 'Live traffic: no real delay right now (TomTom)' };
      });
    });
  }
  /* 20261229d: out-and-back detection. Resample every 20 m; a sample within 12 m of the route's own path from more than 150 m
     earlier is travelled again (a spur driven in and back out, or a loop over the same road). U-turn steps and turn-arounds at
     via points count too. Runs in well under 10 ms for a 100 km route (grid lookup). */
  function retraceInfo(r) {
    if (r.rt) return r.rt; prep(r);
    var STEP = 20, cs = r.coords, cum = r.cum, pts = [], i = 1;
    for (var a = 0; a <= r.len; a += STEP) { while (i < cs.length - 1 && cum[i] < a) i++; var t = (a - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); pts.push([cs[i - 1][0] + t * (cs[i][0] - cs[i - 1][0]), cs[i - 1][1] + t * (cs[i][1] - cs[i - 1][1])]); }
    /* back over its own path: within 12 m either way, or within 40 m heading the opposite way (the other carriageway) */
    var kx = 111320 * Math.cos(cs[0][1] * Math.PI / 180), g = Object.create(null), over = 0, runs = [], cur = 0, s0 = -1, n = pts.length, hd = [], mj = -1, lastJ = -1;
    for (var q = 0; q < n; q++) hd.push(bearing(pts[Math.max(0, q - 1)], pts[Math.min(n - 1, q + 1)]));
    for (var k = 0; k < n; k++) {
      var p = pts[k], gx = Math.floor(p[0] * kx / 40), gy = Math.floor(p[1] * 110574 / 40), hit = false; mj = -1;
      for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) { var L = g[(gx + dx) + ':' + (gy + dy)]; if (L) for (var j = 0; j < L.length; j++) { if ((k - L[j]) * STEP <= 150) continue; var dd = dist(p, pts[L[j]]); if ((dd <= 12 || (dd <= 40 && angDiff(hd[k], hd[L[j]]) > 150))) { hit = true; if (mj < 0 || L[j] < mj) mj = L[j]; } } }
      if (hit) { if (s0 < 0) s0 = k; cur += STEP; lastJ = mj; } else if (cur) { runs.push([s0 * STEP, cur, lastJ * STEP]); over += cur; cur = 0; s0 = -1; }
      var key = gx + ':' + gy; (g[key] || (g[key] = [])).push(k);
    }
    if (cur) { runs.push([s0 * STEP, cur, lastJ * STEP]); over += cur; }
    var ut = r.uturns || 0; (r.steps || []).forEach(function (x) { if (r.provider === 'tomtom' && x.mod === 'uturn') ut++; });
    r.rt = { m: over, runs: runs, ut: ut }; return r.rt;
  }
  function retraces(r) { if (r.kind !== 'road') return false; var x = retraceInfo(r); return x.m > 150 || x.ut > 0; }
  function turnBackNote(r, why) { var x = retraceInfo(r); return 'Includes a turn-back' + (x.m > 150 ? ' (' + fmtD(x.m) + ' back along the same road)' : ' (U-turn)') + (why ? ' ' + why : ''); }
  /* cut a spur out: from where the route first passes the point it later comes back to, to the end of the returning
     stretch. What is left is the same roads driven straight through (time scaled by the length removed). Null if the
     result still doubles back or nothing sensible is left. */
  function despur(r) {
    var x = retraceInfo(r); if (!x.runs.length && !x.ut) return null;
    prep(r);
    var cuts = x.runs.map(function (u) { return [Math.max(0, u[2] - 20), Math.min(r.len, u[0] + u[1] + 20)]; }).filter(function (c) { return c[1] > c[0]; }).sort(function (a, b) { return a[0] - b[0]; }), mc = [];
    cuts.forEach(function (c) { var l = mc[mc.length - 1]; if (l && c[0] <= l[1]) l[1] = Math.max(l[1], c[1]); else mc.push(c.slice()); });
    function inCut(a) { for (var k = 0; k < mc.length; k++) if (a > mc[k][0] && a < mc[k][1]) return true; return false; }
    var removed = mc.reduce(function (q, c) { return q + c[1] - c[0]; }, 0); if (removed >= r.len * 0.6) return null;
    var cs = r.coords, out = [], k2 = 0;
    for (var i = 0; i < cs.length; i++) {
      while (k2 < mc.length && r.cum[i] >= mc[k2][1]) { out.push(pointAt(r, mc[k2][0])); out.push(pointAt(r, mc[k2][1])); k2++; }
      if (!inCut(r.cum[i])) out.push(cs[i]);
    }
    var utl = (r.utLocs || []).filter(function (c) { return !inCut(projectNear(r, c, 300).along); });
    var steps = (r.steps || []).filter(function (st) { return !st.loc || !inCut(projectNear(r, st.loc, 300).along); });
    var nr = { kind: 'road', label: r.label, coords: out, m: Math.max(0, r.m - removed), s: r.s * (1 - removed / r.len), steps: steps, via: r.via, uturns: utl.length, utLocs: utl, despurred: Math.round(removed) };
    if (r.provider) nr.provider = r.provider;
    prep(nr); return retraces(nr) ? null : nr;
  }
  /* repair a spur: put the via ON the candidate's own road, where it runs furthest from the fastest route and away from the
     spur, with the direction of travel as the via bearing and continue_straight, so the router has to pass straight through */
  function repairVia(r, fast) {
    var x = retraceInfo(r), best = null;
    function bad(a) { for (var k = 0; k < x.runs.length; k++) { var u = x.runs[k]; if (a > u[0] - u[1] - 400 && a < u[0] + u[1] + 400) return true; } return false; }
    for (var a = r.len * 0.1; a < r.len * 0.9; a += Math.max(150, r.len / 200)) {
      if (bad(a)) continue; var p = pointAt(r, a), pn = projectNear(fast, p, 3000), d = isFinite(pn.d) ? pn.d : 3000;
      if (d > 300 && (!best || d > best.d)) best = { a: a, d: d, p: p };
    }
    if (!best) return null;
    return { via: best.p, viaBrg: bearing(pointAt(r, Math.max(0, best.a - 40)), pointAt(r, Math.min(r.len, best.a + 40))), straight: true };
  }
  /* ---------- 20261229d: walking on streets + tracks ---------- */
  /* OSRM foot profile (routing.openstreetmap.de, OSM data): footways, paths, pedestrian streets, tracks AND ordinary walkable roads
     (residential, unclassified, tertiary, service...), never motorways, foot=no or access=private. Trunk / highway sections
     longer than a crossing are refused here; long stretches on named roads with no mapped footpath are flagged on the card. */
  var ROAD_EDGE = /\b(road|rd|highway|hwy|range|connection|parkway|esplanade|boulevard)\b/i, OFFROAD = /foot\s*path|foothpath|footway|path\b|walk|track|trail|boardwalk|crossing|steps|stairs|bridge|lane\b|cycleway/i, TRUNK = /motorway|freeway|highway|\bhwy\b/i;
  function footRoutes(a, b, alts) {
    return osrmRoutes(a, b, 'foot', null, alts === false ? { alts: false } : null).then(function (rs) {
      var out = [], refused = [];
      rs.forEach(function (r, i) {
        var trunk = r.steps.filter(function (s) { return s.m > 80 && (TRUNK.test(s.name) || /^M\d/.test(s.ref || '')) && !OFFROAD.test(s.name); });
        if (trunk.length) { refused.push(trunk[0].name); return; }
        var edge = {}, edgeM = 0; r.steps.forEach(function (s) { if (s.m >= 200 && ROAD_EDGE.test(s.name) && !OFFROAD.test(s.name)) { edge[s.name] = (edge[s.name] || 0) + s.m; edgeM += s.m; } });
        var names = Object.keys(edge).sort(function (x, y) { return edge[y] - edge[x]; }), acc = 0;
        var steps = r.steps.filter(function (s) { return s.type !== 'arrive' && s.m > 0; }).map(function (s) { var o = { name: s.name || 'path', type: 'trail', grade: '', alongHint: acc, m: s.m, street: true }; acc += s.m; return o; });
        out.push({ kind: 'trail', mode: 'walk', street: true, label: i === 0 ? 'Walk — streets & paths' : 'Walk — streets & paths, alternative ' + i, coords: r.coords, appr: [], m: r.m, s: r.s, steps: steps, via: r.via, snapA: r.snapA, snapB: r.snapB,
          roadEdgeM: edgeM, roadEdge: names,
          note: (names.length ? 'Walking on road edge (no footpath mapped): ' + names.slice(0, 3).map(function (n) { return n + ' ' + fmtD(edge[n]); }).join(', ') + ' — keep to the verge, face oncoming traffic · ' : '') + 'Street walking: OSRM foot profile / OpenStreetMap (skips motorways, foot=no, private access).' });
      });
      out.refused = refused; return out;
    });
  }
  /* trail route with a long off-track approach: walk the approach on streets instead of a straight dashed line (road -> trail -> road) */
  function stitchWalk(r) {
    if (!r.appr || !r.appr.length || navigator.onLine === false) return Promise.resolve(r);
    var A = r.appr.filter(function (x) { return dist(x[0], x[1]) > 60; }); if (!A.length) return Promise.resolve(r);
    var head = r.appr[0] && r.coords[0] === r.appr[0][0] && dist(r.appr[0][0], r.appr[0][1]) > 60 ? r.appr[0] : null;
    var tail = r.appr[r.appr.length - 1] && r.coords[r.coords.length - 1] === r.appr[r.appr.length - 1][1] && dist(r.appr[r.appr.length - 1][0], r.appr[r.appr.length - 1][1]) > 60 && r.appr[r.appr.length - 1] !== head && !(r.appr.length === 1 && r.coords[0] === r.appr[0][0]) ? r.appr[r.appr.length - 1] : null;
    function leg(x) { return x ? footRoutes(x[0], x[1], false).then(function (rs) { return rs[0] || null; }, function () { return null; }) : Promise.resolve(null); }
    return Promise.all([leg(head), leg(tail)]).then(function (lg) {
      var h = lg[0], t = lg[1]; if (!h && !t) return r;
      var core = r.coords.slice(head && h ? 1 : 0, r.coords.length - (tail && t ? 1 : 0)), coords = (h ? h.coords : []).concat(core).concat(t ? t.coords : []);
      var hM = h ? h.m : 0, steps = (h ? h.steps : []).concat(r.steps.map(function (s) { var o = {}; for (var k in s) o[k] = s[k]; o.alongHint = s.alongHint + hM; return o; }));
      if (t) t.steps.forEach(function (s) { var o = {}; for (var k in s) o[k] = s[k]; o.alongHint = s.alongHint + hM + (r.m - (r.appr || []).reduce(function (q, x) { return q + dist(x[0], x[1]); }, 0)); steps.push(o); });
      var appr = r.appr.filter(function (x) { return !((x === head && h) || (x === tail && t)); });
      var edge = (h ? h.roadEdge : []).concat(t ? t.roadEdge : []);
      var out = {}; for (var k in r) out[k] = r[k];
      out.coords = coords; out.appr = appr; out.steps = steps; out._grid = null; out.cum = null; out.rt = null;
      var off = (head && h ? dist(head[0], head[1]) : 0) + (tail && t ? dist(tail[0], tail[1]) : 0);
      out.m = r.m - off + hM + (t ? t.m : 0); out.s = r.s - off / 1000 / 3.5 * 3600 + (h ? h.s : 0) + (t ? t.s : 0);
      out.label = r.label + ' · streets to the trailhead'; out.street = true;
      /* 20270102a P1-5: only the legs still drawn as straight dashed lines count as off-track */
      out.offTrackM = appr.reduce(function (q, x) { return q + dist(x[0], x[1]); }, 0);
      if (out.offTrackM <= 100) { out.label = out.label.replace('Mostly cross-country, no track — ', ''); }
      out.note = 'Road → trail → road: ' + fmtD(hM + (t ? t.m : 0)) + ' on streets / paths (OSRM foot, OSM) · ' + (edge.length ? 'Walking on road edge (no footpath mapped): ' + edge.slice(0, 3).join(', ') + ' · ' : '') + (r.note || '').replace(/ · [^·]*off-track approach \(dashed\)/, '');
      if (out.offTrackM <= 100) out.note = out.note.replace('cross-country, no track: check terrain, creeks and tenure (not graded); mapped track only: ', '');
      return out;
    });
  }
  function walkRoutes(a, b) {
    var online = navigator.onLine !== false;
    var tr = trailRoutes(a, b, 'walk').then(function (rs) { return { rs: rs }; }, function (e) { return { err: e }; });
    var fr = online ? footRoutes(a, b).then(function (rs) { return { rs: rs }; }, function (e) { return { err: e }; }) : Promise.resolve({ err: new Error('offline') });
    return Promise.all([tr, fr]).then(function (x) {
      var T = x[0], F = x[1];
      /* 20270102a E-04: street legs are stitched onto the first trail route only (at most 2 extra FOSSGIS requests per walk search) */
      return (T.rs ? Promise.all(T.rs.map(function (r, i) { return i === 0 ? stitchWalk(r) : Promise.resolve(r); })) : Promise.resolve([])).then(function (trs) {
        var out = trs.slice();
        (F.rs || []).forEach(function (r) { prep(r); if (!out.some(function (k) { prep(k); return share(r, k) > 0.85; })) out.push(r); });
        out.forEach(function (r) { prep(r); });
        if (!out.length) {
          var why = (T.err && T.err.message) || 'No trail route.';
          if (!online) throw new Error(why + ' Street-level walking needs signal (online foot router).');
          if (F.rs && F.rs.refused && F.rs.refused.length) throw new Error(why + ' The only street walk found runs along ' + F.rs.refused[0] + ' (motorway / highway), which is not offered for walking.');
          throw new Error(why + ' The street foot router also found no walk' + (F.err ? ' (' + F.err.message + ')' : '') + '.');
        }
        out.sort(function (p, q) { return p.s - q.s; });
        if (!online && T.rs) out.note = 'Offline: on-device trail routes only (street walking needs signal).';
        return out;
      });
    });
  }
  return { ttRoutes: ttRoutes, retraceInfo: retraceInfo, retraces: retraces, turnBackNote: turnBackNote, repairVia: repairVia, despur: despur, footRoutes: footRoutes, stitchWalk: stitchWalk, walkRoutes: walkRoutes };
};
