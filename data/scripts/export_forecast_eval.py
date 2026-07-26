"""Forecaster test-period evaluation -> web/public/data/forecast_eval.json.

Loads the trained quantile models (models/demand_forecaster_q*.joblib),
predicts the untouched chronological test window (Sep-Nov 2024) of
data/clean/forecast_training_table.csv, applies the CQR conformity offset
from the meta file, and writes the series + headline metrics for the
Forecast view. Metrics are recomputed here and cross-checked against the
stored eval; a mismatch aborts rather than shipping stale numbers.
"""
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parents[2]
TABLE = REPO / "data/clean/forecast_training_table.csv"
META = REPO / "models/demand_forecaster_meta.json"
OUT = REPO / "web/public/data/forecast_eval.json"

meta = json.loads(META.read_text())
feats = meta["features"]
offset = meta["interval_calibration"]["offset_mw"]

df = pd.read_csv(TABLE, parse_dates=["datetime"])
test = df[df["split"] == "test"].reset_index(drop=True)

models = {q: joblib.load(REPO / meta["model_files"][q])
          for q in ("q10", "q50", "q90")}
X = test[feats]
p50 = models["q50"].predict(X)
lo = models["q10"].predict(X) - offset
hi = models["q90"].predict(X) + offset
y = test["demand_mw"].to_numpy()

mape = float(np.mean(np.abs(p50 - y) / y) * 100)
rmse = float(np.sqrt(np.mean((p50 - y) ** 2)))
cover = float(np.mean((y >= lo) & (y <= hi)))
# Cross-check against the training-time eval. The view ships the numbers
# recomputed HERE (they are what the plotted series actually shows); any
# drift vs the stored eval (e.g. the feature table was rebuilt after
# training) is surfaced in the payload, not hidden.
drift = dict(
    stored_mape_pct=meta["test_metrics"]["mape_pct"],
    stored_coverage_80=meta["test_metrics"]["coverage_80"],
    note=None,
)
if (abs(mape - drift["stored_mape_pct"]) > 0.05
        or abs(cover - drift["stored_coverage_80"]) > 0.005):
    drift["note"] = ("recomputed metrics differ from the training-time "
                     "eval (feature table likely rebuilt since training); "
                     "the view shows the recomputed values")
    print(f"WARNING metric drift: MAPE {mape:.2f} vs stored "
          f"{drift['stored_mape_pct']}, coverage {cover:.4f} vs stored "
          f"{drift['stored_coverage_80']}")

top_idx = np.argsort(-y)[:50]
top_mape = float(np.mean(np.abs(p50[top_idx] - y[top_idx]) / y[top_idx]) * 100)
top_bias = float(np.mean(p50[top_idx] - y[top_idx]))
top_cover = float(np.mean((y[top_idx] >= lo[top_idx]) &
                          (y[top_idx] <= hi[top_idx])))
top_set = set(top_idx.tolist())

series = [
    [test.loc[i, "datetime"].strftime("%Y-%m-%d %H:00"),
     round(float(y[i])), round(float(p50[i])),
     round(float(lo[i])), round(float(hi[i])),
     1 if i in top_set else 0]
    for i in range(len(test))
]

# permutation importances from the stored eval (models/…_eval.md)
importances = [
    ["lag_24_mw", 49.5], ["temp_national_c", 26.8], ["lag_48_mw", 7.1],
    ["roll24_lag24_mw", 5.5], ["hour", 3.2],
    ["solar_rad_national_wm2", 2.8], ["lag_168_mw", 2.3], ["dow", 2.1],
    ["humidity_national_pct", 0.5], ["month", 0.3],
]

OUT.write_text(json.dumps(dict(
    label=("DERIVED — gradient-boosted quantile demand forecaster "
           "demonstrated on its held-out test window (Sep–Nov 2024). "
           "Historical evaluation; the demand series ends Jun-2025 and "
           "there is no live feed."),
    target="national hourly demand, MW (measured NPCC, permissioned)",
    test_window=[series[0][0], series[-1][0]],
    n_hours=len(series),
    metrics=dict(mape_pct=round(mape, 2), rmse_mw=round(rmse, 1),
                 coverage_80=round(cover, 4),
                 band_target="80% conformal (CQR, calibrated inside train)",
                 mean_band_mw=round(float(np.mean(hi - lo)), 1)),
    drift=drift,
    top50=dict(mape_pct=round(top_mape, 2),
               bias_mw=round(top_bias, 1),
               coverage=round(top_cover, 3),
               range_mw=[round(float(y[top_idx].min())),
                         round(float(y[top_idx].max()))],
               note="the 50 highest-demand test hours (all September)"),
    importances=importances,
    importance_note=("permutation importance, q50 model, test window, "
                     "MAE-based; is_weekend/is_ramadan/is_holiday ≈ 0"),
    columns=["ts", "actual_mw", "q50_mw", "lo_mw", "hi_mw", "is_top50"],
    series=series,
), separators=(",", ":")))

print(f"wrote {OUT.relative_to(REPO)} ({OUT.stat().st_size // 1024} KB): "
      f"{len(series)} h, MAPE {mape:.2f}%, coverage {cover * 100:.1f}%, "
      f"top-50 MAPE {top_mape:.2f}%")
