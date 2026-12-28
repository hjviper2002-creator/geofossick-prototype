# GeoFossick Android APK (Capacitor wrapper)

Wraps the four GeoFossick web apps (index.html, nav.html, log.html, weather.html) into a signed,
sideloadable Android APK. The GitHub Pages files at the repo root are copied read-only into `www/`
at build time and are never modified.

- App: GeoFossick, `au.com.geofossick.app`, minSdk 26, targetSdk 35
- Version comes from `sw.js` (`const V = '...'`): versionName = V, versionCode = YYYYMMDD*10 + letter (20261228f -> 202612286)
- Bundled: app shell, core/, vendor/, data/ except `data/vegstress/baseline/tiles/` and `data/canopy/12|13|14/`
- On demand: those two tile sets are fetched from GitHub Pages by the APK-only service worker fallback and cached in `gf-packs-v1`
- Build on CI: `.github/workflows/build-apk.yml` (manual dispatch or pushing a `v*` tag) publishes `GeoFossick-<version>.apk` to GitHub Releases
- Signing secrets (repository secrets): `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`

Local build:

```
npm ci
node scripts/copy-web.mjs
node scripts/set-version.mjs
npx cap sync android
cd android && GF_KEYSTORE_PATH=/path/release.p12 GF_KEYSTORE_PASSWORD=... GF_KEY_ALIAS=... ./gradlew assembleRelease
```
