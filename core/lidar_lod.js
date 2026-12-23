/* GeoFossick Suite — Viewport Level-of-Detail (LOD) LiDAR & Imagery Controller
   + Verified QLD Open LiDAR Coverage & Licence Registry (v=20261223a).
   Facts verified 20 Dec 2026 against QSpatial ElevationProjectExtents, ISO 19115 metadata, and ELVIS.
   STRICT LICENCE HARD RULE:
   - Never silently serve DEM_TimeSeries_AllUsers (CC BY-NC 4.0 non-commercial) in the public build.
   - Never silently serve Stanthorpe 2023 Town or Gympie 2023 Limited Use records (hidden / link-only).
   - Flag stale QldDem epochs transparently (SC 2014, Gympie 2015, Mary Valley 2009, Stanthorpe town 2011).
   - Zero background polling. */
(function (G) {
  'use strict';

  var VERSION = '20261223a';
  var AS_OF = '2026-12-20';
  var MAX_CACHE_BYTES = 5368709120; // 5 GB unified offline budget

  /* Verified Open CC BY 4.0 QLD LiDAR Captures (checked 20 Dec 2026) */
  var OPEN_CAPTURES = [
    {
      id: 'lidar_mary2018',
      name: 'Mary River 2018 (Gympie Town)',
      bbox: [152.61, -26.24, 152.73, -26.14], // [w, s, e, n]
      gridM: 0.5,
      gridNote: '0.5 m footprint/services (metadata lists 1 m grid)',
      density: '26.76/m²',
      accuracy: '0.20 m V / 0.80 m H (68%)',
      captured: '2018',
      provider: 'Commonwealth of Australia (CSIRO) / QSpatial',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      openCommercial: true,
      elvisUrl: 'https://elevation.fsdf.org.au/',
      asof: AS_OF
    },
    {
      id: 'lidar_dumaresq2023',
      name: 'Dumaresq River Catchment 2023 (Around Stanthorpe)',
      bbox: [151.72, -28.86, 152.18, -28.45],
      excludeCenter: { lng: 151.935, lat: -28.655, radiusDeg: 0.032 }, // Town core is Limited Use 2023 / 2011 older epoch
      gridM: 0.5,
      gridNote: '0.5 m footprint (1 m COG DTM in formats)',
      density: '>16 pts/m² avg (8.0 structured)',
      accuracy: '±0.2 m V / ±0.6 m H (95%)',
      captured: 'Nov–Dec 2023',
      provider: 'State of Queensland (DNRMMRRD) / ELVIS',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      openCommercial: true,
      elvisUrl: 'https://elevation.fsdf.org.au/',
      asof: AS_OF
    },
    {
      id: 'lidar_sc2022',
      name: 'Sunshine Coast 2022',
      bbox: [152.68, -26.95, 153.16, -26.42],
      gridM: 1.0,
      gridNote: '1 m open grid (2014 capture also publishes 0.51×0.47 m pulse spacing)',
      density: '12.10 pts/m²',
      accuracy: '±0.3 m V / ±0.8 m H (95%)',
      captured: 'Jul–Aug 2022',
      provider: 'State of Queensland (DNRMMRRD) / QSpatial & ELVIS',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      openCommercial: true,
      elvisUrl: 'https://elevation.fsdf.org.au/',
      asof: AS_OF
    },
    {
      id: 'lidar_gympie2023',
      name: 'Gympie 2023 LGA (Gympie & Mary Valley)',
      bbox: [152.35, -26.55, 153.10, -25.95],
      gridM: 1.0,
      gridNote: '1 m open grid (CC BY 4.0 record; separate Limited Use record excluded)',
      density: '10.5 pts/m²',
      accuracy: '±0.2 m V / ±0.6 m H (95%)',
      captured: 'Jun–Oct 2023',
      provider: 'State of Queensland (DNRMMRRD) / QSpatial & ELVIS',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      openCommercial: true,
      elvisUrl: 'https://elevation.fsdf.org.au/',
      asof: AS_OF
    }
  ];

  /* Strictly excluded / restricted services — NEVER auto-served in public build */
  var RESTRICTED_EXCLUDED = [
    {
      id: 'dem_timeseries_allusers',
      name: 'QSpatial DEM_TimeSeries_AllUsers',
      licence: 'CC BY-NC 4.0 (Non-Commercial)',
      reason: 'Blocked from paid public build; private-build reference only.',
      url: 'https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/DEM_TimeSeries_AllUsers/ImageServer'
    },
    {
      id: 'stanthorpe_2023_town',
      name: 'Stanthorpe 2023 Town (Jun 2023)',
      licence: 'Limited Use Licence (unconfirmed open)',
      reason: 'Hidden / link-only. Around town use Dumaresq 2023 (CC BY 4.0); town QldDem is stale 2011 epoch.',
      url: 'https://elevation.fsdf.org.au/'
    },
    {
      id: 'gympie_2023_limited',
      name: 'Gympie 2023 (second metadata record)',
      licence: 'Limited Use Licence',
      reason: 'Excluded; CC BY 4.0 Gympie 2023 record and Mary River 2018 (0.5 m) used instead.',
      url: 'https://elevation.fsdf.org.au/'
    }
  ];

  /* Stale QldDem epoch warnings by area */
  var QLDDEM_STALE_EPOCHS = [
    { area: 'Sunshine Coast', bbox: [152.68, -26.95, 153.16, -26.42], servedEpoch: '2014', newestOpen: 'Sunshine Coast 2022 (1 m, CC BY 4.0)' },
    { area: 'Gympie', bbox: [152.58, -26.28, 152.78, -26.10], servedEpoch: '2015', newestOpen: 'Mary River 2018 (0.5 m) & Gympie 2023 (1 m)' },
    { area: 'Mary Valley', bbox: [152.45, -26.55, 152.85, -26.28], servedEpoch: '2009', newestOpen: 'Gympie 2023 LGA (1 m, CC BY 4.0)' },
    { area: 'Stanthorpe town', bbox: [151.88, -28.70, 151.99, -28.60], servedEpoch: '2011', newestOpen: 'Dumaresq 2023 (0.5 m) surrounds town; 2023 Town is Limited Use' }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function inBbox(lng, lat, bb) {
    return lng >= bb[0] && lng <= bb[2] && lat >= bb[1] && lat <= bb[3];
  }

  function capturesForPoint(lng, lat) {
    var hits = [];
    for (var i = 0; i < OPEN_CAPTURES.length; i++) {
      var c = OPEN_CAPTURES[i];
      if (!inBbox(lng, lat, c.bbox)) continue;
      var inExcludedCore = false;
      if (c.excludeCenter) {
        var d = Math.hypot(lng - c.excludeCenter.lng, lat - c.excludeCenter.lat);
        if (d < c.excludeCenter.radiusDeg) inExcludedCore = true;
      }
      hits.push({ capture: c, inExcludedCore: inExcludedCore });
    }
    hits.sort(function (a, b) {
      if (a.inExcludedCore !== b.inExcludedCore) return a.inExcludedCore ? 1 : -1;
      return a.capture.gridM - b.capture.gridM;
    });
    return hits;
  }

  function staleWarningForPoint(lng, lat) {
    for (var i = 0; i < QLDDEM_STALE_EPOCHS.length; i++) {
      if (inBbox(lng, lat, QLDDEM_STALE_EPOCHS[i].bbox)) return QLDDEM_STALE_EPOCHS[i];
    }
    return null;
  }

  /* Truthful elevation source (C1, 20261223a): only claim 1 m when a real 1 m DEM source is loaded. */
  function activeDemIs1m() {
    var d = G.GF_DEM_1M;
    return !!(d && typeof d === 'object' && d.tiles && d.active !== false && /(^|\D)(0\.5|1) ?m/i.test(String(d.label || '') + ' ' + String(d.res || '')));
  }
  function activeDemLabel() {
    return activeDemIs1m() ? String(G.GF_DEM_1M.label || '1 m LiDAR DEM') : 'AWS Terrarium 30 m DEM';
  }

  function computeLodTier(zoom) {
    if (zoom >= 13.5) {
      return { tier: 2, label: 'LOD 2 · Fine', detail: 'Fine viewport relief from the AWS Terrarium 30 m DEM', exag: 1.55 };
    }
    if (zoom >= 10.0) {
      return { tier: 1, label: 'LOD 1 · Corridor', detail: 'Corridor relief & state imagery streaming', exag: 1.4 };
    }
    return { tier: 0, label: 'LOD 0 · Regional', detail: 'Coarse 30 m DEM overview (saving cache & GPU)', exag: 1.2 };
  }

  function mount(opts) {
    opts = opts || {};
    var getMap = typeof opts.map === 'function' ? opts.map : function () { return opts.map; };
    var container = opts.container || document.body;

    var prevBadge = document.getElementById('gf-lod-badge');
    if (prevBadge && prevBadge.parentNode) prevBadge.parentNode.removeChild(prevBadge);
    var prevPop = document.getElementById('gf-lod-pop');
    if (prevPop && prevPop.parentNode) prevPop.parentNode.removeChild(prevPop);

    var badge = document.createElement('button');
    badge.id = 'gf-lod-badge';
    badge.type = 'button';
    badge.className = 'gf-lod-badge';
    badge.setAttribute('aria-expanded', 'false');
    badge.title = 'Viewport LOD & Verified Open QLD LiDAR Coverage Registry (click for details & licences)';
    badge.innerHTML = '<span class="gf-lod-dot"></span><span class="gf-lod-txt">LOD · Checking viewport…</span>';

    var pop = document.createElement('div');
    pop.id = 'gf-lod-pop';
    pop.className = 'gf-lod-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'LiDAR Coverage, LOD Streaming & Licence Registry');
    pop.hidden = true;

    container.appendChild(badge);
    container.appendChild(pop);

    var lastState = null;

    function renderPopover() {
      var m = getMap();
      if (!m) return;
      var c = m.getCenter();
      var z = m.getZoom();
      var lod = computeLodTier(z);
      var hits = capturesForPoint(c.lng, c.lat);
      var stale = staleWarningForPoint(c.lng, c.lat);
      var hasLocal1m = activeDemIs1m();

      var html =
        '<div class="gf-lod-pop-hd">' +
          '<b>LiDAR Coverage &amp; LOD Registry</b>' +
          '<button type="button" class="gf-lod-x" aria-label="Close">×</button>' +
        '</div>' +
        '<div class="gf-lod-sec">' +
          '<div class="gf-lod-kv"><span>Active Viewport:</span> <b>' + esc(lod.label) + '</b> (z' + z.toFixed(1) + ')</div>' +
          '<div class="gf-lod-note">' + esc(lod.detail) + ' · Active elevation source: <b>' + esc(activeDemLabel()) + '</b>' + (hasLocal1m ? '' : ' (no 1 m LiDAR loaded on this device; open captures below are listed for reference only)') + '</div>' +
          '<div id="gf-lod-budget" class="gf-lod-note">Cache budget: ≤ 5.0 GB unified suite cap</div>' +
        '</div>';

      if (hits.length) {
        html += '<div class="gf-lod-sec"><div class="gf-lod-sub">Open captures here (CC BY 4.0, reference only: not loaded)</div>';
        hits.forEach(function (h) {
          var cap = h.capture;
          html += '<div class="gf-lod-card">' +
            '<div class="gf-lod-ctitle">' + esc(cap.name) + ' <span class="gf-lod-pill">' + cap.gridM + ' m</span></div>' +
            '<div class="gf-lod-cmeta">' +
              'Density: ' + esc(cap.density) + ' · Acc: ' + esc(cap.accuracy) + '<br>' +
              'Captured: ' + esc(cap.captured) + ' · <b>' + esc(cap.licence) + '</b> · Checked ' + esc(cap.asof) +
              (h.inExcludedCore ? '<br><span class="gf-lod-warn">⚠ Town core excluded: Stanthorpe 2023 Town is Limited Use (hidden). Dumaresq 2023 surrounds town (~4 km).</span>' : '') +
            '</div>' +
          '</div>';
        });
        html += '</div>';
      } else {
        html += '<div class="gf-lod-sec"><div class="gf-lod-note">No verified 0.5–1 m QLD LiDAR capture overlaps the viewport centre; using 30 m AWS Terrarium DEM.</div></div>';
      }

      if (stale) {
        html += '<div class="gf-lod-sec gf-lod-stale">' +
          '<b>⚠ Stale QldDem Epoch Flag (' + esc(stale.area) + '):</b> ' +
          'QSpatial <code>QldDem</code> currently serves the <b>' + esc(stale.servedEpoch) + '</b> epoch here (unconfirmed catalogue licence) rather than ' + esc(stale.newestOpen) + '.' +
        '</div>';
      }

      html += '<div class="gf-lod-sec"><div class="gf-lod-sub">Strictly Excluded (Licence Hard Rule)</div>';
      RESTRICTED_EXCLUDED.forEach(function (ex) {
        html += '<div class="gf-lod-ex">' +
          '<b>' + esc(ex.name) + '</b> — <span>' + esc(ex.licence) + '</span>: ' + esc(ex.reason) +
        '</div>';
      });
      html += '<div class="gf-lod-note" style="margin-top:6px">Open point clouds (LAS 1.4) &amp; 1 m COG tiles via <a href="https://elevation.fsdf.org.au/" target="_blank" rel="noopener">Geoscience Australia ELVIS</a> (manual order, 15 GB cap). Data verified ' + AS_OF + '.</div></div>';

      pop.innerHTML = html;
      var x = pop.querySelector('.gf-lod-x');
      if (x) x.onclick = function () { pop.hidden = true; badge.setAttribute('aria-expanded', 'false'); };

      // One-shot cache budget check when user opens popover (never polled)
      if (navigator.storage && navigator.storage.estimate) {
        navigator.storage.estimate().then(function (est) {
          var el = document.getElementById('gf-lod-budget');
          if (!el || !est) return;
          var usedMb = ((est.usage || 0) / (1024 * 1024)).toFixed(1);
          var pct = Math.min(100, ((est.usage || 0) / MAX_CACHE_BYTES) * 100).toFixed(2);
          el.textContent = 'Offline storage: ' + usedMb + ' MB used of 5,120 MB budget (' + pct + '%)';
        }).catch(function () {});
      }
    }

    function updateViewport() {
      var m = getMap();
      if (!m || !m.getCenter) return;
      var c = m.getCenter();
      var z = m.getZoom();
      var lod = computeLodTier(z);
      var hits = capturesForPoint(c.lng, c.lat);
      var best = hits.length ? hits[0] : null;
      // C1 (20261223a): the badge names the elevation source actually rendering. Open 1 m captures are
      // reference-only ("not loaded") unless a real 1 m DEM source (window.GF_DEM_1M) is loaded and active.
      var txt = lod.label + ' · ' + (activeDemIs1m() ? activeDemLabel() : '30 m DEM');
      if (best && !best.inExcludedCore && !activeDemIs1m()) {
        txt += ' · ' + best.capture.name.split(' (')[0] + ' ' + best.capture.gridM + ' m not loaded';
      } else if (best && best.inExcludedCore) {
        txt += ' · Stanthorpe town (2023 Ltd Use hidden · 2011 stale)';
      }
      badge.title = 'Active elevation source: ' + activeDemLabel() + '. Tap for the open LiDAR coverage & licence registry.';
      var tEl = badge.querySelector('.gf-lod-txt');
      if (tEl) tEl.textContent = txt;
      badge.dataset.lodTier = String(lod.tier);

      // Viewport-aware LOD terrain exaggeration tuning when terrain is active (zero extra requests)
      try {
        if (m.getTerrain && m.getTerrain()) {
          var curExag = m.getTerrain().exaggeration;
          if (Math.abs((curExag || 1.4) - lod.exag) > 0.05 && !(G.gfDeep3D && G.gfDeep3D.isActive())) {
            m.setTerrain({ source: m.getSource('dem') ? 'dem' : 'dem-src', exaggeration: lod.exag });
          }
        }
      } catch (_) {}

      lastState = { lod: lod, center: [c.lng, c.lat], zoom: z, hits: hits, stale: staleWarningForPoint(c.lng, c.lat) };
      if (!pop.hidden) renderPopover();
    }

    badge.addEventListener('click', function () {
      var open = pop.hidden;
      pop.hidden = !open;
      badge.setAttribute('aria-expanded', String(open));
      if (open) renderPopover();
    });

    var timer = null;
    function scheduleUpdate() {
      clearTimeout(timer);
      timer = setTimeout(updateViewport, 180);
    }

    function bindMap() {
      var m = getMap();
      if (!m || !m.on) return;
      m.on('moveend', scheduleUpdate);
      m.on('zoomend', scheduleUpdate);
      if (m.loaded && m.loaded()) updateViewport();
      else m.once('load', updateViewport);
    }
    bindMap();

    return {
      VERSION: VERSION,
      OPEN_CAPTURES: OPEN_CAPTURES,
      RESTRICTED_EXCLUDED: RESTRICTED_EXCLUDED,
      QLDDEM_STALE_EPOCHS: QLDDEM_STALE_EPOCHS,
      capturesForPoint: capturesForPoint,
      staleWarningForPoint: staleWarningForPoint,
      updateViewport: updateViewport,
      getState: function () { return lastState; },
      onBaseChanged: function () { scheduleUpdate(); }
    };
  }

  G.gfLidarLOD = {
    VERSION: VERSION,
    OPEN_CAPTURES: OPEN_CAPTURES,
    RESTRICTED_EXCLUDED: RESTRICTED_EXCLUDED,
    QLDDEM_STALE_EPOCHS: QLDDEM_STALE_EPOCHS,
    capturesForPoint: capturesForPoint,
    staleWarningForPoint: staleWarningForPoint,
    activeDemIs1m: activeDemIs1m,
    activeDemLabel: activeDemLabel,
    mount: mount
  };
})(typeof window !== 'undefined' ? window : globalThis);
