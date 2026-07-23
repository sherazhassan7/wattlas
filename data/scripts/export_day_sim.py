"""Peak-day simulator grid -> web/public/data/day_sim.json.

Runs the LAG-FREE quantile model (models/slider_model_q*) across a grid
of hypothetical days — peak temperature x month x day type — for all 24
hours, and ships the profiles plus the per-DISCO split/supply data the
frontend needs to animate district shortfall through the day.

This is a SCENARIO SIMULATION, not a forecast of any specific date.

Method (all DERIVED, assumptions labelled):
  * diurnal temperature: T_h = T_peak - AMP x (1 - w(h)), cosine weight
    minimal ~04:30 / maximal ~16:30, AMP = 8 degC (typical June
    demand-weighted diurnal range — assumption);
  * model evaluated per hour with the slider reference frame (humidity
    50.7 measured June median; diurnal solar-radiation curve, zero at
    night); anchored with the config's anchor shift
    (demand = 29,201 + q50(x) - q50(frame@33degC,23:00)) — the same
    formula the temperature slider uses, applied per hour (uniform
    level shift = assumption);
  * past 33 degC (demand-weighted) an hour's response is the linear
    377.3 MW/degC extrapolation with band widening 1.282 x 81.2 x dT —
    identical treatment to the slider;
  * band: CQR offset 1,898 MW from the config, both sides;
  * DISCO split: measured MTLF peaks x derived hourly shapes
    (unnormalized weights shipped; client normalizes per hour);
  * DISCO supply: delivered capability at 23:00 from the DISCO balance
    (demand - unserved, includes imports — held flat: assumption) plus
    that DISCO's solar nameplate x a clear-day CF curve (0 after sunset,
    ~0.8 of nameplate at solar noon — assumption).
"""
import csv
import json
import math
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "src"))
from disco_balance import assign_plants_to_discos  # noqa: E402
from regional_balance import AVAIL, load_regional_state  # noqa: E402

CONFIG = json.loads((REPO / "models/slider_config.json").read_text())
OUT = REPO / "web/public/data/day_sim.json"

BASE_MW = CONFIG["anchor"]["base_mw"]            # 29,201 measured
ANCHOR_SHIFT = CONFIG["anchor"]["anchor_shift_mw"]
CQR = CONFIG["conformal"]["offset_mw"]
HANDOFF = CONFIG["handoff"]["handoff_c"]         # 33.0
SLOPE = CONFIG["handoff"]["slope_mwpc"]          # 377.3
WIDEN = 1.282 * CONFIG["handoff"]["slope_se_mwpc"]  # per degC beyond handoff
FRAME = CONFIG["reference_frame"]

AMP = 8.0            # diurnal range degC — assumption
TEMPS = list(range(20, 49, 2))
MONTHS = list(range(1, 13))

# cosine diurnal weight: 0 at ~04:30 (coolest), 1 at ~16:30 (hottest)
W = [0.5 * (1 - math.cos(2 * math.pi * (h - 4.5) / 24)) for h in range(24)]
# clear-day solar CF shape (fraction of nameplate; ~0.8 at solar noon)
SOLAR_CF = [max(0.0, math.sin(math.pi * (h - 6) / 13)) * 0.8
            if 6 <= h <= 19 else 0.0 for h in range(24)]
SOLAR_RAD_PEAK = 850.0  # W/m2 midday input for the model — assumption

models = {q: joblib.load(REPO / f"models/slider_model_{q}.joblib")
          for q in ("q10", "q50", "q90")}
FEATS = CONFIG["features"]


def frame_rows(t_peak: float, month: int, weekend: int) -> pd.DataFrame:
    rows = []
    season = 1.0 if 4 <= month <= 9 else 0.75
    for h in range(24):
        t_h = t_peak - AMP * (1 - W[h])
        rows.append({
            "temp_national_c": min(t_h, HANDOFF),
            "humidity_national_pct": FRAME["humidity_pct"],
            "solar_rad_national_wm2": SOLAR_RAD_PEAK * season *
                                      (SOLAR_CF[h] / 0.8 if SOLAR_CF[h] else 0.0),
            "hour": h,
            "dow": 6 if weekend else 4,
            "month": month,
            "is_weekend": weekend,
            "is_holiday": 0,
            "is_ramadan": 0,
        })
    return pd.DataFrame(rows)[FEATS]


def profile(t_peak: float, month: int, weekend: int):
    X = frame_rows(t_peak, month, weekend)
    p50 = models["q50"].predict(X) + ANCHOR_SHIFT
    p10 = models["q10"].predict(X) + ANCHOR_SHIFT - CQR
    p90 = models["q90"].predict(X) + ANCHOR_SHIFT + CQR
    out = []
    for h in range(24):
        t_h = t_peak - AMP * (1 - W[h])
        over = max(0.0, t_h - HANDOFF)
        extra = SLOPE * over
        widen = WIDEN * over
        out.append([round(float(p50[h] + extra)),
                    round(float(p10[h] + extra - widen)),
                    round(float(p90[h] + extra + widen))])
    return out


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

    # per-DISCO solar nameplate via the same district->DISCO assignment
    state = load_regional_state(
        plants_path=str(REPO / "data/clean/plants_master.csv"),
        weights_path=str(REPO / "data/clean/pk_spatial_weights.csv"))
    solar_cap: dict[str, float] = {}
    gj = state.plants_df
    from shapely.geometry import Point, shape as shp  # noqa: F401
    per, _ = assign_plants_to_discos(
        gj[gj["fuel"].str.lower().eq("solar")])
    for d, g in per.items():
        solar_cap[d] = g["nameplate"]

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
                        solar_cap_mw=round(solar_cap.get(d, 0.0), 1)))
    return out


def main() -> None:
    profiles = {}
    for t in TEMPS:
        for m in MONTHS:
            for wk in (0, 1):
                profiles[f"t{t}_m{m}_w{wk}"] = profile(t, m, wk)

    out = dict(
        label=("DERIVED — scenario simulation of a hypothetical day: "
               "lag-free quantile model (weather + calendar, no demand "
               "history) run across 24 hours, anchored to the measured "
               "29,201 MW FY25 evening peak. Not a forecast of any "
               "specific date."),
        base_mw=BASE_MW,
        temps=TEMPS,
        months=MONTHS,
        amp_c=AMP,
        diurnal_w=[round(v, 4) for v in W],
        solar_cf=[round(v, 3) for v in SOLAR_CF],
        handoff_c=HANDOFF,
        slope_mwpc=SLOPE,
        band_note=("80% band: model quantiles + CQR offset "
                   f"{CQR:,.0f} MW; widens {WIDEN:.0f} MW/degC beyond "
                   f"{HANDOFF:.0f} degC (the evening-frame support "
                   "boundary — linear 377.3 MW/degC extrapolation there, "
                   "same treatment as the temperature slider)"),
        supply_note=("per-DISCO capability = 23:00 delivered capability "
                     "from the DISCO balance (demand - unserved, includes "
                     "imports; held flat across the day — assumption) + "
                     "that DISCO's solar nameplate x clear-day CF curve "
                     "(assumption). Zonal energy balance, not power flow."),
        discos=disco_block(),
        profiles=profiles,
    )
    OUT.write_text(json.dumps(out, separators=(",", ":")))

    p = profiles["t38_m6_w0"]
    print(f"wrote {OUT.relative_to(REPO)} ({OUT.stat().st_size // 1024} KB, "
          f"{len(profiles)} profiles)")
    print("sanity t38/Jun/weekday (T_23 ~= 33.5):",
          "23:00 =", p[23], "| 15:00 =", p[15], "| 05:00 =", p[5])


if __name__ == "__main__":
    main()
