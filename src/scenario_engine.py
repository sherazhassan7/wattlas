"""
scenario_engine.py — Step 9: Scenario engine for energy-balance impact analysis

METHOD
------
Incremental energy-balance scenario engine built on the Step 8 baseline.
Applies a single action to the network state and diffs the result.

ACTIONS
-------
  ADD_PLANT    fuel, capacity_mw, lat, lon — attach to nearest node, apply
               fuel-specific availability factor, report component landing.
  RETIRE_PLANT plant_ref (name substring) — remove, recompute.
  ADD_DEMAND   demand_mw, plus one of: lat/lon, node_id, or region label —
               adds to national total, concentrated at the specified location.

TIME CONTEXTS (demand × availability scenarios)
-----------------------------------------------
  peak        Jun evening ~23:00 (29,201 MW) — solar 0%, hydro 55% monsoon
  night_peak  Jan evening 20:00 (18,501 MW, KE-incl) — solar 0%, hydro 30% winter low
  average     Annual average (12,557 MW) — solar 20%, hydro 40%

KEY LIMITS (same as Step 8, plus new)
--------------------------------------
  • Energy balance only — no AC power-flow, no line limits, no congestion.
  • ADD_PLANT is geometric only: nearest node, no new edge created.
    If that node is in a fragmented island, generation is trapped there —
    reported explicitly, not hidden.
  • Solar contributes 0 MW at night_peak regardless of nameplate. Stated.
  • ADD_DEMAND renormalizes weights; assumes demand enters at transmission
    substations, not distribution feeders.
  • No T&D losses, merit-order dispatch, or inter-component transfer modelled.
"""

from __future__ import annotations

import math
import sys
from dataclasses import dataclass, field
from typing import Optional

import numpy as np
import pandas as pd
import networkx as nx
from scipy.spatial import cKDTree

try:
    from pyproj import Transformer
    _UTM_PROJ = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True)
    def _to_utm(lon, lat):
        return _UTM_PROJ.transform(lon, lat)
except ImportError:
    def _to_utm(lon, lat):
        # fallback: equirectangular approximation in metres
        lat0 = 30.0
        x = (lon - 69.0) * math.cos(math.radians(lat0)) * 111_320
        y = (lat - lat0) * 110_540
        return x, y


# ══════════════════════════════════════════════════════════════════════════
# CONSTANTS  (identical to Step 8 for consistency)
# ══════════════════════════════════════════════════════════════════════════

DEMAND_SCENARIOS: dict[str, dict] = {
    "peak": {
        "mw":    29_201,
        "label": "measured — NPCC hourly computed demand (permissioned, via ISMO), FY2024-25 max, 20-Jun-2025 23:00 (evening peak)",
        "time":  "summer evening peak ~23:00 (Jun)",
    },
    "night_peak": {
        "mw":    18_501,   # KE-inclusive: 15,927 (TSEP NTDC+DISCOs, excl KE) + 2,574 derived KE
        "label": "planning model + derived estimate — TSEP-2024 p.49 Table 5-8 (15,927 MW NTDC+DISCOs winter evening, excl KE) + derived KE 2,574 MW = 18,501 (KE-inclusive); see regional_balance.py",
        "time":  "winter evening ~20:00 (Jan)",
    },
    "average": {
        "mw":    12_557,
        "label": "measured — NEPRA SOIR FY24, 110,000 GWh ÷ 8,760 h (PER-2025 p.4)",
        "time":  "annual average",
    },
}

# Availability factors: ASSUMPTIONS — see source notes per fuel.
# Sources: NEPRA SOIR-2024, IGCEP-2024 Annex B-5, PAEC annual reports.
AVAIL: dict[str, dict[str, float]] = {
    "peak": {
        "gas":          0.60,
        "oil":          0.45,
        "coal":         0.70,
        "diesel":       0.45,
        "nuclear":      0.85,
        "hydro":        0.55,   # monsoon season; IGCEP-2024 Annex B-5
        "solar":        0.00,   # evening ~23:00 binding hour — grid solar 0 MW (measured, NPCC FY25 peak)
        "wind":         0.22,   # Gharo corridor; lower in summer
        "biomass":      0.00,   # harvest Oct-Mar; zero at the summer peak
        "oil;gas":      0.52,
        "gas;oil":      0.52,
        "biomass;coal": 0.35,
        "unknown":      0.55,
    },
    "night_peak": {
        "gas":          0.60,
        "oil":          0.45,
        "coal":         0.70,
        "diesel":       0.45,
        "nuclear":      0.85,
        "hydro":        0.30,   # winter low-flow; IGCEP-2024 Annex B-5
        "solar":        0.00,   # ZERO — after sunset; night peak ~20:00
        "wind":         0.32,   # slightly higher in winter evenings
        "biomass":      0.40,   # harvest season; operational Oct-Mar
        "oil;gas":      0.52,
        "gas;oil":      0.52,
        "biomass;coal": 0.50,
        "unknown":      0.55,
    },
    "average": {
        "gas":          0.55,
        "oil":          0.40,
        "coal":         0.65,
        "diesel":       0.40,
        "nuclear":      0.85,
        "hydro":        0.40,
        "solar":        0.20,   # ~1,700 sun-h / 8,760 h; IGCEP-2024 Annex B-5
        "wind":         0.28,
        "biomass":      0.35,
        "oil;gas":      0.48,
        "gas;oil":      0.48,
        "biomass;coal": 0.40,
        "unknown":      0.55,
    },
}

MAX_ATTACH_KM = 200.0   # warn if nearest node is farther than this


# ══════════════════════════════════════════════════════════════════════════
# DATA STRUCTURES
# ══════════════════════════════════════════════════════════════════════════

@dataclass
class GridState:
    nodes_df:     pd.DataFrame
    plants_df:    pd.DataFrame
    weights_df:   pd.DataFrame     # node_id, demand_weight
    graph:        nx.Graph
    comps:        list             # list of frozensets of node indices
    node_to_comp: dict             # node_idx → comp_id
    nid_to_idx:   dict             # node_id str → node_idx
    idx_to_nid:   dict             # node_idx → node_id str
    utm_tree:     cKDTree          # on node UTM coords
    utm_coords:   np.ndarray       # (N, 2) UTM for each node_idx


@dataclass
class ScenarioResult:
    action_desc:  str
    scenario:     str
    before:       pd.DataFrame     # per-component balance
    after:        pd.DataFrame
    delta_system: float            # system balance change in MW
    before_sys:   float
    after_sys:    float
    affected_comp: Optional[int]
    narrative:    str
    warnings:     list[str] = field(default_factory=list)


# ══════════════════════════════════════════════════════════════════════════
# LOAD BASELINE
# ══════════════════════════════════════════════════════════════════════════

def load_baseline(
    # NOTE: nodes/edges are the OSM-derived GEOGRAPHIC line-route network
    # (one edge per tower line, parallels collapsed, 360 components) — fine
    # for mapping and component-level energy balance, NOT valid for
    # electrical connectivity, N-1, or fragility claims. Anything electrical
    # must come from the PSS/E case (analysis/psse_corridor_cutsets.py).
    # See analysis/topology_gate_check.md.
    nodes_path   = "data/clean/nodes.csv",
    edges_path   = "data/clean/edges.csv",
    plants_path  = "data/clean/plants_master.csv",
    weights_path = "data/clean/pk_spatial_weights.csv",
) -> GridState:
    nodes_df   = pd.read_csv(nodes_path)
    edges_df   = pd.read_csv(edges_path)
    plants_df  = pd.read_csv(plants_path)
    weights_df = pd.read_csv(weights_path)

    # Build graph
    nid_to_idx = {str(nid): i for i, nid in enumerate(nodes_df["node_id"])}
    idx_to_nid = {i: str(nid) for i, nid in enumerate(nodes_df["node_id"])}

    G = nx.Graph()
    G.add_nodes_from(range(len(nodes_df)))
    for _, row in edges_df.iterrows():
        fn = nid_to_idx.get(str(row["from_node"]))
        tn = nid_to_idx.get(str(row["to_node"]))
        if fn is not None and tn is not None:
            G.add_edge(fn, tn)

    comps = sorted(nx.connected_components(G), key=len, reverse=True)
    node_to_comp = {n: cid for cid, comp in enumerate(comps) for n in comp}

    # UTM cKDTree for geographic attachment
    lons = nodes_df["longitude"].values
    lats = nodes_df["latitude"].values
    utm_coords = np.array([_to_utm(lo, la) for lo, la in zip(lons, lats)])
    utm_tree = cKDTree(utm_coords)

    # Ensure plants have node_idx
    plants_df = plants_df.copy()
    plants_df["node_idx"] = plants_df["nearest_node_id"].apply(
        lambda nid: nid_to_idx.get(str(nid)) if pd.notna(nid) else None
    )
    plants_df["comp_id"] = plants_df["node_idx"].apply(
        lambda idx: node_to_comp.get(idx) if idx is not None else None
    )

    # Normalize weights
    weights_df = weights_df.copy()
    weights_df["node_idx"] = weights_df["node_id"].apply(
        lambda nid: nid_to_idx.get(str(nid))
    )
    weights_df["comp_id"] = weights_df["node_idx"].apply(
        lambda idx: node_to_comp.get(idx) if idx is not None else None
    )

    return GridState(
        nodes_df=nodes_df, plants_df=plants_df, weights_df=weights_df,
        graph=G, comps=comps, node_to_comp=node_to_comp,
        nid_to_idx=nid_to_idx, idx_to_nid=idx_to_nid,
        utm_tree=utm_tree, utm_coords=utm_coords,
    )


# ══════════════════════════════════════════════════════════════════════════
# CORE BALANCE COMPUTATION  (pure — no I/O, works on any state copy)
# ══════════════════════════════════════════════════════════════════════════

def _region_label(lat: float, lon: float) -> str:
    if lat > 35.0:                    return "GB/AJK"
    if lat > 33.0 and lon < 72.5:    return "KPK"
    if lat > 33.0:                    return "Punjab-North"
    if lat > 30.0 and lon >= 70.0:   return "Punjab-Central"
    if lat > 27.5 and lon >= 68.0:   return "Punjab-South/N-Sindh"
    if lat > 23.0 and lon >= 68.0:   return "Sindh"
    if lon < 65.0:                    return "Balochistan-West"
    return "Balochistan-East/Other"


def compute_balance(
    state: GridState,
    scenario: str,
    plants_override: Optional[pd.DataFrame] = None,
    weights_override: Optional[pd.DataFrame] = None,
    national_mw_override: Optional[float] = None,
) -> pd.DataFrame:
    """
    Returns a DataFrame indexed by comp_id with:
      n_nodes, region, centroid_lat, centroid_lon,
      total_nameplate_mw, total_avail_mw, demand_weight, demand_mw,
      balance_mw, balance_pct, status
    """
    avail_d  = AVAIL[scenario]
    nat_mw   = national_mw_override if national_mw_override is not None \
               else DEMAND_SCENARIOS[scenario]["mw"]
    plants   = plants_override if plants_override is not None else state.plants_df
    weights  = weights_override if weights_override is not None else state.weights_df

    valid_plants = plants[plants["capacity_mw"].notna() & plants["comp_id"].notna()].copy()

    # Generation per component
    def comp_avail(grp):
        total_name = grp["capacity_mw"].sum()
        total_av   = sum(
            row["capacity_mw"] * avail_d.get(
                str(row["fuel"]).lower().strip() if pd.notna(row["fuel"]) else "unknown",
                avail_d["unknown"]
            )
            for _, row in grp.iterrows()
        )
        return pd.Series({"total_nameplate_mw": total_name, "total_avail_mw": total_av})

    gen_df = valid_plants.groupby("comp_id").apply(comp_avail, include_groups=False)

    # Demand per component
    comp_weight = weights.groupby("comp_id")["demand_weight"].sum()

    # Component metadata
    meta_rows = []
    nodes_df = state.nodes_df
    for cid, comp in enumerate(state.comps):
        sub = nodes_df.iloc[list(comp)]
        clat = sub["latitude"].mean()
        clon = sub["longitude"].mean()
        meta_rows.append({
            "comp_id":      cid,
            "n_nodes":      len(comp),
            "centroid_lat": round(clat, 3),
            "centroid_lon": round(clon, 3),
            "region":       _region_label(clat, clon),
        })
    meta_df = pd.DataFrame(meta_rows).set_index("comp_id")

    meta_df["demand_weight"]     = comp_weight.reindex(meta_df.index, fill_value=0.0)
    meta_df["demand_mw"]         = (meta_df["demand_weight"] * nat_mw).round(2)
    meta_df["total_nameplate_mw"] = gen_df["total_nameplate_mw"].reindex(meta_df.index, fill_value=0.0).round(2)
    meta_df["total_avail_mw"]    = gen_df["total_avail_mw"].reindex(meta_df.index, fill_value=0.0).round(2)
    meta_df["balance_mw"]        = (meta_df["total_avail_mw"] - meta_df["demand_mw"]).round(2)
    meta_df["balance_pct"] = np.where(
        meta_df["demand_mw"] > 0,
        (meta_df["balance_mw"] / meta_df["demand_mw"] * 100).round(1),
        np.nan,
    )
    meta_df["status"] = np.where(meta_df["balance_mw"] >= 0, "SURPLUS", "DEFICIT")
    return meta_df


# ══════════════════════════════════════════════════════════════════════════
# NETWORK ATTACHMENT HELPER
# ══════════════════════════════════════════════════════════════════════════

def _attach_to_network(lat: float, lon: float, state: GridState) -> tuple[str, int, float]:
    """
    Returns (node_id_str, comp_id, dist_km).
    Uses UTM cKDTree — same method as plants_master attachment in Step 5.
    """
    ux, uy = _to_utm(lon, lat)
    dist_m, idx = state.utm_tree.query([ux, uy])
    dist_km = dist_m / 1_000
    node_id = state.idx_to_nid[idx]
    comp_id = state.node_to_comp.get(idx)
    return node_id, comp_id, dist_km


def _find_plants(state: GridState, plant_ref: str) -> pd.DataFrame:
    """Case-insensitive substring match on plant name. Raises if 0 or >3 matches."""
    mask = state.plants_df["name"].fillna("").str.contains(plant_ref, case=False, regex=False)
    hits = state.plants_df[mask]
    if len(hits) == 0:
        raise ValueError(f"No plant found matching '{plant_ref}'. "
                         f"Available: {list(state.plants_df['name'].dropna().head(20))}")
    return hits


def _nodes_in_region(state: GridState, region: str) -> list[str]:
    """All node_ids whose region label matches."""
    ndf = state.nodes_df
    matched = []
    for _, row in ndf.iterrows():
        if _region_label(row["latitude"], row["longitude"]) == region:
            matched.append(str(row["node_id"]))
    return matched


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO ACTIONS
# ══════════════════════════════════════════════════════════════════════════

def apply_scenario(
    state: GridState,
    action: dict,
    scenario: str = "peak",
) -> ScenarioResult:
    """
    Apply one action and return a ScenarioResult with before/after deltas.

    action dict keys
    ----------------
    type: "ADD_PLANT" | "RETIRE_PLANT" | "ADD_DEMAND"

    ADD_PLANT:
      fuel (str), capacity_mw (float), lat (float), lon (float)
      name (str, optional)

    RETIRE_PLANT:
      plant_ref (str)  — substring matched against plant name

    ADD_DEMAND:
      demand_mw (float)
      one of: lat+lon, node_id, region (str)
    """
    warnings: list[str] = []
    atype = action["type"]

    # ── Before ────────────────────────────────────────────────────────────
    before_df  = compute_balance(state, scenario)
    before_sys = before_df["balance_mw"].sum()

    # ── Mutate state copies ───────────────────────────────────────────────
    plants_mod  = state.plants_df.copy()
    weights_mod = state.weights_df.copy()
    nat_override: Optional[float] = None
    affected_comp: Optional[int] = None
    action_desc = ""

    # ─────────────────────────────────────────────────────────────────────
    if atype == "ADD_PLANT":
        fuel        = str(action["fuel"]).lower().strip()
        cap_mw      = float(action["capacity_mw"])
        lat         = float(action["lat"])
        lon         = float(action["lon"])
        label       = action.get("name", f"Proposed {cap_mw:.0f} MW {fuel}")

        node_id, comp_id, dist_km = _attach_to_network(lat, lon, state)
        affected_comp = comp_id

        av_factor = AVAIL[scenario].get(fuel, AVAIL[scenario]["unknown"])
        avail_mw  = cap_mw * av_factor

        action_desc = (
            f"ADD_PLANT: {label} | fuel={fuel} | nameplate={cap_mw:.0f} MW | "
            f"lat={lat}, lon={lon}"
        )

        if dist_km > MAX_ATTACH_KM:
            warnings.append(
                f"Nearest network node is {dist_km:.0f} km away — plant may be "
                f"off the OSM coverage area. Result is speculative."
            )

        bb_id = 0  # backbone is always comp 0 (sorted by size)
        if comp_id != bb_id:
            warnings.append(
                f"Plant lands in component {comp_id} (size={len(state.comps[comp_id])} nodes, "
                f"region={_region_label(lat, lon)}) — NOT the backbone (comp 0). "
                f"Its {avail_mw:.0f} MW available is TRAPPED in this isolated island "
                f"and does NOT reduce the backbone deficit. This is correct topology, not an error."
            )

        if fuel == "solar" and scenario in ("night_peak", "peak"):
            warnings.append(
                f"Solar availability at {scenario} = 0%. "
                f"The {cap_mw:.0f} MW nameplate contributes 0 MW at {DEMAND_SCENARIOS[scenario]['time']}. "
                f"Both the summer (evening ~23:00) and winter peaks are after sunset; "
                f"solar only offsets the daytime/average load."
            )

        new_row = pd.DataFrame([{
            "name":            label,
            "capacity_mw":     cap_mw,
            "fuel":            fuel,
            "lat":             lat,
            "lon":             lon,
            "osm_id":          None,
            "source":          "scenario — hypothetical",
            "nearest_node_id": node_id,
            "snap_dist_km":    dist_km,
            "in_largest_comp": (comp_id == 0),
            "snap_flagged":    (dist_km > 5),
            "node_idx":        state.nid_to_idx.get(str(node_id)),
            "comp_id":         float(comp_id) if comp_id is not None else None,
        }])
        plants_mod = pd.concat([plants_mod, new_row], ignore_index=True)

    # ─────────────────────────────────────────────────────────────────────
    elif atype == "RETIRE_PLANT":
        plant_ref = action["plant_ref"]
        hits      = _find_plants(state, plant_ref)

        if len(hits) > 3:
            raise ValueError(
                f"'{plant_ref}' matches {len(hits)} plants — be more specific.\n"
                + hits[["name","fuel","capacity_mw"]].to_string()
            )

        total_cap = hits["capacity_mw"].sum()
        fuels_str = ", ".join(hits["fuel"].fillna("unknown").unique())
        comps_hit = hits["comp_id"].dropna().unique()
        affected_comp = int(comps_hit[0]) if len(comps_hit) > 0 else None

        action_desc = (
            f"RETIRE_PLANT: '{plant_ref}' match → {len(hits)} plant(s) | "
            f"fuel={fuels_str} | nameplate={total_cap:.0f} MW"
        )

        plants_mod = plants_mod[
            ~plants_mod["name"].fillna("").str.contains(plant_ref, case=False, regex=False)
        ].copy()

    # ─────────────────────────────────────────────────────────────────────
    elif atype == "ADD_DEMAND":
        delta_mw = float(action["demand_mw"])

        if "node_id" in action:
            target_nodes = [str(action["node_id"])]
            location_desc = f"node {action['node_id']}"
        elif "lat" in action and "lon" in action:
            lat, lon = float(action["lat"]), float(action["lon"])
            node_id, comp_id, dist_km = _attach_to_network(lat, lon, state)
            target_nodes  = [str(node_id)]
            affected_comp = comp_id
            location_desc = f"nearest node {node_id} ({dist_km:.1f} km)"
        elif "region" in action:
            region = action["region"]
            target_nodes  = _nodes_in_region(state, region)
            location_desc = f"region={region} ({len(target_nodes)} nodes)"
            if not target_nodes:
                raise ValueError(f"No nodes found in region '{region}'.")
        else:
            raise ValueError("ADD_DEMAND needs lat/lon, node_id, or region.")

        action_desc = (
            f"ADD_DEMAND: +{delta_mw:.0f} MW at {location_desc}"
        )

        old_nat   = DEMAND_SCENARIOS[scenario]["mw"]
        new_nat   = old_nat + delta_mw
        nat_override = new_nat

        # Renormalize weights: existing nodes keep proportional share of old_nat;
        # new demand delta_mw is added to target_nodes in proportion to their
        # existing weights (or equally if they have zero weight).
        old_total_weight = weights_mod["demand_weight"].sum()  # should be ~1.0

        target_mask   = weights_mod["node_id"].astype(str).isin(target_nodes)
        target_weight = weights_mod.loc[target_mask, "demand_weight"].sum()

        if target_weight == 0:
            # None of the target nodes have existing weight — split equally
            n_targets = max(len(target_nodes), 1)
            equal_add = delta_mw / n_targets / new_nat
            for tnode in target_nodes:
                tmask = weights_mod["node_id"].astype(str) == tnode
                if tmask.any():
                    weights_mod.loc[tmask, "demand_weight"] += equal_add
                else:
                    # Add a new row
                    tidx = state.nid_to_idx.get(tnode)
                    tcid = state.node_to_comp.get(tidx) if tidx is not None else None
                    weights_mod = pd.concat([weights_mod, pd.DataFrame([{
                        "node_id":      tnode,
                        "demand_weight": equal_add,
                        "comp_id":       tcid,
                    }])], ignore_index=True)
            warnings.append(
                f"Target node(s) had zero existing demand weight — "
                f"added new weight equally across {n_targets} node(s)."
            )
        else:
            # Scale target nodes' weights up to absorb the new delta_mw
            # New weight for target node i: w_i × old_nat/new_nat + (w_i/target_weight) × delta_mw/new_nat
            weights_mod["demand_weight"] = weights_mod.apply(
                lambda r: (
                    r["demand_weight"] * old_nat / new_nat
                    + (r["demand_weight"] / target_weight) * delta_mw / new_nat
                ) if str(r["node_id"]) in target_nodes else (
                    r["demand_weight"] * old_nat / new_nat
                ),
                axis=1,
            )

        # Refresh comp_id on weights after modification
        weights_mod["node_idx"] = weights_mod["node_id"].apply(
            lambda nid: state.nid_to_idx.get(str(nid))
        )
        weights_mod["comp_id"] = weights_mod["node_idx"].apply(
            lambda idx: state.node_to_comp.get(idx) if idx is not None else None
        )

        if affected_comp is None and "comp_id" in weights_mod.columns:
            mask = weights_mod["node_id"].astype(str).isin(target_nodes)
            cids = weights_mod.loc[mask, "comp_id"].dropna().unique()
            affected_comp = int(cids[0]) if len(cids) > 0 else None

    else:
        raise ValueError(f"Unknown action type '{atype}'. Use ADD_PLANT, RETIRE_PLANT, or ADD_DEMAND.")

    # ── After ─────────────────────────────────────────────────────────────
    after_df = compute_balance(
        state, scenario,
        plants_override=plants_mod,
        weights_override=weights_mod,
        national_mw_override=nat_override,
    )
    after_sys = after_df["balance_mw"].sum()

    # ── Build narrative ───────────────────────────────────────────────────
    delta_sys  = after_sys - before_sys
    sign_sys   = "improves" if delta_sys > 0 else "worsens"

    # Backbone (comp 0) comparison
    bb_before  = before_df.loc[0, "balance_mw"] if 0 in before_df.index else 0.0
    bb_after   = after_df.loc[0,  "balance_mw"] if 0 in after_df.index  else 0.0
    bb_delta   = bb_after - bb_before

    if affected_comp is not None and affected_comp != 0:
        comp_label = f"component {affected_comp} (isolated island, NOT backbone)"
        bb_note    = f"Backbone (comp 0) unchanged: {bb_before:+,.0f} MW → {bb_after:+,.0f} MW."
    else:
        comp_label = "backbone (comp 0)"
        bb_note    = ""

    if atype == "ADD_PLANT":
        fuel      = action["fuel"].lower()
        cap_mw    = float(action["capacity_mw"])
        av_factor = AVAIL[scenario].get(fuel, AVAIL[scenario]["unknown"])
        avail_mw  = cap_mw * av_factor
        node_id, _, dist_km = _attach_to_network(float(action["lat"]), float(action["lon"]), state)
        narrative = (
            f"Adding {cap_mw:.0f} MW {fuel} near ({action['lat']}, {action['lon']}) "
            f"snaps to node {node_id} ({dist_km:.1f} km), landing in {comp_label}. "
            f"Availability factor ({scenario}): {av_factor:.0%} → {avail_mw:.0f} MW available. "
            f"System balance {sign_sys}: {before_sys:+,.0f} MW → {after_sys:+,.0f} MW "
            f"(Δ {delta_sys:+,.0f} MW). {bb_note}"
        )
        if fuel == "solar":
            night_af = AVAIL["night_peak"]["solar"]
            narrative += (
                f" NOTE: At night_peak solar contributes {night_af:.0%} of nameplate "
                f"({cap_mw * night_af:.0f} MW) — run scenario='night_peak' to see that result."
            )

    elif atype == "RETIRE_PLANT":
        hits      = _find_plants(state, action["plant_ref"])  # re-fetch for narrative
        total_cap = hits["capacity_mw"].sum()
        narrative = (
            f"Retiring '{action['plant_ref']}' ({total_cap:.0f} MW nameplate) from {comp_label}. "
            f"System balance {sign_sys}: {before_sys:+,.0f} MW → {after_sys:+,.0f} MW "
            f"(Δ {delta_sys:+,.0f} MW). "
            f"Backbone (comp 0): {bb_before:+,.0f} MW → {bb_after:+,.0f} MW (Δ {bb_delta:+,.0f} MW)."
        )

    else:  # ADD_DEMAND
        delta_mw    = float(action["demand_mw"])
        loc_str     = (action.get("node_id") or action.get("region")
                       or "({},{})".format(action.get("lat"), action.get("lon")))
        narrative = (
            f"Adding {delta_mw:.0f} MW demand at {loc_str} "
            f"(national total: {DEMAND_SCENARIOS[scenario]['mw']:,} → "
            f"{(nat_override or DEMAND_SCENARIOS[scenario]['mw']):,.0f} MW). "
            f"System balance {sign_sys}: {before_sys:+,.0f} MW → {after_sys:+,.0f} MW "
            f"(Δ {delta_sys:+,.0f} MW). {bb_note}"
        )

    return ScenarioResult(
        action_desc=action_desc,
        scenario=scenario,
        before=before_df,
        after=after_df,
        delta_system=delta_sys,
        before_sys=before_sys,
        after_sys=after_sys,
        affected_comp=affected_comp,
        narrative=narrative,
        warnings=warnings,
    )


# ══════════════════════════════════════════════════════════════════════════
# PRETTY PRINTER
# ══════════════════════════════════════════════════════════════════════════

def print_result(res: ScenarioResult, show_full_table: bool = False) -> None:
    w = 68
    print(f"\n{'═' * w}")
    print(f"SCENARIO  : {res.action_desc}")
    print(f"TIME CTX  : {res.scenario.upper()} — {DEMAND_SCENARIOS[res.scenario]['time']}")
    print(f"{'═' * w}")

    if res.warnings:
        for warn in res.warnings:
            print(f"  ⚠  {warn}")
        print()

    # System totals
    nat_mw = DEMAND_SCENARIOS[res.scenario]["mw"]
    print(f"  {'':30} {'BEFORE':>12}  {'AFTER':>12}  {'DELTA':>10}")
    print(f"  {'-'*65}")
    print(f"  {'System available gen (MW)':30} "
          f"{res.before['total_avail_mw'].sum():>12,.0f}  "
          f"{res.after['total_avail_mw'].sum():>12,.0f}  "
          f"{res.after['total_avail_mw'].sum()-res.before['total_avail_mw'].sum():>+10,.0f}")
    print(f"  {'System demand (MW)':30} "
          f"{res.before['demand_mw'].sum():>12,.0f}  "
          f"{res.after['demand_mw'].sum():>12,.0f}  "
          f"{res.after['demand_mw'].sum()-res.before['demand_mw'].sum():>+10,.0f}")
    print(f"  {'System balance (MW)':30} "
          f"{res.before_sys:>12,.0f}  "
          f"{res.after_sys:>12,.0f}  "
          f"{res.delta_system:>+10,.0f}")

    # Backbone
    if 0 in res.before.index:
        bb_b = res.before.loc[0, "balance_mw"]
        bb_a = res.after.loc[0,  "balance_mw"]
        bb_d = bb_a - bb_b
        print(f"  {'Backbone (comp 0) balance':30} "
              f"{bb_b:>12,.0f}  {bb_a:>12,.0f}  {bb_d:>+10,.0f}")

    # Affected component (if different from backbone)
    if res.affected_comp is not None and res.affected_comp != 0:
        cid = res.affected_comp
        if cid in res.before.index:
            cb_b = res.before.loc[cid, "balance_mw"]
            cb_a = res.after.loc[cid,  "balance_mw"]
            region = res.before.loc[cid, "region"]
            print(f"  {f'Affected comp {cid} ({region})':30} "
                  f"{cb_b:>12,.0f}  {cb_a:>12,.0f}  {cb_a - cb_b:>+10,.0f}")

    print(f"\n  SUMMARY: {res.narrative}")

    if show_full_table:
        sig = res.after[(res.after["total_avail_mw"] > 0) | (res.after["demand_mw"] > 0)]
        print(f"\n  Full table ({len(sig)} components with gen or demand > 0):")
        print(sig[["n_nodes","region","total_avail_mw","demand_mw","balance_mw","status"]]
              .to_string())


# ══════════════════════════════════════════════════════════════════════════
# DEMO: 3 EXAMPLE SCENARIOS
# ══════════════════════════════════════════════════════════════════════════

def main():
    print("Loading baseline state...")
    state = load_baseline()

    before_df  = compute_balance(state, "peak")
    before_sys = before_df["balance_mw"].sum()
    bb_before  = before_df.loc[0, "balance_mw"]
    nat_mw     = DEMAND_SCENARIOS["peak"]["mw"]

    print(f"\nBASELINE (peak scenario, {nat_mw:,} MW national demand):")
    print(f"  System balance   : {before_sys:+,.0f} MW")
    print(f"  Backbone balance : {bb_before:+,.0f} MW  [{before_df.loc[0,'status']}]")
    print(f"  (source: Step 8 — energy balance, not power-flow)")

    # ──────────────────────────────────────────────────────────────────────
    # Scenario A: Add 500 MW solar near Multan (evening peak then night peak)
    # ──────────────────────────────────────────────────────────────────────
    solar_action = {
        "type":        "ADD_PLANT",
        "fuel":        "solar",
        "capacity_mw": 500,
        "lat":         30.19,
        "lon":         71.47,
        "name":        "Proposed Multan Solar Park (500 MW)",
    }

    print("\n" + "─"*68)
    print("SCENARIO A  —  Add 500 MW solar near Multan")
    print("─"*68)

    r_day   = apply_scenario(state, solar_action, scenario="peak")
    r_night = apply_scenario(state, solar_action, scenario="night_peak")

    print_result(r_day)

    # Night peak comparison (focused on the solar = 0 point)
    night_nat = DEMAND_SCENARIOS["night_peak"]["mw"]
    night_before_sys = compute_balance(state, "night_peak")["balance_mw"].sum()
    night_after_sys  = r_night.after_sys
    print(f"\n  NIGHT-PEAK CONTRAST ({night_nat:,} MW demand, Jan ~20:00):")
    print(f"    Solar availability at night_peak : 0%  — ZERO contribution")
    print(f"    System balance before : {night_before_sys:+,.0f} MW")
    print(f"    System balance after  : {night_after_sys:+,.0f} MW  (unchanged)")
    print(f"    Delta                 : +0 MW  (500 MW nameplate = 0 MW at night)")
    print(f"\n  TAKEAWAY: the FY25 summer peak is now ~23:00, so solar = 0 MW at BOTH")
    print(f"  peaks and cannot reduce either deficit; its effect shows only in the")
    print(f"  average scenario. For peak reliability, pair solar with storage or flexible thermal.")

    # ──────────────────────────────────────────────────────────────────────
    # Scenario B: Retire Bin Qasim Power Plant (gas, 2,355 MW, near Karachi)
    # ──────────────────────────────────────────────────────────────────────
    retire_action = {
        "type":      "RETIRE_PLANT",
        "plant_ref": "Bin Qasim",
    }

    print("\n" + "─"*68)
    print("SCENARIO B  —  Retire Bin Qasim Power Plant (gas, ~2,355 MW, Karachi)")
    print("─"*68)

    hits = _find_plants(state, "Bin Qasim")
    av   = AVAIL["peak"].get("gas", 0.60)
    print(f"  Matched plant(s):")
    print(hits[["name","fuel","capacity_mw","snap_dist_km"]].to_string(index=False))
    print(f"  Availability factor (peak, gas): {av:.0%}")
    print(f"  Available MW being retired: {hits['capacity_mw'].sum() * av:,.0f} MW")

    r_retire = apply_scenario(state, retire_action, scenario="peak")
    print_result(r_retire)

    # ──────────────────────────────────────────────────────────────────────
    # Scenario C: Add 1,000 MW wind near Jhimpir corridor (Sindh)
    # ──────────────────────────────────────────────────────────────────────
    wind_action = {
        "type":        "ADD_PLANT",
        "fuel":        "wind",
        "capacity_mw": 1_000,
        "lat":         24.93,
        "lon":         67.73,
        "name":        "Jhimpir Wind Extension (1,000 MW)",
    }

    print("\n" + "─"*68)
    print("SCENARIO C  —  Add 1,000 MW wind near Jhimpir corridor (Sindh)")
    print("─"*68)
    print("  Jhimpir is Pakistan's primary wind corridor; existing ~600 MW already there.")

    r_wind_peak = apply_scenario(state, wind_action, scenario="peak")
    r_wind_avg  = apply_scenario(state, wind_action, scenario="average")

    print_result(r_wind_peak)

    av_avg = AVAIL["average"]["wind"]
    avail_avg = 1_000 * av_avg
    avg_before = compute_balance(state, "average")["balance_mw"].sum()
    avg_after  = r_wind_avg.after_sys
    print(f"\n  AVERAGE-DEMAND CONTEXT:")
    print(f"    Wind availability (average): {av_avg:.0%} → {avail_avg:.0f} MW available")
    print(f"    System balance: {avg_before:+,.0f} → {avg_after:+,.0f} MW  "
          f"(Δ {avg_after - avg_before:+,.0f} MW)")
    print(f"    Wind is more consistent than solar but still capacity-factor limited.")

    # ──────────────────────────────────────────────────────────────────────
    # Summary table
    # ──────────────────────────────────────────────────────────────────────
    print(f"\n{'═' * 68}")
    print(f"COMPARISON TABLE  (all scenarios vs baseline, peak unless noted)")
    print(f"{'═' * 68}")
    print(f"  {'Scenario':<42} {'Sys balance':>12}  {'Δ vs baseline':>14}")
    print(f"  {'-'*70}")
    rows = [
        ("Baseline (peak, 29,201 MW)",         before_sys,         0.0),
        ("A1: +500 MW solar Multan (peak ~23:00)", r_day.after_sys, r_day.delta_system),
        ("A2: +500 MW solar Multan (night)",    night_after_sys,    0.0),
        ("B:  Retire Bin Qasim 2,355 MW gas",  r_retire.after_sys, r_retire.delta_system),
        ("C1: +1,000 MW wind Jhimpir (peak)",  r_wind_peak.after_sys, r_wind_peak.delta_system),
        ("C2: +1,000 MW wind Jhimpir (avg)",   r_wind_avg.after_sys,  r_wind_avg.delta_system),
    ]
    for label, bal, delta in rows:
        flag = "← baseline" if delta == 0.0 and "Baseline" in label else ""
        flag = "(unchanged)" if delta == 0.0 and "night" in label else flag
        print(f"  {label:<42} {bal:>+12,.0f}  {delta:>+13,.0f}  {flag}")

    print(f"\n  All figures: energy balance (MW available vs MW demanded per component).")
    print(f"  Does NOT capture: line congestion, AC flow, T&D losses (~18% in Pakistan),")
    print(f"  merit-order dispatch, or inter-component transfer. (Step 10+: power-flow.)")
    print(f"\nStep 9 complete.")


if __name__ == "__main__":
    main()
