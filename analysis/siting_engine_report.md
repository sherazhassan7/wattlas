# Siting engine — step 1 scoring

Cells: 8200 land cells at 0.1 deg (~10 km), clipped to pak_admin0.
Hard-excluded (WDPA IUCN I-IV + 500 m, WB VRE 2021): 350; 
soft penalty x0.7 (other WDPA incl. Not Reported): 441 (rationale: Cholistan PWR hosts Quaid-e-Azam Solar Park — blanket exclusion contradicts reality).
DEM present: False -> slope exclusion SKIPPED, flagged in metadata; slots in without code change.

## Weights and cost basis

- weights: {'firm': 0.4, 'resource': 0.25, 'grid': 0.2, 'cost': 0.15} (config dict at top of script)
- capex (estimated, IRENA Renewable Power Generation Costs in 2024, global
  weighted averages; IGCEP 2024-34 PDF is NOT in the repo so its candidate
  costs could not be extracted): solar PV 691 USD/kW; onshore wind 1,041
  USD/kW; utility BESS 192 USD/kWh -> 4 h battery 768k USD/MW; s+s = 1.459M USD/MW.
- bare solar cost_per_firm_mw is null with verdict "does not serve the evening
  peak" — never Infinity in JSON.

## Height inconsistency in the spec, resolved openly

The wind anchor (Jhimpir ~259 W/m2 ~ 30% CF) and the 200/100 W/m2 corridor
thresholds are 100 m quantities (Jhimpir pd100 = 254.6 measured in step 0),
so all wind scoring uses the 100 m layers; the 150 m pair is sampled into
secondary columns (pd150, ws150) in the parquet and used for nothing else.

## Saturation (derived construct — the engine stores no such figures)

The engine has no provincial solar-saturation table; headroom is derived from
it as max(0, average-scenario demand - availability) per province, transfer-free:
`{'Punjab': 0, 'Sindh': 0, 'KPK': 0, 'Balochistan': 0, 'ICT': 542, 'AJK/GB': 0}` MW -> exhausted: ['AJK/GB', 'Balochistan', 'KPK', 'Punjab', 'Sindh'].
Every province except ICT runs a midday surplus, so bare solar is capped at
x0.2 nationally outside ICT, with the constraint string naming the
province's surplus. Applied to BARE solar only: storage-coupled solar shifts
its midday energy into the evening window and does not add to the surplus.

## Term distributions (included cells)

| option | term | min | p25 | median | p75 | max |
|---|---|---|---|---|---|---|
| solar | firm_factor | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| solar | resource_score | 0.000 | 0.366 | 0.556 | 0.767 | 1.000 |
| solar | grid_score | 0.000 | 0.046 | 0.237 | 0.474 | 0.999 |
| solar | cost_score | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| solar | composite | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| wind | firm_factor | 0.003 | 0.047 | 0.171 | 0.564 | 1.000 |
| wind | resource_score | 0.000 | 0.085 | 0.180 | 0.315 | 1.000 |
| wind | grid_score | 0.000 | 0.046 | 0.237 | 0.474 | 0.999 |
| wind | cost_score | 0.000 | 0.037 | 0.156 | 0.537 | 1.000 |
| wind | composite | 0.000 | 0.064 | 0.146 | 0.242 | 0.927 |
| solar_plus_storage | firm_factor | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 |
| solar_plus_storage | resource_score | 0.000 | 0.366 | 0.556 | 0.767 | 1.000 |
| solar_plus_storage | grid_score | 0.000 | 0.046 | 0.237 | 0.474 | 0.999 |
| solar_plus_storage | cost_score | 0.476 | 0.476 | 0.476 | 0.476 | 0.476 |
| solar_plus_storage | composite | 0.000 | 0.323 | 0.474 | 0.536 | 0.733 |

## Winner map

![verdict map](siting_verdict_map.png)

Cell winners: solar_plus_storage: 6743, wind: 1028, none/excluded: 429.

## Top 10 — solar

| # | district (province) | near | score | firm | km to grid | substation | cost/firm MW | constraints |
|---|---|---|---|---|---|---|---|---|
| 1 | Islamabad (ICT) | Islamabad | 0.5805 | 0.0 | 1.9 | 220KV ISBD UNIVERSITY | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 2 | Islamabad (ICT) | Islamabad | 0.5544 | 0.0 | 7.8 | 220KV ISBD UNIVERSITY | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 3 | Islamabad (ICT) | Islamabad | 0.5373 | 0.0 | 9.5 | 500KV RAWAT | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 4 | Islamabad (ICT) | Islamabad | 0.5332 | 0.0 | 8.9 | 500KV RAWAT | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 5 | Islamabad (ICT) | Islamabad | 0.5315 | 0.0 | 12.6 | 220KV ISBD UNIVERSITY | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 6 | Islamabad (ICT) | Islamabad | 0.5294 | 0.0 | 10.1 | 220KV ISBD UNIVERSITY | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 7 | Islamabad (ICT) | Islamabad | 0.524 | 0.0 | 10.8 | 220KV ISBD UNIVERSITY | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 8 | Islamabad (ICT) | Islamabad | 0.5202 | 0.0 | 10.8 | 220KV ISPR | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 9 | Islamabad (ICT) | Islamabad | 0.4863 | 0.0 | 14.7 | 220KV ISBD UNIVERSITY | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 10 | Quetta (Balochistan) | Quetta | 0.1844 | 0.0 | 3.6 | 220KV QUETTA INDUSTRIAL | null (no firm) | Balochistan midday absorption exhausted (engine average-scenario surplus +1,227 MW): bare  |

## Top 10 — wind

| # | district (province) | near | score | firm | km to grid | substation | cost/firm MW | constraints |
|---|---|---|---|---|---|---|---|---|
| 1 | Shangla (KPK) | Muzaffarabad | 0.9271 | 1.0 | 18.9 | 220KV ALLAI KWAR | $1,041,000 |  |
| 2 | Shangla (KPK) | Muzaffarabad | 0.9111 | 1.0 | 23.3 | 220KV ALLAI KWAR | $1,041,000 |  |
| 3 | Kohistan Lower (KPK) | Muzaffarabad | 0.9076 | 1.0 | 24.2 | 220KV ALLAI KWAR | $1,041,000 |  |
| 4 | Shangla (KPK) | Muzaffarabad | 0.9042 | 1.0 | 25.2 | 220KV ALLAI KWAR | $1,041,000 |  |
| 5 | Kolai Palas Kohistan (KPK) | Muzaffarabad | 0.8994 | 1.0 | 24.1 | 220KV ALLAI KWAR | $1,041,000 |  |
| 6 | Kachhi (Balochistan) | Quetta | 0.8774 | 1.0 | 29.2 | 220KV QUETTA INDUSTRIAL | $1,041,000 |  |
| 7 | Shangla (KPK) | Abbottabad | 0.8736 | 1.0 | 33.8 | 220KV ALLAI KWAR | $1,041,000 |  |
| 8 | Kachhi (Balochistan) | Quetta | 0.8721 | 1.0 | 29.4 | 220KV QUETTA INDUSTRIAL | $1,041,000 |  |
| 9 | Kohistan Lower (KPK) | Muzaffarabad | 0.869 | 1.0 | 35.1 | 220KV ALLAI KWAR | $1,041,000 |  |
| 10 | Kachhi (Balochistan) | Quetta | 0.8671 | 1.0 | 35.6 | 220KV QUETTA INDUSTRIAL | $1,041,000 |  |

## Top 10 — solar_plus_storage

| # | district (province) | near | score | firm | km to grid | substation | cost/firm MW | constraints |
|---|---|---|---|---|---|---|---|---|
| 1 | Quetta (Balochistan) | Quetta | 0.7333 | 0.667 | 3.6 | 220KV QUETTA INDUSTRIAL | $2,188,500 |  |
| 2 | Khuzdar (Balochistan) | Sukkur | 0.7249 | 0.667 | 2.6 | 220KV KHUZDAR | $2,188,500 |  |
| 3 | Quetta (Balochistan) | Quetta | 0.7236 | 0.667 | 7.1 | 220KV QUETTA INDUSTRIAL | $2,188,500 |  |
| 4 | Loralai (Balochistan) | Quetta | 0.7197 | 0.667 | 5.0 | 220KV LORALAI | $2,188,500 |  |
| 5 | Loralai (Balochistan) | Quetta | 0.717 | 0.667 | 6.4 | 220KV LORALAI | $2,188,500 |  |
| 6 | Quetta (Balochistan) | Quetta | 0.7155 | 0.667 | 9.4 | 220KV QUETTA INDUSTRIAL | $2,188,500 |  |
| 7 | Khuzdar (Balochistan) | Sukkur | 0.7146 | 0.667 | 7.8 | 220KV KHUZDAR | $2,188,500 |  |
| 8 | Khuzdar (Balochistan) | Sukkur | 0.7083 | 0.667 | 9.9 | 220KV KHUZDAR | $2,188,500 |  |
| 9 | Loralai (Balochistan) | Quetta | 0.7033 | 0.667 | 11.7 | 220KV LORALAI | $2,188,500 |  |
| 10 | Loralai (Balochistan) | Quetta | 0.7024 | 0.667 | 9.8 | 220KV LORALAI | $2,188,500 |  |

## Sanity anchors

- **Jhimpir: FAIL as built (rank 39 of 7850 wind cells), and
  the cause is the missing DEM, not the corridor.** The best Jhimpir-area cell
  scores 0.797, but 22 of the national top-40 wind cells sit in
  steep-terrain districts (Kohistan, Shangla, Harnai, Kachhi...) where GWA gorge-
  ridge power densities exceed 1,000 W/m2 on slopes the >15-degree exclusion
  would remove. Until the Copernicus GLO-90 DEM arrives, the wind ranking is
  dominated by terrain no one can build on; the scoring was NOT tuned to force
  the anchor to pass. Jhimpir-corridor cells reach firm 0.95, regime 'corridor',
  10-25 km from 500 kV — they lead the buildable field.
- **Cholistan/Bahawalpur: PASS with nuance.** Best Cholistan-area s+s cell ranks
  110 of 7850 nationally (top 1.4%) — high, but outside the top-10,
  which is legitimately swept by Balochistan (Quetta/Khuzdar/Loralai: better
  PVOUT and closer 220/500 kV stations). Punjab headroom IS exhausted (engine
  average-scenario surplus +3,033 MW), the bare-solar cap x0.2 is active, and
  Punjab cells in the bare-solar top-10: 0 — bare solar correctly does not
  rank there.
- 744 cells (far-north GB, above the GWA grid's 36.93 N edge) have no wind
  data; their wind option scores 0 and they cannot win as wind.
