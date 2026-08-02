"""
build_demand_scaling.py — Step 7a: Pakistan demand magnitude + spatial allocation

Outputs
-------
data/clean/pk_scaled_demand_sample.csv
    A one-week sample of the Bangladesh demand profile rescaled to Pakistani MW,
    with provenance labels in every column name and a header comment.

data/clean/pk_spatial_weights.csv
    One row per OSM network node with the share of national demand allocated to
    that node based on PTGM city-population proximity.
    Weights sum to 1.0.

Data provenance (printed and embedded in outputs)
-------------------------------------------------
  NATIONAL SCALE  : measured — NPCC hourly (FY25 peak) + PER-2025 (annual sales)
                    (peak 29,201 MW, 20-Jun-2025 ~23:00; annual sales 110,000 GWh FY24)
  TEMPORAL SHAPE  : proxy — Bangladesh national grid (NTDC hourly load 2015-2025)
                    Shape is approximate; absolute MW derived from PK anchors only
  SPATIAL SPLIT   : estimated — PTGM 2015 city-population proximity to substations
                    (272 Pakistani cities; 43.3M people mapped to OSM grid nodes)
"""

import math
import numpy as np
import pandas as pd
from pyproj import Transformer
from scipy.spatial import cKDTree

# ── Pakistani demand anchors (all measured, cited) ─────────────────────────

PK_ANCHORS = {
    # Source: NPCC hourly computed demand (permissioned, via ISMO), FY2024-25 max
    "peak_mw": 29_201,
    "peak_source": "NPCC hourly FY2024-25 max, 20-Jun-2025 23:00 (evening peak); FY24 was 30,150 MW (PER-2025 p.36)",

    # Source: Pakistan Electricity Review 2025, p.4 (110,000 GWh sold ÷ 8,760 h)
    "annual_gwh_sold": 110_000,
    "mean_mw": round(110_000_000 / 8_760),          # = 12,557 MW
    "mean_source": "PER-2025 p.4 — NEPRA State of Industry; FY24 total electricity sold",

    # Source: IGCEP 2024-34, Table 4-7 (Medium scenario)
    "igcep_medium_peak_fy2324_mw": 28_563,
    "igcep_medium_peak_fy3334_mw": 42_708,
    "igcep_source": "IGCEP-2024 Table 4-7 — NTDC Medium demand scenario",

    # Source: TSEP 2024-34 p.49 Table 5-8
    "winter_peak_jan2027_ntdc_mw": 15_927,
    "winter_source": "TSEP-2024 p.49 Table 5-8 — NTDC+DISCOs winter peak load-flow (Jan 2027)",
}

# Bangladesh LSTM scaler parameters (trained in Step 6, saved in models/lstm_demand_model.pt)
BD_MEAN = 7_770.3   # MW — clean training data mean
BD_STD  = 2_023.3   # MW — clean training data std
BD_LO   = 1_500     # MW — lower filter used in Step 6
BD_HI   = 18_000    # MW — upper filter used in Step 6

TRANSFORMER = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True)


# ═══════════════════════════════════════════════════════════════════════════
# PART 1 — NATIONAL SCALING FUNCTION
# ═══════════════════════════════════════════════════════════════════════════

def compute_bd_peak_ref(bd_series: pd.Series) -> float:
    """99th-percentile of clean Bangladesh demand — used as reference peak."""
    clean = bd_series[(bd_series >= BD_LO) & (bd_series <= BD_HI)]
    return float(clean.quantile(0.99))


def scale_to_pakistan(
    bd_demand_mw: np.ndarray,
    bd_peak_ref_mw: float,
    pk_mean_mw: float  = PK_ANCHORS["mean_mw"],
    pk_peak_mw: float  = PK_ANCHORS["peak_mw"],
) -> np.ndarray:
    """
    Affine rescaling that maps the Bangladesh temporal shape to Pakistani MW.

    Transform: PK_x = (BD_x - BD_mean) / (BD_peak_ref - BD_mean)
                       × (PK_peak - PK_mean) + PK_mean

    Properties
    ----------
    - When BD_x == BD_mean  →  PK_x == PK_mean   (mean is preserved exactly)
    - When BD_x == BD_p99   →  PK_x == PK_peak   (peak is matched at p99 level)
    - Linear everywhere else; shape is identical to input

    Data sources
    ------------
    pk_mean_mw : PER-2025 p.4 (110,000 GWh FY24 ÷ 8,760 h)
    pk_peak_mw : PER-2025 p.36 (Aug-2024 actual national peak)
    bd_peak_ref: 99th-percentile of clean Bangladesh historical demand
    """
    bd = np.asarray(bd_demand_mw, dtype=float)
    bd_range = bd_peak_ref_mw - BD_MEAN          # denominator
    pk_range = pk_peak_mw    - pk_mean_mw         # numerator scale
    pk = (bd - BD_MEAN) / bd_range * pk_range + pk_mean_mw
    return pk


def print_scaling_stats(bd_clean: np.ndarray, pk: np.ndarray) -> None:
    stats = {
        "mean":  (float(bd_clean.mean()),  float(pk.mean())),
        "std":   (float(bd_clean.std()),   float(pk.std())),
        "p05":   (float(np.percentile(bd_clean, 5)),  float(np.percentile(pk, 5))),
        "p50":   (float(np.percentile(bd_clean, 50)), float(np.percentile(pk, 50))),
        "p95":   (float(np.percentile(bd_clean, 95)), float(np.percentile(pk, 95))),
        "p99":   (float(np.percentile(bd_clean, 99)), float(np.percentile(pk, 99))),
        "max":   (float(bd_clean.max()),   float(pk.max())),
    }
    print(f"\n{'Stat':<8}  {'Bangladesh (MW)':>18}  {'Pakistan scaled (MW)':>22}")
    print("-" * 54)
    for label, (b, p) in stats.items():
        print(f"{label:<8}  {b:>18,.1f}  {p:>22,.1f}")


# ═══════════════════════════════════════════════════════════════════════════
# PART 2 — SPATIAL ALLOCATION
# ═══════════════════════════════════════════════════════════════════════════

def build_spatial_weights(
    # NOTE: nodes.csv is the OSM-derived geographic network — used here only
    # as spatial anchor points for demand allocation, which is a valid use.
    # It is NOT electrical topology (see analysis/topology_gate_check.md and
    # src/build_network.py header); do not use it for connectivity claims.
    nodes_path:  str = "data/clean/nodes.csv",
    cities_path: str = "data/external/ptgm/ptgm_cities.csv",
    ptgm_path:   str = "data/external/ptgm/ptgm_nodes.csv",
) -> pd.DataFrame:
    """
    Allocate national demand to OSM network nodes using PTGM city populations.

    Method
    ------
    1. Each PTGM city is already assigned to a PTGM substation (ptgm_cities.csv,
       column closest_substation_index).  We respect that assignment.
    2. Each PTGM substation is matched to the nearest OSM network node by
       geodesic distance (projected to EPSG:32642, search radius = 200 km).
    3. City population is accumulated on the matched OSM node.
    4. Nodes with no city within range get weight = 0.
    5. All weights are divided by the total to ensure sum == 1.0.

    Data sources
    ------------
    PTGM city populations : PTGM 2015 dataset (proggy/ptgm) — 272 Pakistani cities
    PTGM substations      : PTGM 2015 dataset — 35 substation nodes
    OSM network nodes     : data/clean/nodes.csv — 3,887 nodes (Step 3c output)
    """
    nodes  = pd.read_csv(nodes_path)
    cities = pd.read_csv(cities_path)
    ptgm   = pd.read_csv(ptgm_path)

    # -- Project everything to metric CRS ---------------------------------
    n_east, n_north = TRANSFORMER.transform(nodes["longitude"].values,
                                            nodes["latitude"].values)
    xy_nodes = np.column_stack([n_east, n_north])
    node_tree = cKDTree(xy_nodes)

    # PTGM substations (exclude plant rows — they have no demand allocation)
    ptgm_subs = ptgm[ptgm["type"] == "substation"].copy()
    s_east, s_north = TRANSFORMER.transform(ptgm_subs["lon"].values,
                                            ptgm_subs["lat"].values)
    xy_subs = np.column_stack([s_east, s_north])

    # Match each PTGM substation → nearest OSM network node (≤200 km)
    MAX_DIST_M = 200_000
    sub_dists, sub_idxs = node_tree.query(xy_subs, k=1)
    ptgm_sub_to_osm = {}   # ptgm nid → (osm_node_idx, dist_km)
    for i, row in enumerate(ptgm_subs.itertuples()):
        d = sub_dists[i]
        if d <= MAX_DIST_M:
            ptgm_sub_to_osm[row.nid] = (sub_idxs[i], round(d / 1000, 2))

    # Accumulate city population onto OSM node index
    node_pop = np.zeros(len(nodes), dtype=float)
    unmatched_cities = 0

    for _, city in cities.iterrows():
        ptgm_sid = int(city["closest_substation_index"])
        if ptgm_sid not in ptgm_sub_to_osm:
            unmatched_cities += 1
            continue
        osm_idx, _ = ptgm_sub_to_osm[ptgm_sid]
        node_pop[osm_idx] += float(city["population"])

    total_pop = node_pop.sum()
    weights   = node_pop / total_pop if total_pop > 0 else node_pop

    result = nodes[["node_id", "longitude", "latitude", "type"]].copy()
    result["population_ptgm"]  = node_pop
    result["demand_weight"]    = weights

    # Provenance labels as columns
    result["scale_source"]   = "measured (NEPRA/NTDC, PER-2025 p.4 + p.36)"
    result["shape_source"]   = "proxy (Bangladesh NTDC hourly load 2015-2025)"
    result["spatial_source"] = "estimated (PTGM 2015 city-population proximity)"

    print(f"\nSpatial allocation:")
    print(f"  PTGM substations          : {len(ptgm_subs)}")
    print(f"  Matched to OSM nodes      : {len(ptgm_sub_to_osm)} "
          f"/ {len(ptgm_subs)} (all within 200 km)")
    print(f"  Cities allocated          : {len(cities) - unmatched_cities} / {len(cities)}")
    print(f"  Unmatched cities          : {unmatched_cities}")
    print(f"  Total population mapped   : {total_pop:,.0f}")
    print(f"  Nodes with nonzero weight : {(weights > 0).sum()} / {len(nodes)}")
    print(f"  Weight sum (should be 1)  : {weights.sum():.6f}")

    return result


# ═══════════════════════════════════════════════════════════════════════════
# MAIN
# ═══════════════════════════════════════════════════════════════════════════

print("=" * 65)
print("STEP 7a — PAKISTAN DEMAND SCALING + SPATIAL ALLOCATION")
print("=" * 65)

# ── Print anchors used ────────────────────────────────────────────────────
print(f"""
Pakistani demand anchors (all MEASURED, citable):
  National peak  : {PK_ANCHORS['peak_mw']:,} MW
                   {PK_ANCHORS['peak_source']}
  Annual mean    : {PK_ANCHORS['mean_mw']:,} MW
                   (= {PK_ANCHORS['annual_gwh_sold']:,} GWh ÷ 8,760 h)
                   {PK_ANCHORS['mean_source']}
  IGCEP medium   : {PK_ANCHORS['igcep_medium_peak_fy2324_mw']:,} MW (FY23-24) → {PK_ANCHORS['igcep_medium_peak_fy3334_mw']:,} MW (FY33-34)
                   {PK_ANCHORS['igcep_source']}
  Winter peak    : {PK_ANCHORS['winter_peak_jan2027_ntdc_mw']:,} MW (NTDC+DISCOs, Jan-2027)
                   {PK_ANCHORS['winter_source']}

Temporal shape source (APPROXIMATION / PROXY):
  Bangladesh NTDC hourly load, Apr 2015 – Jun 2025
  Scaler: mean={BD_MEAN:,.1f} MW, std={BD_STD:,.1f} MW (from Step 6 LSTM training)
  ⚠ Shape transfers; absolute MW from PK anchors only.
""")

# ── Load Bangladesh demand ────────────────────────────────────────────────
bd_df   = pd.read_csv("data/clean/bd_demand_weather_ml.csv", parse_dates=["datetime"])
bd_all  = bd_df["demand_mw"].values
bd_valid = bd_df.loc[
    bd_df["demand_mw"].between(BD_LO, BD_HI), "demand_mw"
].values

bd_peak_ref = compute_bd_peak_ref(bd_df["demand_mw"])
print(f"Bangladesh clean data: {len(bd_valid):,} rows (after {BD_LO}–{BD_HI} MW filter)")
print(f"  BD mean (scaler)  : {BD_MEAN:,.1f} MW")
print(f"  BD p99 (peak ref) : {bd_peak_ref:,.1f} MW")

# ── Apply scaling to clean subset ─────────────────────────────────────────
pk_valid = scale_to_pakistan(bd_valid, bd_peak_ref)

print(f"\nBefore/after rescaling (clean BD rows → Pakistan scale):")
print_scaling_stats(bd_valid, pk_valid)

# ── Save one-week sample (first full week of test set) ────────────────────
bd_df_clean = bd_df[bd_df["demand_mw"].between(BD_LO, BD_HI)].copy().reset_index(drop=True)
sample = bd_df_clean.iloc[:168].copy()   # first 168 clean rows ≈ 1 week

sample["bd_demand_mw_proxy_shape"]  = sample["demand_mw"]
sample["pk_demand_mw_scaled"]       = scale_to_pakistan(
    sample["demand_mw"].values, bd_peak_ref
)
sample["scale_source"]   = "measured (NEPRA/NTDC, PER-2025 p.4+p.36)"
sample["shape_source"]   = "proxy (Bangladesh NTDC hourly load)"
sample["spatial_source"] = "n/a — national total"

sample = sample[["datetime",
                 "bd_demand_mw_proxy_shape",
                 "pk_demand_mw_scaled",
                 "scale_source", "shape_source", "spatial_source"]]
sample.to_csv("data/clean/pk_scaled_demand_sample.csv", index=False)
print(f"\nSaved 168-row sample → data/clean/pk_scaled_demand_sample.csv")

# ── Build spatial weights ─────────────────────────────────────────────────
print("\n" + "=" * 65)
print("SPATIAL DEMAND ALLOCATION (PTGM population → OSM network nodes)")
print("=" * 65)

weights_df = build_spatial_weights()

out_path = "data/clean/pk_spatial_weights.csv"
weights_df.to_csv(out_path, index=False)
print(f"\nSaved {len(weights_df):,} rows → {out_path}")

# ── Top-10 nodes by demand weight ─────────────────────────────────────────
top10 = (weights_df[weights_df["demand_weight"] > 0]
         .nlargest(10, "demand_weight")
         [["node_id", "longitude", "latitude", "type",
           "population_ptgm", "demand_weight"]]
         .copy())
top10["demand_weight_pct"] = top10["demand_weight"] * 100
top10["pop_m"] = top10["population_ptgm"] / 1e6

print(f"\n{'='*65}")
print("TOP 10 NODES BY ALLOCATED DEMAND SHARE")
print(f"(spatial_source: PTGM 2015 city-population proximity)")
print(f"{'='*65}")
print(f"\n{'Rank':<5} {'node_id':<30} {'Lat':>7} {'Lon':>7} {'Pop (M)':>9} {'Weight %':>9}")
print("-" * 65)
for rank, (_, row) in enumerate(top10.iterrows(), 1):
    nid = str(row["node_id"])[:28]
    print(f"{rank:<5} {nid:<30} {row['latitude']:>7.3f} {row['longitude']:>7.3f} "
          f"{row['pop_m']:>9.3f} {row['demand_weight_pct']:>8.2f}%")

top10_total = top10["demand_weight_pct"].sum()
print(f"\nTop-10 nodes combined : {top10_total:.1f}% of national demand")

# ── Sanity check: provincial population shares ────────────────────────────
cities = pd.read_csv("data/external/ptgm/ptgm_cities.csv")
prov = cities.groupby("province")["population"].sum()
prov_pct = (prov / prov.sum() * 100).sort_values(ascending=False)
print(f"\nPTGM provincial population shares (sanity reference):")
for prov_name, pct in prov_pct.items():
    print(f"  {prov_name:<15}: {pct:.1f}%")
print(f"  (Note: PTGM covers {prov.sum()/1e6:.1f}M people — 2015 census excerpt)")

# ── Final summary box ─────────────────────────────────────────────────────
print(f"""
{'='*65}
SUMMARY
{'='*65}
National demand (MEASURED):
  Annual mean  : {PK_ANCHORS['mean_mw']:,} MW  ← PER-2025 FY24
  Peak (actual): {PK_ANCHORS['peak_mw']:,} MW  ← PER-2025 Aug-2024
  Summer/winter ratio: ~1.6 ×  ← derived from TSEP 2024 spot-year data

After scaling (Bangladesh shape → Pakistan MW):
  Scaled mean  : {pk_valid.mean():,.0f} MW  (target: {PK_ANCHORS['mean_mw']:,} MW)
  Scaled p99   : {np.percentile(pk_valid, 99):,.0f} MW  (target peak: {PK_ANCHORS['peak_mw']:,} MW)
  Scaled p05   : {np.percentile(pk_valid, 5):,.0f} MW  (proxy winter trough)

Spatial weights (ESTIMATED from PTGM 2015):
  Nodes with nonzero weight: {(weights_df['demand_weight'] > 0).sum()} / {len(weights_df):,}
  Outputs: data/clean/pk_spatial_weights.csv
           data/clean/pk_scaled_demand_sample.csv

Provenance labels (embedded in all output CSVs):
  scale_source   = "measured (NEPRA/NTDC, PER-2025 p.4+p.36)"
  shape_source   = "proxy (Bangladesh NTDC hourly load 2015-2025)"
  spatial_source = "estimated (PTGM 2015 city-population proximity)"
{'='*65}
Step 7a complete. Next: Step 7b — wire scaling into the LSTM inference path.
""")
