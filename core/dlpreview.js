/* GeoFossick offline download size preview (v=20270102a).
   20270102a: before any offline pack download the user sees the estimated size split into map tiles, features and
   places, plus how much browser storage is in use and left (navigator.storage.estimate), and a warning when the
   download would not fit the browser quota or the shared 5 GB offline budget. Reads no network; the numbers come from
   each pack's own manifest. Programmatic download APIs are unchanged; only the buttons ask first. */
(function (G) {
  'use strict';
  var V = '20270102a', BUDGET = 5368709120;
  function mb(n) { n = Math.max(0, Number(n) || 0); return n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.ceil(n / 1000)) + ' KB'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function quota() {
    if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve({ usage: 0, quota: 0, known: false });
    return navigator.storage.estimate().then(function (e) { return { usage: e.usage || 0, quota: e.quota || 0, known: !!e.quota }; }).catch(function () { return { usage: 0, quota: 0, known: false }; });
  }
  /* o: { title, tiles, features, places, counts: {tiles, features, places} (optional), basis: {tiles, features, places} text, already (bytes already saved), note } */
  function assess(o, q) {
    var total = (o.tiles || 0) + (o.features || 0) + (o.places || 0), need = Math.max(0, total - (o.already || 0));
    var free = q.known ? Math.max(0, q.quota - q.usage) : null, warn = [], block = false;
    if (q.known && need > free) { warn.push('Not enough browser storage: this needs about ' + mb(need) + ' but only ' + mb(free) + ' is free. Delete other downloads or free space on the phone.'); block = true; }
    if (q.usage + need > BUDGET) { warn.push('This would take GeoFossick past its 5 GB offline budget (' + mb(q.usage) + ' used + ' + mb(need) + '). Choose less detail or delete another download.'); block = true; }
    if (!block && q.known && free - need < Math.min(0.1 * q.quota, 5e8)) warn.push('Storage is getting low: about ' + mb(free - need) + ' will be left after this download.');
    if (!q.known) warn.push('This browser did not report its storage quota, so free space could not be checked.');
    return { total: total, need: need, usage: q.usage, quota: q.quota, free: free, warn: warn, block: block };
  }
  function row(label, bytes, count, basis) {
    return '<tr><th scope="row">' + label + '</th><td>' + mb(bytes) + '</td><td>' + (count != null ? Number(count).toLocaleString('en-AU') : '—') + '</td><td class="gf-dlp-basis">' + esc(basis || '') + '</td></tr>';
  }
  var css = '#gf-dlp{position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center}' +
    '#gf-dlp .gf-dlp-card{background:#fff;color:#111;max-width:520px;width:100%;max-height:88vh;overflow:auto;border-radius:14px 14px 0 0;padding:14px 14px 18px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 -4px 24px rgba(0,0,0,.3)}' +
    '#gf-dlp h2{font-size:17px;margin:0 0 8px}#gf-dlp table{width:100%;border-collapse:collapse;margin:6px 0}#gf-dlp th,#gf-dlp td{text-align:left;padding:5px 4px;border-bottom:1px solid #e5e7eb;font-size:13px;vertical-align:top}' +
    '#gf-dlp .gf-dlp-basis{color:#475569;font-size:12px}#gf-dlp .gf-dlp-tot td,#gf-dlp .gf-dlp-tot th{font-weight:700;border-bottom:2px solid #111}' +
    '#gf-dlp .gf-dlp-warn{background:#fff4e0;border-left:4px solid #d97b00;padding:6px 8px;margin:6px 0;font-size:13px}#gf-dlp .gf-dlp-bad{background:#fde8e8;border-left-color:#b42318}' +
    '#gf-dlp .gf-dlp-acts{display:flex;gap:8px;margin-top:10px}#gf-dlp button{min-height:44px;flex:1;font-size:15px;border-radius:8px;border:1px solid #334155;background:#fff;color:#111}' +
    '#gf-dlp button.gf-dlp-go{background:#1d4ed8;color:#fff;border-color:#1d4ed8}#gf-dlp button[disabled]{opacity:.45}' +
    '@media (min-width:700px){#gf-dlp{align-items:center}#gf-dlp .gf-dlp-card{border-radius:14px}}';
  function ensureCss() { if (document.getElementById('gf-dlp-css')) return; var s = document.createElement('style'); s.id = 'gf-dlp-css'; s.textContent = css; document.head.appendChild(s); }
  function confirm(o) {
    return quota().then(function (q) {
      var a = assess(o, q), c = o.counts || {}, b = o.basis || {};
      G.__gfDlPreview = { title: o.title, tiles: o.tiles || 0, features: o.features || 0, places: o.places || 0, total: a.total, need: a.need, usage: a.usage, quota: a.quota, warn: a.warn.slice(), block: a.block, open: true, choice: null };
      return new Promise(function (res) {
        ensureCss();
        var old = document.getElementById('gf-dlp'); if (old) old.remove();
        var d = document.createElement('div'); d.id = 'gf-dlp'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'gf-dlp-h');
        d.innerHTML = '<div class="gf-dlp-card"><h2 id="gf-dlp-h">Before you download: ' + esc(o.title) + '</h2>' +
          '<div class="small">Estimated size. Actual size is shown after the download.</div>' +
          '<table><thead><tr><th>Part</th><th>Size</th><th>Items</th><th>Based on</th></tr></thead><tbody>' +
          row('Map tiles', o.tiles, c.tiles, b.tiles) + row('Features', o.features, c.features, b.features) + row('Places', o.places, c.places, b.places) +
          '<tr class="gf-dlp-tot"><th scope="row">Total</th><td id="gf-dlp-total">' + mb(a.total) + '</td><td></td><td class="gf-dlp-basis">' + (o.already ? mb(o.already) + ' already saved' : '') + '</td></tr></tbody></table>' +
          '<div id="gf-dlp-storage">Storage: ' + mb(a.usage) + ' used' + (q.known ? ' of about ' + mb(a.quota) + ' this browser allows · ' + mb(a.free) + ' free' : '') + ' · GeoFossick offline budget 5 GB (5.37 GB).</div>' +
          a.warn.map(function (w) { return '<div class="gf-dlp-warn' + (a.block ? ' gf-dlp-bad' : '') + '" role="alert">⚠ ' + esc(w) + '</div>'; }).join('') +
          (o.note ? '<div class="small" style="margin-top:6px">' + esc(o.note) + '</div>' : '') +
          '<div class="gf-dlp-acts"><button type="button" id="gf-dlp-cancel">Cancel</button><button type="button" class="gf-dlp-go" id="gf-dlp-go"' + (a.block ? ' disabled' : '') + '>Download ' + mb(a.need) + '</button></div></div>';
        document.body.appendChild(d);
        function done(v) { d.remove(); document.removeEventListener('keydown', key); G.__gfDlPreview.open = false; G.__gfDlPreview.choice = v; res(v); }
        function key(e) { if (e.key === 'Escape') done(false); }
        document.addEventListener('keydown', key);
        d.querySelector('#gf-dlp-cancel').onclick = function () { done(false); };
        d.querySelector('#gf-dlp-go').onclick = function () { if (!a.block) done(true); };
        d.addEventListener('click', function (e) { if (e.target === d) done(false); });
        var go = d.querySelector('#gf-dlp-go'); (a.block ? d.querySelector('#gf-dlp-cancel') : go).focus();
      });
    });
  }
  /* path classifier shared by the packs: places = named point places (camps, POIs, towns, ramps, crags, hubs) */
  var PLACE_RE = /(^|\/)(places|osm_poi|poi_[a-z]+|camping|climbing|hubs?|towns?|access_points[^/]*|nav_hubs[^/]*|heritage[^/]*)(\/|_|\.|$)/i;
  function classify(files) {
    var r = { features: 0, places: 0, nf: 0, np: 0 };
    (files || []).forEach(function (f) { var p = f[0], n = Number(f[1]) || 0; if (PLACE_RE.test(p)) { r.places += n; r.np++; } else { r.features += n; r.nf++; } });
    return r;
  }
  G.gfDlPreview = { confirm: confirm, assess: assess, quota: quota, classify: classify, mb: mb, budget: BUDGET, version: V };
})(window);
