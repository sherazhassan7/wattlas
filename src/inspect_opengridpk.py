"""
inspect_opengridpk.py — READ-ONLY, no files written to data/clean.

Assesses the OpenGridPK pre-built GeoJSON files from:
  github.com/Williedespotic407/OpenGridPK  (built 2026-05-05)

Data provenance: OSM queried via Overpass, voltages canonically cleaned
  (typos, units, multi-values resolved; route-relation voltage inheritance;
  660 kV correctly identified as the Matiari-Lahore HVDC, not AC transmission).
Substations are already centroids (Points), not raw polygons.

Builds combined network graph, computes same metrics as OSM/WB/PTGM,
prints 4-way comparison table, saves Folium map to outputs/opengridpk_map.html.
"""

import json
import math
from collections import Counter

import numpy as np
import pandas as pd
import networkx as nx
import folium
from pyproj import Geod

geod = Geod(ellps="WGS84")

BASE = "data/external/opengridpk"

# ── 1. Load and describe each layer ──────────────────────────────────────────

print("=" * 65)
print("OPENGRIDPK — FILE SUMMARY (built 2026-05-05)")
print("=" * 65)

with open(f"{BASE}/meta.json") as f:
    meta = json.load(f)
print(f"  Built at : {meta['built_at']}")

VOLTAGE_FILES = {
    500: f"{BASE}/lines_500kv.geojson",
    220: f"{BASE}/lines_220kv.geojson",
    132: f"{BASE}/lines_132kv.geojson",
     66: f"{BASE}/lines_66kv.geojson",
}
HVDC_FILE = f"{BASE}/lines_hvdc.geojson"

all_line_feats = []
print(f"\n  {'Voltage':>8}  {'Lines':>6}  {'Length km':>10}  {'Named':>6}")
for kv, path in VOLTAGE_FILES.items():
    with open(path) as f:
        fc = json.load(f)
    feats = fc["features"]
    named = sum(1 for ft in feats if ft["properties"].get("name"))
    km    = meta["line_lengths_km"].get(f"{kv}kv", 0)
    print(f"  {kv:>7} kV  {len(feats):>6,}  {km:>10,.1f}  {named:>6}")
    for ft in feats:
        ft["_voltage_kv"] = kv
    all_line_feats.extend(feats)

with open(HVDC_FILE) as f:
    hvdc_feats = json.load(f)["features"]
hvdc_km = meta["line_lengths_km"].get("hvdc", 0)
print(f"  {'HVDC':>8}  {len(hvdc_feats):>6,}  {hvdc_km:>10,.1f}  "
      f"{sum(1 for f in hvdc_feats if f['properties'].get('name')):>6}")
print(f"\n  ← HVDC (Matiari-Lahore ±660 kV) excluded from AC graph — noted separately")

total_ac_km = sum(meta["line_lengths_km"][k] for k in ["500kv","220kv","132kv","66kv"])
print(f"\n  Total AC line km : {total_ac_km:,.1f}")
print(f"  Total lines (AC) : {len(all_line_feats):,}")

with open(f"{BASE}/substations.geojson") as f:
    sub_feats = json.load(f)["features"]
with open(f"{BASE}/generation.geojson") as f:
    gen_feats = json.load(f)["features"]

print(f"\n  Substations (Points)  : {len(sub_feats):,}")
print(f"  Generation plants     : {len(gen_feats):,}")
with_cap = [f for f in gen_feats if f["properties"].get("capacity_mw")]
print(f"    — with capacity_mw  : {len(with_cap)}")
total_mw = sum(f["properties"]["capacity_mw"] for f in with_cap)
print(f"    — total capacity    : {total_mw:,.0f} MW")

# ── 2. OSM-ID overlap with our 2026 export ───────────────────────────────────

print("\n" + "=" * 65)
print("OPENGRIDPK — OSM ID OVERLAP WITH OUR 2026 EXPORT")
print("=" * 65)

with open("data/raw/export.geojson") as f:
    osm_raw = json.load(f)["features"]
osm_line_ids = {
    f["properties"].get("@id", "").replace("way/", "")
    for f in osm_raw if f["properties"].get("power") == "line"
}

ogpk_ids = {str(ft["properties"]["osm_id"]) for ft in all_line_feats
            if ft["properties"].get("osm_id")}
overlap   = ogpk_ids & osm_line_ids

print(f"  OpenGridPK AC lines with osm_id : {len(ogpk_ids)}")
print(f"  Also in our 2026 OSM export     : {len(overlap)} ({100*len(overlap)/len(ogpk_ids):.0f}%)")
print(f"  OpenGridPK-only (not in our OSM): {len(ogpk_ids - osm_line_ids)}")
print(f"  → Same OSM source, but with canonical voltage cleanup and HVDC split.")
print(f"  → '{len(ogpk_ids - osm_line_ids)}' extra lines may come from route-relation")
print(f"    voltage inheritance (ways not tagged individually but grouped in relations).")

# ── 3. Build NetworkX graph from AC lines ─────────────────────────────────────

print("\n" + "=" * 65)
print("OPENGRIDPK — NETWORK GRAPH (AC lines only)")
print("=" * 65)

def snap(lon, lat, decimals=3):
    return (round(lon, decimals), round(lat, decimals))

node_coords = {}

def get_node(lon, lat):
    key = snap(lon, lat)
    if key not in node_coords:
        node_coords[key] = (lon, lat)
    return key

edges = []
for feat in all_line_feats:
    coords = feat["geometry"]["coordinates"]
    if len(coords) < 2:
        continue
    start = get_node(*coords[0])
    end   = get_node(*coords[-1])
    if start == end:
        continue

    length_km = 0.0
    for i in range(len(coords) - 1):
        _, _, d = geod.inv(coords[i][0], coords[i][1],
                           coords[i+1][0], coords[i+1][1])
        length_km += d / 1000.0

    edges.append({
        "from_node"  : start,
        "to_node"    : end,
        "voltage_kv" : feat["_voltage_kv"],
        "length_km"  : round(length_km, 3),
        "osm_id"     : feat["properties"].get("osm_id"),
        "name"       : feat["properties"].get("name"),
    })

G = nx.Graph()
for key in node_coords:
    G.add_node(key)
for e in edges:
    G.add_edge(e["from_node"], e["to_node"],
               voltage_kv=e["voltage_kv"], length_km=e["length_km"])

n_nodes   = G.number_of_nodes()
n_edges   = G.number_of_edges()
comps     = list(nx.connected_components(G))
n_comps   = len(comps)
largest   = max(comps, key=len)
n_larg    = len(largest)
pct_nodes = 100 * n_larg / n_nodes

# Actual geodesic line km in largest component
km_larg   = sum(
    d["length_km"]
    for u, v, d in G.edges(data=True)
    if u in largest and v in largest
)
total_line_km = sum(e["length_km"] for e in edges)
pct_km    = 100 * km_larg / total_line_km

dangling  = sum(1 for _, deg in G.degree() if deg == 1)

print(f"  Nodes            : {n_nodes:,}")
print(f"  Edges            : {n_edges:,}")
print(f"  Total km (geod.) : {total_line_km:,.1f}")
print(f"  Components       : {n_comps:,}")
print(f"  Largest — nodes  : {n_larg:,} ({pct_nodes:.1f}%)")
print(f"  Largest — km     : {km_larg:,.1f} ({pct_km:.1f}%)")
print(f"  Dangling nodes   : {dangling:,} ({100*dangling/n_nodes:.1f}%)")

# Voltage breakdown of edges
volt_counts = Counter(e["voltage_kv"] for e in edges)
print(f"\n  Edges by voltage:")
for kv in sorted(volt_counts):
    print(f"    {kv:>4} kV : {volt_counts[kv]:>5,}")

# Component size distribution
comp_sizes = sorted([len(c) for c in comps], reverse=True)
print(f"\n  Component size distribution (top 12):")
print(f"  {'Size':>6}  count")
shown = Counter(comp_sizes)
cumulative = 0
for sz in sorted(shown, reverse=True)[:12]:
    cnt = shown[sz]
    cumulative += sz * cnt
    print(f"  {sz:>6}  {cnt:>4}  {'█'*min(cnt,40)}  ({100*cumulative/n_nodes:.0f}% cum.)")

# ── 4. Substation coverage ────────────────────────────────────────────────────

print("\n" + "=" * 65)
print("OPENGRIDPK — SUBSTATION & GENERATION COVERAGE")
print("=" * 65)

# Geographic bounds of substations
sub_lats = [f["geometry"]["coordinates"][1] for f in sub_feats]
sub_lons = [f["geometry"]["coordinates"][0] for f in sub_feats]
print(f"  Substations: lat [{min(sub_lats):.2f}–{max(sub_lats):.2f}]  "
      f"lon [{min(sub_lons):.2f}–{max(sub_lons):.2f}]")

# Named substations
named_subs = [f for f in sub_feats if f["properties"].get("name")]
print(f"  Named substations: {len(named_subs)} / {len(sub_feats)}")

# Top generation plants by capacity
gen_df = pd.DataFrame([{
    "name"       : f["properties"].get("name","?"),
    "capacity_mw": f["properties"].get("capacity_mw"),
    "fuel"       : f["properties"].get("plant_source","?"),
    "lat"        : f["geometry"]["coordinates"][1],
    "lon"        : f["geometry"]["coordinates"][0],
} for f in gen_feats])

print(f"\n  Top 10 generation plants by capacity:")
top10 = gen_df[gen_df["capacity_mw"].notna()].nlargest(10, "capacity_mw")
print(top10[["name","capacity_mw","fuel"]].to_string(index=False))

# ── 5. 4-way comparison table ─────────────────────────────────────────────────

print("\n" + "=" * 82)
print("4-WAY COMPARISON")
print("=" * 82)
rows = [
    ("OSM 2026 + 500m sub-snap (sim.)",  3144, 41607, 378, 74.4, "66/132/220/500 kV"),
    ("WB  2017 standalone",               756, 10203, 242, 12.3, "66/132/220/500 kV"),
    ("PTGM 2015 (220+500 kV only)",        40,  6911,   3, 94.5, "220/500 kV only"),
    ("OpenGridPK 2026 (AC, no snap)",   n_nodes, total_line_km, n_comps, pct_km,
     "66/132/220/500 kV"),
]
hdr = (f"{'Dataset':<42} {'Nodes':>6} {'km':>8} {'Comps':>6} "
       f"{'%km largest':>12}  Voltage levels")
print(hdr)
print("-" * 82)
for name, nodes, km, comps_, pct, vlev in rows:
    print(f"{name:<42} {nodes:>6,} {km:>8,.0f} {comps_:>6,} {pct:>11.1f}%  {vlev}")
print("=" * 82)

# ── 6. Folium map ─────────────────────────────────────────────────────────────

print("\nBuilding OpenGridPK Folium map …")

COLORS = {500: "#d62728", 220: "#ff7f0e", 132: "#1f77b4", 66: "#2ca02c"}

m = folium.Map(location=[30.0, 69.5], zoom_start=6, tiles="CartoDB positron")

for feat in all_line_feats:
    coords   = feat["geometry"]["coordinates"]
    latlons  = [(c[1], c[0]) for c in coords]
    kv       = feat["_voltage_kv"]
    color    = COLORS.get(kv, "#888")
    name_tt  = feat["properties"].get("name") or f"{kv} kV"
    folium.PolyLine(
        locations=latlons,
        color=color,
        weight=2 if kv < 300 else 3,
        opacity=0.75,
        tooltip=name_tt,
    ).add_to(m)

# HVDC as thick purple dashes
for feat in hvdc_feats:
    coords  = feat["geometry"]["coordinates"]
    latlons = [(c[1], c[0]) for c in coords]
    nm      = feat["properties"].get("name", "HVDC")
    folium.PolyLine(
        locations=latlons,
        color="#8e44ad",
        weight=3,
        opacity=0.9,
        dash_array="8 4",
        tooltip=nm,
    ).add_to(m)

# Substation points (tiny circles — there are 1177 so keep them small)
for feat in sub_feats:
    lon, lat = feat["geometry"]["coordinates"][:2]
    nm = feat["properties"].get("name") or "substation"
    folium.CircleMarker(
        location=[lat, lon], radius=2,
        color="#2980b9", fill=True, fill_color="#2980b9",
        fill_opacity=0.6, tooltip=nm,
    ).add_to(m)

legend_html = """
<div style="position:fixed; bottom:30px; right:30px; z-index:1000;
     background:white; padding:10px 16px; border:1px solid #ccc;
     border-radius:6px; font-size:13px; line-height:2.0;">
  <b>OpenGridPK 2026</b><br>
  <span style="color:#d62728">&#9644;</span> 500 kV<br>
  <span style="color:#ff7f0e">&#9644;</span> 220 kV<br>
  <span style="color:#1f77b4">&#9644;</span> 132 kV<br>
  <span style="color:#2ca02c">&#9644;</span>  66 kV<br>
  <span style="color:#8e44ad">- -</span> HVDC ±660 kV<br>
  <span style="color:#2980b9">&#9679;</span> Substation
</div>
"""
m.get_root().html.add_child(folium.Element(legend_html))
m.save("outputs/opengridpk_map.html")
print("Saved outputs/opengridpk_map.html")
print("\nDone — no files written to data/clean.")
