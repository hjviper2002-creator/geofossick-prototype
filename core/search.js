/* GeoFossick Suite — Shared Core Location & Coordinate Search (v=20261224b).
   Used by GeoFossick (index.html) and Outdoor Adventure Oz (nav.html).
   - Coordinate parsing (Decimal Degrees, DMS, DDM): 100% offline, instant.
   - Address / place search: user-triggered on Submit/Enter ONLY (zero background polling or keystroke spam),
     using OpenStreetMap Nominatim (ODbL 1.0) with graceful offline handling. */
(function (G) {
  'use strict';

  var R = G.gfRules;
  var esc = (R && R.esc) || function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  var NOMINATIM_ATTR = {
    name: 'OpenStreetMap Nominatim Geocoder',
    source: '© OpenStreetMap contributors (Nominatim)',
    licence: 'ODbL 1.0',
    licenceUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    asOf: 'live',
    url: 'https://nominatim.openstreetmap.org/'
  };

  function validBounds(lat, lon) {
    return typeof lat === 'number' && typeof lon === 'number' &&
      !isNaN(lat) && !isNaN(lon) &&
      lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  }

  function applyHemisphere(val, hemi) {
    if (!hemi) return val;
    var h = hemi.toUpperCase();
    var abs = Math.abs(val);
    return (h === 'S' || h === 'W') ? -abs : abs;
  }

  function toDms(deg, posHemi, negHemi) {
    var hemi = deg < 0 ? negHemi : posHemi;
    var a = Math.abs(deg);
    var d = Math.floor(a);
    var mFloat = (a - d) * 60;
    var m = Math.floor(mFloat);
    var s = ((mFloat - m) * 60).toFixed(1);
    return d + '°' + m + "'" + s + '"' + hemi;
  }

  function formatCoords(lat, lon) {
    return lat.toFixed(5) + ', ' + lon.toFixed(5);
  }

  function formatDmsPair(lat, lon) {
    return toDms(lat, 'N', 'S') + ' ' + toDms(lon, 'E', 'W');
  }

  /* Parse Decimal Degrees, DMS, or DDM coordinates offline.
     Examples:
       -26.688, 152.960
       26.688 S, 152.960 E
       26°41'16.8"S 152°57'36"E
       26 41.28 S 152 57.6 E
  */
  function parseCoords(raw) {
    if (!raw || typeof raw !== 'string') return null;
    var s = raw.trim().replace(/[′’]/g, "'").replace(/[″”]/g, '"').replace(/º/g, '°');
    if (!s) return null;

    // 1. DMS: 26°41'16.8"S 152°57'36"E  (or with d/m/s or spaces)
    var dmsRe = /^\s*([+-]?\d{1,2})\s*[°d\s]\s*(\d{1,2})\s*['m\s]\s*(\d{1,2}(?:\.\d+)?)\s*["s]?\s*([NS])?[\s,;]+([+-]?\d{1,3})\s*[°d\s]\s*(\d{1,2})\s*['m\s]\s*(\d{1,2}(?:\.\d+)?)\s*["s]?\s*([EW])?\s*$/i;
    var m = s.match(dmsRe);
    if (m) {
      var d1 = parseFloat(m[1]), m1 = parseFloat(m[2]), s1 = parseFloat(m[3]);
      var d2 = parseFloat(m[5]), m2 = parseFloat(m[6]), s2 = parseFloat(m[7]);
      if (m1 < 60 && s1 < 60 && m2 < 60 && s2 < 60) {
        var lat = (d1 < 0 ? -1 : 1) * (Math.abs(d1) + m1 / 60 + s1 / 3600);
        var lon = (d2 < 0 ? -1 : 1) * (Math.abs(d2) + m2 / 60 + s2 / 3600);
        lat = applyHemisphere(lat, m[4]);
        lon = applyHemisphere(lon, m[8]);
        if (validBounds(lat, lon)) {
          return {
            lat: lat, lon: lon, format: 'DMS',
            formatted: formatCoords(lat, lon),
            dms: formatDmsPair(lat, lon),
            label: 'Coordinates (' + formatCoords(lat, lon) + ')',
            source: 'offline_coords'
          };
        }
      }
    }

    // 2. DDM (Degrees Decimal Minutes): 26 41.28 S 152 57.6 E or 26°41.28'S, 152°57.6'E
    var ddmRe = /^\s*([+-]?\d{1,2})\s*[°d\s]\s*(\d{1,2}(?:\.\d+)?)\s*['m]?\s*([NS])[\s,;]+([+-]?\d{1,3})\s*[°d\s]\s*(\d{1,2}(?:\.\d+)?)\s*['m]?\s*([EW])\s*$/i;
    m = s.match(ddmRe);
    if (m) {
      var dd1 = parseFloat(m[1]), dm1 = parseFloat(m[2]);
      var dd2 = parseFloat(m[4]), dm2 = parseFloat(m[5]);
      if (dm1 < 60 && dm2 < 60) {
        var lat2 = applyHemisphere(Math.abs(dd1) + dm1 / 60, m[3]);
        var lon2 = applyHemisphere(Math.abs(dd2) + dm2 / 60, m[6]);
        if (validBounds(lat2, lon2)) {
          return {
            lat: lat2, lon: lon2, format: 'DDM',
            formatted: formatCoords(lat2, lon2),
            dms: formatDmsPair(lat2, lon2),
            label: 'Coordinates (' + formatCoords(lat2, lon2) + ')',
            source: 'offline_coords'
          };
        }
      }
    }

    // 3. Decimal Degrees: -26.688, 152.960 | 26.688 S, 152.960 E | S 26.688 E 152.960
    var ddRe = /^\s*([NS])?\s*([+-]?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?[\s,;]+([EW])?\s*([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i;
    m = s.match(ddRe);
    if (m) {
      var hLat = m[1] || m[3] || '';
      var hLon = m[4] || m[6] || '';
      var lat3 = applyHemisphere(parseFloat(m[2]), hLat);
      var lon3 = applyHemisphere(parseFloat(m[5]), hLon);
      if (validBounds(lat3, lon3)) {
        return {
          lat: lat3, lon: lon3, format: 'DD',
          formatted: formatCoords(lat3, lon3),
          dms: formatDmsPair(lat3, lon3),
          label: 'Coordinates (' + formatCoords(lat3, lon3) + ')',
          source: 'offline_coords'
        };
      }
    }

    return null;
  }

  /* User-triggered address search via OpenStreetMap Nominatim (AU-scoped, no polling). */
  function searchAddress(query) {
    var q = String(query || '').trim();
    if (!q) return Promise.resolve({ offline: false, results: [], message: 'Enter an address, town, or coordinates.' });

    var parsed = parseCoords(q);
    if (parsed) {
      return Promise.resolve({ offline: false, isCoord: true, results: [parsed], message: 'Parsed ' + parsed.format + ' coordinates offline.' });
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Promise.resolve({
        offline: true,
        results: [],
        message: 'Offline — address lookup needs an internet connection. Coordinate search (-26.688, 152.960 or DMS/DDM) still works offline.'
      });
    }

    var url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=au&limit=5&q=' + encodeURIComponent(q);
    return fetch(url, { headers: { 'Accept': 'application/json' } })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (arr) {
        var results = (Array.isArray(arr) ? arr : []).map(function (item) {
          var lat = parseFloat(item.lat), lon = parseFloat(item.lon);
          return {
            lat: lat,
            lon: lon,
            format: 'ADDRESS',
            formatted: formatCoords(lat, lon),
            dms: formatDmsPair(lat, lon),
            label: item.display_name || q,
            source: 'nominatim'
          };
        }).filter(function (x) { return validBounds(x.lat, x.lon); });
        return {
          offline: false,
          results: results,
          message: results.length ? 'Found ' + results.length + ' match' + (results.length === 1 ? '' : 'es') + ' (OpenStreetMap Nominatim, ODbL 1.0).' : 'No Australian places matched "' + q + '".'
        };
      })
      .catch(function () {
        return {
          offline: true,
          results: [],
          message: 'Address lookup unavailable (offline or service busy). Coordinate search still works offline.'
        };
      });
  }

  /* Mount shared Location & Coordinate Search UI into a container. */
  function mount(opts) {
    var container = typeof opts.container === 'string' ? document.querySelector(opts.container) : opts.container;
    if (!container) return null;
    var getMap = typeof opts.map === 'function' ? opts.map : function () { return opts.map || window.map || window.navMap; };
    var activeMarker = null;
    var activePopup = null;

    container.innerHTML =
      '<form class="gf-loc-form" autocomplete="off">' +
        '<input type="search" class="gf-loc-input" placeholder="Address, town, or coords (-26.688, 152.960)…" aria-label="Search address or coordinates">' +
        '<button type="submit" class="gf-loc-go">Go</button>' +
      '</form>' +
      '<div class="gf-loc-status" aria-live="polite"></div>' +
      '<ul class="gf-loc-results" hidden></ul>';

    var form = container.querySelector('.gf-loc-form');
    var input = container.querySelector('.gf-loc-input');
    var statusEl = container.querySelector('.gf-loc-status');
    var listEl = container.querySelector('.gf-loc-results');

    function dismissMarker() {
      if (activePopup) { activePopup.remove(); activePopup = null; }
      if (activeMarker) { activeMarker.remove(); activeMarker = null; }
    }

    function selectResult(res) {
      var m = getMap();
      if (!m || !validBounds(res.lat, res.lon)) return;
      dismissMarker();
      m.flyTo({ center: [res.lon, res.lat], zoom: Math.max(m.getZoom(), 14), duration: 700 });

      var attrHtml = res.source === 'nominatim' && R
        ? R.formatAttribution(NOMINATIM_ATTR)
        : '<div class="gf-loc-attr">Parsed offline (' + esc(res.format) + ')</div>';

      var popDiv = document.createElement('div');
      popDiv.className = 'gf-loc-pop';
      popDiv.innerHTML =
        '<b>' + esc(res.label) + '</b>' +
        '<div class="gf-loc-coords">' + esc(res.formatted) + '<br><small>' + esc(res.dms || formatDmsPair(res.lat, res.lon)) + '</small></div>' +
        '<div class="gf-loc-pop-acts">' +
          (opts.showRouteHere ? '<button type="button" class="gf-loc-act-route">Route here</button>' : '') +
          '<button type="button" class="gf-loc-act-dismiss">Dismiss marker</button>' +
        '</div>' +
        attrHtml;

      activePopup = new maplibregl.Popup({ maxWidth: '280px', closeOnClick: false })
        .setLngLat([res.lon, res.lat])
        .setDOMContent(popDiv)
        .addTo(m);

      activeMarker = new maplibregl.Marker({ color: '#c92a2a' })
        .setLngLat([res.lon, res.lat])
        .addTo(m);

      var disBtn = popDiv.querySelector('.gf-loc-act-dismiss');
      if (disBtn) disBtn.addEventListener('click', dismissMarker);

      var rtBtn = popDiv.querySelector('.gf-loc-act-route');
      if (rtBtn && typeof opts.onRouteHere === 'function') {
        rtBtn.addEventListener('click', function () {
          opts.onRouteHere(res);
        });
      }

      if (typeof opts.onSelect === 'function') opts.onSelect(res);
      listEl.hidden = true;
      statusEl.textContent = 'Centred on ' + res.formatted + ' (' + res.format + ').';
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = input.value.trim();
      if (!q) { statusEl.textContent = 'Enter coordinates or an Australian address.'; listEl.hidden = true; return; }
      statusEl.textContent = 'Searching…';
      listEl.hidden = true;
      searchAddress(q).then(function (out) {
        statusEl.textContent = out.message || '';
        if (!out.results || !out.results.length) {
          listEl.innerHTML = '';
          listEl.hidden = true;
          return;
        }
        if (out.isCoord || out.results.length === 1) {
          selectResult(out.results[0]);
          return;
        }
        listEl.innerHTML = out.results.map(function (r, idx) {
          return '<li><button type="button" data-idx="' + idx + '"><b>' + esc(r.label) + '</b><span>' + esc(r.formatted) + '</span></button></li>';
        }).join('');
        listEl.hidden = false;
        listEl.onclick = function (ev) {
          var btn = ev.target.closest('button[data-idx]');
          if (!btn) return;
          var item = out.results[Number(btn.dataset.idx)];
          if (item) selectResult(item);
        };
      });
    });

    return {
      dismissMarker: dismissMarker,
      selectResult: selectResult,
      search: function (q) {
        input.value = q;
        form.dispatchEvent(new Event('submit', { cancelable: true }));
      }
    };
  }

  var locApi = {
    VERSION: (R && R.VERSION) || '20261224b',
    NOMINATIM_ATTR: NOMINATIM_ATTR,
    parseCoords: parseCoords,
    formatCoords: formatCoords,
    formatDmsPair: formatDmsPair,
    searchAddress: searchAddress,
    mount: mount
  };
  G.gfLocSearch = locApi;
  if (!G.gfSearch) G.gfSearch = locApi;
  else Object.assign(G.gfSearch, locApi);
})(typeof window !== 'undefined' ? window : globalThis);
