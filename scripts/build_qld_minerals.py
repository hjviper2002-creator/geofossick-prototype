#!/usr/bin/env python3
"""Parse /workspace/geofossick-drafts/qld_minerals_draft.md and top50_value.md
into /workspace/geofossick/site-publish/data/qld_minerals.json.
Read-only on drafts; never modifies anything in /workspace/geofossick-drafts/.
"""
import json
import os
import re
from pathlib import Path

DRAFT_PATH = Path("/workspace/geofossick-drafts/qld_minerals_draft.md")
TOP50_PATH = Path("/workspace/geofossick-drafts/top50_value.md")
OUT_PATH = Path("/workspace/geofossick/site-publish/data/qld_minerals.json")

LOWER_CONF_NUMS = {23, 51, 85, 124, 280}

# Exact MINOCC commodity codes / main_commodity terms & geological host-rock keywords
# Strictly grounded: western QLD opals and NQLD-only gems do NOT get generic SEQ host_rocks
# so region-aware Area Search never falsely predicts them in SEQ.
RULES = [
    # Quartz family
    (r"^quartz \(vein|^rock crystal", "quartz", ["Q", "QUARTZ", "QUARTZ CRYSTALS - INDUSTRIAL"], ["quartz vein", "reef", "pegmatite"]),
    (r"^milky quartz|^rutilated quartz", "quartz", ["Q", "QUARTZ"], ["quartz vein"]),
    (r"^smoky quartz", "quartz", ["Q", "QUARTZ", "QUARTZ CRYSTALS - INDUSTRIAL"], ["granite", "pegmatite", "greisen", "adamellite"]),
    (r"^citrine", "quartz", [], ["pegmatite", "greisen"]),
    (r"^amethyst", "amethyst", ["Ame", "AMETHYST"], ["rhyolite", "geode"]),
    (r"^chalcedony$|^agate$", "agate", ["Chdy", "CHALCEDONY", "AGATE"], ["rhyolite", "spherulitic", "agate"]),
    (r"^eye agate|^fortification agate|^agate geodes|^carnelian", "agate", ["AGATE"], []),
    (r"^jasper$", "jasper", ["Jasp", "JASPER"], ["chert", "jasper", "rhyolite"]),
    (r"^rainforest jasper", "rhyolite", ["Jasp", "JASPER"], ["rhyolite", "spherulitic"]),
    (r"^manganese jasper", "manganese", ["Mn", "MANGANESE"], ["manganese", "chert", "jasper"]),
    (r"^chrysoprase", "chrysoprase", ["Chry", "CHRYSOPRASE"], ["serpentinite", "ultramafic"]),
    (r"^chert$", "quartz", [], ["chert", "radiolarite", "texas beds"]),
    (r"^hyalite", "opal", ["Op", "OPAL"], []),
    # Feldspars
    (r"^k-feldspar|^orthoclase|^microcline|^albite", "feldspar", ["Fs", "FELDSPAR"], ["granite", "pegmatite", "monzogranite"]),
    (r"^anorthoclase|^alkali feldspar|^sanidine", "feldspar", ["Fs", "FELDSPAR"], ["trachyte", "alkali"]),
    (r"^oligoclase|^andesine|^labradorite|^adularia|^amazonite|^moonstone", "feldspar", ["Fs", "FELDSPAR"], []),
    # Micas
    (r"^biotite$|^muscovite$", "mica", ["Mi", "MICA"], ["granite", "pegmatite", "schist"]),
    (r"^vermiculite", "mica", ["VERMICULITE"], []),
    (r"^phlogopite|^fuchsite|^sericite|^zinnwaldite", "mica", [], []),
    # Zeolites (only confirmed SEQ Main Range / Maleny / Lamington basalt zeolites get basalt host match)
    (r"^(stilbite|chabazite|heulandite|natrolite|thomsonite|laumontite|analcime|apophyllite|prehnite)$", "zeolite", [], ["basalt", "main range", "maleny", "lamington"]),
    (r"^levyne|^scolecite|^phillipsite|^gmelinite|^mordenite|^brewsterite|^harmotome|^clinoptilolite", "zeolite", [], []),
    # Amphiboles & pyroxenes
    (r"^hornblende$|^actinolite$|^tremolite$", "amphibole", [], ["diorite", "amphibolite", "skarn"]),
    (r"^riebeckite|^arfvedsonite", "amphibole", [], ["trachyte"]),
    (r"^nephrite", "amphibole", [], ["serpentinite"]),
    (r"^rhodonite$", "pyroxene", ["Rhn", "RHODONITE"], ["manganese"]),
    (r"^wollastonite$", "pyroxene", ["WOLLASTONITE"], ["skarn", "marble"]),
    (r"^augite$|^diopside$|^hedenbergite$|^aegirine$|^hypersthene$|^enstatite$|^spodumene$", "pyroxene", [], ["gabbro", "skarn"]),
    # Garnets
    (r"^garnet$|^almandine$|^pyrope$|^grossular$|^andradite$|^spessartine$", "garnet", ["Gn", "GARNET", "GARNET - INDUSTRIAL"], ["skarn", "megacryst"]),
    # Tourmalines
    (r"^tourmaline$|^schorl$|^dravite$", "tourmaline", [], ["pegmatite", "greisen"]),
    # Beryls (only confirmed beryl & aquamarine; strictly pegmatite or MINOCC Ber/Aqua)
    (r"^beryl$|^aquamarine$", "beryl", ["Ber", "Aqua", "BERYL", "AQUAMARINE"], ["pegmatite"]),
    # Corundum / Sapphire (only generic Sapphire/Corundum match MINOCC Sapp/Cn; named NQLD/Anakie varieties require direct match)
    (r"^sapphire \(blue\)$|^corundum$", "sapphire", ["Sapp", "Cn", "CORUNDUM", "SAPPHIRE"], ["alkali basalt"]),
    (r"^parti-coloured sapphire|^green and blue-green sapphire|^yellow sapphire|^pink sapphire|^australian sapphire|^fancy sapphire|^lava plains|^corundum \"bombs\"", "sapphire", ["Sapp", "SAPPHIRE"], []),
    (r"^ruby$", "ruby", ["Ruby", "RUBY"], []),
    # Spinel, topaz, zircon, peridot, apatite, fluorite, diamond
    (r"^spinel$|^pleonaste$", "spinel", ["Sp", "SPINEL"], ["megacryst"]),
    (r"^topaz \(colourless\)$|^blue topaz$", "topaz", ["Tpz", "TOPAZ", "TOPAZ - GEM"], ["greisen", "pegmatite"]),
    (r"^australian topaz|^topaz crystals|^topaz \(bar barrum\)", "topaz", ["Tpz", "TOPAZ - GEM"], []),
    (r"^zircon$", "zircon", ["Zir", "Zr", "ZIRCON"], ["heavy mineral"]),
    (r"^peridot$|^olivine$", "peridot", ["Perd", "PERIDOT"], ["olivine basalt"]),
    (r"^apatite$", "apatite", [], ["pegmatite", "skarn"]),
    (r"^fluorite$", "fluorite", ["Fl", "FLUORITE"], ["greisen"]),
    (r"^diamond$", "diamond", ["Dmd", "DIAMOND"], []),
    # Carbonates
    (r"^calcite$|^dolomite$|^magnesite$", "carbonate", ["CALCITE", "MAGNESITE", "Lst", "LIMESTONE", "Marb", "MARBLE", "EARTHY LIME / DOLOMITE (AGRICULTURAL)"], ["limestone", "marble"]),
    (r"^malachite$|^azurite$", "copper", ["Cu", "COPPER"], []),
    (r"^aragonite|^siderite|^ankerite|^smithsonite|^cerussite|^rhodochrosite", "carbonate", [], []),
    # Copper secondaries & turquoise (keep copper MINOCC on primary copper minerals, not every rare secondary)
    (r"^chrysocolla$|^turquoise$|^cuprite$|^bornite$|^chalcocite$|^covellite$", "copper", ["Cu", "COPPER"], []),
    (r"^brochantite|^atacamite|^tenorite|^dioptase|^libethenite|^pseudomalachite", "copper", [], []),
    # Opal (strictly MINOCC Op/OPAL only — NEVER generic SEQ host rocks!)
    (r"opal|yowah nut", "opal", ["Op", "OPAL"], []),
    # Metals & ore minerals
    (r"^gold$|^specimen and nugget gold$", "gold", ["Au", "GOLD"], ["quartz vein", "reef"]),
    (r"^alluvial gold$|^electrum$", "gold", [], []),
    (r"^silver$|^native silver$", "silver", ["Ag", "SILVER"], []),
    (r"^copper$|^native copper$|^chalcopyrite$", "copper", ["Cu", "COPPER"], []),
    (r"^cassiterite$|^tin", "tin", ["Sn", "TIN", "TIN (CASSITERITE)"], ["greisen"]),
    (r"^galena$", "lead", ["Pb", "LEAD"], []),
    (r"^sphalerite$", "zinc", ["Zn", "ZINC"], []),
    (r"^pyrite$", "iron", ["Fe", "IRON"], ["quartz vein"]),
    (r"^arsenopyrite$", "arsenic", ["As", "ARSENIC"], []),
    (r"^stibnite$", "antimony", ["Sb", "ANTIMONY"], []),
    (r"^cinnabar$", "mercury", ["Hg", "MERCURY"], []),
    (r"^molybdenite$", "molybdenum", ["Mo", "MOLYBDENUM"], ["greisen"]),
    (r"^wolframite$|^scheelite$", "tungsten", ["W", "TUNGSTEN"], ["greisen", "skarn"]),
    (r"^bismuth$|^bismuthinite$", "bismuth", ["Bi", "BISMUTH"], []),
    (r"^magnetite$|^hematite$", "iron", ["Fe", "IRON", "Mt", "MAGNETITE", "IRONSTONE"], ["ironstone", "skarn"]),
    (r"^ilmenite$|^rutile$|^leucoxene$", "titanium", ["Ti", "Im", "ILMENITE", "Rut", "RUTILE", "Lcx"], ["heavy mineral"]),
    (r"^chromite$", "chromium", ["CHROMITE"], ["serpentinite", "ultramafic"]),
    (r"^pyrolusite$|^psilomelane$|^manganite$|^braunite$", "manganese", ["Mn", "MANGANESE"], ["manganese"]),
    (r"^platinum", "platinum", ["Pt", "PLATINUM"], []),
    (r"^cobaltite$|^erythrite$|^nickel$|^garnierite$|^pentlandite$", "nickel_cobalt", ["Ni", "NICKEL", "Co", "COBALT"], ["serpentinite", "ultramafic"]),
    (r"^monazite$", "monazite", ["Mz", "MONAZITE"], ["heavy mineral"]),
    (r"^graphite$", "graphite", ["GRAPHITE", "Graphite"], []),
    (r"^barite$", "barite", ["Bar", "BARITE"], []),
    (r"^bauxite$", "bauxite", ["Bx", "BAUXITE"], ["bauxite"]),
    (r"^kaolin", "clay", ["Kao", "KAOLIN / KAOLINITE"], ["kaolin"]),
    # Fossils: only general SEQ-relevant plant/wood fossils get coal-measures/plant match;
    # named western QLD dinosaurs/ammonites/trilobites/Riversleigh get host_rocks=[] so they never clutter SEQ!
    (r"^petrified wood$|^fossil plants \(dicroidium\)", "fossil", [], ["coal measures"]),
    (r"ammonite|belemnite|trilobite|crinoid|brachiopod|bivalve|gastropod|coral|bryozoan|stromatolite|graptolite|echinoid|fish|shark|dinosaur|plesiosaur|ichthyosaur|kronosaurus|pterosaur|diprotodon|megafauna|fossil|petrified|opalised", "fossil_regional", [], []),
    # Meteorites (chance finds, never host-rock predicted)
    (r"meteorite|chondrite|iron|pallasite|tektite", "meteorite", [], []),
    # Geodes, thundereggs, volcanic glass
    (r"^thunderegg|^thunder egg", "thunderegg", ["Theg", "THUNDER EGG"], ["rhyolite", "spherulitic", "ignimbrite"]),
    (r"^perlite", "volcanic", ["Perl", "PERLITE"], ["perlite"]),
]

def slugify(name: str, num: int) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return f"m{num}-{s[:48]}"

def classify_entry(name: str, group: str, status: str):
    if status == "unconfirmed":
        return "unconfirmed", [], []
    nl = name.lower()
    gl = group.lower()
    for pat, mtype, mterms, hrocks in RULES:
        if re.search(pat, nl):
            return mtype, list(mterms), list(hrocks)
    # Group-level safe defaults (no broad host_rocks so non-local minerals stay hidden in region-aware Area Search)
    if "opal" in gl:
        return "opal", ["Op", "OPAL"], []
    if "meteorite" in gl:
        return "meteorite", [], []
    if "fossil" in gl:
        return "fossil_regional", [], []
    if "zeolite" in gl:
        return "zeolite", [], []
    if "quartz" in gl:
        return "quartz", [], []
    if "feldspar" in gl:
        return "feldspar", [], []
    if "mica" in gl:
        return "mica", [], []
    if "garnet" in gl:
        return "garnet", [], []
    if "corundum" in gl:
        return "sapphire", [], []
    if "carbonate" in gl:
        return "carbonate", [], []
    if "copper" in gl:
        return "copper", [], []
    if "metal" in gl:
        return "metal", [], []
    if "geode" in gl or "thunderegg" in gl:
        return "thunderegg", [], []
    return "mineral", [], []

def parse_top50():
    """Return dict mapping entry num -> {rank, band, conf}."""
    mapping = {}
    text = TOP50_PATH.read_text(encoding="utf-8")
    for line in text.splitlines():
        m = re.match(r"^(\d+)\.\s+(.+)$", line.strip())
        if not m:
            continue
        rank = int(m.group(1))
        rest = m.group(2)
        # Extract all #num or #a–b references inside parentheses
        nums = []
        for pm in re.finditer(r"\(([^)]*#\d+[^)]*)\)", rest):
            grp = pm.group(1)
            for tok in re.split(r"[,;]\s*", grp):
                tok = tok.strip().lstrip("#")
                rm = re.match(r"^(\d+)[–-](\d+)$", tok)
                if rm:
                    nums.extend(range(int(rm.group(1)), int(rm.group(2)) + 1))
                elif re.match(r"^\d+$", tok):
                    nums.append(int(tok))
        if not nums:
            continue
        # Extract confidence [LOW]/[MEDIUM]/[HIGH]
        confs = re.findall(r"\[(LOW|MEDIUM|HIGH)\]", rest)
        conf = confs[-1] if confs else "UNRATED"
        # Extract price band: between second comma (after group) and confidence or final locality
        after_paren = rest.split(")", 1)[1].lstrip(", ").strip()
        parts = after_paren.split(", ", 1)
        band_raw = parts[1] if len(parts) > 1 else after_paren
        # Cut at [LOW]/[MEDIUM]/[HIGH] if present, else before locality
        if confs:
            idx = band_raw.rfind(f"[{conf}]")
            band = band_raw[:idx].strip().rstrip(",;")
        else:
            band = band_raw.split(",")[0].strip()
        for n in nums:
            if n not in mapping:
                mapping[n] = {"top50_rank": rank, "value_band": band, "value_conf": conf}
    return mapping

def parse_draft():
    text = DRAFT_PATH.read_text(encoding="utf-8")
    groups = []
    entries = []
    cur_group = None
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("## "):
            h = s[3:].strip()
            if h.lower().startswith("unconfirmed") or h.lower() == "sources":
                cur_group = None
                continue
            cur_group = h
            if cur_group not in groups:
                groups.append(cur_group)
            continue
        if not cur_group:
            continue
        m = re.match(r"^(\d+)\.\s+([^:]+):\s*(.+)$", s)
        if m:
            num = int(m.group(1))
            name = m.group(2).strip()
            rest = m.group(3).strip()
        else:
            m2 = re.match(r"^(\d+)\.\s+([^(]+?)\s*\(([^)]+)\)\s*(.*)$", s)
            if not m2:
                continue
            num = int(m2.group(1))
            name = m2.group(2).strip()
            rest = (m2.group(3).strip() + " " + m2.group(4).strip()).strip()
        # Extract source tags like [QG], [GSQ], [MD], [QM], [NASA], [Drysdale], [local guide]
        tags = re.findall(r"\[([^\]]+)\]", rest)
        loc = re.sub(r"\s*\[[^\]]+\]", "", rest).strip()
        if rest.upper().startswith("UNCONFIRMED"):
            status = "unconfirmed"
        elif num in LOWER_CONF_NUMS:
            status = "lower_confidence"
        else:
            status = "confirmed"
        mtype, mterms, hrocks = classify_entry(name, cur_group, status)
        entries.append({
            "num": num,
            "id": slugify(name, num),
            "name": name,
            "group": cur_group,
            "localities": loc,
            "source_tags": tags,
            "status": status,
            "map_type": mtype,
            "minocc_terms": mterms,
            "host_rocks": hrocks,
        })
    return groups, entries

def main():
    top50 = parse_top50()
    groups, entries = parse_draft()
    for e in entries:
        t = top50.get(e["num"])
        if t:
            e["top50_rank"] = t["top50_rank"]
            e["value_band"] = t["value_band"]
            e["value_conf"] = t["value_conf"]

    confirmed = sum(1 for e in entries if e["status"] == "confirmed")
    lower_conf = sum(1 for e in entries if e["status"] == "lower_confidence")
    unconfirmed = sum(1 for e in entries if e["status"] == "unconfirmed")

    out = {
        "meta": {
            "version": "20261222c",
            "data_as_of": "2026-12-16",
            "total": len(entries),
            "confirmed": confirmed,
            "lower_confidence": lower_conf,
            "unconfirmed": unconfirmed,
            "groups_count": len(groups),
            "sources": {
                "QG": {
                    "name": "Queensland Government fossicking areas",
                    "url": "https://www.qld.gov.au/recreation/activities/areas-facilities/fossicking/fossicking-areas-in-queensland",
                    "licence": "CC BY 4.0",
                    "asof": "2026-12-16"
                },
                "GSQ": {
                    "name": "Geological Survey of Queensland (MINOCC layer 12)",
                    "url": "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/MiningResources/MapServer/12",
                    "licence": "CC BY 4.0",
                    "asof": "2026-12-16 (MINOCC updates to July 2020)"
                },
                "QM": {
                    "name": "Queensland Museum fossils & meteorites",
                    "url": "https://www.museum.qld.gov.au/learn-and-discover/queenslands-ancient-past/fossils-of-queenslands-past",
                    "licence": "Reference attribution (link only)",
                    "asof": "2026-12-16"
                },
                "NASA": {
                    "name": "NASA Meteorite Landings dataset",
                    "url": "https://data.nasa.gov/docs/legacy/meteorite_landings/Meteorite_Landings.csv",
                    "licence": "CC0 / Public Domain",
                    "asof": "2026-12-16"
                },
                "Drysdale": {
                    "name": "Drysdale 1991, Zeolites in the Main Range Volcanics (UQ Geology Papers)",
                    "url": "https://docslib.org/doc/291191/uq-geology-papers-12-ns-3",
                    "licence": "Academic citation (reference only)",
                    "asof": "1991"
                },
                "MD": {
                    "name": "Mindat Queensland locality list (Wayback reference)",
                    "url": "https://web.archive.org/web/20251115130548/https://www.mindat.org/loc-127.html",
                    "licence": "Link-only reference (licence not confirmed for redistribution)",
                    "asof": "2025-11-15"
                },
                "local guide": {
                    "name": "Mary Valley local field guide reference",
                    "url": "",
                    "licence": "Field guide reference",
                    "asof": "2026-12-16"
                }
            },
            "caveat": "Top-50 AUD value bands are dealer asking prices (checked 2026-12-16), NOT sold prices. Selling fossicked material 'in trade or commerce' is restricted under s36 of the Queensland Fossicking Act 1994 (occasional sales excepted). Unconfirmed entries (16) are never used in predictive scoring."
        },
        "groups": groups,
        "entries": entries
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    size_kb = OUT_PATH.stat().st_size / 1024.0
    print(f"Wrote {OUT_PATH} ({size_kb:.1f} KB)")
    print(f"Groups: {len(groups)}, Total: {len(entries)}, Confirmed: {confirmed}, Lower-conf: {lower_conf}, Unconfirmed: {unconfirmed}")
    print(f"Top-50 linked entries: {sum(1 for e in entries if 'top50_rank' in e)}")
    assert len(groups) == 17, f"Expected 17 groups, got {len(groups)}"
    assert len(entries) == 282, f"Expected 282 entries, got {len(entries)}"
    assert confirmed == 261, f"Expected 261 confirmed, got {confirmed}"
    assert lower_conf == 5, f"Expected 5 lower_confidence, got {lower_conf}"
    assert unconfirmed == 16, f"Expected 16 unconfirmed, got {unconfirmed}"
    assert size_kb < 120, f"JSON too large: {size_kb:.1f} KB"

if __name__ == "__main__":
    main()
