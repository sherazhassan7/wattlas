"""
DISCO-resolution balance — ADDITIVE companion to the province engine.

Runs the FY25 evening-peak (23:00) energy balance at DISCO resolution
alongside src/regional_balance.py, which stays untouched and remains the
authority for provinces/corridors. This module:

  1. DEMAND  — measured MTLF DISCO peaks (data/interim/
     disco_demand_measured.csv), shaped by the per-DISCO 24h profiles
     (disco_hourly_shape.csv, h23_norm = 1.0 for every DISCO because the
     national reference shape peaks at 23:00 — so the 23:00 anchor IS the
     DISCO peak), then scaled by ONE national coincidence factor so the
     twelve DISCOs sum to the engine's measured 29,201 MW.

     BASIS DECISION (explicit): DISCO/KE MTLF peaks are FY2024-25
     served-demand planning peaks (sum 27,126 MW incl. KE); the engine
     anchor is the measured NPCC system peak (29,201 MW, 20-Jun-2025
     23:00), a generation-side figure. The gap is basis, not coincidence:
     we scale every DISCO UP by 29,201/27,126 = 1.0765. The +7.7% uplift
     is consistent with NTDC T&T losses (~2.8%) plus year-vintage and
     suppressed-load differences between the two sources. A single
     uniform factor is an ASSUMPTION (the true wedge varies by DISCO;
     we have no per-DISCO simultaneity or loss-allocation data).

  2. SUPPLY  — every plant in plants_master.csv assigned point-in-polygon
     to an adm2 district, then to that district's dominant DISCO (from
     district_demand.json, majority station MW). Plants in districts with
     no DISCO (AJK/GB, empty interior districts) stay UNASSIGNED and are
     reported — they still count in the province path. Availability =
     the engine's AVAIL['peak'] factors (assumption-labelled; solar 0 at
     23:00).

  3. TRANSFER — inter-provincial transfer stays governed by the PSS/E
     corridor cut-sets via the province engine. WITHIN a province the
     model has no intra-province corridor data, so transfer between
     same-province DISCOs is UNCONSTRAINED (ASSUMPTION, labelled): each
     DISCO first serves itself from its own available generation; the
     province's unserved energy is then shared across its DEFICIT DISCOs
     pro-rata to their residual deficit (the same proportional pool rule
     the engine applies across provinces — surplus DISCOs strand
     nothing). K-Electric is semi-islanded: it sits inside the Sindh
     zone for reconciliation (the engine's PTGM shares already count
     Karachi in Sindh) but its implied import from the national grid is
     checked against the interconnection cap (ASSUMPTION 1,100 MW,
     public figure for the NTDC-KE interchange).

  4/5. COMPUTE + RECONCILE — per-DISCO demand/avail/net/unserved at
     23:00; DISCO rows aggregate exactly to the engine's province
     results by construction of the sharing rule, so the integrity gate
     checks (a) the aggregation arithmetic and (b) that national
     unserved lands at the engine's ~1,673 MW. Anything that does not
     reconcile is FLAGGED, not forced.

Labels: measured = NPCC/MTLF numbers; derived = arithmetic on measured;
modelled/assumption = availability factors, uniform coincidence scaling,
intra-province pooling, KE import cap, dominant-DISCO district mapping.
"""
from __future__ import annotations

import csv
import json
from pathlib import Path

import pandas as pd
from shapely.geometry import Point, shape
from shapely.prepared import prep

from regional_balance import (
    AVAIL, DEMAND_SCENARIOS, compute_regional_balance, load_regional_state,
)

REPO = Path(__file__).resolve().parents[1]
DISCO_CSV = REPO / "data/interim/disco_demand_measured.csv"
SHAPE_CSV = REPO / "data/interim/disco_hourly_shape.csv"
DISTRICTS_GJ = REPO / "web/public/data/pk_districts_simplified.geojson"
DISTRICT_DEMAND = REPO / "web/public/data/district_demand.json"
OUT_CSV = REPO / "data/interim/disco_balance_evening.csv"
OUT_JSON = REPO / "web/public/data/disco_balance.json"

# DISCO -> engine zone. IESCO -> ICT is an approximation (IESCO also
# serves Attock/Jhelum/Chakwal in Punjab; the engine's ICT box is the
# Islamabad-Rawalpindi core). KE handled inside Sindh (see module doc).
DISCO_ZONE = {
    "LESCO": "Punjab", "GEPCO": "Punjab", "FESCO": "Punjab",
    "MEPCO": "Punjab", "IESCO": "ICT",
    "PESCO": "KPK", "TESCO": "KPK", "HAZECO": "KPK",
    "QESCO": "Balochistan",
    "HESCO": "Sindh", "SEPCO": "Sindh", "KE": "Sindh",
}

KE_IMPORT_CAP_MW = 1100.0  # ASSUMPTION — public NTDC-KE interchange figure


def load_disco_demand() -> pd.DataFrame:
    """Measured DISCO peaks + the 23:00 shape anchor (=1.0 by construction)."""
    with DISCO_CSV.open() as fh:
        fh.readline()  # do-not-publish header note
        df = pd.read_csv(fh)
    with SHAPE_CSV.open() as fh:
        fh.readline()
        shapes = pd.read_csv(fh)
    h23 = dict(zip(shapes["disco"], shapes["h23_norm"]))
    df["h23_norm"] = df["disco"].map(h23).fillna(1.0)
    df["demand_2300_raw_mw"] = df["peak_mw"] * df["h23_norm"]
    return df


def assign_plants_to_discos(plants_df: pd.DataFrame):
    """Point-in-district -> district's dominant DISCO. Returns
    (per-disco avail/nameplate dict, unassigned list, method note)."""
    gj = json.loads(DISTRICTS_GJ.read_text())
    dd = json.loads(DISTRICT_DEMAND.read_text())["districts"]
    dists = []
    for f in gj["features"]:
        p = f["properties"]
        disco = (dd.get(p["adm2_pcode"]) or {}).get("disco")
        dists.append((prep(shape(f["geometry"])), disco,
                      p["adm2_name"], p["adm1_name"]))

    af = AVAIL["peak"]
    per = {}   # disco -> dict(nameplate, avail, n)
    unassigned = []
    for r in plants_df.itertuples():
        if pd.isna(r.capacity_mw) or pd.isna(r.lat):
            continue
        fuel = str(r.fuel).lower().strip()
        avail = r.capacity_mw * af.get(fuel, af["unknown"])
        pt = Point(r.lon, r.lat)
        hit = next(((d, name, adm1) for g, d, name, adm1 in dists
                    if g.contains(pt)), None)
        if hit is None or hit[0] is None:
            where = f"{hit[1]}, {hit[2]}" if hit else "outside district set"
            unassigned.append(dict(name=r.name, fuel=fuel,
                                   capacity_mw=float(r.capacity_mw),
                                   avail_mw=round(avail, 1), where=where))
            continue
        d = per.setdefault(hit[0], dict(nameplate=0.0, avail=0.0, n=0))
        d["nameplate"] += float(r.capacity_mw)
        d["avail"] += avail
        d["n"] += 1
    return per, unassigned


def main() -> None:
    nat_mw = DEMAND_SCENARIOS["peak"]["mw"]  # 29,201 measured

    # ── 1. demand + coincidence scaling ─────────────────────────────────
    dd = load_disco_demand()
    raw_sum = dd["demand_2300_raw_mw"].sum()
    scale = nat_mw / raw_sum
    dd["demand_2300_mw"] = dd["demand_2300_raw_mw"] * scale

    # ── 2. supply assignment ────────────────────────────────────────────
    state = load_regional_state(
        plants_path=str(REPO / "data/clean/plants_master.csv"),
        weights_path=str(REPO / "data/clean/pk_spatial_weights.csv"),
    )
    per_gen, unassigned = assign_plants_to_discos(state.plants_df)

    # ── 3/4. province engine, then intra-province pro-rata sharing ──────
    bal = compute_regional_balance(state, "peak")
    prov_unserved = {}
    for p in bal.index:
        if p == "SYSTEM":
            continue
        delivered = float(bal.loc[p, "balance_mw"] + bal.loc[p, "transfer_mw"])
        prov_unserved[p] = max(0.0, -delivered)

    # Intra-province pool rule: own generation first; the province's
    # unserved is shared across DEFICIT DISCOs pro-rata to residual
    # deficit (surplus DISCOs strand nothing). Falls back to demand
    # shares in the degenerate no-deficit case.
    zone_dem, zone_deficit = {}, {}
    for r in dd.itertuples():
        z = DISCO_ZONE[r.disco]
        g = per_gen.get(r.disco, dict(avail=0.0))
        zone_dem[z] = zone_dem.get(z, 0.0) + r.demand_2300_mw
        zone_deficit[z] = zone_deficit.get(z, 0.0) + max(
            0.0, r.demand_2300_mw - g["avail"])

    rows = []
    for r in dd.itertuples():
        z = DISCO_ZONE[r.disco]
        g = per_gen.get(r.disco, dict(nameplate=0.0, avail=0.0, n=0))
        deficit = max(0.0, float(r.demand_2300_mw) - g["avail"])
        share = (deficit / zone_deficit[z] if zone_deficit[z] > 0
                 else r.demand_2300_mw / zone_dem[z])
        unserved = prov_unserved.get(z, 0.0) * share
        rows.append(dict(
            disco=r.disco, zone=z,
            peak_mw_raw=round(float(r.peak_mw), 1),
            demand_2300_mw=round(float(r.demand_2300_mw), 1),
            avail_supply_mw=round(g["avail"], 1),
            nameplate_mw=round(g["nameplate"], 1),
            n_plants=g["n"],
            net_position_mw=round(g["avail"] - float(r.demand_2300_mw), 1),
            unserved_mw=round(unserved, 1),
        ))
    rows.sort(key=lambda x: -x["demand_2300_mw"])

    # KE semi-island check (flag, never force)
    ke = next(x for x in rows if x["disco"] == "KE")
    ke_implied_import = max(
        0.0, ke["demand_2300_mw"] - ke["unserved_mw"] - ke["avail_supply_mw"])
    ke_cap_binds = ke_implied_import > KE_IMPORT_CAP_MW + 0.5

    # ── 5. integrity gate ───────────────────────────────────────────────
    nat_unserved_disco = sum(x["unserved_mw"] for x in rows)
    nat_unserved_engine = sum(prov_unserved.values())
    zone_checks = []
    for z in sorted(set(DISCO_ZONE.values())):
        dsum = sum(x["unserved_mw"] for x in rows if x["zone"] == z)
        zone_checks.append(dict(zone=z,
                                disco_sum_mw=round(dsum, 1),
                                engine_mw=round(prov_unserved.get(z, 0.0), 1),
                                match=abs(dsum - prov_unserved.get(z, 0.0)) < 0.5))
    gate_pass = (all(c["match"] for c in zone_checks)
                 and abs(nat_unserved_disco - nat_unserved_engine) < 1.0)

    # ── outputs ─────────────────────────────────────────────────────────
    note = ("DISCO-resolution FY25 evening-peak (23:00) balance. demand: "
            "measured MTLF served-demand peaks x measured 23:00 shape "
            f"anchor, scaled UP by {scale:.4f} (derived basis-alignment "
            "factor: losses + vintage + suppressed load) to the measured "
            "29,201 MW NPCC peak. supply: plants assigned "
            "point-in-district -> dominant-DISCO (modelled), engine "
            "availability factors (assumption). unserved: province engine "
            "result shared across deficit DISCOs pro-rata to residual "
            "deficit (intra-province transfer UNCONSTRAINED, an assumption; "
            "no intra-province corridor data). NOT power flow.")
    with OUT_CSV.open("w", newline="") as fh:
        fh.write("# " + note + " Review before use; not committed raw. "
                 "MTLF is permissioned.\n")
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    OUT_JSON.write_text(json.dumps(dict(
        label=note,
        scenario="peak (FY25 evening reference, 23:00)",
        national_demand_mw=nat_mw,
        coincidence_scale=round(scale, 4),
        raw_disco_sum_mw=round(float(raw_sum), 1),
        transfer_assumption=("inter-provincial: PSS/E corridor cut-sets via "
                             "the province engine (measured caps); "
                             "intra-province: unconstrained (assumption)"),
        ke=dict(import_cap_mw=KE_IMPORT_CAP_MW,
                cap_source="assumption: public NTDC-KE interchange figure",
                implied_import_mw=round(ke_implied_import, 1),
                cap_binds=ke_cap_binds),
        unassigned_plants=unassigned,
        integrity=dict(gate_pass=gate_pass,
                       national_unserved_disco_mw=round(nat_unserved_disco, 1),
                       national_unserved_engine_mw=round(nat_unserved_engine, 1),
                       zones=zone_checks),
        discos=rows,
    ), ensure_ascii=False))

    # ── report ──────────────────────────────────────────────────────────
    print(f"1. DEMAND: raw MTLF DISCO 23:00 sum {raw_sum:,.0f} MW "
          f"(served-demand basis, incl. KE) -> x{scale:.4f} = "
          f"{nat_mw:,.0f} MW NPCC (basis-alignment uplift "
          f"+{(scale - 1) * 100:.1f}%: losses ~2.8% + vintage + "
          f"suppressed load; uniform factor = assumption)")
    print(f"\n2. SUPPLY (assigned avail MW @23:00, {len(unassigned)} "
          f"plants unassigned):")
    for x in rows:
        print(f"   {x['disco']:<8} avail {x['avail_supply_mw']:>8,.0f}  "
              f"({x['n_plants']} plants, {x['nameplate_mw']:>8,.0f} nameplate)")
    ua = sum(u['avail_mw'] for u in unassigned)
    print(f"   UNASSIGNED avail {ua:>7,.0f} MW "
          f"({len(unassigned)} plants — counted in province path only):")
    for u in unassigned[:8]:
        print(f"     - {u['name']} ({u['capacity_mw']:,.0f} MW {u['fuel']}) "
              f"— {u['where']}")
    if len(unassigned) > 8:
        print(f"     ... and {len(unassigned) - 8} more")
    print("\n3. TRANSFER: inter-provincial = PSS/E cut-sets (province "
          "engine); intra-province = UNCONSTRAINED (assumption, labelled)")
    print(f"\n4. BALANCE @23:00 (unserved = province result shared "
          f"across deficit DISCOs pro-rata to residual deficit):")
    print(f"   {'DISCO':<8} {'zone':<12} {'demand':>8} {'avail':>8} "
          f"{'net':>8} {'unserved':>8}")
    for x in rows:
        print(f"   {x['disco']:<8} {x['zone']:<12} "
              f"{x['demand_2300_mw']:>8,.0f} {x['avail_supply_mw']:>8,.0f} "
              f"{x['net_position_mw']:>8,.0f} {x['unserved_mw']:>8,.0f}")
    print(f"\n   KE implied import {ke_implied_import:,.0f} MW vs cap "
          f"{KE_IMPORT_CAP_MW:,.0f} — "
          f"{'BINDS (flagged)' if ke_cap_binds else 'within cap'}")
    print(f"\n5. INTEGRITY GATE: {'PASS' if gate_pass else 'FLAG'}")
    for c in zone_checks:
        print(f"   {c['zone']:<12} DISCO-sum {c['disco_sum_mw']:>8,.1f}  "
              f"engine {c['engine_mw']:>8,.1f}  "
              f"{'ok' if c['match'] else 'MISMATCH'}")
    print(f"   national unserved: DISCO {nat_unserved_disco:,.1f} vs "
          f"engine {nat_unserved_engine:,.1f} (target ~1,673)")
    print(f"\nwrote {OUT_CSV.relative_to(REPO)} and "
          f"{OUT_JSON.relative_to(REPO)}")


if __name__ == "__main__":
    main()
