# Climate layer, step 1: emissions

## Phase 0 findings

1. **plants_master.csv fuel data**: all 231 plants carry a usable `fuel`
   (12 raw values incl. three dual-fuel combos), `fuel_category` (8
   classes) and `dual_fuel` (3 true). 58 plants lack `capacity_mw` and
   are outside the engine anyway (it drops no-capacity rows); 0 lack a
   fuel. MEASURED (OpenGridPK/OSM + NTDC).
2. **IGCEP 2024-34 is NOT in the repo** (only extracted demand numbers in
   `data/clean/pk_demand_reference.csv`), and IGCEP carries expansion
   candidates, not operating heat rates. The better source was already
   here: **NEPRA State of Industry Report 2025 (`docs/sir_2025.md`)
   publishes plant-level heat rates and efficiencies** for the GENCOs and
   essentially the whole thermal IPP fleet. Extracted below.
3. **NPCC hourly generation is technology-wise, not fuel-wise**: hydel
   (3 cols), nuclear, solar, wind, bagasse, and ONE lumped fossil block
   (`gencos_mw` + `ipps_fossil_mw`). The within-fossil fuel split is not
   in the hourly data; the NEPRA FCA monthly fuel-wise GWh
   (Coal-Local / Coal-Imported / Gas / RLNG / RFO / HSD) supplies it at
   monthly resolution. So the "most valuable input" exists in halves:
   hourly technology mix (measured) x monthly fuel mix (measured).
4. **The engine had no dispatch logic**: a single availability factor per
   fuel per scenario (`AVAIL`), no running order. Its own honesty label
   lists merit-order dispatch as a non-feature. Confirmed, now added for
   emissions only - the zonal balance itself is untouched.

## Built

### Emission factors (`src/emissions.py`, table in `data/clean/plant_efficiencies_sir2025.csv`)

factor = IPCC-2006 fuel CO2 content x 0.0036 / plant efficiency.

- **Plant efficiencies: SIR 2025 heat-rate tables, OCR-defended.** The
  extractor (`data/scripts/extract_sir_heat_rates.py`) keeps a row only
  when the printed heat rate and printed efficiency agree
  (eff ~= 3412/HR) within 2 pp, which catches OCR digit damage without
  hand-tuning: 52 SIR plants pass (most agree to 0.0-0.1 pp), 12 rows
  rejected, **43 fleet plants matched by an explicit hand-built name map**
  (several SIR unit blocks average into one fleet row, flagged
  `n_sir_rows`). ESTIMATED (NEPRA-measured, OCR-extracted, averaged
  where unit blocks share a fleet row).
- Unmatched thermal plants take tier defaults (ESTIMATED, stated in
  `ef_basis` per plant): local-lignite 32%, imported coal 39%, domestic
  gas 42%, RLNG CCGT 55%, RFO 40%, diesel 41%.
- IPCC 2006 Vol.2 Table 2.2 fuel contents (tCO2/TJ): lignite 101.0,
  other bituminous 94.6, natural gas 56.1, RFO 77.4, gas/diesel oil 74.1.
- Zero: hydro, nuclear, wind, solar, battery (no combustion).
  **Bagasse: zero**, because biogenic CO2 sits outside the IPCC fossil
  energy total (memo item); stated on the plant card rather than hidden.
- Dual-fuel (KAPCO, Jamshoro TPS): mean of RFO and gas carbon contents at
  the plant's SIR efficiency. ESTIMATED - the real mix moves monthly.

Capacity-weighted tier factors (tCO2/MWh): local coal 0.926, imported
coal 0.865, RFO 0.719, mixed oil/gas 0.664, diesel 0.649, domestic gas
0.475, RLNG 0.361. SIR coverage: 43 of 53 thermal fleet plants.

### Running order (merit dispatch, `dispatch_emissions`)

Must-run (hydro, nuclear, wind, solar, bagasse) at availability, then
local coal -> imported coal -> **domestic gas** -> RLNG -> RFO -> diesel,
best efficiency first within a tier, marginal plant part-loaded. Demand
at or above everything available (the 23:00 shortfall case) = every
plant runs; it is one rule, not two. Availability comes from the
engine's own `row_availability` (refactored out of
`compute_regional_balance`, engine results verified unchanged:
-1,672.6 -> -1,554.7 on the reference scenario).

**Flagged assumption**: domestic gas was not in the ordering supplied;
it is slotted before RLNG because regulated domestic wellhead prices sit
below imported LNG. One-line change if wanted. The domestic/RLNG split
per gas plant is itself an estimated list (several plants swing).

Consistency check: the dispatch's peak shortfall (1,672.5 MW) equals the
zonal engine's system balance (-1,672.6 MW) independently - the two
calculations see the same grid.

### Scenario results (API + card)

Every `/scenario` response now carries `emissions`: before/after/delta
tCO2 per hour at the scenario hour, grid intensity, and whether every
plant was already running. Stacked scenarios work unchanged (computed on
the stacked fleet). DERIVED, label included in the payload.

### Hourly grid intensity, FY2025 (`analysis/emissions_intensity.py`)

intensity(t) = fossil_mw(t) x EF_fossil(month) / total_gen_mw(t), with
EF_fossil(month) from the FCA fuel mix (4 clean FY25 months: 2024-08,
2025-04/05/06; other months take their mean, 0.597-0.637 tCO2/MWh of
fossil). DERIVED from measured generation; two stated limitations:
monthly fuel-mix coverage is 4/12 clean months, and within-day fuel
switching (evening RFO/diesel peakers) is invisible, which can only
raise the true late-evening figure.

**Result: 23:00 is NOT the dirtiest hour of FY2025 under this method.**
The dirtiest hour is 02:00 (0.296 tCO2/MWh), 23:00 ranks 8th of 24
(0.292), the cleanest is 13:00 (0.274) - and the whole curve is nearly
flat (+-4% around 0.285). Identical verdict under monthly-mix and
constant-mix treatments. Reported as it came out.

### UI

- Scenario card: "Emissions at the 11pm peak: X -> Y tonnes of CO2 per
  hour", green only when it falls, red when it rises; the no-change case
  says why in one clause (every fossil plant is already running, so the
  change moves load-shedding, not smoke).
- Plant info panel: "CO2 per unit: N tonnes per MWh" with a one-line
  source (SIR 2025 heat rate vs class estimate); zero-emitters say
  whether that is "no combustion" or "biogenic".
- Forecast view: 24-point intensity line (g/kWh), dirtiest and cleanest
  hours labelled, native tooltips, derivation + the flatness stated
  under the chart. Data ships static
  (`web/public/data/carbon_intensity_fy25.json`,
  `plant_emission_factors.json`) so the panel works offline like the map.

## Tests

| test | shortfall | emissions |
|---|---|---|
| Retire Sahiwal coal (1,320 MW), peak | 1,673 -> 2,597 MW | 10,663.0 -> 9,856.2 t/h (-806.8 = 924 derated MW x 0.873) |
| Add 500 MW wind Jhimpir, peak | 1,673 -> 1,555 MW | 10,663.0 -> 10,663.0 (+0.0; all plants already running) |
| Same wind, average hour | - | 3,366.4 -> 3,235.4 t/h (-131.0; merit order displaces RLNG margin) |
| Stacked wind + retire Sahiwal, peak | 1,673 -> 2,479 MW | -806.8 t/h |

The +0.0 at peak is the honest result: with a shortfall, clean additions
cut load-shedding, not emissions; retirements cut emissions by exactly
the retired plant's derated output x its factor.

## Blockers

None for this step. Noted for later steps: NPPMCL Balloki exists in the
fleet file with a null name (cannot carry its SIR efficiency, takes the
RLNG default); the 660 MW coal Jamshoro unit is absent from the fleet
file entirely.
