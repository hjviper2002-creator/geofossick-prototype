/* GeoFossick Log — Specimen Collection, Field Handoff & Valuation Manager (v=20270102a).
   Shares core/rules.js and core/storage.js ('geofossick_suite_v1') without loading heavy map tiles. */
(function () {
  'use strict';

  var R = window.gfRules;
  var S = window.gfStorage;
  var E = window.gfEngine;
  var esc = R.esc;
  var pendingPhotoDataUrl = '';

  S.touchMeta('log');

  var suiteSlot = document.getElementById('log-suite-slot');
  if (suiteSlot && E) suiteSlot.innerHTML = E.renderSuiteSwitcherHtml('log');

  function money(n) {
    var v = Number(n || 0);
    return '$' + v.toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function flash(msg) {
    var el = document.getElementById('f-msg');
    if (el) el.textContent = msg;
  }

  function updateTenurePreview() {
    var raw = document.getElementById('f-tenure').value.trim();
    var box = document.getElementById('f-tenure-preview');
    if (!raw) { box.hidden = true; return; }
    var cls = R.classifyTenure(raw);
    box.innerHTML = '<b>' + esc(cls.verbatim) + ':</b> ' + esc(cls.notice);
    box.hidden = false;
  }

  function fillFormFromRecord(rec) {
    document.getElementById('f-id').value = rec.id || '';
    document.getElementById('f-source-find-id').value = rec.source_find_id || '';
    document.getElementById('f-mineral').value = rec.mineral || '';
    document.getElementById('f-locality').value = rec.locality || '';
    document.getElementById('f-habit').value = rec.habit || '';
    document.getElementById('f-weight').value = rec.weight_g != null ? rec.weight_g : '';
    document.getElementById('f-dims').value = rec.dimensions_mm || '';
    document.getElementById('f-status').value = rec.lapidary_status || 'Raw';
    document.getElementById('f-lat').value = rec.lat != null ? rec.lat : '';
    document.getElementById('f-lon').value = rec.lon != null ? rec.lon : '';
    document.getElementById('f-tenure').value = rec.tenure_verbatim || '';
    document.getElementById('f-purchase').value = rec.purchase_aud || '';
    document.getElementById('f-est').value = rec.estimated_aud || '';
    document.getElementById('f-sold').value = rec.sold_aud || '';
    document.getElementById('f-notes').value = rec.notes || '';
    pendingPhotoDataUrl = rec.photo || '';
    document.getElementById('form-title').textContent = rec.id ? 'Edit Specimen' : 'Log Specimen / Find';
    updateTenurePreview();
  }

  function clearForm() {
    document.getElementById('log-form').reset();
    document.getElementById('f-id').value = '';
    document.getElementById('f-source-find-id').value = '';
    pendingPhotoDataUrl = '';
    document.getElementById('form-title').textContent = 'Log Specimen / Find';
    document.getElementById('f-tenure-preview').hidden = true;
  }

  function renderHandoffBanner() {
    var box = document.getElementById('log-handoff-box');
    var fromUrl = S.parseHandoffFromLocation(location);
    var queued = S.peekPendingHandoffs();
    var active = fromUrl || (queued.length ? queued[0] : null);
    if (!active) {
      box.hidden = true;
      return;
    }
    var coordsTxt = (active.lat != null && active.lon != null)
      ? active.lat.toFixed(5) + ', ' + active.lon.toFixed(5)
      : 'No GPS coords';
    box.innerHTML =
      '<b>Incoming Find Handoff from GeoFossick</b>' +
      (queued.length > 1 ? ' <span class="log-badge">' + queued.length + ' queued</span>' : '') +
      '<div style="margin:6px 0;font-size:13px">' +
        '<b>' + esc(active.mineral || 'Field Find') + '</b>' +
        (active.weight_g != null ? ' · ' + active.weight_g + ' g' : '') +
        (active.locality ? ' · ' + esc(active.locality) : '') +
        ' · ' + esc(coordsTxt) +
        (active.notes ? '<br><i>' + esc(active.notes) + '</i>' : '') +
      '</div>' +
      '<div class="log-actions" style="margin-top:6px">' +
        '<button type="button" class="log-btn log-btn-green" id="ho-save">Save Directly to Collection</button>' +
        '<button type="button" class="log-btn" id="ho-fill">Load into Form</button>' +
        '<button type="button" class="log-btn" id="ho-dismiss">Dismiss</button>' +
      '</div>';
    box.hidden = false;

    document.getElementById('ho-save').onclick = function () {
      S.saveSpecimen(active);
      S.consumeHandoffById(active.handoff_id);
      if (location.search) history.replaceState(null, '', 'log.html');
      renderHandoffBanner();
      renderCollection();
      flash('Saved GeoFossick handoff to collection.');
    };
    document.getElementById('ho-fill').onclick = function () {
      fillFormFromRecord(active);
      S.consumeHandoffById(active.handoff_id);
      if (location.search) history.replaceState(null, '', 'log.html');
      renderHandoffBanner();
      flash('Handoff loaded into form — review and tap Save Specimen.');
    };
    document.getElementById('ho-dismiss').onclick = function () {
      S.consumeHandoffById(active.handoff_id);
      if (location.search) history.replaceState(null, '', 'log.html');
      renderHandoffBanner();
    };
  }

  function renderCollection() {
    var all = S.listSpecimens();
    var summary = S.computeValuationSummary(all);
    document.getElementById('st-count').textContent = String(summary.count);
    document.getElementById('st-weight').textContent = summary.totalWeightG.toFixed(1) + ' g';
    document.getElementById('st-est').textContent = money(summary.totalEstimatedAud);
    document.getElementById('st-sold').textContent = money(summary.totalSoldAud);
    document.getElementById('st-net').textContent = money(summary.netValueAud);

    var q = (document.getElementById('q-search').value || '').trim().toLowerCase();
    var st = document.getElementById('q-status').value;
    var sort = document.getElementById('q-sort').value;

    var items = all.filter(function (x) {
      if (st && x.lapidary_status !== st) return false;
      if (!q) return true;
      var hay = [x.mineral, x.locality, x.habit, x.notes, x.tenure_verbatim, x.lapidary_status].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });

    items.sort(function (a, b) {
      if (sort === 'value') return (b.estimated_aud || 0) - (a.estimated_aud || 0);
      if (sort === 'weight') return (b.weight_g || 0) - (a.weight_g || 0);
      if (sort === 'mineral') return String(a.mineral || '').localeCompare(String(b.mineral || ''));
      return (b.collected_at || 0) - (a.collected_at || 0);
    });

    var listEl = document.getElementById('log-list');
    if (!items.length) {
      listEl.innerHTML = '<div class="log-empty" style="grid-column:1/-1">No specimens logged yet. Add one above or send a find from GeoFossick.</div>';
      return;
    }

    listEl.innerHTML = items.map(function (x) {
      var hasCoords = x.lat != null && x.lon != null && !isNaN(x.lat) && !isNaN(x.lon);
      var cls = R.classifyTenure(x.tenure_verbatim || '');
      var navLink = hasCoords ? 'nav.html?lat=' + x.lat.toFixed(5) + '&lon=' + x.lon.toFixed(5) + '&label=' + encodeURIComponent(x.mineral || 'Specimen') : '';
      return '<article class="log-item" data-id="' + esc(x.id) + '">' +
        '<div class="log-item-head"><h3>' + esc(x.mineral) + '</h3><span class="log-badge">' + esc(x.lapidary_status || 'Raw') + '</span></div>' +
        (x.photo ? '<img class="log-thumb" src="' + esc(x.photo) + '" alt="' + esc(x.mineral) + '">' : '') +
        '<div class="log-meta">' +
          (x.locality ? '<b>' + esc(x.locality) + '</b> · ' : '') +
          (x.habit ? esc(x.habit) + ' · ' : '') +
          (x.weight_g != null ? x.weight_g + ' g' : 'wt n/a') +
          (x.dimensions_mm ? ' · ' + esc(x.dimensions_mm) + ' mm' : '') +
        '</div>' +
        '<div class="log-meta">Cost: ' + money(x.purchase_aud) + ' · Est: <b>' + money(x.estimated_aud) + '</b> · Sold: ' + money(x.sold_aud) + '</div>' +
        (x.tenure_verbatim ? '<div class="gf-tenure-banner" style="padding:5px 7px;font-size:11px"><b>' + esc(cls.verbatim) + ':</b> ' + esc(cls.notice) + '</div>' : '') +
        (x.notes ? '<div class="log-meta">' + esc(x.notes) + '</div>' : '') +
        '<div class="log-actions" style="margin-top:4px">' +
          '<button type="button" class="log-btn" data-act="edit" data-id="' + esc(x.id) + '">Edit</button>' +
          '<button type="button" class="log-btn log-btn-qr" data-act="qr" data-id="' + esc(x.id) + '" aria-label="Print QR label for ' + esc(x.mineral) + '">&#9638; Print QR label</button>' +
          (hasCoords ? '<a class="log-btn" href="index.html#map">GeoFossick</a><a class="log-btn" href="' + esc(navLink) + '">Adventure Oz</a>' : '') +
          '<button type="button" class="log-btn log-btn-danger" data-act="del" data-id="' + esc(x.id) + '">Delete</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  /* 20261228a: printable specimen QR label. core/qr.js builds the SVG on-device (zero network). */
  function labelDate(r) { var t = r.collected_at || r.updated_at; if (!t) return 'n/a'; var d = new Date(t); if (isNaN(d)) return String(t).slice(0, 10);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function printQrLabel(r) {
    if (!window.gfQR) { flash('QR generator not loaded.'); return null; }
    var date = labelDate(r), loc = r.locality || (r.lat != null && r.lon != null ? r.lat.toFixed(5) + ', ' + r.lon.toFixed(5) : 'Locality not recorded');
    var text = 'GeoFossick specimen\nID: ' + r.id + '\nMineral: ' + r.mineral + '\nDate: ' + date + '\nLocality: ' + loc + (r.lat != null && r.lon != null ? '\nGPS: ' + r.lat.toFixed(5) + ',' + r.lon.toFixed(5) : '');
    var svg = window.gfQR.toSvg(text, { label: 'Specimen ' + r.id });
    var box = document.getElementById('log-qr-label');
    if (!box) { box = document.createElement('div'); box.id = 'log-qr-label'; document.body.appendChild(box); }
    box.innerHTML = '<div class="gf-qr-card" data-id="' + esc(r.id) + '">' + svg + '<div><b>' + esc(r.mineral) + '</b>ID: ' + esc(r.id) + '<br>Date: ' + esc(date) + '<br>' + esc(loc) + '<small>GeoFossick · scan for full record text</small></div></div>';
    window.__lastQrLabel = { id: r.id, mineral: r.mineral, date: date, locality: loc, text: text, svgLength: svg.length, version: +((svg.match(/data-qr-version="(\d+)"/) || [])[1] || 0) };
    document.body.classList.add('gf-printing-label');
    var done = function () { document.body.classList.remove('gf-printing-label'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    try { window.print(); } catch (_) {}
    setTimeout(done, 1500);
    return window.__lastQrLabel;
  }
  window.gfPrintQrLabel = function (id) { var r = S.listSpecimens().find(function (x) { return x.id === id; }); return r ? printQrLabel(r) : null; };

  // Event bindings
  document.getElementById('f-tenure').addEventListener('input', updateTenurePreview);

  document.getElementById('f-photo').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      pendingPhotoDataUrl = String(reader.result || '');
      flash('Photo attached locally (not uploaded).');
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('log-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var spec = {
      id: document.getElementById('f-id').value || undefined,
      source_find_id: document.getElementById('f-source-find-id').value || '',
      mineral: document.getElementById('f-mineral').value,
      locality: document.getElementById('f-locality').value,
      habit: document.getElementById('f-habit').value,
      weight_g: document.getElementById('f-weight').value,
      dimensions_mm: document.getElementById('f-dims').value,
      lapidary_status: document.getElementById('f-status').value,
      lat: document.getElementById('f-lat').value,
      lon: document.getElementById('f-lon').value,
      tenure_verbatim: document.getElementById('f-tenure').value,
      purchase_aud: document.getElementById('f-purchase').value,
      estimated_aud: document.getElementById('f-est').value,
      sold_aud: document.getElementById('f-sold').value,
      notes: document.getElementById('f-notes').value,
      photo: pendingPhotoDataUrl
    };
    S.saveSpecimen(spec);
    clearForm();
    renderCollection();
    flash('Specimen saved locally.');
  });

  document.getElementById('f-reset').addEventListener('click', function () { clearForm(); flash(''); });

  document.getElementById('f-gps').addEventListener('click', function () {
    flash('Getting single-shot GPS fix…');
    R.getGpsOrigin().then(function (pos) {
      document.getElementById('f-lat').value = pos.lat.toFixed(5);
      document.getElementById('f-lon').value = pos.lon.toFixed(5);
      flash('GPS filled (±' + pos.accuracy_m + ' m).');
    }).catch(function (err) {
      flash('GPS unavailable: ' + err.message);
    });
  });

  document.getElementById('f-import-idb').addEventListener('click', function () {
    S.readGeoFossickFinds().then(function (finds) {
      if (!finds.length) {
        flash('No field finds found in GeoFossick IndexedDB yet.');
        return;
      }
      var mapped = finds.map(function (f) {
        return {
          id: 'gf_' + (f.find_id || ''),
          source_find_id: f.find_id || '',
          mineral: f.material || 'GeoFossick field find',
          locality: f.cell ? 'Cell ' + f.cell : '',
          weight_g: f.weight_g != null ? f.weight_g : null,
          lat: f.lat,
          lon: f.lon,
          notes: f.note || '',
          collected_at: f.ts || Date.now(),
          lapidary_status: 'Raw'
        };
      });
      var res = S.importSpecimens(mapped, 'merge');
      renderCollection();
      flash('Imported ' + res.added + ' new find(s) from GeoFossick Field Log (' + res.total + ' total).');
    });
  });

  document.getElementById('log-list').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var id = btn.dataset.id;
    if (btn.dataset.act === 'edit') {
      var rec = S.listSpecimens().find(function (x) { return x.id === id; });
      if (rec) {
        fillFormFromRecord(rec);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else if (btn.dataset.act === 'qr') {
      var qrec = S.listSpecimens().find(function (x) { return x.id === id; });
      if (qrec) printQrLabel(qrec);
    } else if (btn.dataset.act === 'del') {
      S.deleteSpecimen(id);
      renderCollection();
      flash('Specimen deleted.');
    }
  });

  ['q-search', 'q-status', 'q-sort'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', renderCollection);
    document.getElementById(id).addEventListener('change', renderCollection);
  });

  function downloadBlob(name, text, mime) {
    var blob = new Blob([text], { type: mime });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  document.getElementById('btn-exp-json').addEventListener('click', function () {
    downloadBlob('geofossick-collection.json', S.exportJSON(), 'application/json');
  });
  document.getElementById('btn-exp-csv').addEventListener('click', function () {
    downloadBlob('geofossick-collection.csv', S.exportCSV(), 'text/csv;charset=utf-8');
  });
  window.gfLogRefresh = renderCollection; /* 20270102a: gpximport.js refreshes the list after a GPX / KML import */
  document.getElementById('btn-imp-json').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || '{}'));
        var arr = Array.isArray(parsed) ? parsed : (parsed.specimens || []);
        var res = S.importSpecimens(arr, 'merge');
        renderCollection();
        flash('Imported ' + res.added + ' specimen(s) (' + res.total + ' total).');
      } catch (err) {
        flash('Invalid JSON file: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  S.getCacheSummary().then(function (info) {
    var el = document.getElementById('log-cache-info');
    if (el) {
      el.innerHTML = 'Shared suite storage <code>' + esc(info.namespace) + '</code> · ' +
        S.formatBytes(info.estimatedUsageBytes) + ' used of ' + S.formatBytes(info.maxBudgetBytes) +
        ' · ' + info.downloadedPackCount + ' shared pack' + (info.downloadedPackCount === 1 ? '' : 's') + ' (0 map tiles loaded by Log).';
    }
  });

  /* ---------- Queensland 282-entry mineral catalogue + Top-50 asking-price reference ---------- */
  var QLD_CAT = null;
  function qldFind(name) {
    if (!QLD_CAT || !name) return null;
    var nl = String(name).trim().toLowerCase();
    return QLD_CAT.entries.find(function (e) { return e.name.toLowerCase() === nl; }) || null;
  }
  function qldAreaMatches() {
    if (!QLD_CAT) return [];
    var loc = String((document.getElementById('f-locality') && document.getElementById('f-locality').value) || '').trim().toLowerCase();
    if (!loc || loc.length < 3) return [];
    var toks = loc.split(/[,;\s]+/).filter(function (t) { return t.length >= 3; });
    if (!toks.length) return [];
    return QLD_CAT.entries.filter(function (e) {
      if (e.status === 'unconfirmed') return false;
      var hay = String(e.localities || '').toLowerCase();
      return toks.some(function (t) { return hay.indexOf(t) >= 0; });
    }).slice(0, 24);
  }
  function renderQldPicker() {
    var sel = document.getElementById('f-mineral-cat');
    if (!sel || !QLD_CAT) return;
    var q = String((document.getElementById('f-mineral-filter') && document.getElementById('f-mineral-filter').value) || '').trim().toLowerCase();
    var cur = String((document.getElementById('f-mineral') && document.getElementById('f-mineral').value) || '').trim();
    var hit = function (s) { return !q || String(s || '').toLowerCase().indexOf(q) >= 0; };
    var out = '<option value="">Pick from QLD catalogue (' + QLD_CAT.meta.total + ' entries)…</option>';
    var area = qldAreaMatches().filter(function (e) { return hit(e.name + ' ' + e.group + ' ' + e.localities); });
    if (area.length) {
      out += '<optgroup label="In this area (' + area.length + ')">' +
        area.map(function (e) { return '<option value="' + esc(e.name) + '">' + esc(e.name) + '</option>'; }).join('') +
        '</optgroup>';
    }
    var byG = {}, unc = [];
    QLD_CAT.entries.forEach(function (e) {
      if (!hit(e.name + ' ' + e.group + ' ' + (e.localities || ''))) return;
      if (e.status === 'confirmed') { (byG[e.group] = byG[e.group] || []).push(e); }
      else { unc.push(e); }
    });
    QLD_CAT.groups.forEach(function (g) {
      var list = byG[g]; if (!list || !list.length) return;
      out += '<optgroup label="' + esc(g) + ' (' + list.length + ')">' +
        list.map(function (e) { return '<option value="' + esc(e.name) + '"' + (e.name === cur ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('') +
        '</optgroup>';
    });
    if (unc.length) {
      out += '<optgroup label="Lower confidence / Unconfirmed in QLD (' + unc.length + ')">' +
        unc.map(function (e) {
          var suf = e.status === 'unconfirmed' ? ' (unconfirmed in QLD)' : ' (lower confidence)';
          return '<option value="' + esc(e.name) + '"' + (e.name === cur ? ' selected' : '') + '>' + esc(e.name + suf) + '</option>';
        }).join('') + '</optgroup>';
    }
    sel.innerHTML = out;
  }
  function renderQldRef() {
    var box = document.getElementById('f-mineral-ref');
    var inp = document.getElementById('f-mineral');
    if (!box || !inp) return;
    var e = qldFind(inp.value);
    if (!e) { box.hidden = true; box.innerHTML = ''; return; }
    var badge = e.status === 'unconfirmed'
      ? '<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#fef3c7;color:#92400e;font-weight:700">Unconfirmed in QLD</span>'
      : e.status === 'lower_confidence'
        ? '<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#fef3c7;color:#92400e;font-weight:700">Lower confidence in QLD</span>'
        : '<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#e6f4ea;color:#1b5e20;font-weight:700">Confirmed in QLD</span>';
    var valHtml = e.value_band
      ? '<div style="margin-top:4px"><b>Top-50 Reference Asking Band (#' + e.top50_rank + ', ' + esc(e.value_conf || '') + '):</b> ' + esc(e.value_band) +
        '<div style="color:#665e52;font-size:11px;margin-top:2px">Dealer asking price as of ' + esc(QLD_CAT.meta.data_as_of) + ' — NOT sold prices; does not override your valuation. s36 Fossicking Act 1994 restricts commercial sale of fossicked material.</div></div>'
      : '';
    var srcTxt = (e.source_tags && e.source_tags.length) ? ' · Sources: ' + esc(e.source_tags.join(', ')) : '';
    box.innerHTML = '<div>' + badge + ' <b>' + esc(e.name) + '</b> · ' + esc(e.group) + '</div>' +
      '<div style="margin-top:3px;color:#4a443b"><b>QLD localities:</b> ' + esc(e.localities || '—') + srcTxt + '</div>' +
      valHtml +
      '<div style="margin-top:4px;font-size:11px;color:#665e52">Source: Qld Gov Fossicking &amp; GSQ MINOCC (CC BY 4.0), NASA (CC0), QM/Drysdale/Mindat references · Data as of ' + esc(QLD_CAT.meta.data_as_of) + '</div>';
    box.hidden = false;
  }
  function initQldCatalog() {
    fetch('data/qld_minerals.json?v=20270102a').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.entries) return;
      QLD_CAT = j;
      window.__logQldCatalog = j;
      var dl = document.getElementById('mineral-presets');
      if (dl) {
        var existing = {};
        Array.prototype.forEach.call(dl.options, function (o) { existing[o.value.toLowerCase()] = 1; });
        j.entries.forEach(function (e) {
          if (!existing[e.name.toLowerCase()]) {
            var opt = document.createElement('option');
            opt.value = e.name;
            dl.appendChild(opt);
          }
        });
      }
      renderQldPicker();
      renderQldRef();
    }).catch(function () {});
    var mf = document.getElementById('f-mineral-filter');
    var mc = document.getElementById('f-mineral-cat');
    var mi = document.getElementById('f-mineral');
    var loc = document.getElementById('f-locality');
    if (mf) mf.addEventListener('input', renderQldPicker);
    if (loc) loc.addEventListener('input', renderQldPicker);
    if (mc) mc.addEventListener('change', function () {
      if (mc.value && mi) { mi.value = mc.value; renderQldRef(); }
    });
    if (mi) {
      mi.addEventListener('input', renderQldRef);
      mi.addEventListener('change', renderQldRef);
    }
  }
  initQldCatalog();

  renderHandoffBanner();
  renderCollection();
  window.__logReady = true;
})();
