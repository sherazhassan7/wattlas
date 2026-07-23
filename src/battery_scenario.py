"""
Evening-window battery analysis — DERIVED companion to ADD_BATTERY.

The engine snapshot (apply_regional_scenario) prices the battery at the
23:00 binding hour. This module adds the parts a snapshot cannot show:

  * the evening shortfall CURVE (21:00-02:00) before and after, so the
    power-vs-energy distinction is visible — a 4-hour battery covers the
    peak hours but may not cover the whole window;
  * energy-limited dispatch: the battery discharges at up to power_mw
    per hour against the LARGEST shortfall hours first (simple
    peak-shaving rule — derived, not an optimiser);
  * a charging feasibility check against the engine's own daytime
    ("average" scenario) surplus — flagged if insufficient, never forced;
  * the solar contrast: the same MW of solar at the 23:00 peak
    contributes 0 (measured: grid-solar output is 0 at the FY25 binding
    hours) — the tool's thesis in one number.

Hourly demand curve: measured MTLF DISCO peaks x the derived per-DISCO
24h shapes (data/interim/disco_hourly_shape.csv), scaled to the NPCC
anchor — the same demand basis as src/disco_balance.py. Delivered
capability per hour is held at the 23:00 engine value (assumption:
solar is 0 for the whole 21:00-02:00 window — measured for the FY25
binding hours — and thermal/hydro dispatch is treated as flat across
the window). Zonal energy balance, NOT power flow. Everything derived.
"""
from __future__ import annotations

import csv
from pathlib import Path

import pandas as pd

from regional_balance import DEMAND_SCENARIOS, compute_regional_balance

REPO = Path(__file__).resolve().parents[1]
DISCO_CSV = REPO / "data/interim/disco_demand_measured.csv"
SHAPE_CSV = REPO / "data/interim/disco_hourly_shape.csv"
BALANCE_CSV = REPO / "data/interim/disco_balance_evening.csv"

EVENING_HOURS = [21, 22, 23, 0, 1, 2]
CHARGE_WINDOW_H = 6          # midday charging window (assumption)
ROUND_TRIP_EFF = 0.90        # assumption, labelled


def _national_curve() -> dict[int, float]:
    """National demand by evening hour, scaled to the NPCC 23:00 anchor.
    Uses the same measured-peaks x derived-shapes basis as disco_balance."""
    with DISCO_CSV.open() as fh:
        fh.readline()
        peaks = {r["disco"]: float(r["peak_mw"]) for r in csv.DictReader(fh)}
    with SHAPE_CSV.open() as fh:
        fh.readline()
        shapes = {r["disco"]: r for r in csv.DictReader(fh)}
    nat_anchor = DEMAND_SCENARIOS["peak"]["mw"]
    raw23 = sum(peaks[d] * float(shapes[d][f"h23_norm"]) if d in shapes
                else peaks[d] for d in peaks)
    scale = nat_anchor / raw23
    curve = {}
    for h in EVENING_HOURS:
        tot = 0.0
        for d, pk in peaks.items():
            norm = float(shapes[d][f"h{h:02d}_norm"]) if d in shapes else 1.0
            tot += pk * norm
        curve[h] = tot * scale
    return curve


def evening_battery_analysis(
    state,
    before_df: pd.DataFrame,
    after_df: pd.DataFrame,
    power_mw: float,
    duration_h: float,
) -> dict:
    """Evening curve + energy-limited dispatch + charge check.

    before_df/after_df: engine balance tables at 'peak' (23:00). The
    battery's effect on the curve is computed against the NATIONAL
    shortfall (the engine's transfer pool is unconstrained nationally,
    so a firm MW anywhere serves the marginal unserved MW)."""
    curve = _national_curve()

    # national delivered capability at 23:00, held flat across the window
    def _unserved(df: pd.DataFrame) -> float:
        u = 0.0
        for p in df.index:
            if p == "SYSTEM":
                continue
            u += max(0.0, -(float(df.loc[p, "balance_mw"]) +
                            float(df.loc[p, "transfer_mw"])))
        return u

    unserved_23_before = _unserved(before_df)
    capability = curve[23] - unserved_23_before

    shortfall_before = {h: max(0.0, curve[h] - capability)
                        for h in EVENING_HOURS}

    # energy-limited peak-shaving dispatch (largest shortfall hours first)
    energy = power_mw * duration_h
    dispatch = {h: 0.0 for h in EVENING_HOURS}
    for h in sorted(EVENING_HOURS, key=lambda h: -shortfall_before[h]):
        if energy <= 0:
            break
        d = min(power_mw, shortfall_before[h], energy)
        dispatch[h] = d
        energy -= d
    shortfall_after = {h: shortfall_before[h] - dispatch[h]
                       for h in EVENING_HOURS}

    # charging feasibility vs the engine's own daytime surplus
    avg_df = compute_regional_balance(state, "average")
    day_surplus_mw = sum(
        max(0.0, float(avg_df.loc[p, "balance_mw"]))
        for p in avg_df.index if p != "SYSTEM")
    charge_energy_mwh = power_mw * duration_h / ROUND_TRIP_EFF
    charge_draw_mw = charge_energy_mwh / CHARGE_WINDOW_H
    charge_ok = charge_draw_mw <= day_surplus_mw

    return dict(
        window="21:00-02:00 evening window",
        hours=[f"{h:02d}:00" for h in EVENING_HOURS],
        demand_mw=[round(curve[h], 1) for h in EVENING_HOURS],
        capability_mw=round(capability, 1),
        shortfall_before_mw=[round(shortfall_before[h], 1)
                             for h in EVENING_HOURS],
        shortfall_after_mw=[round(shortfall_after[h], 1)
                            for h in EVENING_HOURS],
        dispatch_mw=[round(dispatch[h], 1) for h in EVENING_HOURS],
        energy_mwh=round(power_mw * duration_h, 1),
        energy_used_mwh=round(sum(dispatch.values()), 1),
        unserved_energy_before_mwh=round(sum(shortfall_before.values()), 1),
        unserved_energy_after_mwh=round(sum(shortfall_after.values()), 1),
        charging=dict(
            required_draw_mw=round(charge_draw_mw, 1),
            daytime_surplus_mw=round(day_surplus_mw, 1),
            sufficient=charge_ok,
            note=(f"charges from the engine's daytime ('average' scenario) "
                  f"surplus over an assumed {CHARGE_WINDOW_H} h midday "
                  f"window at {ROUND_TRIP_EFF:.0%} round-trip efficiency "
                  f"(assumptions), with no dispatch optimiser"),
        ),
        label=("DERIVED: measured DISCO peaks x derived hourly shapes, "
               "NPCC-anchored. Delivered capability held at the 23:00 "
               "engine value across the window (solar is 0 all evening, "
               "measured at the FY25 binding hours). Battery dispatched "
               "against the largest shortfall hours first, energy-limited. "
               "Zonal energy balance, not power flow."),
    )
