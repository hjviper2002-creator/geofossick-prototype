# GeoFossick online prototype (phase 1)
Run: `cd /workspace/geofossick/prototype && python3 server.py 8800` → http://127.0.0.1:8800/  (localhost only).
Plain static MapLibre GL JS 5.24 (vendored in `vendor/`), no build step. `server.py` = static server + `/proxy/qfes` CORS proxy for the QFES bushfire feed.
Everything else is fetched live from the browser; see `../DATA_SOURCES.md` for endpoints, licences and CORS notes.
Verified with headless Chrome: `node ../verify/verify.mjs` and `node ../verify/verify_all.mjs` (needs playwright-core from `/workspace/fossick-private-app/node_modules`).
