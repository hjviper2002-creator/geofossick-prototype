#!/usr/bin/env python3
"""20261216c: vegetation-stress baseline comparison (precomputed baseline from data/vegstress/baseline, README per-pixel logic).
Mirrors the phone worker (areacore.js vegBase) exactly, so the composite surfaces and the on-search worker agree.
Per pixel of the current bundled scene (data/vegstress/<area>.png, 0.0002 deg):
 1. only valid canopy in the current scene's own masks (A=255: not cloud/shadow, water, non-woody, SLATS 2023-24 cleared or dNBR burnt);
    skip a fire scar in the scene year or the year before, or SLATS clearing ending in/after the tier's baseline start (mask tile of the tier used).
 2. tier: 10 m corridor S2 (>=4 scenes), else 90 m S2 (>=5 years), else 90 m Landsat (>=5 years, NDVI only).
 3. anomaly = NDVI < seasonal p10; strong = S2 tier and NDRE < its p10 too.
 4. chronic = anomaly and >=2 of the previous 4 season flag bits set; transient = anomaly and <=1.
Clusters of anomalous pixels (8-connected) become zones: >=6 px (0.24 ha) where the 10 m tier dominates, >=20 px (~one 90 m baseline cell) in the 90 m tiers. Neighbour-only zones (20261216b) are kept only where the baseline does not cover.
Writes data/vegstress/anomalies.geojson (baseline zones + labelled neighbour-only fallback zones) and data/vegstress/baseline_summary.json.
Never reads the find log, worked ground or favourites.
"""
import json, os, sys, math
import numpy as np
from PIL import Image
from scipy import ndimage
from shapely.geometry import shape, box
os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/..')
BD = 'data/vegstress/baseline/'
VB = json.load(open(BD + 'manifest.json')); VM = json.load(open('data/vegstress/manifest.json'))
COR = shape(json.load(open('../data-gaps/vegbaseline/raw/corridor.geojson'))['geometry'])
SEAS = ['DJF', 'MAM', 'JJA', 'SON']
MIN10, MIN90 = 6, 20  # zone minimum in current-scene pixels (0.0002 deg): 6 px = 0.24 ha in the 10 m tier, 20 px = ~0.8 ha (one 90 m baseline cell) in the 90 m tiers
def season_of(d):
    y, m = int(d[:4]), int(d[5:7]); si = 0 if m in (12, 1, 2) else 1 if m <= 5 else 2 if m <= 8 else 3
    if m == 12: y += 1
    return y, si
T10 = [t for t in VB['tiles'] if t['tier'] == '10m']; T90 = [t for t in VB['tiles'] if t['tier'] == '90m']
TIERS = [  # name, tiles, stats product, ndre product, flags product, min count, baseline start (season-year), label
    ('10m', T10, '10m/s2_ndvi', '10m/s2_ndre', '10m/s2_ndvi', 4, 2024, 'Sentinel-2 10 m', 'scenes'),
    ('90m_s2', T90, '90m/s2_ndvi', '90m/s2_ndre', '90m/s2_ndvi', 5, 2015, 'Sentinel-2 90 m', 'years'),
    ('90m_ls', T90, '90m/ls_ndvi', None, '90m/ls_ndvi', 5, 1987, 'Landsat 90 m', 'years')]
def rd(p):
    p = BD + 'tiles/' + p
    return np.array(Image.open(p)) if os.path.exists(p) else None
def dec(b): return (b.astype(np.float32) - 1) / 254 * 2 - 1
def compare(nb, rb, cls, lon, lat, scene):
    """nb, rb: current NDVI/NDRE bytes (value=(b-128)/127, the same grid as the baseline bytes, so comparisons are exact byte comparisons); cls: current-scene class (255 valid); lon/lat: pixel centres. Returns dict of per-pixel arrays."""
    sy, si = season_of(scene); S = SEAS[si]; cur = (sy - 2024) * 4 + si
    prev = [b for b in range(cur - 4, cur) if 0 <= b <= 11]
    N = nb.shape; tier = np.zeros(N, np.uint8); p10 = np.zeros(N, np.uint8); n = np.zeros(N, np.uint8); rp10 = np.zeros(N, np.uint8)
    fl = np.zeros(N, np.uint16); fire = np.zeros(N, np.uint16); clr = np.zeros(N, np.uint16)
    valid = cls == 255
    for ti, (nm, tiles, sp, rp, fp, mn, start, lab, unit) in enumerate(TIERS, 1):
        for t in tiles:
            b = t['bbox']; w, h = t['px']
            sel = valid & (tier == 0) & (lon >= b[0]) & (lon < b[2]) & (lat > b[1]) & (lat <= b[3])
            if not sel.any(): continue
            st = rd(sp + '/' + S + '/' + t['id'] + '.png')
            if st is None: continue
            ix = np.clip(((lon[sel] - b[0]) / (b[2] - b[0]) * w).astype(int), 0, w - 1); iy = np.clip(((b[3] - lat[sel]) / (b[3] - b[1]) * h).astype(int), 0, h - 1)
            g = st[iy, ix, 1]; a = st[iy, ix, 3]; ok = (g > 0) & (a >= mn)
            idx = np.argwhere(sel)[ok]
            if not len(idx): continue
            ii = (idx[:, 0], idx[:, 1]); tier[ii] = ti; p10[ii] = g[ok]; n[ii] = a[ok]
            if rp:
                rs = rd(rp + '/' + S + '/' + t['id'] + '.png')
                if rs is not None:
                    rg = rs[iy[ok], ix[ok], 1]; rp10[ii] = np.where((rg > 0) & (rs[iy[ok], ix[ok], 3] >= mn), rg, 0)
            ff = rd(fp + '/flags/' + t['id'] + '.png')
            if ff is not None: fl[ii] = ff[iy[ok], ix[ok], 0].astype(np.uint16) | (ff[iy[ok], ix[ok], 1].astype(np.uint16) << 8)
            mk = rd(('10m' if nm == '10m' else '90m') + '/masks/' + t['id'] + '.png')
            if mk is not None:
                fr = mk[iy[ok], ix[ok], 0].astype(np.uint16); cr = mk[iy[ok], ix[ok], 1].astype(np.uint16)
                fire[ii] = np.where(fr > 0, fr + 1900, 0); clr[ii] = np.where(cr > 0, cr + 1900, 0)
    tstart = np.array([0] + [t[6] for t in TIERS])[tier]
    m_burnt = (tier > 0) & (fire >= sy - 1); m_clear = (tier > 0) & ~m_burnt & (clr >= tstart) & (clr > 0)
    use = (tier > 0) & ~m_burnt & ~m_clear
    anom = use & (nb < p10)
    k = np.zeros(N, np.uint8)
    for bt in prev: k += ((fl >> bt) & 1).astype(np.uint8)
    strong = anom & (tier < 3) & (rp10 > 0) & (rb < rp10)
    chronic = anom & (k >= 2); transient = anom & (k <= 1)
    return dict(tier=tier, p10=p10, n=n, k=k, fire=fire, clr=clr, m_burnt=m_burnt, m_clear=m_clear, use=use, anom=anom, strong=strong, chronic=chronic, transient=transient,
                fallback=valid & (tier == 0), season=S, season_year=sy, prev_bits=prev)
def explain(st, S, n, src, k):
    t = 'Vegetation greenness is below its usual %s range (lowest 10%% of %s, %s). ' % (S, n, src)
    t += ('It has been low in %d of the last 4 seasons. ' % k) if st == 'chronic' else 'First low season, may be drought or a one-off. '
    return t + 'Fire and clearing are masked using QLD fire scars and SLATS. This is a weak hint only. Stress can have many causes.'
if __name__ == '__main__':
    NB = json.load(open(sys.argv[1] if len(sys.argv) > 1 else '../areasearch-work/anomalies.neighbour16b.geojson'))
    feats = []; summ = {'built': '2026-12-16', 'areas': {}}
    for key, a in VM['areas'].items():
        im = np.array(Image.open(a['png']).convert('RGBA')); H, W = im.shape[:2]; bb = a['bb']; res = (bb[2] - bb[0]) / W
        nb = im[..., 0]; rb = im[..., 1]; cls = im[..., 3]; ndvi = (nb.astype(np.float64) - 128) / 127; ndre = (rb.astype(np.float64) - 128) / 127
        xs = bb[0] + (np.arange(W) + 0.5) * res; ys = bb[3] - (np.arange(H) + 0.5) * res; lon, lat = np.meshgrid(xs, ys)
        R = compare(nb, rb, cls, lon, lat, a['scene'])
        lab, nl = ndimage.label(R['anom'], structure=np.ones((3, 3)))
        zs = []
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            m = lab[sl] == i; npx = int(m.sum())
            if npx < 6: continue
            yy, xx = np.nonzero(m); yy = yy + sl[0].start; xx = xx + sl[1].start
            ch = int(R['chronic'][yy, xx].sum()); stg = int(R['strong'][yy, xx].sum()); tr = np.bincount(R['tier'][yy, xx], minlength=4); ti = int(tr.argmax())
            st = 'chronic' if ch * 2 >= npx else 'transient'
            kk = int(np.median(R['k'][yy, xx])); nn = int(np.median(R['n'][yy, xx]))
            c = [round(float(bb[0] + (xx.mean() + 0.5) * res), 6), round(float(bb[3] - (yy.mean() + 0.5) * res), 6)]
            zb = [round(float(bb[0] + xx.min() * res), 6), round(float(bb[3] - (yy.max() + 1) * res), 6), round(float(bb[0] + (xx.max() + 1) * res), 6), round(float(bb[3] - yy.min() * res), 6)]
            if ti > 1 and npx < MIN90: continue  # a 90 m baseline cell is ~20 current-scene pixels: smaller 90 m-tier clusters are below the baseline's resolution
            T = TIERS[ti - 1]; src = T[7]; nlab = '%d %s' % (nn, T[8])
            ha = round(npx * (res * 111320 * math.cos(math.radians(c[1]))) * (res * 110540) / 1e4, 2)
            p = {'id': '', 'area': key, 'px': npx, 'ha': ha, 'cmp': 'baseline', 'st': st, 'strong': stg * 2 >= npx, 'tier': T[0], 'src': src, 'n': nn, 'n_unit': T[8], 'k': kk,
                 'season': R['season'], 'season_year': R['season_year'], 'ndvi': round(float(ndvi[yy, xx].mean()), 3), 'p10': round(float(((R['p10'][yy, xx].astype(np.float64) - 128) / 127).mean()), 3),
                 'ndre': round(float(ndre[yy, xx].mean()), 3), 'bb': zb, 'scene': a['scene'], 'corr': 1 if COR.intersects(box(*zb)) else 0,
                 }
            zs.append((c, p))
        zs.sort(key=lambda z: (z[1]['st'] != 'chronic', -z[1]['px']))
        for j, (c, p) in enumerate(zs, 1):
            p['id'] = 'vb-%s-%d' % (key, j); feats.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': c}, 'properties': p})
        # neighbour-only zones survive only where the baseline does not cover (no tier at the zone centre)
        kept = 0
        for f in NB['features']:
            if f['properties'].get('area') != key: continue
            x, y = f['geometry']['coordinates']; px = int((x - bb[0]) / res); py = int((bb[3] - y) / res)
            if 0 <= px < W and 0 <= py < H and R['tier'][py, px] > 0: continue
            if True:
                q = dict(f['properties']); q['cmp'] = 'neighbour'; q.pop('corr', None); q['corr'] = 0
                feats.append({'type': 'Feature', 'geometry': f['geometry'], 'properties': q}); kept += 1
        v = cls == 255
        summ['areas'][key] = {'scene': a['scene'], 'season': R['season'] + ' ' + str(R['season_year']), 'prev_bits': R['prev_bits'], 'valid_px': int(v.sum()),
            'tier_px': {T[0]: int((R['tier'] == i).sum()) for i, T in enumerate(TIERS, 1)}, 'fallback_px': int(R['fallback'].sum()),
            'masked_burnt_px': int(R['m_burnt'].sum()), 'masked_cleared_px': int(R['m_clear'].sum()), 'anom_px': int(R['anom'].sum()), 'chronic_px': int(R['chronic'].sum()),
            'transient_px': int(R['transient'].sum()), 'strong_px': int(R['strong'].sum()), 'zones': len(zs), 'zones_chronic': sum(1 for z in zs if z[1]['st'] == 'chronic'), 'neighbour_kept': kept}
        print(key, json.dumps(summ['areas'][key]))
    meta = dict(NB.get('meta', {})); meta['baseline'] = {'manifest': 'data/vegstress/baseline/manifest.json', 'method': 'README per-pixel: valid canopy, fire/clearing masked, tier 10 m > 90 m S2 > 90 m Landsat, NDVI < seasonal p10 (>=4 scenes / >=5 years), strong needs NDRE < p10, chronic >=2 of previous 4 season flags, transient <=1', 'baseline_end': VB['date_range']['baseline_end']}
    meta.pop('corridor', None)
    json.dump({'type': 'FeatureCollection', 'meta': meta, 'features': feats}, open('data/vegstress/anomalies.geojson', 'w'), separators=(',', ':'))
    json.dump(summ, open('data/vegstress/baseline_summary.json', 'w'), indent=1)
    print('features', len(feats))
