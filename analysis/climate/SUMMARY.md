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
5. **1,494 of 8,200 siting cells stood in the 2022 flood-peak water**
   (UNOSAT, corrected extent - see finding 7), now a scored penalty -
   never an exclusion - with the tag on the card. Siting anchors hold;
   the wind top-10 swapped one flooded corridor cell for a dry
   neighbour. 27 grid stations at surveyed coordinates were in the
   water; the "repeat 2022 floods" scenario disconnects ~2,797 MW of
   demand, mostly Sindh, and its card says plainly that a falling
   shortfall there is damage, not relief.

6. **A worst-case climate year hits twice, and the two moments need
   different fixes.** June (drought + 2050 heatwave at the 11pm peak):
   6,073 MW without power, components summing exactly (1,673 today +
   2,322 drought + 1,804 heat demand + 275 gas derating). August
   (2022-level floods at the measured monsoon binding hour, dams
   refilled): the grid holds a +1,078 MW surplus and the whole harm is
   2,797 MW of DISCONNECTED demand. A $2.6B package (2,000 MW
   batteries + 1,000 MW corridor wind) closes 37% of the June gap; a
   $7.0B package closes 94% - but neither touches August, because
   generation cannot reconnect flooded stations. That part needs
   flood-proofed wires. (The first cut stacked all three in one June
   hour - a season that never happens - and both packages appeared
   stuck at 20%; the split exposed that artefact.)
7. **The flood numbers now come from UNOSAT's own tables, and the
   paddy artifact is gone.** The Jul-Aug composite reads monsoon rice
   paddies as flood water (it put Gujranwala at 56% flooded; UNOSAT's
   own district table says 4.9%). The extent is now the flood-peak
   union (74,836 km2, matching UNOSAT's ~75,000) and district shares
   are UNOSAT's own. Flood-scenario exposure drops 4,863 -> 2,797 MW
   and flips to the truth: Sindh 1,876, Punjab 670. The district risk
   map re-ranks accordingly: Sukkur leads; Gujranwala stays #2 but on
   its electrical exposure, not paddy water; the genuine 2022 flood
   districts (Larkana, Shikarpur, Jacobabad, Jaffarabad at 91-96%)
   rank on their real inundation. 5 high / 13 medium / 142 low.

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
- (Resolved in step 8) The flood extent is now the flood-peak union
  (Aug 25 - Sep 7, 74,836 km2) and district shares are UNOSAT's own
  table; the earlier Jul-Aug composite and the all-windows union are
  both documented as rejected, with reasons.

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

Then: Explore -> Grid view -> "Worst-case year" -> Run the worst-case
year -> read the two-moment card (June sums on screen; August states
the flood-proofing point), then "Run the prepared year" for the June
side-by-side; toggle the "Climate risk by district" and "2022
flood exposure" layers; click a coal plant (search "sahiwal coal") for
its CO2 factor; Forecast view for the intensity-by-hour chart; Where
to build -> click the Indus plain near Sehwan for the "stood in the
2022 floods" tag.
