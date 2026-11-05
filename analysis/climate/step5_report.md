# Climate layer, step 5: climate risk in "Where to build"

## Built

**Flood penalty, never an exclusion.** Each 0.1-degree cell's flooded-area
share in the UNOSAT 2022 extent (the ORIGINAL full-resolution composite,
not the simplified map layer - simplification introduces
self-intersections that break the overlay; found and routed around) is
intersected in an equal-area CRS. The cell's soft-penalty multiplier
gains a factor (1 - 0.25 x share): a fully-flooded cell loses 25% of
its composite, a 20%-flooded cell 5%. The share is MEASURED (satellite);
the 0.25 weighting is ESTIMATED and stated. Cells with share >= 5% carry
the tag "flooded in 2022": **1,760 of 8,200 cells** (max share 1.00).

On the card: the context line gains "stood in the 2022 floods", and
"How this is scored" explains the penalty and the share whenever the
tag is on. The API cell payload carries `flood_2022` and
`flood_share_2022` per option and per cell.

**Heat penalty: SKIPPED, blocker named.** The task asks for a modest
penalty for solar and gas in the hottest projected cells. Cell-level
temperature projections are not in the repo and the CCKP API serves
national means only (step 2). Needed file if wanted: CCKP gridded CMIP6
anomaly GeoTIFF (climateknowledgeportal.worldbank.org -> Download Data
-> CMIP6 -> tasmax -> anomaly -> "Gridded" -> SSP2-4.5/SSP5-8.5,
2040-2059) or WorldClim CMIP6 downscaled tasmax at 2.5-10 arcmin;
either dropped in data/external/ extends the same penalty machinery.
Nothing was invented to fill the gap.

## Rerun + anchors

Engine rerun, `api/data/` refreshed (parquet + top10 + meta).

| anchor | result |
|---|---|
| Jhimpir/Gharo corridor in wind top-10 | holds (4 of 10 cells) |
| Bare solar led by Punjab | holds (10 of 10 top cells Punjab) |
| No scored cells beyond slope limits | holds (0 wind >15deg, 0 solar >5deg) |

**Winner changes: 0 of 8,200 cells** - by construction, because the
flood penalty multiplies every option in a cell equally, so it can
re-rank cells against each other but never flip the within-cell winner.
What did move: the wind top-10 dropped one corridor cell at (25.45,
68.25) with a 10% flood share in favour of a dry cell at (25.15, 67.95);
the solar+storage top-10 is unchanged (its leaders sit on dry Punjab
scrub). Verified live: the Shaheed Benazirabad cell (26.4, 67.9) returns
flood_2022 = true with share 0.89.

## Blockers

Heat-cell penalty skipped (file named above). Everything else done.
