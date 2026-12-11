/* GeoFossick service worker: offline app shell + runtime map-tile cache.
   HTML/JS network-first (so cache-busted updates still arrive), local static cache-first, map tiles stale-while-revalidate (capped). */
const V = '20261211x';
const SHELL = 'gf-shell-' + V, TILES = 'gf-tiles-' + V, DATA = 'gf-data-' + V;
const MAX_TILES = 2000, MAX_DATA = 300;
const PACKS = 'gf-packs-v1'; // user-downloaded area packs: never trimmed, survives version bumps, removed only from the Packs screen
const PRECACHE = ['./', 'index.html', 'app.js?v=' + V, 'attr.js?v=' + V, 'style.css?v=' + V, 'disturbance.js?v=' + V, 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css',
  'data/hotspots.geojson?v=' + V, 'data/legend.json?v=' + V, 'disturbance-demo/example_events.geojson', 'disturbance-demo/example_ranked_polygons.geojson',
  'disturbance-demo/notify_preview.json', 'search.js?v=' + V, 'transport.js?v=' + V, 'list.js?v=' + V, 'build_reasoning.js?v=' + V, 'explain.js?v=' + V, 'route.js?v=' + V, 'data/access_points.json?v=' + V, 'hubs.js?v=' + V, 'heritage.js?v=' + V, 'heritage_config.js?v=' + V, 'data/hubs.json?v=' + V, 'data/ground_cells.json?v=' + V, 'data/historic_mines.geojson?v=' + V, 'data/region.json?v=' + V, 'data/packs.json?v=' + V, 'data/region_lidar_coverage.geojson?v=' + V, 'trails.js?v=' + V, 'data/trails/index.json?v=' + V, 'data/explain.json?v=' + V + 'n', 'data/hotspot_list.json?v=' + V, 'data/hotspot_transport.json?v=' + V + 'b', 'data/minocc_local.geojson?v=' + V, 'data/commodity_codes.json', 'data/lithology_minerals.json', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.all(PRECACHE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(err => console.warn('precache failed', u, err))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('gf-') && ![SHELL, TILES, DATA, PACKS].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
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
async function networkFirst(req, name, ms, max) {
  const c = await caches.open(name);
  const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()).then(() => max && trim(name, max)).catch(() => {}); return r; });
  try { return await race(net, ms); }
  catch (err) { const hit = await lookup(c, req); if (hit) return hit; return net; }
}
async function cacheFirst(req, name) {
  const c = await caches.open(name), hit = await c.match(req);
  if (hit) return hit;
  try { const r = await fetch(req); if (r.ok) c.put(req, r.clone()).catch(() => {}); return r; }
  catch (err) { const h2 = await c.match(req, { ignoreSearch: true }); if (h2) return h2; throw err; }
}
async function swr(e, name, max) {
  const req = e.request, c = await caches.open(name), hit = await c.match(req);
  const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()).then(() => trim(name, max)).catch(() => {}); return r; }).catch(() => null);
  if (hit) { e.waitUntil(net); return hit; }
  return (await net) || new Response('', { status: 504, statusText: 'offline, tile not cached' });
}
const isTile = u => /\/tile\/\d+\/\d+\/\d+/.test(u.pathname) || /\/export$/.test(u.pathname) || /\/\d+\/\d+\/\d+\.(png|jpe?g|webp|pbf|mvt)$/.test(u.pathname) || u.pathname.endsWith('.pbf');
async function packFirst(req, fallback) {
  const hit = await caches.open(PACKS).then(c => c.match(req.url)).catch(() => null);
  return hit || fallback();
}
// heritage.json: network-first for freshness; offline falls back to the shell cache (page shows the stale warning)
async function packFirstIfOffline(req) { return networkFirst(req, SHELL, 5000); }
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.hostname === 's3.amazonaws.com' && u.pathname.startsWith('/elevation-tiles-prod/')) { e.respondWith(packFirst(req, () => swr(e, TILES, MAX_TILES))); return; }
  if (u.origin === self.location.origin && u.pathname.endsWith('/data/heritage.json')) { e.respondWith(packFirstIfOffline(req)); return; }
  if (u.origin === self.location.origin && u.pathname.includes('/data/heritage/')) { e.respondWith(packFirst(req, () => cacheFirst(req, SHELL))); return; }
  if (u.origin === self.location.origin && (u.pathname.includes('/data/packs/') || u.pathname.includes('/data/trails/'))) { e.respondWith(packFirst(req, () => cacheFirst(req, SHELL))); return; }
  if (u.origin === self.location.origin) {
    if (req.mode === 'navigate' || /\.(html|js)$/.test(u.pathname) || u.pathname.endsWith('/')) { e.respondWith(networkFirst(req, SHELL, 4000)); return; }
    if (/\/(vendor|data|disturbance-demo)\//.test(u.pathname) || /\.(css|webmanifest|svg|png)$/.test(u.pathname)) { e.respondWith(cacheFirst(req, SHELL)); return; }
    return; // e.g. /proxy/qfes on the local server: straight to network
  }
  if (isTile(u)) { e.respondWith(swr(e, TILES, MAX_TILES)); return; }
  if (/\/(query|identify)$/.test(u.pathname) || /service=WFS/i.test(u.search)) { e.respondWith(networkFirst(req, DATA, 8000, MAX_DATA)); return; }
});
