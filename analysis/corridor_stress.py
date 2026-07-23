"""
Stage 3 precompute: corridor stress table (audit CSV) + static map data.

The corridor math lives in src/corridor_stress.py (shared with the live
Wattlas API, which computes the same numbers for user-defined scenarios).
This script evaluates a fixed scenario x action matrix through the REAL
engine (src/regional_balance.py) and writes:

  analysis/corridor_stress.csv            audit table, every scenario x action
                                          x corridor row with capacity
                                          sensitivity (min/max cut-set)
  web/public/data/corridor_stress.json    static fallback for the map (used
                                          when the FastAPI backend is offline)
  web/public/data/corridor_lines.geojson  member-line geometries per corridor:
                                          the KMZ routes Stage 2 matched to
                                          in-service cut-set branches, plus a
                                          schematic straight line for the
                                          Matiari-Lahore HVDC (no KMZ route)

See src/corridor_stress.py for the honesty contract (zonal estimate,
capacity-proportional routing, NOT power flow) — its HONEST_LABEL string is
embedded in the JSON and shown on the map.
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))
from corridor_stress import (  # noqa: E402
    HONEST_LABEL, corridor_stress_from_balance, load_corridors, zone_balances,
)
from regional_balance import (  # noqa: E402
    DEMAND_SCENARIOS, apply_regional_scenario, compute_regional_balance,
    load_regional_state,
)

CUT_CSV = REPO / "analysis/psse_cutset_branches.csv"
LINES_GJ = REPO / "data/clean/ntdc_lines.geojson"
SUBS_GJ = REPO / "data/clean/ntdc_substations.geojson"
OUT_CSV = REPO / "analysis/corridor_stress.csv"
OUT_JSON = REPO / "web/public/data/corridor_stress.json"
OUT_GJ = REPO / "web/public/data/corridor_lines.geojson"

# Engine-evaluated scenario actions (all references exist in plants_master):
ACTIONS: list[dict] = [
    {"id": "baseline", "label": "Baseline (no action)", "action": None},
    {"id": "retire_sahiwal",
     "label": "Retire Sahiwal Coal (1,320 MW, Punjab)",
     "action": {"type": "RETIRE_PLANT", "plant_ref": "Sahiwal Coal Power Plant"}},
    {"id": "retire_hub",
     "label": "Retire Hub Power (1,292 MW oil, Balochistan)",
     "action": {"type": "RETIRE_PLANT", "plant_ref": "Hub Power Plant"}},
    {"id": "add_solar_punjab",
     "label": "Add 2,000 MW solar near Multan (Punjab)",
     "action": {"type": "ADD_PLANT", "fuel": "solar", "capacity_mw": 2000,
                "lat": 30.20, "lon": 71.50, "name": "Scenario solar (Multan)"}},
    {"id": "add_wind_sindh",
     "label": "Add 1,000 MW wind at Jhimpir (Sindh)",
     "action": {"type": "ADD_PLANT", "fuel": "wind", "capacity_mw": 1000,
                "lat": 25.02, "lon": 68.02, "name": "Scenario wind (Jhimpir)"}},
]


def corridor_member_lines(edges) -> dict[str, list[int]]:
    """kmz_line_id lists per corridor: KMZ routes whose Stage-2 attached bus
    pair coincides with an in-service cut-set branch of that corridor."""
    cut = pd.read_csv(CUT_CSV)
    cut = cut[cut["in_service"] == 1]
    pair_to_corr: dict[frozenset, str] = {}
    for r in cut.itertuples():
        pair_to_corr[frozenset((int(r.bus_i), int(r.bus_j)))] = r.corridor

    members: dict[str, set[int]] = {e["id"]: set() for e in edges}
    lines = json.load(LINES_GJ.open())
    for f in lines["features"]:
        p = f["properties"]
        if "psse_from_bus" not in p:
            continue
        fro = {int(x) for x in str(p["psse_from_bus"]).split(";")}
        to = {int(x) for x in str(p["psse_to_bus"]).split(";")}
        for i in fro:
            for j in to:
                corr = pair_to_corr.get(frozenset((i, j)))
                if corr and corr in members:
                    members[corr].add(p["kmz_line_id"])
    return {k: sorted(v) for k, v in members.items()}


def build_corridor_geojson(edges, members) -> dict:
    lines = json.load(LINES_GJ.open())
    by_id = {f["properties"]["kmz_line_id"]: f for f in lines["features"]}
    feats = []
    for e in edges:
        for lid in members.get(e["id"], []):
            src = by_id[lid]
            feats.append({
                "type": "Feature",
                "geometry": src["geometry"],
                "properties": {
                    "corridor": e["id"],
                    "kmz_line_id": lid,
                    "kmz_name": src["properties"]["name"],
                    "kind": e["kind"],
                    "geometry_source": "NTDC GIS route (permissioned)",
                },
            })
    # HVDC bipole: no KMZ route exists. A straight converter-to-converter
    # line would cut through Indian territory (Pakistan's eastern border
    # bows west between Sindh and Lahore), so route schematic WAYPOINTS
    # along the real corridor belt (Matiari -> Khairpur -> Rahim Yar Khan
    # -> Bahawalpur west -> Multan east -> Vehari -> Okara -> Lahore),
    # anchored on the two matched converter stations at the ends.
    subs = json.load(SUBS_GJ.open())
    pts = {f["properties"].get("psse_bus"): f["geometry"]["coordinates"]
           for f in subs["features"]}
    if 86 in pts and 29 in pts:
        hvdc_via = [
            [68.900, 26.800],   # Naushahro Feroze belt
            [69.700, 27.800],   # Khairpur / Pano Akil
            [70.300, 28.450],   # Rahim Yar Khan
            [71.100, 29.350],   # Liaquatpur / Bahawalpur west
            [71.650, 30.050],   # Lodhran / Multan east
            [72.550, 30.650],   # Vehari / Mailsi
            [73.300, 31.000],   # Okara belt
        ]
        feats.append({
            "type": "Feature",
            "geometry": {"type": "LineString",
                         "coordinates": [pts[86], *hvdc_via, pts[29]]},
            "properties": {
                "corridor": "Punjab<->Sindh HVDC",
                "kmz_line_id": None,
                "kmz_name": "Matiari–Lahore ±660 kV HVDC (schematic route)",
                "kind": "hvdc",
                "geometry_source": ("schematic waypoint route between the "
                                    "matched converter stations via the "
                                    "RYK-Multan corridor (real route not in "
                                    "the NTDC KMZ); inside PK territory"),
            },
        })
    return {"type": "FeatureCollection", "name": "corridor_lines",
            "features": feats}


def main() -> None:
    state = load_regional_state(
        plants_path=str(REPO / "data/clean/plants_master.csv"),
        weights_path=str(REPO / "data/clean/pk_spatial_weights.csv"),
    )
    edges = load_corridors()
    members = corridor_member_lines(edges)

    csv_rows = []
    json_entries = {}
    for scen in ("peak", "average", "night_peak"):
        for act in ACTIONS:
            if act["action"] is None:
                bal = compute_regional_balance(state, scen)
                desc = "baseline"
            else:
                res = apply_regional_scenario(state, act["action"], scenario=scen)
                bal = res.after_prov
                desc = res.action_desc
            corr_out = corridor_stress_from_balance(bal, edges)
            prov_info = {
                p: dict(balance_mw=float(bal.loc[p, "balance_mw"]),
                        transfer_mw=float(bal.loc[p, "transfer_mw"]),
                        demand_mw=float(bal.loc[p, "demand_mw"]),
                        avail_mw=float(bal.loc[p, "avail_mw"]))
                for p in bal.index if p != "SYSTEM"
            }
            for c in corr_out:
                csv_rows.append(dict(
                    scenario=scen,
                    demand_mw=DEMAND_SCENARIOS[scen]["mw"],
                    action=act["id"], action_label=act["label"],
                    action_desc=desc,
                    corridor=c["corridor"], kind=c["kind"],
                    required_transfer_mw=c["required_mw"],
                    capacity_in_service=c["capacity"],
                    capacity_min=c["capacity_min"],
                    capacity_max=c["capacity_max"],
                    utilization=c["utilization"],
                    utilization_at_min_cap=round(
                        c["required_mw"] / c["capacity_min"], 4)
                    if c["capacity_min"] > 0 else "",
                    utilization_at_max_cap=round(
                        c["required_mw"] / c["capacity_max"], 4)
                    if c["capacity_max"] > 0 else "",
                    n_member_routes_on_map=len(members.get(c["corridor"], [])),
                ))
            json_entries.setdefault(scen, {})[act["id"]] = dict(
                corridors=corr_out, provinces=prov_info,
                zones=zone_balances(bal))

    with OUT_CSV.open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(csv_rows[0].keys()))
        w.writeheader()
        w.writerows(csv_rows)

    out = dict(
        label=HONEST_LABEL,
        capacity_source=("measured: PSS/E SP-2025-Normal inter-provincial "
                         "cut-sets (analysis/psse_corridor_capacity.csv)"),
        transfer_source=("modeled: src/regional_balance.py zonal balance — "
                         "surplus->deficit pool, PTGM demand shares, "
                         "assumption-labeled availability factors"),
        routing=("capacity-proportional Laplacian allocation over the "
                 "5-zone corridor graph (deterministic; parallel corridors "
                 "split in proportion to capacity)"),
        scenarios=[dict(id=s, label=DEMAND_SCENARIOS[s]["label"],
                        time=DEMAND_SCENARIOS[s]["time"],
                        demand_mw=DEMAND_SCENARIOS[s]["mw"])
                   for s in ("peak", "average", "night_peak")],
        actions=[dict(id=a["id"], label=a["label"]) for a in ACTIONS],
        entries=json_entries,
    )
    OUT_JSON.write_text(json.dumps(out, ensure_ascii=False))
    OUT_GJ.write_text(json.dumps(build_corridor_geojson(edges, members),
                                 ensure_ascii=False))

    # report
    print(f"wrote {OUT_CSV.name}, {OUT_JSON.name}, {OUT_GJ.name}\n")
    print("corridor map-geometry coverage (in-service cut-set members):")
    for e in edges:
        print(f"  {e['id']:<28} {len(members.get(e['id'], [])):>3} routes")
    print("\nbaseline peak:")
    for c in json_entries["peak"]["baseline"]["corridors"]:
        bar = "#" * int(min(c["utilization"], 1.2) * 30)
        print(f"  {c['corridor']:<28} req {c['required_mw']:>7,.0f} / "
              f"cap {c['capacity']:>8,.0f}  {c['utilization']*100:5.1f}%  {bar}")
    p = json_entries["peak"]["baseline"]["provinces"]
    print("\nprovince balances (peak baseline):")
    for prov, d in p.items():
        print(f"  {prov:<12} balance {d['balance_mw']:>8,.0f} MW  "
              f"transfer {d['transfer_mw']:>8,.0f} MW")


if __name__ == "__main__":
    main()
