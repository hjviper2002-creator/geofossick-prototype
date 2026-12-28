// Copies the GeoFossick web suite (repo root) into android-apk/www for bundling inside the APK.
// Read-only with respect to the GitHub Pages files: nothing at the repo root is modified.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apkDir = path.resolve(here, '..');
const repo = path.resolve(apkDir, '..');
const www = path.join(apkDir, 'www');

// Not needed at runtime inside the app (build scripts, docs, the wrapper itself, CI config).
const EXCLUDE_TOP = new Set(['scripts', 'android-apk', '.github', '.git', 'README.md', 'ARCHITECTURE.md', '.gitignore', '.nojekyll']);
// Large on-demand packs left out of the APK (vegetation-stress baseline tiles ~120 MB,
// Tree Canopy Height tiles ~20 MB); the bundled service worker fetches them from the live
// GitHub Pages site when online and keeps them in the persistent gf-packs-v1 cache afterwards.
export const ON_DEMAND_PREFIXES = ['data/vegstress/baseline/tiles/', 'data/canopy/12/', 'data/canopy/13/', 'data/canopy/14/'];

const tracked = execFileSync('git', ['-C', repo, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });
let copied = 0, bytes = 0, skipped = 0;
for (const rel of tracked) {
  const top = rel.split('/')[0];
  if (EXCLUDE_TOP.has(top)) continue;
  if (ON_DEMAND_PREFIXES.some(p => rel.startsWith(p))) { skipped++; continue; }
  const src = path.join(repo, rel);
  if (!fs.existsSync(src)) continue;
  const dst = path.join(www, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++; bytes += fs.statSync(dst).size;
}

// APK-only service worker patch: same-origin files that are not bundled (or were removed) fall back to
// the live GitHub Pages copy. GitHub Pages serves Access-Control-Allow-Origin: *, so the response is readable.
const PAGES = 'https://hjviper2002-creator.github.io/geofossick-prototype/';
const swPath = path.join(www, 'sw.js');
let sw = fs.readFileSync(swPath, 'utf8');
const marker = "self.addEventListener('fetch', e => {";
if (!sw.includes(marker)) throw new Error('sw.js fetch handler marker not found');
const patch = `/* APK-only (android-apk): files not bundled in the APK (large on-demand packs such as
   data/vegstress/baseline/tiles) are fetched from the live GitHub Pages site and cached as usual. */
const GF_PAGES = '${PAGES}';
const gfLocalFetch = self.fetch.bind(self);
self.fetch = async function (input, init) {
  const req = (input instanceof Request) ? input : new Request(input, init);
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || req.method !== 'GET') return gfLocalFetch(input, init);
  let local = null;
  try { local = await gfLocalFetch(req.clone()); } catch (_) { local = null; }
  if (local && local.status !== 404) return local;
  const scopePath = new URL(self.registration.scope).pathname;
  const rel = u.pathname.startsWith(scopePath) ? u.pathname.slice(scopePath.length) : u.pathname.replace(/^\\/+/, '');
  try {
    const remote = await gfLocalFetch(GF_PAGES + rel + u.search, { mode: 'cors', credentials: 'omit' });
    if (remote && (remote.ok || remote.status === 404)) return remote;
  } catch (_) {}
  return local || new Response('', { status: 504, statusText: 'offline, not bundled' });
};
`;
sw = sw.replace(marker, patch + marker);
fs.writeFileSync(swPath, sw);

// Record what was bundled for the build log.
const summary = { copied, skippedOnDemand: skipped, bytes, mib: +(bytes / 1048576).toFixed(1), onDemand: ON_DEMAND_PREFIXES };
fs.writeFileSync(path.join(apkDir, 'www-bundle.json'), JSON.stringify(summary, null, 2));
console.log('bundled', JSON.stringify(summary));
