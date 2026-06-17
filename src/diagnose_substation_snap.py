"""
diagnose_substation_snap.py — READ-ONLY diagnostic, no files written.

For dangling line endpoints (degree-1 nodes in the post-bridge graph), finds the
nearest substation centroid within radius R and simulates snapping them together.

Radii tested: 500, 750, 1000 m.
Voltage guardrail: same rule as collinear-join — reject if both sides have
  known voltages with no overlap.  Substations with untagged voltage (73.5% of
  them) are treated as compatible with everything.

Reports components, largest-component stats, snaps added/rejected for each R.
"""

import json, math
from collections import defaultdict

import numpy as np
import pandas as pd
import networkx as nx
from pyproj import Transformer
from scipy.spatial import cKDTree

# ── 1. Load current graph (original OSM + 92 collinear bridges) ───────────────

nodes_df = pd.read_csv("data/clean/nodes.csv")
edges_df  = pd.read_csv("data/clean/edges.csv")

transformer = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True)

east, north = transformer.transform(
    nodes_df["longitude"].values,
    nodes_df["latitude"].values,
)
xy_nodes = np.column_stack([east, north])

idx_to_nid = nodes_df["node_id"].tolist()
nid_to_idx = {nid: i for i, nid in enumerate(idx_to_nid)}

# Build the current graph
G_current = nx.Graph()
G_current.add_nodes_from(range(len(nodes_df)))
for _, row in edges_df.iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    if fn is not None and tn is not None:
        G_current.add_edge(fn, tn, length_km=float(row["length_km"]))

# Identify dangling nodes (degree-1 in the current graph)
dangling_idxs = [n for n, d in G_current.degree() if d == 1]
print(f"Current graph: {G_current.number_of_nodes():,} nodes, "
      f"{G_current.number_of_edges():,} edges")
print(f"Dangling (degree-1) nodes: {len(dangling_idxs):,}\n")

# Per-node voltage profile (from OSM edges only, not inferred bridges)
node_voltages = defaultdict(set)
for _, row in edges_df[~edges_df["inferred"]].iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    v  = int(row["voltage_kv"])
    if v != -1:
        if fn is not None: node_voltages[fn].add(v)
        if tn is not None: node_voltages[tn].add(v)

# ── 2. Load substations from GeoJSON ─────────────────────────────────────────

print("Loading substations …")
with open("data/raw/export.geojson") as f:
    gj = json.load(f)

subs_raw = [f for f in gj["features"]
            if f["properties"].get("power") == "substation"]

INVALID_VOLTS_V = {0, 660000}   # same exclusion list as for lines

def parse_sub_voltages(raw_str):
    """
    Parse an OSM voltage tag (possibly multi-valued like '500000;220000') into
    a set of kV integers.  Returns empty set if untagged or all values invalid.
    """
    if not raw_str or str(raw_str).strip() == "":
        return set()
    result = set()
    for part in str(raw_str).replace(";", " ").split():
        try:
            v = int(float(part))
            if v > 0 and v not in INVALID_VOLTS_V:
                result.add(v // 1000)
        except ValueError:
            pass
    return result

def poly_centroid_lonlat(geom):
    """Simple arithmetic centroid of the first ring of a Polygon."""
    ring = geom["coordinates"][0]
    n    = len(ring)
    lon  = sum(c[0] for c in ring) / n
    lat  = sum(c[1] for c in ring) / n
    return lon, lat

sub_records = []
for feat in subs_raw:
    geom = feat["geometry"]
    props = feat["properties"]

    if geom["type"] == "Polygon":
        lon, lat = poly_centroid_lonlat(geom)
    elif geom["type"] == "Point":
        lon, lat = geom["coordinates"][0], geom["coordinates"][1]
    else:
        continue

    volts = parse_sub_voltages(props.get("voltage", ""))
    sub_records.append({
        "osm_id"   : props.get("@id", ""),
        "name"     : props.get("name", ""),
        "lon"      : lon,
        "lat"      : lat,
        "volts_kv" : volts,        # set of ints
    })

subs_df = pd.DataFrame(sub_records)
print(f"Substations loaded: {len(subs_df):,}")
print(f"  With known voltage: "
      f"{subs_df['volts_kv'].apply(bool).sum()} "
      f"({100*subs_df['volts_kv'].apply(bool).mean():.1f}%)")

# Project substation centroids
east_s, north_s = transformer.transform(
    subs_df["lon"].values,
    subs_df["lat"].values,
)
xy_subs = np.column_stack([east_s, north_s])

# KD-tree over substation centroids
sub_tree = cKDTree(xy_subs)

# ── 3. Voltage guardrail ──────────────────────────────────────────────────────

def voltage_ok(node_idx, sub_idx):
    """
    True if snapping is voltage-consistent.
    Reject only when BOTH sides have known voltages with no overlap.
    """
    nv = node_voltages[node_idx]
    sv = subs_df.iloc[sub_idx]["volts_kv"]
    if not nv or not sv:
        return True           # at least one side untagged → allow
    return bool(nv & sv)

# ── 4. Diagnostic sweep ───────────────────────────────────────────────────────

RADII = [500, 750, 1000]
total_osm_km = edges_df[~edges_df["inferred"]]["length_km"].sum()
print(f"\nTotal original OSM line km: {total_osm_km:,.1f}\n")

print("Running diagnostic sweep …")

# Base component labels (before any snapping)
base_comps_list = list(nx.connected_components(G_current))
n_base_comps    = len(base_comps_list)
base_largest    = max(len(c) for c in base_comps_list)

results = []

for R in RADII:
    # For each dangling node: find its nearest substation within R
    # (query_ball_point returns list of sub indices within R)
    dists, nearest_sub = sub_tree.query(
        xy_nodes[dangling_idxs],
        k=1,
        distance_upper_bound=R,
    )
    # k=1 → returns scalar dist and index per query.
    # dist == R means "no neighbour found" (scipy convention)

    # We'll simulate the augmented graph by extending G_current with:
    #   - one virtual node per unique snapped substation (idx = N + sub_idx)
    #   - edges: dangling_node → virtual_sub_node
    N = len(nodes_df)

    G_aug = G_current.copy()

    n_snaps          = 0
    n_reject_volt    = 0
    n_reject_range   = 0
    snapped_subs     = set()

    for k, (dnode_idx, si, dist) in enumerate(
            zip(dangling_idxs, nearest_sub, dists)):
        if dist >= R:           # scipy returns R when no neighbour found
            n_reject_range += 1
            continue
        if not voltage_ok(dnode_idx, si):
            n_reject_volt += 1
            continue

        # Add virtual substation node (if not already in graph)
        virt_id = N + si
        if not G_aug.has_node(virt_id):
            G_aug.add_node(virt_id)

        # Add snap edge
        G_aug.add_edge(dnode_idx, virt_id, length_km=dist / 1000.0, inferred=True)
        n_snaps += 1
        snapped_subs.add(si)

    # Recompute components
    comps_aug    = list(nx.connected_components(G_aug))
    n_comps_aug  = len(comps_aug)
    largest_aug  = max(comps_aug, key=len)
    n_largest    = len(largest_aug)

    # % of original OSM km in the largest component
    # (only count real line endpoints in largest — not virtual sub nodes)
    largest_real_nodes = largest_aug & set(range(N))
    km_in_largest = 0.0
    for u, v, data in G_current.edges(data=True):
        if u in largest_real_nodes and v in largest_real_nodes:
            km_in_largest += data.get("length_km", 0.0)
    pct_km    = 100 * km_in_largest / total_osm_km
    pct_nodes = 100 * n_largest / (len(nodes_df) + len(snapped_subs))

    results.append({
        "R_m"          : R,
        "snaps_added"  : n_snaps,
        "unique_subs"  : len(snapped_subs),
        "reject_volt"  : n_reject_volt,
        "reject_range" : n_reject_range,
        "n_comps"      : n_comps_aug,
        "n_largest"    : n_largest,
        "pct_nodes"    : pct_nodes,
        "km_largest"   : km_in_largest,
        "pct_km"       : pct_km,
    })

    print(f"  R={R} m done → {n_comps_aug} components, "
          f"largest {n_largest} nodes / {pct_km:.1f}% km")

# ── 5. Print table ────────────────────────────────────────────────────────────

print()
print("=" * 85)
print("SUBSTATION-SNAP DIAGNOSTIC  (simulation only — nothing written)")
print("=" * 85)
print(f"  Baseline (post-bridge graph): {n_base_comps} components, "
      f"largest {base_largest} nodes\n")

hdr = (f"{'R (m)':>7}  {'Snaps':>7}  {'Unique subs':>12}  "
       f"{'Rej voltage':>12}  {'Rej range':>10}  "
       f"{'Components':>11}  {'% nodes':>8}  {'% km':>7}")
print(hdr)
print("-" * 85)

for r in results:
    print(f"{r['R_m']:>7}  {r['snaps_added']:>7,}  {r['unique_subs']:>12,}  "
          f"{r['reject_volt']:>12,}  {r['reject_range']:>10,}  "
          f"{r['n_comps']:>11,}  {r['pct_nodes']:>7.1f}%  {r['pct_km']:>6.1f}%")

print("=" * 85)

# ── 6. Component-size distribution at 750 m (middle option) ──────────────────

print("\nComponent-size distribution at R=750 m:")
R_mid = 750
r_mid = next(r for r in results if r["R_m"] == R_mid)
# Re-run 750 m to get full component list
dists, nearest_sub = sub_tree.query(xy_nodes[dangling_idxs], k=1,
                                     distance_upper_bound=R_mid)
N = len(nodes_df)
G_750 = G_current.copy()
for dnode_idx, si, dist in zip(dangling_idxs, nearest_sub, dists):
    if dist >= R_mid: continue
    if not voltage_ok(dnode_idx, si): continue
    virt_id = N + si
    if not G_750.has_node(virt_id): G_750.add_node(virt_id)
    G_750.add_edge(dnode_idx, virt_id, length_km=dist/1000.0)

from collections import Counter
comp_sizes = sorted([len(c) for c in nx.connected_components(G_750)], reverse=True)
size_hist  = Counter(comp_sizes)

print(f"  {'Size':>6}  {'# comps':>8}")
cumulative = 0
for size in sorted(size_hist, reverse=True)[:12]:
    count = size_hist[size]
    cumulative += size * count
    print(f"  {size:>6}  {count:>8}  "
          f"  {'█' * min(count, 40)}  "
          f"(cumulative {100*cumulative/(N + r_mid['unique_subs']):.0f}% of nodes)")

print("\nDone — no files written.")
