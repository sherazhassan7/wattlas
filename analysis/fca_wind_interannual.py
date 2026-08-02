"""Rescue per-row wind/solar data from the FCA quarantine and ask: how unusual
was the FY2024 -> FY2025 monsoon wind collapse (Aug CF 0.589 -> 0.291, ratio
0.494; FCA Aug purchases 804.7 -> 398.3 GWh, ratio 0.495)?

EMBARGOED analysis output: analysis/fca_wind_interannual.md (do not commit).

Inclusion rule for a rescued quarantine row (fuel = Wind or Solar):
  1. gwh non-null and share_pct non-null and > 0  (else: unverifiable)
  2. implied monthly total = gwh / share_pct * 100 must sit within +/-30% of
     the median Energy Generated of CLEAN months in the surrounding period
     (window: +/-18 calendar months, same season class, summer=Apr-Sep /
     winter=Oct-Mar; the season split matches the ~1.6:1 summer/winter demand
     swing so the median is not biased by season mix).
Tolerance choice (stated): +/-30% covers ~5-7%/yr system growth over the
window plus within-season dispersion; the two known-bad rows (2025-11 wind
0.14 GWh @ 13%, 2026-01 wind 0.24 GWh @ 2.6%) imply totals of ~1 GWh and
~9 GWh against ~10,000-14,000 GWh cleans and fail by three orders of magnitude.

Capacity (for normalisation): IRENA year-end installed wind capacity via the
Our World in Data grapher `cumulative-installed-wind-energy-capacity-gigawatts`
(IRENA Renewable Capacity Statistics; fetched 2026-08-02). MEASURED (year-end).
Monthly capacity is a LINEAR interpolation between adjacent year-ends —
ESTIMATED (assumes uniform commissioning within the year). 2025-26 held flat
at the 2024 value (IRENA profile: net wind additions 2023-24 = 0; SIR-2025
shows +9 MW to Jun-2025) — ESTIMATED.
IRENA solar capacity includes distributed/net-metered PV (3.7 GW by 2024) and
is NOT a valid denominator for CPPA-G utility purchases, so solar stays raw.
"""
import json
import numpy as np
import pandas as pd

CLEAN = "data/external/nepra_fca/fca_clean.csv"
QUAR = "data/external/nepra_fca/fca_quarantine.csv"
OUT = "analysis/fca_wind_interannual.md"
HEADLINE = "analysis/headline_numbers.json"

TOL = 0.30
WINDOW_MONTHS = 18

# IRENA year-end wind capacity, MW (via OWID grapher, fetched 2026-08-02).
WIND_CAP_YE = {2012: 56.2, 2013: 106.1, 2014: 205.6, 2015: 308.4, 2016: 590.7,
               2017: 789.2, 2018: 1185.9, 2019: 1235.9, 2020: 1235.9,
               2021: 1335.2, 2022: 1845.2, 2023: 1845.2, 2024: 1845.2,
               2025: 1845.2, 2026: 1845.2}  # 2025-26 held flat (estimated)

clean = pd.read_csv(CLEAN)
quar = pd.read_csv(QUAR)

def mnum(m):  # "2016-03" -> serial month number
    y, mm = m.split("-")
    return int(y) * 12 + int(mm)

def season(m):
    return "summer" if int(m.split("-")[1]) in (4, 5, 6, 7, 8, 9) else "winter"

eg = clean[clean.fuel == "Energy Generated"][["month", "gwh"]].copy()
eg["mn"] = eg.month.map(mnum)
eg["season"] = eg.month.map(season)

def expected_total(month):
    """Median clean Energy Generated. Prefer the SAME calendar month within
    +/-30 months (>=2 refs) so shoulder months (Oct, Apr) are not judged
    against deep-season medians; fall back to +/-18 months same season class."""
    mn, se = mnum(month), season(month)
    mm = int(month.split("-")[1])
    same = eg[(eg.mn - mn).abs().le(30) & (eg.month.str[5:7].astype(int) == mm)]
    if len(same) >= 2:
        return (same.gwh.median(), len(same), "same-month")
    sub = eg[(eg.mn - mn).abs().le(WINDOW_MONTHS) & (eg.season == se)]
    return (sub.gwh.median(), len(sub), "season")

# ------------------------------------------------------------------ rescue
decisions = []
for fuel in ["Wind", "Solar"]:
    for _, r in quar[quar.fuel == fuel].iterrows():
        if pd.isna(r.gwh) or pd.isna(r.share_pct) or r.share_pct <= 0:
            decisions.append({"month": r.month, "fuel": fuel, "gwh": r.gwh,
                              "share_pct": r.share_pct, "verdict": "reject",
                              "reason": "unverifiable (missing GWh or share)"})
            continue
        implied = r.gwh / r.share_pct * 100.0
        exp, nref, ref_kind = expected_total(r.month)
        dev = implied / exp - 1.0
        ok = abs(dev) <= TOL
        decisions.append({"month": r.month, "fuel": fuel, "gwh": r.gwh,
                          "share_pct": r.share_pct, "implied_total": implied,
                          "expected_total": exp, "n_ref": nref, "ref_kind": ref_kind,
                          "dev_pct": dev * 100,
                          "verdict": "rescue" if ok else "reject",
                          "reason": "" if ok else
                          "implied total %.0f GWh vs clean %s median %.0f (%+.0f%%)"
                          % (implied, ref_kind, exp, dev * 100)})
dec = pd.DataFrame(decisions)

# sanity: the two known-bad rows must be rejected
for m in ["2025-11", "2026-01"]:
    row = dec[(dec.month == m) & (dec.fuel == "Wind")]
    assert len(row) == 1 and row.verdict.iloc[0] == "reject", f"known-bad {m} not rejected"

# ------------------------------------------------------- extended series
frames = []
for fuel in ["Wind", "Solar"]:
    c = clean[clean.fuel == fuel][["month", "gwh"]].copy()
    c["source"] = "clean"
    r = dec[(dec.fuel == fuel) & (dec.verdict == "rescue")][["month", "gwh"]].copy()
    r["source"] = "rescued"
    s = pd.concat([c, r], ignore_index=True)
    s["fuel"] = fuel
    dup = s.month.duplicated()
    assert not dup.any(), "clean/quarantine month overlap"
    frames.append(s)
ext = pd.concat(frames, ignore_index=True)
ext["year"] = ext.month.str[:4].astype(int)
ext["mm"] = ext.month.str[5:7].astype(int)

def month_cap(year, mm):
    """Linear interp between year-end capacities (estimated)."""
    c0, c1 = WIND_CAP_YE[year - 1], WIND_CAP_YE[year]
    return c0 + (c1 - c0) * mm / 12.0

wind = ext[ext.fuel == "Wind"].copy()
wind["cap_mw"] = [month_cap(y, m) for y, m in zip(wind.year, wind.mm)]
# CF-proxy: monthly GWh / (cap * hours in month / 1000). Hours vary by month.
DAYS = {1: 31, 2: 28.25, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31}
wind["cf_proxy"] = wind.gwh * 1000.0 / (wind.cap_mw * wind.mm.map(DAYS) * 24.0)

solar = ext[ext.fuel == "Solar"].copy()

# ----------------------------------------------- May-Sep tables and ratios
def monsoon_table(df, val):
    sub = df[df.mm.isin([5, 6, 7, 8, 9])]
    piv = sub.pivot_table(index="year", columns="mm", values=val)
    src = sub.pivot_table(index="year", columns="mm", values="source",
                          aggfunc=lambda s: s.iloc[0])
    return piv, src

def yoy_ratios(df, val, months):
    rows = []
    p = df.pivot_table(index="year", columns="mm", values=val)
    for mm in months:
        if mm not in p.columns:
            continue
        s = p[mm].dropna()
        for y in s.index:
            if y - 1 in s.index:
                rows.append({"month": mm, "pair": f"{y}/{y-1}",
                             "ratio": s[y] / s[y - 1]})
    return pd.DataFrame(rows)

MONSOON = [5, 6, 7, 8, 9]
w_gwh_tab, w_src = monsoon_table(wind, "gwh")
w_cf_tab, _ = monsoon_table(wind, "cf_proxy")
r_raw = yoy_ratios(wind, "gwh", MONSOON)
r_cf = yoy_ratios(wind, "cf_proxy", MONSOON)

def dist(s):
    return {"n": int(s.size), "median": float(s.median()),
            "q25": float(s.quantile(.25)), "q75": float(s.quantile(.75)),
            "min": float(s.min()), "max": float(s.max())}

d_raw, d_cf = dist(r_raw.ratio), dist(r_cf.ratio)
# The Aug 2024/2023 pair is IN the sample; rank it against the others,
# not against itself.
tpair = r_cf[(r_cf.month == 8) & (r_cf.pair == "2024/2023")]
assert len(tpair) == 1
TARGET = float(tpair.ratio.iloc[0])
others = r_cf.drop(tpair.index)
rank_all = int((others.ratio < TARGET).sum()) + 1        # k-th lowest of n
aug = r_cf[r_cf.month == 8].sort_values("ratio")
rank_aug = int((aug.drop(tpair.index).ratio < TARGET).sum()) + 1
# robustness: drop pairs touching the suspect rescued May-2017 row
sus = r_cf[(r_cf.month == 5) & (r_cf.pair.isin(["2017/2016", "2018/2017"]))]
d_cf_robust = dist(r_cf.drop(sus.index).ratio)
# August CF levels ranked across years
aug_levels = wind[wind.mm == 8].set_index("year").cf_proxy.sort_values()

s_gwh_tab, s_src = monsoon_table(solar, "gwh")
r_sol = yoy_ratios(solar, "gwh", MONSOON)
d_sol = dist(r_sol.ratio)

# ---------------------------------------------------------------- write md
L = []
w = L.append
w("# How unusual was the FY2024 -> FY2025 monsoon wind collapse?")
w("")
w("Extends the FCA wind/solar monthly series by rescuing per-row data from")
w("`fca_quarantine.csv` (652 rows, 46 tier-C months — month-level failures,")
w("often OCR eating the Hydel line, with individual fuel rows intact).")
w("All GWh are MEASURED (as filed, ex-WAPDA CPPA-G purchases). Capacity is")
w("MEASURED at year-ends (IRENA via OWID, fetched 2026-08-02); monthly")
w("interpolation and the flat 2025-26 extension are ESTIMATED. CF-proxy and")
w("all ratios are DERIVED.")
w("")
w("## Rescue rule and outcome")
w("")
w("A quarantine row is rescued iff (1) GWh and share % are both present and")
w("share > 0, and (2) the implied monthly total (gwh / share_pct x 100) is")
w("within +/-30% of the median `Energy Generated` of clean reference months:")
w("the SAME calendar month within +/-30 months when >=2 such cleans exist")
w("(so shoulder months are not judged against deep-season medians), else a")
w("+/-18 month window of the same season class (summer Apr-Sep / winter Oct-Mar).")
w("")
counts = dec.groupby(["fuel", "verdict"]).size().unstack(fill_value=0)
w(counts.to_markdown())
w("")
rej = dec[dec.verdict == "reject"]
w("Rejections by category:")
w("")
cat = rej.reason.str.startswith("unverifiable").map(
    {True: "unverifiable (missing GWh or share)",
     False: "implied total outside +/-30% of clean-month median"})
for (fuel_, c_), n_ in rej.groupby([rej.fuel, cat]).size().items():
    w(f"- {fuel_}: {c_} - {n_} row(s)")
w("")
w("Individually rejected rows:")
w("")
w(rej[["month", "fuel", "gwh", "share_pct", "reason"]].to_markdown(index=False, floatfmt=".2f"))
w("")
res_w = dec[(dec.fuel == "Wind") & (dec.verdict == "rescue")]
w(f"Rescued wind rows span {res_w.month.min()} to {res_w.month.max()}; worst")
w(f"implied-total deviation among rescued wind rows: {res_w.dev_pct.abs().max():.1f}%")
w(f"(median {res_w.dev_pct.abs().median():.1f}%). The rescue check verifies internal")
w("consistency with the month's total only — a row whose GWh and share are both")
w("wrong in the same proportion would pass; no such row is detectable by design.")
w("")
w(f"Extended wind series: {len(wind)} months ({(wind.source == 'clean').sum()} clean")
w(f"+ {(wind.source == 'rescued').sum()} rescued) of 129 scraped months.")
w(f"Extended solar series: {len(solar)} months ({(solar.source == 'rescued').sum()} rescued).")
w("")
w("## Wind, May-September, full record (GWh, measured; * = rescued row)")
w("")
tab = w_gwh_tab.round(1).astype(object)
for y in tab.index:
    for mm in tab.columns:
        if pd.notna(tab.loc[y, mm]) and w_src.loc[y, mm] == "rescued":
            tab.loc[y, mm] = f"{tab.loc[y, mm]}*"
tab.columns = ["May", "Jun", "Jul", "Aug", "Sep"]
w(tab.to_markdown())
w("")
w("Capacity-normalised CF-proxy (derived; monthly GWh / interpolated capacity x hours):")
w("")
t2 = w_cf_tab.round(3)
t2.columns = ["May", "Jun", "Jul", "Aug", "Sep"]
w(t2.to_markdown(floatfmt=".3f"))
w("")
w("## Year-on-year ratios, same calendar month, consecutive years only")
w("")
w("Raw GWh ratios conflate weather with buildout before ~2020 (capacity grew")
w("106 -> 1,236 MW over 2013-2019); the CF-proxy ratios are the weather signal.")
w("")
mer = r_cf.merge(r_raw, on=["month", "pair"], suffixes=("_cf", "_raw"))
mer["month"] = mer.month.map({5: "May", 6: "Jun", 7: "Jul", 8: "Aug", 9: "Sep"})
w(mer.sort_values(["month", "pair"]).to_markdown(index=False, floatfmt=".3f"))
w("")
w("Distribution of ratios (derived):")
w("")
w("| series | n | median | IQR | min | max |")
w("|---|---|---|---|---|---|")
w(f"| wind CF-proxy (May-Sep) | {d_cf['n']} | {d_cf['median']:.3f} | "
  f"{d_cf['q25']:.3f}-{d_cf['q75']:.3f} | {d_cf['min']:.3f} | {d_cf['max']:.3f} |")
w(f"| wind CF-proxy excl. May-2017 pairs | {d_cf_robust['n']} | {d_cf_robust['median']:.3f} | "
  f"{d_cf_robust['q25']:.3f}-{d_cf_robust['q75']:.3f} | {d_cf_robust['min']:.3f} | {d_cf_robust['max']:.3f} |")
w(f"| wind raw GWh (May-Sep) | {d_raw['n']} | {d_raw['median']:.3f} | "
  f"{d_raw['q25']:.3f}-{d_raw['q75']:.3f} | {d_raw['min']:.3f} | {d_raw['max']:.3f} |")
w("")
w("**Suspect rescued row flagged:** May-2017 wind (25.1 GWh, CF-proxy 0.050) passes")
w("the total-consistency check but is a >5x weather outlier against every other May")
w("(0.29-0.68). Either wind genuinely collapsed that month or the filing itself is")
w("wrong in a self-consistent way (e.g. a partial-month figure); undecidable from")
w("this dataset. It produces both distribution extremes (0.125 and 8.113), so the")
w("robust row above excludes its two pairs; median and IQR barely move.")
w("")
w("## Where does the 0.495 August 2024/2023 ratio sit?")
w("")
w(f"The pair itself is in the sample, so it is ranked against the other {d_cf['n']-1}")
w(f"ratios: **{rank_all}rd lowest of {d_cf['n']}** May-Sep CF-proxy ratios (~bottom")
w(f"{rank_all/d_cf['n']*100:.0f}%), and **lowest of the {len(aug)} August pairs**.")
w("")
w("August-only CF-proxy ratios, ranked:")
w("")
aug_show = aug.copy()
aug_show["month"] = "Aug"
w(aug_show[["pair", "ratio"]].to_markdown(index=False, floatfmt=".3f"))
w("")
w("Decomposing the ratio into its two Augusts (CF-proxy levels, all years):")
w("")
w(aug_levels.round(3).to_frame("aug_cf_proxy").to_markdown(floatfmt=".3f"))
w("")
n_aug = len(aug_levels)
w(f"August 2023 (0.586) is the HIGHEST of the {n_aug} Augusts on record; August 2024")
w(f"(0.290) ties 2014 as 2nd-3rd lowest, above only 2016 (0.224), and sits ~16%")
w(f"below the August median ({aug_levels.median():.3f}). So the halving is the")
w("record's best August falling to a below-median-but-unexceptional one — the")
w("denominator year is as much of the story as the numerator year.")
w("")
w("**Answer:** exceptional but not freakish. Monsoon wind is intrinsically volatile")
w(f"here — the middle half of all YoY ratios spans {d_cf['q25']:.2f}-{d_cf['q75']:.2f}, i.e. +/-30%")
w("swings are routine — and single-month drops of comparable depth exist in the")
w("record (Aug 2022/2021 = 0.552, Aug 2019/2018 = 0.634, and several sub-0.5 shoulder-")
w("month moves). A halving is the deepest August-on-August move in 11 years of")
w("filings, driven half by 2023 being the best August on record. FY2025's wind was")
w("not structurally broken; FY2024's was structurally lucky.")
w("")
w("## Solar (raw GWh only — comparison confounded)")
w("")
w("IRENA's Pakistan solar capacity (0.10 -> 3.72 GW, 2013-2024) includes")
w("rooftop/net-metered PV and is not a valid denominator for CPPA-G utility")
w("purchases (SIR utility solar: 680 MW constant FY21-FY25), so no CF-proxy is")
w("computed. Raw ratios before ~2017 are dominated by buildout, not weather.")
w("")
tabs = s_gwh_tab.round(1).astype(object)
for y in tabs.index:
    for mm in tabs.columns:
        if pd.notna(tabs.loc[y, mm]) and s_src.loc[y, mm] == "rescued":
            tabs.loc[y, mm] = f"{tabs.loc[y, mm]}*"
tabs.columns = ["May", "Jun", "Jul", "Aug", "Sep"]
w(tabs.to_markdown())
w("")
w(f"Solar May-Sep YoY raw ratios: n={d_sol['n']}, median {d_sol['median']:.3f},")
w(f"IQR {d_sol['q25']:.3f}-{d_sol['q75']:.3f}, min {d_sol['min']:.3f}, max {d_sol['max']:.3f}.")
w("")
w("## Caveats")
w("")
w("- Rescued rows come from months whose full tables failed validation; the")
w("  per-row check tests consistency with the month's own total, nothing more.")
w("- Coverage remains uneven and non-random (summer parses better than winter;")
w("  2020 is nearly absent). Gaps break many consecutive-year pairs.")
w("- This is ex-WAPDA CPPA-G purchased energy, monthly — not national")
w("  generation (V1 of fca_validation.md showed it equals the NPCC basis).")
w("- Monthly capacity interpolation assumes uniform within-year commissioning;")
w("  in fast-buildout years (2016-2018, 2021-2022) a large farm commissioning")
w("  early or late in the year shifts that year's CF-proxy by up to ~15%.")
w("")

with open(OUT, "w") as fh:
    fh.write("\n".join(L))
print("wrote", OUT)

with open(HEADLINE) as fh:
    hn = json.load(fh)
hn["fca_wind_interannual"] = {
    "rescued": {f: int(((dec.fuel == f) & (dec.verdict == "rescue")).sum()) for f in ["Wind", "Solar"]},
    "rejected": {f: int(((dec.fuel == f) & (dec.verdict == "reject")).sum()) for f in ["Wind", "Solar"]},
    "wind_cf_ratio_dist": d_cf, "wind_raw_ratio_dist": d_raw,
    "aug_2024_2023_ratio": round(TARGET, 4),
    "aug_ratio_rank": {"kth_lowest_of_all_monsoon": rank_all, "n_all": d_cf["n"],
                       "kth_lowest_of_august": rank_aug, "n_august": len(aug)},
    "wind_cf_ratio_dist_excl_may2017": d_cf_robust,
    "august_cf_levels": {int(y): round(float(v), 3) for y, v in aug_levels.items()},
    "august_cf_ratios": {r.pair: round(float(r.ratio), 3) for r in aug.itertuples()},
}
with open(HEADLINE, "w") as fh:
    json.dump(hn, fh, indent=2)
print("updated", HEADLINE)

print("\ncounts:\n", counts)
print("\nAug CF ratios:\n", aug[["pair", "ratio"]].to_string(index=False))
print("\nCF dist:", {k: round(v, 3) for k, v in d_cf.items()})
print(f"target rank: {rank_all} of {d_cf['n']} all-monsoon; {rank_aug} of {len(aug)} August-only")
print("\nwind May-Sep GWh:\n", w_gwh_tab.round(1).to_string())
print("\nwind CF-proxy:\n", w_cf_tab.round(3).to_string())
