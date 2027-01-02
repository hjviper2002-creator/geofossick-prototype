# PMTiles single-file offline packs: plan (not built in 20270102a)

Written 2 Jan 2027 (AEST). Approved scope said: build PMTiles only if it fits cleanly within the 5 GB cache model; otherwise stop after items 1–4 and write up a plan. It does not fit cleanly yet, for the reasons below.

## Why it was not built in this release
1. **Today's offline model is URL-keyed Cache Storage.** sw.js answers the *original* tile URLs (QLD topo, AWS Terrarium, data/qld tiles) from `gf-downloads-v1`, `gf-packs-v1` and `gf-tiles-*`. Every layer, the contour worker, the trail router and the area search read those URLs unchanged, and tiles shared by overlapping regions are stored once. PMTiles replaces this with one archive per region read by byte range, so every consumer of those URLs would have to change, or the service worker would have to unpack archives back into URLs (which loses the benefit).
2. **The pmtiles JS library (4.5.0) is read-only.** It can read an archive over HTTP Range or from a browser `File` (`FileSource`), but it cannot write one. Building archives on the phone from tiles it downloads would need a custom writer, which is new code, not a quick win.
3. **Hosting prebuilt archives does not fit the current host.** GitHub Pages files must stay under 100 MB and the repo around 1 GB. A single region at the default detail is far larger: R1 Sunshine Coast & Noosa at z16 is about 0.89 GB of topo tiles alone (estimate from data/download-regions/index.json). GitHub Release assets can be 2 GB, but browser downloads of them redirect to a host without CORS headers, so the app cannot fetch them. A CORS-enabled object store (Cloudflare R2 or S3) would be needed, which brings a running cost and an account, and the domain and accounts are still waiting on the ABN.
4. **Licences limit what can be repacked.** QLD topo (CC BY 4.0) and Terrarium (GA CC BY 4.0, SRTM public domain) can be redistributed with attribution. Esri World Imagery and the QLD aerial (CC BY-NC 4.0) cannot be repacked into a paid app's archives.
5. **Budget accounting and migration.** Each region records per-file bytes (X-GF-Bytes) against the shared 5 GB budget and removes shared tiles only when no other region uses them. Archives would duplicate overlapping tiles across regions and need a migration path for packs already saved on phones.

## Plan when it is worth doing
- **Phase 0 (decide hosting):** once the ABN is through, pick a CORS-enabled object store for the archives. Keep GitHub Pages for the app.
- **Phase 1 (build side):** use go-pmtiles (BSD-3) in CI to cut per-region archives of the CC BY layers only (QLD topo z4–16, Terrarium z8–12, and data/qld vector tiles converted to MVT). Publish a manifest with the byte size, SHA-256, source, licence and data_as_of for each archive.
- **Phase 2 (device):** stream each archive into the Origin Private File System (OPFS) with resume support. Serve it through the pmtiles `Protocol` with `FileSource(await handle.getFile())`. Count OPFS bytes in the same 5 GB budget and in the size preview added in 20270102a. Keep the URL-keyed caches as the fallback, and never delete them until the archive has been verified.
- **Phase 3 (consumers):** point MapLibre sources at `pmtiles://`. Give the contour worker, trail router and area search a tile-fetch shim that reads the archive first, then the URL caches.
- **Phase 4 (migrate and measure):** offer to convert existing region downloads. Measure cold-start, 60 fps panning and storage on the Red Magic 12 Pro before making it the default.
- **Gate:** the same regression suite, plus offline cold-start with archives only, SHA match on every archive, and budget checks that include OPFS.

Licence: PMTiles JS and go-pmtiles are BSD-3-Clause and the spec is CC0. This is fine for the paid build, with a notice added to licenses.html when it ships.
