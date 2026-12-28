/* GeoFossick 20261228e: open-licensed landmark photos in popups (mapped waterfalls, swimming holes / waterholes, lookouts, landmarks).
   Sources: Wikimedia Commons + English Wikipedia public APIs (origin=*), matched by wikimedia_commons / wikidata tags when present,
   otherwise by feature name + coordinates within 500 m. Only CC BY, CC BY-SA, CC0 and Public Domain images are ever shown, always with
   photographer credit, licence name and a link to the Commons file page. Viewed thumbnails are kept in Cache Storage 'gf-photos-v1'
   (capped, preserved by sw.js) so a spot viewed once stays available offline. Unmapped / undiscovered candidates never get a photo. */
(function () {
  'use strict';
  var CACHE = 'gf-photos-v1';
  var MAX_PHOTOS = 400, MAX_BYTES = 60 * 1024 * 1024; // ~60 MB cap: well inside the 5 GB offline budget
  var RADIUS = 500, META_BASE = 'https://gf-photos.invalid/meta/';
  var UA_NOTE = '';
  var GENERIC = /^(viewpoint|lookout|look out|waterfall|falls|waterhole|swimming hole|rockhole|lagoon|spring|pool|gorge|cave|scenic lookout|picnic area|rest area|unnamed.*|)$/i;
  var STOP = { the: 1, of: 1, and: 1, at: 1, in: 1, on: 1, a: 1, an: 1, national: 1, park: 1, queensland: 1, qld: 1, nsw: 1, australia: 1, 'new': 1, south: 1, wales: 1 };
  var KINDWORD = { falls: 1, fall: 1, waterfall: 1, waterfalls: 1, lookout: 1, look: 1, out: 1, viewpoint: 1, view: 1, waterhole: 1, swimming: 1, hole: 1, lagoon: 1, spring: 1, pool: 1, rockhole: 1, gorge: 1, creek: 1, river: 1 };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function stripHtml(s) { var d = document.createElement('div'); d.innerHTML = String(s || ''); return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019']/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function lev1(a, b) { // true if edit distance <= 1
    if (a === b) return true; var la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
    var i = 0, j = 0, edits = 0;
    while (i < la && j < lb) { if (a[i] === b[j]) { i++; j++; continue; } if (++edits > 1) return false; if (la > lb) i++; else if (lb > la) j++; else { i++; j++; } }
    return edits + (la - i) + (lb - j) <= 1;
  }
  function nameTokens(name) { return norm(name).split(' ').filter(function (t) { return t && !STOP[t] && !KINDWORD[t]; }); }
  function titleMatches(name, title) {
    var toks = nameTokens(name); if (!toks.length) return false;
    var tt = norm(String(title).replace(/^File:/, '').replace(/\.[a-z0-9]{3,4}$/i, '')).split(' ');
    return toks.every(function (t) { return tt.some(function (u) { return u === t || (t.length >= 6 && lev1(t, u)); }); });
  }
  function hav(a, b, c, d) { var R = 6371000, p1 = a * Math.PI / 180, p2 = c * Math.PI / 180, dp = p2 - p1, dl = (d - b) * Math.PI / 180; var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2); return 2 * R * Math.asin(Math.sqrt(h)); }

  /* strict open-licence gate: CC BY / CC BY-SA (any version), CC0, Public Domain. Anything NC, ND, GFDL-only, fair use or unknown is refused. */
  function openLicence(shortName, code) {
    var s = String(shortName || '').trim(), c = String(code || '').trim().toLowerCase();
    var all = (s + ' ' + c).toLowerCase();
    if (!s && !c) return null;
    if (/\bnc\b|non[- ]?commercial|\bnd\b|no[- ]?deriv|gfdl|fair use|copyright|all rights/.test(all)) return null;
    if (/^cc0\b|^cc-zero/.test(s.toLowerCase()) || /^cc0/.test(c)) return s || 'CC0';
    if (/public domain|^pd\b|^pd-/.test(all)) return s || 'Public domain';
    if (/^cc[ -]by([ -]sa)?([ -]\d(\.\d)?)?$/i.test(s)) return s.replace(/^cc/i, 'CC');
    if (/^cc-by(-sa)?(-\d(\.\d)?)?$/.test(c)) return c.toUpperCase().replace('CC-BY', 'CC BY').replace('-SA', '-SA');
    return null;
  }

  function openCache() { return (window.caches && caches.open) ? caches.open(CACHE).catch(function () { return null; }) : Promise.resolve(null); }
  function metaKey(name, lat, lon) { return META_BASE + encodeURIComponent(norm(name)) + '/' + Number(lat).toFixed(5) + '/' + Number(lon).toFixed(5); }

  function api(host, params) {
    var q = Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    return fetch('https://' + host + '/w/api.php?' + q + '&format=json&origin=*', { mode: 'cors', credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  var IIPROPS = { prop: 'imageinfo|coordinates', iiprop: 'url|extmetadata', iiurlwidth: 480, iiextmetadatafilter: 'LicenseShortName|License|Artist|Credit|Attribution' };

  function fileRecord(page) {
    if (!page || !page.imageinfo || !page.imageinfo[0]) return null;
    var ii = page.imageinfo[0], em = ii.extmetadata || {};
    var lic = openLicence(em.LicenseShortName && em.LicenseShortName.value, em.License && em.License.value);
    if (!lic) return null;
    var thumb = ii.thumburl || ii.url; if (!thumb) return null;
    thumb = thumb.replace(/[?&]utm_[^&]*/g, '').replace(/\?$/, '');
    var artist = stripHtml((em.Artist && em.Artist.value) || (em.Credit && em.Credit.value) || (em.Attribution && em.Attribution.value) || '');
    if (!artist) artist = 'Unknown author (see source)';
    if (artist.length > 90) artist = artist.slice(0, 88) + '…';
    var src = ii.descriptionurl || ('https://commons.wikimedia.org/wiki/' + encodeURIComponent(String(page.title).replace(/ /g, '_')));
    var co = page.coordinates && page.coordinates[0];
    return { title: page.title, thumb: thumb, author: artist, licence: lic, source: src, lat: co ? co.lat : null, lon: co ? co.lon : null };
  }
  function fileInfos(titles) {
    if (!titles.length) return Promise.resolve([]);
    var p = Object.assign({ action: 'query', titles: titles.slice(0, 25).join('|') }, IIPROPS);
    return api('commons.wikimedia.org', p).then(function (d) { var pages = (d.query && d.query.pages) || {}; return Object.keys(pages).map(function (k) { return pages[k]; }); });
  }
  function within(rec, lat, lon, slack) { if (rec.lat == null) return false; return hav(lat, lon, rec.lat, rec.lon) <= RADIUS + (slack || 0); }

  function fromTag(p) {
    var t = p.wikimedia_commons || p.wikimedia || '';
    t = String(t).trim(); if (!t) return Promise.resolve(null);
    if (/^Category:/i.test(t)) {
      return api('commons.wikimedia.org', Object.assign({ action: 'query', generator: 'categorymembers', gcmtitle: t, gcmtype: 'file', gcmlimit: 20 }, IIPROPS)).then(function (d) {
        var pages = (d.query && d.query.pages) || {}; var recs = Object.keys(pages).map(function (k) { return fileRecord(pages[k]); }).filter(Boolean);
        return recs[0] || null;
      }).catch(function () { return null; });
    }
    if (!/^File:/i.test(t)) t = 'File:' + t;
    return fileInfos([t]).then(function (pages) { return fileRecord(pages[0]); }).catch(function () { return null; });
  }
  function fromWikidata(p, lat, lon) {
    var q = String(p.wikidata || '').trim(); if (!/^Q\d+$/.test(q)) return Promise.resolve(null);
    return api('www.wikidata.org', { action: 'wbgetentities', ids: q, props: 'claims' }).then(function (d) {
      var e = d.entities && d.entities[q], cl = e && e.claims || {};
      var img = cl.P18 && cl.P18[0] && cl.P18[0].mainsnak && cl.P18[0].mainsnak.datavalue && cl.P18[0].mainsnak.datavalue.value;
      var coord = cl.P625 && cl.P625[0] && cl.P625[0].mainsnak && cl.P625[0].mainsnak.datavalue && cl.P625[0].mainsnak.datavalue.value;
      if (!img) return null;
      if (coord && hav(lat, lon, coord.latitude, coord.longitude) > RADIUS) return null; // the Wikidata item is somewhere else: refuse
      return fileInfos(['File:' + img]).then(function (pages) { return fileRecord(pages[0]); });
    }).catch(function () { return null; });
  }
  function fromCommonsGeo(name, lat, lon) {
    return api('commons.wikimedia.org', { action: 'query', list: 'geosearch', gscoord: lat + '|' + lon, gsradius: RADIUS, gsnamespace: 6, gslimit: 50 }).then(function (d) {
      var hits = ((d.query && d.query.geosearch) || []).filter(function (h) { return h.dist <= RADIUS && titleMatches(name, h.title) && /\.(jpe?g|png|webp)$/i.test(h.title); });
      hits.sort(function (a, b) { return a.dist - b.dist; });
      if (!hits.length) return null;
      return fileInfos(hits.slice(0, 12).map(function (h) { return h.title; })).then(function (pages) {
        var byTitle = {}; pages.forEach(function (pg) { byTitle[pg.title] = pg; });
        for (var i = 0; i < hits.length; i++) { var rec = fileRecord(byTitle[hits[i].title]); if (rec && (rec.lat == null || within(rec, lat, lon, 5))) { rec.dist = Math.round(hits[i].dist); rec.via = 'commons-geosearch'; return rec; } }
        return null;
      });
    }).catch(function () { return null; });
  }
  function fromWikipedia(name, lat, lon) {
    return api('en.wikipedia.org', { action: 'query', generator: 'geosearch', ggscoord: lat + '|' + lon, ggsradius: RADIUS, ggslimit: 10, prop: 'pageimages|coordinates', piprop: 'name', pilicense: 'free' }).then(function (d) {
      var pages = (d.query && d.query.pages) || {};
      var arts = Object.keys(pages).map(function (k) { return pages[k]; }).filter(function (a) {
        var c = a.coordinates && a.coordinates[0]; return a.pageimage && c && hav(lat, lon, c.lat, c.lon) <= RADIUS && titleMatches(name, a.title);
      });
      if (!arts.length) return null;
      return fileInfos(arts.map(function (a) { return 'File:' + a.pageimage; })).then(function (fps) {
        for (var i = 0; i < fps.length; i++) { var rec = fileRecord(fps[i]); if (rec) { rec.via = 'wikipedia'; rec.article = arts[0].title; return rec; } }
        return null;
      });
    }).catch(function () { return null; });
  }

  function lookup(feat) {
    var name = feat.name, lat = Number(feat.lat), lon = Number(feat.lon), p = feat.props || {};
    if (!isFinite(lat) || !isFinite(lon)) return Promise.resolve(null);
    return fromTag(p).then(function (r) { return r || fromWikidata(p, lat, lon); }).then(function (r) {
      if (r) return r;
      if (!name || GENERIC.test(String(name).trim()) || !nameTokens(name).length) return null; // generic names can't be matched safely
      return fromCommonsGeo(name, lat, lon).then(function (c) { return c || fromWikipedia(name, lat, lon); });
    });
  }

  function trim(c) {
    return c.keys().then(function (ks) {
      var photos = ks.filter(function (k) { return k.url.indexOf(META_BASE) !== 0; });
      if (photos.length <= MAX_PHOTOS) return null;
      return Promise.all(photos.map(function (k) { return c.match(k).then(function (r) { return { k: k, t: r ? Number(r.headers.get('x-gf-cached-at') || 0) : 0, n: r ? Number(r.headers.get('content-length') || 0) : 0 }; }); })).then(function (rows) {
        rows.sort(function (a, b) { return a.t - b.t; });
        var drop = rows.slice(0, Math.max(0, rows.length - MAX_PHOTOS));
        return Promise.all(drop.map(function (r) { return c.delete(r.k); }));
      });
    }).catch(function () {});
  }
  function storeImage(c, url) {
    return fetch(url, { mode: 'cors', credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('img HTTP ' + r.status);
      return r.blob().then(function (b) {
        var h = new Headers({ 'content-type': b.type || 'image/jpeg', 'content-length': String(b.size), 'x-gf-cached-at': String(Date.now()) });
        return c.put(url, new Response(b, { headers: h })).then(function () { return b; });
      });
    });
  }
  function cachedImage(c, url) { return c ? c.match(url).then(function (r) { return r ? r.blob() : null; }).catch(function () { return null; }) : Promise.resolve(null); }

  function render(slot, rec, blob, offline) {
    var url = blob ? URL.createObjectURL(blob) : rec.thumb;
    slot.innerHTML = '<figure class="gf-photo-fig"><img class="gf-photo-img" alt="' + esc(rec.title.replace(/^File:/, '')) + '" decoding="async" src="' + esc(url) + '">' +
      '<figcaption class="gf-photo-cap">📷 ' + esc(rec.author) + ' · ' + esc(rec.licence) + ' · <a class="gf-photo-src" href="' + esc(rec.source) + '" target="_blank" rel="noopener">Wikimedia Commons ↗</a>' + (offline ? ' · <span class="gf-photo-off">saved offline</span>' : '') + '</figcaption></figure>';
    slot.hidden = false; slot.setAttribute('data-gf-photo-state', blob && offline ? 'cached' : 'loaded');
    var img = slot.querySelector('img');
    keepClear(slot);
    img.addEventListener('load', function () { keepClear(slot); });
    img.addEventListener('error', function () { slot.hidden = true; slot.innerHTML = ''; slot.setAttribute('data-gf-photo-state', 'error'); });
  }

  /* Resolve + show a photo for one slot. Cached metadata wins (works offline); otherwise look up online and cache. */
  function fill(slot) {
    if (slot.getAttribute('data-gf-photo-busy')) return; slot.setAttribute('data-gf-photo-busy', '1');
    var feat = { name: slot.getAttribute('data-name') || '', lat: slot.getAttribute('data-lat'), lon: slot.getAttribute('data-lon'), props: {} };
    try { feat.props = JSON.parse(slot.getAttribute('data-tags') || '{}'); } catch (_) {}
    if (slot.getAttribute('data-unmapped') === '1') { slot.remove(); return; } // never for unmapped candidates
    var mk = metaKey(feat.name, feat.lat, feat.lon);
    openCache().then(function (c) {
      var metaP = c ? c.match(mk).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; }) : Promise.resolve(null);
      return metaP.then(function (meta) {
        if (meta) {
          if (meta.none) { slot.setAttribute('data-gf-photo-state', 'none'); return null; }
          return cachedImage(c, meta.thumb).then(function (b) {
            if (b) { render(slot, meta, b, true); return null; }
            if (!navigator.onLine) { slot.setAttribute('data-gf-photo-state', 'offline-missing'); return null; }
            return (c ? storeImage(c, meta.thumb).catch(function () { return null; }) : Promise.resolve(null)).then(function (nb) { render(slot, meta, nb, false); });
          });
        }
        if (!navigator.onLine) { slot.setAttribute('data-gf-photo-state', 'offline-none'); return null; }
        slot.setAttribute('data-gf-photo-state', 'loading');
        return lookup(feat).then(function (rec) {
          if (!c) { if (rec) render(slot, rec, null, false); else slot.setAttribute('data-gf-photo-state', 'none'); return null; }
          if (!rec) { slot.setAttribute('data-gf-photo-state', 'none'); return c.put(mk, new Response(JSON.stringify({ none: true, at: Date.now() }), { headers: { 'content-type': 'application/json' } })).catch(function () {}); }
          return storeImage(c, rec.thumb).catch(function () { return null; }).then(function (b) {
            render(slot, rec, b, false);
            return c.put(mk, new Response(JSON.stringify(rec), { headers: { 'content-type': 'application/json' } })).catch(function () {});
          }).then(function () { return trim(c); });
        });
      });
    }).catch(function () { slot.setAttribute('data-gf-photo-state', 'error'); });
  }

  /* 20261228e: a photo makes the popup taller, so it can grow up under the top bar / mode buttons (z-index above popups).
     Pan the map so the whole popup sits below that chrome and above the bottom edge. */
  function keepClear(slot) {
    setTimeout(function () { try {
      var pop = slot.closest('.maplibregl-popup'); if (!pop) return;
      var nav = !!pop.closest('#nav-map') || (!pop.closest('#map') && !!window.navMap);
      var m = nav ? window.navMap : window.map; if (!m) return;
      var r = pop.getBoundingClientRect(), mr = m.getContainer().getBoundingClientRect();
      var top = Math.max(mr.top, 0) + 8;
      var bars = document.querySelectorAll(nav ? '#nav-topbar, #nav-modes, .nav-modes, #nav-modebar' : '.maplibregl-ctrl-top-right, #gf-topbar');
      for (var i = 0; i < bars.length; i++) { var b = bars[i].getBoundingClientRect(); if (b.height > 0 && b.top < mr.top + mr.height / 2 && b.bottom + 6 > top && b.bottom < mr.top + mr.height / 2) top = b.bottom + 6; }
      if (nav) { var tb = document.getElementById('nav-topbar'); if (tb) { var kids = tb.children; for (var j = 0; j < kids.length; j++) { var kb = kids[j].getBoundingClientRect(); if (kb.height > 0 && kb.bottom + 6 > top) top = kb.bottom + 6; } }
        var modes = document.querySelectorAll('#nav-map .nav-mode, #nav-map [data-mode]');
        for (var q = 0; q < modes.length; q++) { var mb = modes[q].getBoundingClientRect(); if (mb.height > 0 && mb.top < mr.top + mr.height / 2 && mb.bottom + 6 > top) top = mb.bottom + 6; } }
      var bottom = Math.min(mr.bottom, window.innerHeight) - 50;
      var dy = r.top < top ? r.top - top : (r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : 0);
      if (Math.abs(dy) > 2) m.panBy([0, dy], { duration: 250 });
    } catch (_) {} }, 80);
  }

  var ELIGIBLE_NAV = { waterfall: 1, rapids: 1, waterhole: 1, swimming_hole: 1, rockhole: 1, lagoon: 1, spring: 1, pool: 1, viewpoint: 1, lookout: 1, gorge: 1 };
  var ELIGIBLE_NSW = { Lookout: 1, Waterfall: 1, 'Historic Site': 1, 'Mountain Like': 1, 'Gap / Pass / Saddle': 1 };
  function slotHtml(name, lat, lon, props) {
    var tags = {}; ['wikimedia_commons', 'wikidata', 'wikimedia'].forEach(function (k) { if (props && props[k]) tags[k] = props[k]; });
    return '<div class="gf-photo" data-gf-photo="1" data-name="' + esc(name || '') + '" data-lat="' + Number(lat).toFixed(6) + '" data-lon="' + Number(lon).toFixed(6) + '"' + (Object.keys(tags).length ? ' data-tags="' + esc(JSON.stringify(tags)) + '"' : '') + ' hidden></div>';
  }
  /* Outdoor Adventure Oz: slot for mapped water features / lookouts / NSW landmarks only */
  function navSlot(layerId, p, ll) {
    p = p || {};
    if (layerId === 'lyr-seq-undisc' || layerId === 'lyr-qld-undisc') return '';
    var ok = false;
    if (layerId === 'lyr-seq-waterholes' || layerId === 'lyr-qld-water') ok = !!ELIGIBLE_NAV[p.k] && p.k !== 'cave';
    else if (layerId === 'lyr-poi-nsw') ok = !!ELIGIBLE_NSW[p.t];
    if (!ok || !ll) return '';
    return slotHtml(p.name || p.n, ll.lat, ll.lng, p);
  }
  /* GeoFossick: slot for mapped NSW lookouts, waterfalls and landmarks */
  function indexSlot(layerId, p, geom) {
    p = p || {};
    if (layerId !== 'ov-nsw_poi' || !ELIGIBLE_NSW[p.t] || !geom || geom.type !== 'Point') return '';
    return slotHtml(p.n, geom.coordinates[1], geom.coordinates[0], p);
  }
  function hydrate(root) {
    if (!root) return;
    var slots = root.querySelectorAll('.gf-photo[data-gf-photo="1"]');
    for (var i = 0; i < slots.length; i++) fill(slots[i]);
  }
  window.gfPhotos = { navSlot: navSlot, indexSlot: indexSlot, hydrate: hydrate, lookup: lookup, openLicence: openLicence, titleMatches: titleMatches, CACHE: CACHE, MAX_BYTES: MAX_BYTES };
})();
