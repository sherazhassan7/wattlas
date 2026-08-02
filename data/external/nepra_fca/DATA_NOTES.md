# NEPRA FCA fuel-mix data — notes for use in Wattlas

Source: NEPRA's monthly Fuel Charges Adjustment (FCA) determinations for the
ex-WAPDA DISCOs (XWDISCOs), 2013–2026. Compiled by scraping nepra.org.pk.

## Files

- **fca_clean.csv** — the dataset to build on. 83 months, every row passing
  three internal consistency checks (see below).
- **month_grades.csv** — one row per month (all 129), showing why each month
  was kept or dropped. Check this before treating a gap as missing data —
  it might just be quarantined, not absent from the archive.
- **fca_quarantine.csv** — the 46 rejected months, kept in case any are
  needed and worth hand-checking against the source PDF.

## Columns (fca_clean.csv)

`month, fuel, gwh, share_pct, cost_mln_pkr, cost_pkr_per_kwh, source_url, tier, note`

- `month` = **consumption month**, not billing month (FCA bills ~2 months later).
- `fuel` = generation lines (Hydel, Coal, RLNG, etc.) plus a few non-fuel rows:
  `Energy Generated` (subtotal), `Previous Adjustment` / `Sale to IPPs` /
  `Transmission Losses` (memo/deduction rows, not generation).
- `tier` = A (clean as scraped) or B (one value auto-corrected, then verified
  consistent — see `note`).
- Blank `cost_mln_pkr`/`cost_pkr_per_kwh` for Hydel/Wind/Solar is correct, not
  missing — they have no fuel cost component; their charges sit in capacity
  payments, not FCA.

## Known schema break — needs handling before building any time series

**Pre-2023 reports have one `Coal` line. From 2023 on it splits into
`Coal - Local` and `Coal - Imported`.** If you concatenate as-is, coal looks
like it collapses. Merge them (sum GWh, weighted-average the rate) before
computing a continuous coal series.

## Caveats that apply to every row

1. **Ex-WAPDA only — K-Electric excluded.** This is not national generation.
2. **CPPA-G purchased energy, not total generation.** Excludes KE's own
   fleet, captive/self-generation, and generally net metering.
3. **Solar = grid-connected utility-scale only.** Pakistan's rooftop/net-metered
   fleet isn't in here — don't read the ~1% solar share as solar's real share
   of the country's electricity.
4. **As filed by CPPA-G, not as determined by NEPRA.** The Authority routinely
   disallows or adjusts amounts, so the eventual notified FCA differs from
   what's in these rows.

## How rows were validated

Every kept row satisfies:
- `sum(fuel GWh)` ≈ `Energy Generated`
- `sum(share_pct)` ≈ 100%
- `cost_mln_pkr / gwh` ≈ `cost_pkr_per_kwh`

The 46 dropped months failed one of these — mostly OCR losing the Hydel row
(it's first in the table and gets fused with the header) or a decimal point
sliding on a large cost figure. Not fabricated gaps — real determinations
exist for those months, just not reliably machine-readable yet.

## Open item

If we want the remaining 46 months, the fix is a text-pattern tweak in the
scraper, not a redo. I have the pipeline; ping me before touching it.
