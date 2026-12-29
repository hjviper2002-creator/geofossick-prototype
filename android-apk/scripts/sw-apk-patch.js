/* APK-only (Outdoor Adventure Oz standalone): same-origin files that are not bundled fall back to the live GitHub Pages copy. */
const GF_PAGES = '__PAGES__';
const gfLocalFetch = self.fetch.bind(self);
self.fetch = async function (input, init) {
  const req = (input instanceof Request) ? input : new Request(input, init);
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || req.method !== 'GET') return gfLocalFetch(input, init);
  let local = null;
  try { local = await gfLocalFetch(req.clone()); } catch (_) { local = null; }
  if (local && local.status !== 404) return local;
  const scopePath = new URL(self.registration.scope).pathname;
  const rel = u.pathname.startsWith(scopePath) ? u.pathname.slice(scopePath.length) : u.pathname.replace(/^\/+/, '');
  try {
    const remote = await gfLocalFetch(GF_PAGES + rel + u.search, { mode: 'cors', credentials: 'omit' });
    if (remote && (remote.ok || remote.status === 404)) return remote;
  } catch (_) {}
  return local || new Response('', { status: 504, statusText: 'offline, not bundled' });
};
