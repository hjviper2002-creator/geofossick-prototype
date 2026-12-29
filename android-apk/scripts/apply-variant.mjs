// Turns the Capacitor Android project in android-apk/ into a variant app before building (run on CI after checkout;
// do not commit the result). Usage: node scripts/apply-variant.mjs oao
//   oao = Outdoor Adventure Oz standalone app: au.com.outdooradventureoz.app, starts at /nav.html, own compass/mountain
//         adaptive icon + splash, dark outdoor teal system bars. Web files come from scripts/copy-web-oao.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const variant = process.argv[2];
const VARIANTS = {
  oao: { id: 'au.com.outdooradventureoz.app', name: 'Outdoor Adventure Oz', bar: '#0B4A43', iconBg: '#0E5E53', start: '/nav.html', res: 'variants/oao/res' }
};
const v = VARIANTS[variant]; if (!v) throw new Error('unknown variant ' + variant);
const must = (s, re, to, what) => { if (!re.test(s)) throw new Error('apply-variant: ' + what + ' not found'); return s.replace(re, to); };

const cfgPath = path.join(root, 'capacitor.config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
cfg.appId = v.id; cfg.appName = v.name; cfg.backgroundColor = v.bar;
cfg.server = Object.assign({}, cfg.server, { appStartPath: v.start });
cfg.android = Object.assign({}, cfg.android, { backgroundColor: v.bar });
if (cfg.plugins && cfg.plugins.StatusBar) cfg.plugins.StatusBar.backgroundColor = v.bar;
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');

const g = path.join(root, 'android/app/build.gradle');
let gs = fs.readFileSync(g, 'utf8');
gs = must(gs, /namespace "au\.com\.geofossick\.app"/, 'namespace "' + v.id + '"', 'namespace');
gs = must(gs, /applicationId "au\.com\.geofossick\.app"/, 'applicationId "' + v.id + '"', 'applicationId');
fs.writeFileSync(g, gs);

const main = path.join(root, 'android/app/src/main');
const manifestPath = path.join(main, 'AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
manifest = must(manifest, /android:scheme="geofossick"/, 'android:scheme="outdooradventureoz"', 'custom link scheme');
manifest = must(manifest, /android:path="\/geofossick-prototype\/index\.html"/, 'android:path="/geofossick-prototype/nav.html"', 'HTTPS link path');
fs.writeFileSync(manifestPath, manifest);
const src = path.join(main, 'java/au/com/geofossick/app');
const dst = path.join(main, 'java', ...v.id.split('.'));
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src).filter(f => f.endsWith('.java'))) {
  const t = fs.readFileSync(path.join(src, f), 'utf8').replace('package au.com.geofossick.app;', 'package ' + v.id + ';');
  fs.writeFileSync(path.join(dst, f), t);
}
fs.rmSync(path.join(main, 'java/au/com/geofossick'), { recursive: true, force: true });

const esc = s => s.replace(/&/g, '&amp;');
fs.writeFileSync(path.join(main, 'res/values/strings.xml'), "<?xml version='1.0' encoding='utf-8'?>\n<resources>\n" +
  '    <string name="app_name">' + esc(v.name) + '</string>\n    <string name="title_activity_main">' + esc(v.name) + '</string>\n' +
  '    <string name="package_name">' + v.id + '</string>\n    <string name="custom_url_scheme">' + v.id + '</string>\n</resources>\n');
const colors = path.join(main, 'res/values/colors.xml');
let cs = fs.readFileSync(colors, 'utf8');
cs = must(cs, /<color name="gfBar">#[0-9A-Fa-f]{6}<\/color>/, '<color name="gfBar">' + v.bar + '</color>', 'gfBar colour');
cs = cs.replace(/<color name="colorPrimary">#[0-9A-Fa-f]{6}<\/color>/, '<color name="colorPrimary">' + v.bar + '</color>').replace(/<color name="colorPrimaryDark">#[0-9A-Fa-f]{6}<\/color>/, '<color name="colorPrimaryDark">' + v.bar + '</color>');
fs.writeFileSync(colors, cs);
fs.writeFileSync(path.join(main, 'res/values/ic_launcher_background.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">' + v.iconBg + '</color>\n</resources>\n');
let n = 0;
(function copy(from, to) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); copy(a, b); } else { fs.copyFileSync(a, b); n++; }
  }
})(path.join(root, v.res), path.join(main, 'res'));
console.log('variant ' + variant + ': ' + v.id + ' "' + v.name + '", start ' + v.start + ', ' + n + ' icon/splash resources');
