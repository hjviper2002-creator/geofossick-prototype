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
const patch = fs.readFileSync(path.join(here, 'sw-apk-patch.js'), 'utf8').replace('__PAGES__', PAGES).replace('__APPNAME__', 'GeoFossick').replace('__ONDEMAND__', JSON.stringify(ON_DEMAND_PREFIXES));
sw = sw.replace(marker, patch + marker);
fs.writeFileSync(swPath, sw);


// 20261230a (audit E-13): the web pages carry a strict Content-Security-Policy meta tag. Capacitor injects its native
// bridge as an inline script into every page it serves, so the APK copies drop that meta tag (the APK serves only
// bundled files from its own origin; the CSP protects the shared github.io web origin).
for (const f of fs.readdirSync(www)) if (f.endsWith('.html')) { const p = path.join(www, f); const h = fs.readFileSync(p, 'utf8'); const h2 = h.replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/g, ''); if (h2 !== h) fs.writeFileSync(p, h2); }

// Record what was bundled for the build log.
const summary = { copied, skippedOnDemand: skipped, bytes, mib: +(bytes / 1048576).toFixed(1), onDemand: ON_DEMAND_PREFIXES };
fs.writeFileSync(path.join(apkDir, 'www-bundle.json'), JSON.stringify(summary, null, 2));
console.log('bundled', JSON.stringify(summary));
