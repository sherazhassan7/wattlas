"""District climate-risk index for the Explore map.

DERIVED INDEX, equal weights, three components - each computed, none
invented, each shown separately on the hover card:

1. flood_share      district area under water in the 2022 floods
                    (UNOSAT VIIRS composite; MEASURED extent).
2. unserved_today   the district's unserved MW at today's 11pm peak,
                    allocated exactly the way the site already does it:
                    engine province unserved -> deficit DISCOs pro rata
                    to their base residual deficit (disco_balance.json)
                    -> districts by base-year demand share
                    (district_demand.json). DERIVED.
3. added_worst      how much MORE demand goes without power in the
                    worst-case climate year (drought + 2050 SSP5-8.5
                    heatwave +3C + 2022 floods) than today. "Without
                    power" counts flood-disconnected demand per
                    district (data/clean/flood_2022_exposure.csv), the
                    same convention as the worst-case card - otherwise
                    a flooded district would read as relieved. DERIVED.

Each component is scaled by its own 95th percentile (capped at 1;
zeros stay zero - rank scaling would hand tied zeros a mid percentile)
and averaged with equal weights. Rating: high >= 0.55, medium >= 0.30.
No separate per-district heat term: only national projections exist,
so heat enters through component 3.

Output: web/public/data/district_climate_risk.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "src"))

from regional_balance import (  # noqa: E402
    apply_regional_scenarios, compute_regional_balance, load_regional_state)

WORST = [{"type": "DROUGHT"},
         {"type": "HEATWAVE", "delta_c": 3, "year": "2050",
          "pathway": "ssp585"},
         {"type": "FLOOD_2022"}]


def province_unserved(df) -> dict:
    out = {}
    for p, r in df.iterrows():
        if p == "SYSTEM":
            continue
        out[p] = max(0.0, -(float(r.balance_mw) + float(r.transfer_mw)))
    return out


def district_unserved(prov_unserved: dict, bal: dict, dd: dict) -> dict:
    """The site's own allocation chain, replicated."""
    deficit, zone_def = {}, {}
    for d in bal["discos"]:
        deficit[d["disco"]] = max(0.0, d["demand_2300_mw"] - d["avail_supply_mw"])
        zone_def[d["zone"]] = zone_def.get(d["zone"], 0.0) + deficit[d["disco"]]
    disco_u = {}
    for d in bal["discos"]:
        disco_u[d["disco"]] = (
            prov_unserved.get(d["zone"], 0.0) * deficit[d["disco"]]
            / zone_def[d["zone"]] if zone_def[d["zone"]] > 0 else 0.0)
    disco_base = {}
    for d in dd["districts"].values():
        if d.get("disco") and d["mw"][0] > 0:
            disco_base[d["disco"]] = disco_base.get(d["disco"], 0.0) + d["mw"][0]
    out = {}
    for d in dd["districts"].values():
        if not d.get("disco") or d["mw"][0] <= 0:
            continue
        out[d["name"]] = out.get(d["name"], 0.0) + (
            disco_u.get(d["disco"], 0.0) * d["mw"][0] / disco_base[d["disco"]])
    return out


def main() -> None:
    st = load_regional_state(
        plants_path=str(REPO / "data/clean/plants_master.csv"),
        weights_path=str(REPO / "data/clean/pk_spatial_weights.csv"))
    bal = json.loads((REPO / "web/public/data/disco_balance.json").read_text())
    dd = json.loads((REPO / "web/public/data/district_demand.json").read_text())

    today = district_unserved(
        province_unserved(compute_regional_balance(st, "peak")), bal, dd)
    res = apply_regional_scenarios(st, WORST, scenario="peak")
    worst = district_unserved(province_unserved(res.after_prov), bal, dd)

    # flood-disconnected MW per district (exposed_mw, both methods)
    exp = pd.read_csv(REPO / "data/clean/flood_2022_exposure.csv")
    flood_cut = (exp[exp.kind == "demand_station"]
                 .groupby("district").exposed_mw.sum().to_dict())

    # flood area share per district (equal-area intersection)
    dist = gpd.read_file(REPO / "web/public/data/pk_districts.geojson")
    flood = gpd.read_file(
        REPO / "data/external/unosat_floods/viirs/"
               "VIIRS_20220701_20220831_FloodExtent_PAK.shp")
    flood.geometry = flood.geometry.make_valid()
    fl = flood.to_crs("EPSG:6933").union_all()
    dist_ea = dist.to_crs("EPSG:6933")
    share = {}
    for i, row in dist_ea.iterrows():
        a = row.geometry.area
        share[dist.iloc[i]["adm2_name"]] = (
            row.geometry.intersection(fl).area / a if a > 0 else 0.0)

    names = sorted(set(dist.adm2_name))
    rows = {}
    for n in names:
        t = float(today.get(n, 0.0))
        w = float(worst.get(n, 0.0)) + float(flood_cut.get(n, 0.0))
        rows[n] = dict(
            flood_share=round(float(share.get(n, 0.0)), 4),
            unserved_today_mw=round(t, 1),
            added_worst_mw=round(max(0.0, w - t), 1),
            # demand the 2022 floods disconnect in this district - used by
            # the prepared/unprepared comparison to rank worst-hit
            # districts on the same without-power convention
            flood_cut_mw=round(float(flood_cut.get(n, 0.0)), 1),
        )

    def scale(vals: np.ndarray) -> np.ndarray:
        hi = np.percentile(vals[vals > 0], 95) if (vals > 0).any() else 1.0
        return np.clip(vals / hi, 0, 1) if hi > 0 else vals * 0

    v1 = scale(np.array([rows[n]["flood_share"] for n in names]))
    v2 = scale(np.array([rows[n]["unserved_today_mw"] for n in names]))
    v3 = scale(np.array([rows[n]["added_worst_mw"] for n in names]))
    idx = (v1 + v2 + v3) / 3.0
    for i, n in enumerate(names):
        rows[n]["index"] = round(float(idx[i]), 3)
        rows[n]["rating"] = ("high" if idx[i] >= 0.55
                             else "medium" if idx[i] >= 0.30 else "low")

    out = dict(
        label=("DERIVED index, equal weights: 2022 flood area share "
               "(UNOSAT, measured) + unserved MW at today's 11pm peak "
               "(engine allocation) + additional MW without power in the "
               "worst-case climate year (drought + 2050 SSP5-8.5 heatwave "
               "+ 2022 floods; flood-disconnected demand counted). Each "
               "component scaled by its 95th percentile. No separate heat "
               "term: only national projections exist, heat enters through "
               "the worst-case component."),
        worst_case=WORST,
        ratings={"high": ">=0.55", "medium": ">=0.30", "low": "<0.30"},
        districts=rows,
    )
    (REPO / "web/public/data/district_climate_risk.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=0))
    counts = pd.Series([rows[n]["rating"] for n in names]).value_counts()
    print(dict(counts))
    top = sorted(names, key=lambda n: -rows[n]["index"])[:10]
    print(f"{'district':22s} {'index':>6s} {'flood':>7s} {'short MW':>9s} {'worst +MW':>10s}")
    for n in top:
        r = rows[n]
        print(f"{n:22s} {r['index']:6.3f} {r['flood_share']:7.1%} "
              f"{r['unserved_today_mw']:9.1f} {r['added_worst_mw']:10.1f}")


if __name__ == "__main__":
    main()
