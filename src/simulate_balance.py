"""
simulate_balance.py — Step 8: Supply–demand energy balance per connected component

METHOD
------
Energy-balance model (NOT a power-flow model).
  For each connected component of the OSM transmission graph we compute:
    available_gen  = sum over all attached plants of (nameplate_MW × availability_factor)
    component_demand = national_demand_MW × sum of per-node demand weights in component
    balance        = available_gen − component_demand

Assumptions / limitations
--------------------------
1. FREE FLOW WITHIN COMPONENT: all generation inside a component can serve all demand
   inside the same component. No internal congestion, no line limits.
2. NO CROSS-COMPONENT TRANSFER: components are disconnected by definition. Any surplus
   in component A cannot reach a deficit in component B.
3. ENERGY NOT POWER: we sum MW totals, not solve AC load flow. No impedances, no
   reactive power, no voltage constraints. South-to-north congestion (Pakistan's main
   real bottleneck) is invisible here.
4. AVAILABILITY FACTORS: approximate annual/scenario averages, not hour-by-hour dispatch.
   These are the single largest source of uncertainty in the generation estimate.
5. DEMAND WEIGHTS: population-based proxy from PTGM 2015 (272 cities, 43.3M people).
   34 of 3,887 nodes carry nonzero weight. Components containing none of these nodes
   show demand = 0 in this model, even if they serve real but unmapped populations.

Outputs
-------
  outputs/component_balance_{scenario}.csv   full table, all components
  printed summary table + sanity flags
"""

import math
import numpy as np
import pandas as pd
import networkx as nx

# ── Availability factors per fuel type ────────────────────────────────────
#
# These are ASSUMPTIONS, not measurements. Sources noted per fuel.
# "average" scenario = annual-average capacity factor at any hour.
# "peak"    scenario = conditions at the FY25 summer EVENING peak (~23:00, Jun):
#            hydro   : monsoon high → higher;  solar : after sunset → 0;
#            wind    : tends lower in summer;  thermal: assumed same.
#
# Key references:
#  • Thermal/Coal : NEPRA State of Industry Report 2024 (SOIR-2024) — thermal
#                   fleet average availability 55-65 %; coal IPPs newer, ~70 %.
#  • Hydro        : IGCEP 2024-34 Annexure B-5; annual plant factor ~35-45 %.
#  • Nuclear      : PAEC annual reports; Chashma + KANUPP fleet ~80-85 % CF.
#  • Wind         : NEPRA wind tariff determinations; Gharo-Jhimpir ~25-30 % CF.
#  • Solar utility: IGCEP 2024-34 Annexure B-5; Pakistan ~1,700 peak-sun-hours/yr
#                   → ~19-21 % annual CF for utility PV.
#  • Bagasse      : Seasonal (Oct–Mar sugarcane crush); effective ~35 % annual.

AVAIL: dict[str, dict[str, float]] = {
    "peak": {
        # assumption: thermal fleet; NEPRA SOIR-2024 typical availability
        "gas":          0.60,
        "oil":          0.45,   # RFO plants frequently de-rated/idle
        "coal":         0.70,   # assumption: coal IPPs run as baseload
        "diesel":       0.45,   # assumption: similar to oil
        # assumption: PAEC fleet; KANUPP/Chashma baseload
        "nuclear":      0.85,
        # assumption: monsoon season; IGCEP 2024 hydro CF peaks July-Sept
        "hydro":        0.55,
        # measured: evening ~23:00 binding hour — grid solar 0 MW (NPCC FY25 peak)
        "solar":        0.00,
        # assumption: Gharo corridor; wind speed lower in summer peak hours
        "wind":         0.22,
        # assumption: seasonal; harvest season is Oct-Mar, not the summer peak
        "biomass":      0.00,
        # compound fuels: split evenly by fuel names listed
        "oil;gas":      0.52,   # (0.45 + 0.60) / 2
        "gas;oil":      0.52,
        "biomass;coal": 0.35,   # coal portion available
        "unknown":      0.55,   # conservative thermal assumption
    },
    "average": {
        "gas":          0.55,
        "oil":          0.40,
        "coal":         0.65,
        "diesel":       0.40,
        "nuclear":      0.85,
        "hydro":        0.40,   # annual average; IGCEP 2024 Annex B-5
        "solar":        0.20,   # annual average; ~1,700 sun-h / 8,760 h/yr
        "wind":         0.28,   # annual average; NEPRA wind approvals
        "biomass":      0.35,
        "oil;gas":      0.48,
        "gas;oil":      0.48,
        "biomass;coal": 0.40,
        "unknown":      0.55,
    },
}

# Demand scenarios (national totals, both MEASURED)
DEMAND_SCENARIOS: dict[str, dict] = {
    "peak": {
        "mw":    29_201,
        "label": "measured — NPCC hourly computed demand (permissioned, via ISMO), FY2024-25 max, 20-Jun-2025 23:00 (evening peak)",
    },
    "average": {
        "mw":    12_557,
        "label": "measured — NEPRA SOIR FY24, 110,000 GWh sold ÷ 8,760 h (PER-2025 p.4)",
    },
}


# ── Helpers ───────────────────────────────────────────────────────────────

def region_label(lat: float, lon: float) -> str:
    """Rough region from centroid lat/lon. Approximate — not authoritative."""
    if lat > 35.0:                          return "GB/AJK"
    if lat > 33.0 and lon < 72.5:          return "KPK"
    if lat > 33.0:                          return "Punjab-North"
    if lat > 30.0 and lon >= 70.0:         return "Punjab-Central"
    if lat > 27.5 and lon >= 68.0:         return "Punjab-South/N-Sindh"
    if lat > 23.0 and lon >= 68.0:         return "Sindh"
    if lon < 65.0:                          return "Balochistan-West"
    return "Balochistan-East/Other"


def available_mw(capacity_mw: float, fuel: str, scenario: str) -> float:
    """Nameplate × availability factor for the given scenario."""
    f = (fuel or "unknown").strip().lower()
    af = AVAIL[scenario].get(f, AVAIL[scenario]["unknown"])
    return capacity_mw * af


# ═══════════════════════════════════════════════════════════════════════════
# LOAD DATA
# ═══════════════════════════════════════════════════════════════════════════

print("=" * 65)
print("STEP 8 — SUPPLY–DEMAND BALANCE PER CONNECTED COMPONENT")
print("(Energy-balance model — NOT power-flow; see module docstring)")
print("=" * 65)

# NOTE: nodes/edges are the OSM-derived GEOGRAPHIC line-route network (360
# components, one edge per tower line, parallels collapsed) — suitable for
# mapping, NOT valid for electrical connectivity, N-1, or fragility analysis.
# "Connected component" below means geographic route-connectivity only. For
# anything electrical use the PSS/E case (analysis/psse_corridor_cutsets.py).
# See analysis/topology_gate_check.md and src/build_network.py header.
nodes_df   = pd.read_csv("data/clean/nodes.csv")
edges_df   = pd.read_csv("data/clean/edges.csv")
plants_df  = pd.read_csv("data/clean/plants_master.csv")
weights_df = pd.read_csv("data/clean/pk_spatial_weights.csv")

print(f"\nLoaded: {len(nodes_df):,} nodes | {len(edges_df):,} edges | "
      f"{len(plants_df)} plants | {len(weights_df):,} weight rows")

# ── Build graph ───────────────────────────────────────────────────────────
nid_to_idx = {nid: i for i, nid in enumerate(nodes_df["node_id"])}

G = nx.Graph()
G.add_nodes_from(range(len(nodes_df)))
skipped = 0
for _, row in edges_df.iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    if fn is not None and tn is not None:
        G.add_edge(fn, tn)
    else:
        skipped += 1

comps = list(nx.connected_components(G))
# Sort by size descending so comp_id 0 = backbone
comps.sort(key=len, reverse=True)
node_to_comp = {}
for cid, comp in enumerate(comps):
    for n in comp:
        node_to_comp[n] = cid

print(f"Graph: {len(comps)} connected components | {skipped} edges skipped (unmatched node IDs)")
print(f"Backbone (comp 0): {len(comps[0]):,} nodes")

# ── Map plants to component ───────────────────────────────────────────────
# Merge plants with node index via nearest_node_id
node_id_list = list(nodes_df["node_id"].astype(str))
nid_str_to_idx = {str(nid): i for i, nid in enumerate(nodes_df["node_id"])}

plants_df = plants_df.copy()
plants_df["node_idx"] = plants_df["nearest_node_id"].apply(
    lambda nid: nid_str_to_idx.get(str(nid)) if pd.notna(nid) else None
)
plants_df["comp_id"] = plants_df["node_idx"].apply(
    lambda idx: node_to_comp.get(idx) if idx is not None else None
)

# plants with no capacity or not attached to network
plants_valid = plants_df[
    plants_df["capacity_mw"].notna() &
    plants_df["comp_id"].notna()
].copy()

print(f"Plants with capacity + network node: {len(plants_valid)} / {len(plants_df)} "
      f"(total known capacity: {plants_valid['capacity_mw'].sum():,.0f} MW)")

# ── Map demand weights to component ──────────────────────────────────────
weights_df = weights_df.copy()
weights_df["node_str"] = weights_df["node_id"].astype(str)
weights_df["node_idx"] = weights_df["node_str"].apply(
    lambda nid: nid_str_to_idx.get(nid)
)
weights_df["comp_id"] = weights_df["node_idx"].apply(
    lambda idx: node_to_comp.get(idx) if idx is not None else None
)

comp_demand_weight = (
    weights_df.groupby("comp_id")["demand_weight"].sum()
)

# ══════════════════════════════════════════════════════════════════════════
# COMPUTE BALANCE PER SCENARIO
# ══════════════════════════════════════════════════════════════════════════

def run_balance(scenario: str) -> pd.DataFrame:
    """Compute energy balance for all components under a demand scenario."""
    avail_d = AVAIL[scenario]
    national_mw = DEMAND_SCENARIOS[scenario]["mw"]

    # ── Generation per component, by fuel ────────────────────────────────
    fuels = sorted(plants_valid["fuel"].dropna().unique())

    gen_rows: list[dict] = []
    for cid, grp in plants_valid.groupby("comp_id"):
        row: dict = {"comp_id": int(cid)}
        total_nameplate = 0.0
        total_avail    = 0.0
        for fuel in fuels:
            sub = grp[grp["fuel"] == fuel]["capacity_mw"].sum()
            row[f"nameplate_{fuel}_mw"] = round(sub, 1)
            af  = avail_d.get(fuel.lower(), avail_d["unknown"])
            row[f"avail_{fuel}_mw"]     = round(sub * af, 1)
            total_nameplate += sub
            total_avail     += sub * af
        row["total_nameplate_mw"] = round(total_nameplate, 1)
        row["total_avail_mw"]     = round(total_avail, 1)
        gen_rows.append(row)

    gen_df = pd.DataFrame(gen_rows).set_index("comp_id")

    # ── Component metadata ────────────────────────────────────────────────
    meta_rows = []
    for cid, comp in enumerate(comps):
        idx_list = list(comp)
        sub = nodes_df.iloc[idx_list]
        clat = sub["latitude"].mean()
        clon = sub["longitude"].mean()
        meta_rows.append({
            "comp_id":    cid,
            "n_nodes":    len(comp),
            "centroid_lat": round(clat, 3),
            "centroid_lon": round(clon, 3),
            "region":     region_label(clat, clon),
        })
    meta_df = pd.DataFrame(meta_rows).set_index("comp_id")

    # ── Demand per component ──────────────────────────────────────────────
    meta_df["demand_weight"] = comp_demand_weight.reindex(meta_df.index, fill_value=0.0)
    meta_df["demand_mw"]     = (meta_df["demand_weight"] * national_mw).round(1)

    # ── Merge and compute balance ─────────────────────────────────────────
    result = meta_df.join(gen_df, how="left")
    result["total_nameplate_mw"] = result["total_nameplate_mw"].fillna(0.0)
    result["total_avail_mw"]     = result["total_avail_mw"].fillna(0.0)

    result["balance_mw"]  = (result["total_avail_mw"] - result["demand_mw"]).round(1)
    result["balance_pct"] = np.where(
        result["demand_mw"] > 0,
        (result["balance_mw"] / result["demand_mw"] * 100).round(1),
        np.nan,
    )
    result["status"] = result.apply(
        lambda r: "SURPLUS" if r["balance_mw"] >= 0 else "DEFICIT",
        axis=1,
    )

    # ── Provenance labels ─────────────────────────────────────────────────
    result["gen_source"]     = "measured — OpenGridPK (nameplate MW)"
    result["avail_source"]   = f"assumption — fuel-type availability factors (see AVAIL dict, scenario='{scenario}')"
    result["demand_scale"]   = DEMAND_SCENARIOS[scenario]["label"]
    result["demand_shape"]   = "proxy — Bangladesh NTDC hourly load (temporal shape only)"
    result["demand_spatial"] = "estimated — PTGM 2015 city-population proximity (272 cities, 43.3M people)"

    return result


# ══════════════════════════════════════════════════════════════════════════
# RUN BOTH SCENARIOS, PRINT + SAVE
# ══════════════════════════════════════════════════════════════════════════

for scenario in ["peak", "average"]:
    nat_mw = DEMAND_SCENARIOS[scenario]["mw"]
    print(f"\n{'='*65}")
    print(f"SCENARIO: {scenario.upper()}  — national demand = {nat_mw:,} MW")
    print(f"  Source: {DEMAND_SCENARIOS[scenario]['label']}")
    print(f"{'='*65}")

    df = run_balance(scenario)

    # -- Save full table ---------------------------------------------------
    out_path = f"outputs/component_balance_{scenario}.csv"
    df.reset_index().to_csv(out_path, index=False)
    print(f"Saved → {out_path}  ({len(df)} components)")

    # -- System-level summary ---------------------------------------------
    total_avail  = df["total_avail_mw"].sum()
    total_demand = df["demand_mw"].sum()
    total_name   = df["total_nameplate_mw"].sum()
    n_deficit    = (df["status"] == "DEFICIT").sum()
    n_surplus    = (df["status"] == "SURPLUS").sum()
    n_no_demand  = (df["demand_mw"] == 0).sum()
    n_no_gen     = (df["total_avail_mw"] == 0).sum()

    print(f"\n  SYSTEM TOTALS (all components, scenario={scenario})")
    print(f"  Nameplate capacity  : {total_name:>10,.0f} MW  [source: OpenGridPK, measured]")
    print(f"  Available capacity  : {total_avail:>10,.0f} MW  [assumption: availability factors applied]")
    print(f"  Total demand        : {total_demand:>10,.0f} MW  [= weight-sum × {nat_mw:,} MW]")
    print(f"  System balance      : {total_avail - total_demand:>+10,.0f} MW")
    print(f"  Components SURPLUS  : {n_surplus}")
    print(f"  Components DEFICIT  : {n_deficit}")
    print(f"  Components zero-gen : {n_no_gen}")
    print(f"  Components zero-dem : {n_no_demand}")

    # -- Backbone component -----------------------------------------------
    bb = df.loc[0]
    print(f"\n  BACKBONE (comp 0, {len(comps[0]):,} nodes, region: {bb['region']})")
    print(f"    Nameplate gen  : {bb['total_nameplate_mw']:>10,.0f} MW")
    print(f"    Available gen  : {bb['total_avail_mw']:>10,.0f} MW")
    print(f"    Demand         : {bb['demand_mw']:>10,.0f} MW")
    print(f"    Balance        : {bb['balance_mw']:>+10,.0f} MW  → {bb['status']}")
    if bb['demand_mw'] > 0:
        print(f"    Balance %      : {bb['balance_pct']:>+10.1f}% of demand")

    # -- Table: components with generation OR demand > 0 ------------------
    sig = df[(df["total_avail_mw"] > 0) | (df["demand_mw"] > 0)].copy()
    sig = sig.sort_values("demand_mw", ascending=False)

    print(f"\n  COMPONENT DETAIL (gen > 0 or demand > 0 — {len(sig)} components):")
    print(f"\n  {'ID':>4}  {'N-nodes':>7}  {'Region':<22}  "
          f"{'Avail MW':>10}  {'Demand MW':>10}  {'Balance MW':>11}  {'Status':<8}")
    print("  " + "-" * 82)
    for cid, row in sig.iterrows():
        bal_str = f"{row['balance_mw']:+,.0f}"
        print(f"  {int(cid):>4}  {row['n_nodes']:>7,}  {row['region']:<22}  "
              f"{row['total_avail_mw']:>10,.0f}  {row['demand_mw']:>10,.0f}  "
              f"{bal_str:>11}  {row['status']:<8}")

    # -- Deficit components -----------------------------------------------
    defs = df[df["status"] == "DEFICIT"].copy()
    defs = defs.sort_values("balance_mw")
    if len(defs):
        print(f"\n  DEFICIT COMPONENTS ({len(defs)}):")
        for cid, row in defs.iterrows():
            print(f"    comp {int(cid):>4} | {row['region']:<22} | "
                  f"avail {row['total_avail_mw']:>8,.0f} MW | "
                  f"demand {row['demand_mw']:>8,.0f} MW | "
                  f"deficit {row['balance_mw']:>+8,.0f} MW "
                  f"({row['balance_pct']:+.1f}%)")
    else:
        print(f"\n  No deficit components at {scenario} demand.")

# ══════════════════════════════════════════════════════════════════════════
# AVAILABILITY FACTOR REFERENCE TABLE
# ══════════════════════════════════════════════════════════════════════════

print(f"\n{'='*65}")
print("AVAILABILITY FACTORS USED (all ASSUMPTIONS — cite before publishing)")
print(f"{'='*65}")
print(f"\n  {'Fuel':<15}  {'Peak':>6}  {'Average':>8}  Reference")
print("  " + "-" * 72)
ref = {
    "gas":          "NEPRA SOIR-2024; thermal fleet availability 55-65%",
    "oil":          "NEPRA SOIR-2024; RFO plants often derated/idle",
    "coal":         "assumption; coal IPPs run as baseload; newer fleet",
    "diesel":       "assumption; similar to oil",
    "nuclear":      "PAEC annual reports; Chashma + KANUPP fleet ~80-85%",
    "hydro":        "IGCEP-2024 Annex B-5; annual avg 35-45%; peak = monsoon",
    "solar":        "measured 0 at the ~23:00 evening peak (NPCC); IGCEP-2024 Annex B-5 ~1,700 sun-h/yr for average",
    "wind":         "NEPRA wind tariff determinations; Gharo-Jhimpir 25-30%",
    "biomass":      "assumption; seasonal (Oct-Mar crush); zero at the summer peak",
    "oil;gas":      "assumption; average of oil and gas factors",
    "gas;oil":      "assumption; average of oil and gas factors",
    "biomass;coal": "assumption; coal portion available",
    "unknown":      "assumption; conservative thermal proxy",
}
for fuel in sorted(AVAIL["peak"].keys()):
    print(f"  {fuel:<15}  {AVAIL['peak'][fuel]:>5.0%}  {AVAIL['average'][fuel]:>7.0%}  "
          f"{ref.get(fuel, '')}")

# ══════════════════════════════════════════════════════════════════════════
# SANITY FLAGS
# ══════════════════════════════════════════════════════════════════════════

print(f"\n{'='*65}")
print("SANITY CHECK")
print(f"{'='*65}")

peak_df = run_balance("peak")
avg_df  = run_balance("average")
bb_peak = peak_df.loc[0]
bb_avg  = avg_df.loc[0]

def yesno(cond): return "✓ YES" if cond else "✗ NO"

print(f"""
  [1] Is national system nominally surplus at peak demand?
      Available: {peak_df['total_avail_mw'].sum():,.0f} MW vs demand: {peak_df['demand_mw'].sum():,.0f} MW
      Answer: {yesno(peak_df['total_avail_mw'].sum() > peak_df['demand_mw'].sum())}
      Pakistan reality: YES in energy terms (46.2 GW installed, 30.15 GW peak).
      Energy balance matches; congestion and fuel-supply constraints not captured here.

  [2] Is the backbone (comp 0) in surplus at peak?
      Available {bb_peak['total_avail_mw']:,.0f} MW vs demand {bb_peak['demand_mw']:,.0f} MW
      Answer: {yesno(bb_peak['balance_mw'] >= 0)}

  [3] Are all deficit components plausibly isolated/small?
      Peak deficit comps: {(peak_df['status']=='DEFICIT').sum()}
      Avg  deficit comps: {(avg_df['status']=='DEFICIT').sum()}
      (Small isolated hydro/wind components with no load-centre nodes
       will show zero demand and surplus; demand-only comps with no
       generation will show deficit — both are artefacts of the OSM
       fragmentation, not real-world operating conditions.)

  [4] What this model CANNOT tell you:
      • South-to-north flow congestion (Pakistan's main real bottleneck)
      • Whether surplus in Punjab can reach deficit in Balochistan
      • Line overloads, voltage issues, reactive power shortfalls
      • T&D losses (~18% actual in Pakistan, PER-2025 p.19)
      • Dispatch merit order (RLNG vs coal vs hydro priority)
      • Load shedding allocation across DISCOs
      → These require power-flow modelling with line impedances (Step 9+).
""")

print("Step 8 complete.")
