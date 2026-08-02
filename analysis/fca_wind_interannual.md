# How unusual was the FY2024 -> FY2025 monsoon wind collapse?

Extends the FCA wind/solar monthly series by rescuing per-row data from
`fca_quarantine.csv` (652 rows, 46 tier-C months — month-level failures,
often OCR eating the Hydel line, with individual fuel rows intact).
All GWh are MEASURED (as filed, ex-WAPDA CPPA-G purchases). Capacity is
MEASURED at year-ends (IRENA via OWID, fetched 2026-08-02); monthly
interpolation and the flat 2025-26 extension are ESTIMATED. CF-proxy and
all ratios are DERIVED.

## Rescue rule and outcome

A quarantine row is rescued iff (1) GWh and share % are both present and
share > 0, and (2) the implied monthly total (gwh / share_pct x 100) is
within +/-30% of the median `Energy Generated` of clean reference months:
the SAME calendar month within +/-30 months when >=2 such cleans exist
(so shoulder months are not judged against deep-season medians), else a
+/-18 month window of the same season class (summer Apr-Sep / winter Oct-Mar).

| fuel   |   reject |   rescue |
|:-------|---------:|---------:|
| Solar  |        5 |       35 |
| Wind   |        4 |       35 |

Rejections by category:

- Solar: implied total outside +/-30% of clean-month median - 3 row(s)
- Solar: unverifiable (missing GWh or share) - 2 row(s)
- Wind: implied total outside +/-30% of clean-month median - 2 row(s)
- Wind: unverifiable (missing GWh or share) - 2 row(s)

Individually rejected rows:

| month   | fuel   |    gwh |   share_pct | reason                                                      |
|:--------|:-------|-------:|------------:|:------------------------------------------------------------|
| 2017-08 | Wind   | nan    |      nan    | unverifiable (missing GWh or share)                         |
| 2025-02 | Wind   | nan    |      nan    | unverifiable (missing GWh or share)                         |
| 2025-11 | Wind   |   0.14 |       13.00 | implied total 1 GWh vs clean season median 8939 (-100%)     |
| 2026-01 | Wind   |   0.24 |        2.60 | implied total 9 GWh vs clean season median 8939 (-100%)     |
| 2016-12 | Solar  | nan    |      nan    | unverifiable (missing GWh or share)                         |
| 2017-05 | Solar  | nan    |      nan    | unverifiable (missing GWh or share)                         |
| 2019-11 | Solar  |   1.00 |       66.00 | implied total 2 GWh vs clean same-month median 7358 (-100%) |
| 2025-11 | Solar  |   0.09 |        1.10 | implied total 8 GWh vs clean season median 8939 (-100%)     |
| 2026-01 | Solar  |   0.07 |        0.80 | implied total 9 GWh vs clean season median 8939 (-100%)     |

Rescued wind rows span 2015-12 to 2025-03; worst
implied-total deviation among rescued wind rows: 25.7%
(median 4.1%). The rescue check verifies internal
consistency with the month's total only — a row whose GWh and share are both
wrong in the same proportion would pass; no such row is detectable by design.

Extended wind series: 118 months (83 clean
+ 35 rescued) of 129 scraped months.
Extended solar series: 103 months (35 rescued).

## Wind, May-September, full record (GWh, measured; * = rescued row)

|   year | May    | Jun    | Jul    | Aug    | Sep    |
|-------:|:-------|:-------|:-------|:-------|:-------|
|   2014 | 31.5   | nan    | nan    | 37.2   | 31.6   |
|   2015 | 77.5   | 52.9   | 89.4   | nan    | 52.5   |
|   2016 | 126.9  | 111.1  | 129.8  | 82.6   | 143.1  |
|   2017 | 25.1*  | 195.6* | 232.8  | nan    | 141.6  |
|   2018 | 288.4  | 427.3  | nan    | 439.3  | 342.4  |
|   2019 | 413.3  | 393.1* | nan    | 322.4  | 149.7* |
|   2020 | nan    | nan    | 344.5* | 310.1* | 175.1* |
|   2021 | 403.2  | 510.8  | 550.4* | 550.0  | 230.4  |
|   2022 | 779.1* | 811.6  | 521.7* | 390.7  | nan    |
|   2023 | 606.6  | 597.4  | 548.8* | 804.7  | 410.2  |
|   2024 | 445.4  | 515.7* | nan    | 398.2  | nan    |
|   2025 | 433.0  | 522.0  | 592.0  | 512.0  | 342.0  |

Capacity-normalised CF-proxy (derived; monthly GWh / interpolated capacity x hours):

|   year |     May |     Jun |     Jul |     Aug |     Sep |
|-------:|--------:|--------:|--------:|--------:|--------:|
|   2014 |   0.287 | nan     | nan     |   0.290 |   0.243 |
|   2015 |   0.419 |   0.286 |   0.452 | nan     |   0.258 |
|   2016 |   0.400 |   0.343 |   0.369 |   0.224 |   0.382 |
|   2017 |   0.050 |   0.394 |   0.443 | nan     |   0.266 |
|   2018 |   0.406 |   0.601 | nan     |   0.560 |   0.438 |
|   2019 |   0.460 |   0.451 | nan     |   0.355 |   0.170 |
|   2020 | nan     | nan     |   0.375 |   0.337 |   0.197 |
|   2021 |   0.424 |   0.552 |   0.572 |   0.568 |   0.244 |
|   2022 |   0.677 |   0.709 |   0.429 |   0.313 | nan     |
|   2023 |   0.442 |   0.450 |   0.400 |   0.586 |   0.309 |
|   2024 |   0.324 |   0.388 | nan     |   0.290 | nan     |
|   2025 |   0.315 |   0.393 |   0.431 |   0.373 |   0.257 |

## Year-on-year ratios, same calendar month, consecutive years only

Raw GWh ratios conflate weather with buildout before ~2020 (capacity grew
106 -> 1,236 MW over 2013-2019); the CF-proxy ratios are the weather signal.

| month   | pair      |   ratio_cf |   ratio_raw |
|:--------|:----------|-----------:|------------:|
| Aug     | 2019/2018 |      0.634 |       0.734 |
| Aug     | 2020/2019 |      0.949 |       0.962 |
| Aug     | 2021/2020 |      1.683 |       1.773 |
| Aug     | 2022/2021 |      0.552 |       0.710 |
| Aug     | 2023/2022 |      1.870 |       2.060 |
| Aug     | 2024/2023 |      0.495 |       0.495 |
| Aug     | 2025/2024 |      1.286 |       1.286 |
| Jul     | 2016/2015 |      0.815 |       1.452 |
| Jul     | 2017/2016 |      1.200 |       1.793 |
| Jul     | 2021/2020 |      1.526 |       1.598 |
| Jul     | 2022/2021 |      0.751 |       0.948 |
| Jul     | 2023/2022 |      0.931 |       1.052 |
| Jun     | 2016/2015 |      1.201 |       2.101 |
| Jun     | 2017/2016 |      1.147 |       1.761 |
| Jun     | 2018/2017 |      1.526 |       2.184 |
| Jun     | 2019/2018 |      0.750 |       0.920 |
| Jun     | 2022/2021 |      1.285 |       1.589 |
| Jun     | 2023/2022 |      0.634 |       0.736 |
| Jun     | 2024/2023 |      0.863 |       0.863 |
| Jun     | 2025/2024 |      1.012 |       1.012 |
| May     | 2015/2014 |      1.461 |       2.459 |
| May     | 2016/2015 |      0.955 |       1.637 |
| May     | 2017/2016 |      0.125 |       0.198 |
| May     | 2018/2017 |      8.113 |      11.500 |
| May     | 2019/2018 |      1.134 |       1.433 |
| May     | 2022/2021 |      1.595 |       1.932 |
| May     | 2023/2022 |      0.653 |       0.779 |
| May     | 2024/2023 |      0.734 |       0.734 |
| May     | 2025/2024 |      0.972 |       0.972 |
| Sep     | 2015/2014 |      1.062 |       1.661 |
| Sep     | 2016/2015 |      1.482 |       2.727 |
| Sep     | 2017/2016 |      0.696 |       0.990 |
| Sep     | 2018/2017 |      1.645 |       2.417 |
| Sep     | 2019/2018 |      0.388 |       0.437 |
| Sep     | 2020/2019 |      1.158 |       1.170 |
| Sep     | 2021/2020 |      1.241 |       1.316 |

Distribution of ratios (derived):

| series | n | median | IQR | min | max |
|---|---|---|---|---|---|
| wind CF-proxy (May-Sep) | 36 | 1.037 | 0.746-1.329 | 0.125 | 8.113 |
| wind CF-proxy excl. May-2017 pairs | 34 | 1.037 | 0.751-1.285 | 0.388 | 1.870 |
| wind raw GWh (May-Sep) | 36 | 1.301 | 0.906-1.778 | 0.198 | 11.500 |

**Suspect rescued row flagged:** May-2017 wind (25.1 GWh, CF-proxy 0.050) passes
the total-consistency check but is a >5x weather outlier against every other May
(0.29-0.68). Either wind genuinely collapsed that month or the filing itself is
wrong in a self-consistent way (e.g. a partial-month figure); undecidable from
this dataset. It produces both distribution extremes (0.125 and 8.113), so the
robust row above excludes its two pairs; median and IQR barely move.

## Where does the 0.495 August 2024/2023 ratio sit?

The pair itself is in the sample, so it is ranked against the other 35
ratios: **3rd lowest of 36** May-Sep CF-proxy ratios (~bottom
8%), and **lowest of the 7 August pairs**.

August-only CF-proxy ratios, ranked:

| pair      |   ratio |
|:----------|--------:|
| 2024/2023 |   0.495 |
| 2022/2021 |   0.552 |
| 2019/2018 |   0.634 |
| 2020/2019 |   0.949 |
| 2025/2024 |   1.286 |
| 2021/2020 |   1.683 |
| 2023/2022 |   1.870 |

Decomposing the ratio into its two Augusts (CF-proxy levels, all years):

|   year |   aug_cf_proxy |
|-------:|---------------:|
|   2016 |          0.224 |
|   2014 |          0.290 |
|   2024 |          0.290 |
|   2022 |          0.313 |
|   2020 |          0.337 |
|   2019 |          0.355 |
|   2025 |          0.373 |
|   2018 |          0.560 |
|   2021 |          0.568 |
|   2023 |          0.586 |

August 2023 (0.586) is the HIGHEST of the 10 Augusts on record; August 2024
(0.290) ties 2014 as 2nd-3rd lowest, above only 2016 (0.224), and sits ~16%
below the August median (0.346). So the halving is the
record's best August falling to a below-median-but-unexceptional one — the
denominator year is as much of the story as the numerator year.

**Answer:** exceptional but not freakish. Monsoon wind is intrinsically volatile
here — the middle half of all YoY ratios spans 0.75-1.33, i.e. +/-30%
swings are routine — and single-month drops of comparable depth exist in the
record (Aug 2022/2021 = 0.552, Aug 2019/2018 = 0.634, and several sub-0.5 shoulder-
month moves). A halving is the deepest August-on-August move in 11 years of
filings, driven half by 2023 being the best August on record. FY2025's wind was
not structurally broken; FY2024's was structurally lucky.

## Solar (raw GWh only — comparison confounded)

IRENA's Pakistan solar capacity (0.10 -> 3.72 GW, 2013-2024) includes
rooftop/net-metered PV and is not a valid denominator for CPPA-G utility
purchases (SIR utility solar: 680 MW constant FY21-FY25), so no CF-proxy is
computed. Raw ratios before ~2017 are dominated by buildout, not weather.

|   year | May   | Jun    | Jul   | Aug   | Sep   |
|-------:|:------|:-------|:------|:------|:------|
|   2015 | 12.0  | 14.0   | 12.7  | nan   | 15.0  |
|   2016 | 29.8  | 46.4   | 57.6  | 52.0  | 61.9  |
|   2017 | nan   | 54.3*  | 56.6  | 59.8* | 61.9  |
|   2018 | 62.6  | 57.0   | nan   | 63.7  | 64.4  |
|   2019 | 69.1  | 63.9*  | nan   | 61.8  | 61.6* |
|   2020 | nan   | nan    | 63.2* | 60.0* | 61.8* |
|   2021 | 66.5  | 63.1   | 61.8* | 67.0  | 60.8  |
|   2022 | 89.9* | 86.3   | 70.8* | 73.4  | nan   |
|   2023 | 89.5  | 85.5   | 75.2* | 84.1  | 78.8  |
|   2024 | 124.9 | 117.5* | nan   | 98.4  | nan   |
|   2025 | 116.0 | 106.0  | 105.0 | 104.0 | 108.0 |

Solar May-Sep YoY raw ratios: n=34, median 1.081,
IQR 0.992-1.170, min 0.902, max 4.547.

## Caveats

- Rescued rows come from months whose full tables failed validation; the
  per-row check tests consistency with the month's own total, nothing more.
- Coverage remains uneven and non-random (summer parses better than winter;
  2020 is nearly absent). Gaps break many consecutive-year pairs.
- This is ex-WAPDA CPPA-G purchased energy, monthly — not national
  generation (V1 of fca_validation.md showed it equals the NPCC basis).
- Monthly capacity interpolation assumes uniform within-year commissioning;
  in fast-buildout years (2016-2018, 2021-2022) a large farm commissioning
  early or late in the year shifts that year's CF-proxy by up to ~15%.
