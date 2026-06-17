"""
inspect_ptgm.py — READ-ONLY, no files written to data/clean.

Loads and assesses the PTGM dataset (data/external/ptgm/).
Builds a NetworkX graph, computes topology stats, checks OSM-ID overlap,
saves a Folium map to outputs/ptgm_map.html, and prints a 3-way comparison.

Key facts established before running:
  - PTGM (2015) covers ONLY 220 kV and 500 kV — 132 kV is completely absent.
  - 40 nodes, 54 links — intentionally simplified for power-flow studies.
  - length_direct is chord (point-to-point) distance, not actual path length.
"""

import math
from collections import Counter

import pandas as pd
import numpy as np
import networkx as nx
import folium
from pyproj import Geod

geod = Geod(ellps="WGS84")

# ── 1. Load and describe PTGM CSVs ───────────────────────────────────────────

nodes_df = pd.read_csv("data/external/ptgm/ptgm_nodes.csv")
links_df  = pd.read_csv("data/external/ptgm/ptgm_links.csv")
cities_df = pd.read_csv("data/external/ptgm/ptgm_cities.csv")

print("=" * 65)
print("PTGM — NODES")
print("=" * 65)
print(f"  Total nodes : {len(nodes_df)}")
type_counts = nodes_df["type"].value_counts()
for t, c in type_counts.items():
    print(f"    {t}: {c}")

named = nodes_df["name"].notna().sum()
print(f"  Named nodes : {named} / {len(nodes_df)}")

plants = nodes_df[nodes_df["type"] == "plant"]
print(f"\n  Plants (name | MW):")
for _, r in plants.iterrows():
    print(f"    {r['name']:<35} {r['nominal_power_output']:>6.0f} MW  "
          f"  lat={r['lat']:.3f} lon={r['lon']:.3f}")

print(f"\n  Population coverage:")
print(f"    Total pop at nodes  : {nodes_df['population'].sum():,.0f}")
subs = nodes_df[nodes_df["type"] == "substation"]
top_subs = subs.nlargest(5, "population")[["name","population","lat","lon"]]
print(f"    Top 5 substations by served population:")
print(top_subs.to_string(index=False))

print("\n" + "=" * 65)
print("PTGM — LINKS")
print("=" * 65)
print(f"  Total links : {len(links_df)}")
volt_counts = links_df["voltage"].value_counts().sort_index()
print(f"  Voltage breakdown:")
for v, c in volt_counts.items():
    print(f"    {v//1000:>4} kV : {c}")

n_has_osm = links_df["osm_id"].notna().sum()
print(f"  Links with osm_id : {n_has_osm} / {len(links_df)}")
print(f"  length_direct stats (km):")
print(f"    min  : {links_df['length_direct'].min():.1f}")
print(f"    mean : {links_df['length_direct'].mean():.1f}")
print(f"    max  : {links_df['length_direct'].max():.1f}")
print(f"    total: {links_df['length_direct'].sum():,.1f}  "
      f"  ← chord distances, NOT path lengths")

print(f"\n  Extra CSVs:")
print(f"    Cities    : {len(cities_df)} cities, "
      f"each assigned to nearest substation")
industries_df = pd.read_csv("data/external/ptgm/ptgm_industries.csv")
print(f"    Industries: {len(industries_df)} industrial sites")

# ── 2. Build NetworkX graph ───────────────────────────────────────────────────

print("\n" + "=" * 65)
print("PTGM — NETWORK GRAPH")
print("=" * 65)

G = nx.MultiGraph()   # PTGM has parallel edges (multiple circuits)
for _, r in nodes_df.iterrows():
    G.add_node(int(r["nid"]), lat=r["lat"], lon=r["lon"],
               node_type=r["type"], name=r["name"])

parallel_edges = 0
for _, r in links_df.iterrows():
    n1, n2 = int(r["nid1"]), int(r["nid2"])
    if G.has_edge(n1, n2):
        parallel_edges += 1
    G.add_edge(n1, n2,
               voltage_kv=int(r["voltage"]) // 1000,
               length_direct_km=r["length_direct"],
               osm_id=r.get("osm_id"))

# Convert to simple Graph for component analysis
G_simple = nx.Graph(G)

comps       = list(nx.connected_components(G_simple))
n_comps     = len(comps)
largest     = max(comps, key=len)
n_largest   = len(largest)
pct_nodes   = 100 * n_largest / len(nodes_df)
total_km    = links_df["length_direct"].sum()
km_largest = 0.0
for u, v, d in G.edges(data=True):
    if u in largest and v in largest:
        val = d.get("length_direct_km")
        if val is not None and not math.isnan(float(val)):
            km_largest += float(val)
pct_km = 100 * km_largest / total_km if total_km > 0 else 0

print(f"  Nodes         : {G.number_of_nodes()}")
print(f"  Edges (links) : {len(links_df)}  ({parallel_edges} parallel / multi-circuit)")
print(f"  Total km      : {total_km:,.1f}  (chord distances)")
print(f"  Components    : {n_comps}")
print(f"  Largest comp  : {n_largest} nodes ({pct_nodes:.1f}%)")
print(f"  Largest km    : {km_largest:,.1f} ({pct_km:.1f}%)")
print(f"  Dangling nodes: "
      f"{sum(1 for _,d in G_simple.degree() if d==1)} / {len(nodes_df)}")

if n_comps > 1:
    print(f"\n  Isolated components:")
    for c in sorted(comps, key=len, reverse=True)[1:]:
        names = [nodes_df.loc[nodes_df['nid']==n,'name'].values[0]
                 for n in c if not pd.isna(
                     nodes_df.loc[nodes_df['nid']==n,'name'].values[0]
                 )]
        types = [nodes_df.loc[nodes_df['nid']==n,'type'].values[0] for n in c]
        print(f"    size {len(c)}: {names if names else list(c)}  types={types}")

# ── 3. OSM-ID overlap with our export ────────────────────────────────────────

print("\n" + "=" * 65)
print("PTGM — OSM ID OVERLAP WITH OUR 2026 EXPORT")
print("=" * 65)

import json, re
with open("data/raw/export.geojson") as f:
    osm_feats = json.load(f)["features"]
osm_ids = {f["properties"].get("@id","").replace("way/","")
           for f in osm_feats if f["properties"].get("power") == "line"}

ptgm_link_osm_ids = set(
    str(int(v)) for v in links_df["osm_id"].dropna()
)
overlap = ptgm_link_osm_ids & osm_ids

print(f"  PTGM links with osm_id    : {len(ptgm_link_osm_ids)}")
print(f"  Those also in 2026 OSM    : {len(overlap)}")
print(f"  PTGM-only (not in OSM)    : {len(ptgm_link_osm_ids - osm_ids)}")
print(f"  → {100*len(overlap)/max(len(ptgm_link_osm_ids),1):.0f}% of PTGM links "
      f"are OSM-derived (same original source).")

# ── 4. Geographic coverage ────────────────────────────────────────────────────

print("\n" + "=" * 65)
print("PTGM — GEOGRAPHIC / THEMATIC COVERAGE")
print("=" * 65)

print("\n  Node locations (lat/lon bounds by type):")
for t in ["substation", "plant"]:
    sub = nodes_df[nodes_df["type"] == t]
    print(f"    {t}: lat [{sub['lat'].min():.2f}–{sub['lat'].max():.2f}]  "
          f"lon [{sub['lon'].min():.2f}–{sub['lon'].max():.2f}]")

# Which provinces are roughly covered?
# Pakistan provinces rough lat/lon ranges:
# Sindh: lat 23-28, lon 66-71
# Punjab: lat 28-34, lon 69-75
# Balochistan: lat 24-32, lon 60-69
# KPK: lat 31-37, lon 69-74
# AJK/GB: lat 33-37, lon 72-77
def province_guess(lat, lon):
    if lon < 67:       return "Balochistan(W)"
    if lat < 27 and lon < 70: return "Sindh/Baloch"
    if lat < 29:       return "Sindh"
    if lat < 33 and lon > 71: return "Punjab"
    if lat < 33:       return "Punjab/Baloch"
    return "KPK/North"

node_provinces = nodes_df.apply(
    lambda r: province_guess(r["lat"], r["lon"]), axis=1
)
print(f"\n  Rough provincial distribution of nodes:")
for p, c in node_provinces.value_counts().items():
    print(f"    {p}: {c}")

print(f"\n  Southernmost node: lat {nodes_df['lat'].min():.3f}")
print(f"  Northernmost node: lat {nodes_df['lat'].max():.3f}")
print(f"  Westernmost node : lon {nodes_df['lon'].min():.3f}")
print(f"  Easternmost node : lon {nodes_df['lon'].max():.3f}")

# ── 5. Comparison table ───────────────────────────────────────────────────────

print("\n" + "=" * 80)
print("3-WAY COMPARISON: OSM-2026 (500m snap sim.) vs WB-2017 vs PTGM-2015")
print("=" * 80)

rows = [
    ("OSM 2026 + 500m sub-snap (sim.)", 3144,  41607, 378, 74.4, "132/220/500 kV"),
    ("WB  2017 standalone",              756,  10203, 242, 12.3, "132/220/500 kV"),
    ("PTGM 2015 (220+500 kV only)",      40,    total_km, n_comps, pct_km, "220/500 kV only"),
]
hdr = (f"{'Dataset':<40} {'Nodes':>6} {'km':>8} {'Comps':>6} "
       f"{'%km largest':>12}  Voltage levels")
print(hdr)
print("-" * 80)
for name, nodes, km, comps, pct, vlev in rows:
    print(f"{name:<40} {nodes:>6,} {km:>8,.0f} {comps:>6,} {pct:>11.1f}%  {vlev}")
print("=" * 80)

# ── 6. Folium map ─────────────────────────────────────────────────────────────

print("\nBuilding PTGM Folium map …")

m = folium.Map(location=[30.0, 69.5], zoom_start=6, tiles="CartoDB positron")

VOLT_COLORS = {500: "#d62728", 220: "#ff7f0e"}

# Draw links
for _, r in links_df.iterrows():
    n1 = nodes_df[nodes_df["nid"] == r["nid1"]].iloc[0]
    n2 = nodes_df[nodes_df["nid"] == r["nid2"]].iloc[0]
    vkv    = int(r["voltage"]) // 1000
    color  = VOLT_COLORS.get(vkv, "#888")
    folium.PolyLine(
        locations=[[n1["lat"], n1["lon"]], [n2["lat"], n2["lon"]]],
        color=color,
        weight=2.5,
        opacity=0.85,
        tooltip=f"{vkv} kV  |  {r['length_direct']:.1f} km (chord)",
    ).add_to(m)

# Draw nodes — size proportional to log(population+1), colour by type
NODE_COLORS = {"substation": "#2980b9", "plant": "#27ae60"}
for _, r in nodes_df.iterrows():
    pop    = r["population"] if not pd.isna(r["population"]) else 0
    radius = max(4, min(14, 3 + math.log10(pop + 1) * 2))
    label  = (f"{r['name']} ({r['type']})"
              if not pd.isna(r["name"]) else f"nid={r['nid']} ({r['type']})")
    if not pd.isna(r["nominal_power_output"]):
        label += f"  |  {r['nominal_power_output']:.0f} MW"
    if pop > 0:
        label += f"  |  pop ~{pop:,.0f}"

    folium.CircleMarker(
        location=[r["lat"], r["lon"]],
        radius=radius,
        color="#333",
        weight=1,
        fill=True,
        fill_color=NODE_COLORS.get(r["type"], "#888"),
        fill_opacity=0.85,
        tooltip=label,
    ).add_to(m)

# Mark cities (small grey dots) — skip any with missing coordinates
for _, r in cities_df.iterrows():
    if pd.isna(r["lat"]) or pd.isna(r["lon"]):
        continue
    folium.CircleMarker(
        location=[r["lat"], r["lon"]],
        radius=2,
        color="#aaa",
        fill=True,
        fill_color="#ccc",
        fill_opacity=0.5,
        tooltip=f"{r['name']} (city, pop {r['population']:,})",
    ).add_to(m)

legend_html = """
<div style="position:fixed; bottom:30px; right:30px; z-index:1000;
     background:white; padding:10px 16px; border:1px solid #ccc;
     border-radius:6px; font-size:13px; line-height:2.0;">
  <b>PTGM 2015 (220+500 kV)</b><br>
  <span style="color:#d62728">&#9644;</span> 500 kV line<br>
  <span style="color:#ff7f0e">&#9644;</span> 220 kV line<br>
  <span style="color:#2980b9">&#9679;</span> Substation node<br>
  <span style="color:#27ae60">&#9679;</span> Power plant node<br>
  <span style="color:#ccc">&#9679;</span> City (demand point)
</div>
"""
m.get_root().html.add_child(folium.Element(legend_html))
m.save("outputs/ptgm_map.html")
print("Saved outputs/ptgm_map.html")
print("\nDone — no files written to data/clean.")
