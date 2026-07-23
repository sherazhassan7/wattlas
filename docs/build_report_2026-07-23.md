# Wattlas build report — 2026-07-23

Consolidated review of the last three passes:

| Pass | Commit | Scope |
|---|---|---|
| A | `0d50177` | Demand-view framing, quantified year slider, Grid demand-stations layer, clickable N-1 corridors |
| B | `614fb2e` | DISCO-resolution balance engine (additive to the province engine) + FY25 shortfall map mode |
| C | `dd022df` | Forecast view (held-out evaluation on screen) + temperature-driven shortfall interaction |

All three are committed and pushed to `origin/main`. Dev server is running
at http://localhost:3000/explore.

---

## 1. What was built

### Pass A

- **Demand view framing** — the map now opens fitted to Pakistan
  (`bounds` + padding 28, `minZoom` 4.55 so it cannot drift to
  continental scale, `maxBounds` pan cage). The outside-country mask
  dropped from opacity 0.92 to 0.55 and the choropleth from 0.82 to
  0.72, so district colour composes with the base geography instead of
  sitting on it. `web/components/explore/demand-map.tsx`. Working.
- **Quantified year slider** — left panel with a national trajectory
  chart (marker tracks the slider, points clickable), growth headline
  (+MW / +% vs FY2024-25), live top-5 districts, and a per-DISCO
  breakdown with bars. Per-DISCO 11-year series (`disco_mw`) added to
  `data/scripts/export_district_demand_series.py` →
  `web/public/data/district_demand.json`. Working.
- **Grid demand-stations layer** — 1,658 stations from the spatial
  demand layer as a toggleable circle layer ("Demand stations"), steel
  blue, sized by peak MW, zoom-gated (≥100 MW at national zoom — 30
  points; ≥40 MW from z5.8; all from z6.8). Hover: name, DISCO, kV,
  peak MW, plus "(modelled)" and "approximate location" flags.
  Exporter `data/scripts/export_stations_geojson.py` →
  `web/public/data/stations.geojson`; layers in `grid-map.tsx`, toggle
  in `console.tsx`. Working. *(Note: the prompt said 1,950 stations;
  1,658 is the count with nonzero demand — see §6.)*
- **Clickable N-1 corridors** — `analysis/export_corridor_n1.py` runs
  `corridor_n1_adequacy()` on the FY25 evening-peak baseline →
  `web/public/data/corridor_n1.json`. Corridor click opens the
  inspector with capacity, base flow, and the N-1 outcome
  (absorbed / CRITICAL with stranded MW by zone); critical corridors
  get a red halo drawn *under* the unchanged utilisation styling.
  Method text in the panel: zonal energy-balance adequacy under
  single-element loss, not stability or power flow. Working.

### Pass B

- **`src/disco_balance.py`** — DISCO-resolution FY25 evening-peak
  (23:00) balance, strictly additive: the province engine
  (`src/regional_balance.py`) is untouched and still produces its
  outputs unchanged. Outputs `data/interim/disco_balance_evening.csv`
  and `web/public/data/disco_balance.json`. Working, integrity gate
  PASS (§3).
- **FY25 shortfall map mode** — the Demand view gained a
  "Demand by year | FY25 shortfall" switch; shortfall mode colours every
  district by its DISCO's unserved MW with its own legend and a
  deficit-DISCO list. Working.

### Pass C

- **Forecast view** — third entry in the Grid | Demand | Forecast
  switcher (`web/components/explore/forecast-view.tsx`). Shows the
  trained quantile forecaster on its held-out test window (Sep–Nov
  2024, 2,184 hours): actual vs median forecast with the shaded 80%
  conformal band, month zoom buttons, top-50 spike hours marked on the
  chart, headline metric cards, compact feature importances, and
  explicit framing as a historical evaluation (series ends Jun-2025, no
  live feed). Data from `data/scripts/export_forecast_eval.py` →
  `web/public/data/forecast_eval.json` (predictions recomputed from the
  saved joblibs at export time). Working.
- **Temperature slider on the Demand map** — in shortfall mode,
  20–48 °C (0.5 °C steps), default 33 °C = the measured FY25 evening
  reference. Uses the served national response curve
  (`slider_sweep.json`, anchored 29,201 MW @33 °C). Districts recolour
  live; the panel shows national demand (with the widening band),
  national shortfall, and the DISCOs in deficit at the selected
  temperature. Past 33 °C the curve is the linear 377 MW/°C
  extrapolation — continuous, amber track segment + italic
  "extrapolated" tag, no warning banner. At 33 °C the view reproduces
  the committed `disco_balance` numbers exactly. Working.

---

## 2. The numbers

### DISCO balance @23:00, FY25 evening peak (pass B)

Demand **measured×derived** (MTLF peaks × basis scaling), avail
**modelled** (assigned plants × assumption availability factors),
unserved **derived** (province engine result, deficit-pro-rata):

| DISCO | Zone | Demand MW | Avail MW | Net MW | Unserved MW |
|---|---|---:|---:|---:|---:|
| LESCO | Punjab | 5,070 | 2,291 | −2,779 | 490 |
| MEPCO | Punjab | 4,593 | 4,307 | −286 | 50 |
| KE | Sindh | 3,733 | 4,932 | +1,199 | 0 |
| FESCO | Punjab | 3,262 | 2,910 | −352 | 62 |
| IESCO | ICT | 3,100 | 1,776 | −1,324 | 323 |
| GEPCO | Punjab | 2,812 | 460 | −2,352 | 415 |
| PESCO | KPK | 1,919 | 80 | −1,840 | 0 |
| HESCO | Sindh | 1,335 | 1,117 | −218 | 71 |
| SEPCO | Sindh | 1,187 | 385 | −803 | 261 |
| QESCO | Balochistan | 1,113 | 687 | −426 | 0 |
| TESCO | KPK | 556 | 134 | −423 | 0 |
| HAZECO | KPK | 519 | 3,486 | +2,967 | 0 |

National unserved **1,672.6 MW**. KE implied import **0 MW** vs the
1,100 MW cap (assumption) — does not bind. KPK DISCOs show zero
unserved because the zone exports; HAZECO's +2,967 net is Tarbela/Ghazi
Barotha sitting physically in Hazara districts (geographic assignment,
not ownership).

### Demand reconciliation & scaling decision (pass B) — **the key judgment call**

Raw MTLF DISCO 23:00 sum (incl. KE, measured): **27,126 MW**
(served-demand planning basis, FY2024-25). Engine anchor: **29,201 MW**
measured NPCC system peak (20-Jun-2025 23:00, generation-side). Every
DISCO scaled **up ×1.0765**. The +7.7% wedge is basis, not coincidence:
consistent with NTDC T&T losses (~2.8%) plus vintage and suppressed-load
differences. A single uniform factor is an **assumption** — no
per-DISCO simultaneity or loss-allocation data exists in the repo. The
per-DISCO hourly shapes contribute nothing at 23:00 itself
(`h23_norm = 1.0` by construction, since the national reference shape
peaks at 23:00); they matter at any other hour.

### Generation assignment (pass B) — **modelled**

231 plants, point-in-district → district's dominant DISCO. Assigned
avail @23:00 (MW): MEPCO 4,307 · KE 4,932 · HAZECO 3,486 · FESCO 2,910 ·
LESCO 2,291 · IESCO 1,776 · HESCO 1,117 · QESCO 687 · GEPCO 460 ·
SEPCO 385 · TESCO 134 · PESCO 80. **36 plants unassigned**
(4,966 MW avail) because their districts carry no DISCO mapping —
notably Hub Power 1,292 MW (Lasbela), Engro Thar 660 MW (Tharparkar),
and the AJK/GB hydros. They remain fully counted in the province path;
the DISCO table simply doesn't claim them. Flagged, not forced.

### 11-year district series (pre-pass, commit `f92b691`, feeds pass A UI)

National station-sum totals (measured station forecasts + derived
scalings + derived allocation of ~300 unplaceable new stations,
5,994 MW by FY2034-35): 43,168 MW (FY2024-25) → 53,744 MW (FY2034-35),
implied CAGR **2.22%** vs the MTLF's own DISCOs-Sum **2.41%** and
Country-Demand **2.47%** (both measured-from-source). The station sum
runs ~1.56× the coincident MTLF total in *every* year — the stable
ratio is the non-coincidence factor and is the sanity check.

### N-1 corridor results as surfaced (pass A) — **derived** on measured capacities

| Corridor | Capacity MW | Base flow MW | N-1 outcome |
|---|---:|---:|---|
| AJK/GB↔KPK | 3,228 | 85 | absorbed |
| AJK/GB↔Punjab | 7,221 | 1,594 | absorbed |
| Balochistan↔Punjab | 1,026 | 152 | absorbed |
| **Balochistan↔Sindh** | 5,530 | 903 | **CRITICAL — 29 MW strands (Punjab 23, Sindh 6)** |
| KPK↔Punjab | 10,865 | 2,685 | absorbed |
| Punjab↔Sindh | 7,263 | 108 | absorbed |
| Punjab↔Sindh HVDC | 3,200 | 47 | absorbed |

### Forecaster as shown (pass C) — **derived**, recomputed at export

Test window Sep–Nov 2024, 2,184 h: MAPE **2.85%**, RMSE **715 MW**,
band coverage **85.2%** vs 80% target (mean band 2,085 MW). Top-50
highest-demand hours (24,270–25,884 MW, all September): MAPE **1.31%**,
bias −105 MW, coverage 96%. These differ slightly from the
training-time eval (2.82% / 87.0% / 1.24%) — see §3. Importances
(permutation, stored eval): lag-24 49.5%, temperature 26.8%, lag-48
7.1%, 24-h rolling 5.5%, hour 3.2%, rest ≤2.8%.

---

## 3. Integrity gates

1. **DISCO→province aggregation (pass B): PASS.** Per zone, DISCO
   unserved sums equal the engine to 0.1 MW (Punjab 1,017.9 = 1,017.9;
   Sindh 331.6 = 331.6; ICT 323.1 = 323.1; KPK 0; Balochistan 0).
   National 1,672.6 vs engine 1,672.6, target ~1,673. *Caveat stated
   plainly: the sharing rule distributes the engine's province result,
   so aggregation agreement is by construction — the gate verifies the
   arithmetic and the national anchor, not an independent estimate.*
2. **KE import cap (pass B): does not bind** (implied import 0 MW vs
   1,100 cap). Checked and reported, would have been flagged not
   forced.
3. **Temperature slider ↔ base balance (pass C): PASS.** At 33 °C the
   map reproduces `disco_balance_evening.csv` exactly (multiplier = 1
   by construction; verified in code path).
4. **Forecaster metric recomputation (pass C): DRIFT, flagged.**
   Recomputed MAPE 2.85% / coverage 85.2% vs stored 2.82% / 87.0%. The
   feature table was evidently rebuilt after training. The view ships
   the recomputed numbers (they match the plotted series) and carries
   the note; nothing was forced to match the stored eval.
5. **11-year series vs MTLF national (commit `f92b691`): PASS with
   explanation.** CAGR 2.22% vs 2.41/2.47%; station-sum/consolidated
   ratio stable at ~1.56× across all 11 years. The residual gap is
   measured station rows growing slower than the consolidated row
   (which also bakes in coincidence-factor drift).
6. **Exporter self-checks:** N-1 export re-derives from the live
   engine (same numbers as the earlier analysis); the district exporter
   reports 0 unassigned station points.

Nothing failed silently; the only non-clean reconciliation is (4), and
it is surfaced in both the payload and the UI.

---

## 4. Assumptions made (what each rests on)

1. **Demand basis scaling ×1.0765, uniform across DISCOs** — rests on
   the NTDC 2.83% T&T loss figure explaining part of the wedge and on
   having no per-DISCO data to do better. Uniformity is the assumption;
   the factor itself is arithmetic between two measured numbers.
2. **Intra-province transfer unconstrained** — the model has no
   intra-province corridor data; unconstrained pooling is the honest
   default and is stated in the CSV header, the JSON label and the map
   panel. Province unserved is shared across *deficit* DISCOs pro-rata
   to residual deficit (surplus DISCOs strand nothing) — mirrors the
   engine's own proportional pool rule.
3. **KE import cap 1,100 MW** — public NTDC–KE interchange figure, not
   PSS/E-derived. Labelled assumption; currently non-binding so it
   affects nothing downstream.
4. **Plant→DISCO by district dominant-DISCO** — rests on the spatial
   demand layer's station→district majority. Physical location, not
   ownership/dispatch rights (HAZECO "owning" Tarbela is the visible
   consequence; stated in the report and file docs).
5. **IESCO→ICT zone** — IESCO's core is the engine's ICT box, but
   IESCO also serves Attock/Jhelum/Chakwal (Punjab). Approximation,
   documented in `DISCO_ZONE`.
6. **Uniform temperature response across DISCOs** (pass C) — the
   response curve is national; applying it uniformly and holding each
   DISCO's delivered capability at the base-case value is a first-order
   model. Supply-side heat derating is not modelled. Stated on the map
   panel.
7. **New-station allocation** (`f92b691`) — ~300 zero-base MTLF
   stations (6 GW by FY2034-35) allocated pro-rata within their DISCO's
   districts. Rests on the MTLF's own totals; the spatial placement is
   synthetic.
8. **KE synthetic allocation & class-modelled stations** (inherited) —
   census-share weights and kV-class medians; carried into every view
   that uses the spatial layer, flagged per-station in the data.
9. **Availability factors** — the engine's per-fuel AVAIL assumptions
   (solar 0 at 23:00 measured-consistent), reused unchanged for the
   DISCO supply side.

---

## 5. What's fragile (ranked)

1. **The ×1.0765 uniform demand uplift.** It moves every DISCO number
   in pass B; if losses/suppression differ materially by DISCO (they
   do in reality — PESCO/QESCO suppression evidence exists in the
   repo), individual DISCO unserved shifts, though the national total
   is anchored.
2. **District-dominant-DISCO mapping.** Single-DISCO-per-district is
   wrong at boundaries (and drives both the shortfall painting and the
   generation assignment). 36 plants / 4,966 MW avail fell out of the
   DISCO table entirely because of it.
3. **Temperature-shortfall model.** Demand-side only, capability held
   flat with heat, uniform regional response. Directionally right,
   quantitatively soft — treat the >40 °C numbers as illustrative.
4. **Forecaster metric drift.** Model artifacts and the feature table
   are out of sync (rebuilt table). Harmless now because it's flagged,
   but retraining or freezing the table version should happen before
   anyone quotes the numbers formally.
5. **IESCO/ICT and HAZECO/Tarbela zone quirks.** Both are visible in
   the balance table and will raise reviewer eyebrows before anything
   else does.
6. **11-year series derived scalings.** KE and class-modelled
   trajectories ride the consolidated rows; the new-station allocation
   is spatially synthetic. District-level growth is more robust than
   any single district's curve.
7. **N-1 display couplings.** The red halo and panel read from a
   static export of the *baseline* peak; scenario actions on the left
   rail do not re-run N-1 (the hover/utilisation layer does update).

---

## 6. What's not done

- **Stations layer shows 1,658, not the 1,950 quoted in the prompt.**
  The spatial CSV has 1,974 rows; 316 measured stations carry zero
  FY2024-25 demand (new/proposed) and have nothing honest to size a
  circle by, so they are excluded. Could be added as hollow markers if
  wanted.
- **N-1 does not recompute under scenario actions** (retire plant
  etc.) — the export is baseline-peak only. The live API would need a
  `corridor_n1` endpoint; not scoped, noted as fragility (7).
- **Shortfall mode paints whole districts by their DISCO's number** —
  a DISCO-resolution result on district geometry, stated in the legend
  and popup. Sub-DISCO (per-district) shortfall would require demand
  *and* capability at district level; not attempted.
- **No supply-side temperature derating** in the slider model
  (assumption 6) — scoped out as a modelling judgment, not attempted.
- **Forecast view spike highlight** is markers + headline, not a
  separate zoomed spike panel; judged sufficient against the prompt's
  "highlight performance at the top demand hours specifically".
- Everything else scoped in the three prompts is implemented.

---

## 7. How to review it

Open http://localhost:3000/explore (dev server is running).

1. **Grid view (default).** Zoom to national scale — steel-blue demand
   stations appear only as the largest points; zoom into Punjab and
   watch the long tail reveal at z5.8 / z6.8. Hover a few (name /
   DISCO / kV / MW; modelled + approximate flags). Toggle "Demand
   stations" off/on in the left-rail layer list.
2. **Click the Balochistan↔Sindh corridor** (the one with a faint red
   halo, south-west). The inspector shows capacity, base flow, and
   "CRITICAL — demand strands · 29 MW (Punjab 23, Sindh 6)". Click any
   other corridor for the absorbed variant. Note the method line
   (zonal adequacy, not power flow).
3. **Switch to Demand.** The map opens framed to Pakistan; try zooming
   out (it stops before continental scale). Scrub the year slider:
   trajectory marker, growth headline, top-5 list and DISCO bars all
   move; district colours darken on the fixed FY2034-35-anchored
   scale. Hover a district (MW at year, DISCO, growth); click one for
   the 11-year sparkline panel.
4. **Flip the left-panel switch to "FY25 shortfall".** Base state
   (33 °C) shows GEPCO 415 / LESCO 490 / IESCO 323 / SEPCO 261 …
   national 1,673 MW. Now drag the temperature slider up: districts
   redden, the deficit list grows, the national shortfall climbs;
   above 33 °C note the amber track segment and the italic
   "extrapolated · 377 MW/°C" tag with the widening band. Drag to
   20 °C — shortfalls vanish.
5. **Switch to Forecast.** Default Sep zoom: grey actual vs ember
   median with the shaded band; red dots are the top-50 demand hours.
   Check the four headline cards (1.31% spike MAPE highlighted), the
   month buttons, the importances, and the drift note at bottom-right.
6. **Data spot-checks (optional):** `data/interim/
   disco_balance_evening.csv` header note; `web/public/data/
   corridor_n1.json` label; `python src/disco_balance.py` re-runs the
   full report incl. the integrity gate.

---

*Server: running (localhost:3000, hot-reload). Commits `0d50177`,
`614fb2e`, `dd022df` pushed to origin/main. Pre-existing uncommitted
edits from earlier passes (e.g. `src/regional_balance.py`,
`analysis/corridor_stress.csv`, `SOURCES.md`) were left untouched — they
predate these three passes and were not part of this scope.*
