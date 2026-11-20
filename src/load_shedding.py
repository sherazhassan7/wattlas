"""Hourly load-shedding allocation over the peak-day simulator.

HOW CUTS ARE SHARED - two rules, computed per hour of the simulated day
(web/public/data/day_sim.json: the measured FY25 peak-day national shape
with per-DISCO hourly demand curves), then integrated into hours of
darkness per DISCO:

  equal       every DISCO sheds the same share of its load each hour
              (pro rata to hourly demand).
  loss_based  today's practice: the hour's shortfall goes to DISCOs in
              proportion to their AT&C losses above the demand-weighted
              system average (AT&C = wire losses plus unpaid bills,
              data/clean/disco_losses_fy25.json). DISCOs at or below the
              average are touched only after the high-loss group is fully
              shed - cut first and longest.

An improvement rule (a DISCO's share shrinking as its losses fall week by
week) needs a time path this single-day card does not model; it is
deliberately not computed, and the block says so.

hours_per_day for DISCO i = sum over 24 hours of
  (unserved MW that hour / DISCO demand that hour)
i.e. the average hours per day a customer there goes without power.

MONEY: unpaid electricity avoided per day = sum over DISCOs of
  unserved MWh x that DISCO's AT&C share x the NEPRA average sale rate
(the share of shed supply that would never have been paid for). DERIVED
ESTIMATE; the sale rate's provenance rides in the block.

DERIVED throughout. The hourly balance is national: supply = the
scenario's solved available capability at its anchor hour held flat
across the day plus the solar fleet on a clear-day curve (the day_sim
convention); inter-provincial corridor limits are not reapplied hour by
hour. Per-DISCO demand scales each measured curve by its zone's solved
demand change, so flood cuts and loss-target cuts land where they belong.
"""
from __future__ import annotations

from typing import Any, Optional

import pandas as pd

from corridor_stress import _ration

H_HOURS = 24

IMPROVEMENT_NOTE = (
    "An improvement rule (cuts shrinking as a DISCO's losses fall) needs "
    "a week-by-week loss path this single-day simulation does not model; "
    "it is not computed here. Equal hours and loss-based are the two "
    "rules compared.")


def _share_hour(shortfall: float, dem: dict[str, float],
                weights: dict[str, float]) -> dict[str, float]:
    """One hour's shortfall split across DISCOs: proportional to `weights`,
    capped at each DISCO's demand, remainder spilling pro rata to the
    DISCOs with headroom left."""
    alloc = _ration(shortfall, weights, dem)
    rem = shortfall - sum(alloc.values())
    if rem > 1e-6:
        head = {k: dem[k] - alloc[k] for k in dem}
        w2 = {k: (dem[k] if head[k] > 1e-9 else 0.0) for k in dem}
        for k, v in _ration(rem, w2, head).items():
            alloc[k] += v
    return alloc


def shedding_block(day_sim: dict, losses: dict,
                   after_prov: pd.DataFrame,
                   plants_after: Optional[pd.DataFrame],
                   scenario: str,
                   solar_avail_zero: bool) -> Optional[dict[str, Any]]:
    """The load-shedding comparison for one solved scenario, or None when
    the day has no shortfall to share (or the hourly convention cannot
    apply: scenarios whose anchor-hour supply already counts solar)."""
    if not solar_avail_zero:
        return None   # 'average' counts solar in capability; no double count

    h_ref = int(day_sim["h_ref"])
    atc = {d["disco"]: float(d["atc_pct"]) for d in losses["discos"]}
    atc_avg = float(losses["atc_avg_pct"])

    # ── per-DISCO hourly demand, scaled by each zone's solved demand ──────
    zone_dem_after: dict[str, float] = {}
    for prov in after_prov.index:
        if prov == "SYSTEM":
            continue
        zone_dem_after[str(prov)] = float(after_prov.loc[prov, "demand_mw"])
    zone_curve_ref: dict[str, float] = {}
    for d in day_sim["discos"]:
        z = next(x["zone"] for x in losses["discos"]
                 if x["disco"] == d["disco"])
        zone_curve_ref[z] = zone_curve_ref.get(z, 0.0) + float(d["w"][h_ref])
    dem_h: dict[str, list[float]] = {}
    for d in day_sim["discos"]:
        z = next(x["zone"] for x in losses["discos"]
                 if x["disco"] == d["disco"])
        ref = zone_curve_ref.get(z, 0.0)
        r = (zone_dem_after.get(z, 0.0) / ref) if ref > 0 else 0.0
        dem_h[d["disco"]] = [float(v) * r for v in d["w"]]

    # ── national hourly supply: solved capability flat + solar curve ──────
    cap = float(after_prov.loc["SYSTEM", "avail_mw"])
    solar_mw = 0.0
    if plants_after is not None and "fuel" in plants_after.columns:
        fuels = plants_after["fuel"].astype(str).str.lower().str.strip()
        solar_mw = float(
            plants_after.loc[fuels == "solar", "capacity_mw"].sum(skipna=True))
    solar_cf = [float(v) for v in day_sim["solar_cf"]]

    # ── allocate every hour under both rules ──────────────────────────────
    wl = {k: max(0.0, atc.get(k, atc_avg) - atc_avg) for k in dem_h}
    out = {m: {k: {"mwh": 0.0, "hours": 0.0} for k in dem_h}
           for m in ("equal", "loss_based")}
    total_short_mwh = 0.0
    for h in range(H_HOURS):
        dem = {k: dem_h[k][h] for k in dem_h}
        nat_dem = sum(dem.values())
        supply = cap + solar_mw * solar_cf[h]
        short = max(0.0, nat_dem - supply)
        if short <= 1e-6:
            continue
        total_short_mwh += short
        for mode, weights in (("equal", dem),
                              ("loss_based",
                               {k: dem[k] * wl[k] for k in dem})):
            for k, u in _share_hour(short, dem, weights).items():
                out[mode][k]["mwh"] += u
                if dem[k] > 0:
                    out[mode][k]["hours"] += u / dem[k]
    if total_short_mwh <= 0.5:
        return None

    rate = float(losses["sale_rate"]["rs_per_kwh"])
    modes: dict[str, Any] = {}
    for mode in ("equal", "loss_based"):
        rows = []
        unpaid_rs = 0.0
        for k in sorted(dem_h, key=lambda k: -out[mode][k]["hours"]):
            mwh = out[mode][k]["mwh"]
            unpaid_rs += mwh * 1000 * (atc.get(k, atc_avg) / 100) * rate
            rows.append(dict(
                disco=k, atc_pct=round(atc.get(k, atc_avg), 2),
                hours_per_day=round(out[mode][k]["hours"], 2),
                unserved_mwh=round(mwh, 1)))
        modes[mode] = dict(
            discos=rows,
            total_unserved_mwh=round(
                sum(r["unserved_mwh"] for r in rows), 1),
            unpaid_avoided_rs_mn_day=round(unpaid_rs / 1e6, 1))

    return dict(
        label=("DERIVED: the scenario's solved capability held flat across "
               "the measured FY25 peak-day hourly shape (day_sim "
               "convention, solar on its clear-day curve), shared per hour "
               "under each rule. National hourly balance; corridor limits "
               "are not reapplied hour by hour. AT&C basis: " +
               losses["atc_label"]),
        scenario=scenario,
        atc_avg_pct=atc_avg,
        sale_rate=losses["sale_rate"],
        modes=modes,
        rs_saved_loss_based_vs_equal_mn_day=round(
            modes["loss_based"]["unpaid_avoided_rs_mn_day"]
            - modes["equal"]["unpaid_avoided_rs_mn_day"], 1),
        improvement_note=IMPROVEMENT_NOTE,
    )
