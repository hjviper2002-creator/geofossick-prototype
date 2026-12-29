/* GeoFossick on-device 1 m LiDAR worker (v=20261230a). Decodes a cached QldDem LERC chunk (vendor/LercDecode.min.js = global Lerc, Esri, Apache-2.0) and computes,
   on the phone: hillshade (az 315, alt 45), slope (degrees) and micro-relief (LRM = z - gaussian 10 m) with the GeoFossick depression
   detector (same thresholds as scripts/build_lidar_backfill.py): LRM < -0.4 m, opening, 4-250 m2, elongation <= 2.2,
   score = min(1,depth/2)*.45 + circ*.25 + min(1,max(0,rim)/.5)*.2 + (.1 if 6<=area<=80), keep >= .45.
   Nothing is fetched here: the main thread hands over bytes already in Cache Storage. No pre-baked hillshade or slope is ever stored. */
importScripts('../vendor/LercDecode.min.js?v=20261230a');
var R = 20037508.342789244;
function inv(x, y) { return [x / R * 180, 180 / Math.PI * (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2)]; }
function gauss1(src, dst, W, H, sig, horiz) {
  var r = Math.floor(4 * sig + 0.5), k = new Float32Array(2 * r + 1), s = 0, i, x, y, j;
  for (i = -r; i <= r; i++) { k[i + r] = Math.exp(-i * i / (2 * sig * sig)); s += k[i + r]; } for (i = 0; i < k.length; i++) k[i] /= s;
  for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
    var acc = 0;
    for (j = -r; j <= r; j++) { var xx = horiz ? x + j : x, yy = horiz ? y : y + j; if (xx < 0) xx = -xx - 1; if (yy < 0) yy = -yy - 1; if (xx >= W) xx = 2 * W - xx - 1; if (yy >= H) yy = 2 * H - yy - 1; /* scipy mode='reflect' */ acc += k[j + r] * src[yy * W + xx]; }
    dst[y * W + x] = acc;
  }
}
function detect(lrm, W, H, gpx, valid) {
  var N = W * H, dep = new Uint8Array(N), er = new Uint8Array(N), op = new Uint8Array(N), i, x, y;
  for (i = 0; i < N; i++) dep[i] = valid[i] && lrm[i] < -0.4 ? 1 : 0;
  // binary opening, cross structure (scipy default), iterations=1; border treated as 0 for erosion like scipy
  for (y = 0; y < H; y++) for (x = 0; x < W; x++) { i = y * W + x; er[i] = dep[i] && x > 0 && x < W - 1 && y > 0 && y < H - 1 && dep[i - 1] && dep[i + 1] && dep[i - W] && dep[i + W] ? 1 : 0; }
  for (y = 0; y < H; y++) for (x = 0; x < W; x++) { i = y * W + x; op[i] = er[i] || (x > 0 && er[i - 1]) || (x < W - 1 && er[i + 1]) || (y > 0 && er[i - W]) || (y < H - 1 && er[i + W]) ? 1 : 0; }
  var lab = new Int32Array(N), stack = new Int32Array(N), out = [], nl = 0;
  for (var s0 = 0; s0 < N; s0++) {
    if (!op[s0] || lab[s0]) continue; nl++; var sp = 0; stack[sp++] = s0; lab[s0] = nl;
    var cnt = 0, sx = 0, sy = 0, x0 = W, x1 = -1, y0 = H, y1 = -1, mn = 1e9, pix = [];
    while (sp) { var p = stack[--sp], px = p % W, py = (p - px) / W; cnt++; sx += px; sy += py; pix.push(p); if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; if (lrm[p] < mn) mn = lrm[p];
      if (px > 0 && op[p - 1] && !lab[p - 1]) { lab[p - 1] = nl; stack[sp++] = p - 1; } if (px < W - 1 && op[p + 1] && !lab[p + 1]) { lab[p + 1] = nl; stack[sp++] = p + 1; }
      if (py > 0 && op[p - W] && !lab[p - W]) { lab[p - W] = nl; stack[sp++] = p - W; } if (py < H - 1 && op[p + W] && !lab[p + W]) { lab[p + W] = nl; stack[sp++] = p + W; } }
    var area = cnt * gpx * gpx; if (area < 4 || area > 250) continue;
    var h = (y1 - y0 + 1) * gpx, w = (x1 - x0 + 1) * gpx; if (Math.max(h, w) / Math.max(Math.min(h, w), 0.1) > 2.2) continue;
    var fill = area / (h * w), depth = -mn, cy = sy / cnt, cx = sx / cnt, r = Math.floor(Math.max(h, w) / gpx) + 3, a0 = Math.floor(cy) - r, b0 = Math.floor(cx) - r, rim = 0;
    if (a0 >= 0 && b0 >= 0 && a0 + 2 * r + 1 <= H && b0 + 2 * r + 1 <= W) { var vals = []; for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) { var d2 = dx * dx + dy * dy; if (d2 <= r * r && d2 >= (r - 3) * (r - 3)) vals.push(lrm[(a0 + r + dy) * W + b0 + r + dx]); }
      vals.sort(function (a, b) { return a - b; }); var q = 0.75 * (vals.length - 1), lo = Math.floor(q); rim = vals.length ? vals[lo] + (vals[Math.min(lo + 1, vals.length - 1)] - vals[lo]) * (q - lo) : 0; }
    var circ = Math.min(1, fill / 0.785), score = Math.min(1, depth / 2) * 0.45 + circ * 0.25 + Math.min(1, Math.max(0, rim) / 0.5) * 0.2 + (area >= 6 && area <= 80 ? 0.1 : 0);
    if (score < 0.45) continue;
    out.push({ cx: cx, cy: cy, area_m2: Math.round(area * 10) / 10, depth_m: Math.round(depth * 100) / 100, rim_m: Math.round(rim * 100) / 100, circ: Math.round(circ * 100) / 100, score: Math.round(score * 100) / 100 });
  }
  out.sort(function (a, b) { return b.score - a.score; }); return out;
}
self.onmessage = function (ev) {
  var m = ev.data, t0 = Date.now();
  try {
    var r = Lerc.decode(m.buf), mk = r.mask || r.maskData || null, W = r.width, H = r.height, z = r.pixels[0], N = W * H, valid = new Uint8Array(N), sum = 0, nv = 0, i;
    for (i = 0; i < N; i++) { var v = z[i]; if ((mk && !mk[i]) || !(v > -100) || v > 9000) continue; valid[i] = 1; sum += v; nv++; }
    if (nv < N * 0.05) { self.postMessage({ id: m.id, empty: true }); return; }
    var mean = sum / nv, zf = new Float32Array(N); for (i = 0; i < N; i++) zf[i] = valid[i] ? z[i] : mean;
    var gpx = m.px * Math.cos(m.lat * Math.PI / 180), rgba = new Uint8ClampedArray(N * 4), dets = [], x, y;
    if (m.mode === 'lrm') {
      var tmp = new Float32Array(N), sm = new Float32Array(N), sig = 10 / gpx; gauss1(zf, tmp, W, H, sig, true); gauss1(tmp, sm, W, H, sig, false);
      var lrm = new Float32Array(N); for (i = 0; i < N; i++) lrm[i] = valid[i] ? zf[i] - sm[i] : 0;
      for (i = 0; i < N; i++) { if (!valid[i]) continue; var l = Math.max(-1, Math.min(1, lrm[i])), a = Math.min(1, Math.abs(l) * 1.6), q4 = i * 4;
        if (l < 0) { rgba[q4] = 28; rgba[q4 + 1] = 126; rgba[q4 + 2] = 214; } else { rgba[q4] = 160; rgba[q4 + 1] = 82; rgba[q4 + 2] = 45; } rgba[q4 + 3] = Math.round(40 + 200 * a); }
      dets = detect(lrm, W, H, gpx, valid).map(function (d) { var ll = inv(m.x0 + (d.cx + 0.5) * m.px, m.y1 - (d.cy + 0.5) * m.px); d.lon = Math.round(ll[0] * 1e6) / 1e6; d.lat = Math.round(ll[1] * 1e6) / 1e6; delete d.cx; delete d.cy; return d; });
    } else {
      var az = 315 * Math.PI / 180, alt = 45 * Math.PI / 180;
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
        i = y * W + x; if (!valid[i]) continue;
        var xl = zf[y * W + Math.max(0, x - 1)], xr = zf[y * W + Math.min(W - 1, x + 1)], yu = zf[Math.max(0, y - 1) * W + x], yd = zf[Math.min(H - 1, y + 1) * W + x];
        var gx = (xr - xl) / ((x > 0 && x < W - 1 ? 2 : 1) * gpx), gy = (yd - yu) / ((y > 0 && y < H - 1 ? 2 : 1) * gpx), sl = Math.atan(Math.hypot(gx, gy)), q = i * 4;
        if (m.mode === 'slope') { var deg = sl * 180 / Math.PI, c = deg < 5 ? [255, 255, 255, 40] : deg < 15 ? [255, 224, 102, 150] : deg < 25 ? [255, 146, 43, 170] : deg < 35 ? [224, 49, 49, 185] : [134, 46, 156, 200];
          rgba[q] = c[0]; rgba[q + 1] = c[1]; rgba[q + 2] = c[2]; rgba[q + 3] = c[3]; }
        else { var asp = Math.atan2(-gx, gy), hs = Math.sin(alt) * Math.cos(sl) + Math.cos(alt) * Math.sin(sl) * Math.cos(az - asp), g = Math.max(0, Math.min(255, Math.round(hs * 255)));
          rgba[q] = g; rgba[q + 1] = g; rgba[q + 2] = g; rgba[q + 3] = 235; }
      }
    }
    self.postMessage({ id: m.id, w: W, h: H, rgba: rgba.buffer, dets: dets, ms: Date.now() - t0, valid: nv / N }, [rgba.buffer]);
  } catch (e) { self.postMessage({ id: m.id, error: String(e && e.message || e) }); }
};
