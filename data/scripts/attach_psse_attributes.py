"""
Stage 2: attach PSS/E electrical attributes to the NTDC KMZ map layers.

Inputs
  analysis/kmz_psse_match.csv           Stage-1 station match table (audited)
  data/external/ntdc/SP-2025-Normal.raw PSS/E v35 case (measured ratings)
  data/clean/ntdc_substations.geojson   geography (NTDC GIS, permissioned)
  data/clean/ntdc_lines.geojson         geography (NTDC GIS, permissioned)

Outputs
  data/clean/ntdc_substations.geojson   + electrical properties (in place)
  data/clean/ntdc_lines.geojson         + branch ratings (in place)
  web/public/data/…                     synced copies for the Wattlas map
  analysis/kmz_station_attributes.csv   audit: per-station attachment
  analysis/kmz_line_branch_match.csv    audit: per-line branch match

Rules (same contract as Stage 1 — no forced attributions)
  * Only HIGH and MEDIUM confidence station matches get electrical attributes.
    Low/unmatched stations keep their geography and are labeled
    "geographic only — no electrical match".
  * Every attached attribute carries a source label:
      psse_kv          measured: PSS/E bus base kV
      transformer_mva  derived:  sum of in-service transformer RATE1 at the
                                 station's bus pool
      gen_mw           derived:  sum of in-service generator Pmax (PT) at the
                                 pool buses or one step-up transformer behind
  * Station bus POOL = the Stage-1 matched bus + unclaimed sibling buses
    assigned by explicit rules (below). Pools are written to the audit CSV.
  * Lines are matched by ENDPOINT GEOMETRY, not by name: both route ends must
    land within ENDPOINT_KM of a matched station, the two stations must own
    buses at the line's voltage, and the case must contain branches between
    the two pools at that voltage. The PSS/E branch length then CORROBORATES
    the geometric route length; a hard mismatch cancels the attachment.
    Names are used only as a printed cross-check, never to force a match.
  * future-status features never receive attributes (2025 operating case).

Sibling pool assignment (needed because a physical station has several case
buses: 500/220 sides, section buses -1/-2). Stage 1 grouped buses into station
keys; each KMZ point CLAIMED one bus. Unclaimed >=220 kV buses of a group are
assigned to a claimed point by:
  1. exact variant-name match (norm minus trailing digit tokens), unique ->
     that point (LAHORE-N 220 -> the Lahore-North point, not Sheikhupura);
  2. if several, prefer the claimed bus at the SAME kV (M.GARH-2 -> the TPS
     plant point, not the 500 kV station);
  3. if none and the group has exactly ONE claimed point -> that point
     (RAWAT220-1 -> the 500 kV Rawat point);
  4. otherwise left out of every pool (logged).

This is a MAP-layer integration only — the engine (src/, nodes.csv, edges.csv)
is untouched.
"""

from __future__ import annotations

import csv
import json
import math
import re
import shutil
import sys
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "analysis"))
from kmz_psse_match import normalize, station_key  # noqa: E402  (main-guarded)

RAW = REPO / "data/external/ntdc/SP-2025-Normal.raw"
MATCH_CSV = REPO / "analysis/kmz_psse_match.csv"
SUBS_GJ = REPO / "data/clean/ntdc_substations.geojson"
LINES_GJ = REPO / "data/clean/ntdc_lines.geojson"
WEB_DATA = REPO / "web/public/data"
OUT_STN = REPO / "analysis/kmz_station_attributes.csv"
OUT_LINE = REPO / "analysis/kmz_line_branch_match.csv"

CASE_LABEL = "PSS/E SP-2025-Normal (NTDC, measured)"
GEO_ONLY = "geographic only — no electrical match"
ENDPOINT_KM = 8.0          # route end must land this close to a matched station
COSITE_KM = 2.0            # stations this close are one complex (Uch-1/Uch-2)
LEN_TOL_FRAC = 0.35        # PSS/E LEN vs geometric length tolerance
LEN_TOL_KM = 15.0

# Manual line adjudications — cases where the geometric anchor is right but
# the automatic pool pair picks the wrong electrical identity. Keyed by
# kmz_line_id with the expected name asserted (guards against KMZ re-parses
# reordering features). bus pair -> force those branches, with justification.
LINE_MANUAL: dict[int, tuple[str, tuple[int, int], str]] = {
    182: ("500kV D/C CPHGC-Jamshoro", (80, 93),
          "CPHGC = HUB CHINA bus 93 (no KMZ station point of its own, sited "
          "2 km from HUBCO). The case carries a dedicated 80-93 branch "
          "(1300 MVA, 181 km, corroborates the route); the automatic pick "
          "80-90 is HUBCO's own line, a false identity for this feature."),
}

# ---------------------------------------------------------------------------
# PSS/E RAW parsing (v35; section offsets from the END OF … markers)
# ---------------------------------------------------------------------------

def tok(line: str) -> list[str]:
    return re.split(r",(?=(?:[^']*'[^']*')*[^']*$)", line)


def parse_raw():
    lines = RAW.read_text(encoding="latin-1").splitlines()
    marks = {}
    for n, ln in enumerate(lines):
        m = re.match(r"0 / END OF (.+?) DATA", ln)
        if m:
            marks[m.group(1)] = n

    buses = {}
    for ln in lines[23:marks["BUS"]]:
        if ln.startswith("@!") or not ln.strip():
            continue
        p = tok(ln)
        buses[int(p[0])] = dict(name=p[1].strip().strip("'").strip(),
                                kv=float(p[2]))

    gens = []
    for ln in lines[marks["FIXED SHUNT"] + 1:marks["GENERATOR"]]:
        if ln.startswith("@!") or not ln.strip():
            continue
        p = tok(ln)
        gens.append(dict(bus=int(p[0]), stat=int(p[15]), pt=float(p[17])))

    branches = []
    for ln in lines[marks["GENERATOR"] + 1:marks["BRANCH"]]:
        if ln.startswith("@!") or not ln.strip():
            continue
        p = tok(ln)
        branches.append(dict(i=int(p[0]), j=int(p[1]),
                             ckt=p[2].strip().strip("'").strip(),
                             rate1=float(p[7]), stat=int(p[23]),
                             len_km=float(p[25])))

    xfmrs = []
    tl = lines[marks["SYSTEM SWITCHING DEVICE"] + 1:marks["TRANSFORMER"]]
    n = 0
    while n < len(tl):
        ln = tl[n]
        if ln.startswith("@!") or not ln.strip():
            n += 1
            continue
        p = tok(ln)
        i, j, k = int(p[0]), int(p[1]), int(p[2])
        stat = int(p[11])
        w1 = tok(tl[n + 2])                    # winding-1 record
        rate = float(w1[3])                    # RATE1-1 (nameplate set 1)
        xfmrs.append(dict(i=i, j=j, k=k, stat=stat, rate=rate))
        n += 4 if k == 0 else 5

    return buses, gens, branches, xfmrs


# ---------------------------------------------------------------------------

def hav_km(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    x = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(x))


def path_len_km(path):
    return sum(hav_km(path[n][1], path[n][0], path[n + 1][1], path[n + 1][0])
               for n in range(len(path) - 1))


def variant_key(norm: str) -> str:
    toks = norm.split()
    while len(toks) > 1 and toks[-1].isdigit():
        toks.pop()
    return " ".join(toks)


def main() -> None:
    buses, gens, branches, xfmrs = parse_raw()
    match_rows = list(csv.DictReader(MATCH_CSV.open()))
    subs = json.load(SUBS_GJ.open())
    lines_fc = json.load(LINES_GJ.open())

    names = [f["properties"]["name"] for f in subs["features"]]
    assert len(names) == len(set(names)), "substation names must be unique"
    match_by_name = {r["kmz_name"]: r for r in match_rows}
    assert set(names) == set(match_by_name), "match CSV out of sync with GeoJSON"

    # ---- station pools -----------------------------------------------------
    hv = {b: rec for b, rec in buses.items() if rec["kv"] >= 220.0}
    norm_of = {b: normalize(rec["name"]) for b, rec in hv.items()}
    group_of = {b: station_key(norm_of[b]) for b in hv}
    groups = defaultdict(list)
    for b in hv:
        groups[group_of[b]].append(b)

    claimed = {}          # bus -> kmz_name
    for r in match_rows:
        if r["psse_bus"] and r["confidence"] in ("high", "medium"):
            claimed[int(r["psse_bus"])] = r["kmz_name"]

    pool = {r["kmz_name"]: [] for r in match_rows}
    for b, owner in claimed.items():
        pool[owner].append(b)
    unpooled = []
    for grp, members in groups.items():
        cl = [b for b in members if b in claimed]
        uncl = [b for b in members if b not in claimed]
        if not cl:
            continue
        for u in uncl:
            cands = [c for c in cl if variant_key(norm_of[u]) == variant_key(norm_of[c])]
            if len(cands) > 1:
                same_kv = [c for c in cands if hv[c]["kv"] == hv[u]["kv"]]
                cands = same_kv if len(same_kv) == 1 else []
            if not cands and len(cl) == 1:
                cands = cl
            if len(cands) == 1:
                pool[claimed[cands[0]]].append(u)
            else:
                unpooled.append(u)

    # ---- per-pool electrical attributes ------------------------------------
    xfmr_at = defaultdict(list)
    for t in xfmrs:
        for b in {t["i"], t["j"]} | ({t["k"]} if t["k"] else set()):
            xfmr_at[b].append(t)
    gens_at = defaultdict(list)
    for g in gens:
        gens_at[g["bus"]].append(g)

    def station_attrs(pool_buses: list[int]):
        """(xfmr_mva_in_service, n, xfmr_mva_installed, gen_mw_in_service, n,
        gen_mw_installed) over the pool. Installed = regardless of STAT, so an
        idle plant (KAPCO, Neelum Jhelum) still shows its nameplate."""
        pset = set(pool_buses)
        seen, xmva, xn, xmva_inst = set(), 0.0, 0, 0.0
        gen_lv_buses = set()
        for b in pool_buses:
            for t in xfmr_at[b]:
                key = id(t)
                if key in seen:
                    continue
                seen.add(key)
                if t["rate"] > 0:
                    xmva_inst += t["rate"]
                    if t["stat"] == 1:
                        xmva += t["rate"]
                        xn += 1
                for w in {t["i"], t["j"]} | ({t["k"]} if t["k"] else set()):
                    if w not in pset and w in buses and buses[w]["kv"] < 220.0:
                        gen_lv_buses.add(w)
        gmw, gn, gmw_inst = 0.0, 0, 0.0
        for b in pset | gen_lv_buses:
            for g in gens_at.get(b, []):
                if 0 < g["pt"] < 9000:
                    gmw_inst += g["pt"]
                    if g["stat"] == 1:
                        gmw += g["pt"]
                        gn += 1
        return (round(xmva, 1), xn, round(xmva_inst, 1),
                round(gmw, 1), gn, round(gmw_inst, 1))

    # ---- substation GeoJSON ------------------------------------------------
    stn_csv = []
    n_attached = 0
    for f in subs["features"]:
        p = f["properties"]
        r = match_by_name[p["name"]]
        # drop any previous run's keys so re-runs stay clean
        for k in list(p):
            if k.startswith(("psse_", "transformer_mva", "gen_mw", "elec_")) \
                    or k in ("match_confidence", "match_method"):
                del p[k]
        conf = r["confidence"]
        if r["psse_bus"] and conf in ("high", "medium"):
            bus_no = int(r["psse_bus"])
            pb = sorted(pool[p["name"]])
            xmva, xn, xmva_inst, gmw, gn, gmw_inst = station_attrs(pb)
            p["elec_status"] = f"matched ({conf} confidence)"
            p["match_confidence"] = conf
            p["match_method"] = r["match_method"]
            p["psse_bus"] = bus_no
            p["psse_bus_name"] = r["psse_name"]
            p["psse_kv"] = float(r["psse_voltage"])
            p["psse_kv_source"] = f"measured: {CASE_LABEL} bus base kV"
            p["psse_station_buses"] = ";".join(map(str, pb))
            if xmva_inst > 0:
                p["transformer_mva"] = xmva
                p["transformer_mva_installed"] = xmva_inst
                p["transformer_mva_source"] = (
                    f"derived: sum of in-service ({xn}) transformer RATE1 at "
                    f"station buses [{','.join(map(str, pb))}] — {CASE_LABEL}")
            if gmw_inst > 0:
                p["gen_mw"] = gmw
                p["gen_mw_installed"] = gmw_inst
                p["gen_mw_source"] = (
                    f"derived: sum of in-service ({gn}) generator Pmax "
                    f"at/behind station buses; installed incl. idle units — "
                    f"{CASE_LABEL}")
            n_attached += 1
            stn_csv.append(dict(
                kmz_name=p["name"], confidence=conf, psse_bus=bus_no,
                psse_bus_name=r["psse_name"], psse_kv=r["psse_voltage"],
                bus_pool=";".join(map(str, pb)),
                transformer_mva=xmva if xmva_inst else "",
                transformer_mva_installed=xmva_inst if xmva_inst else "",
                n_xfmr=xn,
                gen_mw=gmw if gmw_inst else "",
                gen_mw_installed=gmw_inst if gmw_inst else "", n_gen=gn,
                elec_status=p["elec_status"], note=r["note"]))
        else:
            p["elec_status"] = GEO_ONLY
            p["match_confidence"] = conf
            if r["note"]:
                p["match_note"] = r["note"]
            stn_csv.append(dict(
                kmz_name=p["name"], confidence=conf, psse_bus="",
                psse_bus_name="", psse_kv="", bus_pool="",
                transformer_mva="", transformer_mva_installed="", n_xfmr=0,
                gen_mw="", gen_mw_installed="", n_gen=0,
                elec_status=GEO_ONLY, note=r["note"]))

    # ---- line matching ------------------------------------------------------
    # matched station points with their pools, for endpoint lookup
    stn_pts = []
    for f in subs["features"]:
        p = f["properties"]
        if "psse_bus" in p:
            lon, lat = f["geometry"]["coordinates"][:2]
            stn_pts.append(dict(name=p["name"], lat=lat, lon=lon,
                                pool=pool[p["name"]]))

    br_between = defaultdict(list)
    for br in branches:
        br_between[frozenset((br["i"], br["j"]))].append(br)

    def stations_near(lat, lon):
        """All matched stations within ENDPOINT_KM, nearest first — co-sited
        complexes (Guddu, M.Garh, Thar) put several stations at one route end
        and the single-nearest choice picks the wrong pool."""
        cand = sorted(((hav_km(lat, lon, s["lat"], s["lon"]), s)
                       for s in stn_pts), key=lambda t: t[0])
        near = [(d, s) for d, s in cand if d <= ENDPOINT_KM]
        return near, cand[0][0] if cand else 1e9

    def route_ends(geom):
        if geom["type"] == "LineString":
            pts = geom["coordinates"]
            return pts[0], pts[-1]
        # MultiLineString: pick the two path-endpoints farthest apart
        ends = []
        for path in geom["coordinates"]:
            ends.append(path[0])
            ends.append(path[-1])
        best = (ends[0], ends[1])
        bd = -1.0
        for a in ends:
            for b in ends:
                d = hav_km(a[1], a[0], b[1], b[0])
                if d > bd:
                    best, bd = (a, b), d
        return best

    line_csv = []
    n_line_attached = 0
    for idx, f in enumerate(lines_fc["features"]):
        p = f["properties"]
        for k in list(p):
            if k.startswith(("psse_", "rate_", "elec_")) or k in (
                    "n_circuits", "circuits_in_service", "match_note"):
                del p[k]
        p["kmz_line_id"] = idx
        geom = f["geometry"]
        paths = ([geom["coordinates"]] if geom["type"] == "LineString"
                 else geom["coordinates"])
        # MultiLineStrings are either parallel circuits (corridor ~= longest
        # path) or sequential segments of one route (corridor ~= sum of
        # paths); accept a case-length corroboration on EITHER basis
        geo_max = round(max(path_len_km(pth) for pth in paths), 1)
        geo_sum = round(sum(path_len_km(pth) for pth in paths), 1)
        geo_km = geo_max
        kv = p["voltage_kv"]

        rec = dict(kmz_line_id=idx, kmz_name=p["name"], voltage_kv=kv,
                   status=p["status"], geo_len_km=geo_km,
                   end_a="", end_a_km="", end_b="", end_b_km="",
                   psse_i="", psse_j="", circuits="", rate1_mva_per_ckt="",
                   rate_mva_total_in_service="", psse_len_km="",
                   result="", name_check="", note="")
        line_csv.append(rec)

        def geo_only(reason):
            p["elec_status"] = GEO_ONLY
            p["match_note"] = reason
            rec["result"] = "geometry-only"
            rec["note"] = reason

        if p["status"] == "future":
            geo_only("future route — not in 2025 operating case")
            continue
        if kv not in (220, 500):
            geo_only(f"no {kv}kV network in 2025 case (structural)")
            continue

        (a, b) = route_ends(geom)
        near_a, min_a = stations_near(a[1], a[0])
        near_b, min_b = stations_near(b[1], b[0])
        if not near_a or not near_b:
            rec.update(end_a=near_a[0][1]["name"] if near_a else "",
                       end_a_km=round(min_a, 1),
                       end_b=near_b[0][1]["name"] if near_b else "",
                       end_b_km=round(min_b, 1))
            geo_only(f"route end(s) not at a matched station "
                     f"(nearest {min_a:.1f} km / {min_b:.1f} km)")
            continue

        # manual adjudication first (rare; justified in LINE_MANUAL)
        manual = LINE_MANUAL.get(idx)
        if manual:
            exp_name, (mi, mj), why = manual
            assert p["name"] == exp_name, (
                f"LINE_MANUAL id {idx}: feature is {p['name']!r}, expected "
                f"{exp_name!r} — KMZ layer changed, re-audit the table")
            found = br_between.get(frozenset((mi, mj)), [])
            assert found, f"LINE_MANUAL id {idx}: no case branch {mi}-{mj}"
            lens = [br["len_km"] for br in found if br["len_km"] > 0]
            psse_len = round(sum(lens) / len(lens), 1) if lens else 0.0
            hit = dict(found=found, names_a=buses[mi]["name"], da=None,
                       names_b=buses[mj]["name"], db=None,
                       side_a={mi}, side_b={mj},
                       psse_len=psse_len, has_len=bool(lens),
                       method=f"manual: {why}")
            rec.update(end_a=hit["names_a"], end_b=hit["names_b"],
                       note=f"manual adjudication: {why[:80]}")
        else:
            # try all station pairs (nearest combinations first): a pair
            # QUALIFIES if both pools own kv-level buses, the case has a
            # branch between them, and the case length (when given)
            # corroborates the route. Once a pair qualifies, other qualifying
            # pairs whose stations are CO-SITED with it (<= COSITE_KM, e.g.
            # Uch-1/Uch-2) are unioned in: one corridor, several plant buses.
            hit = None
            fail_note = None
            for da, sa in near_a:
                for db, sb in near_b:
                    if sa["name"] == sb["name"]:
                        fail_note = fail_note or ("both route ends resolve "
                                                  "to the same station")
                        continue
                    pa = [x for x in sa["pool"] if buses[x]["kv"] == float(kv)]
                    pb = [x for x in sb["pool"] if buses[x]["kv"] == float(kv)]
                    if not pa or not pb:
                        fail_note = fail_note or (
                            f"resolved stations have no {kv}kV bus in pool "
                            f"({sa['name']} / {sb['name']})")
                        continue
                    found = []
                    for x in pa:
                        for y in pb:
                            found.extend(br_between.get(frozenset((x, y)), []))
                    if not found:
                        fail_note = fail_note or (
                            f"no case branch between {sa['name']} and "
                            f"{sb['name']} pools at {kv}kV "
                            f"(multi-segment route?)")
                        continue
                    lens = [br["len_km"] for br in found if br["len_km"] > 0]
                    psse_len = (round(sum(lens) / len(lens), 1)
                                if lens else 0.0)
                    if lens:
                        # a short drawn fragment cannot corroborate a much
                        # longer branch — refuse rather than guess identity
                        if geo_max < 10.0 and geo_max < 0.3 * psse_len:
                            fail_note = (
                                f"route fragment ({geo_max} km) too short to "
                                f"corroborate case branch ({psse_len} km) — "
                                "refusing attachment")
                            continue
                        ok = any(abs(psse_len - g) <= max(LEN_TOL_FRAC * g,
                                                          LEN_TOL_KM)
                                 for g in (geo_max, geo_sum))
                        if not ok:
                            fail_note = (
                                f"length mismatch: route {geo_max} km (paths "
                                f"sum {geo_sum}) vs case branch {psse_len} "
                                f"km — refusing attachment")
                            continue
                    hit = dict(found=list(found), sa=sa, da=da, sb=sb, db=db,
                               side_a=set(pa), side_b=set(pb),
                               psse_len=psse_len, has_len=bool(lens),
                               names_a=sa["name"], names_b=sb["name"],
                               method="endpoint-geometry")
                    break
                if hit:
                    break

            if hit:
                # union co-sited qualifying pairs (same corridor, extra buses)
                seen_br = {(br["i"], br["j"], br["ckt"]) for br in hit["found"]}
                for da2, sa2 in near_a:
                    for db2, sb2 in near_b:
                        if (sa2["name"], sb2["name"]) == (hit["sa"]["name"],
                                                          hit["sb"]["name"]):
                            continue
                        if sa2["name"] == sb2["name"]:
                            continue
                        if hav_km(sa2["lat"], sa2["lon"], hit["sa"]["lat"],
                                  hit["sa"]["lon"]) > COSITE_KM:
                            continue
                        if hav_km(sb2["lat"], sb2["lon"], hit["sb"]["lat"],
                                  hit["sb"]["lon"]) > COSITE_KM:
                            continue
                        pa = [x for x in sa2["pool"]
                              if buses[x]["kv"] == float(kv)]
                        pb = [x for x in sb2["pool"]
                              if buses[x]["kv"] == float(kv)]
                        extra = []
                        for x in pa:
                            for y in pb:
                                extra.extend(
                                    br_between.get(frozenset((x, y)), []))
                        new = [br for br in extra
                               if (br["i"], br["j"], br["ckt"]) not in seen_br]
                        if not new:
                            continue
                        lens = [br["len_km"] for br in new if br["len_km"] > 0]
                        pl = round(sum(lens) / len(lens), 1) if lens else 0.0
                        if lens and not any(
                                abs(pl - g) <= max(LEN_TOL_FRAC * g,
                                                   LEN_TOL_KM)
                                for g in (geo_max, geo_sum)):
                            continue
                        hit["found"].extend(new)
                        seen_br |= {(br["i"], br["j"], br["ckt"])
                                    for br in new}
                        hit["side_a"] |= set(pa)
                        hit["side_b"] |= set(pb)
                        if sa2["name"] != hit["sa"]["name"]:
                            hit["names_a"] += f" + {sa2['name']}"
                        if sb2["name"] != hit["sb"]["name"]:
                            hit["names_b"] += f" + {sb2['name']}"

            if not hit:
                rec.update(end_a=near_a[0][1]["name"],
                           end_a_km=round(near_a[0][0], 1),
                           end_b=near_b[0][1]["name"],
                           end_b_km=round(near_b[0][0], 1))
                geo_only(fail_note or "no qualifying station pair")
                continue
            rec.update(end_a=hit["names_a"], end_a_km=round(hit["da"], 1),
                       end_b=hit["names_b"], end_b_km=round(hit["db"], 1))

        found = hit["found"]
        psse_len, has_len = hit["psse_len"], hit["has_len"]
        in_svc = [br for br in found if br["stat"] == 1]
        rates = sorted({br["rate1"] for br in found})
        total = round(sum(br["rate1"] for br in in_svc), 1)
        ends = {x for br in found for x in (br["i"], br["j"])}
        a_used = sorted(ends & hit["side_a"])
        b_used = sorted(ends & hit["side_b"])
        p["elec_status"] = ("matched" if in_svc else
                            "matched (all circuits out of service in case)")
        p["psse_from_bus"] = ";".join(map(str, a_used))
        p["psse_from_name"] = " / ".join(buses[x]["name"] for x in a_used)
        p["psse_to_bus"] = ";".join(map(str, b_used))
        p["psse_to_name"] = " / ".join(buses[x]["name"] for x in b_used)
        p["n_circuits"] = len(found)
        p["circuits_in_service"] = len(in_svc)
        p["rate1_mva_per_ckt"] = ";".join(f"{r:g}" for r in rates)
        p["rate_mva_total_in_service"] = total
        p["match_method"] = hit["method"]
        p["rate_source"] = (f"measured: {CASE_LABEL} branch RATE1"
                            + (f"; length corroborated ({geo_km} vs "
                               f"{psse_len} km)" if has_len else
                               "; case has no branch length to corroborate"))
        n_line_attached += 1
        rec.update(psse_i=";".join(map(str, a_used)),
                   psse_j=";".join(map(str, b_used)),
                   circuits=";".join(br["ckt"] for br in found),
                   rate1_mva_per_ckt=";".join(f"{r:g}" for r in rates),
                   rate_mva_total_in_service=total, psse_len_km=psse_len,
                   result="attached",
                   note=rec["note"] or ("length corroborated" if has_len
                                        else "no case length"))

    # ---- audit: do line-name tokens corroborate resolved endpoints? --------
    # Names were never used for matching, so this is an independent check.
    # Abbreviations (NKLP, JSO, SKP…) make token misses common — this column
    # is a review aid, not a verdict.
    STOP = {"220", "500", "765", "KV", "LINE", "CKT", "CCT", "AND", "NEW",
            "DOUBLE", "CIRCUIT", "THE", "OLD", "FROM", "OUT"}

    def name_toks(s):
        return {t for t in re.split(r"[^A-Za-z0-9]+", s.upper())
                if len(t) > 2 and t not in STOP}

    for rec in line_csv:
        if rec["result"] != "attached":
            continue
        nt = name_toks(rec["kmz_name"])
        if not nt:
            rec["name_check"] = "n/a (unnamed route)"
            continue
        ha = bool(nt & name_toks(rec["end_a"]))
        hb = bool(nt & name_toks(rec["end_b"]))
        rec["name_check"] = ("both endpoints in name" if ha and hb else
                             "one endpoint in name" if ha or hb else
                             "no token overlap — eyeball (abbreviations?)")

    # ---- outputs ------------------------------------------------------------
    SUBS_GJ.write_text(json.dumps(subs, ensure_ascii=False))
    LINES_GJ.write_text(json.dumps(lines_fc, ensure_ascii=False))
    shutil.copy(SUBS_GJ, WEB_DATA / SUBS_GJ.name)
    shutil.copy(LINES_GJ, WEB_DATA / LINES_GJ.name)

    with OUT_STN.open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(stn_csv[0].keys()))
        w.writeheader()
        w.writerows(stn_csv)
    with OUT_LINE.open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(line_csv[0].keys()))
        w.writeheader()
        w.writerows(line_csv)

    # ---- report -------------------------------------------------------------
    print(f"stations: {n_attached}/{len(subs['features'])} carry electrical "
          f"attributes; {len(subs['features']) - n_attached} geographic only")
    if unpooled:
        print(f"  unpooled sibling buses (excluded from every pool): "
              + ", ".join(f"{b}:{hv[b]['name']}" for b in sorted(unpooled)))
    from collections import Counter
    res = Counter((r["status"], r["result"]) for r in line_csv)
    print(f"lines: {n_line_attached}/{len(line_csv)} attached")
    for (st, resu), n in sorted(res.items()):
        print(f"  {st:9s} {resu:14s} {n}")
    print(f"\nwrote {OUT_STN.name}, {OUT_LINE.name}; GeoJSONs updated in "
          f"data/clean/ and synced to web/public/data/")


if __name__ == "__main__":
    main()
