/* GeoFossick hotspot LIST side panel (v=20261229c).
   Lists all ranked hotspot + unworked cells grouped by area (areaOf reused from search.js via window.gfAreaOf).
   Labels come from data/hotspot_list.json (built by scripts/build_list_labels.py from names in the data). Offline: bundled data only.
   Uses app.js globals (map, OVERLAYS, ovById, HOT_BY_ID, openHot, hesc) and search.js globals (gfSearch, gfAreaOf, gfAreas). */
(function () {
  const V = '20261229c';
  const esc = s => (typeof hesc === 'function' ? hesc(s) : String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const AREAS = [['sc', 'Sunshine Coast'], ['gym', 'Gympie'], ['mary', 'Mary Valley'], ['stan', 'Stanthorpe / Granite Belt'], ['nsw', 'Tenterfield / NSW corridor'], ['seq', 'South East Queensland (other)'], ['widebay', 'Wide Bay & Burnett'], ['darling', 'Darling Downs & South West (approximate)'], ['central', 'Central Queensland & Mackay (approximate)'], ['north', 'North & Far North Queensland (approximate)'], ['nw', 'North West & Gulf (approximate)'], ['other', 'Other areas']];
  function areaOf(lon, lat) {
    if (typeof window.gfAreaOf === 'function') return window.gfAreaOf(lon, lat);
    if (window.gfNSW && window.gfNSW.inCorridor([lon, lat])) return 'nsw'; /* 20261216d: NSW side via the Tenterfield LGA polygon */
    if (lat <= -28.95) return 'nsw'; /* fallback: approximate border latitude near Wallangarra */
    if (lat <= -28.2) return 'stan';
    if (lat >= -26.33 && lat <= -25.9 && lon >= 152.4 && lon < 152.85) return 'gym';
    if (lat < -26.33 && lat >= -26.68 && lon >= 152.4 && lon < 152.82) return 'mary';
    if (lat <= -26.25 && lat >= -27.0 && lon >= 152.82 && lon <= 153.25) return 'sc';
    return 'other';
  }
  let LABELS = {}, cells = [], filter = 'all', open = false, btn = null, panel = null, pending = null;
  const isPhone = () => window.innerWidth < 700;
  const swatch = p => p.kind === 'unworked' ? '#00b8a2' : ({ HIGH: '#ff4d4d', MEDIUM: '#ffb000' }[p.confidence] || '#9a9a9a');
  const layerOf = p => p.kind === 'unworked' ? 'unworked' : 'hotspot';
  const layerName = id => id === 'unworked' ? 'Unworked ground' : 'Ranked hotspots';

  // ---------- button ----------
  btn = document.createElement('button'); btn.id = 'listToggle'; btn.type = 'button';
  btn.setAttribute('aria-label', 'Hotspot list'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'list-panel');
  btn.innerHTML = '<span aria-hidden="true">&#9776;<small>&#9733;</small></span>';
  document.body.appendChild(btn);
  let tries = 0;
  const place = setInterval(() => {
    const w = document.querySelector('.gf-dot-ctrl');
    if (w) { clearInterval(place); w.appendChild(btn); }
    else if (++tries > 60) { clearInterval(place); btn.classList.add('gf-fallback'); }
  }, 100);

  // ---------- panel ----------
  panel = document.createElement('aside'); panel.id = 'list-panel'; panel.setAttribute('aria-label', 'Hotspot list');
  panel.innerHTML = '<div class="lp-head"><b>Hotspot list</b><button type="button" class="lp-x" aria-label="Close hotspot list">&times;</button></div>' +
    '<div class="lp-chips" role="group" aria-label="Filter the list"><button type="button" data-f="all">All</button><button type="button" data-f="hotspot">Hotspots</button><button type="button" data-f="unworked">Unworked</button></div>' +
    '<div class="lp-hint" id="lpHint" hidden></div><div class="lp-body" id="lpBody"><div class="small">Loading…</div></div>';
  document.body.appendChild(panel);

  function menuOpen() { return !document.body.classList.contains('panel-collapsed'); }
  function closeMenu() { if (menuOpen()) document.getElementById('panelToggle').click(); }
  function setOpen(v, save) {
    open = v; document.body.classList.toggle('list-open', v); btn.setAttribute('aria-expanded', String(v));
    if (v && isPhone()) closeMenu();
    if (save !== false) lsSet('gf-list-open', v ? '1' : '0');
    if (v) render();
  }
  btn.addEventListener('click', () => setOpen(!open));
  panel.querySelector('.lp-x').addEventListener('click', () => setOpen(false));
  // phone: opening the layer menu closes the list
  new MutationObserver(() => { if (isPhone() && open && menuOpen()) setOpen(false); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  panel.querySelectorAll('.lp-chips button').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; render(); }));

  // ---------- data ----------
  function build() {
    const ids = Object.keys(HOT_BY_ID); if (!ids.length) return false;
    return true;
  }
  let centres = {};
  async function loadCentres() {
    const gj = await fetch('data/hotspots.geojson?v=' + V).then(r => r.json());
    gj.features.forEach(f => { const r = f.geometry.coordinates[0], n = r.length - 1; let x = 0, y = 0; r.slice(0, n).forEach(q => { x += q[0]; y += q[1]; }); centres[f.properties.id] = [x / n, y / n]; HOT_BY_ID[f.properties.id] = HOT_BY_ID[f.properties.id] || f.properties; });
    window.__gfListActive = true; if (window.gfGrid) { try { await gfGrid.index(); gfGrid.rows().forEach(x => { centres[x.p.id] = x.c; HOT_BY_ID[x.p.id] = HOT_BY_ID[x.p.id] || x.p; }); } catch (e) { console.warn('grid list', e.message); } }
  }
  function rank() {
    const all = Object.keys(centres).map(id => ({ id, p: HOT_BY_ID[id], c: centres[id] })).filter(x => x.p);
    all.forEach(x => { x.area = areaOf(x.c[0], x.c[1]); x.hot = x.p.kind === 'hotspot'; x.val = x.hot ? (x.p.score || 0) : (x.p.similarity || 0); });
    for (const hot of [true, false]) {
      const sub = all.filter(x => x.hot === hot).sort((a, b) => b.val - a.val || a.id.localeCompare(b.id));
      sub.forEach((x, i) => x.overall = i + 1);
      AREAS.forEach(([k]) => sub.filter(x => x.area === k).forEach((x, i) => x.rank = i + 1));
    }
    cells = all;
  }

  function searchMats() { try { const s = window.gfSearch && window.gfSearch.state; return s ? new Set(s.mats) : null; } catch (e) { return null; } }
  function searchLabel() { try { const s = window.gfSearch && window.gfSearch.state; return s ? s.label : ''; } catch (e) { return ''; } }

  function entry(x, mats) {
    const p = x.p, lab = LABELS[x.id] ? LABELS[x.id].name : (p.name || x.id);
    const m = mats ? (mats.has(p.material) ? ' lp-match' : ' lp-nomatch') : '';
    const val = x.hot ? 'Score ' + (p.score != null ? Number(p.score).toFixed(3) : '?') : 'Similarity ' + (p.similarity != null ? Number(p.similarity).toFixed(2) : '?');
    const conf = x.hot ? ({ HIGH: 'High', MEDIUM: 'Medium' }[p.confidence] || 'Low') + ' model confidence (estimate)' : 'Unworked ground';
    return '<button type="button" class="lp-e' + m + (x.hot ? '' : ' lp-unw') + '" data-id="' + esc(x.id) + '">' +
      '<span class="lp-rk">#' + x.rank + '</span><i class="lp-sw" style="background:' + swatch(p) + '" title="' + conf + '"></i>' +
      '<span class="lp-t"><span class="lp-n">' + esc(lab) + ' · ' + esc(p.material) + (mats && mats.has(p.material) ? ' <em class="lp-m">✓ search match</em>' : '') + '</span>' +
      '<span class="lp-s">' + (x.hot ? '' : 'Unworked · ') + esc(conf === 'Unworked ground' ? '' : conf + ' · ') + val + ' · overall #' + x.overall + (x.hot ? ' of hotspots' : ' of unworked') + '</span></span></button>';
  }
  const listLimits = {};
  function listLimit(k, t) { return listLimits[k + ':' + t] || 100; }
  function moreButton(k, t, n) { return '<button type="button" class="lp-more" data-list-more="' + esc(k + ':' + t) + '">Show more (' + listLimit(k, t) + ' of ' + n + ' shown)</button>'; }
  function render() {
    if (!panel) return;
    panel.querySelectorAll('.lp-chips button').forEach(b => { const on = b.dataset.f === filter; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    const body = document.getElementById('lpBody');
    if (!cells.length) { body.innerHTML = '<div class="small">Loading hotspot data…</div>'; return; }
    const mats = searchMats();
    const scroll = body.scrollTop;
    let html = '<div class="small">All listed hotspots and unworked cells are estimates. Each area initially shows its highest-ranked entries; use Show more to see the rest.</div>';
    if (mats) html += '<div class="lp-srch small">Search active: <b>' + esc(searchLabel()) + '</b>. Matching entries are marked ✓.</div>';
    const nh = cells.filter(x => x.hot).length, nu = cells.length - nh;
    html += '<div class="lp-tot small">' + nh + ' ranked hotspots · ' + nu + ' unworked cells. Rank is within each area (hotspots by score, unworked by similarity).</div>';
    AREAS.forEach(([k, n]) => {
      const g = cells.filter(x => x.area === k && (filter === 'all' || (filter === 'hotspot') === x.hot));
      if (!g.length && filter !== 'all') { /* still show empty groups? skip */ }
      const hs = g.filter(x => x.hot).sort((a, b) => a.rank - b.rank), us = g.filter(x => !x.hot).sort((a, b) => a.rank - b.rank);
      const st = lsGet('gf-list-grp-' + k); const isOpen = st === null ? true : st === '1';
      const cnt = (filter !== 'unworked' ? hs.length + ' hotspot' + (hs.length === 1 ? '' : 's') : '') + (filter === 'all' ? ' · ' : '') + (filter !== 'hotspot' ? us.length + ' unworked' : '');
      html += '<details class="lp-g" data-g="' + k + '"' + (isOpen ? ' open' : '') + '><summary>' + esc(n) + ' <span>' + cnt + '</span></summary>' +
        hs.slice(0, listLimit(k, 'h')).map(x => entry(x, mats)).join('') + (hs.length > listLimit(k, 'h') ? moreButton(k, 'h', hs.length) : '') + (hs.length && us.length ? '<div class="lp-sep small">Unworked ground</div>' : '') + us.slice(0, listLimit(k, 'u')).map(x => entry(x, mats)).join('') + (us.length > listLimit(k, 'u') ? moreButton(k, 'u', us.length) : '') +
        (g.length ? '' : '<div class="small lp-none">None in this filter.</div>') + '</details>';
    });
    body.innerHTML = html + (window.gfSrc ? gfSrc(['hotspot', 'unworked']) : ''); body.scrollTop = scroll;
    body.querySelectorAll('details.lp-g').forEach(d => d.addEventListener('toggle', () => lsSet('gf-list-grp-' + d.dataset.g, d.open ? '1' : '0')));
    body.querySelectorAll('.lp-e').forEach(b => b.addEventListener('click', () => go(b.dataset.id)));
    body.querySelectorAll('[data-list-more]').forEach(b => b.addEventListener('click', () => { const key = b.dataset.listMore; listLimits[key] = (listLimits[key] || 100) + 100; render(); }));
  }

  // ---------- hints / navigation ----------
  const hint = () => document.getElementById('lpHint');
  function showHint(html) { const h = hint(); h.innerHTML = html; h.hidden = false; }
  function hideHint() { hint().hidden = true; hint().innerHTML = ''; }
  function layerOn(id) { const o = ovById(id); return !o || o.visible !== false; }
  function turnOn(id) { const cb = document.querySelector('#dot-' + id) && document.querySelector('#dot-' + id).parentElement.querySelector('input[type=checkbox]'); if (cb && !cb.checked) cb.click(); else if (typeof toggle === 'function') toggle(ovById(id), true); }
  function fly(x) {
    if (isPhone()) setOpen(false);
    hideHint();
    map.flyTo({ center: x.c, zoom: 15, duration: 1200 });
    map.once('moveend', () => openHot([HOT_BY_ID[x.id] || x.p]));
  }
  function go(id) {
    const x = cells.find(c => c.id === id); if (!x) return;
    const lid = layerOf(x.p);
    if (!layerOn(lid)) {
      pending = id;
      showHint('<div class="srch-hint lp-off">' + layerName(lid) + ' layer is off – <button type="button" data-on="' + lid + '">turn on</button> to see <b>' + esc(LABELS[id] ? LABELS[id].name : id) + '</b> on the map.</div>');
      return;
    }
    fly(x);
  }
  hint().addEventListener('click', e => {
    const b = e.target.closest('button[data-on]'); if (!b) return;
    turnOn(b.dataset.on);
    const x = cells.find(c => c.id === pending); hideHint();
    if (x && layerOn(b.dataset.on)) fly(x);
  });

  // refresh match marks when the search changes
  document.addEventListener('click', e => { if (open && e.target.closest && e.target.closest('#srch, #srchAuto')) setTimeout(render, 50); });
  document.addEventListener('input', e => { if (open && e.target && e.target.id === 'srchInput') setTimeout(render, 400); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) setOpen(false); });

  window.gfList = { open: () => setOpen(true), close: () => setOpen(false), isOpen: () => open, cells: () => cells, render };

  (async function init() {
    try { const j = await fetch('data/hotspot_list.json?v=' + V).then(r => r.json()); LABELS = j.cells || {}; } catch (e) { console.warn('hotspot_list.json', e.message); }
    // wait for hotspot properties
    for (let i = 0; i < 100 && !Object.keys(HOT_BY_ID).length; i++) await new Promise(r => setTimeout(r, 150));
    try { await loadCentres(); } catch (e) { console.warn('hotspots for list', e.message); }
    rank();
    const saved = lsGet('gf-list-open');
    setOpen(saved === '1' && !(isPhone() && menuOpen()), false);
    render();
    window.__listReady = true;
  })();
})();
