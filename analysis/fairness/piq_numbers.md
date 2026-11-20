# Who sits in the dark: load-shedding fairness numbers

Generated 2026-11-20 by `analysis/fairness/build_piq_numbers.py` from one live engine run. Every number below is copied from that run's API response or from `data/clean/disco_losses_fy25.json` (NEPRA SIR 2025 transcription); nothing is computed by hand.

## The run

A June peak day (the measured FY25 evening-peak scenario, 29,201 MW) with a +3°C heatwave today (the engine's HEATWAVE action). Shortfall at the 11pm peak: 1,673 MW before the heatwave, 2,977 MW with it. The hourly simulation spreads the scenario's solved capability across the measured peak-day shape; hours per day = the average hours a customer in that DISCO goes without power.

## DISCO by DISCO

| DISCO | T&D loss % (FY25) | Recovery % (FY24) | AT&C % | Hours/day, equal | Hours/day, loss-based |
|---|---|---|---|---|---|
| QESCO | 38.44 | 31.79 | 80.43 | 0.43 | 3.79 |
| SEPCO | 39.18 | 65.41 | 60.22 | 0.43 | 2.45 |
| HESCO | 27.89 | 76.40 | 44.91 | 0.43 | 1.44 |
| PESCO | 37.15 | 91.91 | 42.23 | 0.43 | 1.26 |
| HAZECO | 37.15 | n/a* | 42.23 | 0.43 | 1.26 |
| LESCO | 13.70 | 96.11 | 17.06 | 0.43 | 0.00 |
| MEPCO | 13.81 | 97.20 | 16.22 | 0.43 | 0.00 |
| FESCO | 9.02 | 97.61 | 11.19 | 0.43 | 0.00 |
| IESCO | 8.61 | 97.03 | 11.32 | 0.43 | 0.00 |
| GEPCO | 10.60 | 96.21 | 13.99 | 0.43 | 0.00 |
| TESCO | 8.30 | 105.66 | 3.11 | 0.43 | 0.00 |
| KE | 14.74 | 91.54 | 21.95 | 0.43 | 0.00 |

\* HAZECO has no separate NEPRA determination; PESCO's loss rates are applied (estimated).

## The extremes under loss-based sharing

- Most hours: **QESCO** - 3.79 hours/day (AT&C 80.43%, 2,050 MWh/day unserved).
- Fewest hours: **KE** - 0.00 hours/day (AT&C 21.95%, 0 MWh/day unserved).

## Money

- Loss-based sharing avoids supplying Rs 300.0 million per day of electricity that would never be paid for; equal hours avoids Rs 129.6 million.
- Difference: **Rs 170.4 million per day** saved by loss-based sharing versus equal hours (estimated: unserved energy times each DISCO's AT&C share times the NEPRA average sale rate of Rs 42.59/kWh - derived estimate: NEPRA SIR 2025 billing tables, FY2024-25 amount billed over units billed, XWDISCOs + KE).

## Definitions and provenance

- AT&C = 1 - (1 - T&D loss) x recovery ratio: wire losses plus unpaid bills, the basis of loss-based load-shedding. MIXED YEARS, labelled: FY2024-25 T&D losses x FY2023-24 recovery ratios (NEPRA SIR 2024 figures, the latest published).
- System average AT&C: 23.27% (demand-weighted system average AT&C, weighted by each DISCO's share of the FY25 23:00 peak (derived)).
- Loss-based sharing: each hour's shortfall goes to DISCOs in proportion to their AT&C losses above the system average, capped at demand, spilling to the rest only when the high-loss group is fully shed.
- An improvement rule (cuts shrinking as a DISCO's losses fall) needs a week-by-week loss path this single-day simulation does not model; it is not computed here. Equal hours and loss-based are the two rules compared.

## Reproduce it

```
POST /scenario {"actions": [{"type": "HEATWAVE", "delta_c": 3, "year": "today"}], "scenario": "peak", "temperature_c": null}
```
against the Wattlas engine API (api/main.py) at the commit this file was generated on, then read the `load_shedding` block of the response.
