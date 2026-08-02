"""
build_plant_layer.py — Steps 4c and 5

Step 4c: Build plants_master.csv from OpenGridPK generation.geojson.
         Cross-check against old plants_clean.csv; report discrepancies.

Step 5:  Attach each plant to its nearest network node.
         Report MW in the largest component vs stranded by fuel type.

Files written:
  data/clean/plants_master.csv   — 231 plants from OpenGridPK, source labelled
  (plants_clean.csv is kept as-is; we don't overwrite it)
"""

import json
import math

import numpy as np
import pandas as pd
import networkx as nx
from pyproj import Transformer, Geod
from scipy.spatial import cKDTree

TRANSFORMER = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True)
GEOD        = Geod(ellps="WGS84")

# ═══════════════════════════════════════════════════════════════════════════════
# STEP 4c — Build plants_master.csv
# ═══════════════════════════════════════════════════════════════════════════════

print("=" * 65)
print("STEP 4c — BUILD PLANTS MASTER LIST")
print("=" * 65)

# ── Load OpenGridPK generation layer ─────────────────────────────────────────

with open("data/external/opengridpk/generation.geojson") as f:
    gen_feats = json.load(f)["features"]

ogpk_rows = []
for feat in gen_feats:
    p   = feat["properties"]
    lon, lat = feat["geometry"]["coordinates"][:2]
    ogpk_rows.append({
        "name"       : p.get("name") or "",
        "capacity_mw": p.get("capacity_mw"),      # float or None
        "fuel"       : p.get("plant_source") or "",
        "lat"        : lat,
        "lon"        : lon,
        "osm_id"     : str(p.get("osm_id", "")),
        "source"     : "opengridpk",
    })

master_df = pd.DataFrame(ogpk_rows)
master_df.to_csv("data/clean/plants_master.csv", index=False)

print(f"\nOpenGridPK generation plants: {len(master_df)}")
print(f"  With capacity_mw : {master_df['capacity_mw'].notna().sum()}")
total_cap = master_df["capacity_mw"].sum()
print(f"  Total capacity   : {total_cap:,.0f} MW")
print(f"\nCapacity by fuel (OpenGridPK):")
fuel_cap = (master_df.groupby("fuel")["capacity_mw"]
              .agg(count="count", total_mw="sum")
              .sort_values("total_mw", ascending=False))
print(fuel_cap.to_string())
print(f"\nSaved data/clean/plants_master.csv")

# ── Load old plants_clean.csv ─────────────────────────────────────────────────

old_df = pd.read_csv("data/clean/plants_clean.csv")
print(f"\nOld plants_clean.csv: {len(old_df)} plants")
print(f"  Columns: {list(old_df.columns)}")

# Normalise column names for comparison
def norm_cols(df):
    """Return lowercase-stripped name, capacity, lat, lon columns."""
    col_map = {}
    for c in df.columns:
        cl = c.lower().strip()
        if "name" in cl:                      col_map[c] = "name"
        elif "capacity" in cl or "mw" in cl:  col_map[c] = "capacity_mw"
        elif cl in ("lat","latitude"):         col_map[c] = "lat"
        elif cl in ("lon","long","longitude"): col_map[c] = "lon"
        elif "fuel" in cl or "type" in cl:    col_map[c] = "fuel"
    return df.rename(columns=col_map)

old_n = norm_cols(old_df)

# ── Spatial match: for each old plant, find nearest OpenGridPK plant ──────────

east_m, north_m = TRANSFORMER.transform(master_df["lon"].values, master_df["lat"].values)
east_o, north_o = TRANSFORMER.transform(old_n["lon"].values, old_n["lat"].values)
xy_master = np.column_stack([east_m, north_m])
xy_old    = np.column_stack([east_o, north_o])

tree_master = cKDTree(xy_master)
dists, idxs = tree_master.query(xy_old, k=1)

MATCH_RADIUS_M = 5000   # 5 km

print(f"\n{'='*65}")
print("CROSS-CHECK: plants_clean.csv vs OpenGridPK (match radius = 5 km)")
print(f"{'='*65}")

unmatched_old = []
cap_discrepancies = []
matched_count = 0

for i, (row_old, dist, mi) in enumerate(zip(old_n.itertuples(), dists, idxs)):
    old_name = getattr(row_old, "name", f"row_{i}")
    old_cap  = getattr(row_old, "capacity_mw", None)

    if dist > MATCH_RADIUS_M:
        unmatched_old.append({
            "old_name"   : old_name,
            "old_cap_mw" : old_cap,
            "nearest_km" : round(dist / 1000, 1),
        })
        continue

    matched_count += 1
    ogpk_row = master_df.iloc[mi]
    ogpk_cap = ogpk_row["capacity_mw"]
    ogpk_name = ogpk_row["name"]

    # Flag capacity discrepancy > 10 %
    if old_cap and ogpk_cap and old_cap > 0:
        ratio = abs(ogpk_cap - old_cap) / old_cap
        if ratio > 0.10:
            cap_discrepancies.append({
                "old_name"    : old_name,
                "old_cap_mw"  : old_cap,
                "ogpk_name"   : ogpk_name,
                "ogpk_cap_mw" : ogpk_cap,
                "pct_diff"    : round(ratio * 100, 1),
                "dist_km"     : round(dist / 1000, 2),
            })

print(f"\nMatched within 5 km      : {matched_count} / {len(old_df)}")
print(f"Unmatched (no plant within 5 km): {len(unmatched_old)}")

if cap_discrepancies:
    disc_df = pd.DataFrame(cap_discrepancies).sort_values("pct_diff", ascending=False)
    print(f"\nCapacity discrepancies > 10% ({len(disc_df)} plants):")
    print(disc_df.to_string(index=False))
else:
    print("\nNo capacity discrepancies > 10% found.")

if unmatched_old:
    um_df = pd.DataFrame(unmatched_old).sort_values("nearest_km")
    print(f"\nPlants in plants_clean.csv with no OpenGridPK match within 5 km:")
    print(um_df.to_string(index=False))

# Plants in OpenGridPK not matched by anything in old list
matched_ogpk_idxs = set(idxs[dists <= MATCH_RADIUS_M])
unmatched_ogpk = master_df[~master_df.index.isin(matched_ogpk_idxs)]
n_with_cap = unmatched_ogpk["capacity_mw"].notna().sum()
print(f"\nOpenGridPK plants with no match in plants_clean.csv: "
      f"{len(unmatched_ogpk)} ({n_with_cap} have capacity data)")
print(f"  Total capacity in OpenGridPK-only plants: "
      f"{unmatched_ogpk['capacity_mw'].sum():,.0f} MW")
top_new = (unmatched_ogpk[unmatched_ogpk["capacity_mw"].notna()]
           .nlargest(10, "capacity_mw")[["name","capacity_mw","fuel"]])
if len(top_new):
    print(f"  Top 10 by capacity:")
    print(top_new.to_string(index=False))

# ═══════════════════════════════════════════════════════════════════════════════
# STEP 5 — ATTACH PLANTS TO NETWORK NODES
# ═══════════════════════════════════════════════════════════════════════════════

print(f"\n{'='*65}")
print("STEP 5 — ATTACH PLANTS TO NETWORK NODES")
print(f"{'='*65}")

# ── Load final nodes and edges ────────────────────────────────────────────────

# NOTE: OSM-derived geographic network — used here to attach plants to their
# nearest mapped node, a valid spatial use. NOT electrical topology (parallels
# collapsed, 360 components); no connectivity/N-1/fragility conclusions should
# be drawn from it. See analysis/topology_gate_check.md.
nodes_df = pd.read_csv("data/clean/nodes.csv")
edges_df  = pd.read_csv("data/clean/edges.csv")

print(f"\nNetwork: {len(nodes_df):,} nodes, {len(edges_df):,} edges")

# Project all nodes
east_nd, north_nd = TRANSFORMER.transform(
    nodes_df["longitude"].values, nodes_df["latitude"].values
)
xy_nd = np.column_stack([east_nd, north_nd])
node_tree = cKDTree(xy_nd)

# ── Build final graph and find components ─────────────────────────────────────

nid_to_idx = {nid: i for i, nid in enumerate(nodes_df["node_id"])}
G = nx.Graph()
G.add_nodes_from(range(len(nodes_df)))
for _, row in edges_df.iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    if fn is not None and tn is not None:
        G.add_edge(fn, tn)

comps   = list(nx.connected_components(G))
n_comps = len(comps)
largest = max(comps, key=len)
print(f"Graph: {n_comps} components, largest has {len(largest):,} nodes")

# ── Snap each plant to nearest node ──────────────────────────────────────────

FLAG_KM = 5.0

east_p, north_p = TRANSFORMER.transform(master_df["lon"].values, master_df["lat"].values)
xy_plants = np.column_stack([east_p, north_p])
p_dists, p_idxs = node_tree.query(xy_plants, k=1)

master_df = master_df.copy()
master_df["nearest_node_id"]  = [nodes_df.iloc[i]["node_id"] for i in p_idxs]
master_df["snap_dist_km"]     = [round(d / 1000, 3) for d in p_dists]
master_df["in_largest_comp"]  = [p_idxs[i] in largest for i in range(len(master_df))]
master_df["snap_flagged"]     = master_df["snap_dist_km"] > FLAG_KM

print(f"\nPlant attachment results:")
print(f"  Total plants            : {len(master_df)}")
print(f"  In largest component    : {master_df['in_largest_comp'].sum()}")
print(f"  In smaller fragments    : {(~master_df['in_largest_comp']).sum()}")
print(f"  Flagged (snap > {FLAG_KM} km) : {master_df['snap_flagged'].sum()}")
if master_df["snap_flagged"].any():
    flagged = master_df[master_df["snap_flagged"]][["name","capacity_mw","fuel","snap_dist_km"]]
    print(f"\n  Flagged plants (poorly mapped region):")
    print(flagged.sort_values("snap_dist_km").to_string(index=False))

# ── MW in backbone vs stranded, by fuel ──────────────────────────────────────

def fuel_summary(df, label):
    grp = (df.groupby("fuel")["capacity_mw"]
             .agg(plants="count", mw_total="sum")
             .sort_values("mw_total", ascending=False))
    grp["mw_total"] = grp["mw_total"].fillna(0)
    return grp

in_bb  = master_df[master_df["in_largest_comp"]]
out_bb = master_df[~master_df["in_largest_comp"]]

in_bb_cap  = in_bb["capacity_mw"].sum()
out_bb_cap = out_bb["capacity_mw"].sum()
total_cap_known = master_df["capacity_mw"].sum()

print(f"\n{'='*65}")
print("MW IN BACKBONE (largest component) vs STRANDED — by fuel")
print(f"{'='*65}")
print(f"\n{'Fuel':<20}  {'Backbone MW':>12}  {'Stranded MW':>12}  {'BB plants':>10}  {'Str plants':>11}")
print("-" * 65)

all_fuels = sorted(set(master_df["fuel"].dropna()))
for fuel in all_fuels:
    bb_rows  = in_bb[in_bb["fuel"] == fuel]
    str_rows = out_bb[out_bb["fuel"] == fuel]
    bb_mw    = bb_rows["capacity_mw"].sum()
    str_mw   = str_rows["capacity_mw"].sum()
    bb_n     = len(bb_rows)
    str_n    = len(str_rows)
    print(f"{fuel:<20}  {bb_mw:>12,.0f}  {str_mw:>12,.0f}  {bb_n:>10}  {str_n:>11}")

print("-" * 65)
print(f"{'TOTAL':<20}  {in_bb_cap:>12,.0f}  {out_bb_cap:>12,.0f}  "
      f"{len(in_bb):>10}  {len(out_bb):>11}")
print(f"\n  Backbone captures {100*in_bb_cap/total_cap_known:.1f}% of known installed capacity "
      f"({in_bb_cap:,.0f} / {total_cap_known:,.0f} MW)")
print(f"  Note: {master_df['capacity_mw'].isna().sum()} plants have no capacity data (excluded from MW totals)")

# ── Save updated plants_master with node attachment ───────────────────────────

master_df.to_csv("data/clean/plants_master.csv", index=False)
print(f"\nSaved data/clean/plants_master.csv with node attachment columns")
print("\nStep 4c + 5 complete.")
