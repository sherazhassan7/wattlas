"""
build_network.py

╔══════════════════════════════════════════════════════════════════════════╗
║ TOPOLOGY WARNING — read before using this graph for anything electrical   ║
║ (established by analysis/topology_gate_check.md, Aug 2026)                 ║
║                                                                            ║
║ The graph built here is a GEOGRAPHIC line-route network, not electrical    ║
║ topology:                                                                  ║
║   • Source is OSM ways: one way per TOWER LINE, not per circuit. Double-   ║
║     circuit lines (175 ways tagged circuits=2, 433 tagged cables=6) become ║
║     single edges; the circuits/cables tags are never read.                 ║
║   • The result is fragmented: 360 connected components as shipped.         ║
║   • The in-memory graph below is nx.Graph(), which silently discards       ║
║     parallel edges. edges.csv is written from the pre-graph list and DOES  ║
║     carry 227 duplicate from/to pairs — any downstream nx.Graph load       ║
║     drops them.                                                            ║
║                                                                            ║
║ Valid uses: mapping, line-route display, geographic joins.                 ║
║ NOT valid for: electrical connectivity, circuit rank / redundancy claims,  ║
║ N-1, or fragility analysis. For anything electrical use the PSS/E case     ║
║ (analysis/psse_corridor_cutsets.py and its outputs).                       ║
╚══════════════════════════════════════════════════════════════════════════╝

Reads data/raw/export.geojson and builds a NetworkX graph of Pakistan's
high-voltage transmission network.

Outputs:
  data/clean/nodes.csv   — one row per network node (substation / line endpoint)
  data/clean/edges.csv   — one row per transmission line segment
  outputs/grid_map.html  — interactive Folium map

Filtering choices (documented inline):
  - Keep only power=line features (3411 total)
  - Drop lines whose voltage tag is clearly wrong/non-HV:
      660000 (no such level in Pakistan's grid, likely OCR error)
      220   (220 V distribution)
      11000 (11 kV distribution)
      0     (invalid)
  - Lines with no voltage tag are KEPT but labelled voltage=-1 (unknown)
  - Compound voltages like "500000;220000" → take the highest numeric value
  - Node snapping: endpoints within ~100 m are merged into one node
    (achieved by rounding lon/lat to 3 decimal places ≈ 100 m precision)
"""

import json
import math
from collections import defaultdict

import geopandas as gpd
import networkx as nx
import pandas as pd
import folium
from pyproj import Geod

# ── 1. Load raw GeoJSON ────────────────────────────────────────────────────────

print("Loading GeoJSON …")
gdf = gpd.read_file("data/raw/export.geojson")
print(f"  Total features loaded: {len(gdf)}")

lines_gdf = gdf[gdf["power"] == "line"].copy()
subs_gdf  = gdf[gdf["power"] == "substation"].copy()
print(f"  Lines: {len(lines_gdf)}   Substations: {len(subs_gdf)}")

# ── 2. Parse and clean voltage tags ───────────────────────────────────────────

DISCARD_VOLTAGES = {660000, 220, 11000, 0}   # documented in module docstring

def parse_voltage(raw):
    """Return the highest kV value from an OSM voltage tag, or -1 if unknown."""
    if not raw or str(raw).strip() == "":
        return -1   # unknown
    # handle compound tags: "500000;220000"
    parts = str(raw).replace(";", " ").split()
    nums = []
    for p in parts:
        try:
            nums.append(int(float(p)))
        except ValueError:
            pass
    if not nums:
        return -1
    return max(nums)

lines_gdf["voltage_v"] = lines_gdf["voltage"].apply(parse_voltage)

# Count before filtering
n_before = len(lines_gdf)
n_unknown = (lines_gdf["voltage_v"] == -1).sum()
n_discard  = lines_gdf["voltage_v"].isin(DISCARD_VOLTAGES).sum()

print(f"\nVoltage audit on {n_before} lines:")
print(f"  Unknown (no tag)   : {n_unknown}  → kept, labelled -1")
print(f"  Discard voltages   : {n_discard}  → dropped "
      f"({sorted(DISCARD_VOLTAGES)} V)")

lines_gdf = lines_gdf[~lines_gdf["voltage_v"].isin(DISCARD_VOLTAGES)].copy()
print(f"  Lines after filter : {len(lines_gdf)}")

# Voltage in kV for readability (-1 stays -1 to signal "unknown")
lines_gdf["voltage_kv"] = lines_gdf["voltage_v"].apply(
    lambda v: v // 1000 if v > 0 else -1
)

print("\nVoltage breakdown after filtering:")
print(lines_gdf["voltage_kv"].value_counts().sort_index().to_string())

# ── 3. Build node table from line endpoints ────────────────────────────────────
#
# Strategy: every LineString has a start point and an end point.
# We round each coordinate to 3 decimal places (≈ 100 m) so that
# endpoints that are very close together collapse into the same node.
# This is a simple but effective snapping approach for OSM data.

def snap(coord, decimals=3):
    """Round a (lon, lat) pair to `decimals` decimal places."""
    return (round(coord[0], decimals), round(coord[1], decimals))

node_coords = {}      # snap_key → (lon, lat) exact first-seen coords
node_counter = [0]

def get_or_create_node(coord):
    key = snap(coord)
    if key not in node_coords:
        node_coords[key] = (coord[0], coord[1])
        node_counter[0] += 1
    return key

geod = Geod(ellps="WGS84")   # for geodesic length calculations

edges = []

print("\nBuilding graph from line endpoints …")
for _, row in lines_gdf.iterrows():
    geom = row.geometry
    if geom is None or geom.is_empty:
        continue

    # A LineString has .coords — list of (lon, lat) tuples
    coords = list(geom.coords)
    if len(coords) < 2:
        continue

    start_node = get_or_create_node(coords[0])
    end_node   = get_or_create_node(coords[-1])

    if start_node == end_node:
        # Degenerate loop — skip (< 0.1 % of lines in practice)
        continue

    # Geodesic length of the full polyline (follows every bend)
    total_length_m = 0.0
    for i in range(len(coords) - 1):
        lon1, lat1 = coords[i]
        lon2, lat2 = coords[i + 1]
        _, _, dist = geod.inv(lon1, lat1, lon2, lat2)
        total_length_m += dist

    length_km = total_length_m / 1000.0

    edges.append({
        "from_node" : start_node,
        "to_node"   : end_node,
        "voltage_kv": row["voltage_kv"],
        "length_km" : round(length_km, 3),
        "osm_id"    : row.get("@id", ""),
    })

print(f"  Raw edges built    : {len(edges)}")

# ── 4. Build NetworkX graph ────────────────────────────────────────────────────

G = nx.Graph()

for key, (lon, lat) in node_coords.items():
    G.add_node(key, lon=lon, lat=lat)

for e in edges:
    G.add_edge(
        e["from_node"], e["to_node"],
        voltage_kv=e["voltage_kv"],
        length_km=e["length_km"],
        osm_id=e["osm_id"],
    )

# ── 5. Save nodes.csv and edges.csv ───────────────────────────────────────────

# Nodes
nodes_rows = []
for key, data in G.nodes(data=True):
    nodes_rows.append({
        "node_id"  : str(key),
        "longitude": data["lon"],
        "latitude" : data["lat"],
        "type"     : "endpoint",   # all derived from line endpoints
    })
nodes_df = pd.DataFrame(nodes_rows)
nodes_df.to_csv("data/clean/nodes.csv", index=False)
print(f"\nSaved data/clean/nodes.csv  ({len(nodes_df)} rows)")

# Edges
edges_df = pd.DataFrame(edges)
edges_df["from_node"] = edges_df["from_node"].astype(str)
edges_df["to_node"]   = edges_df["to_node"].astype(str)
edges_df.to_csv("data/clean/edges.csv", index=False)
print(f"Saved data/clean/edges.csv  ({len(edges_df)} rows)")

# ── 6. Summary stats ──────────────────────────────────────────────────────────

n_nodes      = G.number_of_nodes()
n_edges      = G.number_of_edges()
total_km     = edges_df["length_km"].sum()
components   = nx.number_connected_components(G)
largest_comp = max(nx.connected_components(G), key=len)

print("\n" + "="*50)
print("TRANSMISSION NETWORK — SUMMARY STATS")
print("="*50)
print(f"  Nodes (line endpoints)     : {n_nodes:,}")
print(f"  Edges (line segments)      : {n_edges:,}")
print(f"  Total line length          : {total_km:,.1f} km")
print(f"  Connected components       : {components:,}")
print(f"  Nodes in largest component : {len(largest_comp):,} "
      f"({100*len(largest_comp)/n_nodes:.1f} %)")
print("="*50)
print("\nEdge voltage breakdown:")
print(edges_df["voltage_kv"].value_counts().sort_index().to_string())

# ── 7. Folium map ─────────────────────────────────────────────────────────────

print("\nBuilding Folium map …")

VOLTAGE_COLORS = {
    500 : "#d62728",   # red      — 500 kV
    220 : "#ff7f0e",   # orange   — 220 kV
    132 : "#1f77b4",   # blue     — 132 kV
     66 : "#2ca02c",   # green    — 66 kV
     -1 : "#aaaaaa",   # grey     — unknown
}
DEFAULT_COLOR = "#888888"

m = folium.Map(location=[30.0, 69.5], zoom_start=6,
               tiles="CartoDB positron")

# Draw each line
for _, row in lines_gdf.iterrows():
    geom = row.geometry
    if geom is None or geom.is_empty:
        continue

    coords_latlon = [(lat, lon) for lon, lat in geom.coords]
    vkv = row["voltage_kv"]
    color = VOLTAGE_COLORS.get(vkv, DEFAULT_COLOR)
    label = f"{vkv} kV" if vkv > 0 else "unknown kV"
    weight = 3 if vkv in (500, 220) else 1.5

    folium.PolyLine(
        locations=coords_latlon,
        color=color,
        weight=weight,
        opacity=0.75,
        tooltip=label,
    ).add_to(m)

# Legend (simple HTML block in bottom-right)
legend_html = """
<div style="position:fixed; bottom:30px; right:30px; z-index:1000;
     background:white; padding:10px 14px; border:1px solid #ccc;
     border-radius:6px; font-size:13px; line-height:1.8;">
  <b>Voltage level</b><br>
  <span style="color:#d62728">&#9644;</span> 500 kV<br>
  <span style="color:#ff7f0e">&#9644;</span> 220 kV<br>
  <span style="color:#1f77b4">&#9644;</span> 132 kV<br>
  <span style="color:#2ca02c">&#9644;</span>  66 kV<br>
  <span style="color:#aaaaaa">&#9644;</span> Unknown
</div>
"""
m.get_root().html.add_child(folium.Element(legend_html))

m.save("outputs/grid_map.html")
print("Saved outputs/grid_map.html")
print("\nDone.")
