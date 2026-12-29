/* GeoFossick Suite — Shared Core Location & Coordinate Search (v=20261229d).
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
    /* 20261228a: pasted coordinates parse reliably offline: Unicode minus / dashes become '-', surrounding brackets,
       parentheses, backticks and quotes are stripped, "lat:"/"lng:" labels and non-breaking or zero-width spaces are ignored */
    var s = raw.replace(/[​-‍﻿]/g, '').replace(/[   ]/g, ' ')
      .replace(/[−‐‑‒–—―﹘﹣－]/g, '-')
      .replace(/[′’‘‛]/g, "'").replace(/[″”“‟]/g, '"').replace(/º/g, '°')
      .replace(/[()[\]{}<>`]/g, ' ')
      .replace(/\b(lat(itude)?|lng|lon(g(itude)?)?)\s*[:=]\s*/gi, ' ')
      .trim();
    s = s.replace(/'/g, ' ').replace(/^["\s]+/, '').replace(/["\s.;]+$/, '').replace(/\s+/g, ' ').trim(); // ' -> space (minute marks are optional); outer " stripped, inner " kept for DMS seconds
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
  /* 20261227b L2: small built-in town list for typo-tolerant suggestions ("Gympei" -> Gympie), online or offline */
  var GAZ = [['Brisbane',-27.4698,153.0251],['Gold Coast',-28.0167,153.4000],['Maroochydore',-26.6556,153.0919],['Caloundra',-26.8000,153.1333],['Noosa Heads',-26.3943,153.0901],
    ['Nambour',-26.6269,152.9594],['Palmwoods',-26.6883,152.9600],['Maleny',-26.7594,152.8486],['Montville',-26.6911,152.8939],['Mapleton',-26.6247,152.8656],['Kenilworth',-26.5975,152.7303],
    ['Eumundi',-26.4772,152.9514],['Cooroy',-26.4167,152.9106],['Pomona',-26.3667,152.8556],['Gympie',-26.1900,152.6655],['Imbil',-26.4597,152.6789],['Kandanga',-26.3897,152.6739],
    ['Amamoor',-26.3489,152.6739],['Brooloo',-26.4986,152.6997],['Kilkivan',-26.0858,152.2364],['Goomeri',-26.1817,152.0703],['Tin Can Bay',-25.9167,153.0000],['Rainbow Beach',-25.9036,153.0919],
    ['Maryborough',-25.5375,152.7019],['Hervey Bay',-25.2882,152.8531],['Bundaberg',-24.8661,152.3489],['Kingaroy',-26.5408,151.8386],['Nanango',-26.6717,152.0000],['Murgon',-26.2417,151.9408],
    ['Kilcoy',-26.9431,152.5658],['Woodford',-26.9531,152.7772],['Beerwah',-26.8583,152.9603],['Landsborough',-26.8094,152.9661],['Glass House Mountains',-26.9000,152.9500],['Caboolture',-27.0833,152.9500],
    ['Toowoomba',-27.5598,151.9507],['Warwick',-28.2152,152.0352],['Stanthorpe',-28.6547,151.9336],['Ballandean',-28.8000,151.8500],['Wallangarra',-28.9200,151.9300],['Texas',-28.8536,151.1694],
    ['Inglewood',-28.4167,151.0833],['Killarney',-28.3333,152.3000],['Boonah',-27.9972,152.6833],['Beaudesert',-27.9881,152.9958],['Canungra',-28.0167,153.1667],['Tamborine Mountain',-27.9333,153.1833],
    ['Ipswich',-27.6144,152.7608],['Gatton',-27.5583,152.2758],['Esk',-27.2397,152.4214],['Rockhampton',-23.3781,150.5100],['Yeppoon',-23.1288,150.7444],['Gladstone',-23.8427,151.2555],
    ['Mackay',-21.1411,149.1861],['Townsville',-19.2590,146.8169],['Cairns',-16.9186,145.7781],['Emerald',-23.5275,148.1592],['Anakie',-23.5500,147.7500],['Rubyvale',-23.4167,147.7000],
    ['Sapphire',-23.4667,147.7167],['Longreach',-23.4422,144.2497],['Mount Isa',-20.7256,139.4927],['Charters Towers',-20.0769,146.2614],['Biggenden',-25.5106,152.0478],['Mundubbera',-25.5925,151.3000],
    ['Eidsvold',-25.3717,151.1236],['Tenterfield',-29.0491,152.0195],['Glen Innes',-29.7347,151.7369],['Inverell',-29.7764,151.1122],['Mount Hay',-23.3500,150.3900],['Mary Valley',-26.4000,152.6800]];
  function editDist(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    for (i = 0; i <= m; i++) { d[i] = [i]; }
    for (j = 0; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) for (j = 1; j <= n; j++) {
      var c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[m][n];
  }
  function fuzzyPlaces(q) {
    q = String(q || '').toLowerCase().replace(/,?\s*(qld|queensland|australia)$/, '').trim();
    if (q.length < 3) return [];
    return GAZ.map(function (g) {
      var n = g[0].toLowerCase(), pre = n.indexOf(q) === 0, d = editDist(q, n.slice(0, Math.max(q.length, Math.min(n.length, q.length + 1))));
      return { g: g, pre: pre, d: Math.min(d, editDist(q, n)) };
    }).filter(function (x) { return x.pre || x.d <= (x.g[0].length > 6 ? 2 : 1); })
      .sort(function (a, b) { return (a.pre === b.pre ? 0 : a.pre ? -1 : 1) || a.d - b.d; }).slice(0, 5)
      .map(function (x) { return { lat: x.g[1], lon: x.g[2], format: 'PLACE', formatted: formatCoords(x.g[1], x.g[2]), dms: formatDmsPair(x.g[1], x.g[2]), label: x.g[0] + ', QLD' + (x.g[0] === 'Tenterfield' || x.g[0] === 'Glen Innes' || x.g[0] === 'Inverell' ? ' (NSW)' : ''), source: 'gazetteer' }; });
  }

  function searchAddress(query, opts) {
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
        message: 'Offline — address lookup needs an internet connection. Coordinate search (-26.688, 152.960 or DMS/DDM) still works offline.' + (fuzzyPlaces(q).length ? ' Town names below come from the built-in list.' : '')
      , results: fuzzyPlaces(q) });
    }

    var url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=au&limit=5&q=' + encodeURIComponent(q);
    /* 20261229b: never wait forever on the geocoder: 10 s timeout, and the caller may pass its own AbortSignal */
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 10000);
    var sig = opts && opts.signal; if (sig && ctl) { if (sig.aborted) ctl.abort(); else sig.addEventListener('abort', function () { ctl.abort(); }); }
    return fetch(url, ctl ? { headers: { 'Accept': 'application/json' }, signal: ctl.signal } : { headers: { 'Accept': 'application/json' } })
      .then(function (r) {
        clearTimeout(to);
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
        if (!results.length) {
          var fz = fuzzyPlaces(q);
          if (fz.length) return { offline: false, fuzzy: true, results: fz, message: 'No exact match for "' + q + '". Did you mean ' + fz.map(function (x) { return x.label.replace(/, QLD.*$/, ''); }).slice(0, 3).join(', ') + '?' };
        }
        return {
          offline: false,
          results: results,
          message: results.length ? 'Found ' + results.length + ' match' + (results.length === 1 ? '' : 'es') + ' (OpenStreetMap Nominatim, ODbL 1.0).' : 'No Australian places matched "' + q + '".'
        };
      })
      .catch(function () {
        return {
          offline: true,
          results: fuzzyPlaces(q),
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
      var targetZoom = (typeof res.zoom === 'number' && isFinite(res.zoom)) ? res.zoom : Math.max(m.getZoom(), 14);
      /* A coordinate link opens directly on its pin: the popup's auto-pan would otherwise interrupt the flight. */
      if (res.source === 'deeplink') m.jumpTo({ center: [res.lon, res.lat], zoom: targetZoom, bearing: 0, pitch: 0 });
      else m.flyTo({ center: [res.lon, res.lat], zoom: targetZoom, duration: 700 });

      var attrHtml = res.source === 'nominatim' && R
        ? R.formatAttribution(NOMINATIM_ATTR)
        : res.source === 'deeplink' ? '<div class="gf-loc-attr">Opened from a coordinate link (no network lookup)</div>'
        : '<div class="gf-loc-attr">Parsed offline (' + esc(res.format) + ')</div>';

      var popDiv = document.createElement('div');
      popDiv.className = 'gf-loc-pop';
      popDiv.innerHTML =
        '<b>' + esc(res.label) + '</b>' +
        '<div class="gf-loc-coords">' + esc(res.formatted) + '<br><small>' + esc(res.dms || formatDmsPair(res.lat, res.lon)) + '</small></div>' +
        (res.permission ? "<div class='gf-loc-permission' style='color:#a85f00;font-weight:700;margin-top:6px'>Landholder's or leaseholder's permission needed</div>" : '') +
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

    /* 20261227b L2: clearing the box clears the old result list and status */
    function clearIfEmpty() { if (!input.value.trim()) { listEl.innerHTML = ''; listEl.hidden = true; statusEl.textContent = ''; } }
    input.addEventListener('input', clearIfEmpty);
    input.addEventListener('search', clearIfEmpty);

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
        if (out.isCoord || (out.results.length === 1 && !out.fuzzy)) {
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

  /* 20261228a: ?lat=&lng=&z=&label= deep links (index.html and nav.html) -> a selectResult() result */
  function deepLinkResult(d) {
    if (!d || !validBounds(d.lat, d.lon)) return null;
    var r = { lat: d.lat, lon: d.lon, zoom: d.zoom, format: 'LINK', formatted: formatCoords(d.lat, d.lon), dms: formatDmsPair(d.lat, d.lon),
      label: d.label ? String(d.label) : 'Linked location (' + formatCoords(d.lat, d.lon) + ')', source: 'deeplink' };
    if (d.permission) r.permission = true;
    return r;
  }
  function readDeepLink(search) {
    var q = new URLSearchParams(search == null ? location.search : search);
    var lat = parseFloat(q.get('lat')), lon = parseFloat(q.get('lng') || q.get('lon') || q.get('long')), z = parseFloat(q.get('z') || q.get('zoom'));
    if (!isFinite(lat) || !isFinite(lon) || !validBounds(lat, lon)) return null;
    var d = { lat: lat, lon: lon, zoom: isFinite(z) ? Math.max(3, Math.min(19, z)) : 14, label: (q.get('label') || '').slice(0, 80) };
    if (q.get('access') === 'permission') d.permission = true;
    return d;
  }

  /* 20261229d: Android app links, delivered by @capacitor/app on cold and warm starts. */
  function parseAppUrl(raw) {
    if (typeof raw !== 'string' || raw.length > 4096) return null;
    var u;
    try { u = new URL(raw); } catch (_) { return null; }
    if (u.username || u.password || u.port) return null;
    var page = null;
    if ((u.protocol === 'geofossick:' || u.protocol === 'outdooradventureoz:') && u.hostname === 'pin' && (u.pathname === '' || u.pathname === '/')) {
      page = u.protocol === 'outdooradventureoz:' ? 'nav.html' : 'index.html';
    } else if (u.protocol === 'https:' && u.hostname === 'hjviper2002-creator.github.io') {
      if (u.pathname === '/geofossick-prototype/index.html') page = 'index.html';
      else if (u.pathname === '/geofossick-prototype/nav.html') page = 'nav.html';
    }
    if (!page) return null;
    var q = u.searchParams, numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
    var lon = q.get('lng') || q.get('lon') || q.get('long');
    if (!numeric.test(q.get('lat') || '') || !numeric.test(lon || '')) return null;
    var d = readDeepLink(u.search);
    if (!d) return null;
    if ((page === 'nav.html' || G.__OAO_STANDALONE) && (d.lat < -45 || d.lat > -9 || d.lon < 112 || d.lon > 155)) return null;
    return { page: page, data: d };
  }

  function initNativeLinks() {
    var cap = G.Capacitor;
    if (!cap || typeof document === 'undefined') return;
    try { if (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform()) return; } catch (_) { return; }
    var app = cap.Plugins && cap.Plugins.App;
    if (!app || typeof app.addListener !== 'function' || typeof app.getLaunchUrl !== 'function') return;
    var here = location.pathname.split('/').pop() || 'index.html';
    if (!/^(index|nav|log|weather)\.html$/.test(here)) return;
    var KEY = 'gf-native-launch-consumed', seq = 0, warm = false, memoryConsumed = false;

    function consumed() {
      try { return memoryConsumed || sessionStorage.getItem(KEY) === '1'; } catch (_) { return memoryConsumed; }
    }
    function consume() {
      memoryConsumed = true;
      try { sessionStorage.setItem(KEY, '1'); } catch (_) {}
    }
    function open(raw) {
      var link = parseAppUrl(raw);
      if (!link) return;
      var mine = ++seq, target = G.__OAO_STANDALONE ? 'nav.html' : link.page, nav = target === 'nav.html';
      var r = deepLinkResult(link.data);
      if (!r) return;
      if (here !== target) {
        var q = new URLSearchParams({ lat: String(r.lat), lng: String(r.lon), z: String(r.zoom) });
        if (link.data.label) q.set('label', link.data.label);
        if (link.data.permission) q.set('access', 'permission');
        location.assign(target + '?' + q.toString());
        return;
      }
      (function apply(n) {
        if (mine !== seq) return;
        var ctl = nav ? G.__navLocSearch : G.__gfLocSearch;
        var ready = nav ? G.__navReady : (G.__ready && G.__hubsReady);
        if ((!ctl || !ready) && n < 300) { setTimeout(function () { apply(n + 1); }, 100); return; }
        if (!ctl) return;
        if (!nav) {
          if (location.hash !== '#map') {
            history.replaceState(null, '', location.pathname + location.search + '#map');
            G.dispatchEvent(new HashChangeEvent('hashchange'));
          }
          if (typeof G.closePanel === 'function') G.closePanel();
          var me = document.getElementById('map');
          if (me && me.scrollIntoView) me.scrollIntoView({ block: 'start' });
          ctl.selectResult(r);
          G.__gfDeepLink = link.data; G.__gfDeepLinkPinned = r;
        } else {
          if (G.gfNavGo && typeof G.gfNavGo.showLinkedPin === 'function') G.gfNavGo.showLinkedPin();
          ctl.selectResult(r);
          G.__navDeepLink = link.data;
          G.__navDeepLinkPinned = { lat: r.lat, lon: r.lon, zoom: r.zoom, label: link.data.label };
        }
      })(0);
    }
    try {
      app.addListener('appUrlOpen', function (e) {
        if (e && e.url) { warm = true; consume(); open(e.url); }
      });
    } catch (_) {}
    Promise.resolve().then(function () { return app.getLaunchUrl(); }).then(function (launch) {
      var done = consumed();
      consume();
      if (!done && !warm && launch && launch.url) open(launch.url);
    }).catch(function () {});
  }

  var locApi = {
    parseAppUrl: parseAppUrl,
    VERSION: (R && R.VERSION) || '20261229d',
    deepLinkResult: deepLinkResult,
    readDeepLink: readDeepLink,
    NOMINATIM_ATTR: NOMINATIM_ATTR,
    parseCoords: parseCoords,
    formatCoords: formatCoords,
    formatDmsPair: formatDmsPair,
    searchAddress: searchAddress,
    fuzzyPlaces: fuzzyPlaces,
    mount: mount
  };
  G.gfLocSearch = locApi;
  initNativeLinks();
  if (!G.gfSearch) G.gfSearch = locApi;
  else Object.assign(G.gfSearch, locApi);
})(typeof window !== 'undefined' ? window : globalThis);
