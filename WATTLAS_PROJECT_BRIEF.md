# Wattlas — full project brief (current state)

*A model of Pakistan's electricity grid. This document describes where the project stands now — pages, maps, features, the modelling/ML, and the data. Paste it into a chat to bring an assistant up to speed.*

---

## 1. What Wattlas is

Wattlas is an interactive **digital twin of Pakistan's high-voltage electricity system**. It maps what's on the ground today (power plants, transmission lines, substations, demand), then lets you run **what-if scenarios** — add a solar/wind farm, add battery storage, close a plant, or raise demand — and see the effect on supply, demand, inter-provincial transfers, and where the grid falls short.

Core principle (enforced everywhere): **every number carries a data-integrity label** — `measured`, `modelled`, `derived`, `estimated`, or `assumption`. Nothing derived or synthetic is ever presented as measured. Permissioned NTDC/ISMO data is treated as confidential (only aggregated figures are shown).

- Product name: **Wattlas** (formerly "GridTwin"; the repo folder is still `gridtwin/`).
- Repo: `github.com/sherazhassan7/wattlas` (renamed from `gridtwin`).
- Team of 2: **Sami Shahid** (front-end, product, design) and **Sheraz Hassan** (back-end, data, modelling) — broad, overlapping roles.

---

## 2. Architecture & how to run

Three pieces:

| Piece | Location | Stack |
|---|---|---|
| **Website + console** (primary) | `web/` | Next.js 14 (App Router), TypeScript, Tailwind, MapLibre GL, framer-motion, lucide-react, next-themes |
| **Scenario API** (thin wrapper) | `api/main.py` | FastAPI — serialises the engine, no logic of its own |
| **Engine, data pipeline, ML** | `src/`, `data/`, `analysis/`, `models/`, `outputs/` | Python (pandas, numpy, scipy, networkx, scikit-learn, PyTorch, geopandas) |

An older **Streamlit** prototype lives in `app/` (data sandbox, not the product).

Run (two servers):
```bash
# 1) website
cd web && npm install && npm run dev            # → http://localhost:3000
# 2) scenario backend (repo root)
python3 -m venv .venv && .venv/bin/pip install -r api/requirements.txt
.venv/bin/uvicorn api.main:app --port 8000      # → http://localhost:8000  (or ./run-backend.sh)
```
The map and most views work without the backend; only the **scenario tools** need it. `web/lib/api.ts` hard-codes `API_BASE=http://localhost:8000` — no deployment config yet; nothing is hosted. ⚠️ Only ever run **one** `npm run dev` (they share `web/.next`); reset with `pkill -f "next dev"; rm -rf web/.next`.

---

## 3. Website pages

| Route | What it is |
|---|---|
| `/` | Landing — hero, capabilities, live headline stats, how it works |
| `/explore` | **The console** — live maps, layer toggles, asset inspector, three map views, and the scenario tools |
| `/failures` | **"Why the grid fails"** — a six-chapter explainer (see §6) with interactive charts/maps; box-free, plain-language |
| `/facts` | **"Fun facts"** — a guessing game: drag-to-place a marker on a number line, lock in, reveal; six sourced numbers, running score |
| `/methodology` | Data sources, network topology, the demand model, how values are labelled |
| `/about` | Mission, principles, the two-person team (with photos) |
| `/contact` | Contact form (preview — not wired to email yet) |

Design system: **"Ember sunset"** — burnt coral/orange on a cool-slate canvas, light + dark (default dark). **Inter** everywhere, no monospace. Note the Tailwind token trap: `amber` is actually coral, and the `cat.*` tokens are a misnamed sunset spread — never infer colour from the token name.

---

## 4. The Explore console — three map views

Switchable via a Grid / Demand / Forecast toggle (also deep-linkable: `/explore?view=demand|forecast`).

### 4a. Grid view (network map) — `components/explore/grid-map.tsx`
MapLibre GL + free CARTO positron basemap (no API key; needs internet). Toggleable layers:
- **Power plants** — 231, coloured by fuel, sized by capacity (measured).
- **Supply vs demand by province** — 5 provinces shaded red (short) / green (spare) (modelled).
- **Congested power routes** — 7 inter-provincial corridors (see corridor stress, §6).
- Transmission by voltage: **500 kV NTDC** (73), **220 kV NTDC** (115), **132 kV** (1,388, OSM), **66 kV** (123, OSM), **planned/under-construction incl. 765 kV** (70, NTDC), **other OSM HV** (522), **unlabelled voltage** (1,891).
- **Substations** — 128 (NTDC, named).
- **Demand stations** — 1,658, sized by peak MW (MTLF spatial layer; measured + modelled).
- **Estimated local wiring** — 78,086 gridfinder MV segments — **visual only, never used in any calculation**.
- An **asset inspector** panel appears when you click a plant/line/station.

### 4b. Demand view (district choropleth) — `components/explore/demand-map.tsx`
A district-level demand heat-map over **160 adm2 districts** (`pk_districts_simplified.geojson` + `district_demand.json`), with the pk mask, provinces and corridor lines. Districts shaded by peak MW; DISCO balance overlaid (`disco_balance.json`).

### 4c. Forecast view — `components/explore/forecast-view.tsx` (two tabs)
1. **Peak-day simulator** (primary): take the measured FY25 national hourly demand shape and re-scale the evening by the temperature/month/day-type you choose (presets: typical summer evening 33 °C, heatwave 41 °C, extreme 47 °C). Shows the 24-hour demand curve with an uncertainty **band** and the resulting evening shortfall. Data: `day_sim.json` + `slider_sweep.json`.
2. **Model performance**: the demand forecaster's honest held-out evaluation (see §5b), forecast-vs-actual with the conformal band, headline accuracy, and feature importances. Data: `forecast_eval.json`.

### Scenario tools (all LIVE; call the FastAPI backend)
**Add a solar farm · Add a wind farm · Add battery storage · Close a power plant · Add electricity demand.** Each runs against a demand scenario (**summer evening peak / winter evening peak / annual average**) with an optional **temperature override** on peak & average. Returns before/after province tables, a plain-English narrative, warnings, and updated corridor stress + province shading. (An "add a power line" tool was removed — the engine has no AC power-flow, so it can't model new lines.)

Headline KPIs shown on the console: **48,316 MW** capacity mapped · **99.5 %** of the main grid captured · **3,887** connection points · **2.85 %** demand-forecast error (1.31 % on the 50 busiest hours).

---

## 5. Machine-learning / forecasting models

There are **three** modelling threads on the demand side. Important: the web app ships **precomputed JSON outputs** of these models (e.g. `forecast_eval.json`, `day_sim.json`, `slider_sweep.json`) — it does **not** run live model inference in the browser.

### 5a. Bangladesh demand forecaster (the original benchmark) — `src/demand_forecast.py`
A three-model benchmark trained on **Bangladesh** national hourly load (2015–2025, `bd_demand_weather_ml.csv`), time-ordered split, evaluated on a held-out test set:
- **Naive seasonal baseline** (same hour, previous week) — MAE 1,208 MW, MAPE 10.6 %.
- **Gradient boosting** (scikit-learn `HistGradientBoostingRegressor`, ≈ LightGBM/XGBoost) on lag + rolling + cyclical features (`demand_lag_{1,2,24,168}`, rolling mean/std, hour/month/day-of-week sin·cos) — MAE 342 MW, MAPE 2.9 %.
- **LSTM** (PyTorch): **1 layer, 64 hidden units, 168-hour (1-week) input window**, Adam (lr 1e-3), MSE loss, ReduceLROnPlateau + early stopping; sequence features are normalised demand + cyclical time features. **Winner** — MAE 231.5 MW, RMSE 329 MW, MAPE 2.13 %.
- Saved: `models/lstm_demand_model.pt`, `models/gbt_demand_model.pkl`; metrics in `outputs/forecast_metrics.json`.
- **Caveat (labelled):** trained on Bangladesh, so it transfers to Pakistan as a **temporal-shape approximation only** — daily/weekly patterns transfer, absolute MW do not. This is the *methodology benchmark*, **not** what powers the live Forecast view.

### 5b. Pakistani quantile demand forecaster (what the Forecast view shows) — the current forecaster
A **gradient-boosted decision-tree quantile-regression** model, trained on **measured Pakistani** national hourly demand (NPCC, permissioned) joined to REWDP weather (`forecast_training_table.csv`):
- **Type:** three gradient-boosted quantile models (**q10 / q50 / q90**) plus **Conformalized Quantile Regression (CQR)** to produce calibrated **80 % prediction intervals** (`models/demand_forecaster_q*.joblib` + `demand_forecaster_meta.json`).
- **Target:** national hourly demand in MW (measured NPCC).
- **Features (by permutation importance):** `lag_24_mw` 49.5 %, `temp_national_c` 26.8 %, `lag_48_mw` 7.1 %, `roll24_lag24_mw` 5.5 %, `hour` 3.2 %, `solar_rad_national_wm2` 2.8 %, `lag_168_mw` 2.3 %, `dow` 2.1 %, `humidity` 0.5 %, `month` 0.3 % (weekend/Ramadan/holiday flags ≈ 0).
- **Held-out test (Sep–Nov 2024, 2,184 hours):** **MAPE 2.85 %**, RMSE ≈ 715 MW, **80 % band coverage ≈ 85 %**, mean band ≈ ±1,040 MW. On the **50 highest-demand hours: MAPE 1.31 %**.
- **Status/caveat:** a **historical demonstration** — the demand series ends Jun-2025, there is no live feed. The trained `.joblib` models + training table live on the modeller's machine (not committed); the repo ships the exported `forecast_eval.json`.

### 5c. Temperature–demand sensitivity model (drives the scenario temperature slider + simulator)
A **linear regression** of demand on temperature, fit on measured NPCC demand vs demand-weighted 6-city REWDP temperature (Jul 2023 – Nov 2024, 12,433 hours):
- **≈ 377 MW per °C** (R² 0.71 on temperature-bin means; 0.61 on raw hourly). Encoded in `src/regional_balance.py` (`TEMP_SENSITIVITY`) and `slider_sweep.json`.
- Powers the "lag-free model" behind the **peak-day simulator** (`day_sim.json`) and the temperature override in the scenario tools.

---

## 6. The engine & analysis (Python)

- **Province energy-balance engine** — `src/regional_balance.py` (the scenario engine `api/main.py` wraps). 6 zones (Punjab, Sindh, KPK, Balochistan, ICT, AJK/GB). **This is an energy-balance model, NOT a power-flow model** — no line impedances, no AC load flow, no stability. Three demand scenarios, anchored to the **measured FY25 peak of 29,201 MW** (NPCC, 20-Jun-2025 23:00). Inter-provincial transfers use a simplified proportional zonal rule (assumes unconstrained national interconnection). Per-fuel **availability factors** (assumption-labelled: e.g. gas 60 %, coal 70 %, nuclear 85 %, oil 45 %; **solar 0 at the evening/night peak — measured**).
- **Corridor stress** — `src/corridor_stress.py` (+ `corridor_stress.json`): required inter-provincial transfers vs **measured** rated cut-set capacities from the NTDC **PSS/E case SP-2025-Normal** (5,251 buses). Thermal upper bounds, capacity-proportional routing — not solved line flows.
- **N-1 corridor contingency** — `corridor_n1.json`: remove each inter-zonal corridor in turn and test whether the remaining measured cut-sets can still carry the required transfers (max-flow adequacy; derived). Adequacy only — not stability.
- **DISCO-resolution balance** — `src/disco_balance.py` (+ `disco_balance.json`): the FY25 evening-peak balance at **12-DISCO** resolution, using measured MTLF served-demand peaks scaled to the NPCC anchor (uniform 1.0765 basis factor — assumption), plants assigned point-in-district → dominant DISCO.
- **Battery scenario** — `src/battery_scenario.py`: for ADD_BATTERY at the peak, an evening-window (21:00–02:00) analysis — the shortfall curve before/after, energy-limited peak-shaving dispatch, a daytime charging-feasibility check, and the solar contrast (same MW of solar = 0 at the 23:00 peak). Derived; zonal energy balance, not power flow.

### The `/failures` explainer (six chapters, all sourced)
1. **Where the power goes** — a waterfall from 48,316 MW installed down to 27,528 MW actually available at the 23:00 peak (vs 29,201 MW demand → 1,673 MW short).
2. **Paid even when switched off** — capacity payments & circular debt (Rs 2,393 bn → 1,614 bn; Rs 276 bn/yr added by losses).
3. **The power is in the wrong place** — south-generation vs north-demand map; yet corridors run < 25 % full.
4. **Power no one pays for** — DISCO T&D losses (SEPCO 39.2 % … IESCO 8.6 %) + a what-if recovery.
5. **The problem is at night** — 47 of the year's 50 busiest hours fall 7 pm–1 am; the peak-day demand-vs-solar curve.
6. **When the whole grid fails** — the 2021/2023 blackouts (≈ 4 min to collapse, 20+ h to restore).

---

## 7. Data — inventory & provenance

Labels: **measured / permissioned / modelled / derived / estimated**. Headline figures: **48,316 MW** installed across **231 plants** (173 with capacity data); **3,887 nodes / 3,924 edges** in the graph; **99.5 %** of the NTDC backbone route-km in one connected component; **160** adm2 districts; **1,658** demand stations.

| Source | Status | Used for |
|---|---|---|
| **NTDC GIS KMZ** (Sep 2024) — permissioned via ISMO | primary | Transmission geometry: 100 grid stations, ~15,700 route-km, planned + 765 kV |
| **NTDC PSS/E case** SP-2025-Normal — permissioned, confidential | primary | Measured inter-provincial cut-set capacities (corridors, N-1) |
| **NPCC hourly demand** FY2015-16→FY2024-25 — permissioned via ISMO | primary | The Pakistani demand signal; forecaster target; temperature response; 29,201 MW peak anchor |
| **NTDC DISCO MTLF 2026-35** — permissioned | primary | DISCO/station peaks (demand stations, DISCO balance, district demand) |
| **REWDP** 6-city weather | primary | Demand-weighted temperature/humidity/solar features |
| **OSM** Overpass (Jun 2026) | legacy | Engine graph topology (78.7 % km connected) + lower-voltage map layers |
| **OpenGridPK** (May 2026) | primary | Substation centroids, plant list, generation |
| **PTGM 2015** | proxy | City→substation demand allocation (population proxy) |
| **gridfinder** | visual only | Estimated MV wiring layer — never in any calculation |
| World Bank 2017, mapyourgrid, DISCO planning PDFs | evaluated, not used | See `SOURCES.md` for why |

Committed web data (`web/public/data/`): `grid.json`, `ntdc_lines/substations.geojson`, `corridor_lines.geojson`, `corridor_stress.json`, `corridor_n1.json`, `provinces.geojson`, `pk_mask.geojson`, `pk_districts_simplified.geojson`, `district_demand.json`, `disco_balance.json`, `stations.geojson`, `day_sim.json`, `slider_sweep.json`, `forecast_eval.json`, `mv.geojson`. Regenerated by scripts in `data/scripts/` and `web/scripts/`.

---

## 8. Backend API (`api/main.py`)

`GET /health` · `GET /baseline?scenario=&temperature_c=` · `POST /scenario` · `GET /plants`. Scenario action types: **ADD_PLANT** (solar/wind), **ADD_BATTERY**, **RETIRE_PLANT**, **ADD_DEMAND**. CORS allows `localhost:3000`. All balance logic lives in `src/`; the API only serialises.

---

## 9. Known limitations (stated openly)

1. The engine's **graph is still the OSM one (~21 % fragmented)**; the NTDC layer closed this for the *map* only — rebuilding the engine topology on NTDC routes is future work.
2. It is an **energy-balance model, not power-flow** — no impedances, AC load flow, N-1 stability, frequency or voltage.
3. Capacity is **nameplate**, not available/dispatched (except via the availability-factor assumptions).
4. Provincial/DISCO demand shares rely on proxies (PTGM population; a single uniform DISCO basis factor).
5. The forecaster is a **historical demonstration** — no live data feed; the series ends Jun-2025.
6. The Bangladesh LSTM is a **shape approximation**, not a Pakistani forecast — don't cite it as one.
7. Nothing is deployed; `API_BASE` is hard-coded to localhost; the contact form doesn't send.

---

## 10. Current status (2026-07-30)

`npm run build` clean (11/11 routes). Backend + all scenario types verified working across peak / night_peak / average (add solar shows +0 MW at the evening peak — correct, that's the thesis; wind, demand, retire, battery all respond). Latest work: redesigned `/facts` and `/failures` (box-free, plain-language, larger headings), a decluttered "core + More" nav, and real team photos on `/about`.
