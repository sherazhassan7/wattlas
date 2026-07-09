"""
Extract inter-provincial transmission cut-set capacities from the NTDC PSS/E case.

Source: data/external/ntdc/SP-2025-Normal.raw
        "KE LTP-PEAK LOAD SUMMER 2025 WITH-NTDC INTEGRATED", PSS/E v35.4.
        Real NTDC operational planning case, used with permission.

Method:
  1. Map every bus to a province:
       - DISCO-area buses (areas 1-10, 20): province of the DISCO service territory.
       - NTDC backbone buses (area 15): name-based keyword mapping, verified by
         connectivity (e.g. SHKPR500 connects only to Guddu/Dadu -> Shikarpur, Sindh,
         NOT Sheikhupura, Punjab).
       - Remaining buses: propagate through transformers (same substation).
       - Buses that cannot be confidently placed are listed as unresolved, never
         silently assigned.
  2. Cut-set = in-service AC branches (STAT=1) whose endpoints are in different
     provinces. Sum RATE1 (MVA). Out-of-service branches (planned/disconnected
     elements, e.g. NOWSHERA-500) are excluded and reported separately.
  3. Matiari-Lahore HVDC (2x1,600 MW, bus 86 Sindh -> bus 29 Punjab) added as a
     separate Sindh<->Punjab entry (MW, not MVA).
  4. Sensitivity: corridor totals recomputed under alternative assignments for
     every flagged-ambiguous bus.

Outputs (analysis/):
  psse_bus_province.csv      - full mapping with method + confidence
  psse_unresolved_buses.csv  - buses not confidently placed (with neighbours)
  psse_cutset_branches.csv   - every cross-province branch, auditable
  psse_corridor_capacity.csv - central estimate + sensitivity range per corridor

This script only READS the PSS/E case. It does not modify nodes.csv, edges.csv,
or the engine.
"""

import re
import sys
from collections import defaultdict
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parents[1]
RAW = REPO / "data/external/ntdc/SP-2025-Normal.raw"
OUT = REPO / "analysis"

# ── DISCO area -> province ────────────────────────────────────────────────────
# DISCO service territories align with provinces at this granularity.
# IESCO covers ICT + north Punjab; mapped to Punjab (see flags below).
AREA_PROV = {
    1: "KPK",          # PESCO
    2: "Punjab",       # IESCO (ICT + Rawalpindi/Attock/Jhelum/Chakwal)
    3: "Punjab",       # GEPCO
    4: "Punjab",       # LESCO
    5: "Punjab",       # FESCO
    6: "Punjab",       # MEPCO
    7: "Sindh",        # HESCO
    8: "Balochistan",  # QESCO
    9: "Sindh",        # SEPCO
    10: "KPK",         # TESCO
    20: "Sindh",       # K-Electric (Karachi)
}
AREA_NAME = {1: "PESCO", 2: "IESCO", 3: "GEPCO", 4: "LESCO", 5: "FESCO",
             6: "MEPCO", 7: "HESCO", 8: "QESCO", 9: "SEPCO", 10: "TESCO",
             15: "NTDC", 20: "K-ELECTRIC"}

# ── Name keyword -> province for NTDC (area 15) buses ────────────────────────
# Checked against known plant/substation locations. Order does not matter;
# multiple matches to different provinces would be flagged as a conflict.
NAME_RULES: list[tuple[str, str]] = [
    # KPK
    ("PESHAWAR", "KPK"), ("SHAIBG", "KPK"), ("CHAKDARA", "KPK"),
    ("DI KHAN", "KPK"), ("DOMAIL", "KPK"), ("BANNU", "KPK"),
    ("HARIPUR", "KPK"), ("MANSEHRA", "KPK"), ("ALLAI", "KPK"),
    ("MARDAN", "KPK"), ("NOWSHE", "KPK"), ("TARBELA", "KPK"),
    ("SUKI", "KPK"), ("S.MUHAMDI", "KPK"), ("SWAT", "KPK"),
    ("WARSAK", "KPK"), ("DASU", "KPK"), ("BESHAM", "KPK"),
    # Punjab
    ("RAWAT", "Punjab"), ("NOKHAR", "Punjab"), ("LAHORE", "Punjab"),
    ("LHR", "Punjab"), ("MULTAN", "Punjab"), ("BROTHA", "Punjab"),
    ("BALOKI", "Punjab"), ("SAHIWAL", "Punjab"), ("YOUSAF", "Punjab"),
    ("YOSAF", "Punjab"), ("GATTI", "Punjab"), ("FBD", "Punjab"),
    ("HB.SHAH", "Punjab"), ("BHIKKI", "Punjab"), ("M.GARH", "Punjab"),
    ("D.G.KHAN", "Punjab"), ("R.Y.KHAN", "Punjab"), ("R-Y-KHAN", "Punjab"),
    ("DAUDKHEL", "Punjab"), ("C-1/C-2", "Punjab"), ("C-3/C-4", "Punjab"),
    ("BURHAN", "Punjab"), ("ISPR", "Punjab"), ("ISLAMABD", "Punjab"),
    ("BAHRIA", "Punjab"), ("SIALKT", "Punjab"), ("GAKHAR", "Punjab"),
    ("GUJRAT", "Punjab"), ("K.S.K", "Punjab"), ("ATLAS", "Punjab"),
    ("BUNDRD", "Punjab"), ("WAPDATWN", "Punjab"), ("GHAZI-RD", "Punjab"),
    ("K.L.PAT", "Punjab"), ("SHALIMAR", "Punjab"), ("RAVI", "Punjab"),
    ("SRFRAZNG", "Punjab"), ("OKARA", "Punjab"), ("LUDEWALA", "Punjab"),
    ("BANDALAN", "Punjab"), ("LALIAN", "Punjab"), ("SUMNDIRD", "Punjab"),
    ("NISHATABD", "Punjab"), ("TT.SINGH", "Punjab"), ("JRN", "Punjab"),
    ("PTPL", "Punjab"), ("VEHARI", "Punjab"), ("KASSOWAL", "Punjab"),
    ("PIRNGHAB", "Punjab"), ("PARCO", "Punjab"), ("AES-", "Punjab"),
    ("KAPCO", "Punjab"), ("ROUSCH", "Punjab"), ("BWP", "Punjab"),
    ("CHISTIAN", "Punjab"), ("SUHANRA", "Punjab"), ("NGPS", "Punjab"),
    # Sindh
    ("GUDDU", "Sindh"), ("DADU", "Sindh"), ("MORO", "Sindh"),
    ("JAMSHORO", "Sindh"), ("THAR", "Sindh"), ("MATIARI", "Sindh"),
    ("PRT QSM", "Sindh"), ("QASIM", "Sindh"), ("SECL", "Sindh"),
    ("THAL NOVA", "Sindh"), ("NKI", "Sindh"), ("K2/K3", "Sindh"),
    ("KKI", "Sindh"), ("LUCKY", "Sindh"), ("ROHRI", "Sindh"),
    ("HALA", "Sindh"), ("TM.KH", "Sindh"), ("JHIMPIR", "Sindh"),
    ("DHARKI", "Sindh"), ("ENGRO", "Sindh"), ("FOUNDATION", "Sindh"),
    ("SHKPR", "Sindh"),   # Shikarpur: connects only to Guddu(123km)/Dadu(195km)
    ("HYDERABAD", "Sindh"),
    # Balochistan
    ("UCH-", "Balochistan"), ("JAMALI", "Balochistan"), ("SIBBI", "Balochistan"),
    ("LORALAI", "Balochistan"), ("QUETTA", "Balochistan"),
    ("KHUZDAR", "Balochistan"), ("HUB", "Balochistan"),
    # AJK/GB
    ("MANGLA", "AJK/GB"), ("N-JEHLUM", "AJK/GB"), ("NEELUM", "AJK/GB"),
    ("KAROT", "AJK/GB"),  # on Punjab/AJK border; engine coordinate rule -> AJK/GB
]
# Exact-name rule needed because "TEL" as substring is unsafe
EXACT_NAMES = {"TEL": "Sindh"}   # Thar Energy Ltd, Tharparkar

# Per-bus overrides where the PSS/E area tag contradicts the bus's physical
# location (verified by connectivity: line lengths + neighbour names).
# Never guessed — each has a stated reason.
OVERRIDES: dict[int, tuple[str, str]] = {
    1:      ("Sindh", "CRYPTO 220: 3.5km (out-of-service) line to DADU 220 - sited at Dadu"),
    2:      ("Balochistan", "CRYPTO MINNI: transformer directly off HUBCO KARACH 500kV (Hub)"),
    101:    ("Sindh", "unnamed gen bus, transformer to bus 1 (CRYPTO 220, Dadu)"),
    102:    ("Sindh", "CRYPTO 2: 4km line to SHKPR220 (Shikarpur); area tag PESCO is wrong"),
    2400:   ("AJK/GB", "MANGLA-132: Mangla 132kV side, zone 63 MANGLA; area tag IESCO"),
    8088:   ("Sindh", "DAHARKI: Daharki, Ghotki district Sindh; area tag MEPCO is wrong"),
    13453:  ("KPK", "T-1: unit transformer bus at S.NURANG (Sarai Naurang, KPK); area tag FESCO"),
    14571:  ("AJK/GB", "HATTIAN T1: transformer bus at Hattian Bala, AJK"),
    8258:   ("Sindh", "KAMBER = Qambar, Qambar-Shahdadkot district Sindh; 30km from Larkana"),
    9605:   ("Balochistan", "DHADAR = Dhadar, Kachhi district Balochistan; 27km from Sibi"),
    3138:   ("Punjab", "CITY HOUSING: 4.5-7km between two Gujranwala-area buses"),
    4045:   ("Punjab", "AZI: 5km from Kala Shah Kaku (Lahore); area tag is a default"),
    995031: ("Punjab", "D-JNGR GNDL: 11km from Gondal (Gujrat district)"),
    1457:   ("AJK/GB", "HATTIAN = Hattian Bala, AJK (PESCO-served)"),
    2176:   ("AJK/GB", "BAGH = Bagh, AJK (IESCO-served)"),
    2523:   ("AJK/GB", "KHUI RATTA = Khuiratta, Kotli AJK"),
    2524:   ("AJK/GB", "FATEHPUR 33: 12km from Khuiratta, Kotli AJK side"),
    15500:  ("Balochistan", "VINDER = Winder, Lasbela Balochistan (K-Electric-served)"),
    20905:  ("Balochistan", "LIEDA = Lasbela Industrial Estate, Hub Balochistan"),
    20910:  ("Balochistan", "SIDDIQ SONS: industrial connection at Hub, Balochistan"),
    20957:  ("Balochistan", "ATOCK CEMENT: Attock Cement plant, Hub Balochistan"),
    20959:  ("Balochistan", "DG CEMENT: DG Khan Cement Hub plant, Balochistan"),
}

# Buses whose assignment is genuinely ambiguous. Central assignment applied;
# alternative used in sensitivity analysis.
FLAGGED_BUSES: dict[int, tuple[str, str, str]] = {
    # bus -> (central, alternative, reason)
    211: ("AJK/GB", "Punjab", "KAROT switchyard on Punjab/AJK border; engine coordinate rule says AJK/GB"),
    90:  ("Balochistan", "Sindh", "HUBCO at Hub, Balochistan, on Karachi boundary"),
    93:  ("Balochistan", "Sindh", "HUB CHINA at Hub, Balochistan, on Karachi boundary"),
    22:  ("Punjab", "ICT", "RAWAT-N 500kV: Rawat lies inside ICT boundary; user convention Punjab"),
    220: ("Punjab", "ICT", "RAWAT220-1: same as RAWAT-N"),
    215: ("Punjab", "ICT", "ISPR 220kV: Islamabad area"),
    216: ("Punjab", "ICT", "ISLAMABD UNI 220kV: Islamabad"),
    219: ("Punjab", "ICT", "BAHRIA TOWN 220kV: Rawalpindi/ICT edge"),
    18230: ("Sindh", "Balochistan", "TAPAL 132: 8.8km from Hub Chowki; Karachi vs Hub side unclear"),
}


def tok(line: str) -> list[str]:
    return re.split(r",(?=(?:[^']*'[^']*')*[^']*$)", line)


def parse_case():
    lines = RAW.read_text(encoding="latin-1").splitlines()
    marks = {}
    for n, ln in enumerate(lines):
        m = re.match(r"0 / END OF (.+?) DATA", ln)
        if m:
            marks[m.group(1)] = n
    bus_rows, br_rows, tr_rows = [], [], []

    for ln in lines[23:marks["BUS"]]:
        if ln.startswith("@!") or not ln.strip():
            continue
        p = tok(ln)
        bus_rows.append(dict(
            bus=int(p[0]), name=p[1].strip().strip("'").strip(),
            kv=float(p[2]), ide=int(p[3]), area=int(p[4]), zone=int(p[5]),
        ))

    for ln in lines[marks["GENERATOR"] + 1:marks["BRANCH"]]:
        if ln.startswith("@!") or not ln.strip():
            continue
        p = tok(ln)
        br_rows.append(dict(
            i=int(p[0]), j=int(p[1]), ckt=p[2].strip().strip("'").strip(),
            rate1=float(p[7]), stat=int(p[23]), len_km=float(p[25]),
        ))

    # transformers: 4 lines per 2-winding record (K=0), 5 lines if 3-winding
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
        tr_rows.append(dict(i=i, j=j, k=k, stat=stat))
        n += 4 if k == 0 else 5

    return pd.DataFrame(bus_rows), pd.DataFrame(br_rows), pd.DataFrame(tr_rows)


def assign_provinces(buses: pd.DataFrame, transformers: pd.DataFrame):
    prov, method = {}, {}

    for r in buses.itertuples():
        nm = r.name.upper()
        if r.bus in OVERRIDES:
            prov[r.bus], method[r.bus] = OVERRIDES[r.bus][0], "override-audited"
            continue
        if r.bus in FLAGGED_BUSES:
            prov[r.bus], method[r.bus] = FLAGGED_BUSES[r.bus][0], "flagged-central"
            continue
        if r.area in (15, 20):
            if nm in EXACT_NAMES:
                prov[r.bus], method[r.bus] = EXACT_NAMES[nm], "name-exact"
            else:
                # ordered first-match; multi-province matches noted for audit
                matches = [(kw, pv) for kw, pv in NAME_RULES if kw in nm]
                provinces_hit = {pv for _, pv in matches}
                if matches:
                    prov[r.bus] = matches[0][1]
                    method[r.bus] = ("name-keyword" if len(provinces_hit) == 1
                                     else f"name-multimatch:{sorted(provinces_hit)}")
                elif r.area == 20:
                    prov[r.bus], method[r.bus] = "Sindh", "area-KE"
        elif r.area in AREA_PROV:
            prov[r.bus], method[r.bus] = AREA_PROV[r.area], f"area-{AREA_NAME[r.area]}"

    # propagate through transformers (same substation) until fixpoint
    tr = transformers[["i", "j", "k"]]
    pairs = []
    for r in tr.itertuples():
        pairs.append((r.i, r.j))
        if r.k:
            pairs += [(r.i, r.k), (r.j, r.k)]
    changed = True
    while changed:
        changed = False
        for a, b in pairs:
            if a in prov and b not in prov:
                prov[b], method[b] = prov[a], "xfmr-propagated"
                changed = True
            elif b in prov and a not in prov:
                prov[a], method[a] = prov[b], "xfmr-propagated"
                changed = True
    return prov, method


def cutset(branches, buses_ix, prov, alt_assign=None, include_oos=False):
    """Return list of cross-province branches under an assignment.
    alt_assign: {bus: province} overrides for sensitivity variants."""
    rows = []
    for r in branches.itertuples():
        if r.stat != 1 and not include_oos:
            continue
        pa = (alt_assign or {}).get(r.i, prov.get(r.i))
        pb = (alt_assign or {}).get(r.j, prov.get(r.j))
        if pa is None or pb is None or pa == pb:
            continue
        a, b = sorted([pa, pb])
        kv = max(buses_ix.loc[r.i, "kv"], buses_ix.loc[r.j, "kv"])
        rows.append(dict(
            corridor=f"{a}<->{b}",
            tier="backbone" if kv >= 220 else "distribution",
            bus_i=r.i, name_i=buses_ix.loc[r.i, "name"], kv_i=buses_ix.loc[r.i, "kv"],
            prov_i=pa,
            bus_j=r.j, name_j=buses_ix.loc[r.j, "name"], kv_j=buses_ix.loc[r.j, "kv"],
            prov_j=pb,
            ckt=r.ckt, rate1_mva=r.rate1, len_km=r.len_km,
            in_service=int(r.stat == 1),
        ))
    return pd.DataFrame(rows)


def main():
    buses, branches, transformers = parse_case()
    buses_ix = buses.set_index("bus")
    prov, method = assign_provinces(buses, transformers)

    # ---- outputs 1: mapping + unresolved --------------------------------
    map_rows, unresolved = [], []
    br_nbrs = defaultdict(list)
    for r in branches.itertuples():
        br_nbrs[r.i].append((r.j, r.stat))
        br_nbrs[r.j].append((r.i, r.stat))
    for r in buses.itertuples():
        note = ""
        if r.bus in OVERRIDES:
            note = OVERRIDES[r.bus][1]
        elif r.bus in FLAGGED_BUSES:
            note = f"AMBIGUOUS (alt={FLAGGED_BUSES[r.bus][1]}): {FLAGGED_BUSES[r.bus][2]}"
        rec = dict(bus=r.bus, name=r.name, kv=r.kv, ide=r.ide,
                   area=AREA_NAME.get(r.area, r.area),
                   province=prov.get(r.bus, ""),
                   method=method.get(r.bus, "UNRESOLVED"),
                   note=note)
        map_rows.append(rec)
        if r.bus not in prov and r.ide != 4:
            nbrs = "; ".join(
                f"{n}:{buses_ix.loc[n,'name'].strip()}({prov.get(n,'?')})"
                for n, s in br_nbrs[r.bus][:6])
            unresolved.append(dict(**{k: rec[k] for k in
                                      ("bus", "name", "kv", "area")},
                                   neighbours=nbrs))
    pd.DataFrame(map_rows).to_csv(OUT / "psse_bus_province.csv", index=False)
    pd.DataFrame(unresolved).to_csv(OUT / "psse_unresolved_buses.csv", index=False)

    # ---- consistency: no transformer should cross provinces -------------
    bad_xfmr = [(r.i, r.j, buses_ix.loc[r.i, "name"], buses_ix.loc[r.j, "name"])
                for r in transformers.itertuples()
                if prov.get(r.i) and prov.get(r.j) and prov[r.i] != prov[r.j]]

    # ---- output 2: cut-set incl. out-of-service, tiered ------------------
    cs = cutset(branches, buses_ix, prov, include_oos=True)
    cs.to_csv(OUT / "psse_cutset_branches.csv", index=False)
    in_svc = cs[cs.in_service == 1]

    def corridor_table(df):
        return df.groupby(["corridor", "tier"]).agg(
            n_circuits=("rate1_mva", "size"),
            total_mva=("rate1_mva", "sum"),
            unrated=("rate1_mva", lambda s: int((s == 0).sum())),
        )

    central = corridor_table(in_svc)
    oos_tbl = corridor_table(cs[cs.in_service == 0])

    # ---- output 3: sensitivity (flip each flagged bus, one at a time) ---
    variants = {}
    for b, (c_p, alt_p, _) in FLAGGED_BUSES.items():
        v = cutset(branches, buses_ix, prov, alt_assign={b: alt_p})
        key = f"{buses_ix.loc[b,'name'].strip()}({b})->{alt_p}"
        variants[key] = v.groupby("corridor")["rate1_mva"].sum()
    # combined flips for buses that move together
    for combo, ids in {
        "HUB-both->Sindh": [90, 93],
        "RAWAT-cluster->ICT": [22, 220, 215, 216, 219],
    }.items():
        v = cutset(branches, buses_ix, prov,
                   alt_assign={b: FLAGGED_BUSES[b][1] for b in ids})
        variants[combo] = v.groupby("corridor")["rate1_mva"].sum()

    base_tot = in_svc.groupby("corridor")["rate1_mva"].sum()
    all_corr = set(base_tot.index)
    for v in variants.values():
        all_corr |= set(v.index)
    sens_rows = []
    for c in sorted(all_corr):
        base = base_tot.get(c, 0.0)
        vals = [v.get(c, 0.0) for v in variants.values()]
        oos_mva = cs[(cs.corridor == c) & (cs.in_service == 0)]["rate1_mva"].sum()
        sens_rows.append(dict(
            corridor=c,
            in_service_mva=base,
            n_circuits=int(in_svc[in_svc.corridor == c].shape[0]),
            min_mva=min([base] + vals),
            max_mva=max([base] + vals),
            out_of_service_mva=oos_mva,
            installed_mva=base + oos_mva,
            drivers="; ".join(k for k, v in variants.items()
                              if abs(v.get(c, 0.0) - base) > 1),
        ))
    sens = pd.DataFrame(sens_rows)
    # HVDC: Matiari (bus 86, Sindh) -> LHR CS (bus 29, Punjab), 2 x 1,600 MW
    sens.loc[len(sens)] = dict(
        corridor="Punjab<->Sindh (HVDC, MW)", in_service_mva=3200.0, n_circuits=2,
        min_mva=3200.0, max_mva=3200.0, out_of_service_mva=0.0,
        installed_mva=3200.0,
        drivers="Matiari-Lahore ±660kV bipoles; MW setpoint, not MVA")
    sens.to_csv(OUT / "psse_corridor_capacity.csv", index=False)

    # ---- report ----------------------------------------------------------
    print(f"buses={len(buses)}  mapped={len(prov)}  unresolved(in-svc)={len(unresolved)}")
    print(f"cross-province transformers (should be 0): {len(bad_xfmr)}")
    for x in bad_xfmr:
        print(f"   xfmr {x[0]}({x[2].strip()}) <-> {x[1]}({x[3].strip()})")
    conflicts = {b: m for b, m in method.items()
                 if m.startswith(("CONFLICT", "name-multimatch"))}
    print(f"name-rule multi-matches (resolved by rule order): {len(conflicts)}")
    for b, m in conflicts.items():
        print(f"   bus {b} {buses_ix.loc[b,'name']}: {m}")
    for u in unresolved:
        print(f"   UNRESOLVED bus {u['bus']} {u['name']} {u['kv']}kV "
              f"area={u['area']}  nbrs: {u['neighbours']}")
    print("\n=== IN-SERVICE CUT-SETS by tier ===")
    print(central.to_string())
    print("\n=== OUT-OF-SERVICE cross-province branches (in case, switched out) ===")
    print(oos_tbl.to_string() if len(oos_tbl) else "  none")
    print("\n=== CORRIDOR SUMMARY + SENSITIVITY ===")
    with pd.option_context("display.width", 250):
        print(sens.to_string(index=False))
    print("\n=== CUT-SET BRANCH DETAIL (in-service, backbone tier) ===")
    with pd.option_context("display.width", 250):
        d = in_svc[in_svc.tier == "backbone"]
        print(d.sort_values(["corridor", "kv_i"], ascending=[True, False])
               .drop(columns=["tier", "in_service"]).to_string(index=False))
    print("\n=== CUT-SET BRANCH DETAIL (in-service, distribution tier) ===")
    with pd.option_context("display.width", 250):
        d = in_svc[in_svc.tier == "distribution"]
        print(d.sort_values(["corridor", "kv_i"], ascending=[True, False])
               .drop(columns=["tier", "in_service"]).to_string(index=False))
    print("\n=== OUT-OF-SERVICE branch detail ===")
    with pd.option_context("display.width", 250):
        d = cs[cs.in_service == 0]
        print(d.sort_values(["corridor", "kv_i"], ascending=[True, False])
               .drop(columns=["tier", "in_service"]).to_string(index=False))


if __name__ == "__main__":
    main()
