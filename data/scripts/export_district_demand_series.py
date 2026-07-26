"""Aggregate station demand -> district choropleth payload, ALL 11 MTLF years.

Supersedes the single-year export_district_demand.py. For every station in
data/interim/station_demand_spatial.csv builds an 11-year series
(FY2024-25 .. FY2034-35), aggregates per adm2 district and writes
web/public/data/district_demand.json keyed by year with a FIXED quantile
class scale anchored to the final year (FY2034-35) so growth darkens
visibly on a year slider.

Per-station series, by demand_method:
  mtlf_measured           the station's own row in its DISCO's
                          "<DISCO>-Grid Demands" sheet, cols 5-15
                          (duplicate names disambiguated by closest
                          FY2024-25 value to the spatial base peak_mw)
  ke_synthetic_allocation base allocation scaled by the KE row of the
                          consolidated sheet (DERIVED)
  class_modelled          modelled base scaled by that DISCO's row of the
                          consolidated sheet (DERIVED)

The sheets also contain ~300 NEW stations with zero base-year demand
(commissioned inside the horizon, ~6 GW by FY2034-35) which the spatial
layer has no placement for. Dropping them would understate growth (1.0%
vs the MTLF's own 2.4% CAGR), so each DISCO's unmatched sheet demand per
year is allocated across that DISCO's districts in proportion to their
measured base MW (DERIVED allocation, flagged in the payload note).

Labels: measured station forecasts are the MTLF's own numbers (permissioned
ISMO); KE/class-modelled trajectories and the new-station allocation are
DERIVED. District aggregation level is the honest one for the modelled
placements.
"""
import csv
import json
from pathlib import Path

import openpyxl
from shapely.geometry import Point, shape
from shapely.prepared import prep

REPO = Path(__file__).resolve().parents[2]
XLSX = REPO / "data/external/ntdc/Consolidated_DISCO_MTLF_2026-35.xlsx"
SRC = REPO / "data/interim/station_demand_spatial.csv"
DISTRICTS = REPO / "web/public/data/pk_districts_simplified.geojson"
OUT = REPO / "web/public/data/district_demand.json"

N_CLASSES = 7
N_YEARS = 11
YEARS = [f"FY{2024 + i}-{(25 + i):02d}" for i in range(N_YEARS)]


def norm(s: str) -> str:
    return " ".join(str(s).upper().split())


def load_sheets():
    """Per-DISCO station series + consolidated growth rows."""
    wb = openpyxl.load_workbook(XLSX, read_only=True, data_only=True)
    sheet_of = {s.split("-")[0].strip().split(" ")[0]: s
                for s in wb.sheetnames if "Grid" in s}

    station_series: dict[str, list] = {}   # disco -> [(norm_name, vals)]
    for disco, sh in sheet_of.items():
        entries = []
        for row in wb[sh].iter_rows(min_row=4, values_only=True):
            name = row[2]
            if name is None:
                continue
            if "TOTAL" in str(name).upper():
                break
            if str(name).strip().replace(".", "").isdigit():
                continue  # zero-padding rows below the data block
            vals = [float(v or 0) for v in row[4:4 + N_YEARS]]
            entries.append([norm(name), vals, False])  # False = not consumed
        station_series[disco] = entries

    # consolidated rows (name col 2, years cols 3-13) for KE / class scaling
    # — keyed by FULL normalized name ("DISCOs Sum" vs "DISCOs Demand"
    # would collide on a first-token key)
    growth: dict[str, list[float]] = {}
    for row in wb["Consolidated MTLF 2026-35"].iter_rows(min_row=3,
                                                         values_only=True):
        name = norm(row[1] or "")
        if not name:
            continue
        try:
            vals = [float(v) for v in row[2:2 + N_YEARS]]
        except (TypeError, ValueError):
            continue
        growth[name] = vals
    return station_series, growth


def station_year_series(r, station_series, growth) -> list[float]:
    method = r["demand_method"]
    if method == "mtlf_measured":
        base = float(r["peak_mw"] or 0)
        cands = [e for e in station_series[r["disco"]]
                 if e[0] == norm(r["station"]) and not e[2]]
        if not cands:  # duplicate already consumed once — allow reuse
            cands = [e for e in station_series[r["disco"]]
                     if e[0] == norm(r["station"])]
        best = min(cands, key=lambda e: abs(e[1][0] - base))
        best[2] = True
        return best[1]
    # derived scaling off the consolidated rows
    key = "KE" if method == "ke_synthetic_allocation" else norm(r["disco"])
    base = float(r["peak_mw"] if method == "ke_synthetic_allocation"
                 else r["modelled_peak_mw"] or 0)
    g = growth[key]
    return [base * (g[i] / g[0]) for i in range(N_YEARS)]


def main() -> None:
    station_series, growth = load_sheets()

    g = json.loads(DISTRICTS.read_text())
    dists = []
    for f in g["features"]:
        p = f["properties"]
        dists.append(dict(pcode=p["adm2_pcode"], name=p["adm2_name"],
                          adm1=p["adm1_name"], prep=prep(shape(f["geometry"])),
                          mw=[0.0] * N_YEARS, n=0, disco_mw={}))

    unassigned = 0
    matched_sum: dict[str, list[float]] = {}   # disco -> matched series sum
    disco_series: dict[str, list[float]] = {}  # disco -> national series
    with SRC.open() as fh:
        fh.readline()
        for r in csv.DictReader(fh):
            base = float(r["peak_mw"] or r["modelled_peak_mw"] or 0)
            if base <= 0:
                continue
            series = station_year_series(r, station_series, growth)
            dacc = disco_series.setdefault(r["disco"], [0.0] * N_YEARS)
            for i in range(N_YEARS):
                dacc[i] += series[i]
            if r["demand_method"] == "mtlf_measured":
                acc = matched_sum.setdefault(r["disco"], [0.0] * N_YEARS)
                for i in range(N_YEARS):
                    acc[i] += series[i]
            pt = Point(float(r["lon"]), float(r["lat"]))
            for d in dists:
                if d["prep"].contains(pt):
                    for i in range(N_YEARS):
                        d["mw"][i] += series[i]
                    d["n"] += 1
                    d["disco_mw"][r["disco"]] = (
                        d["disco_mw"].get(r["disco"], 0.0) + base)
                    break
            else:
                unassigned += 1

    # residual pool per DISCO per year: sheet total minus what the placed
    # stations already carry — mostly the ~300 NEW zero-base stations the
    # spatial layer cannot place. Allocate across that DISCO's districts
    # in proportion to their placed base MW (DERIVED).
    residual_final = 0.0
    for disco, entries in station_series.items():
        sheet_tot = [sum(e[1][i] for e in entries) for i in range(N_YEARS)]
        got = matched_sum.get(disco, [0.0] * N_YEARS)
        resid = [sheet_tot[i] - got[i] for i in range(N_YEARS)]
        residual_final += resid[-1]
        dacc = disco_series.setdefault(disco, [0.0] * N_YEARS)
        for i in range(N_YEARS):
            dacc[i] += resid[i]
        weights = [(d, d["disco_mw"].get(disco, 0.0)) for d in dists
                   if d["disco_mw"].get(disco, 0.0) > 0]
        wsum = sum(w for _, w in weights)
        if wsum <= 0:
            continue
        for d, w in weights:
            for i in range(N_YEARS):
                d["mw"][i] += resid[i] * (w / wsum)

    # FIXED quantile breaks anchored to the FINAL year so the top of the
    # scale is only reached late in the horizon — growth visibly darkens
    vals = sorted(d["mw"][-1] for d in dists if d["mw"][-1] > 0)
    breaks = [vals[int(len(vals) * (i + 1) / N_CLASSES) - 1]
              for i in range(N_CLASSES)]

    def cls(mw: float) -> int:
        if mw <= 0:
            return 0
        for i, b in enumerate(breaks):
            if mw <= b:
                return i + 1
        return N_CLASSES

    national = [sum(d["mw"][i] for d in dists) for i in range(N_YEARS)]
    out = dict(
        label="District demand by year (MTLF station peaks, aggregated)",
        note=("DERIVED: measured stations carry their own MTLF forecast "
              "rows; KE allocation and class-modelled stations scaled by "
              "the consolidated DISCO/KE trajectories; unplaceable NEW "
              "stations (zero base-year demand) allocated across their "
              "DISCO's districts pro-rata to placed base MW. Summed per "
              "adm2 district. FIXED quantile classes (7) anchored to "
              "FY2034-35 so the scale is comparable across the slider."),
        scale="quantile (fixed, anchored FY2034-35)",
        breaks_mw=[round(b, 1) for b in breaks],
        years=YEARS,
        national_mw=[round(v) for v in national],
        disco_mw={k: [round(v) for v in vs]
                  for k, vs in sorted(disco_series.items(),
                                      key=lambda kv: -kv[1][0])},
        districts={d["pcode"]: dict(
            name=d["name"], adm1=d["adm1"], n=d["n"],
            disco=(max(d["disco_mw"], key=d["disco_mw"].get)
                   if d["disco_mw"] else None),
            mw=[round(v, 1) for v in d["mw"]],
            cls=[cls(v) for v in d["mw"]])
            for d in dists},
    )
    OUT.write_text(json.dumps(out, separators=(",", ":")))

    # ---- report: national totals + implied growth vs MTLF's own ----
    mtlf_sum = growth["DISCOS SUM"]
    print(f"wrote {OUT.relative_to(REPO)}  "
          f"({OUT.stat().st_size // 1024} KB, {unassigned} pts unassigned, "
          f"{residual_final:,.0f} MW new-station pool by FY2034-35)")
    print(f"{'year':<10} {'stations MW':>12} {'MTLF DISCOs Sum':>16} "
          f"{'ratio':>6}")
    for i, y in enumerate(YEARS):
        print(f"{y:<10} {national[i]:>12,.0f} {mtlf_sum[i]:>16,.0f} "
              f"{national[i] / mtlf_sum[i]:>6.3f}")
    cagr = (national[-1] / national[0]) ** (1 / (N_YEARS - 1)) - 1
    mcagr = (mtlf_sum[-1] / mtlf_sum[0]) ** (1 / (N_YEARS - 1)) - 1
    ccagr_row = growth["COUNTRY DEMAND (MW)"] if "COUNTRY DEMAND (MW)" in \
        growth else next(v for k, v in growth.items()
                         if k.startswith("COUNTRY DEMAND"))
    ccagr = (ccagr_row[-1] / ccagr_row[0]) ** (1 / (N_YEARS - 1)) - 1
    print(f"\nimplied CAGR: stations {cagr * 100:.2f}%  |  "
          f"MTLF DISCOs Sum {mcagr * 100:.2f}%  |  "
          f"MTLF Country Demand {ccagr * 100:.2f}%")
    print("fixed breaks (FY2034-35 quantiles, MW):",
          [round(b) for b in breaks])


if __name__ == "__main__":
    main()
