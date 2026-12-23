/* GeoFossick Suite — Shared Survey Sheet Quick-Switch Base-Layer Rail (v=20261224a).
   Used by both GeoFossick (index.html) and Outdoor Adventure Oz (nav.html).
   - Compact Survey Sheet margin icon-tab rail on the map frame edge.
   - Single tap on Cycle button (or active tab) advances through base modes.
   - Long-press (450 ms) or Shift+click steps back one mode.
   - Displays a transient Survey Sheet pill badge with active layer name, resolution, and source/licence.
   - Zero background polling. */
(function (G) {
  'use strict';

  var VERSION = '20261224a';

  var DEFAULT_MODES = [
    {
      id: 'sat',
      baseId: 'sat',
      label: 'Sat',
      title: 'Satellite (Esri World Imagery)',
      icon: '🛰',
      res: '~0.3–1 m imagery',
      source: 'Esri World Imagery',
      licence: 'Display with attribution (no offline redistribution)'
    },
    {
      id: 'otm',
      baseId: 'otm',
      label: 'Topo',
      title: 'OpenTopoMap (contours & topo)',
      icon: '🗺',
      res: '1:25k–50k contours',
      source: 'OpenStreetMap / OpenTopoMap / SRTM',
      licence: 'ODbL 1.0 / CC-BY-SA'
    },
    {
      id: 'qrel',
      baseId: 'qrel',
      label: 'Relief',
      title: 'QLD Relief basemap',
      icon: '⛰',
      res: 'Statewide shaded relief',
      source: 'State of Queensland (DNRMMRRD)',
      licence: 'CC BY 4.0'
    },
    {
      id: 'dem',
      baseId: 'dem',
      label: 'Hillshade 30 m',
      title: 'Hillshade (30 m) — AWS Terrarium 30 m DEM, live terrain shading',
      icon: '◩',
      res: 'AWS Terrarium 30 m DEM',
      source: 'Mapzen/AWS Terrarium 30 m DEM (no 1 m LiDAR loaded)',
      licence: 'Open / CC BY 4.0',
      hillshadeExag: 0.55
    },
    {
      id: 'slope',
      baseId: 'dem',
      label: 'Slope',
      title: 'Slope & Micro-Relief Emphasis (live DEM)',
      icon: '📐',
      res: 'Slope shading from AWS Terrarium 30 m DEM',
      source: 'AWS Terrarium 30 m DEM (on-device slope shading)',
      licence: 'Open / CC BY 4.0',
      hillshadeExag: 0.92,
      slopeMode: true
    },
    {
      id: 'qaer',
      baseId: 'qaer',
      label: 'Aerial',
      title: 'QLD State Aerial Imagery',
      icon: '✈',
      res: '0.1–0.5 m QLD State imagery',
      source: 'State of Queensland (LatestStateProgram)',
      licence: 'CC BY 4.0'
    }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function mount(opts) {
    opts = opts || {};
    var getMap = typeof opts.map === 'function' ? opts.map : function () { return opts.map; };
    var onSelectBase = opts.setBase || function () {};
    var getBaseId = opts.getBaseId || function () { return 'sat'; };
    var modes = (opts.modes && opts.modes.length) ? opts.modes : DEFAULT_MODES;
    var container = opts.container || document.body;

    // Remove existing rail if re-mounted
    var prev = document.getElementById('gf-quick-rail');
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);
    var prevPill = document.getElementById('gf-base-pill');
    if (prevPill && prevPill.parentNode) prevPill.parentNode.removeChild(prevPill);

    var activeIdx = 0;
    var curBase = getBaseId();
    for (var i = 0; i < modes.length; i++) {
      if (modes[i].baseId === curBase && !modes[i].slopeMode) { activeIdx = i; break; }
    }

    var rail = document.createElement('div');
    rail.id = 'gf-quick-rail';
    rail.className = 'gf-quick-rail';
    rail.setAttribute('role', 'toolbar');
    rail.setAttribute('aria-label', 'Quick-switch base layers (tap to cycle, long-press or Shift+click to step back)');

    var cycleBtn = document.createElement('button');
    cycleBtn.type = 'button';
    cycleBtn.className = 'gf-qr-cycle';
    cycleBtn.title = 'Tap: next base layer · Long-press or Shift+click: previous';
    cycleBtn.setAttribute('aria-label', 'Cycle base layer');
    cycleBtn.innerHTML = '<span class="gf-qr-ic">⟳</span><span class="gf-qr-lbl">Base</span>';
    rail.appendChild(cycleBtn);

    var tabEls = [];
    modes.forEach(function (m, idx) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'gf-qr-tab' + (idx === activeIdx ? ' is-active' : '');
      b.dataset.modeId = m.id;
      b.title = m.title + ' (' + m.res + ')';
      b.setAttribute('aria-pressed', idx === activeIdx ? 'true' : 'false');
      b.innerHTML = '<span class="gf-qr-ic">' + esc(m.icon) + '</span><span class="gf-qr-lbl">' + esc(m.label) + '</span>';
      rail.appendChild(b);
      tabEls.push(b);
    });

    var pill = document.createElement('div');
    pill.id = 'gf-base-pill';
    pill.className = 'gf-base-pill';
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    pill.hidden = true;

    container.appendChild(rail);
    // 20261224a: publish the rail width so neighbours (GeoFossick 3D button) never overlap it
    var syncW = function () { if (rail.offsetWidth) document.documentElement.style.setProperty('--gf-rail-w', rail.offsetWidth + 'px'); };
    if (window.ResizeObserver) new ResizeObserver(syncW).observe(rail); setTimeout(syncW, 0);
    container.appendChild(pill);

    var pillTimer = null;
    function showPill(mode, dirNote) {
      if (!mode) return;
      pill.hidden = false;
      pill.innerHTML =
        '<div class="gf-bp-head">' +
          '<span class="gf-bp-title">' + esc(mode.title) + '</span>' +
          '<span class="gf-bp-res">' + esc(mode.res) + '</span>' +
        '</div>' +
        '<div class="gf-bp-meta">' +
          esc(mode.source) + ' · <b>' + esc(mode.licence) + '</b>' +
          (dirNote ? ' · <i>' + esc(dirNote) + '</i>' : '') +
        '</div>';
      pill.classList.add('is-shown');
      clearTimeout(pillTimer);
      pillTimer = setTimeout(function () {
        pill.classList.remove('is-shown');
        pillTimer = setTimeout(function () { pill.hidden = true; }, 220);
      }, 3400);
    }

    function applySlopeStyle(mode) {
      var m = getMap();
      if (!m || !m.getLayer) return;
      var demLayer = m.getLayer('base-dem') ? 'base-dem' : null;
      if (!demLayer) return;
      try {
        if (mode.slopeMode) {
          m.setPaintProperty(demLayer, 'hillshade-exaggeration', 0.92);
          m.setPaintProperty(demLayer, 'hillshade-shadow-color', '#2b1b0e');
          m.setPaintProperty(demLayer, 'hillshade-highlight-color', '#fff8e7');
          m.setPaintProperty(demLayer, 'hillshade-accent-color', '#9c5a18');
        } else {
          m.setPaintProperty(demLayer, 'hillshade-exaggeration', mode.hillshadeExag || 0.55);
          m.setPaintProperty(demLayer, 'hillshade-shadow-color', '#000000');
          m.setPaintProperty(demLayer, 'hillshade-highlight-color', '#ffffff');
          m.setPaintProperty(demLayer, 'hillshade-accent-color', '#000000');
        }
      } catch (_) {}
    }

    function syncUI() {
      tabEls.forEach(function (el, idx) {
        var on = idx === activeIdx;
        el.classList.toggle('is-active', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      var m = modes[activeIdx];
      // Sync radio buttons (index.html) or select (nav.html) if present
      var rad = document.querySelector('#bases input[type="radio"][value="' + m.baseId + '"]');
      if (rad && !rad.checked) rad.checked = true;
      var sel = document.getElementById('nav-base-sel');
      if (sel && sel.value !== m.baseId) sel.value = m.baseId;
    }

    function selectIndex(idx, dirNote) {
      activeIdx = ((idx % modes.length) + modes.length) % modes.length;
      var mode = modes[activeIdx];
      onSelectBase(mode.baseId);
      applySlopeStyle(mode);
      syncUI();
      showPill(mode, dirNote);
      if (G.gfLidarLOD && G.gfLidarLOD.onBaseChanged) {
        G.gfLidarLOD.onBaseChanged(mode);
      }
      return mode;
    }

    function step(delta) {
      return selectIndex(activeIdx + delta, delta < 0 ? 'stepped back' : 'next layer');
    }

    // Long-press (450 ms) or Shift+click steps back; regular tap advances
    var lpTimer = null, lpFired = false;
    function startLP() {
      clearTimeout(lpTimer);
      lpFired = false;
      lpTimer = setTimeout(function () {
        lpFired = true;
        step(-1);
      }, 450);
    }
    function cancelLP() { clearTimeout(lpTimer); lpTimer = null; }

    cycleBtn.addEventListener('pointerdown', function (e) {
      if (e.button && e.button !== 0) return;
      startLP();
    });
    cycleBtn.addEventListener('pointerup', cancelLP);
    cycleBtn.addEventListener('pointerleave', cancelLP);
    cycleBtn.addEventListener('pointercancel', cancelLP);
    cycleBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    cycleBtn.addEventListener('click', function (e) {
      if (lpFired) { lpFired = false; return; }
      if (e.shiftKey) { step(-1); return; }
      step(1);
    });

    tabEls.forEach(function (el, idx) {
      var tabLpTimer = null, tabLpFired = false;
      el.addEventListener('pointerdown', function (e) {
        if (e.button && e.button !== 0) return;
        clearTimeout(tabLpTimer);
        tabLpFired = false;
        tabLpTimer = setTimeout(function () {
          tabLpFired = true;
          step(-1);
        }, 450);
      });
      el.addEventListener('pointerup', function () { clearTimeout(tabLpTimer); });
      el.addEventListener('pointerleave', function () { clearTimeout(tabLpTimer); });
      el.addEventListener('pointercancel', function () { clearTimeout(tabLpTimer); });
      el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      el.addEventListener('click', function (e) {
        if (tabLpFired) { tabLpFired = false; return; }
        if (e.shiftKey) { step(-1); return; }
        if (idx === activeIdx) { step(1); return; }
        selectIndex(idx);
      });
    });

    function syncExternalBase(baseId) {
      for (var j = 0; j < modes.length; j++) {
        if (modes[j].baseId === baseId && !modes[j].slopeMode) {
          activeIdx = j;
          syncUI();
          break;
        }
      }
    }

    return {
      VERSION: VERSION,
      modes: modes,
      step: step,
      selectIndex: selectIndex,
      selectById: function (modeId) {
        for (var j = 0; j < modes.length; j++) {
          if (modes[j].id === modeId) return selectIndex(j);
        }
        return null;
      },
      syncExternalBase: syncExternalBase,
      getActive: function () { return modes[activeIdx]; },
      el: rail,
      pill: pill
    };
  }

  G.gfQuickRail = {
    VERSION: VERSION,
    DEFAULT_MODES: DEFAULT_MODES,
    mount: mount
  };
})(typeof window !== 'undefined' ? window : globalThis);
