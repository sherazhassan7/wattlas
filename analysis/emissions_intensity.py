"""Grid carbon intensity by hour, FY2025 - and whether 23:00 is dirtiest.

DERIVED from measured generation: the NPCC hourly series reports
generation by TECHNOLOGY (hydel, nuclear, solar, wind, bagasse, and a
fossil block = gencos + ipps_fossil) but not by fuel within the fossil
block. The fossil block's fuel split therefore comes from the NEPRA FCA
monthly fuel-wise GWh (Coal-Local / Coal-Imported / Gas / RLNG / RFO /
HSD), applied month by month. Within-day fuel switching inside the
fossil block is invisible to this method and is stated as a limitation:
hour-to-hour variation comes from the measured technology mix, month-to-
month variation from the measured fuel mix.

Fuel emission factors: IPCC 2006 carbon contents at the fleet's
capacity-weighted efficiencies per tier (src/emissions.py). Hydel,
nuclear, wind, solar carry zero; bagasse is biogenic, zero in the fossil
total per IPCC convention.

Outputs:
  analysis/emissions_intensity.md          full result
  web/public/data/carbon_intensity_fy25.json   24-point hourly profile
EMBARGOED inputs (NPCC); the 24-point profile is an aggregate ratio of
the same kind the site already publishes.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))

from emissions import FUEL_CO2_TJ, annotate_emissions  # noqa: E402
from regional_balance import load_regional_state       # noqa: E402

FCA_TO_TIER = {"Coal - Local": "coal_local", "Coal - Imported": "coal_imported",
               "Gas": "gas_domestic", "RLNG": "rlng", "RFO": "rfo",
               "HSD": "diesel"}
FY25 = ([f"2024-{m:02d}" for m in range(7, 13)]
        + [f"2025-{m:02d}" for m in range(1, 7)])


def main() -> None:
    # fleet-average EF per tier, capacity-weighted over the current fleet
    st = load_regional_state(
        plants_path=str(REPO / "data/clean/plants_master.csv"),
        weights_path=str(REPO / "data/clean/pk_spatial_weights.csv"))
    a = annotate_emissions(st.plants_df)
    t = a[a.ef_tier.notna()]
    tier_ef = (t.groupby("ef_tier")
               .apply(lambda g: (g.ef_tco2_per_mwh * g.capacity_mw).sum()
                      / g.capacity_mw.sum(), include_groups=False)
               .to_dict())

    # monthly fossil-mix EF from the clean FCA months
    fca = pd.read_csv(REPO / "data/external/nepra_fca/fca_clean.csv")
    fca = fca[fca.month.isin(FY25) & fca.fuel.isin(FCA_TO_TIER)].copy()
    fca["tier"] = fca.fuel.map(FCA_TO_TIER)
    monthly = {}
    for m, g in fca.groupby("month"):
        tot = g.gwh.clip(lower=0).sum()
        if tot <= 0:
            continue
        monthly[m] = float(sum(
            (row.gwh / tot) * tier_ef[row.tier]
            for row in g.itertuples() if row.gwh > 0))
    annual_ef = float(np.mean(list(monthly.values())))
    months_covered = sorted(monthly)

    # NPCC hourly, FY2025, usual cleaning
    df = pd.read_csv(REPO / "data/clean/npcc_hourly.csv",
                     parse_dates=["datetime"])
    df = df[(df.datetime >= "2024-07-01") & (df.datetime < "2025-07-01")
            & (df.total_gen_mw > 0)].copy()
    art = ((df.datetime.dt.strftime("%Y-%m") == "2025-02")
           & df.datetime.dt.day.isin([1, 2])
           & ((df.datetime.dt.hour >= 19) | (df.datetime.dt.hour <= 4))
           & (df.solar_mw > 0))
    df.loc[art, "solar_mw"] = np.nan
    df["fossil_mw"] = df.gencos_mw.fillna(0) + df.ipps_fossil_mw.fillna(0)
    df["ym"] = df.datetime.dt.strftime("%Y-%m")
    df["hour"] = df.datetime.dt.hour

    for label, ef_of_month in (
            ("monthly_mix", lambda m: monthly.get(m, annual_ef)),
            ("constant_mix", lambda m: annual_ef)):
        df[f"int_{label}"] = (df.fossil_mw * df.ym.map(ef_of_month)
                              / df.total_gen_mw)

    prof = df.groupby("hour")[["int_monthly_mix", "int_constant_mix"]].mean()
    verdict = {}
    for c in prof.columns:
        s = prof[c]
        verdict[c] = dict(dirtiest_hour=int(s.idxmax()),
                          dirtiest=round(float(s.max()), 4),
                          at_23=round(float(s[23]), 4),
                          rank_of_23=int((s > s[23]).sum()) + 1,
                          cleanest_hour=int(s.idxmin()),
                          cleanest=round(float(s.min()), 4))

    out = REPO / "analysis/emissions_intensity.md"
    L = ["# Grid carbon intensity by hour, FY2025", "",
         f"Fossil-mix EF by month from {len(months_covered)} clean FCA "
         f"months ({', '.join(months_covered)}); the other "
         f"{12 - len(months_covered)} months take the mean of those "
         f"({annual_ef:.3f} tCO2/MWh of fossil generation). Tier EFs "
         f"(capacity-weighted): "
         + ", ".join(f"{k} {v:.3f}" for k, v in sorted(tier_ef.items())), "",
         "| hour | intensity, monthly mix | constant mix |", "|---|---|---|"]
    for h in range(24):
        L.append(f"| {h:02d}:00 | {prof.int_monthly_mix[h]:.4f} | "
                 f"{prof.int_constant_mix[h]:.4f} |")
    L += ["", "## Is 23:00 the dirtiest hour?", ""]
    for c, v in verdict.items():
        L.append(f"- **{c}**: dirtiest hour {v['dirtiest_hour']}:00 "
                 f"({v['dirtiest']} tCO2/MWh); 23:00 ranks "
                 f"{v['rank_of_23']} of 24 at {v['at_23']}; cleanest "
                 f"{v['cleanest_hour']}:00 ({v['cleanest']}).")
    L += ["", "Limitation: the NPCC fossil block is one number per hour, "
          "so fuel switching WITHIN an evening (RFO and diesel peakers "
          "coming on) cannot raise the 23:00 figure here. The hourly "
          "shape is driven by the measured technology mix; if peakers "
          "matter, the true 23:00 intensity is higher than this method "
          "can see. DERIVED, with that caveat."]
    out.write_text("\n".join(L) + "\n")

    web = dict(
        label=("Mean grid CO2 intensity by hour of day, FY2025. Derived: "
               "measured hourly technology mix (NPCC) x monthly fuel mix "
               "(NEPRA FCA) x IPCC 2006 factors at SIR-2025 fleet "
               "efficiencies. Within-hour fuel switching not visible."),
        unit="tCO2_per_MWh",
        hours=list(range(24)),
        intensity=[round(float(prof.int_monthly_mix[h]), 4)
                   for h in range(24)],
        dirtiest_hour=verdict["int_monthly_mix"]["dirtiest_hour"],
        cleanest_hour=verdict["int_monthly_mix"]["cleanest_hour"],
        annual_mean=round(float(df.int_monthly_mix.mean()), 4),
    )
    (REPO / "web/public/data/carbon_intensity_fy25.json").write_text(
        json.dumps(web, indent=1))
    print(json.dumps(verdict, indent=1))
    print("fossil-mix EF, monthly:", {k: round(v, 3) for k, v in monthly.items()})
    print(f"annual mean intensity {df.int_monthly_mix.mean():.4f}; "
          f"files written")


if __name__ == "__main__":
    main()
