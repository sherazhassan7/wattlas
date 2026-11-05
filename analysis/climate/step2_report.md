# Climate layer, step 2: heatwaves

## Built

**HEATWAVE scenario action** (engine, API, card), stackable with every
other action. Fields: `delta_c` (the heatwave, 0-5degC), `year`
(today / 2035 / 2050), `pathway` (ssp245 / ssp585). Total temperature
rise = projected baseline warming for the year and pathway + the
heatwave on top.

### Demand side (existing, reused)
+377.3 MW per degC past the 33degC summer-peak reference - the repo's own
measured fit (NPCC demand x REWDP 6-city demand-weighted temperature,
R2 0.71 on bin means). DERIVED. The night_peak scenario has no fitted
slope (the regression is summer-heavy), so a heatwave there derates
supply only and a warning says so.

### Supply side (new, literature coefficients - all ESTIMATED, cited in code)
- Gas turbines / CCGTs: -0.6% capacity per degC (De Sa & Al Zubaidy 2011,
  Applied Thermal Engineering 31: ~0.55%/degC on a Gulf-conditions GT;
  GE application data 0.5-0.9%/degC). Applied to fuel in {gas, oil;gas,
  gas;oil}: 16,303 MW of fleet.
- Solar PV: -0.4% per degC (crystalline-Si power temperature coefficient,
  datasheet consensus -0.35 to -0.45). Applied only to heat ABOVE the
  reference, because GSA PVOUT already prices normal summer temperatures
  into the siting layer. Zero effect at the 23:00 peak (solar is 0 there).
- Transmission ampacity: -1.0% per degC (Bartos et al. 2016, Environ.
  Res. Lett. 11: ~2-6% summer capacity loss for ~2-5degC). The zonal
  balance carries no line limits, so this derates the CORRIDOR display
  (capacities scaled, utilization recomputed, `heat_derated` field) and
  is labelled as such, not silently folded into the balance.

### Temperature projections (FORECAST, fetched successfully)
World Bank CCKP API (cckpapi.worldbank.org), CMIP6 x0.25 multi-model
median, Pakistan national, JJA mean of daily-max temperature. Anomalies
vs the CMIP6 historical 1995-2014 climatology (34.49degC), so model bias
cancels:

| pathway | 2030s (2020-39) | 2050s (2040-59) |
|---|---|---|
| SSP2-4.5 | +0.61degC | +1.30degC |
| SSP5-8.5 | +0.76degC | +1.78degC |

Stored with full provenance in `data/clean/climate_tasmax_projections.json`.
**Provincial series: NOT available through the API** (empty response for
subnational ids). If province-level projections are wanted, download
manually from climateknowledgeportal.worldbank.org/country/pakistan:
"Data Download -> CMIP6 -> tasmax -> seasonal -> anomaly, subnational
units" and drop the CSV in `data/external/`; the engine only needs the
JJA anomaly per province to extend.

## Card

"You ran a 2050 SSP5-8.5 heatwave of +4.8degC." with the Assumptions
expander carrying the split (baseline warming + wave), the demand slope,
both derate coefficients and the line note - every number on screen has
its source there. The headline keeps the usual shortfall A -> B and the
emissions line sits beneath it.

## Tests (peak scenario)

| run | temperature | shortfall | emissions |
|---|---|---|---|
| +3degC today | +3.0 | 1,673 -> 2,977 MW | 10,663 -> 10,585 t/h (-78) |
| 2050 SSP5-8.5 +3degC wave | +4.78 | 1,673 -> 3,751 MW | -124 t/h |
| stacked: 2050 heatwave + 2,000 MW solar + 1,000 MW battery | +4.78 | 1,673 -> 2,751 MW | 10,663 -> 10,539 t/h |
| regression: legacy single wind action | - | -1,554.7 after (unchanged) | - |

Corridor check: AJK/GB<->KPK capacity 3,228 -> 3,131 MW under +3degC
(derated 0.03), utilization recomputed.

Worth noticing, reported as it came out: a heatwave slightly REDUCES
peak emissions (-78 t/h at +3degC) while the shortfall balloons - the
gas fleet physically cannot generate as much, so less fuel burns while
more load sheds. Heat hurts people before it hurts the ledger.

## Blockers

None blocking. Provincial projections unavailable via API (named above).
The +377 MW/degC slope is extrapolated beyond its 26-40degC fit band in a
2050 SSP5-8.5 +5degC wave (reference 33 + 6.8 > 38degC upper band edge);
the card's assumptions state the band.
