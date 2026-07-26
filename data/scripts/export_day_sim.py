"""Peak-day simulator grid -> web/public/data/day_sim.json.

The simulated day rides the MEASURED FY25 national hourly shape (NPCC
20-Jun-2025 profile: midday trough ~0.79 of peak, evening peak = 1 at
23:00), recovered from the per-DISCO derived shapes (they were built as
s_d(h) = 1 - k_d(1 - s_nat(h)); inverting any DISCO returns s_nat, and
all DISCOs agree to 4 decimals). Temperature, month and day type scale
the WHOLE profile through the lag-free model's evening response, they do
not generate the hour-to-hour shape (the earlier model-per-hour approach
flattened the silhouette: hot-afternoon temps pushed demand up exactly
when real demand falls).

This is a SCENARIO SIMULATION, not a forecast of any specific date.

Per condition (temp x month x day type) the payload carries one anchored
level triple [D23, lo, hi]:
  D23 = 29,201 + q50(frame @ T, month, daytype) - q50(frame @ 33, Jun, wd)
evaluated at the hour-23 slider reference frame, with the linear
377.3 MW/degC handoff past 33 degC and CQR band offset / widening, the
identical treatment to the temperature slider. The temperature control is
the demand-weighted evening reference (33 degC = measured FY25 base);
the diurnal curve (afternoon ~+4.5 degC, dawn ~-3.5 degC, assumption) is
display-only.

Supply for the hourly balance (client-side):
  national capability = 29,201 - 1,672.6 (the engine's 23:00 delivered
  capability, held flat across the day - assumption) + national solar
  nameplate x clear-day CF curve (zero after sunset);
  per-DISCO capability = 23:00 delivered capability + that DISCO's solar
  x CF. Hourly transfers follow the engine's pool rule: the national
  shortfall (demand - national capability) is allocated across deficit
  DISCOs pro-rata to residual deficit; surplus DISCOs cover deficit ones
  exactly as at 23:00. District allocation is MODELLED: each DISCO's
  shortfall split across its districts by base-year demand share.
"""
import csv
import json
import math
import sys
from pathlib import Path

import joblib
import pandas as pd

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "src"))
from disco_balance import assign_plants_to_discos  # noqa: E402
from regional_balance import load_regional_state  # noqa: E402

CONFIG = json.loads((REPO / "models/slider_config.json").read_text())
OUT = REPO / "web/public/data/day_sim.json"

BASE_MW = CONFIG["anchor"]["base_mw"]            # 29,201 measured
ANCHOR_SHIFT = CONFIG["anchor"]["anchor_shift_mw"]
CQR = CONFIG["conformal"]["offset_mw"]
HANDOFF = CONFIG["handoff"]["handoff_c"]         # 33.0
SLOPE = CONFIG["handoff"]["slope_mwpc"]          # 377.3
WIDEN = 1.282 * CONFIG["handoff"]["slope_se_mwpc"]
FRAME = CONFIG["reference_frame"]
NAT_LF = 0.570                                    # national LF behind shapes

UNSERVED_23 = 1672.6                              # engine FY25 evening peak
AMP = 8.0                                         # diurnal range, assumption
TEMPS = list(range(20, 49, 2))
MONTHS = list(range(1, 13))

W = [0.5 * (1 - math.cos(2 * math.pi * (h - 4.5) / 24)) for h in range(24)]
SOLAR_CF = [max(0.0, math.sin(math.pi * (h - 6) / 13)) * 0.8
            if 6 <= h <= 19 else 0.0 for h in range(24)]

models = {q: joblib.load(REPO / f"models/slider_model_{q}.joblib")
          for q in ("q10", "q50", "q90")}
FEATS = CONFIG["features"]


def national_shape() -> list[float]:
    """Measured FY25 national 24h shape: the NPCC 20-Jun-2025 peak-day
    profile itself (computed demand), normalized to the 23:00 peak."""
    df = pd.read_csv(REPO / "data/clean/npcc_hourly.csv",
                     parse_dates=["datetime"])
    day = df[(df.datetime >= "2025-06-20") &
             (df.datetime < "2025-06-21")].sort_values("datetime")
    vals = day["computed_demand_mw"].astype(float).tolist()
    assert len(vals) == 24 and abs(max(vals) - BASE_MW) < 1
    return [v / max(vals) for v in vals]


def frame_row(temp_c: float, month: int, weekend: int) -> pd.DataFrame:
    return pd.DataFrame([{
        "temp_national_c": min(temp_c, HANDOFF),
        "humidity_national_pct": FRAME["humidity_pct"],
        "solar_rad_national_wm2": 0.0,
        "hour": 23,
        "dow": 6 if weekend else 4,
        "month": month,
        "is_weekend": weekend,
        "is_holiday": 0,
        "is_ramadan": 0,
    }])[FEATS]


def level(temp_c: float, month: int, weekend: int) -> list[int]:
    X = frame_row(temp_c, month, weekend)
    over = max(0.0, temp_c - HANDOFF)
    extra = SLOPE * over
    widen = WIDEN * over
    q50 = float(models["q50"].predict(X)[0]) + ANCHOR_SHIFT + extra
    lo = float(models["q10"].predict(X)[0]) + ANCHOR_SHIFT - CQR + extra - widen
    hi = float(models["q90"].predict(X)[0]) + ANCHOR_SHIFT + CQR + extra + widen
    return [round(q50), round(lo), round(hi)]


def disco_block():
    with (REPO / "data/interim/disco_demand_measured.csv").open() as fh:
        fh.readline()
        peaks = {r["disco"]: float(r["peak_mw"]) for r in csv.DictReader(fh)}
    with (REPO / "data/interim/disco_hourly_shape.csv").open() as fh:
        fh.readline()
        shapes = {r["disco"]: r for r in csv.DictReader(fh)}
    with (REPO / "data/interim/disco_balance_evening.csv").open() as fh:
        fh.readline()
        bal = {r["disco"]: r for r in csv.DictReader(fh)}

    state = load_regional_state(
        plants_path=str(REPO / "data/clean/plants_master.csv"),
        weights_path=str(REPO / "data/clean/pk_spatial_weights.csv"))
    solar_df = state.plants_df[
        state.plants_df["fuel"].str.lower().eq("solar")]
    per, unassigned = assign_plants_to_discos(solar_df)
    solar_nat = float(solar_df["capacity_mw"].fillna(0).sum())

    out = []
    for d, pk in peaks.items():
        w = [round(pk * (float(shapes[d][f"h{h:02d}_norm"])
                         if d in shapes else 1.0), 1)
             for h in range(24)]
        b = bal.get(d)
        capability = (float(b["demand_2300_mw"]) - float(b["unserved_mw"])
                      if b else 0.0)
        out.append(dict(disco=d, w=w,
                        capability_mw=round(capability, 1),
                        solar_cap_mw=round(
                            per.get(d, {}).get("nameplate", 0.0), 1)))
    return out, solar_nat


def main() -> None:
    s_nat = national_shape()
    levels = {f"t{t}_m{m}_w{wk}": level(t, m, wk)
              for t in TEMPS for m in MONTHS for wk in (0, 1)}
    discos, solar_nat = disco_block()

    out = dict(
        label=("DERIVED — scenario simulation of a hypothetical day: the "
               "measured FY25 national hourly shape (NPCC 20-Jun-2025, "
               "midday trough, 23:00 peak) scaled by the lag-free model's "
               "evening response for the chosen temperature, month and day "
               "type. Anchored to the measured 29,201 MW FY25 peak. Not a "
               "forecast of any specific date."),
        base_mw=BASE_MW,
        s_nat=[round(v, 4) for v in s_nat],
        temps=TEMPS,
        months=MONTHS,
        amp_c=AMP,
        diurnal_w=[round(v, 4) for v in W],
        h_ref=23,
        solar_cf=[round(v, 3) for v in SOLAR_CF],
        handoff_c=HANDOFF,
        slope_mwpc=SLOPE,
        capability_mw=round(BASE_MW - UNSERVED_23, 1),
        solar_nat_mw=round(solar_nat, 1),
        band_note=("80% band: model quantiles + CQR offset "
                   f"{CQR:,.0f} MW at the evening anchor, widening "
                   f"{WIDEN:.0f} MW/degC beyond {HANDOFF:.0f} degC "
                   "(linear 377.3 MW/degC there — the temperature "
                   "slider's treatment); the band scales with the "
                   "measured shape across the day"),
        supply_note=("capability = the engine's 23:00 delivered capability "
                     "held flat across the day (assumption) + solar "
                     "nameplate x clear-day CF curve (assumption); hourly "
                     "transfers use the engine's pool rule (national "
                     "shortfall shared across deficit DISCOs pro-rata to "
                     "residual deficit). Zonal energy balance, not power "
                     "flow."),
        alloc_note=("district allocation is MODELLED: each DISCO's "
                    "shortfall split across its districts by base-year "
                    "demand share (dominant-DISCO district mapping)"),
        discos=discos,
        levels=levels,
    )
    OUT.write_text(json.dumps(out, separators=(",", ":")))

    # verification: base case must reproduce the measured silhouette
    d23 = float(level(33.0, 6, 0)[0])
    trough = min(s_nat[9:15]) * d23
    cap = BASE_MW - UNSERVED_23
    short = [max(0.0, s_nat[h] * d23 -
                 (cap + solar_nat * SOLAR_CF[h])) for h in range(24)]
    deficit_hours = [h for h in range(24) if short[h] > 0.5]
    print(f"wrote {OUT.relative_to(REPO)} ({OUT.stat().st_size // 1024} KB, "
          f"{len(levels)} levels)")
    print(f"base case t33/Jun/wd: 23:00 = {d23:,.0f} MW | midday trough = "
          f"{trough:,.0f} MW | deficit hours = "
          f"{[f'{h:02d}' for h in deficit_hours]}")
    assert abs(d23 - BASE_MW) < 60, d23
    assert 22000 < trough < 24500, trough
    assert all(19 <= h or h <= 3 for h in deficit_hours), deficit_hours


if __name__ == "__main__":
    main()
