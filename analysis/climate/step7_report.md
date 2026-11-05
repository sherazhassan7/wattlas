# Climate layer, step 7 (part 2): worst-case year, risk map, preparation

## Feature 1: worst-case climate year button

One button stages the three climate scenarios as a single plan: hydro
at its June-2022 low, a 2050 SSP5-8.5 heatwave with a +3degC wave, and
2022-scale floods. The trap the spec named is real and measured: the
plain shortfall for the full stack reads 1,210 MW - BETTER than
today's 1,673 - because the floods disconnect 4,863 MW of demand that
then stops counting as unserved. The headline for any flood-containing
run is therefore DEMAND WITHOUT POWER = shortfall + flood-disconnected
demand, with the convention stated under the number.

Card (verified rendering): "In a worst-case climate year, about 6,073
MW of demand goes without power at the 11pm peak, compared with 1,673
MW today. Drought takes 2,322 MW of hydro, the heatwave adds 1,804 MW
of demand and removes 275 MW of generation, and the floods cut off
4,863 MW of demand." The components are each action's own INPUT
magnitudes (now carried in the API response); solved-output
attribution for stacks stays deliberately undefined. Emissions line
present with the all-plants-running wording.

## Feature 2: district climate risk map

DERIVED index, equal weights, components computed and shown separately
(none invented):
1. flood share of district area, 2022 (UNOSAT; MEASURED)
2. unserved MW at today's 11pm peak (the site's own province -> DISCO
   -> district allocation chain, replicated in the build script)
3. additional MW without power in the worst-case year (same convention
   as feature 1: flood-disconnected demand counted per district)
Scaling: each component / its own 95th percentile (capped at 1; rank
scaling would hand tied zeros a mid percentile). Rating high >= 0.55,
medium >= 0.30. No separate heat term - only national projections
exist, heat enters through component 3. Ratings: 5 high, 17 medium,
138 low.

Ten highest-risk districts (index | flood share | short today | worst-case adds):

| district | index | flood | short MW | adds MW |
|---|---|---|---|---|
| Gujranwala | 0.940 | 55.6% | 307.3 | 1,338.7 |
| Sukkur | 0.719 | 23.2% | 178.0 | 237.0 |
| Lahore | 0.702 | 7.2% | 444.9 | 312.1 |
| Sialkot | 0.671 | 61.9% | 34.2 | 257.0 |
| Hyderabad | 0.574 | 27.4% | 57.9 | 502.0 |
| Larkana | 0.505 | 96.2% | 16.7 | 119.5 |
| Shikarpur | 0.457 | 96.8% | 11.6 | 86.6 |
| Hafizabad | 0.446 | 69.7% | 26.8 | 53.7 |
| Rawalpindi | 0.446 | 1.4% | 282.2 | 89.4 |
| Multan | 0.441 | 8.9% | 35.3 | 353.4 |

STATED CAVEAT (in the data label and here): the VIIRS water class
includes monsoon-inundated rice paddies, so flood shares over-read in
the Punjab rice belt (Gujranwala, Sialkot, Hafizabad). Larkana and
Shikarpur's ~96% are the genuine 2022 Sindh inundation.

Map layer "Climate risk by district", off by default; the province
shading yields while it is on (both fills at once are unreadable), and
every point hover outranks the district card. Hover card verified:
"Bahawalpur: low risk. Already short at the 11pm peak (1 MW). A
worst-case year adds little here. 1% of the district was under water
in 2022."

Found and fixed en route: basemap labels had regressed to local
scripts (Cyrillic/Arabic) because the tile schema carries name:en
(colon form) where the CARTO style token says name_en; the label
expression now coalesces name_en, name:en, name:latin, name.

## Feature 3: what if we'd prepared

After a worst-case run the card offers a prepared rerun. Packages
(illustrative planning packages, labelled, sizes editable on screen):
- Modest: 2,000 MW 4 h batteries (Punjab) + 1,000 MW Jhimpir wind,
  ~$2.6B
- Ambitious: 2,500+2,500 MW batteries (Punjab/Sindh) + 3,000 MW wind,
  ~$7.0B
Costs from the siting engine's IRENA 2024 unit capex (wind $1.041M/MW,
4 h battery $0.768M/MW), estimated, grid connection excluded, said on
the card.

| run | without power | closes | emissions at peak |
|---|---|---|---|
| unprepared worst case | 6,073 MW | - | 10,539 t/h |
| + Modest | 4,863 MW | 1,210 MW (20%) | 9,839 t/h |
| + Ambitious | 4,863 MW | 1,210 MW (20%) | 7,642 t/h |

**The finding:** both packages close exactly the shortfall (1,210 MW)
and stop, because the remaining 4,863 MW is flood-disconnected demand
that no generation reconnects. The card says so: closing the rest
means flood-proofing the distribution network, not more megawatts. The
ambitious package's extra value lands in emissions (-2,897 t/h vs the
unprepared year) by displacing the dirtiest dispatch once the
shortfall is gone. Battery charge check runs against the drought-and-
heat-derated midday surplus (10,982 MW available vs 1,482 needed -
sufficient here); the card reports insufficiency whenever it occurs.

## Verification

All four Explore views + /ur mount clean in WebKit and Chromium;
stacked climate run verified end-to-end in both engines (changes list,
emissions line, headline); prepared comparison verified in browser
(side-by-side, closes line, flood-floor note, districts list); Ladakh
depiction untouched (empty diff vs main). Earlier features re-checked:
tools, flood layer toggle, plant CO2 factors, intensity chart.

## Blockers

None new. The district index inherits the step-3 and step-5 caveats
(VIIRS paddy over-read; September week absent from the extent).
