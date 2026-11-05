# Climate layer: summary

Branch `climate-layer`, six steps, one commit per step. Nothing merged
to main, nothing deployed. Step reports: `analysis/climate/stepN_report.md`.

## Headline findings

1. **23:00 is NOT the dirtiest hour of Pakistan's grid.** FY2025 carbon
   intensity runs nearly flat, 274-296 g CO2/kWh across the day; the
   dirtiest hour is 02:00 and the cleanest 13:00. Derived from measured
   hourly technology mix (NPCC) x monthly fuel mix (NEPRA FCA) x IPCC
   2006 factors at SIR-2025 plant efficiencies. The method cannot see
   fuel switching within an evening, which could only raise the
   late-evening figure - stated on the chart itself.
2. **At a peak with a shortfall, clean capacity cuts load-shedding, not
   emissions.** Every fossil plant is already running, so 500 MW of
   wind at Jhimpir moves the shortfall 1,673 -> 1,555 MW and emissions
   not at all (10,663 t/h), while retiring Sahiwal coal cuts 807 t/h
   and deepens the shortfall by 924 MW. The scenario card says this in
   one sentence whenever it happens.
3. **The compound year is the dangerous one.** A 2022-level drought
   alone: shortfall 1,673 -> 3,994 MW. A 2050 SSP5-8.5 heatwave with a
   +3degC wave alone: -> 3,751 MW. Stacked: -> 6,073 MW, with a heatwave
   quirk reported as it came out: peak emissions FALL slightly in a
   heatwave because the gas fleet derates - heat hurts people before it
   hurts the ledger.
4. **43 of 53 thermal fleet plants now carry NEPRA's own published
   efficiency**, OCR-defended by requiring each SIR heat-rate row to
   satisfy eff ~ 3412/HR within 2 pp (52 plants pass, most to 0.1 pp;
   12 rows rejected). Tier factors (tCO2/MWh): local coal 0.93,
   imported coal 0.87, RFO 0.72, diesel 0.65, domestic gas 0.47,
   RLNG 0.36.
5. **1,760 of 8,200 siting cells stood in the 2022 flood water**
   (UNOSAT), now a scored penalty - never an exclusion - with the tag
   on the card. Siting anchors hold; the wind top-10 swapped one
   10%-flooded corridor cell for a dry neighbour. 35 grid stations at
   surveyed coordinates were in the 2022 water; the "repeat 2022
   floods" scenario disconnects ~4,863 MW of demand, mostly Punjab and
   Sindh, and its card says plainly that a falling shortfall there is
   damage, not relief.

6. **The worst case is 6,073 MW without power - and megawatts alone
   cannot fix it.** The worst-case button (drought + 2050 SSP5-8.5
   heatwave + 2022 floods) counts honestly: shortfall plus
   flood-disconnected demand, because the plain shortfall reads 1,210
   MW - better than today - once floods cut 4,863 MW of homes off. A
   $2.6B preparation package (2,000 MW batteries + 1,000 MW corridor
   wind) closes the whole 1,210 MW shortfall; a $7.0B package closes
   not one MW more, because the rest is disconnection, which calls for
   flood-proofing the wires, not building generation. The bigger
   package shows up in emissions instead (7,642 vs 9,839 t CO2/h).
7. **District climate risk is concentrated and legible.** A derived
   equal-weight index (2022 flood share x short-today x worst-case
   amplification) rates 5 districts high and 17 medium of 160.
   Gujranwala leads: 56% of its area read as water in 2022 (partly
   monsoon paddies - stated), 307 MW short at today's peak, +1,339 MW
   without power in a worst-case year. New map layer, hover cards in
   plain words, province shading yields while it is on.

## Blockers and manual downloads (none invented around)

- **Provincial temperature projections**: the CCKP API serves national
  means only. If wanted: climateknowledgeportal.worldbank.org ->
  Pakistan -> Data Download -> CMIP6 tasmax seasonal anomaly,
  subnational CSV -> data/external/.
- **Cell-level heat penalty in Where to build (step 5): SKIPPED.**
  Needs a gridded projection raster: CCKP gridded CMIP6 tasmax anomaly
  GeoTIFF (2040-2059, both SSPs) or WorldClim CMIP6 downscaled tasmax
  -> data/external/. The penalty machinery is in place for floods and
  extends directly.
- 2024-06 FCA month failed consistency checks, so the drought table
  normalizes 2021/22/23/25 only; pre-2021 Junes lack an in-repo
  installed-capacity series and are reported raw, not normalized.
- NPPMCL Balloki sits in the fleet file with a null name (takes the
  RLNG tier default); the 660 MW coal Jamshoro unit is absent from the
  fleet file entirely.
- The flood extent is the UNOSAT Jul 1 - Aug 31 national composite;
  the first September week (Sindh peak) is not in it. The union of all
  VIIRS windows was tested and REJECTED (215,488 km2 of accumulated
  pixel flicker vs UNOSAT's published ~85,000 km2).

## Honesty notes

- Step 1's commit message claimed the scenario-card emissions line; a
  silent edit failure meant the line was actually absent until the
  step-6 commit fixed it (caught by the browser pass; the API block
  was always there). The step-1 report text was written before the
  failure was found.
- In STACKED runs the per-action sources appear as sentences plus
  engine warnings; the fully-sourced assumption rows render on
  single-action runs. Known simplification.
- Domestic gas sits before RLNG in the merit order (regulated price
  below imported LNG) - an assumption the user's ordering did not
  specify, flagged in step 1.

## Verification (step 6)

11/11 backend tests pass (legacy single action unchanged at -1,554.7;
five-action legacy stack; climate mega-stack; validation rejections;
drought-on-average raises emissions +1,226 t/h as fossil replaces
hydro; /plants EF on all 173; site-score flood fields). All four
Explore views and the /ur route mount clean in WebKit and Chromium;
Ladakh depiction untouched on the branch (empty diff vs main); Bijli
Baba banner present; stacked scenarios, search, click targets all
working; plant panels show sourced CO2 factors; the intensity chart
renders on the Forecast view with its derivation note.

## Part 2 verification

Worst-case trio, both preparation packages, the district index build,
and the full browser suite all verified; step7_report.md carries the
tables. Basemap labels fixed en route (tile schema name:en vs style
token name_en).

## How to review locally

    git fetch && git checkout climate-layer
    ./run-backend.sh                  # engine API on :8000
    cd web && npm run dev             # site on :3000

Then: Explore -> Grid view -> "Worst-case year" -> add to plan -> Run
-> read the without-power headline, then "Run the prepared year" for
the side-by-side; toggle the "Climate risk by district" and "2022
flood exposure" layers; click a coal plant (search "sahiwal coal") for
its CO2 factor; Forecast view for the intensity-by-hour chart; Where
to build -> click the Indus plain near Sehwan for the "stood in the
2022 floods" tag.
