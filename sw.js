/* GeoFossick service worker: offline app shell + runtime map-tile cache.
   HTML/JS network-first (so cache-busted updates still arrive), local static cache-first, map tiles stale-while-revalidate (capped). */
const V = '20270102a';
const SHELL = 'gf-shell-' + V, TILES = 'gf-tiles-' + V, DATA = 'gf-data-' + V;
const MAX_TILES = 2000, MAX_DATA = 300;
const PACKS = 'gf-packs-v1';
const PHOTOS = 'gf-photos-v1'; // 20261228f: viewed open-licensed landmark photo thumbnails (capped in photos.js), kept across version bumps
const SKY = 'gf-sky-v1', SAT = 'gf-sat-v1', SKY_MAX = 1048576, SAT_MAX = 20971520, SKY_AGE = 864e5; // radar loop cap 1 MB (rolling 24 h expiry), Sentinel-2 tile cap 20 MB: both count against the 0.4 GB headroom // user-downloaded area packs: never trimmed, survives version bumps, removed only from the Packs screen
// H1 (20261227a): precache ONLY the small app shells for all four apps (~2 MB). Heavy datasets
// (vegetation-stress tiles, anomalies, NSW bundles, fossils/boreholes/lava, demo data) are never fetched in
// the background: they are cached when a page actually uses them, and vegetation-stress + the Outdoor
// Adventure Oz SEQ bundle go to the persistent pack cache (gf-packs-v1) that survives version bumps.
const PRECACHE = ['./', 'index.html', 'nav.html', 'log.html', 'weather.html',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'core/theme.css?v=' + V, 'core/rules.js?v=' + V, 'core/storage.js?v=' + V, 'core/engine.js?v=' + V,
  'core/search.js?v=' + V, 'core/quickrail.js?v=' + V, 'core/lidar_lod.js?v=' + V, 'core/grid_tiles.js?v=' + V, 'core/vegetation.js?v=' + V, 'core/lidar1m.js?v=' + V, 'core/lidar_worker.js?v=' + V, 'vendor/LercDecode.min.js?v=' + V,
  'photos.js?v=' + V, 'app.js?v=' + V, 'attr.js?v=' + V, 'style.css?v=' + V, 'search.js?v=' + V, 'transport.js?v=' + V, 'list.js?v=' + V, 'build_reasoning.js?v=' + V,
  'explain.js?v=' + V, 'route.js?v=' + V, 'personal.js?v=' + V, 'findlog.js?v=' + V, 'routebuilder.js?v=' + V, 'avoid.js?v=' + V, 'areasearch.js?v=' + V,
  'areacore.js?v=' + V, 'nsw.js?v=' + V, 'areamap.js?v=' + V, 'hubs.js?v=' + V, 'sky.js?v=' + V, 'safety.js?v=' + V, 
  'heritage_config.js?v=' + V, 'trails.js?v=' + V, 'core/trail_router.js?v=' + V, 'deep3d.js?v=' + V, 'deep3d.css?v=' + V, 'qld.js?v=' + V, 'core/qld_tiles.js?v=' + V, 'nav.js?v=' + V, 'navsight.js?v=' + V, 'navgo.js?v=' + V, 'navwhere.js?v=' + V, 'log.js?v=' + V, 'weather.js?v=' + V, 'weather.css?v=' + V,
  'data/legend.json?v=' + V, 'data/hubs.json?v=' + V, 'data/region.json?v=' + V, 'data/packs.json?v=' + V, 'data/hotspots.geojson?v=' + V,
  'data/commodity_codes.json', 'data/qld_minerals.json?v=' + V,
  // 20270102a E-20 / E-21: log.html QR code module and the explain / transport tables open offline on a cold start
  'core/qr.js?v=' + V, 'data/explain.json?v=' + V, 'data/hotspot_transport.json?v=' + V,
  // 20270102a: offline contours, GPX / KML import and the download size preview work on a cold offline start
  'contours.js?v=' + V, 'gpximport.js?v=' + V, 'core/dlpreview.js?v=' + V, 'vendor/maplibre-contour/maplibre-contour.min.js?v=' + V, 'vendor/togeojson/togeojson.umd.js?v=' + V, 'licenses.html',
  'manifest-geofossick.json', 'manifest-nav.json', 'manifest-log.json', 'manifest-weather.json', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.all(PRECACHE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(err => console.warn('precache failed', u, err))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('gf-') && ![SHELL, TILES, DATA, PACKS, SKY, SAT, PHOTOS,'gf-downloads-v1','gf-downloads-meta-v1','gf-minerals-v1','gf-qld-runtime-v1','gf-lidar-1m'].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
/* Persistent on-demand datasets (20261227a): SEQ outdoor bundle + vegetation-stress tiles. Stored in gf-packs-v1 under
   the query-less URL so a version bump never wipes them; revalidated at most once a day when online. */
const isPersist = p => p.includes('/data/nav-seq/') || p.includes('/data/nav-qld/') || p.includes('/data/vegstress/');
const stripKey = u => { const x = new URL(u); x.search = ''; x.hash = ''; return x.href; };
async function persistFirst(e) {
  const req = e.request, key = stripKey(req.url), c = await caches.open(PACKS), hit = await c.match(key);
  const net = () => fetch(req).then(r => { if (r.ok) c.put(key, r.clone()).catch(() => {}); return r; });
  if (hit) {
    const d = Date.parse(hit.headers.get('date') || '');
    if (!(d > Date.now() - 864e5)) e.waitUntil(net().catch(() => {}));
    return hit;
  }
  try { return await net(); } catch (err) { return new Response('', { status: 504, statusText: 'offline, not downloaded yet' }); }
}
/* Pages post the same-origin files they actually used before this worker controlled them (no extra datasets). */
async function warm(urls) {
  const sh = await caches.open(SHELL), pk = await caches.open(PACKS);
  for (const u of urls) {
    try {
      const x = new URL(u); if (x.origin !== self.location.origin) continue;
      const p = x.pathname;
      if (p.includes('/data/qld/') || p.includes('/data/download-regions/') || p.includes('/data/mineral-regions/') || p.includes('/data/heritage/') || p.includes('/data/packs/') || p.includes('/data/trails/') || p.includes('/proxy/') || p.includes('/disturbance-demo/')) continue;
      if (!/\.(html|js|css|json|geojson|svg|webmanifest|png)$/.test(p) && !p.endsWith('/')) continue;
      const per = isPersist(p), c = per ? pk : sh, key = per ? stripKey(u) : shellKey(u);
      if (await c.match(key)) continue;
      const r = await fetch(u); if (r.ok) await c.put(key, r);
    } catch (_) {}
  }
}
self.addEventListener('message', e => { const d = e.data || {}; if (d.type === 'gf-warm' && Array.isArray(d.urls)) e.waitUntil(warm(d.urls.slice(0, 400))); });
const puts = {};
async function trim(name, max) {
  puts[name] = (puts[name] || 0) + 1; if (puts[name] % 50) return;
  const c = await caches.open(name), ks = await c.keys();
  if (ks.length > max) await Promise.all(ks.slice(0, ks.length - max).map(k => c.delete(k)));
}
const race = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
async function lookup(c, req) {
  return (await c.match(req)) || (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? (await c.match('./')) || (await c.match('index.html', { ignoreSearch: true })) : undefined);
}
// Store each precached shell file once, even when the page requests it with a different query string.
// Root './' and 'index.html' remain separate URLs because the standalone apps can serve different start pages.
const shellKeys = new Map();
for (const u of PRECACHE) shellKeys.set(new URL(u, self.registration.scope).pathname, u);
function shellKey(req) {
 const x = new URL(typeof req === 'string' ? req : req.url);
 return x.origin === self.location.origin && shellKeys.has(x.pathname) ? new URL(shellKeys.get(x.pathname), self.registration.scope).href : req;
}
async function networkFirst(req, name, ms, max) {
  const c = await caches.open(name);
  const net = fetch(req).then(r => { if (r.ok) c.put(name === SHELL ? shellKey(req) : req, r.clone()).then(() => max && trim(name, max)).catch(() => {}); return r; });
  try { return await race(net, ms); }
  catch (err) { const hit = await lookup(c, req); if (hit) return hit; return net; }
}
async function cacheFirst(req, name) {
  // 20270102a E-21: precached shell files are stored under one canonical key per path: look that up too
  const c = await caches.open(name), hit = (await c.match(req)) || (name === SHELL ? await c.match(shellKey(req)) : undefined);
  if (hit) return hit;
  try { const r = await fetch(req); if (r.ok) c.put(name === SHELL ? shellKey(req) : req, r.clone()).catch(() => {}); return r; }
  catch (err) {
    const h2 = await c.match(req, { ignoreSearch: true }); if (h2) return h2;
    // 20261227b H2: files saved by the SEQ outdoor pack (e.g. data/seq_lgas.geojson) live in the persistent pack cache
    const h3 = await caches.open(PACKS).then(p => p.match(stripKey(req.url))).catch(() => null); if (h3) return h3;
    throw err;
  }
}
async function qldSaved(req, runtime) {
 const key=stripKey(req.url),u=new URL(req.url);
 if(req.headers.get('X-GF-Offline-Download')||req.headers.get('X-GF-Tile-Download'))return fetch(req);
 const stores=runtime?['gf-downloads-v1']:['gf-downloads-v1','gf-minerals-v1'];
 for(const name of stores){
  const c=await caches.open(name),hit=await c.match(key);
  if(!hit)continue;
  if(runtime||hit.headers.get('X-GF-Version')===V)return hit;
  try{
   const r=await fetch(req);
   if(r.ok){
    const body=await r.clone().arrayBuffer(),headers=new Headers(r.headers);
    const bytes=new Uint8Array(body);
    // Store raw bytes with updated version. Older clients detect gzip by content.
    headers.delete('Content-Encoding');headers.set('X-GF-Version',V);headers.set('X-GF-Bytes',String(body.byteLength));headers.delete('X-GF-SHA256');
    await c.put(key,new Response(bytes,{status:200,headers}));
    return r;
   }
  }catch(e){}
  return hit;
 }
 const c=await caches.open('gf-qld-runtime-v1'),exact=await c.match(req);
 if(exact)return exact;
 try{
  const r=await fetch(req);
  if(r.ok){await c.put(req.url,r.clone()).catch(()=>{});const ks=await c.keys();if(ks.length>160)await Promise.all(ks.slice(0,ks.length-160).map(k=>c.delete(k)));}
  return r;
 }catch(e){return new Response('',{status:504,statusText:'offline, not downloaded yet'});}
}

async function swr(e, name, max) {
  const req = e.request, c = await caches.open(name), hit = await c.match(req);
  const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()).then(() => trim(name, max)).catch(() => {}); return r; }).catch(() => null);
  if (hit) { e.waitUntil(net); return hit; }
  return (await net) || new Response('', { status: 504, statusText: 'offline, tile not cached' });
}
/* byte cap + rolling expiry for the small Sky caches (oldest first) */
const capN = {};
async function capBytes(name, max, every, age) {
  capN[name] = (capN[name] || 0) + 1; if (capN[name] % every) return;
  const c = await caches.open(name), ks = await c.keys(), now = Date.now();
  const info = await Promise.all(ks.map(k => c.match(k).then(r => r ? r.clone().blob().then(b => ({ s: b.size, t: Date.parse(r.headers.get('date') || '') || now })) : { s: 0, t: now })));
  let tot = info.reduce((a, b) => a + b.s, 0);
  for (let i = 0; i < ks.length; i++) { if (tot <= max && !(age && now - info[i].t > age)) continue; await c.delete(ks[i]); tot -= info[i].s; }
}
async function skyNet(req, name, max, every, age) {
  const c = await caches.open(name);
  try { const r = await race(fetch(req), 6000); if (r.ok) c.put(req, r.clone()).then(() => capBytes(name, max, every, age)).catch(() => {}); return r; }
  catch (err) { const hit = await c.match(req); if (hit) { const h = new Headers(hit.headers); h.set('x-gf-cache', '1'); return new Response(await hit.blob(), { status: 200, headers: h }); } throw err; }
}
async function skyFirst(e, name, max, every, age) {
  const req = e.request, c = await caches.open(name), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req); if (r.ok) c.put(req, r.clone()).then(() => capBytes(name, max, every, age)).catch(() => {}); return r;
}
const isTile = u => /\/tile\/\d+\/\d+\/\d+/.test(u.pathname) || /\/export$/.test(u.pathname) || /\/\d+\/\d+\/\d+\.(png|jpe?g|webp|pbf|mvt)$/.test(u.pathname) || u.pathname.endsWith('.pbf');
async function packFirst(req, fallback) {
  // 20261227b H1: the SEQ outdoor pack stores trail packs under the query-less URL, so look up both forms
  const hit = await caches.open(PACKS).then(c => c.match(req.url).then(h => h || c.match(stripKey(req.url)))).catch(() => null);
  return hit || fallback();
}
// heritage.json: network-first for freshness; offline falls back to the shell cache (page shows the stale warning)
async function packFirstIfOffline(req) { return networkFirst(req, SHELL, 5000); }
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.hostname === 'api.rainviewer.com') { e.respondWith(skyNet(req, SKY, SKY_MAX, 1, SKY_AGE)); return; }
  if (u.hostname === 'tilecache.rainviewer.com') { e.respondWith(skyFirst(e, SKY, SKY_MAX, 4, SKY_AGE)); return; }
  if (u.hostname === 'ows.dea.ga.gov.au' && /request=GetMap/i.test(u.search)) { e.respondWith(skyFirst(e, SAT, SAT_MAX, 10, 30 * 864e5)); return; }
  if (u.hostname === 'explorer.dea.ga.gov.au') { e.respondWith(networkFirst(req, DATA, 10000, MAX_DATA)); return; }
  if (u.hostname === 's3.amazonaws.com' && u.pathname.startsWith('/elevation-tiles-prod/')) { e.respondWith(caches.open('gf-downloads-v1').then(c => c.match(stripKey(req.url))).then(hit => hit || packFirst(req, () => swr(e, TILES, MAX_TILES)))); return; }
  if (u.origin === self.location.origin && (/\/data\/(qld|download-regions|mineral-regions)\//.test(u.pathname) || /\/data\/grid\//.test(u.pathname))) { e.respondWith(qldSaved(req, false)); return; }
  if (u.origin === self.location.origin && req.headers.get('X-GF-Offline-Download')) { e.respondWith(fetch(req)); return; }
  if (u.origin !== self.location.origin && (u.pathname.includes('/Basemaps/QldMap_Topo/MapServer/tile/') || (u.hostname === 's3.amazonaws.com' && u.pathname.startsWith('/elevation-tiles-prod/')))) {
    e.respondWith(caches.open('gf-downloads-v1').then(c => c.match(stripKey(req.url))).then(hit => hit || swr(e, TILES, MAX_TILES))); return;
  }
  if (u.origin === self.location.origin && u.pathname.includes('/data/')) {
    e.respondWith(caches.open('gf-downloads-v1').then(c => c.match(stripKey(req.url))).then(hit => {
      if (hit && hit.headers.get('X-GF-Version') === V) return hit;
      const pth=u.pathname;
      if (pth.includes('/data/heritage/')) return packFirst(req, () => cacheFirst(req, SHELL));
      if (pth.endsWith('/data/heritage.json')) return packFirstIfOffline(req);
      if (pth.includes('/data/packs/') || pth.includes('/data/trails/')) return packFirst(req, () => cacheFirst(req, SHELL));
      if (isPersist(pth)) return persistFirst(e);
      if (hit) return networkFirst(req, SHELL, 4000).catch(() => hit).then(r => r && r.ok ? r : hit);
      if (req.mode === 'navigate' || /\.(html|js)$/.test(pth) || pth.endsWith('/')) return networkFirst(req, SHELL, 4000);
      return cacheFirst(req, SHELL);
    })); return;
  }
  if (u.origin === self.location.origin && u.pathname.endsWith('/data/heritage.json')) { e.respondWith(packFirstIfOffline(req)); return; }
  if (u.origin === self.location.origin && u.pathname.includes('/data/heritage/')) { e.respondWith(packFirst(req, () => cacheFirst(req, SHELL))); return; }
  if (u.origin === self.location.origin && (u.pathname.includes('/data/packs/') || u.pathname.includes('/data/trails/'))) { e.respondWith(packFirst(req, () => cacheFirst(req, SHELL))); return; }
  // Outdoor Adventure Oz (nav.html) isolated SEQ bundle: strictly on-demand, never precached by index.html or log.html
  if (u.origin === self.location.origin && isPersist(u.pathname)) { e.respondWith(persistFirst(e)); return; }
  if (u.origin === self.location.origin) {
    if (req.mode === 'navigate' || /\.(html|js)$/.test(u.pathname) || u.pathname.endsWith('/')) { e.respondWith(networkFirst(req, SHELL, 4000)); return; }
    if (/\/(vendor|data|disturbance-demo)\//.test(u.pathname) || u.pathname.includes('/core/') || /\.(css|webmanifest|svg|png)$/.test(u.pathname) || /manifest-(geofossick|nav|log|weather)\.json$/.test(u.pathname)) { e.respondWith(cacheFirst(req, SHELL)); return; }
    return; // e.g. /proxy/qfes on the local server: straight to network
  }
  if (isTile(u)) { e.respondWith(swr(e, TILES, MAX_TILES)); return; }
  if (/\/(query|identify)$/.test(u.pathname) || /service=WFS/i.test(u.search)) { e.respondWith(networkFirst(req, DATA, 8000, MAX_DATA)); return; }
});
