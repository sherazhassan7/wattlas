# GridTwin — Data Sources Evaluated

This document records every external dataset evaluated for GridTwin, including those that were
**not used**, with the reason why. This ensures reproducibility and prevents re-evaluating the
same sources in the future.

---

## Sources Used in the Pipeline

| Source | Files | Used for |
|--------|-------|----------|
| OSM Overpass export (Jun 2026) | `data/raw/export.geojson` | Primary transmission topology |
| OpenGridPK (May 2026) | `data/external/opengridpk/` | Substation centroids + plant/generation data |
| PTGM (Nisar et al., 2015) | `data/external/ptgm/` | City→substation demand allocation (43M people) |
| Bangladesh NTDC hourly load | `data/clean/bd_demand_weather_ml.csv` | Demand model training (temporal shape only) |
| **NPCC hourly system demand (permissioned, ISMO)** | `data/external/npcc/NPCC_Hourly_Data.xlsx` → `data/clean/npcc_hourly.csv` | **Primary Pakistani demand signal** — temperature-demand response (with REWDP weather), PK demand reference/cross-checks |
| NTDC PSS/E case (SP-2025-Normal) | `data/external/ntdc/SP-2025-Normal.raw` | Measured inter-provincial cut-set capacities (analysis/) |
| NTDC DISCO MTLF 2026-35 (permissioned, ISMO) | `data/external/ntdc/Consolidated_DISCO_MTLF_2026-35.xlsx` | Real DISCO-wise peak MW (FY24-25 base + 10-yr forecast) and per-grid-station max demand — replaces PTGM proxy at integration |
| NTDC network KMZ 12-09-2024 (permissioned, ISMO) | `data/external/ntdc/NTDC_as_on_12-09-2024.kmz` | Real coordinates: 100 existing 220/500kV grid stations, ~15,700 km line routes (tower-level), ongoing/future incl. 765kV |
| NTDC DISCO & NGC planning maps (permissioned, ISMO) | `data/external/disco_maps/` (13 PDFs) | Visual validation/citation only |
| NEPRA monthly FCA determinations (public) | `data/external/nepra_fca/` | Cross-check only: monthly ex-WAPDA fuel-mix GWh + fuel cost PKR/kWh (merit order) |

### NEPRA monthly FCA determinations — PUBLIC, cross-check only
- **Files:** `data/external/nepra_fca/` — `fca_clean.csv` (83 validated months, 2013–2026,
  per-fuel GWh / share / cost PKR mln / cost PKR-per-kWh, with per-row source PDF URL),
  `month_grades.csv` (all 129 scraped months with keep/drop reason), `DATA_NOTES.md`.
- **Provenance:** NEPRA's monthly Fuel Charges Adjustment determinations for the
  ex-WAPDA DISCOs, scraped from nepra.org.pk (public regulatory filings, Aug 2026).
  No permission constraints; safe to track and publish.
- **Used for:** cross-checks only — independent validation of monthly fuel-mix
  aggregates, wind seasonality, and a sourced fuel-cost merit order
  (`analysis/fca_validation.md`). **Not wired into the engine**: it is ex-WAPDA
  only (K-Electric excluded), CPPA-G *purchased* energy rather than total
  generation, and monthly against the engine's hourly national basis — using it
  as a model input would break that basis.
- **Known traps (see DATA_NOTES.md):** coal is a single line before 2023 and
  splits into "Coal - Local"/"Coal - Imported" from 2023 on (merge before any
  coal series); an undocumented "Mixed" fuel row appears in all 83 months
  (identify or explicitly exclude before totalling); coverage is uneven and
  non-random (2024 has 4 months, 2025 has 8; summer parses better than winter),
  so seasonal shape is usable but **no annual series or year-on-year trend
  claims** from this dataset. LABEL: measured — as filed by CPPA-G (NEPRA may
  adjust in the notified FCA).

### NTDC DISCO & NGC network planning maps — PERMISSIONED, visual reference only
- **Files:** `data/external/disco_maps/` — 13 single-page PDFs (NGC Existing 2025;
  PESCO/TESCO/HAZECO/IESCO/GEPCO/LESCO-A/LESCO-B/FESCO/MEPCO/HESCO/SEPCO/QESCO
  expansion plans to 2029/2031), NTDC G.M. Power System Planning, drawn Feb 2026.
- **Provenance:** obtained via ISMO, used with permission (Jul 2026).
- **Assessment (Jul 2026):** evaluated, used for **visual validation/citation only** —
  stylized geographic schematics with **no machine-readable coordinates or text**
  (labels are vector outlines; no GeoPDF georeferencing). Topology they show already
  exists electrically in the PSS/E case; coordinates come from the KMZ instead.
  Only unique content: DISCO-level planned 132kV expansion (2029/2031), not extracted.

### NPCC hourly system demand — PERMISSIONED
- **Files:** `data/external/npcc/NPCC_Hourly_Data.xlsx` (10 annual sheets) →
  `data/clean/npcc_hourly.csv` (87,672 hourly rows, FY2015-16 through FY2024-25,
  Jul 2015 – Jun 2025; 29 null Computed-Demand rows flagged, 6 reconstructed —
  see `data/scripts/parse_npcc.py`).
- **Provenance:** provided by Tauseef Ur Rehman, Deputy Director Planning, ISMO.
  Used with permission (Jul 2026).
- **Used for:** the primary Pakistani demand signal. Powers the measured
  temperature-demand relationship (merged with REWDP 6-city demand-weighted
  temperature → `data/clean/npcc_rewdp_merged.csv`, 12,433 overlap rows:
  377 MW/°C, R²=0.71 bin means — `src/regional_balance.py` TEMP_SENSITIVITY)
  and PK demand cross-checks. LABEL: measured — NPCC Computed Demand.

### NTDC PSS/E power-flow case — PERMISSIONED, not redistributable
- **File:** `data/external/ntdc/SP-2025-Normal.raw` — "KE LTP-PEAK LOAD SUMMER 2025
  WITH-NTDC INTEGRATED", PSS/E v35.4
- **Provenance:** Real NTDC operational planning case, obtained via ISMO contact,
  used with permission (Jul 2026). Treat as confidential: do not publish the raw
  file or bus-level detail outside the research outputs; aggregated corridor
  numbers are what we cite.
- **Contents:** 5,251 buses, 3,040 AC branches (~2,891 with RATE1 thermal ratings),
  524 generators, 12 areas (9 DISCOs + NTDC + K-Electric), Matiari–Lahore HVDC
  (2×1,600 MW). No coordinates; real bus names.
- **Used for:** inter-provincial transmission cut-set capacities
  (`analysis/psse_corridor_cutsets.py`, `analysis/psse_cutset_notes.md`).
  LABEL: measured thermal ratings from NTDC case; cut-set sums are thermal upper
  bounds on transfer, not operational (N-1/stability) limits.

---

## Sources Evaluated — Not Used for Topology

### World Bank 2017 OSM Extract
- **Files:** `data/raw/pakistantransmissionnetwork.geojson`, `data/raw/pointfiletransmissionnetwork.geojson`
- **Vintage:** 2017
- **Result:** 242 connected components, 12.3% km in largest component — worse than our 2026 OSM export
- **Reason not used:** Older OSM extract (shares 385/570 IDs with our data); same fragmentation problem
  but with a 9-year-old snapshot. Only 21 actual substations in the point file.

### mapyourgrid.org / Awesome-Electrical-Grid-Mapping list
- **Assessed:** Jun 2026
- **Result:** No machine-readable Pakistan transmission geodata; PDF reports only
- **Reason not used:** No usable data format found for Pakistan.

---

## Sources Evaluated — Not Used for Demand Model

### LUMS PRECON Dataset
- **Location in repo:** `PRECON/` (42 CSV files, ~1 GB)
- **What it is:** Smart meter electricity consumption data from 42 individual Pakistani households
  in Lahore. Appliance-level sub-metering (AC, UPS, kitchen, refrigerator, etc.).
- **Resolution:** 1-minute intervals
- **Time range:** June 2018 – May 2019 (~1 year)
- **Geography:** Lahore only (all 42 houses confirmed via metadata)
- **Scale:** kW (household level, ~0.5–3 kW per house)
- **Citation:** LUMS Energy Institute, lei.lums.edu.pk/publications_datasets.html
- **License:** No explicit license file present; standard academic citation required.
  Check lei.lums.edu.pk for terms before commercial use.
- **Reason not used:** Wrong scale for GridTwin. Pakistan's national grid peak is ~30,000 MW.
  These 42 houses collectively draw ~50–150 kW. Cannot aggregate to grid-level demand.
  No mechanism to upscale 42 smart meters to national peak with any defensible method.

### LUMS REWDP Dataset (Residential Energy and Weather Data for Pakistan)
- **Location in repo:** `rewdp_dataset/` (59 CSV files across 6 city folders, ~530 MB)
- **What it is:** Extended multi-city version of PRECON. 10 houses per city across 6 cities
  (Lahore, Multan, Peshawar, Karachi, Islamabad, Skardu). Paired with city-level weather data.
  `metadata_ultimate.xlsx` (65 rows) contains household survey (building type, appliances, etc.).
- **Resolution:** 1-minute intervals
- **Time range:** July/November 2023 – October 2024 (~1 year)
- **Geography:** 6 Pakistani cities (Lahore, Multan, Peshawar, Karachi, Islamabad, Skardu)
- **Scale:** kW (household level)
- **Citation:** LUMS Energy Institute, lei.lums.edu.pk/publications_datasets.html
- **License:** No explicit license file; check lei.lums.edu.pk before commercial use.
- **Reason not used:** Same scale problem as PRECON. 10 houses per city ≠ city-level demand.
  Not statistically representative. Cannot use to replace Bangladesh proxy.

### LUMS REWDP Weather Dataset (USED — load-bearing)
- **Location in repo:** `rewdp_dataset/weather_dataset/` (6 CSV files, ~5.5 MB total)
- **What it is:** Hourly weather for 6 Pakistani cities (Islamabad, Karachi, Lahore, Multan,
  Peshawar, Skardu). Columns: Temperature, Humidity, Dew, Precipitation, Wind Speed,
  Wind Direction, Pressure, Solar Radiation, Solar Energy, UV Index.
- **Resolution:** Hourly
- **Time range:** July 2023 – November 2024 (~17 months)
- **Status:** LOAD-BEARING since Step 15b. The 6-city temperatures, weighted by
  provincial demand share, form the temperature axis of the measured PK
  temperature-demand relationship (merged with NPCC hourly demand →
  `data/clean/npcc_rewdp_merged.csv`; 377 MW/°C, R²=0.71 bin means, used by the
  engine's temperature driver). Still too short to train a demand model from
  scratch — that limit stands.

### `metadata.csv .pdf` (in repo root)
- **What it is:** A PDF document (magic bytes `%PDF-1.3`). The double extension is a naming error.
- **Content:** Not fully parsed; likely a LUMS citation/metadata guide.
- **Status:** Not used; open in Preview to read.

---

## Reference Figures Extracted — Pakistani National Demand

Extracted from three PDFs in the project (read-only; not integrated into model yet):

| PDF | What it contains |
|-----|-----------------|
| `Pakistan_Electricity_Review_2025` | Actual FY24 figures: peak 30.15 GW, generation 137 TWh, sold 110 TWh |
| `IGCEP_2024-34` | 10-year demand forecasts (Low/Medium/High scenarios), sectoral GWh breakdown |
| `TSEP_2024-34` | Spatial demand modeling, DISCO-wise load flow cases, winter peak spot values |

**Clean extracted figures:** `data/clean/pk_demand_reference.csv` (49 rows, citable to page/table)

Key figures:
- **National peak (FY25):** 29,201 MW — *NPCC hourly, 20-Jun-2025 ~23:00 (evening peak)*; FY24 was 30,150 MW — *Pakistan Electricity Review 2025, p.36*
- **FY24 generation:** 137,000 GWh — *PER25, p.4*
- **FY24 electricity sold:** 110,000 GWh — *PER25, p.4*
- **FY24 T&D losses:** 18.3% actual vs 11.8% allowed — *PER25, p.19*
- **IGCEP Medium Scenario FY33-34:** 213,390 GWh / 42,708 MW — *IGCEP Table 4-7*
- **Sectoral split (FY22, NTDC only):** Domestic 49%, Industrial 26%, Agricultural 10%, Commercial 7%

---

## Gaps Remaining

1. **The LSTM demand-shape model is still Bangladesh-trained** — hourly Pakistani
   load now EXISTS in the repo (NPCC, 87,672 rows through Jun 2025) and already
   powers the temperature-demand relationship, but the LSTM forecaster has not
   yet been retrained on it. Until then its outputs remain a labeled
   temporal-shape approximation. NPCC coverage also ends Jun 2025 — no live feed.

2. **DISCO-level demand is peak-MW only, not hourly** — the permissioned DISCO
   MTLF 2026-35 provides DISCO-wise peak MW (integration in progress); hourly
   DISCO profiles are still unavailable. PTGM city population remains the
   spatial allocation proxy until the MTLF integration replaces it.

3. **No sub-annual seasonal breakdown in tabular form** — PER25 shows a monthly generation chart
   (Jul–Jun) but the chart values are only partially text-extractable. The summer/winter ratio
   (~1.6:1) is inferred from TSEP spot-year load summaries.
