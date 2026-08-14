# Siting engine — step 1 scoring

Cells: 8200 land cells at 0.1 deg (~10 km), clipped to pak_admin0.
Hard-excluded (WDPA IUCN I-IV + 500 m, WB VRE 2021): 350; 
soft penalty x0.7 (other WDPA incl. Not Reported): 441 (rationale: Cholistan PWR hosts Quaid-e-Azam Solar Park — blanket exclusion contradicts reality).
DEM present -> slope exclusion ACTIVE (WB VRE 2021): solar/s+s cells excluded
>5 deg: 1508; wind cells excluded >15 deg: 300.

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

## Wind binding multiplier (step-2 correction: geographic)

The 2.0x evening multiplier was MEASURED only in the Sindh coastal corridor,
so it now applies only inside the box (24.0, 25.8, 66.8, 68.8) (latmin, latmax, lonmin,
lonmax; ~100 km of the Gharo-Jhimpir axis) AND pd100 >= 200 W/m2.
Everywhere else the multiplier is 1.0 regardless of pd — label: "no diurnal
evidence outside measured corridor". Binding CF capped at 0.75.
Out-of-corridor cells with pd100 >= 200 carry the constraint that the resource
is strong but its evening-peak coincidence is unverified.

## Saturation (step-2 correction: CDPR brief headroom)

Source: CDPR brief, "The Limits of Sunshine" — ~1,500 MW national remaining
bare-solar headroom, almost all Punjab. Corroborated in-repo by
outputs/brief/partB_solar_sweep.csv: Punjab's midday-surplus onset sits at
+1,500 MW added solar; Sindh, KPK, Balochistan and AJK/GB are already in
surplus at +0. Values used: {'Punjab': 1500, 'Sindh': 0, 'KPK': 0, 'Balochistan': 0, 'ICT': 0, 'AJK/GB': 0} MW.
**ICT nuance, reported not hidden:** the sweep's islanded-province logic would
grant ICT 1,750-2,000 MW, but ICT's daytime deficit is met by transfers in the
pooled system and the brief's national figure allocates the headroom to Punjab,
so ICT is set to 0 (this removes step 1's nine-ICT-cell artifact). Exhausted
provinces cap bare solar at x0.2 with the CDPR constraint string; bare
solar only — storage-coupled solar shifts its midday energy into the evening.

## Term distributions (included cells)

| option | term | min | p25 | median | p75 | max |
|---|---|---|---|---|---|---|
| solar | firm_factor | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| solar | resource_score | 0.050 | 0.280 | 0.471 | 0.751 | 1.000 |
| solar | grid_score | 0.000 | 0.076 | 0.275 | 0.505 | 0.999 |
| solar | cost_score | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| solar | composite | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| wind | firm_factor | 0.006 | 0.093 | 0.171 | 0.290 | 0.750 |
| wind | resource_score | 0.050 | 0.131 | 0.222 | 0.351 | 1.000 |
| wind | grid_score | 0.000 | 0.059 | 0.247 | 0.484 | 0.999 |
| wind | cost_score | 0.000 | 0.105 | 0.212 | 0.371 | 1.000 |
| wind | composite | 0.000 | 0.110 | 0.158 | 0.228 | 0.757 |
| solar_plus_storage | firm_factor | 0.667 | 0.667 | 0.667 | 0.667 | 0.667 |
| solar_plus_storage | resource_score | 0.050 | 0.280 | 0.471 | 0.751 | 1.000 |
| solar_plus_storage | grid_score | 0.000 | 0.076 | 0.275 | 0.505 | 0.999 |
| solar_plus_storage | cost_score | 0.634 | 0.634 | 0.634 | 0.634 | 0.634 |
| solar_plus_storage | composite | 0.075 | 0.355 | 0.462 | 0.526 | 0.761 |

## Winner map

![verdict map](siting_verdict_map.png)

Cell winners: solar_plus_storage: 6269, none/excluded: 1091, wind: 840.

Resource-floor fix (0.05 + 0.95 x normalized): **108 cells changed
winner** versus the previously shipped payload — cells at the clipped
national resource minimum were being zeroed outright by the weighted
product and handed to whichever option had any nonzero score.

## Top 10 — solar

| # | district (province) | near | score | firm | km to grid | substation | cost/firm MW | constraints |
|---|---|---|---|---|---|---|---|---|
| 1 | Rajanpur (Punjab) | Sukkur | 0.6141 | 0.0 | 4.5 | 220KV GENCO-II GUDDU | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 2 | Rahim Yar Khan (Punjab) | Bahawalpur | 0.6049 | 0.0 | 1.5 | 500KV RAHIM YAR KHAN | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 3 | Rajanpur (Punjab) | Sukkur | 0.5745 | 0.0 | 13.8 | 500KV GUDDU/TPS GUDDU | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 4 | Rahim Yar Khan (Punjab) | Bahawalpur | 0.5684 | 0.0 | 8.3 | 500KV RAHIM YAR KHAN | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 5 | Rajanpur (Punjab) | Sukkur | 0.5661 | 0.0 | 14.3 | 500KV GUDDU/TPS GUDDU | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 6 | Rajanpur (Punjab) | Sukkur | 0.5622 | 0.0 | 14.7 | 500KV GUDDU NEW | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 7 | Rahim Yar Khan (Punjab) | Bahawalpur | 0.56 | 0.0 | 11.2 | 500KV RAHIM YAR KHAN | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 8 | Bahawalpur (Punjab) | Bahawalpur | 0.5584 | 0.0 | 5.8 | 220kV Lalsuhanra | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 9 | Rahim Yar Khan (Punjab) | Sukkur | 0.5565 | 0.0 | 16.5 | 500KV GUDDU NEW | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |
| 10 | Rahim Yar Khan (Punjab) | Bahawalpur | 0.5556 | 0.0 | 11.2 | 500KV RAHIM YAR KHAN | null (no firm) | does not serve the evening peak (firm 0.0, measured FY25 top-10 hours) |

## Top 10 — wind

| # | district (province) | near | score | firm | km to grid | substation | cost/firm MW | constraints |
|---|---|---|---|---|---|---|---|---|
| 1 | Thatta (Sindh) | Jhimpir | 0.7573 | 0.75 | 4.4 | 220KV JHAMPIR-I | $1,388,000 |  |
| 2 | Jamshoro (Sindh) | Jhimpir | 0.7568 | 0.75 | 12.6 | 220KV JHAMPIR-I | $1,388,000 |  |
| 3 | Thatta (Sindh) | Jhimpir | 0.7552 | 0.75 | 1.5 | 220KV JHAMPIR-II | $1,388,000 |  |
| 4 | Jamshoro (Sindh) | Jhimpir | 0.7477 | 0.75 | 15.3 | 220KV JHAMPIR-I | $1,388,000 |  |
| 5 | Jamshoro (Sindh) | Hyderabad | 0.7453 | 0.75 | 3.2 | 500KV JAMSHORO/TPS JAMSHORO | $1,388,000 |  |
| 6 | Jamshoro (Sindh) | Hyderabad | 0.7421 | 0.75 | 8.2 | 500KV JAMSHORO | $1,388,000 |  |
| 7 | Thatta (Sindh) | Jhimpir | 0.7407 | 0.75 | 11.6 | 220KV JHAMPIR-II | $1,388,000 |  |
| 8 | Jamshoro (Sindh) | Hyderabad | 0.7393 | 0.75 | 43.9 | 500KV JAMSHORO | $1,388,000 |  |
| 9 | Thatta (Sindh) | Jhimpir | 0.7381 | 0.75 | 27.5 | 220KV JHAMPIR-I | $1,388,000 |  |
| 10 | Thatta (Sindh) | Jhimpir | 0.738 | 0.75 | 17.2 | 220KV JHAMPIR-I | $1,388,000 |  |

## Top 10 — solar_plus_storage

| # | district (province) | near | score | firm | km to grid | substation | cost/firm MW | constraints |
|---|---|---|---|---|---|---|---|---|
| 1 | Quetta (Balochistan) | Quetta | 0.7607 | 0.667 | 3.6 | 220KV QUETTA INDUSTRIAL | $2,188,500 |  |
| 2 | Quetta (Balochistan) | Quetta | 0.7507 | 0.667 | 7.1 | 220KV QUETTA INDUSTRIAL | $2,188,500 |  |
| 3 | Khuzdar (Balochistan) | Sukkur | 0.7487 | 0.667 | 2.6 | 220KV KHUZDAR | $2,188,500 |  |
| 4 | Loralai (Balochistan) | Quetta | 0.7438 | 0.667 | 5.0 | 220KV LORALAI | $2,188,500 |  |
| 5 | Quetta (Balochistan) | Quetta | 0.742 | 0.667 | 9.4 | 220KV QUETTA INDUSTRIAL | $2,188,500 |  |
| 6 | Loralai (Balochistan) | Quetta | 0.7414 | 0.667 | 6.4 | 220KV LORALAI | $2,188,500 |  |
| 7 | Khuzdar (Balochistan) | Sukkur | 0.7395 | 0.667 | 7.8 | 220KV KHUZDAR | $2,188,500 |  |
| 8 | Khuzdar (Balochistan) | Sukkur | 0.7329 | 0.667 | 9.9 | 220KV KHUZDAR | $2,188,500 |  |
| 9 | Quetta (Balochistan) | Quetta | 0.7281 | 0.667 | 15.4 | 220KV QUETTA INDUSTRIAL | $2,188,500 |  |
| 10 | Quetta (Balochistan) | Quetta | 0.7278 | 0.667 | 14.9 | 220KV QUETTA INDUSTRIAL | $2,188,500 |  |

## Sanity anchors (step 2)

- **Jhimpir in wind top-10: PASS** — best
  Jhimpir-area cell ranks 7 of 7560 wind cells (composite
  0.741). Steep-district (Shangla/Kohistan/Harnai/Kachhi...) cells in
  the wind top-10: 0.
- **Cholistan/Bahawalpur high for s+s: best cell ranks 192 of 6387
  (top 3.0%); Punjab cells in the s+s top-10: 0.**
- **Bare-solar top-10 led by Punjab: PASS** — 10 of 10 are Punjab
  (['Bahawalpur', 'Rahim Yar Khan', 'Rajanpur']); ICT cells: 0 (step 1's nine-ICT-cell artifact gone).
- 744 cells (far-north GB, above the GWA grid's 36.93 N edge) have no wind
  data; their wind option scores 0 and they cannot win as wind.
