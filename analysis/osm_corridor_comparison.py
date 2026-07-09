"""
Compare inter-provincial corridor capacity implied by our OSM-derived network
(data/clean/nodes.csv + edges.csv) against the measured PSS/E cut-sets.

The OSM layer has line voltage and length but NO thermal ratings, so the "old
estimate" is: count cross-province circuits by voltage x typical per-circuit MVA.
Assumed typical ratings (independent of the PSS/E case):
    500 kV ~ 1,500 MVA   220 kV ~ 450 MVA   132 kV ~ 110 MVA   66 kV ~ 40 MVA
Edges with unknown voltage (-1) are counted but excluded from MVA (flagged).

Province assignment for OSM endpoints uses the same coordinate rule as the
engine (src.regional_balance.province_label), so this comparison inherits its
~85-90% border accuracy — part of why the OSM numbers are soft.

Output: analysis/osm_corridor_comparison.csv
"""

import sys
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
from src.regional_balance import province_label  # noqa: E402

TYP_MVA = {500: 1500.0, 230: 450.0, 220: 450.0, 132: 110.0, 110: 110.0, 66: 40.0}

nodes = pd.read_csv(REPO / "data/clean/nodes.csv").set_index("node_id")
edges = pd.read_csv(REPO / "data/clean/edges.csv")

rows = []
for r in edges.itertuples():
    try:
        a = nodes.loc[r.from_node]
        b = nodes.loc[r.to_node]
    except KeyError:
        continue
    pa = province_label(a["latitude"], a["longitude"])
    pb = province_label(b["latitude"], b["longitude"])
    if pa == pb:
        continue
    lo, hi = sorted([pa, pb])
    kv = int(r.voltage_kv)
    rows.append(dict(
        corridor=f"{lo}<->{hi}", voltage_kv=kv,
        est_mva=TYP_MVA.get(kv, float("nan")),
        length_km=r.length_km, osm_id=r.osm_id, source=r.source,
    ))

cross = pd.DataFrame(rows)
cross.to_csv(REPO / "analysis/osm_corridor_comparison.csv", index=False)

summary = cross.groupby("corridor").agg(
    n_circuits=("est_mva", "size"),
    n_unknown_kv=("voltage_kv", lambda s: int((s == -1).sum())),
    est_mva_known=("est_mva", "sum"),
)
by_kv = (cross.groupby(["corridor", "voltage_kv"]).size()
         .unstack(fill_value=0))

print("=== OSM-derived cross-province circuits ===")
print(summary.to_string())
print("\n=== circuit count by voltage ===")
print(by_kv.to_string())
