/* GeoFossick 'See more' reasoning generator - JavaScript port of build_reasoning.py.
 * Works in Node (module.exports) and in the app (window.GFExplain). No dependencies.
 * Usage: const out = GFExplain.buildSeeMore(feature, explainJson);  // four sections
 *        const chain = GFExplain.buildReasoning(feature, explainJson); // just the numbered chain
 * Parity with the Python version is tested by parity_test.js (all 100 cells). */
(function (root) {
  "use strict";
  var CREEK = { Perennial: "flows all year", Intermittent: "flows only after rain" };
  var RE_GEO = /^Geology: (.+?) \((.*); weight ([\d.]+)\)$/;
  var RE_MIN = /^MinOcc (\d+) (.+?) \((.*); ([^;()]+)\) at ([\d.]+) km$/;
  var RE_WORK = /^Historical workings: (.*)$/;
  var RE_HYD = /^Hydrology: (.+?) \(order (\d+), (\w+)\) (\d+) m; source lithology ([\d.]+) km; slope ([\d.]+)°$/;
  var RE_LID = /^LiDAR depression candidate \(score ([\d.]+)\) (\d+) m$/;
  var RE_FIND = /^User-reported find (\S+) \((.*?), ±([\d.]+) km\) at ([\d.]+) km(.*)$/;
  var RE_PATH = /^Pathfinder: (.*?) MinOcc record at ([\d.]+) km/;
  var RE_CGEO = /^Geology: (.+?) \((.*)\), lithology weight ([\d.]+) for (.+)\.$/;
  var RE_CDRA = /^Drainage: nearest watercourse (.+?) \(order (\d+), (\w+)\) at (\d+) m; source lithology ([\d.]+) km; slope ([\d.]+)°; elevation (-?\d+) m\.$/;
  var RE_CSIM = /^Similarity: cosine similarity ([\d.]+) on z-scored \[(.*)\] to the productive-ground cell at (.+)\.$/;

  function km(x) { return x + " km"; }
  function num(x) { return String(x); }                       // JS prints 4.0 as "4", matching Python num()
  function sentenceCase(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function joinAnd(xs) { if (xs.length <= 1) return xs.join(""); return xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]; }
  function plainClass(cls, ex) {
    var c = cls.toLowerCase(), best = null;
    Object.keys(ex.class_plain).forEach(function (k) { if (c.indexOf(k) === 0 && (best === null || k.length > best.length)) best = k; });
    return best ? ex.class_plain[best] : cls;
  }
  function commodityNames(raw, ex) {
    var codes = ex.commodity_codes || {}, out = [];
    raw.split(";").forEach(function (part) { var code = part.trim().replace(/\(.*?\)$/, ""); if (code) out.push(codes[code] || code); });
    return out.join(", ");
  }
  function unitSuite(unit, cls, ex) {
    var u = unit.toLowerCase(), i;
    for (i = 0; i < ex.unit_rules.length; i++) if (u.indexOf(ex.unit_rules[i][0].toLowerCase()) === 0) return ex.unit_rules[i][1];
    var c = (cls || "").toLowerCase();
    for (i = 0; i < ex.class_rules.length; i++) if (c.indexOf(ex.class_rules[i][0]) === 0) return ex.class_rules[i][1];
    return null;
  }
  function firedSentence(n, fl) { return n === 0 ? "None of the 6 checks fired." : n + " of the 6 checks fired (" + joinAnd(fl) + ")."; }

  function parseHotspot(p) {
    var r = { geo: null, minocc: null, work: null, hyd: null, lidar: null, find: null, path: null, none: false, raw_other: [] };
    (p.indicators || []).forEach(function (s) {
      var m;
      if ((m = RE_GEO.exec(s))) { r.geo = { unit: m[1], cls: m[2], w: m[3] }; return; }
      if ((m = RE_MIN.exec(s))) { r.minocc = { id: m[1], name: m[2], codes: m[3], status: m[4], d: m[5] }; return; }
      if ((m = RE_WORK.exec(s))) {
        var a = /MinOcc workings at ([\d.]+) km/.exec(m[1]), b = /(\d+) AMP openings within 500 m/.exec(m[1]);
        r.work = { minocc_d: a ? a[1] : null, amp: b ? b[1] : null }; return;
      }
      if ((m = RE_HYD.exec(s))) { r.hyd = { name: m[1], order: m[2], per: m[3], d: m[4], src: m[5], slope: m[6] }; return; }
      if ((m = RE_LID.exec(s))) { r.lidar = { score: m[1], d: m[2] }; return; }
      if ((m = RE_FIND.exec(s))) { r.find = { id: m[1], what: m[2], unc: m[3], d: m[4], rest: m[5].trim() }; return; }
      if ((m = RE_PATH.exec(s))) { r.path = { codes: m[1], d: m[2] }; return; }
      if (s.indexOf("No indicator fired") === 0) { r.none = true; return; }
      r.raw_other.push(s);
    });
    return r;
  }
  function firedList(r) {
    var o = [];
    if (r.geo) o.push("rock type"); if (r.minocc) o.push("a nearby mineral record"); if (r.work) o.push("old workings");
    if (r.hyd) o.push("the creek setting"); if (r.lidar) o.push("a LiDAR hollow"); if (r.find) o.push("a reported find");
    return o;
  }
  function legalText(p, ex) { return (p.legal || []).map(function (l) { return ex.layers.legal.labels[l] || ("Land status: " + l); }); }

  function buildReasoning(f, ex) {
    var p = f.properties, mat = p.material, kind = p.kind, steps = [], caveats = [], head, used, mlow = mat.toLowerCase();
    function add(layer, text) { steps.push({ n: steps.length + 1, layer: layer, text: text }); }
    var m, i;
    if (kind === "hotspot") {
      var r = parseHotspot(p), fl = firedList(r), capped = Object.prototype.hasOwnProperty.call(ex.method.caps, mat);
      head = mat + " hotspot, " + p.confidence.toLowerCase() + " confidence";
      add("overview", "GeoFossick divides the map into 200 m cells and scores each one for " + mlow + ". This cell scored " + num(p.score) + " on a 0 to 1 scale and is rated " + p.confidence + " confidence.");
      if (r.geo) add("geology", "The ground here is mapped as " + r.geo.unit + ", which is " + plainClass(r.geo.cls, ex) + ". For " + mlow + " GeoFossick gives this rock a weight of " + r.geo.w + ". A weight of 0.6 or more counts as a clue, so the rock type is one clue in favour.");
      else if (r.none) add("geology", "No clue fired for this cell. It was ranked only because its rock has a permissive weight for " + mlow + " that is below the 0.6 clue threshold.");
      if (r.minocc) add("minocc", "The Geological Survey of Queensland mineral record '" + r.minocc.name + "' (record " + r.minocc.id + ") lists " + commodityNames(r.minocc.codes, ex) + ", is described as " + r.minocc.status.toLowerCase() + ", and sits " + km(r.minocc.d) + " from the cell. A matching record within 2 km counts as a clue.");
      if (r.work) {
        var bits = [];
        if (r.work.minocc_d) bits.push("a recorded working " + km(r.work.minocc_d) + " away");
        if (r.work.amp) bits.push(r.work.amp + " abandoned-mine openings within 500 m");
        add("workings", "Historical workings are close: " + joinAnd(bits) + ". Past miners worked where they found something, which counts as a clue.");
      }
      if (r.hyd) {
        var h = r.hyd, nm = h.name !== "unnamed watercourse" ? h.name : "an unnamed creek";
        add("hydrology", sentenceCase(nm) + " (stream order " + h.order + ", " + (CREEK[h.per] || h.per.toLowerCase()) + ") is " + h.d + " m from the cell centre. The nearest suitable source rock is " + km(h.src) + " away and the ground slopes at " + num(parseFloat(h.slope)) + " degrees. That meets the creek rule for " + mlow + ": creek within 150 m, order 3 or more, source rock within 3 km and slope under 4 degrees. Heavy minerals can settle in creeks like this.");
      } else {
        var creek = [], det = [], land = [], txt = "", tail;
        if (p.stream) creek.push("The nearest creek in the cell data is " + p.stream);
        else if (p.stream_order !== null && p.stream_order !== undefined) creek.push("The nearest mapped creek is unnamed");
        if (p.stream_order !== null && p.stream_order !== undefined) det.push("stream order " + num(p.stream_order));
        if (p.stream_perenniality) det.push(CREEK[p.stream_perenniality] || p.stream_perenniality);
        if (p.slope_deg !== null && p.slope_deg !== undefined) land.push("the slope is " + num(p.slope_deg) + " degrees");
        if (p.elev_m !== null && p.elev_m !== undefined) land.push("the ground is " + num(p.elev_m) + " m above sea level");
        if (creek.length) txt += creek[0] + (det.length ? " (" + det.join(", ") + ")" : "") + ". ";
        if (land.length) txt += sentenceCase(joinAnd(land)) + ". ";
        if (ex.method.in_place_materials.indexOf(mat) >= 0) tail = "The creek setting is not scored for " + mlow + ", which GeoFossick treats as an in-place target.";
        else tail = "That did not count as a clue, because the creek rule needs a creek within 150 m, order 3 or more, source rock within 3 km and a slope under 4 degrees.";
        if (txt) add("hydrology", txt + tail);
      }
      if (r.lidar) add("lidar", "A hollow picked out from 1 m LiDAR (score " + num(parseFloat(r.lidar.score)) + ") lies " + r.lidar.d + " m away. It could be an old pit or shaft, but it is only a computer guess.");
      if (r.find) add("finds", "A reported find (" + r.find.id + ", " + r.find.what + ") was placed " + km(r.find.d) + " away, with a location uncertainty of about " + r.find.unc + " km." + (r.find.rest ? " " + r.find.rest : ""));
      if (r.path) add("minocc", "A related pathfinder record (" + r.path.codes + ") lies " + km(r.path.d) + " away. It is shown for context and does not count as a clue.");
      r.raw_other.forEach(function (s) { add("other", s); });
      var n = fl.length;
      if (capped) add("confidence", firedSentence(n, fl) + " Even so, " + mlow + " cells are capped at LOW confidence because the published evidence for it near here is thin.");
      else add("confidence", firedSentence(n, fl) + " Three or more means HIGH (only with a model score of 0.50 or more), two MEDIUM and one LOW, so this cell is rated " + p.confidence + "." + (p.confidence_note ? " " + p.confidence_note : ""));
      add("legal", "Land status: " + joinAnd(p.legal && p.legal.length ? p.legal : ["Unknown"]) + ". " + legalText(p, ex).join(" "));
      if (p.cap_note) caveats.push(p.cap_note);
      used = [];
      [["geology", r.geo], ["minocc", r.minocc], ["workings", r.work], ["hydrology", r.hyd || (p.stream_order !== null && p.stream_order !== undefined)], ["lidar", r.lidar], ["finds", r.find]].forEach(function (kv) { if (kv[1]) used.push(kv[0]); });
      if (p.slope_deg !== null && p.slope_deg !== undefined) used.push("slope");
      if (p.stream_order !== null && p.stream_order !== undefined) used.push("stream_order");
    } else {
      used = ["geology", "hydrology", "stream_order", "slope", "elevation", "source_lithology", "minocc", "workings", "lidar", "finds", "similarity"];
      head = "Unworked-ground lead for " + mlow + ", " + p.confidence.toLowerCase() + " confidence";
      add("overview", "This 200 m cell has no recorded " + mlow + " find. GeoFossick lists it because its surroundings look like ground where " + mlow + " has been recorded. It is rated " + p.confidence + " confidence.");
      (p.chain || []).forEach(function (s) {
        var m, nm;
        if ((m = RE_CGEO.exec(s))) { add("geology", "The ground is mapped as " + m[1] + ", which is " + plainClass(m[2], ex) + ". For " + mlow + " GeoFossick gives this rock a weight of " + m[3] + "."); return; }
        if ((m = RE_CDRA.exec(s))) {
          nm = m[1] !== "unnamed" ? m[1] : "an unnamed creek";
          add("hydrology", sentenceCase(nm) + " (stream order " + m[2] + ", " + (CREEK[m[3]] || m[3].toLowerCase()) + ") is " + m[4] + " m away. The nearest suitable source rock is " + km(m[5]) + " away, the slope is " + num(parseFloat(m[6])) + " degrees and the ground is " + m[7] + " m above sea level."); return;
        }
        if (s.indexOf("Records: ") === 0) {
          var body = s.slice("Records: ".length).replace(/\.+$/, ""), out = [];
          body.split("; ").forEach(function (part) {
            var a;
            function far(v) { return v.indexOf("none") === 0 ? "not in this map view" : v + " away"; }
            if ((a = /^nearest MinOcc (.+?) record (none in this view|[\d.]+ km)$/.exec(part))) out.push("the nearest matching mineral record is " + far(a[2]));
            else if ((a = /^nearest MinOcc workings (none in this view|[\d.]+ km)$/.exec(part))) out.push("the nearest recorded working is " + far(a[1]));
            else if ((a = /^nearest AMP opening (none in this view|[\d.]+ km)$/.exec(part))) out.push("the nearest abandoned-mine opening is " + far(a[1]));
            else if ((a = /^nearest LiDAR candidate (none in this view|[\d.]+ km)$/.exec(part))) out.push("the nearest LiDAR hollow is " + far(a[1]));
            else if (part.indexOf("no user-reported find") === 0) out.push("no reported find covers this cell");
            else out.push(part);
          });
          add("minocc", sentenceCase(joinAnd(out)) + ". That is why it counts as unworked ground."); return;
        }
        if ((m = RE_CSIM.exec(s))) { add("similarity", "Its surroundings match the productive cell at " + m[3] + " with a similarity of " + num(parseFloat(m[1])) + " out of 1. The match compares " + m[2] + ". A score of 0.85 or more is rated MEDIUM confidence, and lower is LOW."); return; }
        if (s.indexOf("Zero recorded occurrences") === 0) { caveats.push(s); return; }
        add("other", s);
      });
      add("legal", "Land status: " + joinAnd(p.legal && p.legal.length ? p.legal : ["Unknown"]) + ". " + legalText(p, ex).join(" "));
    }
    (p.indicators || []).concat(p.chain || []).forEach(function (s) {
      var g = RE_GEO.exec(s) || RE_CGEO.exec(s);
      if (g) ex.unit_notes.forEach(function (nn) {
        if (g[1].toLowerCase().indexOf(nn.unit.toLowerCase()) === 0 && nn.material === mat && (nn.status === "not-a-known-host" || nn.status === "permissive") && caveats.indexOf(nn.text) < 0) caveats.push(nn.text);
      });
    });
    caveats.push("This rating is an inferred lead built from public data. It does not prove that you will find " + mlow + " here.");
    return { id: p.id, kind: kind, material: mat, confidence: p.confidence, headline: head, steps: steps, caveats: caveats, layers_used: used };
  }

  function buildSeeMore(f, ex) {
    var p = f.properties, mat = p.material, rs = buildReasoning(f, ex), M = ex.materials[mat], units = [], suites = [], notes = [], srcs = [];
    (p.indicators || []).concat(p.chain || []).forEach(function (s) { var m = RE_GEO.exec(s) || RE_CGEO.exec(s); if (m) units.push([m[1], m[2]]); });
    units.forEach(function (uc) {
      var sid = unitSuite(uc[0], uc[1], ex);
      if (sid && !suites.some(function (x) { return x.id === sid; })) {
        var S = ex.suites[sid], role = S.by_material[mat];
        suites.push({ id: sid, unit: uc[0], name: S.name, age: S.age, plain: S.plain, role: S.role, for_this_material: role ? { status: role[0], text: role[1] } : null, src: S.src });
      }
      ex.unit_notes.forEach(function (n) { if (uc[0].toLowerCase().indexOf(n.unit.toLowerCase()) === 0 && n.material === mat) notes.push(n); });
    });
    var suitesNote = null;
    if (!units.length) {
      suitesNote = ex.method.no_unit_note;
      var g = ex.method.generic_suite[mat];
      if (g) {
        var S2 = ex.suites[g[0]], role2 = S2.by_material[mat];
        suites.push({ id: g[0], unit: null, name: S2.name, age: S2.age, plain: S2.plain, role: S2.role, for_this_material: role2 ? { status: role2[0], text: role2[1] } : null, src: S2.src });
        suitesNote = g[1];
      }
    }
    var layers = rs.layers_used.filter(function (k) { return ex.layers[k]; }).map(function (k) { var o = {}; Object.keys(ex.layers[k]).forEach(function (kk) { o[kk] = ex.layers[k][kk]; }); o.key = k; return o; });
    function addsrc(i) { if (ex.sources[i] && srcs.indexOf(i) < 0) srcs.push(i); }
    Object.keys(M.fsrc || {}).forEach(function (k) { M.fsrc[k].forEach(addsrc); });
    suites.forEach(function (s) { s.src.forEach(addsrc); });
    layers.forEach(function (L) { L.src.forEach(addsrc); });
    notes.forEach(function (n) { n.src.forEach(addsrc); });
    M.examples.forEach(function (e) { addsrc(e.src); (e.also || []).forEach(addsrc); });
    var good = [];
    if (p.kind === "hotspot") good = rs.steps.filter(function (s) { return ["geology", "minocc", "workings", "hydrology", "lidar", "finds"].indexOf(s.layer) >= 0 && s.text.indexOf("clue") >= 0; }).map(function (s) { return s.text; });
    return {
      id: p.id, title: rs.headline,
      s1_reasoning: { steps: rs.steps, caveats: rs.caveats },
      s2_science: { what: M.what, how_forms: M.how_forms, why_collects: M.why_collects, field_id: M.field_id, material_caveats: M.caveats, suites_note: suitesNote, suites: suites, unit_notes: notes },
      s3_examples: M.examples,
      s4_support: { why_good: good, layers: layers, sources: srcs.map(function (i) { var o = { id: i }; Object.keys(ex.sources[i]).forEach(function (k) { o[k] = ex.sources[i][k]; }); return o; }), disclaimer: ex.meta.disclaimer }
    };
  }
  var api = { buildReasoning: buildReasoning, buildSeeMore: buildSeeMore };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.GFExplain = api;
})(typeof window !== "undefined" ? window : this);
