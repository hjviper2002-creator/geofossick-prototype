/* GeoFossick Suite — Shared Core Rules & Standing Invariants (v=20261228e).
   Enforced across GeoFossick (index.html), Outdoor Adventure Oz (nav.html), and Log (log.html).
   Standing invariants:
   - Protected land & tenure always visible, labelled verbatim, drawn amber (never green).
   - National parks, conservation parks, reserves & State forests (outside GPAs): non-dismissible
     "observe and identify only, specimen removal prohibited".
   - Private land / freehold / leases: "landholder's or leaseholder's permission needed".
   - Avoid layer: routing-only hard no-go (red/black hatch), official sources only, never masks predictions/pins/tenure/geology.
   - Attribution hard rule: every dataset/record shows source, licence, and data-as-of date; unverified licence stays hidden (link only).
   - No background polling. GPS routing starts from user's current GPS position (single-shot fix). */
(function (G) {
  'use strict';

  var VERSION = '20261228e';
  var NO_POLLING = true;
  var PERF_TARGETS = Object.freeze({
    device: 'Red Magic 12 Pro (Snapdragon 8 Elite, 12GB RAM, 512GB)',
    targetFps: 60,
    maxCacheBytes: 5368709120 // 5 GB
  });

  var APP_SUITE = Object.freeze([
    Object.freeze({
      id: 'geofossick',
      name: 'GeoFossick',
      shortName: 'GeoFossick',
      href: 'index.html',
      manifest: 'manifest-geofossick.json',
      role: 'Prospecting, geology & mineral layers'
    }),
    Object.freeze({
      id: 'nav',
      name: 'Outdoor Adventure Oz',
      shortName: 'Adventure Oz',
      href: 'nav.html',
      manifest: 'manifest-nav.json',
      role: 'Navigation, trails, waterholes & hazards'
    }),
    Object.freeze({
      id: 'log',
      name: 'Log',
      shortName: 'Log',
      href: 'log.html',
      manifest: 'manifest-log.json',
      role: 'Specimen collection & valuation'
    }),
    Object.freeze({
      id: 'weather',
      name: 'GeoFossick 3D Weather',
      shortName: '3D Weather',
      href: 'weather.html',
      manifest: 'manifest-weather.json',
      role: 'Volumetric 3D weather, wind streamlines & hazards'
    })
  ]);

  var TENURE_STYLES = Object.freeze({
    fillColor: 'rgba(255, 176, 0, 0.25)',
    fillHex: '#ffb000',
    strokeHex: '#d97b00',
    neverGreen: true
  });

  var NOTICES = Object.freeze({
    protected: 'Observe and identify only, specimen removal prohibited',
    privateLease: "Landholder's or leaseholder's permission needed",
    gpa: 'Designated fossicking area (GPA): QLD fossicking licence required (hand tools only, 2 m depth max)',
    avoid: 'Avoid zone (routing hard no-go): official Defence, prohibited area, or open/unremediated mine shaft',
    general: 'Mapped area does not grant access permission: check official tenure, landholder, and Fossicking Act rules'
  });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Classify a verbatim tenure string into its standing legal/safety notice.
     Never hides or rewrites the official tenure class; always uses amber styling. */
  function classifyTenure(verbatimLabel) {
    var raw = String(verbatimLabel || '').trim();
    var lc = raw.toLowerCase();
    if (!raw) {
      return {
        kind: 'unknown',
        verbatim: 'Unverified tenure',
        notice: NOTICES.general,
        color: TENURE_STYLES.strokeHex,
        nonDismissible: true
      };
    }
    if (/fossick|gpa|general permission area/.test(lc)) {
      return {
        kind: 'gpa',
        verbatim: raw,
        notice: NOTICES.gpa,
        color: TENURE_STYLES.strokeHex,
        nonDismissible: true
      };
    }
    if (/national park|conservation park|nature reserve|regional park|state forest|timber reserve|forest reserve|flora reserve|karst|wilderness|world heritage|npws|qpws|protected|reserve|marine park/.test(lc)) {
      return {
        kind: 'protected',
        verbatim: raw,
        notice: NOTICES.protected,
        color: TENURE_STYLES.strokeHex,
        nonDismissible: true
      };
    }
    if (/freehold|private|lease|pastoral|crown lease|western lands|perpetual|term lease|grazing|mining lease|exploration/.test(lc)) {
      return {
        kind: 'private_or_lease',
        verbatim: raw,
        notice: NOTICES.privateLease,
        color: TENURE_STYLES.strokeHex,
        nonDismissible: true
      };
    }
    return {
      kind: 'other_tenure',
      verbatim: raw,
      notice: NOTICES.privateLease + ' — ' + NOTICES.general,
      color: TENURE_STYLES.strokeHex,
      nonDismissible: true
    };
  }

  /* Attribution hard rule: every dataset/record must have a confirmed licence, source, and data-as-of date.
     Unverified licence stays hidden (returns link-only descriptor, renderable = false). */
  function hasVerifiedLicence(rec) {
    return !!(rec && rec.source && rec.licence && String(rec.licence).trim() && !/unverified|unknown|tbc/i.test(String(rec.licence)));
  }

  function formatAttribution(rec) {
    if (!rec) return '';
    if (!hasVerifiedLicence(rec)) {
      var lnk = rec.url ? ' <a href="' + esc(rec.url) + '" target="_blank" rel="noopener">Official link</a>' : '';
      return '<span class="gf-attr-hidden">Licence unverified — hidden from map.' + lnk + '</span>';
    }
    var asof = rec.asOf || 'live';
    if (asof === 'live') asof = 'live service (read when the layer is shown)';
    // 20261227b M2: each row names its dataset so a list of sources is not a column of identical "Source ▸" rows
    return '<details class="gf-src"><summary><span class="gf-src-name">' + esc(rec.name || rec.source) + '</span> · Source ▸</summary><div class="gf-src-body">' +
      '<b>' + esc(rec.name || rec.source) + '</b><br>' +
      'Credit: ' + esc(rec.source) + '<br>' +
      'Licence: ' + (rec.licenceUrl ? '<a href="' + esc(rec.licenceUrl) + '" target="_blank" rel="noopener">' + esc(rec.licence) + '</a>' : esc(rec.licence)) + '<br>' +
      'Data as of: ' + esc(asof) +
      (rec.url ? '<br><a href="' + esc(rec.url) + '" target="_blank" rel="noopener">Dataset record</a>' : '') +
      '</div></details>';
  }

  /* Geometry helpers for Avoid routing check (pure client-side, no network, no polling). */
  function segIntersect(p1, p2, p3, p4) {
    var d = (p4[1] - p3[1]) * (p2[0] - p1[0]) - (p4[0] - p3[0]) * (p2[1] - p1[1]);
    if (!d) return false;
    var ua = ((p4[0] - p3[0]) * (p1[1] - p3[1]) - (p4[1] - p3[1]) * (p1[0] - p3[0])) / d;
    var ub = ((p2[0] - p1[0]) * (p1[1] - p3[1]) - (p2[1] - p1[1]) * (p1[0] - p3[0])) / d;
    return ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1;
  }

  function pointInRing(pt, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) {
        inside = !inside;
      }
    }
    return inside;
  }

  function pointInGeom(pt, geom) {
    if (!geom) return false;
    var polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (var p = 0; p < polys.length; p++) {
      var pl = polys[p];
      if (!pointInRing(pt, pl[0])) continue;
      var inHole = false;
      for (var h = 1; h < pl.length; h++) {
        if (pointInRing(pt, pl[h])) { inHole = true; break; }
      }
      if (!inHole) return true;
    }
    return false;
  }

  function lineHitsGeom(coords, geom) {
    if (!geom || !coords || !coords.length) return false;
    for (var k = 0; k < coords.length; k++) {
      if (pointInGeom(coords[k], geom)) return true;
    }
    var polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (var p = 0; p < polys.length; p++) {
      var ring = polys[p][0];
      for (var i = 0; i < coords.length - 1; i++) {
        for (var r = 0; r < ring.length - 1; r++) {
          if (segIntersect(coords[i], coords[i + 1], ring[r], ring[r + 1])) return true;
        }
      }
    }
    return false;
  }

  function checkAvoidIntersection(coords, avoidGeojson) {
    if (!avoidGeojson || !avoidGeojson.features || !coords || !coords.length) {
      return { blocked: false, hits: [] };
    }
    var hits = [];
    for (var i = 0; i < avoidGeojson.features.length; i++) {
      var f = avoidGeojson.features[i];
      if (lineHitsGeom(coords, f.geometry)) {
        hits.push({
          name: (f.properties && (f.properties.name || f.properties.title || f.properties.category)) || 'Official Avoid zone',
          reason: (f.properties && (f.properties.reason || f.properties.category)) || 'Hard no-go zone',
          source: (f.properties && f.properties.source) || 'Official government register'
        });
      }
    }
    return { blocked: hits.length > 0, hits: hits };
  }

  /* Single-shot GPS origin lookup (never continuous background polling). */
  function getGpsOrigin(opts) {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation unavailable on this device'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          resolve({
            lon: pos.coords.longitude,
            lat: pos.coords.latitude,
            accuracy_m: Math.round(pos.coords.accuracy || 0),
            source: 'gps',
            ts: Date.now()
          });
        },
        function (err) {
          var e2 = new Error((err && err.message) || 'GPS fix declined or timed out'); e2.code = err && err.code; reject(e2);
        },
        Object.assign({ enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }, opts || {})
      );
    });
  }

  var api = {
    VERSION: VERSION,
    NO_POLLING: NO_POLLING,
    PERF_TARGETS: PERF_TARGETS,
    APP_SUITE: APP_SUITE,
    TENURE_STYLES: TENURE_STYLES,
    NOTICES: NOTICES,
    esc: esc,
    classifyTenure: classifyTenure,
    hasVerifiedLicence: hasVerifiedLicence,
    formatAttribution: formatAttribution,
    pointInGeom: pointInGeom,
    checkAvoidIntersection: checkAvoidIntersection,
    getGpsOrigin: getGpsOrigin
  };

  G.gfRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
