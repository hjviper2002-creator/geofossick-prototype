/* GeoFossick mineral & crystal-group search. Offline-first: searches LOCAL bundled data only
   (data/minocc_local.geojson = GSQ MinOcc copy for SEQ + Stanthorpe, data/hotspots.geojson, data/commodity_codes.json).
   Loads after app.js and uses its globals (map, OVERLAYS, ovById, HOT_BY_ID, openHot, hlist, hesc, KS, keyRefresh). */
(function () {
  const V = '20261230a';
  // small local mapping table: search item -> GSQ commodity codes / main commodity / hotspot material strings
  const ITEMS = {
    gold: { label: 'Gold', syn: ['au', 'alluvial gold', 'nugget'], codes: ['Au'], mains: ['GOLD'], mats: ['Gold'] },
    silver: { label: 'Silver', syn: ['ag'], codes: ['Ag'], mains: ['SILVER'] },
    platinum: { label: 'Platinum', syn: ['pt'], codes: ['Pt'] },
    quartz: { label: 'Quartz crystal / smoky quartz', syn: ['quartz', 'smoky quartz', 'rock crystal', 'crystal'], codes: ['Q'], mats: ['Quartz crystal / smoky quartz'] },
    agate: { label: 'Agate / chalcedony', syn: ['agate', 'chalcedony'], codes: ['Chdy'], mats: ['Agate / chalcedony'] },
    thundereggs: { label: 'Thunder eggs / geodes', syn: ['thunder egg', 'thundereggs', 'geode'], codes: ['Theg'], mats: ['Thunder eggs / geodes'] },
    jasper: { label: 'Rhyolite / rainforest jasper', syn: ['jasper', 'rainforest jasper', 'rhyolite', 'spherulitic'], codes: ['Jasp'], mats: ['Rhyolite (spherulitic / rainforest jasper)'] },
    opal: { label: 'Opal', codes: ['Op'], mains: ['OPAL'] },
    sapphire: { label: 'Sapphire', syn: ['corundum', 'ruby'], codes: ['Sapp', 'Cn', 'Ruby'], mats: ['Sapphire'] },
    zircon: { label: 'Zircon', codes: ['Zir', 'Zr'], mats: ['Zircon'] },
    megacrysts: { label: 'Megacrysts (spinel, garnet)', syn: ['spinel', 'garnet', 'megacryst'], codes: ['Sp', 'Gn'], mats: ['Megacrysts / spinel / garnet'] },
    topaz: { label: 'Topaz', codes: ['Tpz'], mains: ['TOPAZ'] },
    manganese: { label: 'Manganese minerals', syn: ['manganese', 'mn'], codes: ['Mn'], mains: ['MANGANESE'], mats: ['Manganese minerals'] },
    rhodonite: { label: 'Rhodonite', codes: ['Rhn'], mains: ['RHODONITE'] },
    tin: { label: 'Tin (cassiterite)', syn: ['cassiterite', 'sn'], codes: ['Sn'], mains: ['TIN'] },
    tungsten: { label: 'Tungsten', syn: ['w'], codes: ['W'], mains: ['TUNGSTEN'] },
    molybdenum: { label: 'Molybdenum', syn: ['mo'], codes: ['Mo'], mains: ['MOLYBDENUM'] },
    bismuth: { label: 'Bismuth', codes: ['Bi'], mains: ['BISMUTH'] },
    copper: { label: 'Copper', syn: ['cu'], codes: ['Cu'], mains: ['COPPER'] },
    lead: { label: 'Lead', syn: ['pb'], codes: ['Pb'], mains: ['LEAD'] },
    zinc: { label: 'Zinc', syn: ['zn'], codes: ['Zn'], mains: ['ZINC'] },
    arsenic: { label: 'Arsenic', codes: ['As'], mains: ['ARSENIC'] },
    mercury: { label: 'Mercury', syn: ['hg'], codes: ['Hg'], mains: ['MERCURY'] },
    antimony: { label: 'Antimony', syn: ['sb'], codes: ['Sb'], mains: ['ANTIMONY'] },
    nickel: { label: 'Nickel', codes: ['Ni'], mains: ['NICKEL'] },
    cobalt: { label: 'Cobalt', codes: ['Co'], mains: ['COBALT'] },
    magnetite: { label: 'Magnetite', codes: ['Mt'], mains: ['MAGNETITE'] },
    barite: { label: 'Barite', codes: ['Bar'], mains: ['BARITE'] },
    calcite: { label: 'Calcite', codes: ['Calc'], mains: ['CALCITE'] },
    magnesite: { label: 'Magnesite', mains: ['MAGNESITE'] },
  };
  // crystal-group level (an item may sit in more than one group)
  const GROUPS = [
    { id: 'precious', label: 'Precious metals', items: ['gold', 'silver', 'platinum'] },
    { id: 'silica', label: 'Silica / quartz group', items: ['quartz', 'agate', 'thundereggs', 'jasper', 'opal'] },
    { id: 'corundum', label: 'Corundum group', items: ['sapphire'] },
    { id: 'basaltgems', label: 'Basalt gem suite', items: ['sapphire', 'zircon', 'megacrysts'] },
    { id: 'silgems', label: 'Silicate gems', items: ['topaz'] },
    { id: 'mn', label: 'Manganese minerals', items: ['manganese', 'rhodonite'] },
    { id: 'granite', label: 'Tin–tungsten–molybdenum (granite) group', items: ['tin', 'tungsten', 'molybdenum', 'bismuth'] },
    { id: 'base', label: 'Copper & base metals', items: ['copper', 'lead', 'zinc'] },
    { id: 'otherore', label: 'Other ore & vein minerals', items: ['arsenic', 'mercury', 'antimony', 'nickel', 'cobalt', 'magnetite', 'barite', 'calcite', 'magnesite'] },
  ];
  const PRIMARY = {}; GROUPS.forEach(g => g.items.forEach(i => { if (!PRIMARY[i]) PRIMARY[i] = g; }));
  // approximate area boxes (lon/lat) for grouping results
  const AREAS = [['sc', 'Sunshine Coast'], ['gym', 'Gympie'], ['mary', 'Mary Valley'], ['stan', 'Stanthorpe / Granite Belt'], ['nsw', 'Tenterfield / NSW corridor'], ['seq', 'South East Queensland (other)'], ['widebay', 'Wide Bay & Burnett'], ['darling', 'Darling Downs & South West (approximate)'], ['central', 'Central Queensland & Mackay (approximate)'], ['north', 'North & Far North Queensland (approximate)'], ['nw', 'North West & Gulf (approximate)'], ['other', 'Other areas']];
  function areaOf(lon, lat) {
    if (window.gfNSW && window.gfNSW.inCorridor([lon, lat])) return 'nsw';
    if (lon >= 151.4 && lat <= -25.9) {
      if (lat <= -28.95) return 'nsw';
      if (lat <= -28.2 && lon <= 152.7) return 'stan';
      if (lat >= -26.33 && lat <= -25.9 && lon >= 152.4 && lon < 152.85) return 'gym';
      if (lat < -26.33 && lat >= -26.68 && lon >= 152.4 && lon < 152.82) return 'mary';
      if (lat <= -26.25 && lat >= -27.0 && lon >= 152.82 && lon <= 153.25) return 'sc';
      if (lon >= 152.2 && lat < -26.33) return 'seq';
    }
    if (lon < 137.9 || lon > 153.7 || lat < -29.2 || lat > -9) return 'other';
    if (lat < -28.95) return lon >= 151 ? 'nsw' : 'other';
    if (lon < 143.5 && lat > -23) return 'nw';
    if (lat > -20) return 'north';
    if (lon >= 150.3 && lat < -24.3 && lat >= -27 && !(lon < 151.4 && lat < -26.5)) return 'widebay';
    if (lat >= -26.0) return 'central';
    if (lon >= 152.2) return 'seq';
    return 'darling';
  }
  const km = (a, b) => { const R = 6371, t = Math.PI / 180, dl = (b[1] - a[1]) * t, dn = (b[0] - a[0]) * t; const x = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const $ = id => document.getElementById(id);
  let OCC = [], CELLS = [], CODES = {}, ENTRIES = [], S = null;
  const codesOf = p => (p.all_commodities || '').split(';').map(t => t.split('(')[0].trim()).filter(Boolean);
  function itemMatchOcc(it, p) { const cs = codesOf(p); return (it.codes || []).some(c => cs.includes(c)) || (it.mains || []).includes(p.main_commodity); }
  function build() {
    const mk = (id, label, kind, items, group) => {
      const its = items.map(i => ITEMS[i]);
      const occ = OCC.filter(f => its.some(it => itemMatchOcc(it, f.properties)));
      const mats = new Set(its.flatMap(it => it.mats || []));
      const cells = CELLS.filter(c => mats.has(c.p.material));
      return { id, label, kind, items, group, occ, mats, cells, hot: cells.filter(c => c.p.kind === 'hotspot').length, unw: cells.filter(c => c.p.kind === 'unworked').length,
        terms: [label].concat(...items.map(i => [ITEMS[i].label].concat(ITEMS[i].syn || []))).map(s => s.toLowerCase()) };
    };
    ENTRIES = [];
    for (const g of GROUPS) {
      const e = mk('g:' + g.id, g.label, 'group', g.items, null); e.terms.push(g.label.toLowerCase(), 'group');
      e.members = g.items.filter(i => { const x = mk(i, ITEMS[i].label, 'item', [i], g); return x.occ.length + x.cells.length > 0; });
      if (e.occ.length + e.cells.length) ENTRIES.push(e);
    }
    for (const i in ITEMS) { const e = mk(i, ITEMS[i].label, 'item', [i], PRIMARY[i]); if (e.occ.length + e.cells.length) ENTRIES.push(e); }
  }
  const byId = id => ENTRIES.find(e => e.id === id) || QLD_ENTRIES.find(e => e.id === id);
  const sub = (e, bb) => e.kind === 'qld' ? (e.qld.group + (e.qld.status === 'unconfirmed' ? ' · unconfirmed in QLD' : e.qld.status === 'lower_confidence' ? ' · lower confidence' : (() => { const vc = viewCounts(e, bb); const tot = vc.occ + vc.cells; return tot ? ' · ' + tot + ' in current view' : (e.occ.length + e.cells.length ? ' · ' + (e.occ.length + e.cells.length) + ' in loaded data' : ' · elsewhere in QLD'); })()) + (e.qld.top50_rank ? ' · Top-50 #' + e.qld.top50_rank : '')) : e.kind === 'bore' ? 'GSQ borehole ' + e.p.bore_no + ' · ' + String(e.p.bore_type || '').toLowerCase() + (e.p.total_depth_driller != null ? ' · ' + e.p.total_depth_driller + ' m' : '') : (e.kind === 'group' ? 'crystal group · ' : (e.group ? e.group.label + ' · ' : '')) + [e.occ.length ? e.occ.length + ' recorded' : '', e.hot ? e.hot + ' hotspots' : '', e.unw ? e.unw + ' unworked' : ''].filter(Boolean).join(', ');
  const title = e => e.kind === 'group' ? e.label + ' (crystal group)' : e.label + (e.group ? ' (' + e.group.label + ')' : '');

  /* ---------- UI ---------- */
  function renderAuto(q) {
    const box = $('srchAuto'); q = (q || '').trim().toLowerCase();
    const bb = viewBB();
    let list = [], hdr = '';
    if (q) {
      const localHits = ENTRIES.filter(e => e.terms.some(t => t.includes(q)));
      const localLabels = new Set(localHits.map(e => e.label.toLowerCase()));
      const qldHits = QLD_ENTRIES.filter(e => !localLabels.has(e.label.toLowerCase()) && e.terms.some(t => t.includes(q)));
      list = localHits.concat(qldHits).sort((a, b) => {
        const al = a.label.toLowerCase(), bl = b.label.toLowerCase();
        const aEx = al === q ? 1 : 0, bEx = bl === q ? 1 : 0;
        const aLp = al.startsWith(q) ? 1 : 0, bLp = bl.startsWith(q) ? 1 : 0;
        const aLi = al.includes(q) ? 1 : 0, bLi = bl.includes(q) ? 1 : 0;
        const aUnc = a.qld && a.qld.status === 'unconfirmed' ? 1 : 0, bUnc = b.qld && b.qld.status === 'unconfirmed' ? 1 : 0;
        const av = viewCounts(a, bb), bv = viewCounts(b, bb);
        const aIn = (av.occ + av.cells) > 0 ? 1 : 0, bIn = (bv.occ + bv.cells) > 0 ? 1 : 0;
        return (bEx - aEx) || (bLp - aLp) || (bLi - aLi) || (aUnc - bUnc) || (bIn - aIn) || ((a.kind === 'group') - (b.kind === 'group'));
      }).slice(0, 50);
      const inViewN = list.filter(e => { const v = viewCounts(e, bb); return (v.occ + v.cells) > 0; }).length;
      hdr = '<div class="srch-reg-bar"><span>' + list.length + ' QLD match' + (list.length === 1 ? '' : 'es') + ' (' + inViewN + ' in current map view)</span></div>';
    } else if (browseAllQld) {
      list = ENTRIES.filter(e => e.kind === 'group').concat(QLD_ENTRIES);
      hdr = '<div class="srch-reg-bar"><span>All ' + QLD_ENTRIES.length + ' QLD catalogue entries</span><button type="button" class="srch-reg-btn" data-reg="view">Current map view only</button></div>';
    } else {
      const localInView = ENTRIES.filter(e => e.kind !== 'bore' && (() => { const v = viewCounts(e, bb); return v.occ + v.cells > 0; })());
      const localLabels = new Set(localInView.map(e => e.label.toLowerCase()));
      const qldInView = QLD_ENTRIES.filter(e => e.qld.status !== 'unconfirmed' && !localLabels.has(e.label.toLowerCase()) && (() => { const v = viewCounts(e, bb); return v.occ + v.cells > 0; })());
      list = localInView.concat(qldInView);
      const fallback = !list.length;
      if (fallback) list = ENTRIES.filter(e => e.kind === 'group').concat(ENTRIES.filter(e => e.kind === 'item'));
      hdr = '<div class="srch-reg-bar"><span>' + (fallback ? 'No recorded minerals in current view — showing available minerals' : 'In current map view (' + list.length + ' mineral' + (list.length === 1 ? '' : 's') + ')') + '</span><button type="button" class="srch-reg-btn" data-reg="all">All ' + QLD_ENTRIES.length + ' QLD</button></div>';
    }
    box.innerHTML = hdr + (list.length ? list.map(e => `<button type="button" class="ac${e.kind === 'group' ? ' acg' : ''}${e.qld && e.qld.status === 'unconfirmed' ? ' ac-warn' : ''}" data-id="${e.id}"><span>${hesc(e.label)}${e.qld && e.qld.status === 'unconfirmed' ? ' (unconfirmed in QLD)' : ''}</span><small>${hesc(sub(e, bb))}</small></button>`).join('') : '<div class="small" style="padding:6px">No mineral in the QLD catalogue matches “' + hesc(q) + '”.</div>');
    box.style.display = 'block';
    const rb = box.querySelector('.srch-reg-btn');
    if (rb) rb.onclick = ev => { ev.stopPropagation(); browseAllQld = rb.dataset.reg === 'all'; renderAuto(''); };
    box.querySelectorAll('.ac').forEach(b => b.onclick = () => select(b.dataset.id));
  }
  // 20261216b: GSQ boreholes are searchable by name, bore number or borehole ID (BH...); opens a popup with the same honesty label as Search this area
  let BORES = [], borePopup = null;
  let QLD_CAT = null, QLD_ENTRIES = [], browseAllQld = false;
  const MAP_TYPE_MATS = {
    gold: ['Gold'],
    quartz: ['Quartz crystal / smoky quartz'],
    amethyst: ['Quartz crystal / smoky quartz', 'Agate / chalcedony'],
    agate: ['Agate / chalcedony'],
    jasper: ['Agate / chalcedony', 'Rhyolite (spherulitic / rainforest jasper)', 'Manganese minerals'],
    rhyolite: ['Rhyolite (spherulitic / rainforest jasper)'],
    manganese: ['Manganese minerals'],
    sapphire: ['Sapphire'],
    zircon: ['Zircon'],
    garnet: ['Megacrysts / spinel / garnet'],
    spinel: ['Megacrysts / spinel / garnet'],
    thunderegg: ['Thunder eggs / geodes']
  };
  function viewBB() {
    try { const b = map.getBounds(); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; } catch (_) { return null; }
  }
  function ptInBB(c, bb) { return !bb || (c[0] >= bb[0] && c[0] <= bb[2] && c[1] >= bb[1] && c[1] <= bb[3]); }
  function viewCounts(e, bb) {
    if (!bb) return { occ: e.occ ? e.occ.length : 0, cells: e.cells ? e.cells.length : 0 };
    const vo = (e.occ || []).filter(f => ptInBB(f.geometry.coordinates, bb)).length;
    const vc = (e.cells || []).filter(c => ptInBB(c.c, bb)).length;
    return { occ: vo, cells: vc };
  }
  function qldMatchOcc(q, p) {
    if (!q.minocc_terms || !q.minocc_terms.length) return false;
    const cs = codesOf(p), mc = String(p.main_commodity || '').toUpperCase();
    return q.minocc_terms.some(t => { const tu = String(t).toUpperCase(); return mc === tu || cs.includes(t) || cs.some(c => c.toUpperCase() === tu); });
  }
  function addQldCatalog(cat) {
    if (!cat || !cat.entries) return;
    QLD_CAT = cat; window.gfQldMinerals = cat;
    QLD_ENTRIES = cat.entries.map(q => {
      const occ = q.status === 'unconfirmed' ? [] : OCC.filter(f => qldMatchOcc(q, f.properties));
      const mats = new Set(q.status === 'unconfirmed' ? [] : (MAP_TYPE_MATS[q.map_type] || []));
      const cells = mats.size ? CELLS.filter(c => mats.has(c.p.material)) : [];
      const terms = [q.name, q.group, q.localities || '', q.map_type || ''].concat(q.minocc_terms || []).filter(Boolean).map(s => String(s).toLowerCase());
      return {
        id: 'qld:' + q.id, kind: 'qld', label: q.name, qld: q, group: { label: q.group },
        occ, mats, cells,
        hot: cells.filter(c => c.p.kind === 'hotspot').length,
        unw: cells.filter(c => c.p.kind === 'unworked').length,
        terms
      };
    });
  }
  function statusBadge(st) {
    if (st === 'unconfirmed') return '<span class="srch-badge srch-b-warn">Unconfirmed in QLD</span>';
    if (st === 'lower_confidence') return '<span class="srch-badge srch-b-warn">Lower confidence</span>';
    return '<span class="srch-badge srch-b-ok">Confirmed in QLD</span>';
  }
  function boreHtml(p) {
    const t = String(p.bore_type || '').toUpperCase();
    return '<div class="gf-item"><b>' + hesc(p.bore_name) + '</b> (bore ' + p.bore_no + ', ' + hesc(p.borehole_pid || '') + ')<br>' + (t === 'MINERAL' ? 'mineral exploration bore (type only)' : hesc(t.toLowerCase() + ' bore')) + (p.bore_subtype ? ' · ' + hesc(String(p.bore_subtype).toLowerCase()) : '') +
      '<br>Total depth ' + (p.total_depth_driller != null ? p.total_depth_driller + ' m (driller)' : 'not recorded') + (p.total_depth_logger != null ? ', ' + p.total_depth_logger + ' m (logger)' : '') + ' · operator ' + hesc(p.operator_name || 'not recorded') +
      '<br>Core/cuttings held: ' + hesc(p.held || 'none recorded') + (p.hold_location ? ' at ' + hesc(p.hold_location) : '') +
      '<br><small>Downhole lithology isn&#39;t in open data; core may be viewable at the Exploration Data Centre, Zillmere.</small>' +
      (p.qdex_data_link ? '<br><a href="' + hesc(p.qdex_data_link) + '" target="_blank" rel="noopener">GSQ borehole page</a>' : '') + (p.company_report_link ? ' · <a href="' + hesc(p.company_report_link) + '" target="_blank" rel="noopener">company report ' + hesc(p.company_report_no || '') + '</a>' : '') +
      (window.gfSrc ? gfSrc('boreholes') : '') + '</div>';
  }
  function goBore(e) {
    $('srchInput').value = e.label; hideAuto(); collapseMenuOnPhone(); const c = e.c;
    map.flyTo({ center: c, zoom: Math.max(map.getZoom(), 14), duration: 900 });
    borePopup?.remove(); borePopup = new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(c).setHTML(boreHtml(e.p)).addTo(map); window.__srchBore = e.p.bore_no;
  }
  function addBores() { BORES.forEach(f => { const p = f.properties; ENTRIES.push({ id: 'bore-' + p.bore_no, kind: 'bore', label: p.bore_name, p, c: f.geometry.coordinates, occ: [], terms: [String(p.bore_name || '').toLowerCase(), String(p.bore_no), String(p.borehole_pid || '').toLowerCase()] }); }); }
  function hideAuto() { $('srchAuto').style.display = 'none'; }
  const hotCfg = { hotspot: { fill: .32, line: 2 }, unworked: { fill: .32, line: 2 } };
  function applyMap() {
    const only = $('srchOnly').checked;
    ['hotspot', 'unworked'].forEach(k => {
      const base = ['==', ['get', 'kind'], k];
      if (!map.getLayer('ov-' + k)) return;
      if (!S) {
        map.setFilter('ov-' + k, base); map.setFilter('ov-' + k + '-line', base);
        map.setPaintProperty('ov-' + k, 'fill-opacity', hotCfg[k].fill); map.setPaintProperty('ov-' + k + '-line', 'line-width', hotCfg[k].line); map.setPaintProperty('ov-' + k + '-line', 'line-opacity', 1);
        return;
      }
      const m = ['in', ['get', 'material'], ['literal', [...S.mats]]];
      const f = only ? ['all', base, m] : base;
      map.setFilter('ov-' + k, f); map.setFilter('ov-' + k + '-line', f);
      map.setPaintProperty('ov-' + k, 'fill-opacity', ['case', m, .6, .06]);
      map.setPaintProperty('ov-' + k + '-line', 'line-width', ['case', m, 4, 1]);
      map.setPaintProperty('ov-' + k + '-line', 'line-opacity', ['case', m, 1, .25]);
    });
    if (map.getLayer('ov-minocc')) { const o = S ? (only ? 0 : .25) : 1; map.setPaintProperty('ov-minocc', 'circle-opacity', o); map.setPaintProperty('ov-minocc', 'circle-stroke-opacity', o); }
    const sbb = viewBB(); let shown = S ? S.occ : [];
    if (S && window.gfQldSearch) {
      if (sbb) shown = shown.filter(f => ptInBB(f.geometry.coordinates, sbb));
      if (shown.length > 5000) shown = shown.slice(0, 5000);
    }
    map.getSource('srch-occ').setData({ type: 'FeatureCollection', features: shown });
  }
  function renderStatusBox() {
    const a = $('srchActive');
    $('srch').classList.toggle('active', !!S);
    if (!S) { a.style.display = 'none'; $('srchResults').style.display = 'none'; $('srchClear').style.display = 'none'; return; }
    $('srchClear').style.display = '';
    const hints = [];
    if (S.hot && !ovById('hotspot').visible) hints.push('<div class="srch-hint">Ranked hotspots layer is off – <button type="button" data-on="hotspot">turn on</button></div>');
    if (S.unw && !ovById('unworked').visible) hints.push('<div class="srch-hint">Unworked ground layer is off – <button type="button" data-on="unworked">turn on</button></div>');
    if (S.kind === 'qld' && S.qld) {
      const q = S.qld, bb = viewBB(), vc = viewCounts(S, bb), inV = vc.occ + vc.cells;
      const tags = (q.source_tags && q.source_tags.length) ? ' · Tags: ' + hesc(q.source_tags.join(', ')) : '';
      const valLine = q.value_band
        ? `<div class="srch-val"><b>Top-50 Ref Asking Band (#${q.top50_rank}, ${hesc(q.value_conf || '')}):</b> ${hesc(q.value_band)} <small>(asking price as of 2026-12-16, not sold price; s36 Fossicking Act 1994)</small></div>`
        : '';
      const regLine = q.status === 'unconfirmed'
        ? '<div class="srch-reg-note">Excluded from predictive scoring — unconfirmed in Queensland.</div>'
        : inV > 0
          ? `<div class="srch-reg-note srch-reg-hit">${vc.occ} recorded occurrence${vc.occ === 1 ? '' : 's'} &amp; ${vc.cells} hotspot cell${vc.cells === 1 ? '' : 's'} in current map view</div>`
          : `<div class="srch-reg-note">Not recorded in current map view (${S.occ.length} recorded &amp; ${S.hot + S.unw} cells elsewhere in loaded data)</div>`;
      const acts = [];
      if (S.occ.length) acts.push('<button type="button" data-act="flyocc">Fly to nearest recorded</button>');
      else if (S.cells.length) acts.push('<button type="button" data-act="flycell">Fly to nearest hotspot</button>');
      if (window.gfArea) acts.push('<button type="button" data-act="area">Search this area</button>');
      a.innerHTML = `<div class="srch-sum srch-qld-card"><div class="srch-qld-top"><b>${hesc(q.name)}</b> ${statusBadge(q.status)}</div>` +
        `<div class="small">${hesc(q.group)}${tags}</div>` +
        `<div class="small" style="margin-top:3px"><b>QLD localities:</b> ${hesc(q.localities || '—')}</div>` +
        valLine + regLine +
        (acts.length ? '<div class="srch-acts">' + acts.join('') + '</div>' : '') +
        (window.gfSrc ? gfSrc(['qld_minerals', 'minocc_local']) : '') +
        '</div>' + hints.join('');
      a.style.display = 'block';
      a.querySelectorAll('button[data-on]').forEach(b => b.onclick = () => { const cb = $('dot-' + b.dataset.on).parentElement.querySelector('input[type=checkbox]'); if (!cb.checked) cb.click(); });
      const fo = a.querySelector('button[data-act=flyocc]'); if (fo) fo.onclick = () => { const c = map.getCenter(), cc = [c.lng, c.lat]; let best = S.occ[0], bd = Infinity; for (const f of S.occ) { const d = km(cc, f.geometry.coordinates); if (d < bd) { bd = d; best = f; } } goOcc(best.properties.site_no); };
      const fc = a.querySelector('button[data-act=flycell]'); if (fc) fc.onclick = () => { const c = map.getCenter(), cc = [c.lng, c.lat]; let best = S.cells[0], bd = Infinity; for (const f of S.cells) { const d = km(cc, f.c); if (d < bd) { bd = d; best = f; } } goCell(best.p.id); };
      const fa = a.querySelector('button[data-act=area]'); if (fa) fa.onclick = () => { collapseMenuOnPhone(); gfArea.search(); };
    } else {
      a.innerHTML = `<div class="srch-sum"><b>${hesc(title(S))}</b><br>${S.occ.length} recorded occurrences · ${S.hot} ranked hotspots · ${S.unw} unworked cells</div>` + hints.join('');
      a.style.display = 'block';
      a.querySelectorAll('button[data-on]').forEach(b => b.onclick = () => { const cb = $('dot-' + b.dataset.on).parentElement.querySelector('input[type=checkbox]'); if (!cb.checked) cb.click(); });
    }
    renderResults();
  }
  function renderResults() {
    const R = $('srchResults'), L = $('srchList'); R.style.display = '';
    const groups = {}; AREAS.forEach(([k]) => groups[k] = { occ: [], cells: [] });
    S.occ.forEach(f => groups[f.properties._area].occ.push(f)); S.cells.forEach(c => groups[c.area].cells.push(c));
    L.innerHTML = AREAS.map(([k, n]) => {
      const g = groups[k]; if (!g.occ.length && !g.cells.length) return '';
      const cells = g.cells.slice().sort((a, b) => (b.p.kind === 'hotspot') - (a.p.kind === 'hotspot') || (b.p.score || b.p.similarity || 0) - (a.p.score || a.p.similarity || 0));
      const occ = g.occ.slice().sort((a, b) => (a.properties.occur_name || '').localeCompare(b.properties.occur_name || ''));
      const ci = cells.slice(0, 200).map(c => `<button type="button" class="res res-cell" data-cell="${c.p.id}"><i class="rs" style="background:${c.p.kind === 'unworked' ? '#00e0c6' : ({ HIGH: '#ff4d4d', MEDIUM: '#ffb000' }[c.p.confidence] || '#d6d6d6')}"></i>${c.p.kind === 'unworked' ? 'Unworked ground' : 'Hotspot (' + (c.p.confidence || 'LOW').toLowerCase() + ')'} · ${hesc(c.p.material)}${c.p.score != null ? ' · score ' + c.p.score : ''}</button>`).join('');
      const oi = occ.slice(0, 300).map((f, i) => `<button type="button" class="res res-occ${i >= 12 ? ' more' : ''}" data-occ="${f.properties.site_no}"><i class="rs rs-dot"></i>${hesc(f.properties.occur_name || 'Unnamed')} · ${hesc((f.properties.main_commodity || '').toLowerCase())}${f.properties.mine_status ? ' · ' + hesc(f.properties.mine_status.toLowerCase()) : ''}</button>`).join('');
      return `<div class="res-area" data-area="${k}"><div class="res-h">${n} <span>${g.occ.length} recorded · ${g.cells.filter(c => c.p.kind === 'hotspot').length} hotspots · ${g.cells.filter(c => c.p.kind === 'unworked').length} unworked</span></div>${ci}${oi}${occ.length > 12 ? `<button type="button" class="res-more">Show ${Math.min(occ.length, 300)} of ${occ.length}</button>` : ''}</div>`;
    }).join('') + (window.gfSrc ? gfSrc(['minocc_local', 'hotspot', 'unworked']) : '') || '<div class="small">No results.</div>';
    L.insertAdjacentHTML('beforeend', '<div class="small">' + (window.gfQldSearch ? 'Statewide GSQ MinOcc. Source: Queensland Government · Licence: CC BY 4.0 · Data as of: 2026-12-29. <b>Stale: newest mineral occurrence records July 2020.</b> ' : 'Statewide search data is not loaded; only the existing local occurrences are shown. ') + 'Hotspots and unworked cells are estimates. Lists show up to 200 cells and 300 occurrences per area; totals include all matches.</div>');
    L.querySelectorAll('.res-more').forEach(b => b.onclick = () => { b.parentElement.classList.add('all'); b.remove(); });
    L.querySelectorAll('.res-cell').forEach(b => b.onclick = () => goCell(b.dataset.cell));
    L.querySelectorAll('.res-occ').forEach(b => b.onclick = () => goOcc(+b.dataset.occ));
  }
  function collapseMenuOnPhone() { if (window.innerWidth < 700 && !document.body.classList.contains('panel-collapsed')) $('panelToggle').click(); }
  function goCell(id) {
    const c = CELLS.find(x => x.p.id === id); if (!c) return; collapseMenuOnPhone();
    map.flyTo({ center: c.c, zoom: 14, duration: 1200 }); map.once('moveend', () => openHot([HOT_BY_ID[id] || c.p]));
  }
  let occPopup = null;
  /* 20261230a geology M6 / M7 / H3: every occurrence popup carries a tenure line (it works offline, where parcel tenure is not loaded),
     and an operating mine or quarry is called out from its GSQ MinOcc status even when the Active mines layer is off.
     Thunderbird Park (MinOcc 507511) is an operating commercial fee-dig site. */
  const FEE_DIG = { 507511: 'Thunderbird Park' };
  function occAccess(p) {
    const op = /OPERATING/i.test(String(p.mine_status || '')), fee = FEE_DIG[Number(p.site_no)];
    return '<div class="gf-protect" role="note" data-nodismiss="1" style="border-left:4px solid #d97b00;padding:4px;margin-top:4px">' +
      (fee ? '<b>Operating commercial fee-dig site (' + hesc(fee) + ')</b>: digging is by the operator\'s paid entry, on their terms. ' : op ? '<b>Operating mine / quarry (GSQ MinOcc status)</b>: active work site, enter only with the operator\'s permission. ' : '') +
      'Check the tenure before going in: national parks, conservation parks, reserves and State forests are observe and identify only, specimen removal prohibited (except designated fossicking areas / GPAs, where a fossicking licence and the area\'s conditions apply); private land needs the landholder\'s permission; mining leases and claims need the holder\'s permission.</div>';
  }
  function occHtml(p) {
    const names = codesOf(p).map(c => CODES[c] || c).join(', ');
    const rows = [['Main commodity', p.main_commodity], ['All commodities', names], ['Status', p.mine_status], ['Type', p.site_type], ['Workings', p.work_extent], ['Deposit size', p.deposit_size], ['Locality', p.site_locality], ['Location accuracy', p.loc_accuracy != null ? p.loc_accuracy + ' m' : '']];
    return `<b>${hesc(p.occur_name || 'Unnamed occurrence')}</b><div class="small">GSQ MinOcc site ${p.site_no}</div><dl class="occ-dl">${rows.filter(r => r[1]).map(r => `<dt>${r[0]}</dt><dd>${hesc(r[1])}</dd>`).join('')}</dl><div class="src">${p.statewide ? 'Source: Queensland Government GSQ MinOcc · Licence: CC BY 4.0 · Data as of: ' + hesc(p.data_as_of) + '. <b>Stale: newest records July 2020.</b>' : 'Local copy: ' + hesc(p.src) + '.'} A record is not permission to fossick.</div>${occAccess(p)}${p.statewide ? '' : (window.gfSrc ? gfSrc('minocc_local') : '')}`;
  }
  function goOcc(sn) {
    const f = OCC.find(x => x.properties.site_no === sn); if (!f) return; collapseMenuOnPhone();
    map.flyTo({ center: f.geometry.coordinates, zoom: 14, duration: 1200 });
    map.once('moveend', () => { occPopup?.remove(); occPopup = new maplibregl.Popup({ maxWidth: '300px', closeOnClick: true, closeButton: true }).setLngLat(f.geometry.coordinates).setHTML(occHtml(f.properties)).addTo(map); });
  }
  function select(id) {
    const e = byId(id); if (!e) return;
    if (e.kind === 'bore') return goBore(e);
    S = e; $('srchInput').value = e.kind === 'group' ? e.label : e.label; hideAuto(); loadStatewideSearch();
    applyMap(); renderStatusBox(); renderHotLine(); if (typeof keyRefresh === 'function') keyRefresh();
  }
  function clear() { S = null; $('srchInput').value = ''; hideAuto(); occPopup?.remove(); applyMap(); renderStatusBox(); renderHotLine(); if (typeof keyRefresh === 'function') keyRefresh(); }
  function renderHotLine() {
    const L = $('hot-legend'); if (!L) return; let d = $('hot-srch');
    if (!d) { d = document.createElement('div'); d.id = 'hot-srch'; L.insertBefore(d, L.querySelector('.small')); }
    if (!S) { d.style.display = 'none'; return; }
    d.style.display = '';
    d.innerHTML = `<div class="lg"><i style="background:#ff4d4d99;border-color:#ff4d4d;border-width:3px"></i><span><b>Showing: ${hesc(title(S))}</b> – ${S.hot} hotspots, ${S.unw} unworked</span></div>` +
      `<div class="lg"><i style="background:#ff4d4d10;border-color:#ff4d4d40;border-width:1px"></i><span>${$('srchOnly').checked ? 'Non-matching cells hidden (Show matches only)' : 'Faded – does not match the search'}</span></div>`;
  }
  /* hooks used by app.js */
  window.gfSearchSection = p => {
    if (!S) return '';
    if (!S.mats.has(p.material)) return `<div class="hs-k">Search: ${hesc(title(S))}</div><p class="small">This cell's material (${hesc(p.material)}) does not match your search.</p>`;
    const c = CELLS.find(x => x.p.id === p.id), reasons = (p.kind === 'hotspot' ? hlist(p.indicators) : hlist(p.chain)).slice(0, 3).map(hesc);
    if (c) {
      const near = S.occ.map(f => [km(c.c, f.geometry.coordinates), f.properties]).filter(x => x[0] <= 2).sort((a, b) => a[0] - b[0]);
      if (p.cap_note) reasons.push(hesc(p.cap_note));
      reasons.push(near.length ? `${near.length} recorded occurrence${near.length > 1 ? 's' : ''} of ${hesc(S.label)} within 2 km in the loaded GSQ MinOcc data (nearest: ${hesc(near[0][1].occur_name || 'unnamed')}, ${near[0][0].toFixed(1)} km)` : `No recorded occurrence of ${hesc(S.label)} within 2 km in the loaded GSQ MinOcc data`);
    }
    return `<div class="hs-k hs-match-k">Matches your search: ${hesc(title(S))}</div><div class="hs-match">This cell's material (<b>${hesc(p.material)}</b>) is in your search. Evidence for this cell (its own model signals and the local records):<ul>${reasons.map(r => '<li>' + r + '</li>').join('')}</ul></div>`;
  };
  window.gfSearchKey = add => {
    if (!S) return;
    const only = $('srchOnly').checked;
    add('srch', 'Search: ' + title(S), [[KS.dot('#ffd400'), `Matching recorded occurrence (${S.occ.length}), from the loaded GSQ MinOcc data`],
      [KS.fill('#ff4d4d', '#ff4d4d', .6), `Matching cells: full colour, thick outline (${S.hot} hotspots, ${S.unw} unworked)`],
      [KS.fill('#ff4d4d', '#ff4d4d40', .06), only ? 'Non-matching cells hidden' : 'Faded: cells that do not match']], 'Clear the search with × in the layer menu.');
  };
  window.gfSearchOnToggle = () => { if (S) { renderStatusBox(); renderHotLine(); } };
  window.gfAreaOf = areaOf; window.gfAreas = AREAS;
  window.gfSearch = { select, clear, get state() { return S ? { id: S.id, label: S.label, kind: S.kind, occ: S.occ.length, hot: S.hot, unw: S.unw, mats: [...S.mats], qld: S.qld || null } : null; }, entries: () => ENTRIES.map(e => ({ id: e.id, label: e.label, occ: e.occ.length, hot: e.hot, unw: e.unw })), qldEntries: () => QLD_ENTRIES.map(e => ({ id: e.id, label: e.label, group: e.qld.group, status: e.qld.status, occ: e.occ.length, hot: e.hot })), inView: () => { const bb = viewBB(); return QLD_ENTRIES.filter(e => e.qld.status !== 'unconfirmed' && (() => { const v = viewCounts(e, bb); return v.occ + v.cells > 0; })()).map(e => e.label); } };

  let statewidePromise = null;
  function loadStatewideSearch() {
    if (statewidePromise) return statewidePromise;
    statewidePromise = fetch('data/qld/search-minocc.json.gz?v=' + V).then(r => {
      if (!r.ok) throw new Error('statewide search HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(async b => {
      const u = new Uint8Array(b);
      const d = u[0] === 31 && u[1] === 139 ? await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json() : JSON.parse(new TextDecoder().decode(b));
      const seen = new Set(OCC.map(f => String(f.properties.site_no)));
      d.rows.forEach(r => {
        const p = {}; d.fields.forEach((k, i) => { if (r[i + 2] != null) p[k] = r[i + 2]; });
        const key = String(p.site_no);
        if (seen.has(key)) return;
        seen.add(key);
        p._area = areaOf(r[0], r[1]); p.src = 'GSQ MinOcc'; p.statewide = true; p.data_as_of = d.meta.data_as_of;
        OCC.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [r[0], r[1]] }, properties: p });
      });
      window.gfQldSearch = true;
      const bores = ENTRIES.filter(e => e.kind === 'bore');
      build(); ENTRIES = ENTRIES.concat(bores);
      if (QLD_CAT) addQldCatalog(QLD_CAT);
      if (S) { S = byId(S.id) || S; applyMap(); renderStatusBox(); renderHotLine(); }
      if ($('srchAuto').style.display !== 'none' && document.activeElement === $('srchInput')) renderAuto($('srchInput').value);
    }).catch(e => { statewidePromise = null; console.warn('statewide search', e.message); });
    return statewidePromise;
  }
  function initStatewideSearch() {
    ['focus', 'input'].forEach(ev => $('srchInput').addEventListener(ev, loadStatewideSearch));
    $('srchBrowse').addEventListener('click', loadStatewideSearch);
    map.on('moveend', () => {
      if (!S || !window.gfQldSearch || !map.getSource('srch-occ')) return;
      const bb = viewBB();
      map.getSource('srch-occ').setData({ type: 'FeatureCollection', features: S.occ.filter(f => ptInBB(f.geometry.coordinates, bb)).slice(0, 5000) });
    });
    window.gfSearch.loadStatewide = loadStatewideSearch;
  }
  async function start() {
    const [occ, hot, codes, qld] = await Promise.all(['data/minocc_local.geojson?v=' + V, 'data/hotspots.geojson?v=' + V, 'data/commodity_codes.json', 'data/qld_minerals.json?v=' + V].map(u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null)));
    CODES = codes.codes || {};
    OCC = occ.features; OCC.forEach(f => f.properties._area = areaOf(...f.geometry.coordinates));
    CELLS = hot.features.map(f => { const r = f.geometry.coordinates[0], n = r.length - 1; let x = 0, y = 0; r.slice(0, n).forEach(p => { x += p[0]; y += p[1]; }); const c = [x / n, y / n]; return { p: f.properties, c, area: areaOf(...c) }; });
    if (window.gfGrid) { try { await gfGrid.index(); gfGrid.rows().forEach(x => CELLS.push({ p: x.p, c: x.c, area: areaOf(...x.c) })); } catch (e) { console.warn('grid search', e.message); } } /* 20261228d expansion grid */
    build(); if (qld) addQldCatalog(qld);
    fetch('data/boreholes.geojson?v=' + V).then(r => r.json()).then(g => { BORES = g.features; addBores(); }).catch(e => console.warn('boreholes', e.message));
    map.addSource('srch-occ', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Search: local GSQ MinOcc copy (© State of Queensland, CC BY 4.0)' });
    map.addLayer({ id: 'srch-occ-halo', type: 'circle', source: 'srch-occ', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 6, 15, 12], 'circle-color': '#000', 'circle-opacity': .35, 'circle-blur': .4 } });
    map.addLayer({ id: 'srch-occ', type: 'circle', source: 'srch-occ', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 4, 15, 9], 'circle-color': '#ffd400', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#3b2f00' } });
    const inp = $('srchInput');
    inp.addEventListener('input', () => renderAuto(inp.value));
    inp.addEventListener('focus', () => renderAuto(inp.value === (S && S.label) ? '' : inp.value));
    /* 20261228a: coordinates typed into the main search fly straight there (offline parser, red pin + popup) */
    const coordGo = v => { const L = window.gfLocSearch, P = window.__gfLocSearch; const c = L && L.parseCoords ? L.parseCoords(v) : null; if (!c || !P) return false; hideAuto(); P.selectResult(c); window.__srchCoordHit = c; return true; };
    inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { if (coordGo(inp.value)) { ev.preventDefault(); return; } const b = $('srchAuto').querySelector('.ac'); if (b) select(b.dataset.id); } if (ev.key === 'Escape') hideAuto(); });
    const sf = inp.form; if (sf) sf.addEventListener('submit', ev => { if (coordGo(inp.value)) ev.preventDefault(); });
    $('srchBrowse').onclick = () => { if ($('srchAuto').style.display === 'block') hideAuto(); else renderAuto(''); };
    $('srchClear').onclick = clear;
    $('srchOnly').onchange = () => { if (S) { applyMap(); renderHotLine(); if (typeof keyRefresh === 'function') keyRefresh(); } };
    document.addEventListener('click', ev => { if (!ev.target.closest('#srch')) hideAuto(); });
    renderStatusBox(); initStatewideSearch(); window.__srchReady = true;
  }
  (function wait() { if (window.__ready) start().catch(e => console.error('search', e)); else setTimeout(wait, 100); })();
})();
