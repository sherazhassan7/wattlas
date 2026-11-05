# Climate layer, step 4: drought

## Finding the worst hydro year

NPCC hourly hydel exists for FY2024-FY2025 only, so the longer history
comes from the public series: NEPRA FCA monthly hydel GWh (MEASURED,
clean months only) over installed hydel capacity as of 30 June from the
NEPRA SIR 2025 capacity table (MEASURED; sub-totals internally
consistent: 9,389 WAPDA + 1,246/2,111 IPP = 10,635/11,500). June
capability factor = GWh / 720 h / installed:

| June | hydel GWh | installed MW | capability factor |
|---|---|---|---|
| 2021 | 4,222 | 9,915 | 0.591 |
| 2022 | 3,361 | 10,635 | **0.439** |
| 2023 | 4,133 | 10,635 | 0.540 |
| 2025 | 5,410 | 11,500 | 0.653 |

2024-06 failed the FCA consistency checks (absent from the clean set);
earlier Junes (2015-2018 in the clean series) have no in-repo installed
capacity to normalize against, and their raw GWh are all above 2022's
3,361 anyway. **June 2022 is the drought reference on both raw and
normalized measures** - the year IRSA declared severe shortages.
Cross-check: NPCC Jun-2025 hourly mean hydel 7,557 MW vs 7,514 MW
implied by FCA/720h - the two measured series agree to 0.6%.

Drought ratio vs FY2025 June: 0.439 / 0.653 = **0.672**. Full
derivation in `data/clean/drought_reference.json`.

## Built

Scenario "Drought year" (`DROUGHT`), stackable: every hydro plant's
capacity scales by 0.672, so the peak loses hydro at the peak
availability factor (0.55) and the average hour at its own. DERIVED
from the two measured series. Stated caveat, on the card and in the
engine warning: the cut is uniform across the day, while reservoir
operators would concentrate remaining water into the evening peak, so
the peak loss shown is toward the pessimistic end.

## Tests (peak)

| run | shortfall | note |
|---|---|---|
| drought alone | 1,673 -> 3,994 MW | dams produce 2,322 MW less at the peak |
| drought + 2050 SSP5-8.5 heatwave (+3degC wave) | 1,673 -> 6,073 MW | the compound year: 4,400 MW worse than either alone would suggest is survivable |

Card: "You ran a drought like 2022: dams produce 2,322 MW less at this
hour." with level, loss and the uniform-cut caveat in the assumptions.

## Blockers

None. Noted: no in-repo installed-capacity series before 2021, so the
2015-2018 Junes are reported raw and excluded from normalization rather
than normalized against a guessed capacity.
