/* GeoFossick "Transport & matrix" section + flow-path overlay for ranked hotspot cells.
   Offline-first: reads data/hotspot_transport.json (precomputed by scripts/build_transport.py; INFERRED, heuristic, no flow rates/depths).
   Loads after app.js; uses its globals (map, hesc, HOT_BY_ID, CONF_COL, closeHot). */
(function () {
  const V = '20261211zb';
  let T = null, active = null, markers = [], pill = null;
  const LABCLS = { matrix: 'tm-matrix', shed: 'tm-shed', alluvial: 'tm-alluv' };
  const CONF_RING = { HIGH: '#ff4d4d', MEDIUM: '#ffb000' };
  const esc = s => (typeof hesc === 'function' ? hesc(s) : String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  function noPathReason(t) {
    if (t.label === 'matrix') return 'No flow path: likely in situ, nothing has travelled.';
    if (t.dir && t.dir.indexOf('not resolved') === 0) return 'No flow path: the source could not be resolved from the bundled data.';
    return 'No flow path: the source unit is at or under this cell.';
  }
  function section(p) {
    if (!p || p.kind !== 'hotspot') return '';
    if (!T) return '<div class="tm tm-wait" data-cid="' + esc(p.id) + '"><div class="hs-k">Transport &amp; matrix</div><div class="tm-why">Loading transport data…</div></div>';
    const t = T.cells[p.id];
    if (!t) return '<div class="tm" data-cid="' + esc(p.id) + '"><div class="hs-k">Transport &amp; matrix</div><div class="tm-why">Not assessed: no transport estimate was built for this cell.</div></div>';
    const hasPath = !!(t.path && t.path.length > 1), on = active === p.id;
    return '<div class="tm" data-cid="' + esc(p.id) + '"><div class="hs-k">Transport &amp; matrix</div>' +
      '<div class="tm-lab ' + (LABCLS[t.label] || '') + '">' + esc(t.text) + '</div>' +
      '<div class="tm-src">Likely source: <b>' + esc(t.dir) + '</b> — ' + esc(t.src) + '</div>' +
      '<div class="tm-why"><b>Why:</b> ' + esc(t.why) + '</div>' +
      '<div class="tm-conf">Confidence: inferred, ' + esc(t.conf) + '. Built from bundled geology, mapped creeks and the DEM; no flow rate or creek depth is estimated.</div>' +
      (hasPath ? '<button type="button" class="tm-flow' + (on ? ' on' : '') + '" data-cid="' + esc(p.id) + '" aria-pressed="' + on + '">' + (on ? 'Hide flow path' : 'Show flow path') + '</button><span class="tm-pl">' + esc(t.plabel) + '</span>'
        : '<div class="tm-nopath">' + esc(noPathReason(t)) + '</div>') + '</div>';
  }
  window.gfTransportSection = section;
  function syncButtons() {
    document.querySelectorAll('.tm-flow').forEach(b => { const on = b.dataset.cid === active; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Hide flow path' : 'Show flow path'; });
  }
  function ensureLayers() {
    if (map.getSource('tm-flow')) return;
    if (!map.hasImage('tm-chev')) {
      const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
      g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = '#111'; g.lineWidth = 6; g.beginPath(); g.moveTo(9, 6); g.lineTo(22, 16); g.lineTo(9, 26); g.stroke();
      map.addImage('tm-chev', g.getImageData(0, 0, 32, 32), { pixelRatio: 2 });
    }
    map.addSource('tm-flow', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    // above the hotspot layers, below any road / town / label overlays that come after them
    const ls = map.getStyle().layers.map(l => l.id); let before;
    const hi = Math.max(ls.indexOf('ov-hotspot-line'), ls.indexOf('ov-hotspot'), ls.indexOf('ov-unworked-line'), ls.indexOf('ov-unworked'));
    for (let i = hi + 1; i < ls.length; i++) if (/roads|towns|town|place|label/i.test(ls[i])) { before = ls[i]; break; }
    const add = l => map.addLayer(l, before);
    add({ id: 'tm-casing', type: 'line', source: 'tm-flow', filter: ['==', ['get', 't'], 'line'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#111', 'line-width': 10, 'line-opacity': .92 } });
    add({ id: 'tm-line', type: 'line', source: 'tm-flow', filter: ['all', ['==', ['get', 't'], 'line'], ['==', ['get', 'k'], 'creek']], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffd23f', 'line-width': 6 } });
    add({ id: 'tm-line-direct', type: 'line', source: 'tm-flow', filter: ['all', ['==', ['get', 't'], 'line'], ['==', ['get', 'k'], 'direct']], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#ffd23f', 'line-width': 6, 'line-dasharray': [1.6, 1.1] } });
    add({ id: 'tm-arrows', type: 'symbol', source: 'tm-flow', filter: ['==', ['get', 't'], 'line'], layout: { 'symbol-placement': 'line', 'symbol-spacing': 46, 'icon-image': 'tm-chev', 'icon-size': 1.35, 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map', 'icon-keep-upright': false } });
  }
  function clearMarkers() { markers.forEach(m => m.remove()); markers = []; }
  function mk(cls, html, lnglat, anchor) {
    const el = document.createElement('div'); el.className = 'tm-mk ' + cls; el.innerHTML = html;
    const m = new maplibregl.Marker({ element: el, anchor: anchor || 'center' }).setLngLat(lnglat).addTo(map); markers.push(m); return m;
  }
  function pillShow(t) {
    if (!pill) { pill = document.createElement('div'); pill.id = 'tm-pill'; document.body.appendChild(pill); }
    pill.innerHTML = '<span><b>Flow path</b> (inferred): ' + esc(String(t.plabel).replace(/ \(mapped drainage.*$/, '')) + '</span><button type="button" aria-label="Hide flow path">✕</button>';
    pill.querySelector('button').onclick = () => hide(); pill.style.display = 'flex';
  }
  function show(cid) {
    const t = T && T.cells[cid]; if (!t || !t.path || t.path.length < 2) return false;
    ensureLayers(); active = cid;
    const feats = [{ type: 'Feature', properties: { t: 'line', k: t.kind === 'creek' ? 'creek' : 'direct' }, geometry: { type: 'LineString', coordinates: t.path } }];
    map.getSource('tm-flow').setData({ type: 'FeatureCollection', features: feats });
    clearMarkers();
    const hp = (HOT_BY_ID && HOT_BY_ID[cid]) || {}, ring = CONF_RING[hp.confidence] || '#9a9a9a', sp = t.path[0], cp = t.cell_pt;
    mk('tm-src', '<span class="tm-chip">Source</span><i></i>', sp, 'bottom');
    mk('tm-tgt', '<i style="border-color:' + ring + '"></i><span class="tm-chip">Hotspot</span>', cp, 'center');
    pillShow(t); syncButtons();
    const b = new maplibregl.LngLatBounds(); t.path.forEach(q => b.extend(q)); b.extend(cp);
    const sh = document.getElementById('hot-sheet'), sheetH = sh && sh.style.display !== 'none' ? sh.getBoundingClientRect().height : 0;
    try { map.fitBounds(b, { padding: { top: 110, left: 50, right: 84, bottom: Math.min(sheetH, window.innerHeight * .6) + 60 }, maxZoom: 16.5, duration: 500 }); } catch (e) { console.warn('flow fit', e); }
    return true;
  }
  function hide() {
    active = null; clearMarkers(); if (pill) pill.style.display = 'none';
    if (map.getSource('tm-flow')) map.getSource('tm-flow').setData({ type: 'FeatureCollection', features: [] });
    syncButtons();
  }
  window.gfFlow = { show, hide, active: () => active };
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.tm-flow'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    if (active === b.dataset.cid) hide(); else { if (active) hide(); show(b.dataset.cid); }
  });
  // called by openHot(props): hide the path unless this panel still contains the active cell
  window.gfTransportOnOpen = props => { if (active && !(props || []).some(p => p.id === active)) hide(); else syncButtons(); };
  function fillWaiting() { document.querySelectorAll('.tm-wait').forEach(el => { const p = HOT_BY_ID[el.dataset.cid]; if (p) { const d = document.createElement('div'); d.innerHTML = section(p); el.replaceWith(d.firstChild); } }); }
  fetch('data/hotspot_transport.json?v=' + V + 'b').then(r => r.json()).then(j => { T = j; window.gfTransportData = j; fillWaiting(); }).catch(e => console.warn('hotspot_transport.json', e.message));
})();
