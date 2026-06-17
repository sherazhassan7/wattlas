"""
inspect_wb_data.py — READ-ONLY, no files written.

Loads and assesses the two World Bank GeoJSON files:
  data/raw/pakistantransmissionnetwork.geojson   (WB transmission lines)
  data/raw/pointfiletransmissionnetwork.geojson  (WB substation points)

Builds a NetworkX graph from WB lines alone and compares directly with the
OSM baseline (post-collinear-bridge, pre-substation-snap) on the same metrics.

Key finding established before this script: the WB file shares 537 OSM IDs
with our 2026 export — it is a 2017 OSM-derived extract, not independent
World Bank survey data.  That limits how much independent signal it adds.
"""

import json
import re
import math
from collections import Counter, defaultdict

import numpy as np
import pandas as pd
import geopandas as gpd
import networkx as nx
import folium
from pyproj import Transformer, Geod

# ── Helpers ───────────────────────────────────────────────────────────────────

def parse_other_tags(s):
    """Parse '"k"=>"v","k2"=>"v2"' into a dict."""
    if not s:
        return {}
    return {m.group(1): m.group(2)
            for m in re.finditer(r'"([^"]+)"=>"([^"]*)"', str(s))}

INVALID_VOLTS_V = {0, 660000}

def parse_voltage(raw):
    """Highest valid voltage in the tag, in kV; -1 if unknown."""
    if not raw or str(raw).strip() == "":
        return -1
    nums = []
    for part in str(raw).replace(";", " ").split():
        try:
            v = int(float(part))
            if v > 0 and v not in INVALID_VOLTS_V:
                nums.append(v)
        except ValueError:
            pass
    return max(nums) // 1000 if nums else -1

def snap(lon, lat, decimals=3):
    return (round(lon, decimals), round(lat, decimals))

transformer = Transformer.from_crs("EPSG:4326", "EPSG:32642", always_xy=True)
geod        = Geod(ellps="WGS84")

# ── 1. Load WB line file ──────────────────────────────────────────────────────

print("=" * 65)
print("WORLD BANK LINE FILE")
print("=" * 65)

with open("data/raw/pakistantransmissionnetwork.geojson") as f:
    wb_lines_raw = json.load(f)["features"]

for feat in wb_lines_raw:
    feat["_tags"] = parse_other_tags(feat["properties"].get("other_tags"))

# Feature composition
power_vals = Counter(f["_tags"].get("power", "<missing>") for f in wb_lines_raw)
print(f"\nAll features: {len(wb_lines_raw)}")
print("power= breakdown:")
for k, v in power_vals.most_common():
    print(f"  {k!r}: {v}")

# Important: the file mixes line features with polygon outlines stored as
# LineStrings (substations, generators, plants).  We keep only power=line.
wb_lines = [f for f in wb_lines_raw if f["_tags"].get("power") == "line"]
print(f"\nKeeping power=line only: {len(wb_lines)} features")
print("(Excluded: minor_line, substation outlines, generator outlines, etc.)")

# Voltage breakdown on kept lines
volt_kv_all = [parse_voltage(f["_tags"].get("voltage", "")) for f in wb_lines]
volt_counts = Counter(volt_kv_all)
n_tagged   = sum(v for k, v in volt_counts.items() if k != -1)
n_untagged = volt_counts[-1]
print(f"\nVoltage coverage on {len(wb_lines)} lines:")
print(f"  Tagged   : {n_tagged} ({100*n_tagged/len(wb_lines):.1f}%)")
print(f"  Untagged : {n_untagged} ({100*n_untagged/len(wb_lines):.1f}%)")
print("  Distribution of tagged lines:")
for kv in sorted(k for k in volt_counts if k > 0):
    print(f"    {kv:>4} kV : {volt_counts[kv]}")

# Total line length via geodesic sum of all vertex-to-vertex segments
total_km_wb = 0.0
for feat in wb_lines:
    coords = feat["geometry"]["coordinates"]
    for i in range(len(coords) - 1):
        _, _, d = geod.inv(coords[i][0], coords[i][1],
                           coords[i+1][0], coords[i+1][1])
        total_km_wb += d / 1000.0
print(f"\nTotal WB line length : {total_km_wb:,.1f} km")

# OSM ID overlap (re-derive concisely)
with open("data/raw/export.geojson") as f:
    osm_raw = json.load(f)["features"]
osm_line_ids = {f["properties"].get("@id","").replace("way/","")
                for f in osm_raw if f["properties"].get("power") == "line"}
wb_line_ids  = {str(f["properties"]["osm_id"]) for f in wb_lines}
print(f"\nOSM ID overlap check:")
print(f"  WB lines          : {len(wb_line_ids)}")
print(f"  Also in 2026 OSM  : {len(wb_line_ids & osm_line_ids)}")
print(f"  WB-only (not in OSM): {len(wb_line_ids - osm_line_ids)}  "
      f"← lines present in 2017 but absent from 2026 OSM")
print(f"  OSM-only           : {len(osm_line_ids - wb_line_ids)}  "
      f"← far more lines added to OSM since 2017")

# ── 2. Load WB substation point file ─────────────────────────────────────────

print("\n" + "=" * 65)
print("WORLD BANK SUBSTATION POINT FILE")
print("=" * 65)

with open("data/raw/pointfiletransmissionnetwork.geojson") as f:
    wb_pts_raw = json.load(f)["features"]

pwr_counts = Counter(f["properties"].get("power", "<none>") for f in wb_pts_raw)
print(f"\nAll point features: {len(wb_pts_raw)}")
print("power= breakdown:")
for k, v in pwr_counts.most_common():
    print(f"  {k!r}: {v}")

# Keep actual substations only
sub_types    = {"substation", "sub_station"}
wb_sub_pts   = [f for f in wb_pts_raw if f["properties"].get("power") in sub_types]
print(f"\nActual substations only: {len(wb_sub_pts)}")
print("  (Excluded: generators, transformers — those are not junction points)")
coords_sample = [f["geometry"]["coordinates"] for f in wb_sub_pts[:3]]
print(f"  Sample coordinates: {coords_sample}")

# ── 3. Build NetworkX graph from WB lines ─────────────────────────────────────

print("\n" + "=" * 65)
print("WB NETWORK GRAPH")
print("=" * 65)

node_coords = {}   # snap_key → (lon, lat)

def get_node(lon, lat):
    key = snap(lon, lat)
    if key not in node_coords:
        node_coords[key] = (lon, lat)
    return key

wb_edges = []
for feat in wb_lines:
    coords = feat["geometry"]["coordinates"]
    if len(coords) < 2:
        continue
    start = get_node(*coords[0])
    end   = get_node(*coords[-1])
    if start == end:
        continue   # degenerate closed ring

    length_km = 0.0
    for i in range(len(coords) - 1):
        _, _, d = geod.inv(coords[i][0], coords[i][1],
                           coords[i+1][0], coords[i+1][1])
        length_km += d / 1000.0

    volt_kv = parse_voltage(feat["_tags"].get("voltage", ""))
    wb_edges.append({
        "from_node" : start,
        "to_node"   : end,
        "voltage_kv": volt_kv,
        "length_km" : round(length_km, 3),
        "osm_id"    : feat["properties"]["osm_id"],
    })

G_wb = nx.Graph()
for key in node_coords:
    G_wb.add_node(key)
for e in wb_edges:
    G_wb.add_edge(e["from_node"], e["to_node"],
                  voltage_kv=e["voltage_kv"], length_km=e["length_km"])

n_nodes_wb  = G_wb.number_of_nodes()
n_edges_wb  = G_wb.number_of_edges()
comps_wb    = list(nx.connected_components(G_wb))
n_comps_wb  = len(comps_wb)
largest_wb  = max(comps_wb, key=len)
n_larg_wb   = len(largest_wb)
pct_n_wb    = 100 * n_larg_wb / n_nodes_wb

# % of original WB line-km in largest component
km_largest_wb = sum(
    d["length_km"]
    for u, v, d in G_wb.edges(data=True)
    if u in largest_wb and v in largest_wb
)
pct_km_wb = 100 * km_largest_wb / total_km_wb

print(f"\nWB graph:")
print(f"  Nodes : {n_nodes_wb:,}")
print(f"  Edges : {n_edges_wb:,}")
print(f"  Total km : {total_km_wb:,.1f}")
print(f"  Connected components   : {n_comps_wb}")
print(f"  Largest component nodes: {n_larg_wb} ({pct_n_wb:.1f}%)")
print(f"  Largest component km   : {km_largest_wb:,.1f} ({pct_km_wb:.1f}%)")

# Component size distribution
comp_sizes = sorted([len(c) for c in comps_wb], reverse=True)
print(f"\nWB component size distribution (top 12):")
print(f"  {'Size':>6}  count")
for sz in comp_sizes[:12]:
    print(f"  {sz:>6}  {'█' * min(sz // 5, 40)}")

# Degree distribution
degrees = [d for _, d in G_wb.degree()]
deg_ct  = Counter(degrees)
print(f"\nWB degree distribution:")
for k in sorted(deg_ct)[:8]:
    print(f"  degree {k}: {deg_ct[k]:>4} nodes")
print(f"  Max degree : {max(degrees)}")
dangling_wb = sum(1 for d in degrees if d == 1)
print(f"  Dangling (degree-1): {dangling_wb} ({100*dangling_wb/n_nodes_wb:.1f}%)")

# ── 4. Side-by-side comparison table ─────────────────────────────────────────

print("\n" + "=" * 75)
print("COMPARISON: OSM (post-bridge) vs OSM (500m sub-snap sim.) vs WB standalone")
print("=" * 75)

osm_nodes  = 3144;   osm_km      = 41606.8
osm_comps  = 528;    osm_lkm_pct = 22.1   # post-92-bridge, no sub-snap
snap_comps = 378;    snap_lkm_pct= 74.4   # post-sub-snap diagnostic @ 500m

rows = [
    ("OSM 2026 (post-bridge, no snap)",  osm_nodes,  osm_km,  osm_comps,  osm_lkm_pct),
    ("OSM 2026 + 500m sub-snap (sim.)", osm_nodes,  osm_km,  snap_comps, snap_lkm_pct),
    ("WB 2017 standalone",              n_nodes_wb, total_km_wb, n_comps_wb, pct_km_wb),
]
hdr = f"{'Dataset':<40}  {'Nodes':>6}  {'Total km':>9}  {'Comps':>6}  {'% km in largest':>16}"
print(hdr)
print("-" * 75)
for name, nodes, km, comps, pct_km in rows:
    print(f"{name:<40}  {nodes:>6,}  {km:>9,.1f}  {comps:>6,}  {pct_km:>15.1f}%")
print("=" * 75)

# ── 5. Folium map of WB lines ─────────────────────────────────────────────────

print("\nBuilding WB line map …")

VOLTAGE_COLORS = {
    500: "#d62728",
    220: "#ff7f0e",
    132: "#1f77b4",
    110: "#17becf",
     66: "#2ca02c",
     -1: "#aaaaaa",
}

m = folium.Map(location=[30.0, 69.5], zoom_start=6, tiles="CartoDB positron")

for feat in wb_lines:
    coords  = feat["geometry"]["coordinates"]
    latlons = [(c[1], c[0]) for c in coords]
    vkv     = parse_voltage(feat["_tags"].get("voltage", ""))
    color   = VOLTAGE_COLORS.get(vkv, "#888888")
    label   = f"{vkv} kV" if vkv > 0 else "unknown kV"
    folium.PolyLine(
        locations=latlons,
        color=color,
        weight=2.5,
        opacity=0.85,
        tooltip=label,
    ).add_to(m)

# Mark WB substation points
for feat in wb_sub_pts:
    lon, lat = feat["geometry"]["coordinates"][:2]
    folium.CircleMarker(
        location=[lat, lon],
        radius=5,
        color="#333",
        fill=True,
        fill_color="#f39c12",
        fill_opacity=0.9,
        tooltip="WB substation",
    ).add_to(m)

legend_html = """
<div style="position:fixed; bottom:30px; right:30px; z-index:1000;
     background:white; padding:10px 16px; border:1px solid #ccc;
     border-radius:6px; font-size:13px; line-height:2.0;">
  <b>World Bank 2017 Lines</b><br>
  <span style="color:#d62728">&#9644;</span> 500 kV<br>
  <span style="color:#ff7f0e">&#9644;</span> 220 kV<br>
  <span style="color:#1f77b4">&#9644;</span> 132 kV<br>
  <span style="color:#17becf">&#9644;</span> 110 kV<br>
  <span style="color:#2ca02c">&#9644;</span>  66 kV<br>
  <span style="color:#aaaaaa">&#9644;</span> Unknown kV<br>
  <span style="color:#f39c12">&#11044;</span> WB Substation point
</div>
"""
m.get_root().html.add_child(folium.Element(legend_html))
m.save("outputs/wb_lines_map.html")
print("Saved outputs/wb_lines_map.html")
print("\nDone — no files written to data/.")
