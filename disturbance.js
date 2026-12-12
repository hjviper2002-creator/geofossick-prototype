/* GeoFossick DISTURBANCE ALERTS demo layer. Self-contained and additive: loads after app.js, uses the global `map`, touches no app.js code.
   ALL EVENTS ARE INVENTED EXAMPLE DATA (disturbance-demo/example_events.geojson, ids EX-nn). Boosts are real boost.py outputs on real engine cells.
   Spec: ../specs/DISTURBANCE_ALERTS.md */
(function () {
  const T = {
    burn:     { label: 'Burn',               color: '#E5239B', glyphOnFill: '#fff' },
    slide:    { label: 'Ground movement',    color: '#8A4B1F', glyphOnFill: '#fff' },
    clearing: { label: 'Other disturbance',  color: '#F2F2F2', glyphOnFill: '#111' },
  };
  const CONFC = { HIGH: 'solid', MEDIUM: 'half', LOW: 'hollow' };
  const SAFETY = {
    burn: 'Falling limbs and trees, ash pits and hot stumps, slippery ash on slopes. Burnt ground can be re-covered by grass within weeks.',
    slide: 'Unstable slopes and undercut banks, rockfall from the scarp, and more movement after heavy rain. Do not work below a fresh scarp.',
    clearing: 'Active machinery, deep cuts and spoil heaps. This is usually someone else\u2019s work site.',
  };
  const css = document.createElement('style');
  css.textContent = `#dst-sheet{position:absolute;left:50%;transform:translateX(-50%);bottom:0;width:min(520px,96%);max-height:62%;overflow:auto;background:#fff;border-radius:14px 14px 0 0;box-shadow:0 -4px 18px #0006;padding:12px 14px 14px;z-index:5;font:13px system-ui,sans-serif;display:none}
  #dst-sheet h2{margin:0 0 2px;font-size:16px}#dst-sheet .k{color:#555;font-size:11px;text-transform:uppercase;letter-spacing:.04em;margin-top:8px}
  #dst-sheet .ex{background:#111;color:#fff;font-size:11px;padding:3px 8px;border-radius:4px;display:inline-block;margin-bottom:6px}
  #dst-sheet .haz{border:2px solid #111;background:#fff3cd;padding:6px 8px;border-radius:6px;margin-top:8px}
  #dst-sheet .boost{font-size:15px;font-weight:700}#dst-sheet button{min-height:44px;min-width:48px;margin:6px 6px 0 0;border:1px solid #444;background:#f4f1ea;border-radius:8px;font-size:13px}
  #dst-sheet .x{position:absolute;right:8px;top:6px;border:0;background:none;font-size:22px;min-height:44px}
  #dst-wm{position:absolute;left:8px;bottom:26px;background:#111;color:#fff;padding:3px 8px;font:700 11px system-ui;border-radius:4px;z-index:3;pointer-events:none;letter-spacing:.05em}
  #dst-panel .legend canvas{vertical-align:middle;margin-right:6px}#dst-panel .lg{display:flex;align-items:center;margin:3px 0;font-size:12px}
  #dst-panel .pv{background:#f4f1ea;border-radius:6px;padding:6px;font-size:11px;margin-top:4px}#dst-panel select{max-width:100%}`;
  document.head.appendChild(css);

  /* ---------- icon drawing (canvas, so the legend and the map use identical art) ---------- */
  function draw(type, conf, tier, haz, px) {
    const S = px || 56, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
    const m = S / 2, r = S * (tier === 'B' ? 0.30 : 0.40), col = tier === 'B' ? '#9AA0A6' : T[type].color;
    const dia = rr => { g.beginPath(); g.moveTo(m, m - rr); g.lineTo(m + rr, m); g.lineTo(m, m + rr); g.lineTo(m - rr, m); g.closePath(); };
    dia(r + 3); g.fillStyle = '#fff'; g.fill();                                 // white casing
    dia(r); g.fillStyle = '#fff'; g.fill();
    g.save(); dia(r); g.clip();
    if (tier === 'B' || CONFC[conf] === 'solid') { g.fillStyle = col; g.fillRect(0, 0, S, S); }
    else if (CONFC[conf] === 'half') { g.fillStyle = col; g.fillRect(0, m, S, m); }   // lower half filled = medium
    g.restore();
    dia(r); g.lineWidth = 2.2; g.strokeStyle = type === 'clearing' && tier !== 'B' ? '#111' : (tier === 'B' ? '#5f6368' : col); g.stroke();
    if (type === 'clearing' && tier !== 'B') { dia(r + 1.2); g.lineWidth = 1.2; g.strokeStyle = '#111'; g.stroke(); }
    // glyph (never a flame or a triangle: those belong to the hazard layer)
    const onFill = tier === 'B' || CONFC[conf] === 'solid'; g.strokeStyle = g.fillStyle = onFill ? (tier === 'B' ? '#fff' : T[type].glyphOnFill) : '#111';
    g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; const u = r / 10;
    if (type === 'burn') { [-3, 0, 3].forEach((dy, i) => { g.beginPath(); const hw = (i === 1 ? 5 : 3.5) * u; g.moveTo(m - hw, m + dy * u); g.lineTo(m + hw, m + dy * u); g.stroke(); }); }
    else if (type === 'slide') { [-2.2, 1.6].forEach(dy => { g.beginPath(); g.moveTo(m - 4 * u, m + (dy - 1.4) * u); g.lineTo(m, m + (dy + 1.6) * u); g.lineTo(m + 4 * u, m + (dy - 1.4) * u); g.stroke(); }); }
    else { g.beginPath(); g.moveTo(m + 1 * u, m - 3.6 * u); g.lineTo(m - 3.6 * u, m - 3.6 * u); g.lineTo(m - 3.6 * u, m + 3.6 * u); g.lineTo(m + 3.6 * u, m + 3.6 * u); g.lineTo(m + 3.6 * u, m - 1 * u); g.stroke(); }
    if (haz) { g.beginPath(); g.arc(S - 11, 11, 9, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#111'; g.stroke(); g.fillStyle = '#111'; g.font = 'bold 13px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', S - 11, 12); }
    return c;
  }
  function hatch(color, dark) {
    const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d');
    g.strokeStyle = color; g.lineWidth = 2; g.beginPath(); g.moveTo(-2, 18); g.lineTo(18, -2); g.moveTo(-2, 10); g.lineTo(10, -2); g.moveTo(6, 18); g.lineTo(18, 6); g.stroke();
    if (dark) { g.strokeStyle = dark; g.lineWidth = 1; g.beginPath(); g.moveTo(-2, 19); g.lineTo(19, -2); g.stroke(); }
    return g.getImageData(0, 0, 16, 16);
  }
  const imgData = cv => cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);

  /* ---------- state ---------- */
  const st = { on: true, types: { burn: true, slide: true, clearing: true }, debug: false, haz: false, evs: null, polys: null };
  const $ = id => document.getElementById(id);
  const F = (arr) => ({ type: 'FeatureCollection', features: arr });
  const cen = g => { const r = g.coordinates[0]; let x = 0, y = 0; r.slice(0, -1).forEach(p => { x += p[0]; y += p[1]; }); return [x / (r.length - 1), y / (r.length - 1)]; };
  const bb = g => { const r = g.coordinates[0]; return [Math.min(...r.map(p => p[0])), Math.min(...r.map(p => p[1])), Math.max(...r.map(p => p[0])), Math.max(...r.map(p => p[1]))]; };
  const ringOf = (g, pad = 35) => { const [w, s, e, n] = bb(g); const dy = pad / 111320, dx = pad / (111320 * Math.cos((s + n) / 2 * Math.PI / 180)); return [[w - dx, s - dy], [e + dx, s - dy], [e + dx, n + dy], [w - dx, n + dy], [w - dx, s - dy]]; };

  function hazFor(p) { return st.haz && p.type === 'burn'; }
  function rebuild() {
    const evs = st.evs.features, pm = {}; st.polys.features.forEach(f => pm[f.properties.id] = f);
    const vis = evs.filter(f => st.types[f.properties.type] && (st.debug || !f.properties.suppressed));
    map.getSource('dst-ev').setData(F(vis.map(f => ({ ...f, properties: { ...f.properties, _sup: f.properties.suppressed ? 1 : 0, _op: +(0.35 + 0.65 * f.properties.age_factor).toFixed(2) } }))));
    const ring = [], anc = [];
    vis.filter(f => !f.properties.suppressed).forEach(f => {
      const p = f.properties, poly = pm[p.polygon_id]; if (!poly) return;
      ring.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: ringOf(poly.geometry) }, properties: { type: p.type, tier: p.tier, fresh: p.age_days <= 365 && p.tier === 'A' ? 1 : 0, _op: +(0.35 + 0.65 * p.age_factor).toFixed(2), id: p.event_id } });
      anc.push({ type: 'Feature', geometry: { type: 'Point', coordinates: cen(poly.geometry) }, properties: { ...p, icon: `dst|${p.type}|${p.confidence}|${p.tier}|${hazFor(p) ? 1 : 0}`, _op: +(0.35 + 0.65 * p.age_factor).toFixed(2) } });
    });
    map.getSource('dst-ring').setData(F(ring)); map.getSource('dst-anc').setData(F(anc));
  }

  function setup() {
    ['burn', 'slide', 'clearing'].forEach(t => map.addImage('dst-hatch-' + t, hatch(T[t].color, t === 'clearing' ? '#111' : null), { pixelRatio: 2 }));
    map.on('styleimagemissing', e => { if (!e.id.startsWith('dst|')) return; const [, t, c, tier, h] = e.id.split('|'); const cv = draw(t, c, tier, h === '1'); if (!map.hasImage(e.id)) map.addImage(e.id, imgData(cv), { pixelRatio: 2 }); });
    const E = { type: 'geojson', data: F([]) };
    map.addSource('dst-poly', { type: 'geojson', data: F([]) }); map.addSource('dst-ev', E); map.addSource('dst-ring', { type: 'geojson', data: F([]) }); map.addSource('dst-anc', { type: 'geojson', data: F([]) });
    const L = (l) => map.addLayer(l);
    // context: ranked polygons + prospectivity pins in the private app's styling (CONF colours)
    const CONF = ['match', ['get', 'confidence'], 'HIGH', '#ff4d4d', 'MEDIUM', '#ffb000', '#d6d6d6'];
    L({ id: 'dst-ctx-fill', type: 'fill', source: 'dst-poly', paint: { 'fill-color': CONF, 'fill-opacity': .28 } });
    L({ id: 'dst-ctx-line', type: 'line', source: 'dst-poly', paint: { 'line-color': CONF, 'line-width': 2 } });
    L({ id: 'dst-ctx-pin', type: 'circle', source: 'dst-pin', paint: { 'circle-radius': 6, 'circle-color': CONF, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 }, minzoom: 0 });
    ['burn', 'slide', 'clearing'].forEach(t => {
      L({ id: 'dst-ev-fill-' + t, type: 'fill', source: 'dst-ev', filter: ['all', ['==', ['get', 'type'], t], ['==', ['get', '_sup'], 0]], paint: { 'fill-pattern': 'dst-hatch-' + t, 'fill-opacity': ['get', '_op'] } });
    });
    L({ id: 'dst-ev-line', type: 'line', source: 'dst-ev', filter: ['==', ['get', '_sup'], 0], paint: { 'line-color': ['match', ['get', 'type'], 'burn', T.burn.color, 'slide', T.slide.color, '#111'], 'line-width': 1.2, 'line-opacity': ['get', '_op'] } });
    L({ id: 'dst-ev-sup', type: 'line', source: 'dst-ev', filter: ['==', ['get', '_sup'], 1], paint: { 'line-color': '#444', 'line-width': 1.5, 'line-dasharray': [1, 2] } });
    L({ id: 'dst-ring-casing', type: 'line', source: 'dst-ring', minzoom: 11, paint: { 'line-color': ['match', ['get', 'type'], 'clearing', '#111', '#fff'], 'line-width': ['match', ['get', 'tier'], 'A', 6, 3.5], 'line-opacity': ['get', '_op'] } });
    L({ id: 'dst-ring-halo', type: 'line', source: 'dst-ring', minzoom: 11, filter: ['==', ['get', 'fresh'], 1], paint: { 'line-color': ['match', ['get', 'type'], 'burn', T.burn.color, 'slide', T.slide.color, '#fff'], 'line-width': 12, 'line-blur': 5, 'line-opacity': .35 } });
    L({ id: 'dst-ring', type: 'line', source: 'dst-ring', minzoom: 11, paint: { 'line-color': ['match', ['get', 'tier'], 'B', '#9AA0A6', ['match', ['get', 'type'], 'burn', T.burn.color, 'slide', T.slide.color, '#fff']], 'line-width': ['match', ['get', 'tier'], 'A', 2.6, 1.6], 'line-dasharray': ['match', ['get', 'tier'], 'A', ['literal', [2.2, 1.4]], ['literal', [1, 2]]], 'line-opacity': ['get', '_op'] } });
    L({ id: 'dst-icon', type: 'symbol', source: 'dst-anc', layout: { 'icon-image': ['get', 'icon'], 'icon-anchor': 'bottom-left', 'icon-offset': [3, -3], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': 1 }, paint: { 'icon-opacity': ['get', '_op'] } });
    L({ id: 'dst-hit', type: 'circle', source: 'dst-anc', paint: { 'circle-radius': 24, 'circle-color': '#000', 'circle-opacity': 0 }, layout: {} });
    map.on('click', 'dst-hit', e => { const f = e.features[0]; if (f) openSheet(f.properties); });
    map.on('mouseenter', 'dst-hit', () => map.getCanvas().style.cursor = 'pointer'); map.on('mouseleave', 'dst-hit', () => map.getCanvas().style.cursor = '');
  }

  const money = v => (v >= 0 ? '+' : '') + v.toFixed(3);
  function openSheet(p) {
    const sh = $('dst-sheet'), mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const d = s => { const x = new Date(s); return x.getUTCDate() + ' ' + mon[x.getUTCMonth()] + ' ' + x.getUTCFullYear(); };
    const fresh = p.age_days <= 365 ? 'Fresh' : 'Older';
    const title = ({ burn: `${fresh} burn \u00b7 ${p.subtype.replace('_', ' ')}`, slide: `Ground movement \u00b7 ${p.subtype.replace('_', ' ')}`, clearing: `New disturbance \u00b7 ${p.subtype.replace('_', ' ')}` })[p.type];
    const boost = p.tier === 'A'
      ? `<div class="boost">Rank ${money(+p.boost)}</div><div>${p.material}: ${(+p.pre).toFixed(3)} \u2192 ${(+p.post).toFixed(3)} \u00b7 age factor ${(+p.age_factor).toFixed(2)} \u00b7 lithology weight ${p.lw} \u00b7 ${p.gap_m ? p.gap_m + ' m from the polygon edge' : 'overlaps the ranked polygon'}</div>`
      : `<div class="boost">No rank change</div><div>${+p.boost > 0 ? 'Boost ' + money(+p.boost) + ' is below the 0.005 display threshold.' : (p.gate_ok ? 'Event is old or low confidence.' : `Prospectivity gate not met (cell base score ${p.base}, lithology weight ${p.lw}). Disturbance alone never creates a hotspot.`)}</div>`;
    const hz = hazFor(p) ? `<div class="haz"><b>ACTIVE FIRE WARNING / EXTREME FIRE DANGER (simulated)</b><br>Hazard information takes precedence. Notifications for this event are held and no opportunity wording is shown. <u>Open hazard layer</u></div>` : '';
    sh.innerHTML = `<button class="x" aria-label="Close">\u00d7</button><span class="ex">EXAMPLE DATA \u00b7 invented event ${p.event_id}</span><h2>${title}</h2>
      <div class="k">When</div>${d(p.date_start)} \u2013 ${d(p.date_end)} (${p.date_precision}) \u00b7 about ${p.age_days} days ago
      <div class="k">Confidence</div>${p.confidence} \u00b7 ${p.evidence_type.toUpperCase()} \u00b7 ${p.evidence}
      <div class="k">Prospectivity effect</div>${boost}
      <div class="k">Access</div>${p.access_note ? p.access_note : 'Licence needed; no extra permission in our data'} <span style="color:#777">(legal outcome used: ${p.legal_outcome}, a demo proxy)</span>
      <div class="k">Safety</div>${SAFETY[p.type]} <u>See hazard layer</u>${hz}
      <div class="k">Signals fired</div>geology, creek, <b>disturbance:${p.type}</b>
      <div><button disabled>Pin this spot</button><button disabled>Fossicking here?</button><button disabled>Mute this event</button></div>
      <div style="font-size:10px;color:#777;margin-top:6px">Information only, not legal advice. Prospectivity is inferred, not a find record.</div>${window.gfSrc ? gfSrc('demo') : ''}`;
    sh.style.display = 'block'; sh.querySelector('.x').onclick = () => sh.style.display = 'none';
  }

  function icoRow(type, conf, tier, label) { const cv = draw(type, conf, tier, false, 40); cv.style.width = '24px'; cv.style.height = '24px'; const d = document.createElement('div'); d.className = 'lg'; d.appendChild(cv); d.appendChild(document.createTextNode(label)); return d; }
  function panel() {
    const host = document.createElement('div'); host.id = 'dst-panel';
    host.innerHTML = `<div class="small" style="margin:6px 0 2px"><b>Disturbance alerts</b> <i>(EXAMPLE DATA)</i></div>
      <label class="row" id="dst-row"><input type="checkbox" id="dst-on" checked> <span class="n">Disturbance alerts layer <i class="small">(rings z≥11)</i><i class="zh">zoom in to see rings</i></span></label>
      <label class="row"><input type="checkbox" id="dst-t-burn" checked> Burns</label>
      <label class="row"><input type="checkbox" id="dst-t-slide" checked> Ground movement</label>
      <label class="row"><input type="checkbox" id="dst-t-clearing" checked> Other disturbance</label>
      <div class="row"><button id="dst-fly">Fly to examples</button><button id="dst-fly2">Close-up</button></div>
      <details id="dst-legend-sec"><summary>Disturbance symbols</summary><div class="legend" id="dst-legend"><div class="small">(shape = type, fill = confidence, outline ring = ranked polygon affected)</div></div></details>
      <details id="dst-tools"><summary>Demo/testing tools</summary>
        <label class="row"><input type="checkbox" id="dst-debug"> Show suppressed events (debug)</label>
        <label class="row"><input type="checkbox" id="dst-haz"> Simulate active fire warning on burns</label>
        <div class="row"><button id="dst-pulse">Replay pulse</button></div>
        <div class="small"><b>Notification preview</b> (burn + slides opted in; other types off)</div>
        <select id="dst-scn"><option value="normal">Sun 10:00, normal</option><option value="quiet">Sun 22:30, quiet hours</option><option value="hazard">10:00, active fire warning</option></select>
        <div class="pv" id="dst-pv"></div></details>`;
    const hb = $('cat-body-haz'); if (hb) hb.appendChild(host); else { const ps = $('panel'); ps.insertBefore(host, ps.querySelector(':scope > p.small:last-of-type')); }
    const lg = $('dst-legend');
    [['burn', 'HIGH', 'Burn or backburn (hatched area)'], ['slide', 'HIGH', 'Landslide, slump, rockfall, erosion scar'], ['clearing', 'HIGH', 'Clearing, road cut, excavation']].forEach(([t, c, l]) => lg.appendChild(icoRow(t, c, 'A', l)));
    lg.appendChild(icoRow('burn', 'HIGH', 'A', 'Confidence HIGH = solid fill')); lg.appendChild(icoRow('burn', 'MEDIUM', 'A', 'MEDIUM = lower half filled')); lg.appendChild(icoRow('burn', 'LOW', 'A', 'LOW = hollow'));
    lg.appendChild(icoRow('burn', 'HIGH', 'B', 'Grey small = near a ranked polygon, no boost (info only)'));
    const cmp = document.createElement('div'); cmp.className = 'small'; cmp.innerHTML = '<b>Not the same as</b>'; lg.appendChild(cmp);
    const pin = document.createElement('div'); pin.className = 'lg'; pin.innerHTML = '<svg width="24" height="24"><circle cx="12" cy="12" r="6" fill="#ff4d4d" stroke="#fff" stroke-width="1.5"/></svg>Prospectivity pin: round dot, confidence colour'; lg.appendChild(pin);
    const hz = document.createElement('div'); hz.className = 'lg'; hz.innerHTML = '<svg width="24" height="24"><path d="M12 3 L22 21 H2Z" fill="#F7941D" stroke="#111" stroke-width="1.5"/><text x="12" y="19" font-size="11" font-weight="700" text-anchor="middle">!</text></svg>Hazard icon: triangle, fire-danger colours'; lg.appendChild(hz);
    const nd = document.createElement('div'); nd.className = 'small'; nd.textContent = 'White "!" badge on a diamond = a hazard applies, see the hazard layer.'; lg.appendChild(nd);
    const upd = () => { st.on = $('dst-on').checked; ['burn', 'slide', 'clearing'].forEach(t => st.types[t] = $('dst-t-' + t).checked); st.debug = $('dst-debug').checked; st.haz = $('dst-haz').checked;
      const v = st.on ? 'visible' : 'none'; map.getStyle().layers.filter(l => l.id.startsWith('dst-')).forEach(l => map.setLayoutProperty(l.id, 'visibility', v)); rebuild(); pv(); const wm = $('dst-wm'); if (wm) wm.style.display = st.on ? '' : 'none'; if (!st.on && $('dst-sheet')) $('dst-sheet').style.display = 'none'; if (window.gfLayersChanged) window.gfLayersChanged(); };
    ['dst-on', 'dst-t-burn', 'dst-t-slide', 'dst-t-clearing', 'dst-debug', 'dst-haz'].forEach(i => $(i).onchange = upd);
    $('dst-scn').onchange = pv;
    $('dst-fly').onclick = () => map.fitBounds([[152.35, -26.88], [152.99, -26.05]], { padding: 40, duration: 1200 });
    $('dst-fly2').onclick = () => { const f = st.evs.features.find(x => x.properties.event_id === 'EX-01'); const c = cen(f.geometry); map.flyTo({ center: c, zoom: 14.2, duration: 1200 }); };
    $('dst-pulse').onclick = pulse;
    const zr = () => $('dst-row').classList.toggle('rings-below', map.getZoom() < 11); map.on('zoomend', zr); zr();
  }
  let prev;
  function pv() { if (!prev) return; const s = $('dst-scn').value, v = prev[s]; const hz = st.haz && s !== 'hazard' ? '<br><i>(hazard simulation is on: burn events are held)</i>' : '';
    $('dst-pv').innerHTML = `<b>${v.now.replace('T', ' ').slice(0, 16)}</b><br>` + (v.notifications.length ? v.notifications.map(n => `\u2022 ${n.title}: ${n.body} <i>(${n.event_ids.join(', ')})</i> \u2192 delivers ${n.deliver_at.slice(0, 16).replace('T', ' ')}`).join('<br>') : 'No notification.') + '<br><span style="color:#555">Not notified: ' + v.decisions.filter(d => d.result !== 'notify').map(d => `${d.event_id} ${d.result}`).join(', ') + '</span>' + hz; }
  let pt;
  function pulse() { clearInterval(pt); if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const t0 = performance.now(); pt = setInterval(() => { const t = performance.now() - t0; if (t > 8000) { map.setPaintProperty('dst-ring-halo', 'line-opacity', .35); clearInterval(pt); return; } map.setPaintProperty('dst-ring-halo', 'line-opacity', .35 + .3 * Math.sin(t / 220)); }, 90); }

  async function start() {
    const [ev, po, pr] = await Promise.all(['example_events', 'example_ranked_polygons', 'notify_preview'].map(n => fetch(`disturbance-demo/${n}.geojson`.replace('notify_preview.geojson', 'notify_preview.json')).then(r => r.json())));
    st.evs = ev; st.polys = po; prev = pr;
    map.addSource('dst-pin', { type: 'geojson', data: F(po.features.map(f => ({ type: 'Feature', geometry: { type: 'Point', coordinates: cen(f.geometry) }, properties: f.properties }))) });
    setup(); map.getSource('dst-poly').setData(po); panel(); rebuild(); pv(); pulse();
    const wm = document.createElement('div'); wm.id = 'dst-wm'; wm.textContent = 'DISTURBANCE DEMO: EXAMPLE DATA, NOT REAL DETECTIONS'; (document.getElementById('gf-mg-legend') || document.body).appendChild(wm);
    const sh = document.createElement('div'); sh.id = 'dst-sheet'; document.body.appendChild(sh);
    window.__dst = { st, rebuild, openSheet, draw }; window.__dstReady = true;
  }
  (function wait() { if (window.__ready) start().catch(e => console.error('disturbance demo', e)); else setTimeout(wait, 100); })();
})();
