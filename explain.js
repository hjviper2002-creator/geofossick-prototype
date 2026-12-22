/* GeoFossick "See more" slide-over for hotspot / unworked cells (v=20261222d).
   Content pack: data/explain.json + build_reasoning.js (window.GFExplain), both bundled and precached (offline).
   Four sections: 1 reasoning chain (from the cell's own data), 2 the science (keyed by material + rock suite),
   3 comparable examples (with source links), 4 supporting sources + data layers used.
   Uses app.js globals (HOT_BY_ID, hesc, closeHot). Text is built from bundled data only; links need a network. */
(function () {
  const V = '20261222d';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let EX = null, exPromise = null, panel = null, openId = null, lastFocus = null;
  const STATUS = {
    'documented-host': ['Documented host', 'ok'], 'documented-host (upper Rammutt only)': ['Documented host (upper part only)', 'ok'],
    'plausible': ['Plausible', 'mid'], 'permissive': ['Possible (permissive link only)', 'weak'], 'permissive-low': ['Possible, weak (permissive link only)', 'weak'],
    'not-supported-as-host': ['Not supported as a host', 'bad'], 'not-a-known-host': ['Not a known host', 'bad'], 'host-if-upper-part': ['Host only in the upper part', 'mid'], 'depends-on-upstream': ['Depends on the upstream source', 'mid']
  };
  const stat = s => STATUS[s] || [String(s), 'mid'];
  function loadEx() {
    if (EX) return Promise.resolve(EX);
    if (!exPromise) exPromise = fetch('data/explain.json?v=' + V + 'n').then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(j => (EX = j));
    exPromise.catch(() => { exPromise = null; });
    return exPromise;
  }
  // ---- the control inside the hotspot / unworked info sheet (a new block; no existing section is changed) ----
  window.gfExplainButton = p => (!p || !p.id) ? '' :
    '<div class="sm-more"><button type="button" class="sm-btn" data-cid="' + esc(p.id) + '" aria-label="See more about this cell: reasoning, the science, examples and sources">See more <span aria-hidden="true">›</span></button>' +
    '<span class="sm-hint">Reasoning chain, the science, comparable examples and sources</span></div>';

  function ensurePanel() {
    if (panel) return panel;
    panel = document.createElement('aside'); panel.id = 'sm-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Hotspot detail: see more');
    panel.innerHTML = '<div class="sm-head"><button type="button" class="sm-back" aria-label="Close detail view">&#8249; Back</button><span class="sm-ttl">See more</span><button type="button" class="sm-x" aria-label="Close detail view">&times;</button></div><div class="sm-body" tabindex="-1"></div>';
    document.body.appendChild(panel);
    panel.querySelector('.sm-x').addEventListener('click', close); panel.querySelector('.sm-back').addEventListener('click', close);
    panel.addEventListener('click', e => { const a = e.target.closest('.sm-jump'); if (a) { const t = panel.querySelector('#' + a.dataset.to), bd = panel.querySelector('.sm-body'); if (t) bd.scrollTo({ top: t.getBoundingClientRect().top - bd.getBoundingClientRect().top + bd.scrollTop - 4, behavior: 'smooth' }); } });
    return panel;
  }
  const menuOpen = () => !document.body.classList.contains('panel-collapsed');
  function close() {
    if (!panel) return;
    document.body.classList.remove('sm-open'); openId = null; panel.setAttribute('aria-hidden', 'true');
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
  }
  function badge(t, cls) { return '<span class="sm-tag sm-' + cls + '">' + esc(t) + '</span>'; }

  // ---- v=n fixes (explain.js only; build_reasoning.js / .py untouched, so JS<->Python parity is unchanged) ----
  // 1. Clues list: which reasoning steps are checks that FIRED. build_reasoning's s4 why_good keeps a step only if its text contains the word "clue",
  //    which drops fired creek steps ("meets the creek rule ...") and fired LiDAR steps, and keeps unfired ones ("No clue fired ...", "did not count as a clue ...").
  //    Mirror section 1's own count instead: the checks are rock type, mineral record, old workings, creek setting, LiDAR hollow, reported find.
  function firedSteps(sm) {
    return sm.s1_reasoning.steps.filter(s => {
      const t = s.text || '';
      switch (s.layer) {
        case 'geology': return /one clue in favour/.test(t);
        case 'minocc': return /counts as a clue/.test(t) && !/does not count as a clue/.test(t);
        case 'workings': return true;
        case 'hydrology': return /meets the creek rule/.test(t);
        case 'lidar': case 'finds': return true;
        default: return false;
      }
    });
  }
  // 2. Sources: dedupe by URL (normalised: lower case, no trailing slash / fragment), keeping the first occurrence and order.
  const urlKey = u => String(u || '').trim().toLowerCase().replace(/#.*$/, '').replace(/\/+$/, '');
  function dedupeSources(list) { const seen = new Set(), out = []; (list || []).forEach(s => { const k = urlKey(s.url) || ('id:' + s.id); if (!seen.has(k)) { seen.add(k); out.push(s); } }); return out; }
  function srcLink(id, ex) { const s = ex.sources[id]; if (!s) return ''; const part = s.status !== 'opened'; return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + ' ↗</a>' + (part ? ' ' + badge('partly read', 'weak') : ''); }

  function render(p, sm, ex) {
    const hot = p.kind === 'hotspot', mat = p.material;
    const S2 = sm.s2_science, S4 = sm.s4_support, srcs = dedupeSources(S4.sources || []);
    const partial = srcs.filter(s => s.status !== 'opened');
    const limits = [];
    limits.push('This is an <b>inferred lead</b> built from public data, not a recorded find and not proof. Mapped ground is not permission to fossick.');
    if (S2.suites_note) limits.push('<b>No named host rock for this cell.</b> ' + esc(S2.suites_note));
    if (mat === 'Sapphire') limits.push('<b>All sapphire cells</b> are ranked on a permissive basalt host only and are capped at LOW confidence. The host unit is not stored with the cell' + (p.cap_note ? ' (' + esc(String(p.cap_note).replace(/\.\s*$/, '')) + ')' : '') + '.');
    const weak = (S2.suites || []).filter(s => s.for_this_material && /permissive|not-supported|not-a-known/.test(s.for_this_material.status));
    if (weak.length) limits.push('<b>Possible, not documented:</b> the link between this rock suite and ' + esc(mat) + ' is only ' + weak.map(s => '“' + esc(stat(s.for_this_material.status)[0].toLowerCase()) + '”').join(' / ') + '. Treat it as a guess.');
    if (p.slope_deg != null || (sm.s1_reasoning.steps || []).some(s => /slope/i.test(s.text))) limits.push('<b>Slope and elevation come from a ~50 m elevation model</b> (Queensland Government regional export), not the 1 m LiDAR. Local detail will differ; check on site.');
    if (partial.length) limits.push('<b>' + partial.length + ' of ' + srcs.length + ' sources were only partly read</b> (abstract, catalogue page or search excerpt); they are tagged “partly read” in section 4.');
    let h = '<h2 class="sm-h">' + esc(sm.title) + '</h2><div class="sm-id">Cell ' + esc(p.id) + ' · ' + esc(mat) + (hot ? ' · score ' + esc(p.score) : ' · similarity ' + esc(p.similarity)) + '</div>';
    h += '<div class="sm-nav"><button type="button" class="sm-jump" data-to="sm-s1">1 Reasoning</button><button type="button" class="sm-jump" data-to="sm-s2">2 Science</button><button type="button" class="sm-jump" data-to="sm-s3">3 Examples</button><button type="button" class="sm-jump" data-to="sm-s4">4 Sources</button></div>';
    h += '<div class="sm-lim"><div class="sm-k">Read this first: honest limits</div><ul>' + limits.map(l => '<li>' + l + '</li>').join('') + '</ul></div>';
    // 1
    const lay = ex.layers || {};
    h += '<section id="sm-s1"><h3>1 · Why this cell was flagged</h3><p class="sm-sub">Built only from this cell’s own data. Every number is copied from the cell or is a fixed rule threshold.</p><ol class="sm-steps">' +
      sm.s1_reasoning.steps.map(s => '<li>' + (lay[s.layer] ? '<span class="sm-chip">' + esc(lay[s.layer].label) + '</span> ' : (s.layer ? '<span class="sm-chip">' + esc(s.layer) + '</span> ' : '')) + esc(s.text) + '</li>').join('') + '</ol>' +
      (sm.s1_reasoning.caveats.length ? '<div class="sm-cav"><div class="sm-k">Caveats</div><ul>' + sm.s1_reasoning.caveats.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul></div>' : '') + '</section>';
    // 2
    h += '<section id="sm-s2"><h3>2 · The science: why ' + esc(mat.toLowerCase()) + ' occurs where it does</h3>' +
      '<div class="sm-k">What it is</div><p>' + esc(S2.what) + '</p><div class="sm-k">How it forms</div><p>' + esc(S2.how_forms) + '</p><div class="sm-k">Why it collects where it does</div><p>' + esc(S2.why_collects) + '</p>' +
      (S2.field_id && S2.field_id.length ? '<div class="sm-k">How to recognise it</div><ul>' + S2.field_id.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
      '<div class="sm-k">Rock suite for this cell</div>' +
      (S2.suites_note ? '<p class="sm-note">' + esc(S2.suites_note) + '</p>' : '') +
      (S2.suites || []).map(s => { const st = s.for_this_material ? stat(s.for_this_material.status) : null;
        return '<div class="sm-card"><div class="sm-card-t">' + esc(s.name) + (s.unit ? ' <span class="sm-un">(mapped unit: ' + esc(s.unit) + ')</span>' : ' <span class="sm-un">(general background, no unit stored)</span>') + '</div>' +
          '<div class="sm-un">' + esc(s.age) + '</div><p>' + esc(s.plain) + '</p><p><b>Role for ' + esc(mat.toLowerCase()) + ':</b> ' + esc(s.role) + '</p>' +
          (st ? '<p>' + badge(st[0], st[1]) + ' ' + esc(s.for_this_material.text) + '</p>' : '<p>' + badge('No documented link', 'bad') + '</p>') + '</div>'; }).join('') +
      ((S2.unit_notes || []).length ? '<div class="sm-k">Notes on this unit</div>' + S2.unit_notes.map(n => '<p>' + badge(stat(n.status)[0], stat(n.status)[1]) + ' ' + esc(n.text) + '</p>').join('') : '') +
      (S2.material_caveats && S2.material_caveats.length ? '<div class="sm-cav"><div class="sm-k">Caveats for ' + esc(mat.toLowerCase()) + '</div><ul>' + S2.material_caveats.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul></div>' : '') + '</section>';
    // 3
    h += '<section id="sm-s3"><h3>3 · Comparable examples elsewhere</h3><p class="sm-sub">Places where ' + esc(mat.toLowerCase()) + ' is known in similar settings. These are context, not predictions for this cell. Links need a network.</p>' +
      sm.s3_examples.map(e => '<div class="sm-card"><div class="sm-card-t">' + esc(e.name) + '</div><div class="sm-un">' + esc(e.where) + '</div><p>' + esc(e.context) + '</p>' +
        (e.note ? '<p class="sm-note">' + esc(e.note) + '</p>' : '') +
        '<div class="sm-src">Source: ' + (e.url ? '<a href="' + esc(e.url) + '" target="_blank" rel="noopener noreferrer">' + esc((ex.sources[e.src] || {}).title || e.src) + ' ↗</a>' : esc(e.src)) + ((ex.sources[e.src] || {}).status !== 'opened' ? ' ' + badge('partly read', 'weak') : '') +
        ((e.also || []).length ? '<br>Also: ' + e.also.map(a => srcLink(a, ex)).join('; ') : '') + '</div></div>').join('') + '</section>';
    // 4
    h += '<section id="sm-s4"><h3>4 · Supporting sources and data layers used</h3>' +
      (hot && firedSteps(sm).length ? '<div class="sm-k">Clues that fired for this cell</div><ul>' + firedSteps(sm).map(s => '<li>' + esc(s.text) + '</li>').join('') + '</ul>' : '<div class="sm-k">Clues that fired</div><p class="sm-note">' + (hot ? 'No clue fired for this cell: it was ranked only on a permissive rock weight below the 0.6 clue threshold.' : 'Unworked cells have no recorded find; they are listed because their surroundings resemble productive ground (see step list in section 1).') + '</p>') +
      '<div class="sm-k">Data layers used for this cell</div>' +
      S4.layers.map(L => '<details class="sm-lay"><summary>' + esc(L.label) + '</summary><p><b>What:</b> ' + esc(L.what) + '</p><p><b>Why it matters:</b> ' + esc(L.why) + '</p><p><b>Limits:</b> ' + esc(L.limits) + '</p></details>').join('') +
      '<div class="sm-k">Sources (' + srcs.length + ')</div><ul class="sm-srcs">' +
      srcs.map(s => '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + ' ↗</a> ' + (s.status === 'opened' ? badge('read', 'ok') : badge('partly read: ' + s.status, 'weak')) + '</li>').join('') + '</ul>' +
      '<p class="sm-note">' + esc(S4.disclaimer) + '</p></section>';
    return h;
  }

  // 20261216b: extra composite signals recorded per cell (vegetation stress, lava proximity, licensed forum finds); shown in "Why this rank"
  function sigs(p) {
    const J = v => { if (typeof v === 'string') { try { return JSON.parse(v); } catch (e) { return null; } } return v; };
    const v = J(p.veg_signal), l = J(p.lava_signal), f = J(p.forum_signal); if (!v && !l && !f && p.lava_group_id === undefined) return '';
    let h = '<div class="sm-sec sm-sigs" data-sigs="1"><h3>Other signals in this score</h3><ul>';
    if (v) h += '<li>Vegetation stress (biogeochemical indicator): ' + (v.delta ? '+' + v.delta + ', ' : '') + esc(v.text) + (v.scene ? ' (Sentinel-2 scene ' + esc(v.scene) + ')' : '') + '</li>';
    h += '<li>Lava: lava_group_id <b>' + esc(p.lava_group_id || 'none') + '</b>, lava_field <b>' + esc(p.lava_field || 'none') + '</b>. ' + (l ? esc(l.text) + (l.weight ? ' Weight ' + l.weight + ', +' + l.delta + ' (' + esc(l.cap) + ').' : ' lava_proximity weight 0 for this cell' + (l.gem_class ? ' (no GSQ MinOcc gem record within 5 km).' : ' (not a gem class; never used for gold).')) : '') + '</li>';
    if (f) h += '<li>' + esc(f.text) + (f.delta ? ' (licensed record in zone ' + esc((f.zones || []).join(', ')) + ')' : '') + '</li>';
    return h + '</ul></div>';
  }
  async function openFor(cid, trigger) {
    const p = (typeof HOT_BY_ID !== 'undefined' && HOT_BY_ID[cid]); if (!p) return;
    lastFocus = trigger || null;
    ensurePanel(); const body = panel.querySelector('.sm-body');
    // do not fight the list or the layer menu
    if (window.gfList && window.gfList.isOpen()) window.gfList.close();
    if (window.innerWidth < 700 && menuOpen()) document.getElementById('panelToggle').click();
    body.innerHTML = '<p class="sm-sub">Loading…</p>'; panel.querySelector('.sm-ttl').textContent = (p.kind === 'hotspot' ? 'Ranked hotspot' : 'Unworked ground') + ' · See more';
    panel.setAttribute('aria-hidden', 'false'); document.body.classList.add('sm-open'); openId = cid; body.scrollTop = 0;
    try {
      const ex = await loadEx(); if (openId !== cid) return;
      if (!window.GFExplain) throw new Error('build_reasoning.js not loaded');
      const sm = window.GFExplain.buildSeeMore({ properties: p }, ex);
      body.innerHTML = render(p, sm, ex) + sigs(p) + (window.gfSrc ? gfSrc(['explain', p.kind === 'unworked' ? 'unworked' : 'hotspot', 'geology', 'minocc_local']) : ''); body.scrollTop = 0; window.__smLast = { id: cid, sm };
      try { body.focus({ preventScroll: true }); } catch (e) {}
    } catch (e) { console.warn('see more', e); body.innerHTML = '<p class="sm-note">Could not build the detail view (' + esc(e.message) + ').</p>'; }
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.sm-btn'); if (!b) return; e.preventDefault(); e.stopPropagation(); openFor(b.dataset.cid, b); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('sm-open')) close(); });
  // close if the list or the layer menu opens, or the info sheet is closed
  new MutationObserver(() => { if (document.body.classList.contains('sm-open') && (document.body.classList.contains('list-open') || (window.innerWidth < 700 && menuOpen()))) close(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  const hs = setInterval(() => { const s = document.getElementById('hot-sheet'); if (!s) return; clearInterval(hs); new MutationObserver(() => { if (s.style.display === 'none') close(); }).observe(s, { attributes: true, attributeFilter: ['style'] }); }, 300);
  window.gfExplain = { open: openFor, close, isOpen: () => document.body.classList.contains('sm-open'), ready: () => !!EX };
  // warm the content (cached by the service worker) once the page is idle
  setTimeout(() => loadEx().catch(() => {}), 2500);
})();
