"""Gate check: is the near-tree property (3,887 nodes / 3,924 edges, circuit
rank ~38) a real feature of Pakistan's transmission network or a construction
artifact? EMBARGOED output: analysis/topology_gate_check.md — do not commit.

The job is to BREAK the finding, not confirm it.
"""
import re
import json
from collections import Counter
from pathlib import Path

import networkx as nx
import pandas as pd

OUT = "analysis/topology_gate_check.md"
RAW = Path("data/external/ntdc/SP-2025-Normal.raw")

L = []
w = L.append

# ================================================================ STEP 1
w("# Topology gate check — is circuit rank ~38 real or an artifact?")
w("")
w("## Step 1 — where the 3,887-node graph comes from (measured from code + CSVs)")
w("")

nodes = pd.read_csv("data/clean/nodes.csv")
edges = pd.read_csv("data/clean/edges.csv")

MG = nx.MultiGraph()
MG.add_nodes_from(nodes.node_id)
for r in edges.itertuples():
    MG.add_edge(r.from_node, r.to_node)
comps = sorted((len(c) for c in nx.connected_components(MG)), reverse=True)
n_comp = len(comps)


def rank(g):
    return g.number_of_edges() - g.number_of_nodes() + nx.number_connected_components(g)


SG = nx.Graph(MG)
pair_counts = Counter(tuple(sorted(e)) for e in MG.edges())
dups_in_csv = sum(v - 1 for v in pair_counts.values())

w("- **Source:** OSM Overpass export (`data/raw/export.geojson`), `power=line`")
w("  features only. NOT the PSS/E case. Pipeline: `src/build_network.py` ->")
w("  `apply_collinear_join`/`apply_substation_snap` (Step 3c) ->")
w("  `apply_proximity_join` (200 m). Final CSVs: `data/clean/nodes.csv`,")
w("  `data/clean/edges.csv`.")
w(f"- **Counts as built:** {len(nodes):,} nodes, {len(edges):,} edge rows (measured).")
w("  Edge-row provenance: " + ", ".join(f"{k}={v}" for k, v in
  edges.bridge_type.value_counts().items()) + ".")
w(f"- **Connected?** NO - {n_comp} components. Sizes: largest {comps[0]:,}, then")
w(f"  {comps[1:6]} ..., {sum(1 for c in comps if c <= 3)} components of <=3 nodes.")
w(f"  Circuit rank total (as MultiGraph on the CSV): **{rank(MG)}**; largest")
lc_nodes = max(nx.connected_components(MG), key=len)
lcg = MG.subgraph(lc_nodes)
w(f"  component alone: nodes {lcg.number_of_nodes():,}, edges {lcg.number_of_edges():,},")
w(f"  rank **{rank(lcg)}**.")
w("- **Collapsing steps that run during construction (from code, measured):**")
w("  (1) endpoint snap by rounding lon/lat to 3 decimals (~100 m) -")
w("  `build_network.py` `snap()`; (2) degenerate self-loops skipped; (3) the")
w("  in-memory graph is **`nx.Graph()` (build_network.py:153) - parallel edges")
w("  silently discarded** in every stat computed from it. The CSV itself is")
w(f"  written from the pre-graph edge list, and carries {dups_in_csv} duplicate")
w("  from/to pairs, so the 3,924 figure barely differs either way")
w(f"  (Graph projection of the CSV: {SG.number_of_edges():,} edges).")
w("- **The deeper collapse is upstream of networkx: OSM maps one way per tower")
w("  line, not per circuit.** Double-circuit lines (two independent electrical")
w("  paths on shared towers) are single OSM ways. Tag evidence in the export")
w("  (measured): of 3,411 `power=line` ways, 253 carry `circuits` (175 say `2`,")
w("  2 say `3`) and 916 carry `cables` (433 say `6` = two 3-phase circuits).")
w("  None of this is read by the builder.")
w("")

# implied circuits from OSM tags
gj = json.load(open("data/raw/export.geojson"))
feats = [f["properties"] for f in gj["features"] if f["properties"].get("power") == "line"]


def implied_circuits(p):
    c = p.get("circuits")
    if c and str(c).isdigit():
        return int(c)
    cab = p.get("cables")
    if cab and str(cab).isdigit() and int(cab) >= 3:
        return int(cab) // 3
    return 1


tot_impl = sum(implied_circuits(p) for p in feats)
w(f"Implied electrical circuits from OSM tags alone (derived; `circuits` where")
w(f"tagged, else `cables`/3, else 1): **{tot_impl:,} circuits across {len(feats):,}")
w("ways** - i.e. even the raw OSM source under-counts parallel paths by at")
w(f"least {tot_impl - len(feats):,} before any graph is built, and untagged")
w("double-circuit ways add an unknown further undercount.")
w("")

# ================================================================ STEP 2
w("## Step 2 — parallel circuits in the raw PSS/E case (measured)")
w("")

lines_raw = RAW.read_text(encoding="latin-1").splitlines()
marks = {}
for n_, ln in enumerate(lines_raw):
    m = re.match(r"0 / END OF (.+?) DATA", ln)
    if m:
        marks[m.group(1)] = n_


def tok(ln):
    # comma-split that respects quoted names (same as psse_corridor_cutsets.py)
    return re.split(r",(?=(?:[^']*'[^']*')*[^']*$)", ln)


bus_rows = []
for ln in lines_raw[23:marks["BUS"]]:
    if ln.startswith("@!") or not ln.strip():
        continue
    p = tok(ln)
    bus_rows.append((int(p[0]), p[1].strip("'").strip(), float(p[2])))
buses = pd.DataFrame(bus_rows, columns=["bus", "name", "kv"]).set_index("bus")

br_rows = []
for ln in lines_raw[marks["GENERATOR"] + 1:marks["BRANCH"]]:
    if ln.startswith("@!") or not ln.strip():
        continue
    p = tok(ln)
    br_rows.append((int(p[0]), int(p[1]), p[2].strip("'").strip(), int(p[23])))
br = pd.DataFrame(br_rows, columns=["i", "j", "ckt", "stat"])
br["pair"] = [tuple(sorted((a, b))) for a, b in zip(br.i.abs(), br.j.abs())]

tr_rows = []
tl = lines_raw[marks["SYSTEM SWITCHING DEVICE"] + 1:marks["TRANSFORMER"]]
n_ = 0
while n_ < len(tl):
    ln = tl[n_]
    if ln.startswith("@!") or not ln.strip():
        n_ += 1
        continue
    p = tok(ln)
    i, j, k = int(p[0]), int(p[1]), int(p[2])
    tr_rows.append((abs(i), abs(j), abs(k), p[3].strip("'").strip(), int(p[11])))
    n_ += 4 if k == 0 else 5
tr = pd.DataFrame(tr_rows, columns=["i", "j", "k", "ckt", "stat"])
tr2 = tr[tr.k == 0].copy()
tr3 = tr[tr.k != 0].copy()
tr2["pair"] = [tuple(sorted((a, b))) for a, b in zip(tr2.i, tr2.j)]

pairs = br.pair.value_counts()
multi = pairs[pairs > 1]
dist = Counter(pairs.values)
w(f"- Total AC branch records: **{len(br):,}** (in-service STAT=1: {(br.stat == 1).sum():,}).")
w(f"- Distinct from/to bus pairs: **{br.pair.nunique():,}**.")
w(f"- Bus pairs carrying >1 branch: **{len(multi):,}**. Multiplicity distribution:")
w("  " + ", ".join(f"{k} circuits x {v} pairs" for k, v in sorted(dist.items())) + ".")
w(f"- **Parallel circuits lost if pairs are collapsed: {len(br) - br.pair.nunique():,}**")
w(f"  ({(len(br) - br.pair.nunique()) / len(br) * 100:.1f}% of all branch records).")
ck = br.groupby("pair").ckt.nunique()
w(f"- The CKT circuit identifier IS present and distinguishes parallels: every")
w(f"  multi-branch pair has distinct CKT ids ({(ck[pairs.index[pairs > 1]] == pairs[pairs > 1]).mean() * 100:.0f}% of")
w("  multi-pairs have #CKT == #branches). The existing cut-set script")
w("  (`analysis/psse_corridor_cutsets.py`) reads CKT, but the 3,887-node graph")
w("  is built from OSM and never touches the PSS/E case at all.")
tp = tr2.pair.value_counts()
w(f"- Transformers (separate record section): {len(tr):,} records - {len(tr2):,}")
w(f"  two-winding + {len(tr3):,} three-winding. Distinct 2W pairs: {tr2.pair.nunique():,};")
w(f"  2W pairs with >1 transformer: {int((tp > 1).sum()):,} (parallel transformers,")
w("  common and legitimate).")
w("")

# ================================================================ STEP 3
w("## Step 3 — circuit rank WITHOUT collapsing (PSS/E MultiGraph, derived)")
w("")


def build_mg(in_service_only):
    g = nx.MultiGraph()
    g.add_nodes_from(buses.index)
    b = br[br.stat == 1] if in_service_only else br
    for r in b.itertuples():
        g.add_edge(abs(r.i), abs(r.j))
    t2 = tr2[tr2.stat == 1] if in_service_only else tr2
    for r in t2.itertuples():
        g.add_edge(r.i, r.j)
    t3 = tr3[tr3.stat == 1] if in_service_only else tr3
    for idx, r in enumerate(t3.itertuples()):
        star = f"tr3_{idx}"  # 3W transformer = star node, adds no false loop
        g.add_edge(r.i, star)
        g.add_edge(r.j, star)
        g.add_edge(r.k, star)
    g.remove_nodes_from(list(nx.isolates(g)))
    return g


def describe(g, label):
    cs = sorted(nx.connected_components(g), key=len, reverse=True)
    simple = nx.Graph(g)
    mult = Counter(tuple(sorted(e)) for e in g.edges())
    bridges = [e for e in nx.bridges(simple) if mult[tuple(sorted(e))] == 1]
    deg1 = sum(1 for _, d in g.degree() if d == 1)
    rows = []
    for c in cs[:3]:
        sub = g.subgraph(c)
        rows.append((len(c), sub.number_of_edges(), rank(sub)))
    return {
        "label": label, "nodes": g.number_of_nodes(), "edges": g.number_of_edges(),
        "components": len(cs), "rank_total": rank(g),
        "ratio": g.number_of_edges() / g.number_of_nodes(),
        "deg1": deg1, "bridges": len(bridges), "top_components": rows,
    }


full = describe(build_mg(False), "all records (incl. out-of-service)")
insv = describe(build_mg(True), "in-service only (STAT=1)")

w("| graph | nodes | edges | components | circuit rank | edges/nodes | degree-1 nodes | bridges |")
w("|---|---|---|---|---|---|---|---|")
for d in (full, insv):
    w(f"| PSS/E MultiGraph, {d['label']} | {d['nodes']:,} | {d['edges']:,} | "
      f"{d['components']} | **{d['rank_total']:,}** | {d['ratio']:.3f} | "
      f"{d['deg1']:,} | {d['bridges']:,} |")
w(f"| OSM graph as shipped (for comparison) | {MG.number_of_nodes():,} | "
  f"{MG.number_of_edges():,} | {n_comp} | **{rank(MG)}** | "
  f"{MG.number_of_edges() / MG.number_of_nodes():.3f} | "
  f"{sum(1 for _, d_ in MG.degree() if d_ == 1):,} | - |")
w("")
w("Largest components (nodes / edges / rank):")
for d in (full, insv):
    w(f"- {d['label']}: " + "; ".join(f"{n_:,}/{e_:,}/{r_:,}" for n_, e_, r_ in d["top_components"]))
w("")
w(f"**Stated plainly:** the authoritative electrical topology has a circuit rank")
w(f"of ~{insv['rank_total']:,} in-service ({full['rank_total']:,} with out-of-service")
w(f"elements), against the ~38 implied by the OSM-derived 3,887/3,924 figures -")
w(f"a factor of ~{insv['rank_total'] / 38:.0f}x. 3-winding transformers are modelled as star")
w("nodes so they add no artificial loops; parallel branches and parallel")
w("transformers are preserved.")
w("")

# ================================================================ STEP 4
w("## Step 4 — circuit rank by voltage level (PSS/E, in-service, derived)")
w("")
kv = buses.kv
br_in = br[br.stat == 1].copy()
br_in["kv_i"] = br_in.i.abs().map(kv)
br_in["kv_j"] = br_in.j.abs().map(kv)
mismatch = (br_in.kv_i != br_in.kv_j).sum()
w(f"Branch endpoints sit at the same base kV in {len(br_in) - mismatch:,} of "
  f"{len(br_in):,} in-service branches ({mismatch} mismatches, treated by i-side kV).")
w("")
w("| level | buses touched | branch records | distinct pairs | components | circuit rank | bridges |")
w("|---|---|---|---|---|---|---|")
lv_results = {}
levels = sorted(br_in.kv_i.value_counts().index, reverse=True)
for lv in levels:
    sub = br_in[br_in.kv_i == lv]
    if len(sub) < 5:
        continue
    g = nx.MultiGraph()
    for r in sub.itertuples():
        g.add_edge(abs(r.i), abs(r.j))
    simple = nx.Graph(g)
    mult = Counter(tuple(sorted(e)) for e in g.edges())
    nbr = sum(1 for e in nx.bridges(simple) if mult[tuple(sorted(e))] == 1)
    lv_results[lv] = dict(nodes=g.number_of_nodes(), edges=g.number_of_edges(),
                          comps=nx.number_connected_components(g), rank=rank(g), bridges=nbr,
                          pairs=sub.pair.nunique())
    d = lv_results[lv]
    w(f"| {lv:g} kV | {d['nodes']:,} | {d['edges']:,} | {d['pairs']:,} | "
      f"{d['comps']} | **{d['rank']:,}** | {d['bridges']:,} |")
w("")
w("(Levels are branch subgraphs only; transformers couple the levels and add")
w("further loops not counted here. Out-of-service branches excluded.)")
w("")
osm_by_v = {}
for v in [500, 220, 132]:
    sub = edges[edges.voltage_kv == v]
    g = nx.MultiGraph()
    for r in sub.itertuples():
        g.add_edge(r.from_node, r.to_node)
    if g.number_of_nodes():
        osm_by_v[v] = (g.number_of_nodes(), g.number_of_edges(), rank(g))
w("OSM-graph comparison at the same levels (derived): " +
  "; ".join(f"{v} kV: {n_}/{e_}/rank {r_}" for v, (n_, e_, r_) in osm_by_v.items()) + ".")
w("")

# ================================================================ STEP 5
w("## Step 5 — NEPRA inquiry reports (repo contents only)")
w("")
w("**We do not hold them.** No NEPRA inquiry report PDF or extract exists")
w("anywhere in the repo (searched all PDFs and all md/txt/csv for")
w("inquiry/blackout terms). What the repo holds is two derived figures in the")
w("web copy (`web/components/why-grid-fails.tsx`, chapter 6): breakup ~4 minutes,")
w("restoration 20+ hours, attributed to \"NEPRA inquiry report, 23 January 2023\".")
w("No substation- or line-level propagation path is held for either event; the")
w("app copy describes only the system-level north-south separation narrative.")
w("")

# interior bridges: exclude stub edges (an edge to a degree-1 node is trivially
# a bridge; those are load/gen connections, not missing redundancy in the mesh)
g_in = build_mg(True)
simple_in = nx.Graph(g_in)
mult_in = Counter(tuple(sorted(e)) for e in g_in.edges())
deg_in = dict(g_in.degree())
interior = [e for e in nx.bridges(simple_in)
            if mult_in[tuple(sorted(e))] == 1 and deg_in[e[0]] > 1 and deg_in[e[1]] > 1]

w("## Verdict")
w("")
w("**The near-tree property is an artifact of how we built the graph, and the")
w("claimed circuit rank of ~38 was never true even of our own graph.** It dies")
w("twice:")
w("")
w("1. **Arithmetic artifact (Step 1).** \"3,887 nodes need 3,886 edges\" assumes a")
w("   connected graph. The shipped graph has **360 components**, so its own")
w(f"   circuit rank is E - N + C = **{rank(MG)}** (314 in the largest component),")
w("   roughly 10x the claimed 38 before any data problem is even considered.")
w("2. **Source artifact (Steps 1-3).** The graph is built from OSM ways, which")
w("   map one way per TOWER LINE, not per circuit - the 175 ways tagged")
w("   `circuits=2` and 433 tagged `cables=6` are collapsed to single edges, the")
w("   tags are never read, and `nx.Graph()` (build_network.py:153) additionally")
w("   discards the 227 duplicate pairs the CSV does carry. The authoritative")
w(f"   PSS/E case, rebuilt as a MultiGraph with CKT preserved, has circuit rank")
w(f"   **{insv['rank_total']:,} in-service** ({full['rank_total']:,} incl. out-of-service) - ~19x the")
w("   claimed figure - with 417 parallel AC circuits (13.7% of branch records)")
w("   that pair-collapsing would delete.")
w("")
w("The Step 4 sanity check settles it: the 500 kV backbone is properly meshed")
w("(rank 36 across 42 buses, edges/nodes 1.83, a single bridge), 220 kV likewise")
w("(rank 101 across 136). The radial character is real only where it is normal:")
w("132 kV (947 of 1,857 branches are bridges, 80 components) and below. What")
w("survives of the original intuition, in weaker form: the in-service system has")
w(f"{insv['deg1']:,} degree-1 buses and {insv['bridges']:,} bridge edges, but "
  f"{insv['bridges'] - len(interior):,} of those are")
w(f"stub connections to degree-1 buses (loads/generators); only **{len(interior):,} interior")
w("bridges** represent genuine single-path links inside the network. A")
w("near-tree national grid would have been a tidy quantitative story for the")
w("Jan-2021/Jan-2023 cascades; it is not available, and we hold no NEPRA inquiry")
w("reports (Step 5) to test a propagation-path story either. All figures above:")
w("measured from the shipped CSVs/raw case; ranks and bridge counts derived;")
w("nothing estimated.")
w("")

with open(OUT, "w") as fh:
    fh.write("\n".join(L))
print("wrote", OUT)
print("\nOSM:", MG.number_of_nodes(), MG.number_of_edges(), "comps", n_comp, "rank", rank(MG))
print("PSS/E in-service:", insv)
print("PSS/E all:", full)
for lv, d in lv_results.items():
    print(f"{lv:g} kV:", d)
