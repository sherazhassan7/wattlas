# Climate layer, step 3: floods

## Data (download succeeded)

UNOSAT satellite-detected water extents for the 2022 Pakistan floods,
via HDX. Two products pulled into `data/external/unosat_floods/`
(gitignored - 180 MB raw; only derived outputs are committed):
- `FL20220808PAK.gdb` (UNOSAT geodatabase: VIIRS national composites
  plus regional Sentinel-1/Sentinel-2/Landsat scenes)
- the standalone VIIRS Jul 1 - Aug 31 composite shapefile

**Layer used: the VIIRS 375 m national flood-water composite,
Jul 1 - Aug 31 2022 - 86,641 km2**, matching UNOSAT's own published
~85,000 km2. MEASURED (satellite classification, flood-water class
only). Two tested-and-rejected alternatives, for the record:
- union of the three VIIRS windows (through Sep 7): 215,488 km2, 2.5x
  UNOSAT's figure - the windows barely overlap because 375 m pixels
  flicker between composites, so a union accumulates noise. Rejected.
- the Sentinel-1 scenes: higher resolution but regional (Sindh,
  Balochistan) - unusable alone for national counts. Left for finer work.
The first September week is therefore NOT in the extent used; Sindh
peak-inundation counts are conservative by that much.

## The honesty problem with station coordinates, and what was done

1,424 of 1,658 demand stations carry `coord_tier: district_modelled` -
the point is placed in the district, not at the site. A point-in-water
test there would be fake precision. So the exposure splits:
- **located stations** (95 kmz_measured + 139 osm_estimated): true
  point-in-water. 19 stations, 627 MW. MEASURED location x MEASURED extent.
- **modelled stations**: expected value = station MW x the district's
  flooded-area share (equal-area intersection with the 160 COD
  districts). 4,253 MW expected. ESTIMATED, labelled on the card and in
  the engine warning.
- NTDC substations (surveyed coordinates): 16 of 128 in the water.

| province | located flooded | MW | expected (modelled) MW | total exposed MW |
|---|---|---|---|---|
| Punjab | 7 | 321.0 | 2,821.7 | 3,142.7 |
| Sindh | 5 | 151.5 | 1,281.8 | 1,433.3 |
| KPK | 2 | 45.5 | 127.7 | 173.2 |
| Balochistan | 4 | 92.8 | 21.0 | 113.8 |

Punjab leading Sindh in expected MW is a real feature of the method,
worth knowing: Sindh's districts flooded more deeply, but Punjab's
riverine districts hold far more connected MW, so share x MW is larger.
Per-station table: `data/clean/flood_2022_exposure.csv`.

## Built

- Map layer "2022 flood exposure", off by default: the simplified extent
  (2.9 MB, slivers under 2 km2 dropped) in the Analysis group with
  provenance in its tooltip.
- Scenario "Repeat the 2022 floods" (`FLOOD_2022`), stackable. It
  REMOVES the exposed demand province by province - stations under
  water cannot take power - and says so: the card's fourth assumption
  row states plainly that a falling shortfall here is damage, not
  relief (disconnected homes stop counting as unserved). Generation and
  transmission are left standing: 2022's dominant grid damage was
  distribution-side, and no per-plant flood assessment exists here to
  justify more.

## Tests

| run | shortfall | emissions |
|---|---|---|
| 2022 floods alone, peak | 1,673 -> -3,190 MW (surplus: 4,863 MW of demand disconnected) | 10,663 -> 8,396 t/h |
| floods + 3degC heatwave stacked | 1,673 -> -1,886 MW | - |

Card sentence: "repeated the 2022 floods: 35 grid stations at surveyed
locations go under water and an estimated 4,863 MW of demand loses
supply, mostly in Punjab and Sindh."

## Blockers

None. Caveats carried on the card and in this report: September week
excluded (named above), modelled-coordinate expectation labelled
estimated, and the engine's flood warning lists the measured/estimated
split on every run.
