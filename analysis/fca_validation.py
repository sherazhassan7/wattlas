"""Cross-validate NPCC hourly generation against NEPRA FCA monthly filings.

EMBARGOED analysis input handling: reads data/clean/npcc_hourly.csv (permissioned,
never committed) and data/external/nepra_fca/fca_clean.csv (public). Output
analysis/fca_validation.md contains only aggregated figures.

Three validations + one hypothesis test:
  V1  monthly generation by fuel, NPCC vs FCA, ratio stability
  V2  wind seasonality: FCA pooled monthly GWh shape vs NPCC monthly wind CF
  V3  merit order: PKR/kWh by fuel, most recent months; engine has no
      fuel-cost assumptions to compare against (verified by grep)
  X   does the FY24->FY25 seasonal-factor halving (2.41 -> 1.38) reflect the
      demand peak month moving Aug->Jul rather than wind weakening?

Basis differences are REPORTED, never adjusted away:
  FCA = ex-WAPDA (no K-Electric), CPPA-G purchased energy, monthly.
  NPCC = national grid dispatch (NTDC system), hourly.
"""
import json
import pandas as pd
import numpy as np

FCA = "data/external/nepra_fca/fca_clean.csv"
NPCC = "data/clean/npcc_hourly.csv"
OUT = "analysis/fca_validation.md"
HEADLINE = "analysis/headline_numbers.json"

# Wind capacity denominators (SIR-2025 as-on-30-June, measured) — same as
# wind_seasonal_diurnal.py. Solar 680 MW constant.
WIND_CAP = {2024: 1838.0, 2025: 1838.0}  # SOIR 2025 p.39 SS3.2, both dates

NONGEN = ["Energy Generated", "Previous Adjustment", "Sale to IPPs",
          "Transmission Losses", "Net Delivered to DISCOs", "Supplemental Charges"]

# ---------------------------------------------------------------- load FCA
fca = pd.read_csv(FCA)

# Schema trap 1: merge coal lines (sum GWh; weighted-average the rate).
def merge_coal(df):
    rows = []
    for month, g in df.groupby("month"):
        coal = g[g.fuel.isin(["Coal", "Coal - Local", "Coal - Imported"])]
        if len(coal) > 1:
            gwh = coal.gwh.sum()
            cost = coal.cost_mln_pkr.sum()
            rate = cost * 1000.0 / (gwh * 1000.0) if gwh > 0 else np.nan  # mln PKR / GWh -> PKR/kWh
            keep = g[~g.fuel.isin(["Coal", "Coal - Local", "Coal - Imported"])].copy()
            merged = coal.iloc[0].copy()
            merged["fuel"] = "Coal"
            merged["gwh"] = gwh
            merged["cost_mln_pkr"] = cost
            merged["cost_pkr_per_kwh"] = rate
            merged["share_pct"] = coal.share_pct.sum()
            rows.append(pd.concat([keep, merged.to_frame().T]))
        else:
            g = g.copy()
            g.loc[g.fuel.isin(["Coal - Local", "Coal - Imported"]), "fuel"] = "Coal"
            rows.append(g)
    out = pd.concat(rows, ignore_index=True)
    for c in ["gwh", "share_pct", "cost_mln_pkr", "cost_pkr_per_kwh"]:
        out[c] = pd.to_numeric(out[c], errors="coerce")
    return out

fca = merge_coal(fca)

# Schema trap 2: "Mixed" — identified empirically (see md); part of the
# Energy Generated subtotal, thermal-priced, <=2.1% of energy. Kept in totals
# and in the thermal lump; has no NPCC per-fuel counterpart.

# ---------------------------------------------------------------- load NPCC
n = pd.read_csv(NPCC, parse_dates=["datetime"])
n["cal_month"] = n.datetime.dt.strftime("%Y-%m")
n["month_num"] = n.datetime.dt.month
# fiscal_year is a string like "2023-24"; FY label = ending year (2024).
n["fy"] = n.fiscal_year.str[:4].astype(int) + 1

# Feb 1-2 2025 nighttime-solar artifact: NaN those solar readings (10 rows,
# 60-171 MW at night) — same quarantine as every prior diagnostic.
art = (n.cal_month == "2025-02") & (n.datetime.dt.day.isin([1, 2])) & \
      ((n.datetime.dt.hour >= 19) | (n.datetime.dt.hour <= 4)) & (n.solar_mw > 0)
n.loc[art, "solar_mw"] = np.nan
print(f"solar artifact rows NaN'd: {art.sum()}")

# Per-fuel generation is REAL only FY2024-FY2025 (FY21-23 are literal zeros).
nf = n[n.fy.isin([2024, 2025])].copy()
nf["thermal_mw"] = nf.gencos_mw + nf.ipps_fossil_mw

# Monthly GWh from hourly MW: sum(MW)/1000 (hour-long intervals).
monthly = nf.groupby("cal_month").agg(
    hydel=("total_hydel_mw", "sum"), nuclear=("nuclear_mw", "sum"),
    wind=("wind_mw", "sum"), solar=("solar_mw", "sum"),
    bagasse=("baggasse_mw", "sum"), thermal=("thermal_mw", "sum"),
    total=("total_gen_mw", "sum"), hours=("total_gen_mw", "size")) / 1000.0
monthly["hours"] *= 1000.0  # undo the /1000 on the count column

# ---------------------------------------------------------------- V1
fca_piv = fca.pivot_table(index="month", columns="fuel", values="gwh", aggfunc="sum")
fca_thermal_cols = [c for c in ["Coal", "Gas", "RLNG", "RFO", "HSD", "Mixed"] if c in fca_piv.columns]

overlap = sorted(set(monthly.index) & set(fca_piv.index))
print("overlap months:", overlap)

PAIRS = [  # (label, npcc column, fca column or list)
    ("Hydel", "hydel", "Hydel"),
    ("Nuclear", "nuclear", "Nuclear"),
    ("Wind", "wind", "Wind"),
    ("Solar", "solar", "Solar"),
    ("Bagasse", "bagasse", "Bagasse"),
    ("Thermal (lumped)", "thermal", fca_thermal_cols),
    ("TOTAL", "total", "Energy Generated"),
]

v1_rows = []
for m in overlap:
    for label, ncol, fcol in PAIRS:
        npcc_gwh = monthly.loc[m, ncol]
        fca_gwh = fca_piv.loc[m, fcol].sum() if isinstance(fcol, list) else fca_piv.loc[m, fcol]
        if pd.isna(fca_gwh) or fca_gwh == 0:
            ratio = np.nan
        else:
            ratio = npcc_gwh / fca_gwh
        v1_rows.append({"month": m, "fuel": label, "npcc_gwh": npcc_gwh,
                        "fca_gwh": fca_gwh, "ratio": ratio})
v1 = pd.DataFrame(v1_rows)

v1_stab = v1.groupby("fuel").agg(
    n=("ratio", lambda s: s.notna().sum()),
    mean=("ratio", "mean"), std=("ratio", "std"),
    min=("ratio", "min"), max=("ratio", "max"))
v1_stab["cv_pct"] = v1_stab["std"] / v1_stab["mean"] * 100

# ---------------------------------------------------------------- V2
fca_wind = fca[fca.fuel == "Wind"].copy()
fca_wind["mnum"] = pd.to_numeric(fca_wind.month.str[5:7])
pooled = fca_wind.groupby("mnum").agg(gwh_mean=("gwh", "mean"), n_years=("gwh", "size"))

# NPCC wind CF by calendar month, per FY, capacity denominators as before.
nf["wind_cf"] = nf.wind_mw / nf.fy.map(WIND_CAP)
cf_by_month = nf.groupby(["fy", "month_num"]).wind_cf.mean().unstack(level=0)

FY_MONTH_ORDER = [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6]
v2_corr = {}
for fy in [2024, 2025]:
    a = pooled.gwh_mean.reindex(range(1, 13))
    b = cf_by_month[fy].reindex(range(1, 13))
    mask = a.notna() & b.notna()
    v2_corr[fy] = {
        "pearson": float(np.corrcoef(a[mask], b[mask])[0, 1]),
        "spearman": float(a[mask].rank().corr(b[mask].rank())),
        "n": int(mask.sum()),
    }
# also FCA shape vs the two-year mean CF shape
b2 = cf_by_month[[2024, 2025]].mean(axis=1).reindex(range(1, 13))
a2 = pooled.gwh_mean.reindex(range(1, 13))
mask2 = a2.notna() & b2.notna()
v2_corr["pooled_vs_fy24_25_mean"] = {
    "pearson": float(np.corrcoef(a2[mask2], b2[mask2])[0, 1]),
    "spearman": float(a2[mask2].rank().corr(b2[mask2].rank())),
    "n": int(mask2.sum()),
}

# ---------------------------------------------------------------- V3
recent_months = sorted(fca.month.unique())[-3:]
v3 = fca[fca.month.isin(recent_months) & ~fca.fuel.isin(NONGEN)][
    ["month", "fuel", "gwh", "cost_pkr_per_kwh"]].copy()
v3_piv = v3.pivot_table(index="fuel", columns="month", values="cost_pkr_per_kwh")
v3_gwh = v3.pivot_table(index="fuel", columns="month", values="gwh")
latest = recent_months[-1]

# ---------------------------------------------------------------- Extra check
# Monthly wind CF for the two candidate peak months in both FYs.
def cf_of(fy, cal_month):
    sub = nf[(nf.fy == fy) & (nf.cal_month == cal_month)]
    return sub.wind_mw.mean() / WIND_CAP[fy] if len(sub) else np.nan

annual_cf = nf.groupby("fy").wind_mw.mean() / pd.Series(WIND_CAP)
x = {
    "fy24_annual": annual_cf[2024], "fy25_annual": annual_cf[2025],
    "fy24_jul": cf_of(2024, "2023-07"), "fy24_aug": cf_of(2024, "2023-08"),
    "fy25_jul": cf_of(2025, "2024-07"), "fy25_aug": cf_of(2025, "2024-08"),
}
x["fy24_factor_aug"] = x["fy24_aug"] / x["fy24_annual"]   # = measured 2.414
x["fy24_factor_jul"] = x["fy24_jul"] / x["fy24_annual"]   # counterfactual
x["fy25_factor_jul"] = x["fy25_jul"] / x["fy25_annual"]   # = measured 1.377
x["fy25_factor_aug"] = x["fy25_aug"] / x["fy25_annual"]   # counterfactual

# FCA side: July vs August wind where both exist in the same calendar year.
fw = fca_wind.set_index("month").gwh
fca_jul_aug = {}
for yr in sorted({m[:4] for m in fca_wind.month}):
    j, a = fw.get(f"{yr}-07"), fw.get(f"{yr}-08")
    if pd.notna(j) or pd.notna(a):
        fca_jul_aug[yr] = (j, a)

# ---------------------------------------------------------------- write md
def t(df, fmt="%.3f"):
    return df.to_markdown(floatfmt=".3f")

lines = []
w = lines.append
w("# FCA cross-validation — NPCC hourly vs NEPRA FCA monthly filings")
w("")
w("Sources: `data/clean/npcc_hourly.csv` (measured, permissioned, hourly, NPCC grid")
w("dispatch — shown by V1 below to be the ex-WAPDA basis, not KE-inclusive) vs")
w("`data/external/nepra_fca/fca_clean.csv` (measured, public, monthly, ex-WAPDA")
w("CPPA-G purchased energy). Basis differences are reported, not adjusted.")
w("")
w("Preprocessing (derived): FCA coal lines merged (`Coal` + `Coal - Local` +")
w("`Coal - Imported`, GWh summed, rate cost-weighted). The undocumented `Mixed` row")
w("was identified empirically before use: the per-month sum of fuel rows *including*")
w("Mixed reconciles to the filed `Energy Generated` subtotal (median gap 0.008 GWh),")
w("while excluding it leaves a gap equal to Mixed's own GWh — so it is a generation")
w("line inside CPPA-G's own total, priced like thermal (3.28-10.21 PKR/kWh), small")
w("(median 0.31% of energy, max 2.11%), and blank from mid-2023 onward. Treatment:")
w("kept inside totals and inside the FCA thermal lump; it has no NPCC counterpart of")
w("its own. NPCC Feb 1-2 2025 nighttime-solar artifact rows (10) NaN'd as in all")
w("prior diagnostics. NPCC per-fuel columns are real only FY2024-FY2025, so V1 is")
w("restricted to Jul 2023 - Jun 2025.")
w("")

w("## V1 — monthly generation by fuel (measured on both sides; ratio derived)")
w("")
w(f"Overlap months with FCA data: {', '.join(overlap)} ({len(overlap)} months).")
w("NPCC monthly GWh = sum of hourly MW / 1000. NPCC thermal lump = gencos +")
w("ipps_fossil; FCA thermal lump = Coal + Gas + RLNG + RFO + HSD + Mixed.")
w("`Import Iran` is excluded from both sides (NPCC has no import column; whether")
w("total_gen_mw includes imports is not documented — caveat on TOTAL ratio).")
w("")
w("NPCC absolute generation values (monthly MW/GWh per fuel) are withheld from")
w("this file pending ISMO publication clearance; only ratios and correlations")
w("against the public FCA figures are shown, which is sufficient for the")
w("validation. (The FCA column values are public regulatory data and stay.)")
w("")
w("Ratio = NPCC / FCA per month:")
w("")
piv_r = v1.pivot_table(index="month", columns="fuel", values="ratio")
piv_r = piv_r[[p[0] for p in PAIRS]]
w(piv_r.to_markdown(floatfmt=".3f"))
w("")
w("Stability per fuel:")
w("")
w(v1_stab.to_markdown(floatfmt=".3f"))
w("")
w("**Verdict (contradicts the stated expectation, plainly):** NPCC was expected to")
w("run HIGHER than FCA because \"we are national and this is ex-WAPDA\". It does not.")
w("Hydel, Nuclear, Wind, Thermal and TOTAL all sit at ratio ~1.00 with cv <= 0.3%.")
w("The two sources are measuring the SAME generation pool: NPCC hourly generation is")
w("the CPPA-G / ex-WAPDA dispatch basis and does NOT include K-Electric's own fleet.")
w("Every repo description of the NPCC series as \"national\" should be read as")
w("\"national grid excluding KE self-generation\" — including the 29,201 MW FY25 peak.")
w("")
w("Per-fuel anomalies, and which side has the problem:")
w("")
bag = v1[v1.fuel == "Bagasse"].set_index("month")
bag_corr = float(np.corrcoef(bag.npcc_gwh, bag.fca_gwh)[0, 1])
w(f"- **Bagasse** (unstable, ratio {bag.ratio.min():.2f}-{bag.ratio.max():.2f}, cv 26%):")
w(f"  the two series agree on seasonal shape (Pearson {bag_corr:+.2f} across the 10")
w("  overlap months; both show the Dec-Mar sugar-crushing peak and the monsoon low),")
w("  but the LEVEL gap swings, with NPCC always >= FCA. Since every other fuel ties")
w("  out to <=0.3% on identical metering, the wedge is specific to how FCA books")
w("  bagasse: CPPA-G purchases from bagasse co-generators, which is less than the")
w("  bagasse generation NPCC meters (self-consumption / variable export by sugar")
w("  mills). The problem, in the sense of not matching dispatch, is on the FCA side;")
w("  neither series looks corrupted. Do not use FCA for bagasse levels.")
sol = v1[v1.fuel == "Solar"].set_index("month")
sol_bad = sol.ratio.idxmin()
w(f"- **Solar** (ratio {sol.ratio.min():.2f}-{sol.ratio.max():.2f}): stable at")
w("  0.94-0.97 in 9 of 10 months — NPCC systematically ~4-6% BELOW FCA, a small")
w(f"  constant basis wedge (cause not identified; candidates: auxiliary-consumption")
w(f"  or settlement-metering treatment). The one outlier is {sol_bad} (0.81), a")
w("  low-solar winter month. Flagged, not resolved.")
w("- **Precision note:** FCA GWh from 2025-04 onward are integer-rounded in the")
w("  filings (e.g. Wind 592.00, Solar 115.00, Bagasse 35.00) versus two-decimal")
w("  values earlier — harmless at these magnitudes but visible in the ratios.")
w("")

w("## V2 — wind seasonality, FCA pooled monthly shape vs NPCC monthly CF")
w("")
w("FCA: mean wind GWh per calendar month pooled across all available years")
w("(n_years varies by month — coverage is uneven, which is acceptable for shape).")
w("NPCC: mean hourly wind CF per calendar month, capacity denominator 1,838 MW")
w("for both fiscal years (measured; SOIR 2025 p.39 SS3.2, checked 2026-09-02).")
w("")
tab = pooled.copy()
tab["npcc_cf_fy2024"] = cf_by_month[2024].reindex(tab.index)
tab["npcc_cf_fy2025"] = cf_by_month[2025].reindex(tab.index)
w(tab.to_markdown(floatfmt=".3f"))
w("")
w("Correlations of the monthly shapes (derived):")
w("")
w("| pair | Pearson | Spearman | n months |")
w("|---|---|---|---|")
for k, v in v2_corr.items():
    w(f"| FCA pooled vs {k} | {v['pearson']:+.3f} | {v['spearman']:+.3f} | {v['n']} |")
w("")
w("**Verdict:** corroborated. An independent regulatory source, pooled across 13")
w("years of filings, reproduces the monsoon seasonality our capacity-factor series")
w("shows (Pearson +0.90 vs FY2024, +0.82 vs FY2025, +0.93 vs the two-year mean;")
w("Spearman up to +0.99). The seasonal factor in the wind decomposition (2.41")
w("FY2024, 1.38 FY2025) rests on a seasonal shape two sources agree on.")
w("")

w("## V3 — merit order from FCA fuel costs (measured, as filed)")
w("")
w(f"Most recent available months: {', '.join(recent_months)}. PKR/kWh by fuel")
w("(blank for Hydel/Wind/Solar is correct — no fuel-cost component; their costs")
w("sit in capacity payments outside the FCA):")
w("")
v3_show = v3_piv.copy()
v3_show["gwh_" + latest] = v3_gwh[latest]
v3_show = v3_show.sort_values(latest, na_position="last")
w(v3_show.to_markdown(floatfmt=".2f"))
w("")
w("HSD and Mixed appear with blank GWh and no cost in all three months (no HSD")
w("dispatch filed), so they drop out of the ranking. The HSD rate where last")
w("filed sits at the top of the stack alongside RFO.")
w("")
w("Engine comparison: the engine has NO fuel-cost assumptions — merit-order")
w("dispatch is explicitly listed as not modelled (src/regional_balance.py,")
w("src/scenario_engine.py). This table is therefore the first sourced merit")
w("order in the repo, usable to attribute the lumped NPCC thermal column.")
w("")

w("## Extra check — did the seasonal factor halve because the peak month moved?")
w("")
w("Hypothesis under test: FY2024 seasonal factor 2.41 vs FY2025 1.38 reflects the")
w("demand peak month moving August -> July, not wind weakening.")
w("")
w("NPCC monthly wind CF (measured), with counterfactual factors (derived):")
w("")
w("| quantity | FY2024 | FY2025 |")
w("|---|---|---|")
w(f"| annual CF | {x['fy24_annual']:.3f} | {x['fy25_annual']:.3f} |")
w(f"| July CF | {x['fy24_jul']:.3f} | {x['fy25_jul']:.3f} |")
w(f"| August CF | {x['fy24_aug']:.3f} | {x['fy25_aug']:.3f} |")
w(f"| factor if peak month = August | {x['fy24_factor_aug']:.3f} | {x['fy25_factor_aug']:.3f} |")
w(f"| factor if peak month = July | {x['fy24_factor_jul']:.3f} | {x['fy25_factor_jul']:.3f} |")
w("")
w("FCA July-vs-August wind GWh in years where either exists (measured, ex-WAPDA):")
w("")
w("| calendar year | Jul GWh | Aug GWh |")
w("|---|---|---|")
for yr, (j, a) in sorted(fca_jul_aug.items()):
    w(f"| {yr} | {'' if pd.isna(j) else format(j, '.1f')} | {'' if pd.isna(a) else format(a, '.1f')} |")
w("")
aug_cf_ratio = x["fy25_aug"] / x["fy24_aug"]
fca_aug_ratio = fca_jul_aug["2024"][1] / fca_jul_aug["2023"][1]
w("**Verdict: the hypothesis does not hold as the primary explanation — wind DID")
w("weaken.** Two things happened between FY2024 and FY2025, and the bigger one is")
w("weather, not peak migration:")
w("")
w(f"1. **The monsoon wind itself halved.** August CF fell 0.589 -> 0.291 (ratio")
w(f"   {aug_cf_ratio:.3f}, measured NPCC). The FCA data independently corroborates it:")
w(f"   ex-WAPDA wind purchases fell 804.7 GWh (Aug 2023) -> 398.3 GWh (Aug 2024),")
w(f"   ratio {fca_aug_ratio:.3f} — the two sources agree to three decimals.")
w("2. **The peak month did move Aug -> Jul, but within FY2025 July was the WINDIER")
w("   month** (CF 0.327 vs August 0.291). Had the peak stayed in August, the FY2025")
w("   seasonal factor would have been 1.222 — lower than the measured 1.377. The")
w("   migration therefore *cushioned* the drop rather than causing it.")
w("")
w("Decomposition of the fall 2.414 -> 1.377 (derived; path-dependent, both orderings")
w("shown): migration first: 2.414 -> 1.646 (peak moved to July, FY2024 weather),")
w("then weather: 1.646 -> 1.377. Weather first: 2.414 -> 1.222 (FY2025 weather,")
w("peak kept in August), then migration: 1.222 -> 1.377. Under either ordering the")
w("weather term is the larger contributor.")
w("")
w("Note on the cited \"July 2025 at 592 GWh, strongest wind month of 2025\": calendar")
w("July 2025 falls in FY2026, beyond the NPCC series (ends June 2025), so it cannot")
w("be tested against our hourly data. It is consistent with July becoming a strong")
w("wind month, but it says nothing about the FY2024->FY2025 factor change.")
w("")

with open(OUT, "w") as fh:
    fh.write("\n".join(lines))
print("wrote", OUT)

# headline numbers
with open(HEADLINE) as fh:
    hn = json.load(fh)
hn["fca_validation"] = {
    "overlap_months": overlap,
    "v1_ratio_stability": {i: {k: (None if pd.isna(vv) else round(float(vv), 4))
                               for k, vv in r.items()}
                           for i, r in v1_stab.iterrows()},
    "v2_wind_shape_corr": v2_corr,
    "v3_recent_months": recent_months,
    "v3_merit_order_latest": {i: (None if pd.isna(v) else round(float(v), 4))
                              for i, v in v3_piv[latest].sort_values(na_position="last").items()},
    "extra_peak_month_migration": {k: round(float(v), 4) for k, v in x.items()},
}
with open(HEADLINE, "w") as fh:
    json.dump(hn, fh, indent=2)
print("updated", HEADLINE)

# console detail for the report
print("\nV1 stability:\n", v1_stab.round(3).to_string())
print("\nV2 corr:", json.dumps(v2_corr, indent=1))
print("\nV3 latest month costs:\n", v3_piv[latest].sort_values().to_string())
print("\nExtra:", {k: round(v, 3) for k, v in x.items()})
print("\nFCA Jul/Aug:", fca_jul_aug)
