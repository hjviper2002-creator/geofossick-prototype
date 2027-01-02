# GeoFossick Suite — Three-App Shared-Core Architecture

**Version:** `20261222c`  
**Target Device:** Red Magic 12 Pro (Snapdragon 8 Elite, 12 GB RAM, 512 GB storage) — 60 fps terrain viewer, ≤ 5 GB unified offline cache.  
**Hosting:** Zero-bundler static PWA on GitHub Pages (shared origin, single Service Worker `sw.js`).

---

## 1. Overview

The GeoFossick suite splits user workflows into **three decoupled, standalone PWA entry points** that run on top of **one shared core engine (`core/`)** and **one shared offline storage & cache layer**, ensuring zero duplication of map tiles, DEM packs, geological datasets, or user records:

| App | Entry Point | PWA Manifest | Primary Role | Prospecting Layers? |
| :--- | :--- | :--- | :--- | :--- |
| **GeoFossick** | `index.html` | `manifest-geofossick.json` (and `manifest.webmanifest`) | Prospecting, geological survey overlays, mineral occurrences, hotspots, mine shafts, boreholes, area search & field check-ins | Yes (full suite) |
| **Outdoor Adventure Oz** | `nav.html` | `manifest-nav.json` | Outdoor navigation, GPS-origin routing, bushwalking / 4WD / trail bike / waterholes, hydrology, POIs, 3D terrain & hazard links | No (zero prospecting clutter) |
| **Log** | `log.html` | `manifest-log.json` | Lightweight post-find specimen collection manager, valuation tracking, lapidary status, JSON/CSV export & GeoFossick find handoffs | No (loads zero map tiles) |

---

## 2. Shared Core Contract (`core/`)

All shared modules are plain browser ES5/ES6 scripts attaching to `window` so they work natively on GitHub Pages without a build step:

1. **`core/rules.js` (`window.gfRules`)** — Standing Safety, Legal & Attribution Invariants:
   - **Tenure & Protected Land:** Always visible, labelled verbatim, drawn **amber** (`#d97b00` stroke / `rgba(255,176,0,0.25)` fill — **never green**).
   - **Protected-Land Notice:** National parks, conservation parks, reserves, and State forests (outside GPAs) trigger a non-dismissible `"Observe and identify only, specimen removal prohibited"` notice.
   - **Private / Leasehold Notice:** Freehold, private land, and leases trigger `"Landholder's or leaseholder's permission needed"`.
   - **Avoid Layer Invariant:** Routing-only hard no-go (`checkAvoidIntersection`), drawn with red/black diagonal hatch, official government sources only (Defence, prohibited areas, open/unremediated shafts). Never masks predictions, pins, tenure, or geology.
   - **Attribution Hard Rule:** `formatAttribution()` / `hasVerifiedLicence()` requires a confirmed source, licence, and data-as-of date. Any dataset with an unverified licence stays hidden (official link only).
   - **No Background Polling:** `NO_POLLING = true`. GPS routing (`getGpsOrigin`) uses a single-shot `getCurrentPosition` fix on user tap.

2. **`core/storage.js` (`window.gfStorage`)** — Shared Storage Namespace & Cross-App Handoff Bridge:
   - **Namespace:** `geofossick_suite_v1` in shared-origin `localStorage`:
     - `geofossick_suite_v1:meta` — Suite version & app-open timestamps.
     - `geofossick_suite_v1:handoff` — Queued one-click find handoffs from GeoFossick → Log.
     - `geofossick_suite_v1:collection` — Specimen inventory & valuation records managed by Log.
     - `geofossick_suite_v1:saved_places` — Shared waypoints between GeoFossick and Outdoor Adventure Oz.
   - **IndexedDB Bridge:** `readGeoFossickFinds()` reads GeoFossick's existing `fossick-personal` IndexedDB `finds` store non-destructively so existing field check-ins can be imported into Log at any time.
   - **Handoff Flow (GeoFossick → Log):**
     1. In GeoFossick's Find Log (`findlog.js`), tapping **Send to Log** calls `gfStorage.handoffFindToLog(record)`.
     2. The payload is persisted in `geofossick_suite_v1:handoff` AND encoded as URL query fallback parameters (`log.html?handoff=<id>&material=...&lat=...&lon=...#import`).
     3. When `log.html` opens, `gfStorage.parseHandoffFromLocation()` / `peekPendingHandoffs()` renders an incoming handoff card allowing 1-tap direct save or form pre-fill.

3. **`core/engine.js` (`window.gfEngine`)** — Shared Map, Terrain & UI Helpers:
   - Canonical QLD (`QG`, `QI`) and NSW (`SIXP`, `PGW`, `SGW`) service URLs and CC BY 4.0 attribution strings.
   - Canonical `REGIONS`, `BASES` (Satellite, QLD Aerial, QLD Relief, OpenTopoMap, NSW Topo, NSW Imagery, Hillshade, Live DEM shading), and AWS Terrarium `DEM`.
   - `QPWS_AMBER_DYNAMIC` renderer parameter enforcing amber-only QPWS protected areas.
   - `ensureAvoidHatchImage()` generating the canonical red/black diagonal hatch pattern on MapLibre GL canvases.
   - `computeRegionCredits()` for region-aware QLD / NSW / straddling attribution.
   - `renderSuiteSwitcherHtml()` for the subtle cross-app navigation pills.

4. **`core/search.js` (`window.gfLocSearch` (and `window.gfSearch` on apps without mineral search))** — Shared Location & Coordinate Search:
   - **100% Offline Coordinate Parsing:** Decimal degrees (`-26.688, 152.960`, `26.688 S, 152.960 E`), DMS (`26°41'16.8"S 152°57'36"E`), and DDM (`26 41.28 S 152 57.6 E`) with strict lat/lon bounds validation.
   - **User-Triggered Address Search:** Queries OpenStreetMap Nominatim (AU-scoped, ODbL 1.0 attribution) on Submit/Enter only — zero background polling or keystroke spam — with graceful offline fallback messaging.
   - **Shared Map Control:** Mounted in both `index.html` and `nav.html` with smooth `flyTo`, dismissible coordinate marker, and one-tap **Route here** in `nav.html` (checked against the Avoid hard no-go layer).

5. **`core/theme.css`** — Shared CSS custom properties, amber tenure banner styles, red/black Avoid banner styles, attribution chevron styles, and suite-switcher pills.

---

## 3. Shared Offline Cache & 5 GB Budget

All three apps live under the same origin and register the single Service Worker (`sw.js`, scope `./`):

- **`gf-shell-<V>`**: Precaches shared `core/*` modules, `index.html`, `nav.html`, `log.html`, all three manifests, and core scripts/data.
- **`gf-packs-v1`**: User-downloaded offline DEM, trail, vector, and heritage area packs. Survives version bumps and is shared transparently by GeoFossick and Outdoor Adventure Oz with **zero tile duplication**.
- **`gf-tiles-<V>` / `gf-data-<V>`**: Runtime stale-while-revalidate tile and data caches shared across both map apps.
- **`log.html`** intentionally omits MapLibre GL JS and fetches zero map tiles, keeping memory and cache overhead near zero while still reporting the unified `geofossick_suite_v1` 5 GB budget via `gfStorage.getCacheSummary()`.

## Private data and the shared web origin (audit E-12, 20270102a)

- The private find log (IndexedDB `fossick-personal`), private sightings and saved spots live only on the phone. `findlog.js`, `personal.js` and `navsight.js` make no network requests.
- On the web, all four apps (GeoFossick, Outdoor Adventure Oz, Find Log, 3D Weather) are served from one origin, `https://hjviper2002-creator.github.io`. A browser cannot stop a page on that origin from opening the same IndexedDB. Any other GitHub Pages repo under this account shares the origin too. So on the web, keeping the find log apart from the other apps is by convention only:
  - `nav.html` and `weather.html` never load `personal.js` or `findlog.js`, and never call the find-log readers in `core/storage.js`. The release gate checks this.
  - Only `log.html` (Find Log) and GeoFossick's inventory handoff read the find log.
  - Every page carries a strict Content-Security-Policy: scripts from the site only, plus SHA-256 hashes for that page's inline scripts, and no plugins. Injected script can't run, so it can't read the database.
- Real isolation needs the suite on its own origin: a custom domain or subdomain per app, once the domain is registered (pending the ABN).
- In the Android APKs each app has its own origin and storage. App data is excluded from cloud backup and device-to-device transfer (`allowBackup=false` plus `dataExtractionRules`).

## 20270102a: open-source quick wins
- **Offline contours** (`contours.js`, vendored `vendor/maplibre-contour`, BSD-3): contour lines are computed in a Web Worker from the AWS Terrarium tiles (maxzoom 12) that sw.js already serves from `gf-downloads-v1` / `gf-packs-v1` / `gf-tiles-*`, so they work offline wherever the terrain is saved. OpenTopoMap stays as an online-only base map and is no longer the contour source. The toggle sits under Base layer (index) and Outdoor Layers (nav).
- **GPX / KML import** (`gpximport.js`, vendored `vendor/togeojson`, BSD-2): files are read with FileReader and converted on the device; the module contains no network code. In nav.html, imports are drawn on the map (purple, not tenure amber) and up to 5 are kept in localStorage `gf-nav-imports-v1`. In log.html, waypoints become finds through `gfStorage.importSpecimens` and tracks are kept as trip tracks in localStorage `gfLogTracks`. log.html loads togeojson with a static same-origin script tag, so the Find Log stays zero-network.
- **Download size preview** (`core/dlpreview.js`): every offline download button (regions, hub packs, 1 m LiDAR, SEQ pack, QLD regional packs, basemap for this view) first shows tiles, features and places from that pack's own manifest, plus `navigator.storage.estimate()` usage and quota. It blocks when the download would exceed the browser quota or the 5 GB budget, and warns when storage is low. The programmatic APIs used by the checks are unchanged.
- **Geology fill patterns** (qld.js, vendored `vendor/geologic-patterns`, CC0): optional FGDC patterns over the GSQ geology colour classes, keyed to `dom_rock` (13 patterns; other rock types stay colour-only). The toggle lives in the statewide geology row and is remembered in localStorage `gf-geo-patterns`. The SVGs are rasterised on the device and white is made transparent.
- qld.js now starts once even when the map's load event fired while qld.js was still downloading (a latent race seen on a fast local server).
- Licences: `licenses.html` (in app, linked from index, nav and log) and `THIRD_PARTY_NOTICES.md`. PMTiles is not built; see `PMTILES_PLAN.md`.
