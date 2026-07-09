"""
Match NTDC KMZ substations (geography) to PSS/E case buses (electrical model).

Inputs
  data/clean/ntdc_substations.geojson   128 named grid stations, NTDC GIS (permissioned)
  analysis/psse_bus_province.csv        5,251 buses from SP-2025-Normal.raw with
                                        name / kv / area / province (audited earlier)

Output
  analysis/kmz_psse_match.csv           one row per KMZ substation

Method (accuracy over recall — no forced matches)
  1. Candidates are restricted to PSS/E buses of the SAME voltage class as the
     KMZ station (500 <-> 500, 220 <-> 220). 765 kV KMZ stations have no
     candidates: the 2025 case contains no 765 kV buses (structural unmatched).
  2. Both name sets are normalized: voltage tokens, boilerplate ("G/S",
     "GRID STATION", "(…)" parenthetical qualifiers), punctuation stripped;
     letter/digit boundaries split (UCH1 == UCH-1); trailing roman numerals
     mapped to digits (JHAMPIR-I == JHIMPIR-1); trailing city qualifiers
     (FAISALABAD / SARGODHA / HYDERABAD) dropped; then a curated abbreviation
     table (below, each entry justified) expands PSS/E's 12-char truncations.
     Aliases are applied in ONE pass, longest key first, so an expansion is
     never re-expanded.
  3. exact tier: normalized equality -> score 100, method "exact-normalized".
  4. fuzzy tier: blended rapidfuzz score (token_sort + token_set + WRatio).
     token_set alone is NOT trusted: it scores subset names 100
     ("NGPS MULTAN" vs "MULTAN"), which is exactly how silent mismatches happen.
  5. A match is only auto-accepted when the best candidate CLEARS the runner-up
     (from a different station) by a margin; otherwise it drops to low.
  6. Status rules: the case is a 2025 OPERATING snapshot, so
       - status=future  KMZ sites never auto-match (fuzzy hits are noise by
         construction); only a justified MANUAL entry could place one.
       - status=ongoing KMZ sites need exact/manual or fuzzy >= ACCEPT+margin;
         weaker hits are rejected to unmatched, with the candidate recorded.
  7. Cross-check: province of the KMZ point (rule-based province_label(), ~85-90%
     accurate near borders) vs the audited PSS/E bus province. Disagreement
     demotes confidence UNLESS the bus is in PROVINCE_MISFIRES — a per-station
     whitelist (each entry justified) of known border errors of the rule-based
     labeler. Never silently flips a match.
  8. MANUAL adjudications: matches fuzzy logic cannot safely decide
     (plant-vs-station pairs like Guddu, one-letter distinctions like
     NOWSHEHRA/NOWSHERA-220). Every entry carries its justification and shows
     up in the CSV as method "manual" — auditable, not silent.
  9. Guard: no PSS/E bus may be claimed by two KMZ points; violations are
     printed loudly and both rows demoted to low.

Confidence tiers written to the CSV
  high      exact-normalized or strong fuzzy (>=90) with margin, province OK
            (or a whitelisted labeler misfire); manual entries so labeled
  medium    fuzzy 75-90 with margin and province OK, or exact with an
            unexplained province conflict, or manual entries so labeled
  low       ambiguous margin / weak score — NEEDS HUMAN REVIEW; Stage 2 will
            NOT attach attributes from low rows
  unmatched no candidate (incl. structural: 765 kV, future/ongoing sites not
            in the 2025 case)

psse_station_buses column: all >=220 kV buses whose name reduces to the same
station key (unit numbers / NEW / N / S suffixes stripped). Heuristic and
informational only — for genuinely distinct North/South stations (e.g. the
three Lahore 500 kV stations) it overgroups; the match itself is per-bus.
"""

from __future__ import annotations

import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path

from rapidfuzz import fuzz

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))
from regional_balance import province_label  # noqa: E402  rule-based, ~85-90%

SUBS_GJ = REPO / "data/clean/ntdc_substations.geojson"
BUS_CSV = REPO / "analysis/psse_bus_province.csv"
OUT_CSV = REPO / "analysis/kmz_psse_match.csv"

# ---------------------------------------------------------------------------
# Normalization
# ---------------------------------------------------------------------------

_PARENS = re.compile(r"\([^)]*\)")
_BOILER = re.compile(
    r"grid station|proposed site|tentative|\bg/?s\b|\bnpp\b|\bhpp\b|\bpp\b"
    r"|\bsez\b",
    re.IGNORECASE,
)
_PUNCT = re.compile(r"[.,/()\-_&]+")
_LETNUM = re.compile(r"(?<=[A-Z])(?=\d)|(?<=\d)(?=[A-Z])")  # UCH1 -> UCH 1
_VOLT = re.compile(r"\b(?:220|500|765|132)\s*K?V?\b")
_ROMAN = {" III": " 3", " II": " 2", " I": " 1"}
_CITY_SUFFIX = ("FAISALABAD", "SARGODHA", "HYDERABAD")  # trailing qualifiers

# PSS/E 12-char truncations & spelling variants -> canonical long form.
# Applied to BOTH sides, single pass, longest key first. Each entry is
# justified so the table itself is an audit document.
ALIASES: dict[str, str] = {
    # -- straight truncations of city/site names (PSS/E 12-char limit)
    "M GARH":        "MUZAFFARGARH",    # M.GARH / M.GARH-N = Muzaffargarh
    "MUZAFFAR GARH": "MUZAFFARGARH",    # KMZ spacing
    "R Y KHAN":      "RAHIM YAR KHAN",  # R.Y.KHAN / R-Y-KHAN
    "D G KHAN":      "DERA GHAZI KHAN", # D.G.KHAN (Punjab). Distinct from DI Khan!
    "DI KHAN":       "DERA ISMAIL KHAN",# DI KHAN (KPK) — keep separate from D.G.Khan
    "G BROTHA":      "GHAZI BAROTHA",   # G.BROTHA hydel
    "FBD":           "FAISALABAD",      # FBD WEST = Faisalabad West
    "SHKPR":         "SHIKARPUR",       # SHKPR500 / SHKPR220
    "BWP N":         "BAHAWALPUR",      # BWP-N 220KV — only Bahawalpur HV bus
    "K L PAT":       "NEW KOT LAKHPAT", # K.L.PAT; NTDC station "New Kot Lakhpat"
    "K S K":         "KALA SHAH KAKU",  # K.S.K.
    "SHAIBG N":      "SHAHI BAGH",      # SHAIBG-N, Peshawar Shahi Bagh
    "DAUDKHEL":      "DAUD KHAIL",      # spelling variant
    "DOMAIL BANNU":  "BANNU",           # NTDC 220kV Bannu station sited at Domail
    "JRN W RD":      "JARANWALA ROAD",  # JRN W.RD, Faisalabad
    "SUMNDIRD":      "SAMUNDRI ROAD",   # Faisalabad
    "TM KH RD":      "T M K ROAD",      # Tando Muhammad Khan Road, Hyderabad
    "HALA RD":       "HALA ROAD",       # Hyderabad
    "TT SINGH":      "TOBA TEK SINGH",  # TT.SINGH
    "T T SINGH":     "TOBA TEK SINGH",  # KMZ writes T.T.SINGH
    "SRFRAZNG":      "SARFRAZ NAGAR",
    "WAPDATWN":      "WAPDA TOWN",
    "NISHATABD":     "NISHATABAD",
    "L SUHANRA":     "LALSUHANRA",      # L.SUHANRA220
    "BUNDRD":        "BUND ROAD",       # BUNDRD-1, Lahore
    "GHAZI RD":      "GHAZI ROAD",      # Lahore (distinct from Ghazi Barotha)
    "SHALIMAR":      "SHALAMAR",        # case spelling; KMZ spells SHALAMAR
    "SHALAMAR NEW":  "SHALAMAR",        # KMZ "Shalamar New" = the same (only)
                                        # Shalamar station, NTDC's renaming
    "YOSAFWALA":     "YOUSAFWALA",      # 220kV spelling in case
    "YOUSAF WALA":   "YOUSAFWALA",      # KMZ spacing
    "SIALKT":        "SIALKOT",
    "GAKHAR":        "GAKKHAR",
    "CHISTIAN":      "CHISHTIAN",
    "JHIMPIR":       "JHAMPIR",         # case spells JHIMPIR, KMZ JHAMPIR
    "ALLAI KWAR":    "ALLAI KHWAR",     # KMZ spelling (Allai Khwar hydel)
    "ALLAI":         "ALLAI KHWAR",     # ALLAI220 in case (one-pass: no cascade)
    "AES LALP":      "AES LALPIR",
    "AES PKGN":      "AES PAK GEN",
    "N JEHLUM":      "NEELUM JHELUM",
    "NEELUM JHELUM": "NEELUM JHELUM",
    "PRT QSM CFPP":  "PORT QASIM",      # coal plant at Port Qasim
    "LUCKY CFFP":    "LUCKY",           # CFFP = case's typo of CFPP
    "SAHIWAL CFPP":  "SAHIWAL COAL POWER PLANT",
    "HB SHAH CCPP":  "HAVELI BAHADUR SHAH",
    "ENGRO THAR":    "ENGRO",           # Thar Block-2 Engro plant; KMZ "Engro (…)"
    "ISLAMABD UNI":  "ISBD UNIVERSITY", # Islamabad University
    "MANSEHRA NEW":  "MANSEHRA",        # only Mansehra 220 bus in case
    "HARIPUR NEW":   "HARIPUR",         # only Haripur 220 bus
    "ROHRI NW":      "ROHRI",           # Rohri New — the 220kV Rohri station
    "DHARKI TMP":    "DAHARKI",         # only Daharki 220 bus (TMP = case tag)
    "BANDALAN":      "BANDALA",         # spelling variant
    "LHR":           "LAHORE",
    "KAPCO":         "KAPCO",
    "FOUNDATION P":  "FOUNDATION POWER",
    "DM JAMALI":     "DM JAMALI",
    "SHEIKH M PESHAWAR": "PESHAWAR",    # 500kV Peshawar station = Sheikh Muhammadi
}
_ALIAS_RE = re.compile(
    "|".join(rf"(?<![A-Z0-9]){re.escape(k)}(?![A-Z0-9])"
             for k in sorted(ALIASES, key=len, reverse=True)))


def normalize(name: str) -> str:
    s = name.upper()
    s = _PARENS.sub(" ", s)          # (Proposed Site), (SAHIWAL), (Thar Coal …)
    s = _BOILER.sub(" ", s)
    s = _PUNCT.sub(" ", s)
    s = _LETNUM.sub(" ", s)          # UCH1 -> UCH 1, RAWAT220 -> RAWAT 220
    s = _VOLT.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip()
    for rom, dig in _ROMAN.items():  # trailing roman unit numbers only
        if s.endswith(rom):
            s = s[: -len(rom)] + dig
            break
    s = _ALIAS_RE.sub(lambda m: ALIASES[m.group(0)], s)
    toks = s.split()
    if len(toks) >= 2 and toks[-1] in _CITY_SUFFIX:
        toks = toks[:-1]             # "NISHATABAD FAISALABAD" -> "NISHATABAD"
    return " ".join(toks)


def station_key(norm: str) -> str:
    """Group unit/section buses for the informational sibling column.
    Heuristic: strips trailing digits / NEW / N / S (overgroups true
    North/South stations — documented above)."""
    toks = norm.split()
    while len(toks) > 1 and (toks[-1].isdigit() or toks[-1] in ("NEW", "N", "S")):
        toks.pop()
    return " ".join(toks)


# ---------------------------------------------------------------------------
# Manual adjudications — cases fuzzy matching CANNOT safely decide.
# kmz_name -> (bus, confidence, justification). bus=None => leave unmatched.
# ---------------------------------------------------------------------------
MANUAL: dict[str, tuple[int | None, str, str]] = {
    "220kV Nowshehra": (151, "high",
        "Two case buses differ by one letter: 151 NOWSHEHRA (old 220kV station) "
        "vs 111 NOWSHERA-220 (220kV side of new 500kV Nowshera, sibling of bus "
        "11). KMZ marks this point 'existing' 220kV -> the old station, 151."),
    "500kV Nowshera": (11, "high",
        "KMZ 'ongoing' 500kV Nowshera = bus 11 NOWSHERA-500 (in-model by 2025); "
        "its 220kV side is bus 111 NOWSHERA-220."),
    "500kV HVDC Converter Station Nowshera": (None, "unmatched",
        "CASA-1000 Nowshera converter station — not in the 2025 normal case. "
        "Distinct asset from the AC 500kV Nowshera station (bus 11); a fuzzy "
        "hit on bus 11 would be a false identity."),
    "500KV RAWAT": (22, "high",
        "22 RAWAT-N is the only 500kV Rawat bus ('-N' is a section tag here); "
        "220kV RAWAT220-1 groups under the same station. KMZ point sits in the "
        "ICT/Punjab border pocket, so the province cross-check is inconclusive "
        "by construction."),
    "500KV GUDDU NEW": (60, "medium",
        "Guddu has two 500kV entities: bus 60 GUDDU (network switching station, "
        "'Guddu New' commissioned 2017) and bus 63 GUDDU-CCPP (747MW plant bus). "
        "KMZ 'GUDDU NEW' = the network station -> 60. Site-identity reasoning, "
        "names alone don't distinguish -> medium."),
    "500KV GUDDU/TPS GUDDU": (63, "medium",
        "KMZ point at the TPS Guddu plant. Plant-side 500kV bus is 63 "
        "GUDDU-CCPP. Site-identity reasoning -> medium."),
    "500KV JAMSHORO/TPS JAMSHORO": (None, "unmatched",
        "Only one Jamshoro 500kV bus in the case (80, matched to the KMZ 500KV "
        "JAMSHORO point). TPS switchyard is not separately modeled at 500kV; "
        "leaving unmatched rather than duplicating bus 80 on two map points."),
    "220KV GENCO-II GUDDU": (600, "medium",
        "GENCO-II is Guddu old thermal; its 220kV switchyard is the Guddu 220 "
        "station = bus 600 GUDDU 220. Site-identity reasoning -> medium."),
    "220kV TPS Muzaffargarh": (530, "medium",
        "TPS Muzaffargarh (GENCO-I) plant has two 220kV bus sections in the "
        "case: 530 M.GARH-1 and 528 M.GARH-2. Attaching the plant point to "
        "530; 528 listed as sibling. Distinct from 531 M.GARH-N (New)."),
    "220KV MUZAFFAR GARH NEW": (531, "medium",
        "531 M.GARH-N = Muzaffargarh NEW 220kV station, distinct from the TPS "
        "plant buses 530/528. '-N' read as New (not North) at this site."),
    "220KV NGPS MULTAN": (520, "medium",
        "NGPS Multan (GENCO-III New Multan power station) is sited at Piran "
        "Ghaib -> bus 520 PIRNGHAB. Name-independent site identification; the "
        "plain MULTAN 220 buses (500/501) are the MEPCO station at the 500kV "
        "site. Flag for review — confirm against DISCO/NGC reference."),
    "220KV QUETTA INDUSTRIAL": (970, "medium",
        "Only NTDC 220kV Quetta-area bus in the case (970 QUETTA, Balochistan). "
        "NTDC's Quetta 220kV station serves the industrial area (Sheikh Manda), "
        "but the name is not exact -> medium, review welcome."),
    "HVDC LAHORE CONVERTER STATION": (29, "high",
        "29 LHR CS 500 = Lahore Converter Station of the Matiari-Lahore HVDC "
        "(counterpart 86 MATIARI CS). CS expansion is unambiguous here."),
    "500KV LAHORE (SHEIKHUPURA)": (30, "high",
        "Original NTDC 500kV Lahore station (at Sheikhupura) = bus 30 LAHORE. "
        "28 LAHORE-N / 32 LAHORE-S are the distinct North/South stations, "
        "matched to their own KMZ points."),
    "500KV LAHORE SOUTH (LHR-NEW)": (32, "high",
        "32 LAHORE-S 500 = Lahore South; KMZ labels it LHR-NEW."),
    "500kV Lahore North Grid Station": (28, "high",
        "28 LAHORE-N 500 = Lahore North (ongoing in KMZ, in-model by 2025)."),
    "500KV HUBCO": (90, "high",
        "90 HUBCO KARACH = Hub Power (HUBCO) 500kV. 93 HUB CHINA is the "
        "separate CPHGC coal plant, absent from the KMZ layer."),
    "220kV G/S Dhabeji (SEZ)": (20803, "medium",
        "20803 DHABEJI 220 exists only in the K-Electric area of the case; "
        "KMZ marks the NTDC SEZ station ongoing. Same site, model ownership "
        "differs -> medium."),
    "220kV Punjab University (Proposed Site)": (None, "unmatched",
        "Future site in LAHORE. The fuzzy engine's best hit is 216 ISLAMABD "
        "UNI — a different, existing station in Islamabad already matched to "
        "the KMZ ISBD UNIVERSITY point. No Punjab University bus in the case."),
}

# ---------------------------------------------------------------------------
# Known border misfires of the rule-based province_label() — the audited case
# province is trusted; the whitelist prevents a spurious demotion. Per-bus,
# each with the reason the labeler misses.
# ---------------------------------------------------------------------------
PROVINCE_MISFIRES: dict[int, str] = {
    640: "Uch (Dera Murad Jamali) is east-Balochistan; labeler's lon>=67.5 "
         "band assigns Sindh",
    641: "same as 640 (Uch-2)",
    642: "DM Jamali is east-Balochistan; labeler assigns Sindh",
    650: "Sibbi is Balochistan; labeler's mid-south band assigns Sindh",
    660: "Loralai is Balochistan; labeler's lat>30/lon<70 band assigns KPK",
    126: "Dera Ismail Khan is KPK (trans-Indus); labeler assigns Punjab",
    215: "ISPR (Rawat area) sits in the ICT/Punjab border pocket; case files "
         "it under Punjab",
    216: "Islamabad University station: ICT pocket vs case Punjab filing",
    135: "Haripur is KPK just outside the labeler's ICT box",
}

FUZZY_ACCEPT = 90     # >= : high (given margin + province OK)
FUZZY_MEDIUM = 75     # >= : medium (given margin + province OK)
FUZZY_FLOOR = 60      # below: unmatched
MARGIN = 8            # best must clear runner-up (different station) by this


def blended(a: str, b: str) -> float:
    return (0.4 * fuzz.token_sort_ratio(a, b)
            + 0.3 * fuzz.token_set_ratio(a, b)
            + 0.3 * fuzz.WRatio(a, b))


def main() -> None:
    feats = json.load(SUBS_GJ.open())["features"]
    buses = [r for r in csv.DictReader(BUS_CSV.open())
             if float(r["kv"]) >= 220.0]
    for b in buses:
        b["kv_f"] = float(b["kv"])
        b["norm"] = normalize(b["name"])
        b["station"] = station_key(b["norm"])
    by_bus = {int(b["bus"]): b for b in buses}

    station_buses: dict[str, list[dict]] = {}
    for b in buses:
        station_buses.setdefault(b["station"], []).append(b)

    rows = []
    for f in sorted(feats, key=lambda f: (f["properties"]["status"],
                                          -(f["properties"]["voltage_kv"] or 0),
                                          f["properties"]["name"])):
        p = f["properties"]
        lon, lat = f["geometry"]["coordinates"][:2]
        kmz_prov = province_label(lat, lon)
        norm = normalize(p["name"])
        kv = p["voltage_kv"]
        status = p["status"]

        row = dict(kmz_name=p["name"], kmz_voltage_kv=kv, kmz_status=status,
                   kmz_lon=lon, kmz_lat=lat, kmz_province_est=kmz_prov,
                   psse_bus="", psse_name="", psse_voltage="", psse_area="",
                   psse_province="", psse_station_buses="",
                   match_score="", match_method="", confidence="unmatched",
                   note="")
        rows.append(row)

        def attach(bus_rec: dict, score, method, conf, note=""):
            sibs = sorted(station_buses.get(bus_rec["station"], []),
                          key=lambda x: int(x["bus"]))
            row.update(
                psse_bus=int(bus_rec["bus"]), psse_name=bus_rec["name"],
                psse_voltage=bus_rec["kv_f"], psse_area=bus_rec["area"],
                psse_province=bus_rec["province"],
                psse_station_buses=";".join(
                    f"{x['bus']}:{x['name']}({x['kv_f']:.0f})" for x in sibs),
                match_score=round(float(score), 1), match_method=method,
                confidence=conf, note=note)

        # --- manual adjudications first (auditable table above)
        if p["name"] in MANUAL:
            bus_no, conf, why = MANUAL[p["name"]]
            if bus_no is None:
                row.update(match_method="manual", confidence="unmatched",
                           note=why)
            else:
                attach(by_bus[bus_no], 100, "manual", conf, why)
                if by_bus[bus_no]["province"] != kmz_prov:
                    row["note"] += (f" [province note: KMZ~{kmz_prov} vs case "
                                    f"{by_bus[bus_no]['province']}]")
            continue

        # --- structural: no candidates at this voltage class
        cands = [b for b in buses if b["kv_f"] == float(kv or 0)]
        if not cands:
            row.update(match_method="none",
                       note=f"no {kv}kV buses in 2025 case (structural)")
            continue

        # --- future sites never auto-match a 2025 operating case
        if status == "future":
            scored = max(((blended(norm, b["norm"]), b) for b in cands),
                         key=lambda t: t[0])
            row.update(match_method="status-rule",
                       note="future site — not in 2025 operating case; best "
                            f"fuzzy candidate {scored[1]['bus']}:"
                            f"{scored[1]['name']} ({scored[0]:.0f}) rejected "
                            "as a different station")
            continue

        # --- exact tier
        exact = [b for b in cands if b["norm"] == norm and norm]
        if len(exact) == 1:
            b = exact[0]
            prov_ok = b["province"] == kmz_prov
            wl = PROVINCE_MISFIRES.get(int(b["bus"]))
            if prov_ok:
                attach(b, 100, "exact-normalized", "high")
            elif wl:
                attach(b, 100, "exact-normalized", "high",
                       f"province: KMZ~{kmz_prov} vs case {b['province']} — "
                       f"known labeler misfire: {wl}")
            else:
                attach(b, 100, "exact-normalized", "medium",
                       f"province check: KMZ~{kmz_prov} vs case "
                       f"{b['province']} (labeler ~85-90% near borders)")
            continue
        if len(exact) > 1:
            b = exact[0]
            attach(b, 100, "exact-ambiguous", "low",
                   "multiple case buses normalize to same name: "
                   + "; ".join(f"{x['bus']}:{x['name']}" for x in exact))
            continue

        # --- fuzzy tier
        scored = sorted(((blended(norm, b["norm"]), b) for b in cands),
                        key=lambda t: -t[0])
        best_s, best = scored[0]
        runner = next(((s, b) for s, b in scored[1:]
                       if b["station"] != best["station"]), (0.0, None))
        margin = best_s - runner[0]

        if best_s < FUZZY_FLOOR:
            row.update(match_method="fuzzy", match_score=round(best_s, 1),
                       note=f"best candidate {best['bus']}:{best['name']} "
                            f"scored {best_s:.0f} — below floor")
            continue

        # ongoing sites: only a strong, unambiguous fuzzy hit is credible
        if status == "ongoing" and not (best_s >= FUZZY_ACCEPT
                                        and margin >= MARGIN):
            row.update(match_method="status-rule", match_score=round(best_s, 1),
                       note="ongoing site — weak/ambiguous fuzzy hit "
                            f"{best['bus']}:{best['name']} ({best_s:.0f}) "
                            "rejected; not credible for a 2025 case")
            continue

        prov_ok = best["province"] == kmz_prov
        wl = PROVINCE_MISFIRES.get(int(best["bus"]))
        if best_s >= FUZZY_ACCEPT and margin >= MARGIN:
            conf = "high" if (prov_ok or wl) else "medium"
        elif best_s >= FUZZY_MEDIUM and margin >= MARGIN:
            conf = "medium" if (prov_ok or wl) else "low"
        else:
            conf = "low"
        note = ""
        if not prov_ok:
            note = (f"province: KMZ~{kmz_prov} vs case {best['province']}"
                    + (f" — known labeler misfire: {wl}" if wl else ""))
        if margin < MARGIN:
            note += (f"{'; ' if note else ''}ambiguous: runner-up "
                     f"{runner[1]['bus']}:{runner[1]['name']} at "
                     f"{runner[0]:.0f} (margin {margin:.0f})")
        attach(best, best_s, "fuzzy", conf, note)

    # --- duplicate-target guard: one bus must not serve two KMZ points
    claimed = Counter(r["psse_bus"] for r in rows if r["psse_bus"] != "")
    for bus_no, n in claimed.items():
        if n > 1:
            print(f"!! DUPLICATE TARGET bus {bus_no} claimed {n}x — demoting")
            for r in rows:
                if r["psse_bus"] == bus_no:
                    r["confidence"] = "low"
                    r["note"] += "; DUPLICATE TARGET — needs human review"

    with OUT_CSV.open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    # ---------------- summary ----------------
    conf_c = Counter(r["confidence"] for r in rows)
    print(f"KMZ substations: {len(rows)}  ->  {OUT_CSV}")
    for c in ("high", "medium", "low", "unmatched"):
        print(f"  {c:9s} {conf_c.get(c, 0)}")
    print("\nby status:")
    for st in ("existing", "ongoing", "future"):
        sub = [r for r in rows if r["kmz_status"] == st]
        cc = Counter(r["confidence"] for r in sub)
        print(f"  {st:9s} n={len(sub):3d}  " +
              "  ".join(f"{c}={cc.get(c, 0)}" for c in
                        ("high", "medium", "low", "unmatched")))

    matched_ids = {r["psse_bus"] for r in rows if r["psse_bus"] != ""}
    matched_stations = {by_bus[i]["station"] for i in matched_ids}
    left = [b for b in buses if int(b["bus"]) not in matched_ids]
    ke = [b for b in left if b["area"] == "K-ELECTRIC"]
    sib = [b for b in left if b["area"] != "K-ELECTRIC"
           and b["station"] in matched_stations]
    rest = [b for b in left if b["area"] != "K-ELECTRIC"
            and b["station"] not in matched_stations]
    print(f"\nPSS/E >=220kV buses: {len(buses)}  matched directly: "
          f"{len(matched_ids)}")
    print(f"  unmatched K-Electric internal: {len(ke)} (KMZ has no KE detail)")
    print(f"  unmatched but sibling bus of a matched station: {len(sib)}")
    print(f"  unmatched NTDC-side, no KMZ counterpart: {len(rest)}")
    for b in sorted(rest, key=lambda x: (-x["kv_f"], x["name"])):
        print(f"     {b['bus']:>6} {b['name']:<14} {b['kv_f']:.0f} "
              f"{b['province']}")


if __name__ == "__main__":
    main()
