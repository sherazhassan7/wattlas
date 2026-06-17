"""
apply_proximity_join.py

Applies a 200 m proximity-join to the baseline transmission network with two guardrails:

  Guardrail 1 — Voltage consistency
    Skip a bridge if BOTH endpoints have known (non -1) voltages that share
    no common level.  E.g. a pure 500 kV endpoint bridged to a pure 132 kV
    endpoint is rejected.  If either side is untagged (-1), the bridge is allowed.

  Guardrail 2 — Collinearity (≤ 30° tolerance)
    For each candidate pair (A, B), compute the bridge bearing (A→B).
    At node A: at least one attached edge must point within 30° of the
               REVERSE bridge direction (so the bridge extends the line forward).
    At node B: at least one attached edge must point within 30° of the
               FORWARD bridge direction (so the line at B continues through B
               toward A).
    Near-perpendicular pairs (crossing overhead lines that aren't connected)
    are rejected.

Every bridge that passes both guardrails is tagged inferred=True.
All original OSM edges get inferred=False.

Files written:
  data/clean/edges.csv  — original edges + inferred bridges, with inferred column
  data/clean/nodes.csv  — unchanged except an inferred=False column is added for clarity
  outputs/grid_map_v2.html — updated map; inferred bridges drawn as dashed purple lines
"""

import math
import pandas as pd
import numpy as np
import networkx as nx
from pyproj import Transformer, Geod
from scipy.spatial import cKDTree
import folium

PROXIMITY_THRESHOLD_M = 200
COLLINEARITY_DEG      = 30

# ── 1. Load tables ─────────────────────────────────────────────────────────────

nodes_df = pd.read_csv("data/clean/nodes.csv")
edges_df  = pd.read_csv("data/clean/edges.csv")

# Add inferred=False to every original OSM edge
edges_df["inferred"] = False

print(f"Loaded {len(nodes_df):,} nodes and {len(edges_df):,} original edges")
print(f"Total original line length: {edges_df['length_km'].sum():,.1f} km\n")

# ── 2. Build index structures ──────────────────────────────────────────────────

# Integer index ↔ node_id string
idx_to_nid = nodes_df["node_id"].tolist()
nid_to_idx = {nid: i for i, nid in enumerate(idx_to_nid)}

# Project to EPSG:32642 (UTM 42N, Pakistan) for metric distance / bearing
transformer = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True)
east, north = transformer.transform(
    nodes_df["longitude"].values,
    nodes_df["latitude"].values,
)
xy = np.column_stack([east, north])   # (N, 2) metres

# KD-tree for fast radius queries
tree = cKDTree(xy)

# ── 3. Derive per-node voltage profile and edge bearings ──────────────────────
#
# For voltage: we collect all KNOWN voltage levels (≠ -1) attached to each node.
# For bearings: for each edge (A→B) we store the bearing FROM A toward B and
#               the reverse bearing FROM B toward A.

node_voltages = {i: set() for i in range(len(nodes_df))}   # idx → set of kV values
node_bearings = {i: [] for i in range(len(nodes_df))}       # idx → [bearing_deg, ...]

def bearing_deg(from_xy, to_xy):
    """Geographic bearing (N=0°, E=90°, clockwise) in metric Cartesian space."""
    dx = to_xy[0] - from_xy[0]   # easting difference
    dy = to_xy[1] - from_xy[1]   # northing difference
    return math.degrees(math.atan2(dx, dy)) % 360

edges_missing_nodes = 0
for _, row in edges_df.iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    if fn is None or tn is None:
        edges_missing_nodes += 1
        continue

    # Bearings
    b_ft = bearing_deg(xy[fn], xy[tn])
    b_tf = (b_ft + 180) % 360
    node_bearings[fn].append(b_ft)
    node_bearings[tn].append(b_tf)

    # Voltages
    v = int(row["voltage_kv"])
    if v != -1:
        node_voltages[fn].add(v)
        node_voltages[tn].add(v)

if edges_missing_nodes:
    print(f"Warning: {edges_missing_nodes} edges skipped (node id missing)")

# ── 4. Guardrail helper functions ──────────────────────────────────────────────

def angle_diff(a, b):
    """Minimum angle between two bearings, always in [0°, 180°]."""
    diff = abs(a - b) % 360
    return min(diff, 360 - diff)

def voltage_compatible(fn, tn):
    """
    True if bridging fn and tn is voltage-consistent.
    Rule: reject only when BOTH have known voltages with no overlap.
    """
    v_fn = node_voltages[fn]
    v_tn = node_voltages[tn]
    if not v_fn or not v_tn:
        return True                    # at least one side untagged → allow
    return bool(v_fn & v_tn)          # shared voltage class → allow

def is_collinear(fn, tn):
    """
    True if the bridge fn→tn is roughly collinear with existing edges at both ends.

    At fn: some existing edge must point within COLLINEARITY_DEG of the
           REVERSE bridge direction (bridge direction + 180°).
           Interpretation: a line at fn already goes "backward" so this bridge
           extends it "forward" toward tn.

    At tn: some existing edge must point within COLLINEARITY_DEG of the
           FORWARD bridge direction.
           Interpretation: a line at tn already continues in the same bearing as
           the bridge, so the bridge connects the two collinear segments.

    Nodes with degree ≥ 3 (true junctions) pass more easily because they have
    edges pointing in many directions — that is correct behaviour, since a junction
    should accept connections in any direction already served.
    """
    brgs_fn = node_bearings[fn]
    brgs_tn = node_bearings[tn]
    if not brgs_fn or not brgs_tn:
        return False    # no existing edges → can't verify collinearity

    b_bridge   = bearing_deg(xy[fn], xy[tn])
    b_reverse  = (b_bridge + 180) % 360

    ok_fn = any(angle_diff(b, b_reverse) <= COLLINEARITY_DEG for b in brgs_fn)
    ok_tn = any(angle_diff(b, b_bridge)  <= COLLINEARITY_DEG for b in brgs_tn)
    return ok_fn and ok_tn

# ── 5. Candidate-pair sweep ────────────────────────────────────────────────────

print(f"Scanning for candidate pairs within {PROXIMITY_THRESHOLD_M} m …")

# Build the current baseline graph to check cross-component status
G_base = nx.Graph()
G_base.add_nodes_from(range(len(nodes_df)))
for _, row in edges_df.iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    if fn is not None and tn is not None:
        G_base.add_edge(fn, tn)

comp_of = {}
for cid, comp in enumerate(nx.connected_components(G_base)):
    for n in comp:
        comp_of[n] = cid

# KD-tree radius search
pairs_within = tree.query_ball_tree(tree, r=PROXIMITY_THRESHOLD_M)

n_candidate          = 0
n_same_component     = 0
n_rejected_voltage   = 0
n_rejected_collinear = 0
n_rejected_both      = 0
bridges              = []
geod = Geod(ellps="WGS84")

for i, neighbours in enumerate(pairs_within):
    for j in neighbours:
        if j <= i:
            continue   # avoid duplicates and self

        n_candidate += 1

        # Skip if already in the same component (bridge would add no value)
        if comp_of.get(i) == comp_of.get(j):
            n_same_component += 1
            continue

        # Skip if there's already a direct OSM edge between them
        if G_base.has_edge(i, j):
            n_same_component += 1
            continue

        # Apply guardrails (checked independently so we can count both)
        volt_ok = voltage_compatible(i, j)
        coll_ok = is_collinear(i, j)

        if not volt_ok:
            n_rejected_voltage += 1
        if not coll_ok:
            n_rejected_collinear += 1
        if not volt_ok and not coll_ok:
            n_rejected_both += 1

        if not (volt_ok and coll_ok):
            continue

        # Compute geodesic length of the bridge
        lon_i, lat_i = nodes_df.iloc[i][["longitude", "latitude"]]
        lon_j, lat_j = nodes_df.iloc[j][["longitude", "latitude"]]
        _, _, dist_m = geod.inv(lon_i, lat_i, lon_j, lat_j)
        dist_km = dist_m / 1000.0

        # Bridge voltage: use the common voltage if unambiguous; else -1
        v_i = node_voltages[i]
        v_j = node_voltages[j]
        common_v = v_i & v_j
        bridge_voltage = list(common_v)[0] if len(common_v) == 1 else -1

        bridges.append({
            "from_node" : idx_to_nid[i],
            "to_node"   : idx_to_nid[j],
            "voltage_kv": bridge_voltage,
            "length_km" : round(dist_km, 4),
            "osm_id"    : "",
            "inferred"  : True,
        })

print(f"  Candidate pairs (cross-component, no direct edge): "
      f"{n_candidate - n_same_component:,}")
print(f"  Rejected — voltage mismatch  : {n_rejected_voltage:,}")
print(f"  Rejected — non-collinear     : {n_rejected_collinear:,}")
print(f"  Rejected — failed both       : {n_rejected_both:,}  (included in both counts above)")
print(f"  Bridges accepted             : {len(bridges):,}")

# ── 6. Build final graph and compute stats ─────────────────────────────────────

bridges_df = pd.DataFrame(bridges)
full_edges_df = pd.concat([edges_df, bridges_df], ignore_index=True)

G_final = nx.Graph()
G_final.add_nodes_from(range(len(nodes_df)))
for _, row in full_edges_df.iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    if fn is not None and tn is not None:
        G_final.add_edge(fn, tn,
                         length_km=row["length_km"],
                         inferred=row["inferred"])

components   = list(nx.connected_components(G_final))
n_comps      = len(components)
largest_set  = max(components, key=len)
n_largest    = len(largest_set)
pct_nodes    = 100 * n_largest / len(nodes_df)

# % of ORIGINAL OSM line-km in the largest component
km_in_largest = sum(
    r["length_km"]
    for _, r in edges_df.iterrows()
    if nid_to_idx.get(str(r["from_node"])) in largest_set
    and nid_to_idx.get(str(r["to_node"]))   in largest_set
)
pct_km = 100 * km_in_largest / edges_df["length_km"].sum()

print("\n" + "=" * 58)
print("FINAL NETWORK — after 200 m proximity-join with guardrails")
print("=" * 58)
print(f"  Original OSM edges            : {len(edges_df):,}")
print(f"  Inferred bridges added        : {len(bridges_df):,}")
print(f"  Total edges in graph          : {len(full_edges_df):,}")
print(f"  Nodes                         : {len(nodes_df):,}")
print(f"  Connected components          : {n_comps:,}")
print(f"  Largest component — nodes     : {n_largest:,} ({pct_nodes:.1f} %)")
print(f"  Largest component — km        : {km_in_largest:,.1f} km ({pct_km:.1f} %)")
print("=" * 58)

print(f"\nGuardrail summary:")
cross_comp = n_candidate - n_same_component
print(f"  Cross-component candidates   : {cross_comp:,}  (100 %)")
print(f"  Rejected voltage mismatch    : {n_rejected_voltage:,}"
      f"  ({100*n_rejected_voltage/max(cross_comp,1):.1f} %)")
print(f"  Rejected non-collinear       : {n_rejected_collinear:,}"
      f"  ({100*n_rejected_collinear/max(cross_comp,1):.1f} %)")
print(f"  Accepted bridges             : {len(bridges_df):,}"
      f"  ({100*len(bridges_df)/max(cross_comp,1):.1f} %)")

if n_comps > 50:
    print(f"\n⚠  Still {n_comps} components — remaining fragments are likely")
    print("   genuinely unmapped regions, not topology accidents.")

# ── 7. Save updated CSVs ──────────────────────────────────────────────────────

# nodes.csv: unchanged geometry, just make sure column exists
if "inferred" not in nodes_df.columns:
    nodes_df["inferred"] = False
nodes_df.to_csv("data/clean/nodes.csv", index=False)
print(f"\nSaved data/clean/nodes.csv  ({len(nodes_df):,} rows)")

full_edges_df.to_csv("data/clean/edges.csv", index=False)
print(f"Saved data/clean/edges.csv  ({len(full_edges_df):,} rows, "
      f"{len(bridges_df):,} inferred)")

# ── 8. Updated Folium map ─────────────────────────────────────────────────────

print("\nBuilding updated Folium map …")

import geopandas as gpd

lines_gdf = gpd.read_file("data/raw/export.geojson")
lines_gdf = lines_gdf[lines_gdf["power"] == "line"].copy()

DISCARD_VOLTAGES = {660000, 220, 11000, 0}

def parse_voltage(raw):
    if not raw or str(raw).strip() == "":
        return -1
    parts = str(raw).replace(";", " ").split()
    nums = []
    for p in parts:
        try:
            nums.append(int(float(p)))
        except ValueError:
            pass
    return max(nums) if nums else -1

lines_gdf["voltage_v"]  = lines_gdf["voltage"].apply(parse_voltage)
lines_gdf = lines_gdf[~lines_gdf["voltage_v"].isin(DISCARD_VOLTAGES)].copy()
lines_gdf["voltage_kv"] = lines_gdf["voltage_v"].apply(
    lambda v: v // 1000 if v > 0 else -1
)

VOLTAGE_COLORS = {
    500: "#d62728",   # red
    220: "#ff7f0e",   # orange
    132: "#1f77b4",   # blue
     66: "#2ca02c",   # green
     -1: "#aaaaaa",   # grey — unknown
}

m = folium.Map(location=[30.0, 69.5], zoom_start=6,
               tiles="CartoDB positron")

# Original OSM lines
for _, row in lines_gdf.iterrows():
    geom = row.geometry
    if geom is None or geom.is_empty:
        continue
    coords_latlon = [(lat, lon) for lon, lat in geom.coords]
    vkv   = row["voltage_kv"]
    color = VOLTAGE_COLORS.get(vkv, "#888888")
    label = f"{vkv} kV" if vkv > 0 else "unknown kV"
    folium.PolyLine(
        locations=coords_latlon,
        color=color,
        weight=2,
        opacity=0.7,
        tooltip=label,
    ).add_to(m)

# Inferred bridges (dashed purple)
node_coord = {
    row["node_id"]: (row["latitude"], row["longitude"])
    for _, row in nodes_df.iterrows()
}

n_mapped = 0
for _, row in bridges_df.iterrows():
    a = node_coord.get(str(row["from_node"]))
    b = node_coord.get(str(row["to_node"]))
    if a is None or b is None:
        continue
    vkv = int(row["voltage_kv"])
    vlabel = f"{vkv} kV" if vkv > 0 else "unknown kV"
    folium.PolyLine(
        locations=[a, b],
        color="#8e44ad",        # purple
        weight=2.5,
        opacity=0.9,
        dash_array="8 5",       # dashed
        tooltip=f"INFERRED bridge · {row['length_km']*1000:.0f} m · {vlabel}",
    ).add_to(m)
    n_mapped += 1

print(f"  Mapped {n_mapped:,} inferred bridge lines")

# Legend
legend_html = """
<div style="position:fixed; bottom:30px; right:30px; z-index:1000;
     background:white; padding:10px 16px; border:1px solid #ccc;
     border-radius:6px; font-size:13px; line-height:2.0;">
  <b>OSM transmission lines</b><br>
  <span style="color:#d62728">&#9644;</span> 500 kV<br>
  <span style="color:#ff7f0e">&#9644;</span> 220 kV<br>
  <span style="color:#1f77b4">&#9644;</span> 132 kV<br>
  <span style="color:#2ca02c">&#9644;</span>  66 kV<br>
  <span style="color:#aaaaaa">&#9644;</span> Unknown kV<br>
  <hr style="margin:4px 0">
  <b>Inferred topology</b><br>
  <span style="color:#8e44ad">- - -</span> Bridge (≤200 m, guardrailed)
</div>
"""
m.get_root().html.add_child(folium.Element(legend_html))

m.save("outputs/grid_map_v2.html")
print("Saved outputs/grid_map_v2.html")
print("\nDone.")
