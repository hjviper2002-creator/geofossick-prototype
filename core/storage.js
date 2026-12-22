/* GeoFossick Suite — Shared Storage, Cache Accounting & Cross-App Handoff Bridge (v=20261222d).
   Shared origin namespace: 'geofossick_suite_v1' (localStorage) + bridge to IndexedDB 'fossick-personal'.
   Allows GeoFossick (index.html), Outdoor Adventure Oz (nav.html), and Log (log.html) to share:
   - Offline pack & Service Worker cache metadata (zero duplicated map tiles or geological packs)
   - One-click GeoFossick -> Log find handoffs (localStorage queue + URL query/hash fallback)
   - Specimen collection & valuation inventory
   - Saved places / trip waypoints
   No network requests, no background polling. */
(function (G) {
  'use strict';

  var NS = 'geofossick_suite_v1';
  var K_COLLECTION = NS + ':collection';
  var K_HANDOFF = NS + ':handoff';
  var K_PLACES = NS + ':saved_places';
  var K_META = NS + ':meta';
  var MAX_CACHE_BYTES = 5368709120; // 5 GB

  function lsGet(k, fallback) {
    try {
      var raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function lsSet(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch (_) {
      return false;
    }
  }

  function uid(prefix) {
    var r = '';
    try {
      var arr = new Uint8Array(6);
      crypto.getRandomValues(arr);
      for (var i = 0; i < arr.length; i++) r += arr[i].toString(16).padStart(2, '0');
    } catch (_) {
      r = Math.random().toString(16).slice(2, 14);
    }
    return (prefix || 'sp') + '_' + Date.now().toString(36) + '_' + r;
  }

  function touchMeta(appId) {
    var m = lsGet(K_META, { namespace: NS, apps: {} });
    m.namespace = NS;
    m.version = (G.gfRules && G.gfRules.VERSION) || '20261222d';
    m.apps = m.apps || {};
    m.apps[appId] = { lastOpened: Date.now() };
    lsSet(K_META, m);
    return m;
  }

  /* ---------- GeoFossick -> Log Handoff ---------- */
  function normalizeFindPayload(rec) {
    if (!rec) return null;
    var tenureRaw = rec.tenure_verbatim || rec.tenure || '';
    var cls = G.gfRules ? G.gfRules.classifyTenure(tenureRaw) : { verbatim: tenureRaw, notice: '' };
    return {
      handoff_id: rec.handoff_id || uid('ho'),
      source_app: rec.source_app || 'geofossick',
      source_find_id: rec.find_id || rec.source_find_id || rec.id || '',
      mineral: rec.material || rec.mineral || '',
      locality: rec.locality || (rec.cell ? 'Cell ' + rec.cell : ''),
      habit: rec.habit || '',
      weight_g: rec.weight_g != null && rec.weight_g !== '' ? Number(rec.weight_g) : null,
      dimensions_mm: rec.dimensions_mm || '',
      lat: rec.lat != null && rec.lat !== '' ? Number(rec.lat) : null,
      lon: rec.lon != null && rec.lon !== '' ? Number(rec.lon) : null,
      tenure_verbatim: tenureRaw || cls.verbatim,
      tenure_notice: cls.notice,
      notes: rec.note || rec.notes || '',
      collected_at: rec.ts || rec.collected_at || Date.now(),
      handed_off_at: Date.now()
    };
  }

  function handoffFindToLog(findRecord) {
    var payload = normalizeFindPayload(findRecord);
    if (!payload) return null;
    var q = lsGet(K_HANDOFF, []);
    if (!Array.isArray(q)) q = [];
    // Deduplicate by source_find_id if already queued
    q = q.filter(function (x) {
      return !payload.source_find_id || x.source_find_id !== payload.source_find_id;
    });
    q.unshift(payload);
    if (q.length > 50) q = q.slice(0, 50);
    lsSet(K_HANDOFF, q);

    var params = new URLSearchParams();
    params.set('handoff', payload.handoff_id);
    if (payload.mineral) params.set('material', payload.mineral);
    if (payload.lat != null && !isNaN(payload.lat)) params.set('lat', payload.lat.toFixed(5));
    if (payload.lon != null && !isNaN(payload.lon)) params.set('lon', payload.lon.toFixed(5));
    if (payload.weight_g != null && !isNaN(payload.weight_g)) params.set('weight_g', String(payload.weight_g));
    if (payload.locality) params.set('locality', payload.locality);
    if (payload.notes) params.set('notes', payload.notes.slice(0, 240));
    if (payload.tenure_verbatim) params.set('tenure', payload.tenure_verbatim);
    return {
      payload: payload,
      url: 'log.html?' + params.toString() + '#import'
    };
  }

  function peekPendingHandoffs() {
    var q = lsGet(K_HANDOFF, []);
    return Array.isArray(q) ? q : [];
  }

  function consumeHandoffById(handoffId) {
    var q = peekPendingHandoffs();
    var found = null;
    var rest = [];
    for (var i = 0; i < q.length; i++) {
      if (!found && (!handoffId || q[i].handoff_id === handoffId)) found = q[i];
      else rest.push(q[i]);
    }
    lsSet(K_HANDOFF, rest);
    return found;
  }

  function parseHandoffFromLocation(loc) {
    var l = loc || (typeof location !== 'undefined' ? location : { search: '', hash: '' });
    var params = new URLSearchParams(l.search || '');
    var hid = params.get('handoff');
    if (hid) {
      var q = peekPendingHandoffs();
      var hit = q.find(function (x) { return x.handoff_id === hid; });
      if (hit) return hit;
    }
    if (params.get('material') || params.get('lat') || params.get('locality') || params.get('notes')) {
      return normalizeFindPayload({
        handoff_id: hid || uid('url'),
        material: params.get('material') || '',
        lat: params.get('lat') ? Number(params.get('lat')) : null,
        lon: params.get('lon') ? Number(params.get('lon')) : null,
        weight_g: params.get('weight_g') ? Number(params.get('weight_g')) : null,
        locality: params.get('locality') || '',
        notes: params.get('notes') || '',
        tenure_verbatim: params.get('tenure') || ''
      });
    }
    return null;
  }

  /* ---------- Collection & Valuation CRUD ---------- */
  function listSpecimens() {
    var arr = lsGet(K_COLLECTION, []);
    return Array.isArray(arr) ? arr : [];
  }

  function saveSpecimen(spec) {
    var list = listSpecimens();
    var now = Date.now();
    var tenureRaw = (spec.tenure_verbatim || '').trim();
    var cls = G.gfRules ? G.gfRules.classifyTenure(tenureRaw) : { verbatim: tenureRaw, notice: '' };
    var item = {
      id: spec.id || uid('sp'),
      source_find_id: spec.source_find_id || '',
      mineral: String(spec.mineral || 'Unclassified specimen').trim(),
      locality: String(spec.locality || '').trim(),
      habit: String(spec.habit || '').trim(),
      weight_g: spec.weight_g !== '' && spec.weight_g != null ? Number(spec.weight_g) : null,
      dimensions_mm: String(spec.dimensions_mm || '').trim(),
      lat: spec.lat !== '' && spec.lat != null ? Number(spec.lat) : null,
      lon: spec.lon !== '' && spec.lon != null ? Number(spec.lon) : null,
      tenure_verbatim: tenureRaw || cls.verbatim,
      tenure_notice: cls.notice,
      notes: String(spec.notes || '').trim(),
      photo: spec.photo || '',
      purchase_aud: spec.purchase_aud !== '' && spec.purchase_aud != null ? Number(spec.purchase_aud) : 0,
      estimated_aud: spec.estimated_aud !== '' && spec.estimated_aud != null ? Number(spec.estimated_aud) : 0,
      sold_aud: spec.sold_aud !== '' && spec.sold_aud != null ? Number(spec.sold_aud) : 0,
      lapidary_status: spec.lapidary_status || 'Raw',
      collected_at: spec.collected_at || now,
      updated_at: now
    };
    var idx = list.findIndex(function (x) { return x.id === item.id; });
    if (idx >= 0) list[idx] = item;
    else list.unshift(item);
    lsSet(K_COLLECTION, list);
    return item;
  }

  function deleteSpecimen(id) {
    var list = listSpecimens().filter(function (x) { return x.id !== id; });
    lsSet(K_COLLECTION, list);
    return list;
  }

  function importSpecimens(items, mode) {
    if (!Array.isArray(items)) return { added: 0, total: listSpecimens().length };
    var current = mode === 'replace' ? [] : listSpecimens();
    var byId = {};
    current.forEach(function (x) { byId[x.id] = x; });
    var added = 0;
    items.forEach(function (raw) {
      var id = raw.id || uid('sp');
      var merged = Object.assign({
        id: id,
        mineral: 'Unclassified specimen',
        locality: '',
        habit: '',
        weight_g: null,
        dimensions_mm: '',
        lat: null,
        lon: null,
        tenure_verbatim: '',
        tenure_notice: '',
        notes: '',
        photo: '',
        purchase_aud: 0,
        estimated_aud: 0,
        sold_aud: 0,
        lapidary_status: 'Raw',
        collected_at: Date.now(),
        updated_at: Date.now()
      }, raw, { id: id });
      if (!byId[id]) added++;
      byId[id] = merged;
    });
    var next = Object.keys(byId).map(function (k) { return byId[k]; }).sort(function (a, b) {
      return (b.collected_at || 0) - (a.collected_at || 0);
    });
    lsSet(K_COLLECTION, next);
    return { added: added, total: next.length };
  }

  function computeValuationSummary(items) {
    var list = Array.isArray(items) ? items : listSpecimens();
    var out = {
      count: list.length,
      totalWeightG: 0,
      totalPurchaseAud: 0,
      totalEstimatedAud: 0,
      totalSoldAud: 0,
      netValueAud: 0
    };
    list.forEach(function (x) {
      if (x.weight_g != null && !isNaN(x.weight_g)) out.totalWeightG += Number(x.weight_g);
      out.totalPurchaseAud += Number(x.purchase_aud || 0);
      out.totalEstimatedAud += Number(x.estimated_aud || 0);
      out.totalSoldAud += Number(x.sold_aud || 0);
    });
    out.netValueAud = (out.totalEstimatedAud + out.totalSoldAud) - out.totalPurchaseAud;
    return out;
  }

  function exportJSON() {
    return JSON.stringify({
      schema: 'geofossick.collection/1',
      namespace: NS,
      exported_at: new Date().toISOString(),
      specimens: listSpecimens()
    }, null, 2);
  }

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCSV() {
    var cols = ['id', 'mineral', 'locality', 'habit', 'weight_g', 'dimensions_mm', 'lat', 'lon', 'tenure_verbatim', 'lapidary_status', 'purchase_aud', 'estimated_aud', 'sold_aud', 'collected_at', 'notes'];
    var rows = [cols.join(',')];
    listSpecimens().forEach(function (x) {
      rows.push(cols.map(function (c) {
        if (c === 'collected_at' && x[c]) return csvCell(new Date(x[c]).toISOString());
        return csvCell(x[c]);
      }).join(','));
    });
    return rows.join('\n');
  }

  /* ---------- Bridge to GeoFossick IndexedDB 'fossick-personal' ---------- */
  function readGeoFossickFinds() {
    return new Promise(function (resolve) {
      if (typeof indexedDB === 'undefined') { resolve([]); return; }
      try {
        var req = indexedDB.open('fossick-personal');
        req.onerror = function () { resolve([]); };
        req.onsuccess = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains('finds')) { db.close(); resolve([]); return; }
          var tx = db.transaction('finds', 'readonly');
          var getAll = tx.objectStore('finds').getAll();
          getAll.onsuccess = function () {
            var res = getAll.result || [];
            db.close();
            resolve(res);
          };
          getAll.onerror = function () { db.close(); resolve([]); };
        };
      } catch (_) {
        resolve([]);
      }
    });
  }

  /* ---------- Saved Places (shared between GeoFossick & Outdoor Adventure Oz) ---------- */
  function listSavedPlaces() {
    var arr = lsGet(K_PLACES, []);
    return Array.isArray(arr) ? arr : [];
  }

  function savePlace(place) {
    var list = listSavedPlaces();
    var p = {
      id: place.id || uid('pl'),
      name: String(place.name || 'Saved waypoint').trim(),
      category: place.category || 'waypoint',
      lat: Number(place.lat),
      lon: Number(place.lon),
      notes: String(place.notes || '').trim(),
      saved_at: Date.now()
    };
    list.unshift(p);
    if (list.length > 200) list = list.slice(0, 200);
    lsSet(K_PLACES, list);
    return p;
  }

  /* ---------- Unified Shared Cache Summary (5 GB budget, zero duplication) ---------- */
  function getCacheSummary() {
    var packs = lsGet('gfPacks', {});
    var packIds = Object.keys(packs || {});
    var packBytes = packIds.reduce(function (sum, k) {
      return sum + ((packs[k] && packs[k].bytes) || 0) + ((packs[k] && packs[k].hbytes) || 0);
    }, 0);
    var est = (navigator.storage && navigator.storage.estimate)
      ? navigator.storage.estimate().catch(function () { return { usage: 0, quota: 0 }; })
      : Promise.resolve({ usage: 0, quota: 0 });
    var cNames = (typeof caches !== 'undefined' && caches.keys)
      ? caches.keys().catch(function () { return []; })
      : Promise.resolve([]);

    return Promise.all([est, cNames]).then(function (res) {
      return {
        namespace: NS,
        maxBudgetBytes: MAX_CACHE_BYTES,
        estimatedUsageBytes: (res[0] && res[0].usage) || 0,
        browserQuotaBytes: (res[0] && res[0].quota) || 0,
        downloadedPackCount: packIds.length,
        downloadedPackBytes: packBytes,
        sharedCaches: (res[1] || []).filter(function (k) { return k.indexOf('gf-') === 0; })
      };
    });
  }

  function formatBytes(b) {
    if (!b || b <= 0) return '0 KB';
    if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    return Math.round(b / 1024) + ' KB';
  }

  G.gfStorage = {
    NAMESPACE: NS,
    MAX_CACHE_BYTES: MAX_CACHE_BYTES,
    touchMeta: touchMeta,
    handoffFindToLog: handoffFindToLog,
    peekPendingHandoffs: peekPendingHandoffs,
    consumeHandoffById: consumeHandoffById,
    parseHandoffFromLocation: parseHandoffFromLocation,
    listSpecimens: listSpecimens,
    saveSpecimen: saveSpecimen,
    deleteSpecimen: deleteSpecimen,
    importSpecimens: importSpecimens,
    computeValuationSummary: computeValuationSummary,
    exportJSON: exportJSON,
    exportCSV: exportCSV,
    readGeoFossickFinds: readGeoFossickFinds,
    listSavedPlaces: listSavedPlaces,
    savePlace: savePlace,
    getCacheSummary: getCacheSummary,
    formatBytes: formatBytes
  };
})(typeof window !== 'undefined' ? window : globalThis);
