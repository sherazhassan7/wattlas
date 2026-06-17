"""
diagnose_fragmentation.py  — READ-ONLY diagnostic, no files written

For each distance threshold in [50, 100, 200, 350, 500] m, simulates what the
NetworkX graph WOULD look like if we merged every pair of nodes within that
distance into a single junction.  Reports:
  - number of connected components
  - size of the largest component (nodes and %)
  - % of total edge-length inside the largest component

Projection used: EPSG:32642 (UTM zone 42N) — appropriate for Pakistan.
"""

import pandas as pd
import numpy as np
import networkx as nx
from pyproj import Transformer
from scipy.spatial import cKDTree

# ── 1. Load tables ─────────────────────────────────────────────────────────────

nodes_df = pd.read_csv("data/clean/nodes.csv")
edges_df  = pd.read_csv("data/clean/edges.csv")

total_edge_km = edges_df["length_km"].sum()

print(f"Loaded {len(nodes_df):,} nodes and {len(edges_df):,} edges "
      f"(total {total_edge_km:,.1f} km)\n")

# ── 2. Project to metric CRS (EPSG:4326 → EPSG:32642) ─────────────────────────

transformer = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True)

# always_xy=True means input order is (longitude, latitude) → (easting, northing)
east, north = transformer.transform(
    nodes_df["longitude"].values,
    nodes_df["latitude"].values,
)
xy = np.column_stack([east, north])          # shape (N, 2) in metres

# Map node_id string → row index (so we can go from node_id to (x,y) quickly)
node_id_to_idx = {nid: i for i, nid in enumerate(nodes_df["node_id"])}

# ── 3. Build baseline graph (original edges only) ─────────────────────────────
#
# We represent every node as its row-index (integer) rather than the node_id
# string — faster for the Union-Find inside NetworkX.

def build_baseline_graph():
    G = nx.Graph()
    G.add_nodes_from(range(len(nodes_df)))

    skipped = 0
    for _, row in edges_df.iterrows():
        fn = node_id_to_idx.get(str(row["from_node"]))
        tn = node_id_to_idx.get(str(row["to_node"]))
        if fn is None or tn is None:
            skipped += 1
            continue
        G.add_edge(fn, tn, length_km=row["length_km"])

    if skipped:
        print(f"  Warning: {skipped} edges skipped (node id not found in nodes.csv)")
    return G

G_base = build_baseline_graph()
base_comps = nx.number_connected_components(G_base)
base_largest = max(len(c) for c in nx.connected_components(G_base))
print(f"Baseline (no proximity merge): {base_comps} components, "
      f"largest = {base_largest} nodes ({100*base_largest/len(nodes_df):.1f} %)\n")

# ── 4. KD-tree for fast radius search ─────────────────────────────────────────
#
# cKDTree.query_ball_tree finds all pairs (i, j) where dist(i,j) < threshold.
# This is O(n log n + k) where k = number of pairs found — much faster than
# the O(n²) brute-force matrix approach.

tree = cKDTree(xy)

# ── 5. Threshold sweep ─────────────────────────────────────────────────────────

THRESHOLDS = [50, 100, 200, 350, 500]

results = []

for thresh_m in THRESHOLDS:
    # Find all pairs within threshold (returns list of lists: for each node i,
    # indices of nodes within radius).  We'll build an edge list from that.
    pairs = tree.query_ball_tree(tree, r=thresh_m)

    # Build a copy of the base graph and add proximity edges
    G = G_base.copy()
    n_prox_added = 0
    for i, neighbours in enumerate(pairs):
        for j in neighbours:
            if j <= i:
                continue          # skip self and already-seen pairs
            if not G.has_edge(i, j):
                G.add_edge(i, j, length_km=0.0, inferred=True)
                n_prox_added += 1

    # Connected component stats
    components = list(nx.connected_components(G))
    n_comps    = len(components)
    largest    = max(components, key=len)
    n_largest  = len(largest)
    pct_nodes  = 100 * n_largest / len(nodes_df)

    # % of total line-length whose BOTH endpoints are in the largest component
    # (uses only original edges — ignores the zero-length proximity bridges)
    largest_set = largest
    km_in_largest = 0.0
    for u, v, data in G_base.edges(data=True):
        if u in largest_set and v in largest_set:
            km_in_largest += data.get("length_km", 0.0)
    pct_km = 100 * km_in_largest / total_edge_km

    results.append({
        "threshold_m"    : thresh_m,
        "n_components"   : n_comps,
        "largest_nodes"  : n_largest,
        "pct_nodes"      : pct_nodes,
        "km_in_largest"  : km_in_largest,
        "pct_km"         : pct_km,
        "prox_edges_added": n_prox_added,
    })

    print(f"  {thresh_m} m sweep done → {n_comps} components, "
          f"largest {n_largest} nodes, {pct_km:.1f} % of km")

# ── 6. Pretty table ───────────────────────────────────────────────────────────

print("\n")
print("=" * 80)
print("THRESHOLD SWEEP — simulated proximity-join (diagnostic only, no files changed)")
print("=" * 80)
hdr = (f"{'Threshold':>10}  {'Components':>11}  {'Largest (nodes)':>16}  "
       f"{'% nodes':>8}  {'% km in largest':>16}  {'Bridges added':>14}")
print(hdr)
print("-" * 80)

# Baseline row
lc_base_nodes = max(len(c) for c in nx.connected_components(G_base))
print(f"{'baseline':>10}  {base_comps:>11,}  {lc_base_nodes:>16,}  "
      f"{100*lc_base_nodes/len(nodes_df):>7.1f}%  {'(see below)':>16}  {'0':>14}")

for r in results:
    print(f"{r['threshold_m']:>9}m  {r['n_components']:>11,}  "
          f"{r['largest_nodes']:>16,}  {r['pct_nodes']:>7.1f}%  "
          f"{r['pct_km']:>15.1f}%  {r['prox_edges_added']:>14,}")

print("=" * 80)

# ── 7. Gap-size analysis ──────────────────────────────────────────────────────
#
# For the baseline graph, find the actual distances between "almost-connected"
# node pairs — i.e., pairs of nodes that are in DIFFERENT components but
# physically very close.  This tells us what gap sizes actually exist and
# whether they look like topology accidents or deliberate separations.

print("\nGap analysis — nearest cross-component distances in the baseline graph:")
print("(These are the gaps a proximity-join would bridge)")

comp_label = {}
for comp_id, comp_nodes in enumerate(nx.connected_components(G_base)):
    for n in comp_nodes:
        comp_label[n] = comp_id

# For each node, find its nearest neighbour from a DIFFERENT component
# We'll sample up to 50 shortest cross-component distances.
distances_between_components = []

pairs_1000 = tree.query_ball_tree(tree, r=1000)   # look up to 1 km
for i, neighbours in enumerate(pairs_1000):
    comp_i = comp_label[i]
    for j in neighbours:
        if j <= i:
            continue
        if comp_label[j] != comp_i:
            dist = np.linalg.norm(xy[i] - xy[j])
            distances_between_components.append(dist)

distances_between_components.sort()

# Percentile table of cross-component gap sizes
gaps = np.array(distances_between_components)
if len(gaps):
    for pct in [5, 10, 25, 50, 75, 90, 95, 99]:
        print(f"  p{pct:02d}: {np.percentile(gaps, pct):.1f} m")
    print(f"  Total cross-component pairs within 1 km: {len(gaps):,}")
else:
    print("  No cross-component pairs found within 1 km.")

print("\nDone — no files were written.")
