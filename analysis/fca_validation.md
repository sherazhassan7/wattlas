# FCA cross-validation — NPCC hourly vs NEPRA FCA monthly filings

Sources: `data/clean/npcc_hourly.csv` (measured, permissioned, hourly, NPCC grid
dispatch — shown by V1 below to be the ex-WAPDA basis, not KE-inclusive) vs
`data/external/nepra_fca/fca_clean.csv` (measured, public, monthly, ex-WAPDA
CPPA-G purchased energy). Basis differences are reported, not adjusted.

Preprocessing (derived): FCA coal lines merged (`Coal` + `Coal - Local` +
`Coal - Imported`, GWh summed, rate cost-weighted). The undocumented `Mixed` row
was identified empirically before use: the per-month sum of fuel rows *including*
Mixed reconciles to the filed `Energy Generated` subtotal (median gap 0.008 GWh),
while excluding it leaves a gap equal to Mixed's own GWh — so it is a generation
line inside CPPA-G's own total, priced like thermal (3.28-10.21 PKR/kWh), small
(median 0.31% of energy, max 2.11%), and blank from mid-2023 onward. Treatment:
kept inside totals and inside the FCA thermal lump; it has no NPCC counterpart of
its own. NPCC Feb 1-2 2025 nighttime-solar artifact rows (10) NaN'd as in all
prior diagnostics. NPCC per-fuel columns are real only FY2024-FY2025, so V1 is
restricted to Jul 2023 - Jun 2025.

## V1 — monthly generation by fuel (measured on both sides; ratio derived)

Overlap months with FCA data: 2023-08, 2023-09, 2023-10, 2024-01, 2024-03, 2024-05, 2024-08, 2025-04, 2025-05, 2025-06 (10 months).
NPCC monthly GWh = sum of hourly MW / 1000. NPCC thermal lump = gencos +
ipps_fossil; FCA thermal lump = Coal + Gas + RLNG + RFO + HSD + Mixed.
`Import Iran` is excluded from both sides (NPCC has no import column; whether
total_gen_mw includes imports is not documented — caveat on TOTAL ratio).

NPCC absolute generation values (monthly MW/GWh per fuel) are withheld from
this file pending ISMO publication clearance; only ratios and correlations
against the public FCA figures are shown, which is sufficient for the
validation. (The FCA column values are public regulatory data and stay.)

Ratio = NPCC / FCA per month:

| month   |   Hydel |   Nuclear |   Wind |   Solar |   Bagasse |   Thermal (lumped) |   TOTAL |
|:--------|--------:|----------:|-------:|--------:|----------:|-------------------:|--------:|
| 2023-08 |   1.008 |     1.005 |  1.001 |   0.949 |     1.918 |              1.001 |   1.004 |
| 2023-09 |   1.009 |     1.004 |  0.997 |   0.944 |     2.143 |              1.000 |   1.005 |
| 2023-10 |   1.008 |     1.004 |  1.001 |   0.955 |     1.348 |              0.999 |   1.001 |
| 2024-01 |   1.013 |     1.003 |  0.997 |   0.806 |     1.340 |              1.001 |   1.002 |
| 2024-03 |   1.011 |     1.003 |  0.996 |   0.965 |     1.218 |              0.999 |   1.001 |
| 2024-05 |   1.009 |     1.004 |  1.002 |   0.957 |     1.592 |              1.001 |   1.002 |
| 2024-08 |   1.005 |     1.005 |  1.003 |   0.957 |     1.604 |              0.999 |   1.002 |
| 2025-04 |   1.010 |     1.004 |  1.003 |   0.961 |     2.008 |              1.000 |   1.003 |
| 2025-05 |   1.008 |     1.002 |  1.001 |   0.958 |     1.038 |              1.003 |   1.000 |
| 2025-06 |   1.006 |     1.003 |  1.001 |   0.959 |     0.993 |              0.998 |   0.998 |

Stability per fuel:

| fuel             |      n |   mean |   std |   min |   max |   cv_pct |
|:-----------------|-------:|-------:|------:|------:|------:|---------:|
| Bagasse          | 10.000 |  1.520 | 0.403 | 0.993 | 2.143 |   26.495 |
| Hydel            | 10.000 |  1.009 | 0.002 | 1.005 | 1.013 |    0.243 |
| Nuclear          | 10.000 |  1.004 | 0.001 | 1.002 | 1.005 |    0.086 |
| Solar            | 10.000 |  0.941 | 0.048 | 0.806 | 0.965 |    5.077 |
| TOTAL            | 10.000 |  1.002 | 0.002 | 0.998 | 1.005 |    0.192 |
| Thermal (lumped) | 10.000 |  1.000 | 0.001 | 0.998 | 1.003 |    0.142 |
| Wind             | 10.000 |  1.000 | 0.003 | 0.996 | 1.003 |    0.267 |

**Verdict (contradicts the stated expectation, plainly):** NPCC was expected to
run HIGHER than FCA because "we are national and this is ex-WAPDA". It does not.
Hydel, Nuclear, Wind, Thermal and TOTAL all sit at ratio ~1.00 with cv <= 0.3%.
The two sources are measuring the SAME generation pool: NPCC hourly generation is
the CPPA-G / ex-WAPDA dispatch basis and does NOT include K-Electric's own fleet.
Every repo description of the NPCC series as "national" should be read as
"national grid excluding KE self-generation" — including the 29,201 MW FY25 peak.

Per-fuel anomalies, and which side has the problem:

- **Bagasse** (unstable, ratio 0.99-2.14, cv 26%):
  the two series agree on seasonal shape (Pearson +0.89 across the 10
  overlap months; both show the Dec-Mar sugar-crushing peak and the monsoon low),
  but the LEVEL gap swings, with NPCC always >= FCA. Since every other fuel ties
  out to <=0.3% on identical metering, the wedge is specific to how FCA books
  bagasse: CPPA-G purchases from bagasse co-generators, which is less than the
  bagasse generation NPCC meters (self-consumption / variable export by sugar
  mills). The problem, in the sense of not matching dispatch, is on the FCA side;
  neither series looks corrupted. Do not use FCA for bagasse levels.
- **Solar** (ratio 0.81-0.97): stable at
  0.94-0.97 in 9 of 10 months — NPCC systematically ~4-6% BELOW FCA, a small
  constant basis wedge (cause not identified; candidates: auxiliary-consumption
  or settlement-metering treatment). The one outlier is 2024-01 (0.81), a
  low-solar winter month. Flagged, not resolved.
- **Precision note:** FCA GWh from 2025-04 onward are integer-rounded in the
  filings (e.g. Wind 592.00, Solar 115.00, Bagasse 35.00) versus two-decimal
  values earlier — harmless at these magnitudes but visible in the ratios.

## V2 — wind seasonality, FCA pooled monthly shape vs NPCC monthly CF

FCA: mean wind GWh per calendar month pooled across all available years
(n_years varies by month — coverage is uneven, which is acceptable for shape).
NPCC: mean hourly wind CF per calendar month, capacity denominators 1,838 MW
(FY2024) / 1,847 MW (FY2025) (measured SIR; +9 MW FY25 date assumption as before).

|   mnum |   gwh_mean |   n_years |   npcc_cf_fy2024 |   npcc_cf_fy2025 |
|-------:|-----------:|----------:|-----------------:|-----------------:|
|      1 |    106.427 |     6.000 |            0.093 |            0.157 |
|      2 |     88.244 |     5.000 |            0.084 |            0.140 |
|      3 |    159.840 |     9.000 |            0.149 |            0.167 |
|      4 |    182.865 |     6.000 |            0.217 |            0.360 |
|      5 |    313.981 |     9.000 |            0.326 |            0.315 |
|      6 |    433.299 |     7.000 |            0.390 |            0.393 |
|      7 |    261.007 |     4.000 |            0.402 |            0.327 |
|      8 |    393.020 |     9.000 |            0.589 |            0.291 |
|      9 |    211.721 |     8.000 |            0.309 |            0.298 |
|     10 |    131.029 |     9.000 |            0.140 |            0.138 |
|     11 |     64.390 |     4.000 |            0.111 |            0.073 |
|     12 |    145.571 |     7.000 |            0.109 |            0.190 |

Correlations of the monthly shapes (derived):

| pair | Pearson | Spearman | n months |
|---|---|---|---|
| FCA pooled vs 2024 | +0.901 | +0.909 | 12 |
| FCA pooled vs 2025 | +0.819 | +0.853 | 12 |
| FCA pooled vs pooled_vs_fy24_25_mean | +0.929 | +0.986 | 12 |

**Verdict:** corroborated. An independent regulatory source, pooled across 13
years of filings, reproduces the monsoon seasonality our capacity-factor series
shows (Pearson +0.90 vs FY2024, +0.82 vs FY2025, +0.93 vs the two-year mean;
Spearman up to +0.99). The seasonal factor in the wind decomposition (2.41
FY2024, 1.38 FY2025) rests on a seasonal shape two sources agree on.

## V3 — merit order from FCA fuel costs (measured, as filed)

Most recent available months: 2025-10, 2025-12, 2026-03. PKR/kWh by fuel
(blank for Hydel/Wind/Solar is correct — no fuel-cost component; their costs
sit in capacity payments outside the FCA):

| fuel        |   2025-10 |   2025-12 |   2026-03 |   gwh_2026-03 |
|:------------|----------:|----------:|----------:|--------------:|
| Nuclear     |      2.17 |      2.30 |      2.78 |       1962.00 |
| Bagasse     |     10.74 |     10.39 |     10.54 |         77.00 |
| Coal        |     13.45 |     13.62 |     12.99 |       2732.00 |
| Gas         |     13.36 |     13.80 |     13.35 |       1014.00 |
| RLNG        |     21.06 |     20.55 |     24.56 |        504.00 |
| Import Iran |     22.76 |     21.97 |     32.01 |         39.00 |
| RFO         |     32.69 |    nan    |     36.16 |         91.00 |

HSD and Mixed appear with blank GWh and no cost in all three months (no HSD
dispatch filed), so they drop out of the ranking. The HSD rate where last
filed sits at the top of the stack alongside RFO.

Engine comparison: the engine has NO fuel-cost assumptions — merit-order
dispatch is explicitly listed as not modelled (src/regional_balance.py,
src/scenario_engine.py). This table is therefore the first sourced merit
order in the repo, usable to attribute the lumped NPCC thermal column.

## Extra check — did the seasonal factor halve because the peak month moved?

Hypothesis under test: FY2024 seasonal factor 2.41 vs FY2025 1.38 reflects the
demand peak month moving August -> July, not wind weakening.

NPCC monthly wind CF (measured), with counterfactual factors (derived):

| quantity | FY2024 | FY2025 |
|---|---|---|
| annual CF | 0.244 | 0.238 |
| July CF | 0.402 | 0.327 |
| August CF | 0.589 | 0.291 |
| factor if peak month = August | 2.414 | 1.222 |
| factor if peak month = July | 1.646 | 1.377 |

FCA July-vs-August wind GWh in years where either exists (measured, ex-WAPDA):

| calendar year | Jul GWh | Aug GWh |
|---|---|---|
| 2014 |  | 37.2 |
| 2015 | 89.4 |  |
| 2016 | 129.8 | 82.6 |
| 2017 | 232.8 |  |
| 2018 |  | 439.3 |
| 2019 |  | 322.4 |
| 2021 |  | 550.0 |
| 2022 |  | 390.7 |
| 2023 |  | 804.7 |
| 2024 |  | 398.2 |
| 2025 | 592.0 | 512.0 |

**Verdict: the hypothesis does not hold as the primary explanation — wind DID
weaken.** Two things happened between FY2024 and FY2025, and the bigger one is
weather, not peak migration:

1. **The monsoon wind itself halved.** August CF fell 0.589 -> 0.291 (ratio
   0.494, measured NPCC). The FCA data independently corroborates it:
   ex-WAPDA wind purchases fell 804.7 GWh (Aug 2023) -> 398.3 GWh (Aug 2024),
   ratio 0.495 — the two sources agree to three decimals.
2. **The peak month did move Aug -> Jul, but within FY2025 July was the WINDIER
   month** (CF 0.327 vs August 0.291). Had the peak stayed in August, the FY2025
   seasonal factor would have been 1.222 — lower than the measured 1.377. The
   migration therefore *cushioned* the drop rather than causing it.

Decomposition of the fall 2.414 -> 1.377 (derived; path-dependent, both orderings
shown): migration first: 2.414 -> 1.646 (peak moved to July, FY2024 weather),
then weather: 1.646 -> 1.377. Weather first: 2.414 -> 1.222 (FY2025 weather,
peak kept in August), then migration: 1.222 -> 1.377. Under either ordering the
weather term is the larger contributor.

Note on the cited "July 2025 at 592 GWh, strongest wind month of 2025": calendar
July 2025 falls in FY2026, beyond the NPCC series (ends June 2025), so it cannot
be tested against our hourly data. It is consistent with July becoming a strong
wind month, but it says nothing about the FY2024->FY2025 factor change.
