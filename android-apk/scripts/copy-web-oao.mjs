// Outdoor Adventure Oz standalone APK: copies ONLY what nav.html needs from the web suite (repo root) into android-apk/www.
// Read-only with respect to the GitHub Pages files: nothing at the repo root is modified; the standalone tweaks
// (no links to the other suite apps, a lean service-worker precache, a start page that opens nav.html) exist only in www/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apkDir = path.resolve(here, '..');
const repo = path.resolve(apkDir, '..');
const www = path.join(apkDir, 'www');
const PAGES = 'https://hjviper2002-creator.github.io/geofossick-prototype/';

// App shell + the scripts nav.html loads (statically or lazily, e.g. avoid.js), the shared core and vendor libraries.
const TOP_FILES = new Set(['nav.html', 'sw.js', 'icon.svg', 'manifest-nav.json', 'attr.js', 'avoid.js', 'nav.js', 'navgo.js', 'navsight.js',
  'navwhere.js', 'navroute.js', 'navlive.js', 'photos.js', 'trails.js', 'navboot.js',
  /* 20270102a: offline contours, GPX/KML import, third-party licences page */ 'contours.js', 'gpximport.js', 'licenses.html']);
// Outdoor Adventure Oz datasets: SEQ bundle + statewide QLD tiles (incl. ride tiles), graded trail packs used by the
// on-device router, NSW border tenure / POI, official Avoid zones, SEQ LGA outlines. GeoFossick-only geology,
// vegetation-stress, canopy, hotspot-grid, LiDAR and heritage data are NOT bundled.
const DATA_PREFIXES = ['core/', 'vendor/', 'data/nav-seq/', 'data/nav-qld/', 'data/trails/', 'data/nsw/landtenure_nsw.geojson', 'data/nsw/poi_nsw.geojson',
  'data/avoid/', 'data/seq_lgas.geojson'];

const tracked = execFileSync('git', ['-C', repo, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });
let copied = 0, bytes = 0, skipped = 0;
for (const rel of tracked) {
  if (!(TOP_FILES.has(rel) || DATA_PREFIXES.some(p => rel.startsWith(p)))) { skipped++; continue; }
  const src = path.join(repo, rel);
  if (!fs.existsSync(src)) continue;
  const dst = path.join(www, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++; bytes += fs.statSync(dst).size;
}
for (const f of TOP_FILES) if (!fs.existsSync(path.join(www, f))) throw new Error('missing app file ' + f);

// Every script / stylesheet / icon nav.html references must be bundled.
const navHtmlPath = path.join(www, 'nav.html');
let nav = fs.readFileSync(navHtmlPath, 'utf8');
const refs = [...nav.matchAll(/(?:src|href)="([^"#:]+?)(?:\?[^"]*)?"/g)].map(m => m[1]).filter(u => /\.(js|css|svg|json|png)$/.test(u));
const missing = refs.filter(u => !fs.existsSync(path.join(www, u)));
if (missing.length) throw new Error('nav.html references files that are not bundled: ' + missing.join(', '));

// Standalone tweaks (APK copy only): hide the suite switcher links to GeoFossick / Find Log / 3D Weather and open any
// remaining link to them in the phone's browser (live GitHub Pages) instead of dead-ending inside the app.
fs.writeFileSync(path.join(www, 'oao-standalone.js'), [
  '/* Outdoor Adventure Oz standalone Android app (APK build only; never served on GitHub Pages). */',
  '(function () {',
  "  'use strict';",
  '  window.__OAO_STANDALONE = true;',
  "  var PAGES = '" + PAGES + "';",
  '  var OTHER = /^(?:\\.\\/)?(index|log|weather)\\.html(?:[?#].*)?$/i;',
  "  document.addEventListener('click', function (e) {",
  "    var a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a) return;",
  "    var h = a.getAttribute('href') || ''; if (!OTHER.test(h)) return;",
  "    e.preventDefault(); e.stopPropagation(); window.open(PAGES + h.replace(/^\\.\\//, ''), '_blank', 'noopener');",
  '  }, true);',
  '})();',
  ''].join('\n'));
const CLOSE = '</' + 'script>';
const inject = '<script src="oao-standalone.js">' + CLOSE + '\n' +
  '  <style>/* standalone APK: no switcher links to apps that are not in this app */ .gf-suite-nav .gf-suite-pill:not(.gf-suite-active){display:none!important}</style>\n';
const anchor = '<link rel="icon"';
if (!nav.includes(anchor)) throw new Error('nav.html icon link anchor not found');
nav = nav.replace(anchor, inject + '  ' + anchor);
fs.writeFileSync(navHtmlPath, nav);

// Start page (Capacitor needs www/index.html; the app itself starts at /nav.html via server.appStartPath).
fs.writeFileSync(path.join(www, 'index.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Outdoor Adventure Oz</title>' +
  '<style>html,body{margin:0;height:100%;background:#0B4A43}</style><script>location.replace("nav.html" + location.search + location.hash);' + CLOSE + '\n');

// Service worker (APK copy only): precache only the bundled files, and fetch anything not bundled from GitHub Pages.
const swPath = path.join(www, 'sw.js');
let sw = fs.readFileSync(swPath, 'utf8');
const pm = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
if (!pm) throw new Error('sw.js PRECACHE not found');
const items = pm[1].split(',').map(s => s.trim()).filter(Boolean);
const keep = items.filter(it => { const m = it.match(/^'([^'?]*)/); if (!m) return false; return m[1] === './' || fs.existsSync(path.join(www, m[1])); });
sw = sw.replace(pm[0], 'const PRECACHE = [' + keep.join(', ') + '];');
const marker = "self.addEventListener('fetch', e => {";
if (!sw.includes(marker)) throw new Error('sw.js fetch handler marker not found');
sw = sw.replace(marker, fs.readFileSync(path.join(here, 'sw-apk-patch.js'), 'utf8').replace('__PAGES__', PAGES).replace('__APPNAME__', 'Outdoor Adventure Oz standalone').replace('__ONDEMAND__', '[]') + marker);
fs.writeFileSync(swPath, sw);


// 20261230a (audit E-13): the web pages carry a strict Content-Security-Policy meta tag. Capacitor injects its native
// bridge as an inline script into every page it serves, so the APK copies drop that meta tag (the APK serves only
// bundled files from its own origin; the CSP protects the shared github.io web origin).
for (const f of fs.readdirSync(www)) if (f.endsWith('.html')) { const p = path.join(www, f); const h = fs.readFileSync(p, 'utf8'); const h2 = h.replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/g, ''); if (h2 !== h) fs.writeFileSync(p, h2); }

const summary = { variant: 'oao', copied, skippedNotNeeded: skipped, bytes, mib: +(bytes / 1048576).toFixed(1), precache: keep.length, precacheDropped: items.length - keep.length,
  bundled: [...TOP_FILES, ...DATA_PREFIXES] };
fs.writeFileSync(path.join(apkDir, 'www-bundle.json'), JSON.stringify(summary, null, 2));
console.log('bundled', JSON.stringify(summary));
