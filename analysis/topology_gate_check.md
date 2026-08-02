# Topology gate check — is circuit rank ~38 real or an artifact?

## Step 1 — where the 3,887-node graph comes from (measured from code + CSVs)

- **Source:** OSM Overpass export (`data/raw/export.geojson`), `power=line`
  features only. NOT the PSS/E case. Pipeline: `src/build_network.py` ->
  `apply_collinear_join`/`apply_substation_snap` (Step 3c) ->
  `apply_proximity_join` (200 m). Final CSVs: `data/clean/nodes.csv`,
  `data/clean/edges.csv`.
- **Counts as built:** 3,887 nodes, 3,924 edge rows (measured).
  Edge-row provenance: osm_original=2817, substation_snap=1015, collinear_join=92.
- **Connected?** NO - 360 components. Sizes: largest 2,357, then
  [41, 31, 30, 27, 23] ..., 235 components of <=3 nodes.
  Circuit rank total (as MultiGraph on the CSV): **397**; largest
  component alone: nodes 2,357, edges 2,670,
  rank **314**.
- **Collapsing steps that run during construction (from code, measured):**
  (1) endpoint snap by rounding lon/lat to 3 decimals (~100 m) -
  `build_network.py` `snap()`; (2) degenerate self-loops skipped; (3) the
  in-memory graph is **`nx.Graph()` (build_network.py:153) - parallel edges
  silently discarded** in every stat computed from it. The CSV itself is
  written from the pre-graph edge list, and carries 227 duplicate
  from/to pairs, so the 3,924 figure barely differs either way
  (Graph projection of the CSV: 3,697 edges).
- **The deeper collapse is upstream of networkx: OSM maps one way per tower
  line, not per circuit.** Double-circuit lines (two independent electrical
  paths on shared towers) are single OSM ways. Tag evidence in the export
  (measured): of 3,411 `power=line` ways, 253 carry `circuits` (175 say `2`,
  2 say `3`) and 916 carry `cables` (433 say `6` = two 3-phase circuits).
  None of this is read by the builder.

Implied electrical circuits from OSM tags alone (derived; `circuits` where
tagged, else `cables`/3, else 1): **3,863 circuits across 3,411
ways** - i.e. even the raw OSM source under-counts parallel paths by at
least 452 before any graph is built, and untagged
double-circuit ways add an unknown further undercount.

## Step 2 — parallel circuits in the raw PSS/E case (measured)

- Total AC branch records: **3,040** (in-service STAT=1: 2,292).
- Distinct from/to bus pairs: **2,623**.
- Bus pairs carrying >1 branch: **374**. Multiplicity distribution:
  1 circuits x 2249 pairs, 2 circuits x 342 pairs, 3 circuits x 21 pairs, 4 circuits x 11 pairs.
- **Parallel circuits lost if pairs are collapsed: 417**
  (13.7% of all branch records).
- The CKT circuit identifier IS present and distinguishes parallels: every
  multi-branch pair has distinct CKT ids (100% of
  multi-pairs have #CKT == #branches). The existing cut-set script
  (`analysis/psse_corridor_cutsets.py`) reads CKT, but the 3,887-node graph
  is built from OSM and never touches the PSS/E case at all.
- Transformers (separate record section): 3,501 records - 3,501
  two-winding + 0 three-winding. Distinct 2W pairs: 3,286;
  2W pairs with >1 transformer: 132 (parallel transformers,
  common and legitimate).

## Step 3 — circuit rank WITHOUT collapsing (PSS/E MultiGraph, derived)

| graph | nodes | edges | components | circuit rank | edges/nodes | degree-1 nodes | bridges |
|---|---|---|---|---|---|---|---|
| PSS/E MultiGraph, all records (incl. out-of-service) | 5,231 | 6,541 | 8 | **1,318** | 1.250 | 3,187 | 3,691 |
| PSS/E MultiGraph, in-service only (STAT=1) | 4,689 | 5,372 | 26 | **709** | 1.146 | 2,906 | 3,726 |
| OSM graph as shipped (for comparison) | 3,887 | 3,924 | 360 | **397** | 1.010 | 1,114 | - |

Largest components (nodes / edges / rank):
- all records (incl. out-of-service): 5,150/6,464/1,315; 38/40/3; 24/23/0
- in-service only (STAT=1): 4,538/5,243/706; 22/21/0; 10/9/0

**Stated plainly:** the authoritative electrical topology has a circuit rank
of ~709 in-service (1,318 with out-of-service
elements), against the ~38 implied by the OSM-derived 3,887/3,924 figures -
a factor of ~19x. 3-winding transformers are modelled as star
nodes so they add no artificial loops; parallel branches and parallel
transformers are preserved.

## Step 4 — circuit rank by voltage level (PSS/E, in-service, derived)

Branch endpoints sit at the same base kV in 2,290 of 2,292 in-service branches (2 mismatches, treated by i-side kV).

| level | buses touched | branch records | distinct pairs | components | circuit rank | bridges |
|---|---|---|---|---|---|---|
| 500 kV | 42 | 77 | 60 | 1 | **36** | 1 |
| 220 kV | 136 | 231 | 167 | 6 | **101** | 15 |
| 132 kV | 1,605 | 1,857 | 1,694 | 80 | **332** | 947 |
| 66 kV | 125 | 95 | 92 | 35 | **5** | 84 |
| 33 kV | 30 | 22 | 22 | 8 | **0** | 22 |
| 11 kV | 13 | 8 | 8 | 5 | **0** | 8 |

(Levels are branch subgraphs only; transformers couple the levels and add
further loops not counted here. Out-of-service branches excluded.)

OSM-graph comparison at the same levels (derived): 500 kV: 192/223/rank 48; 220 kV: 296/299/rank 52; 132 kV: 1641/1388/rank 62.

## Step 5 — NEPRA inquiry reports (repo contents only)

**We do not hold them.** No NEPRA inquiry report PDF or extract exists
anywhere in the repo (searched all PDFs and all md/txt/csv for
inquiry/blackout terms). What the repo holds is two derived figures in the
web copy (`web/components/why-grid-fails.tsx`, chapter 6): breakup ~4 minutes,
restoration 20+ hours, attributed to "NEPRA inquiry report, 23 January 2023".
No substation- or line-level propagation path is held for either event; the
app copy describes only the system-level north-south separation narrative.

## Verdict

**The near-tree property is an artifact of how we built the graph, and the
claimed circuit rank of ~38 was never true even of our own graph.** It dies
twice:

1. **Arithmetic artifact (Step 1).** "3,887 nodes need 3,886 edges" assumes a
   connected graph. The shipped graph has **360 components**, so its own
   circuit rank is E - N + C = **397** (314 in the largest component),
   roughly 10x the claimed 38 before any data problem is even considered.
2. **Source artifact (Steps 1-3).** The graph is built from OSM ways, which
   map one way per TOWER LINE, not per circuit - the 175 ways tagged
   `circuits=2` and 433 tagged `cables=6` are collapsed to single edges, the
   tags are never read, and `nx.Graph()` (build_network.py:153) additionally
   discards the 227 duplicate pairs the CSV does carry. The authoritative
   PSS/E case, rebuilt as a MultiGraph with CKT preserved, has circuit rank
   **709 in-service** (1,318 incl. out-of-service) - ~19x the
   claimed figure - with 417 parallel AC circuits (13.7% of branch records)
   that pair-collapsing would delete.

The Step 4 sanity check settles it: the 500 kV backbone is properly meshed
(rank 36 across 42 buses, edges/nodes 1.83, a single bridge), 220 kV likewise
(rank 101 across 136). The radial character is real only where it is normal:
132 kV (947 of 1,857 branches are bridges, 80 components) and below. What
survives of the original intuition, in weaker form: the in-service system has
2,906 degree-1 buses and 3,726 bridge edges, but 2,904 of those are
stub connections to degree-1 buses (loads/generators); only **822 interior
bridges** represent genuine single-path links inside the network. A
near-tree national grid would have been a tidy quantitative story for the
Jan-2021/Jan-2023 cascades; it is not available, and we hold no NEPRA inquiry
reports (Step 5) to test a propagation-path story either. All figures above:
measured from the shipped CSVs/raw case; ranks and bridge counts derived;
nothing estimated.
