"""Export the N-1 corridor contingency sweep for the map.

Runs corridor_n1_adequacy() (src/corridor_stress.py) on the FY25 evening
peak baseline and writes web/public/data/corridor_n1.json keyed by
corridor id. Zonal energy-balance adequacy under single-element loss —
NOT stability or power flow; the honest label is embedded and shown.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))
from corridor_stress import corridor_n1_adequacy, load_corridors  # noqa: E402
from regional_balance import (  # noqa: E402
    compute_regional_balance, load_regional_state,
)

OUT = REPO / "web/public/data/corridor_n1.json"


def main() -> None:
    state = load_regional_state(
        plants_path=str(REPO / "data/clean/plants_master.csv"),
        weights_path=str(REPO / "data/clean/pk_spatial_weights.csv"),
    )
    bal = compute_regional_balance(state, "peak")
    edges = load_corridors()
    res = corridor_n1_adequacy(bal, edges)

    corridors = {}
    for c in res["contingencies"]:
        strand = {z: v for z, v in c["additional_unserved_mw"].items()
                  if v > 0.05}
        corridors[c["corridor"]] = dict(
            kind=c["kind"],
            capacity_mw=round(c["capacity_mw"], 1),
            base_flow_mw=c["base_flow_mw"],
            classification=c["classification"],
            additional_unserved_total_mw=c["additional_unserved_total_mw"],
            additional_unserved_by_zone_mw=strand,
            absorbed_mw=c["absorbed_mw"],
        )

    out = dict(
        label=res["label"],
        capacity_basis=res["capacity_basis"],
        scenario="peak (FY25 evening reference, 29,201 MW measured)",
        base=res["base"],
        corridors=corridors,
    )
    OUT.write_text(json.dumps(out, ensure_ascii=False))
    print(f"wrote {OUT.relative_to(REPO)}")
    for cid, c in corridors.items():
        tag = ("CRITICAL " + ", ".join(
            f"{z} +{v:,.0f} MW" for z, v in
            c["additional_unserved_by_zone_mw"].items())
            if c["classification"] == "critical" else "absorbed")
        print(f"  {cid:<28} cap {c['capacity_mw']:>8,.0f}  "
              f"base {c['base_flow_mw']:>7,.0f}  {tag}")


if __name__ == "__main__":
    main()
