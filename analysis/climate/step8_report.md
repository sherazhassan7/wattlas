# Climate layer, step 8: the worst-case year split into its two moments

## Why

Drought and heatwave are pre-monsoon June events; the 2022 floods came
after the monsoon had refilled the dams. The old single stack at the
June peak was a season that never happens, and it HID the flood impact:
total without power read 6,073 MW with or without floods, because
flooded demand merely moved from "shortfall" to "disconnected".

## The two moments (both solved, components sum exactly)

**June - drought + 2050 SSP5-8.5 heatwave at the 11pm peak (29,201 MW
measured):**

| component | MW |
|---|---|
| today's gap | 1,673 |
| drought takes hydro (June-2022 level) | +2,322 |
| heatwave raises demand (+4.8degC) | +1,804 |
| heat derates gas plants | +275 |
| **sum = solved total** | **6,073** |

**August - 2022 floods at the measured monsoon binding hour
(01-Aug-2024 00:00, 27,132 MW; hydro and wind availability measured at
that hour, 0.560 / 0.521):** the August grid holds a +1,078 MW surplus
before the floods; the floods cut off 2,797 MW of demand and leave no
residual shortfall. **August total without power = 2,797 MW**, all of
it disconnection. New engine scenario `august_peak`, MEASURED inputs
labelled in the scenario table.

Card verified rendering: "You ran a worst-case climate year. It hits
twice. In June, drought and heat leave 6,073 MW without power at the
11pm peak. In August, floods cut off 2,797 MW while the monsoon grid
otherwise holds." - with the June component table summing on screen and
the August block stating the flood-proofing point.

## Preparation, rerun on the June moment

| package | June gap closes | cost | batteries charge? |
|---|---|---|---|
| Modest (2,000 MW batteries + 1,000 MW wind) | 6,073 -> 3,837 MW (37%) | ~$2.6B | yes (10,868 MW surplus vs 1,482 needed) |
| Ambitious (5,000 MW batteries + 3,000 MW wind) | 6,073 -> 366 MW (94%) | ~$7.0B | yes (11,468 vs 1,852) |

The split restores the difference between the packages - the old
framing had both stuck at 20% because they could only touch the
shortfall slice of a flood-dominated total. August gets the one line it
deserves, on the card: generation cannot reconnect flooded areas; that
part needs flood-proofed grid stations.

## The flood extent, fixed

**Method used: UNOSAT's own numbers, twice over.**
1. The map/point extent is now the flood-PEAK union (VIIRS windows
   Aug 25-31 + Sep 1-7): 74,836 km2, matching UNOSAT's published
   ~75,000. The old Jul 1 - Aug 31 composite includes the rice
   transplanting season.
2. District shares now come from UNOSAT's own district-level "maximum
   flood water extent" table (the population-exposure XLSX shipped in
   FL20220808PAK), max of the two windows over district area - their
   cloud-masked analysis, not any overlay of mine. All 158 district
   rows matched the COD districts (the 7 unmatched names are province
   aggregate rows).

No low-confidence flags needed: the correction resolves the paddy
problem rather than papering over it.

| district | old overlay share | UNOSAT share |
|---|---|---|
| Gujranwala | 55.6% | **4.9%** |
| Sialkot | 61.9% | 12.4% |
| Hafizabad | 69.7% | 5.5% |
| Larkana | 96.2% | 95.5% (real) |
| Shikarpur | 96.8% | 90.9% (real) |

Downstream effects of the correction:
- Flood scenario exposure: 4,863 -> **2,797 MW**, and the geography
  flips to the truth: Sindh 1,876 (was 1,433), Punjab 670 (was 3,143 -
  paddy artifact), KPK 141, Balochistan 112. Stations at surveyed
  locations in the water: 27 (16 demand + 11 NTDC).
- Siting flood penalty rerun on the corrected extent: tagged cells
  1,760 -> 1,494; all anchors hold; zero winner changes and zero
  top-10 membership changes vs the previous run.

## District risk map, recomputed

Components: UNOSAT flood share + short-today + added-without-power
across BOTH moments (June adds unserved, August adds disconnection).
Ratings: 5 high, 13 medium, 142 low. New top 10:

| district | index | flood | short MW | worst-year adds MW |
|---|---|---|---|---|
| Sukkur | 0.810 | 28.8% | 178.0 | 1,362.1 |
| Gujranwala | 0.693 | 4.9% | 307.3 | 1,058.0 |
| Lahore | 0.678 | 2.2% | 444.9 | 1,450.2 |
| Rawalpindi | 0.672 | 0.9% | 282.2 | 606.4 |
| Hyderabad | 0.662 | 42.0% | 57.9 | 1,804.2 |
| Larkana | 0.539 | 95.5% | 16.7 | 306.6 |
| Shikarpur | 0.481 | 90.9% | 11.6 | 221.7 |
| Jacobabad | 0.445 | 95.5% | 9.1 | 167.4 |
| Jaffarabad | 0.415 | 94.6% | 0.0 | 142.4 |
| Naushahro Feroze | 0.412 | 71.3% | 6.2 | 118.7 |

Gujranwala drops from #1 to #2 and now ranks on its ELECTRICAL
exposure (big load, short today, big June amplification), not on
paddy water; the genuine 2022 flood districts rank on their real
inundation.

## Blockers

None. The manual trio stack remains possible through the individual
tools; its card keeps the honest without-power accounting.
