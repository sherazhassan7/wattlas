"""Export the saved slider sweep to the frontend (web/public/data/).

Reads the validated artifacts (models/slider_sweep.csv + slider_config.json)
and writes web/public/data/slider_sweep.json. NO demand is recomputed — this
is a serialization step plus one presentation transform:

  fan(T)  — the DELTA-uncertainty half-width shown by the UI band. The UI
  story is "the 33 degC anchor is measured exactly; confidence fans out as
  you move away", so the absolute conditional band from the sweep (which is
  wide even at the anchor) is transformed:
      fan(T) = |halfwidth(T) - halfwidth(33)|, made monotone non-decreasing
      moving away from 33 in each direction (running max), so it is 0 at the
      anchor and never shrinks with distance.
  In the linear-377 region this equals the extrapolation-widening term
  (Z80 * slope_SE * dT) exactly. The absolute band is kept in the JSON
  (lo_abs / hi_abs) for transparency.
"""
import csv
import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SWEEP = REPO / "models/slider_sweep.csv"
CONFIG = REPO / "models/slider_config.json"
OUT = REPO / "web/public/data/slider_sweep.json"

cfg = json.loads(CONFIG.read_text())
base_mw = cfg["anchor"]["base_mw"]
ref_t = cfg["anchor"]["ref_temp_c"]

rows = []
with SWEEP.open() as f:
    for r in csv.DictReader(f):
        rows.append(dict(t=float(r["temp_c"]), mw=float(r["demand_mw"]),
                         lo=float(r["band_lo_mw"]), hi=float(r["band_hi_mw"]),
                         mode=r["mode"]))
rows.sort(key=lambda r: r["t"])

hw = {r["t"]: (r["hi"] - r["lo"]) / 2 for r in rows}
hw0 = hw[ref_t]
fan_raw = {t: abs(h - hw0) for t, h in hw.items()}
fan = dict(fan_raw)
run = 0.0                                   # monotone above the anchor
for r in rows:
    if r["t"] >= ref_t:
        run = max(run, fan_raw[r["t"]])
        fan[r["t"]] = run
run = 0.0                                   # monotone below the anchor
for r in reversed(rows):
    if r["t"] <= ref_t:
        run = max(run, fan_raw[r["t"]])
        fan[r["t"]] = run

points = [dict(t=r["t"], mw=round(r["mw"]), fan=round(fan[r["t"]]),
               lo_abs=round(r["lo"]), hi_abs=round(r["hi"]), mode=r["mode"])
          for r in rows]

out = dict(
    label="Summer evening (23:00) national demand vs temperature",
    base_mw=base_mw,
    base_label=("measured — NPCC FY25 peak, 20-Jun-2025 23:00 "
                "(permissioned, via ISMO)"),
    ref_temp_c=ref_t,
    handoff_c=cfg["handoff"]["handoff_c"],
    slope_mwpc=cfg["handoff"]["slope_mwpc"],
    temp_scale=("demand-weighted 6-city REWDP temperature (not one city's "
                "air temperature)"),
    frame=cfg["reference_frame"],
    band_note=("Band shown = ADDITIONAL 10-90 uncertainty vs the measured "
               "anchor (0 at 33 degC, growing with distance; monotone "
               "transform of the calibrated conditional band). Absolute "
               "conditional band kept in lo_abs/hi_abs."),
    mode_note=("modelled <= 33 degC (gradient-boosted, lag-free, anchored "
               "delta); linear-377 beyond = measured-average 377.3 MW/degC "
               "past observed evening data (extrapolation, flagged)"),
    national_note=("National evening-demand response only. The provincial "
                   "split is a population proxy and is NOT temperature-"
                   "adjusted by this slider."),
    points=points,
)
OUT.write_text(json.dumps(out, indent=1))
print(f"wrote {OUT.relative_to(REPO)} ({len(points)} points)")
print("fan at 33:", fan[33.0], "| at 20:", round(fan[20.0]), "| at 48:",
      round(fan[48.0]), "| hw abs at 33:", round(hw0))
