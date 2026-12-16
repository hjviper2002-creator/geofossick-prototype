# Vegetation seasonal baseline: how the vegetation-stress layer uses it

This is a **precomputed** baseline. All the archive maths ran on the box. The phone only compares the **current scene** against these tiles, inside the existing Web Worker.

## What's shipped (\`tiles/\`, indexed by \`manifest.json\`)
| Tier | Path | Grid | Content |
|---|---|---|---|
| 10 m corridor | \`tiles/10m/s2_ndvi|s2_ndre/<SEASON>/c_<lon>_<lat>.png\` | 0.0001° (~10 m), 500×500 px blocks, hotspot cells +1 km and quartz/named veins ±150 m | Sentinel-2 Dec 2023–Nov 2026 per-season **median, p10, p90** and scene count |
| 10 m flags | \`tiles/10m/s2_ndvi/flags/*.png\` | same | 12-bit mask: was season S of year Y (DJF 2024 … SON 2026) below the long-term S2 p10 for that season |
| 90 m long-term | \`tiles/90m/<ls_ndvi|s2_ndvi|s2_ndre>/<SEASON>/<grid>_rNNN_cNNN.png\` | 0.0009° (~90 m), 256 px tiles, whole focus LGAs | Landsat NDVI (1987–2026) and S2 NDVI/NDRE (2015–2026) per-season **median, p10, p90**, plus the number of years |
| 90 m flags | \`tiles/90m/<product>/flags/*.png\` | same | 12-bit recent-season mask versus the baseline-years p10 (years before Dec 2023) |
| masks | \`tiles/{10m,90m}/masks/*.png\` | same | R = last burnt year − 1900 (QLD fire scars), G = SLATS clearing period end year − 1900, B = 255 where woody (SLATS 2024) |

Encoding: a byte b in 1..255 decodes to value = (b − 1)/254 × 2 − 1. A byte of 0 means no data. RGBA stats tiles hold R = median, G = p10, B = p90 and A = count. Flags tiles hold R = low byte and G = high byte, with bit k = season index (DJF 2024 = 0 … SON 2026 = 11).
Seasons are DJF, MAM, JJA and SON. December counts toward the following year's DJF.
Landsat has **no red-edge band**, so it gives NDVI only. NDRE comes from Sentinel-2 only (B8A/B5).

## Worker logic (per pixel, current scene)
1. Use the current scene only where its own cloud mask is clear. Skip pixels with a fire scar in this or last year, or SLATS clearing in or after the baseline period (mask tile). Show "masked: burnt {year}" or "masked: cleared {period}".
2. Use the 10 m corridor tile where it exists, otherwise the 90 m S2 tile, otherwise 90 m Landsat (NDVI only).
3. **Anomaly** = current NDVI < p10 of the same season, needing at least 5 years (90 m) or 4 scenes (10 m) in A. If NDRE is available (S2), require NDRE < its p10 as well for "strong".
4. **Chronic** = anomaly now **and** at least 2 of the previous 4 seasons' flag bits are set. **Transient** = anomaly now with at most 1 of the previous 4 bits set.
5. Explain text: "Vegetation greenness is below its usual {season} range (lowest 10% of {n} years, {source} {res}). {Chronic: 'It has been low in {k} of the last 4 seasons.' | Transient: 'First low season, may be drought or a one-off.'} Fire and clearing are masked using QLD fire scars and SLATS. This is a weak hint only. Stress can have many causes."

## Composite surfaces
- Signal \`veg_stress\` has a **low weight**: 0.03 for chronic, 0.01 for transient. It never lifts a cell by more than one band, and it's never used on its own.
- **No inputs** from the find log, the user's finds, worked ground or disturbance layers. Fire and clearing are only used to *mask* the signal, never as positive evidence.
- Show the data-as-of dates from \`manifest.json\` (baseline ends SON 2026). Flag the layer as stale if the newest scene is more than 60 days old.
