"""
apply_substation_snap.py — Step 3c

Applies the 500 m substation snap to disk using OpenGridPK's clean substation
centroids (data/external/opengridpk/substations.geojson) as anchor points.

Guardrail: only reject if the substation has EXCLUSIVELY distribution-level
voltages (< 66 kV).  HV substations (≥ 66 kV) and untagged substations accept
any HV line endpoint — they handle voltage transformation internally.

New columns added to edges.csv:
  bridge_type  'osm_original' | 'collinear_join' | 'substation_snap'
  source       'osm' for all edges in this file

New substation anchor nodes added to nodes.csv (type='substation').

Files written:
  data/clean/nodes.csv        — 3144 endpoint nodes + substation anchors
  data/clean/edges.csv        — OSM + 92 collinear bridges + substation snaps
  outputs/grid_map_final.html — layered interactive map
"""

import json
import math

import numpy as np
import pandas as pd
import networkx as nx
import folium
import folium.plugins
import geopandas as gpd
from pyproj import Transformer, Geod
from scipy.spatial import cKDTree

SNAP_RADIUS_M   = 500
TRANSFORMER     = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True)
GEOD            = Geod(ellps="WGS84")

# ── 1. Load current graph ─────────────────────────────────────────────────────

nodes_df = pd.read_csv("data/clean/nodes.csv")
edges_df  = pd.read_csv("data/clean/edges.csv")

print(f"Loaded: {len(nodes_df):,} nodes, {len(edges_df):,} edges")

# Add bridge_type and source to existing rows
def classify_bridge_type(row):
    if not row["inferred"]:
        return "osm_original"
    return "collinear_join"

edges_df["bridge_type"] = edges_df.apply(classify_bridge_type, axis=1)
edges_df["source"]      = "osm"

# ── 2. Project node coordinates ───────────────────────────────────────────────

idx_to_nid = nodes_df["node_id"].tolist()
nid_to_idx = {nid: i for i, nid in enumerate(idx_to_nid)}

east_n, north_n = TRANSFORMER.transform(
    nodes_df["longitude"].values,
    nodes_df["latitude"].values,
)
xy_nodes = np.column_stack([east_n, north_n])

# ── 3. Build current graph & find dangling nodes ──────────────────────────────

G = nx.Graph()
G.add_nodes_from(range(len(nodes_df)))
for _, row in edges_df.iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    if fn is not None and tn is not None:
        G.add_edge(fn, tn, length_km=float(row["length_km"]))

dangling = [n for n, d in G.degree() if d == 1]
print(f"Dangling (degree-1) nodes: {len(dangling):,}")

# Per-node voltage sets (from OSM original edges only)
from collections import defaultdict
node_volts = defaultdict(set)
for _, row in edges_df[~edges_df["inferred"]].iterrows():
    fn = nid_to_idx.get(str(row["from_node"]))
    tn = nid_to_idx.get(str(row["to_node"]))
    v  = int(row["voltage_kv"])
    if v != -1:
        if fn is not None: node_volts[fn].add(v)
        if tn is not None: node_volts[tn].add(v)

# ── 4. Load OpenGridPK substation centroids ───────────────────────────────────

print("Loading OpenGridPK substations …")
with open("data/external/opengridpk/substations.geojson") as f:
    sub_feats = json.load(f)["features"]

INVALID_V = {0, 660000}

def parse_volt_set(raw):
    """Return set of kV values from OSM voltage string; empty = unknown."""
    if not raw:
        return set()
    result = set()
    for part in str(raw).replace(";", " ").split():
        try:
            v = int(float(part))
            if v > 0 and v not in INVALID_V:
                result.add(v // 1000)
        except ValueError:
            pass
    return result

sub_records = []
for feat in sub_feats:
    p    = feat["properties"]
    lon, lat = feat["geometry"]["coordinates"][:2]
    volts = parse_volt_set(p.get("voltage"))
    # Mark as HV-capable if it has any voltage ≥ 66 kV or is untagged
    is_hv = not volts or any(v >= 66 for v in volts)
    sub_records.append({
        "osm_id"  : str(p["osm_id"]),
        "name"    : p.get("name", ""),
        "voltage_raw": p.get("voltage", ""),
        "volts_kv": volts,
        "is_hv"   : is_hv,
        "lon"     : lon,
        "lat"     : lat,
    })

subs = pd.DataFrame(sub_records)
print(f"  {len(subs):,} substations loaded  ({subs['is_hv'].sum()} HV-capable)")

east_s, north_s = TRANSFORMER.transform(subs["lon"].values, subs["lat"].values)
xy_subs = np.column_stack([east_s, north_s])
sub_tree = cKDTree(xy_subs)

# ── 5. Run the snap ───────────────────────────────────────────────────────────

print(f"\nSnapping dangling endpoints to substations within {SNAP_RADIUS_M} m …")

snap_edges   = []
n_rej_range  = 0
n_rej_volt   = 0
snapped_subs = {}   # sub_idx → node_id string "sub_<osm_id>"

dists, nearest = sub_tree.query(
    xy_nodes[dangling],
    k=1,
    distance_upper_bound=SNAP_RADIUS_M,
)

for dnode_idx, si, dist in zip(dangling, nearest, dists):
    if dist >= SNAP_RADIUS_M:
        n_rej_range += 1
        continue

    sub = subs.iloc[si]

    # Voltage guardrail: reject ONLY if substation is purely distribution-level
    if not sub["is_hv"]:
        n_rej_volt += 1
        continue

    # Build node_id for this substation anchor
    sub_nid = f"sub_{sub['osm_id']}"

    # Geodesic length of the bridge
    lon_n, lat_n = nodes_df.iloc[dnode_idx][["longitude", "latitude"]]
    _, _, dist_m = GEOD.inv(lon_n, lat_n, sub["lon"], sub["lat"])

    snap_edges.append({
        "from_node"  : idx_to_nid[dnode_idx],
        "to_node"    : sub_nid,
        "voltage_kv" : -1,
        "length_km"  : round(dist_m / 1000, 4),
        "osm_id"     : "",
        "inferred"   : True,
        "bridge_type": "substation_snap",
        "source"     : "osm",
    })

    if sub_nid not in snapped_subs:
        snapped_subs[sub_nid] = {
            "node_id"  : sub_nid,
            "longitude": sub["lon"],
            "latitude" : sub["lat"],
            "type"     : "substation",
            "inferred" : False,
        }

print(f"  Snaps accepted         : {len(snap_edges):,}")
print(f"  Rejected (out of range): {n_rej_range:,}")
print(f"  Rejected (distrib. sub): {n_rej_volt:,}")
print(f"  Unique substations used: {len(snapped_subs):,}")

# ── 6. Merge and save ─────────────────────────────────────────────────────────

snap_df      = pd.DataFrame(snap_edges)
all_edges_df = pd.concat([edges_df, snap_df], ignore_index=True)

new_nodes_df = pd.DataFrame(list(snapped_subs.values()))
all_nodes_df = pd.concat([nodes_df, new_nodes_df], ignore_index=True)

all_nodes_df.to_csv("data/clean/nodes.csv", index=False)
all_edges_df.to_csv("data/clean/edges.csv", index=False)

print(f"\nSaved data/clean/nodes.csv  ({len(all_nodes_df):,} rows)")
print(f"Saved data/clean/edges.csv  ({len(all_edges_df):,} rows)")

# ── 7. Final topology stats ───────────────────────────────────────────────────

# Rebuild full graph with all edge types
nid_to_idx2 = {nid: i for i, nid in enumerate(all_nodes_df["node_id"])}
N = len(all_nodes_df)

G_final = nx.Graph()
G_final.add_nodes_from(range(N))
for _, row in all_edges_df.iterrows():
    fn = nid_to_idx2.get(str(row["from_node"]))
    tn = nid_to_idx2.get(str(row["to_node"]))
    if fn is not None and tn is not None:
        G_final.add_edge(fn, tn, length_km=float(row["length_km"]),
                         bridge_type=row["bridge_type"])

comps        = list(nx.connected_components(G_final))
n_comps      = len(comps)
largest      = max(comps, key=len)
n_larg_nodes = len(largest)
pct_nodes    = 100 * n_larg_nodes / N

# Only count original OSM km in the largest component
osm_orig = all_edges_df[all_edges_df["bridge_type"] == "osm_original"]
km_larg = 0.0
total_osm_km = osm_orig["length_km"].sum()
for _, row in osm_orig.iterrows():
    fn = nid_to_idx2.get(str(row["from_node"]))
    tn = nid_to_idx2.get(str(row["to_node"]))
    if fn in largest and tn in largest:
        km_larg += row["length_km"]
pct_km = 100 * km_larg / total_osm_km

bridge_counts = all_edges_df["bridge_type"].value_counts()

print("\n" + "=" * 58)
print("FINAL TOPOLOGY AFTER SUBSTATION SNAP")
print("=" * 58)
print(f"  Nodes (total)               : {N:,}")
print(f"    line endpoints            : {len(nodes_df):,}")
print(f"    substation anchors added  : {len(snapped_subs):,}")
print(f"  Edges (total)               : {len(all_edges_df):,}")
for bt, cnt in bridge_counts.items():
    print(f"    {bt:<25}: {cnt:,}")
print(f"  Connected components        : {n_comps:,}")
print(f"  Largest component (nodes)   : {n_larg_nodes:,} ({pct_nodes:.1f}%)")
print(f"  Largest component (OSM km)  : {km_larg:,.1f} km ({pct_km:.1f}%)")
print("=" * 58)

# Comparison row
print(f"\n  vs. pre-snap baseline: 528 comps, largest 22.1% km")
print(f"  vs. diagnostic sim.  : 378 comps, 74.4% km (with polygon centroids)")
print(f"  Actual result        : {n_comps} comps, {pct_km:.1f}% km (OpenGridPK points)")

# ── 8. Final map ──────────────────────────────────────────────────────────────

print("\nBuilding final layered map …")

VOLT_COLORS = {500:"#d62728", 220:"#ff7f0e", 132:"#1f77b4", 66:"#2ca02c", -1:"#aaaaaa"}

m = folium.Map(location=[30.0, 69.5], zoom_start=6, tiles="CartoDB positron")

# — layer: OSM lines (actual geometry, coloured by voltage) —
fg_osm = {kv: folium.FeatureGroup(name=f"{kv} kV lines", show=True)
           for kv in [500, 220, 132, 66]}
fg_unk = folium.FeatureGroup(name="Unknown kV lines", show=False)

lines_gdf = gpd.read_file("data/raw/export.geojson")
lines_gdf  = lines_gdf[lines_gdf["power"] == "line"].copy()
DISCARD    = {660000, 220, 11000, 0}

def parse_voltage(raw):
    if not raw or str(raw).strip() == "": return -1
    nums = []
    for p in str(raw).replace(";", " ").split():
        try:
            v = int(float(p))
            if v > 0 and v not in DISCARD: nums.append(v)
        except ValueError: pass
    return max(nums) // 1000 if nums else -1

lines_gdf["voltage_kv"] = lines_gdf["voltage"].apply(parse_voltage)
lines_gdf = lines_gdf[~lines_gdf["voltage"].apply(
    lambda v: parse_voltage(v) * 1000 if v else -1000
).isin(DISCARD)].copy()

for _, row in lines_gdf.iterrows():
    geom = row.geometry
    if geom is None or geom.is_empty: continue
    lls  = [(lat, lon) for lon, lat in geom.coords]
    vkv  = row["voltage_kv"]
    col  = VOLT_COLORS.get(vkv, "#aaaaaa")
    tip  = f"{vkv} kV" if vkv > 0 else "unknown kV"
    pl   = folium.PolyLine(lls, color=col, weight=1.5, opacity=0.7, tooltip=tip)
    (fg_osm.get(vkv, fg_unk)).add_child(pl)

for fg in list(fg_osm.values()) + [fg_unk]:
    m.add_child(fg)

# — layer: HVDC (OpenGridPK) —
fg_hvdc = folium.FeatureGroup(name="HVDC ±660 kV (Matiari–Lahore)", show=True)
with open("data/external/opengridpk/lines_hvdc.geojson") as f:
    hvdc_feats = json.load(f)["features"]
for feat in hvdc_feats:
    lls = [(c[1], c[0]) for c in feat["geometry"]["coordinates"]]
    nm  = feat["properties"].get("name", "HVDC")
    folium.PolyLine(lls, color="#6c3483", weight=3, opacity=0.9,
                    dash_array="10 4", tooltip=f"DC: {nm}").add_child
    fg_hvdc.add_child(folium.PolyLine(lls, color="#6c3483", weight=3,
                                       opacity=0.9, dash_array="10 4",
                                       tooltip=f"DC: {nm}"))
m.add_child(fg_hvdc)

# — layer: collinear bridges —
fg_cj = folium.FeatureGroup(name="Inferred: collinear joins (92)", show=True)
node_coord = {row["node_id"]: (row["latitude"], row["longitude"])
              for _, row in all_nodes_df.iterrows()}
cj_edges = all_edges_df[all_edges_df["bridge_type"] == "collinear_join"]
for _, row in cj_edges.iterrows():
    a = node_coord.get(str(row["from_node"]))
    b = node_coord.get(str(row["to_node"]))
    if a and b:
        fg_cj.add_child(folium.PolyLine([a, b], color="#8e44ad", weight=2,
                                         opacity=0.85, dash_array="8 5",
                                         tooltip=f"Collinear join {row['length_km']*1000:.0f} m"))
m.add_child(fg_cj)

# — layer: substation snaps —
fg_ss = folium.FeatureGroup(name="Inferred: substation snaps", show=True)
ss_edges = all_edges_df[all_edges_df["bridge_type"] == "substation_snap"]
for _, row in ss_edges.iterrows():
    a = node_coord.get(str(row["from_node"]))
    b = node_coord.get(str(row["to_node"]))
    if a and b:
        fg_ss.add_child(folium.PolyLine([a, b], color="#e67e22", weight=2,
                                         opacity=0.8, dash_array="5 4",
                                         tooltip=f"Sub snap {row['length_km']*1000:.0f} m"))
m.add_child(fg_ss)

# — layer: substation anchors —
fg_sub = folium.FeatureGroup(name="Substation anchors (OpenGridPK)", show=False)
for feat in sub_feats:
    lon, lat = feat["geometry"]["coordinates"][:2]
    nm = feat["properties"].get("name") or "substation"
    fg_sub.add_child(folium.CircleMarker([lat, lon], radius=2, color="#2980b9",
                                          fill=True, fill_color="#2980b9",
                                          fill_opacity=0.5, tooltip=nm))
m.add_child(fg_sub)

folium.LayerControl(collapsed=False).add_to(m)

legend = """
<div style="position:fixed;bottom:20px;right:10px;z-index:1000;
     background:white;padding:10px 14px;border:1px solid #ccc;
     border-radius:6px;font-size:12px;line-height:1.9;">
  <b>GridTwin — Final Network</b><br>
  <span style="color:#d62728">&#9644;</span> 500 kV &nbsp;
  <span style="color:#ff7f0e">&#9644;</span> 220 kV<br>
  <span style="color:#1f77b4">&#9644;</span> 132 kV &nbsp;
  <span style="color:#2ca02c">&#9644;</span> 66 kV<br>
  <span style="color:#6c3483">&#9644;&#9644;</span> HVDC ±660 kV<br>
  <span style="color:#8e44ad">&#9644; &#9644;</span> Collinear join<br>
  <span style="color:#e67e22">&#9644; &#9644;</span> Substation snap<br>
  <i style="font-size:11px">Use layer control ↑ to toggle</i>
</div>"""
m.get_root().html.add_child(folium.Element(legend))
m.save("outputs/grid_map_final.html")
print("Saved outputs/grid_map_final.html")
print("\nStep 3c complete.")
