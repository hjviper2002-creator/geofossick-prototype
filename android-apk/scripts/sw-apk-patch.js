/* APK-only (__APPNAME__): same-origin files that are not bundled may fall back to the live GitHub Pages copy, but
   20261230a (audit E-14 / M-3, mixed-version protection): ONLY data files under data/ (json / geojson / gz / pbf / images / bin)
   that are versioned (?v=...) or belong to a known on-demand pack may come from the live site. App code and pages
   (.js .mjs .html .css .webmanifest, anything outside data/) never do, and a remote 404 or error is never served. */
const GF_PAGES = '__PAGES__';
const GF_ON_DEMAND = __ONDEMAND__;
const GF_DATA_OK = /^data\/[^?#]*\.(json|geojson|gz|pbf|png|jpg|jpeg|webp|bin|lerc|tif|csv)$/i;
const gfLocalFetch = self.fetch.bind(self);
function gfMayFallBack(rel, search) {
  if (!GF_DATA_OK.test(rel) || /\.\.|\/\//.test(rel)) return false;
  return /(?:^|[?&])v=[0-9a-z]+/i.test(search || '') || GF_ON_DEMAND.some(p => rel.startsWith(p));
}
self.fetch = async function (input, init) {
  const req = (input instanceof Request) ? input : new Request(input, init);
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || req.method !== 'GET') return gfLocalFetch(input, init);
  let local = null;
  try { local = await gfLocalFetch(req.clone()); } catch (_) { local = null; }
  if (local && local.status !== 404) return local;
  const scopePath = new URL(self.registration.scope).pathname;
  const rel = u.pathname.startsWith(scopePath) ? u.pathname.slice(scopePath.length) : u.pathname.replace(/^\/+/, '');
  if (gfMayFallBack(rel, u.search)) {
    try {
      const remote = await gfLocalFetch(GF_PAGES + rel + u.search, { mode: 'cors', credentials: 'omit' });
      const ct = (remote && remote.headers.get('Content-Type')) || '';
      if (remote && remote.ok && !/text\/html|javascript/i.test(ct)) return remote;
    } catch (_) {}
  }
  return local || new Response('', { status: 504, statusText: 'offline, not bundled' });
};
self.__gfMayFallBack = gfMayFallBack;
