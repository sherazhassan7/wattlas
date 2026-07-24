# Wattlas — project context (paste into Claude Project knowledge)

## What this is

**Wattlas** is a working digital twin of **Pakistan's electricity grid**: an interactive
map of what's on the ground today, plus a scenario engine that answers "what happens to
supply and demand if I add a solar farm here / close this plant / add demand in Punjab?"

Repo folder is still named `gridtwin/` (the old name) — the product is **Wattlas**
everywhere in the UI. Branch: `main`. Team of 2: **Sami Shahid** — front-end, product,
design; **Sheraz** — back-end, data, modelling.

---

## Architecture — 3 pieces

| Piece | Where | Stack |
|---|---|---|
| **Website + console** (primary) | `web/` | Next.js 14 App Router, TypeScript, Tailwind, MapLibre GL, framer-motion, lucide-react, next-themes |
| **Scenario API** | `api/main.py` | FastAPI — a *thin* wrapper, no logic of its own |
| **Engine + data pipeline** | `src/`, `data/`, `analysis/`, `models/` | Python (pandas, networkx, geopandas, PyTorch) |

There is also an older **Streamlit prototype** in `app/` (`app/streamlit_app.py`) — same
data, kept as the data-exploration sandbox. It is not the product.

### Running it (two servers)

```bash
# terminal 1 — website
cd web && npm install && npm run dev        # → http://localhost:3000

# terminal 2 — scenario backend, from repo root
python3 -m venv .venv && .venv/bin/pip install -r api/requirements.txt
.venv/bin/uvicorn api.main:app --port 8000  # → http://localhost:8000   (or ./run-backend.sh)
```

The map, layers and inspector work **without** the backend. Only the scenario tools need it.
`web/lib/api.ts` hard-codes `API_BASE = "http://localhost:8000"` — there is no deployment
config yet; the site has never been hosted.

⚠️ **Only ever run one `npm run dev`.** A second copy shares `web/.next` and corrupts it
(blank pages, `ENOENT .next/...`). Reset: `pkill -f "next dev"; rm -rf web/.next`.

Node is v24 (newer than Next 14's official 18–22 — builds fine). Python is macOS system
3.9.6 in `.venv/`.

---

## Current status (verified 2026-07-24)

- **`npm run build` passes clean — 9/9 routes, all static.** Working tree clean, last
  commit `4bd278b`.
- Pages live: `/` (landing), `/explore` (the console), `/methodology`, `/about`,
  `/contact`. Nav in `web/lib/site.ts`.
- **The map is real, not a mockup.** MapLibre + free CARTO positron basemap (no API key,
  needs internet). Data ships committed at `web/public/data/*.{json,geojson}`, regenerated
  from `data/clean/*.csv` by `web/scripts/build_grid_data.py` (run with `../.venv/bin/python`).
- **The scenario engine is real and wired end-to-end.** Add solar / add wind / close a
  plant / add demand all hit FastAPI → `src/regional_balance.py` and return
  before/after province tables, a plain-English narrative, warnings, and updated corridor
  stress + province shading on the map.
- **Contact form is a preview** — it does not send email anywhere.

### Map layers (all toggleable in the console sidebar)

Power plants (231, coloured by fuel, sized by MW) · supply-vs-demand shading by province
(5) · congested routes (7 corridors) · 500 kV NTDC (73) · 220 kV NTDC (115) · 132 kV OSM
(1,388) · 66 kV OSM (123) · planned/under construction incl. 765 kV (70) · other OSM HV
(522) · unlabelled voltage (1,891) · substations (128) · estimated local wiring from
gridfinder (78,086 — **visual only, never used in any calculation**).

### Scenario tools

Live: **add solar farm**, **add wind farm**, **close a power plant**, **add electricity
demand**. Each takes a demand scenario (`peak` / `night_peak` / `average`) and, for peak
and average, a temperature override slider.

Deliberately **disabled**: add battery storage, add a power line — the engine has no
battery fuel type and cannot model new lines (no AC power flow).

---

## What the engine actually does — and doesn't

It is an **energy-balance model, not a power-flow model.** No line impedances, no AC load
flow, no N-1. Say this plainly whenever describing results.

- **Provinces:** Punjab, Sindh, KPK, Balochistan, ICT, AJK/GB.
- **Demand scenarios:** `peak` 30,150 MW (measured — NEPRA/Renewables First PER-2025,
  Aug-2024 actual peak) · `night_peak` 18,501 MW (TSEP-2024 winter-evening 15,927 MW
  *plus a derived* K-Electric component 2,574 MW — **derived estimate, not measured**) ·
  `average` 12,557 MW (NEPRA SOIR FY24, 110,000 GWh ÷ 8,760 h).
- **Temperature response:** ~**377 MW per °C**, R² 0.71 on bin means, fit on 12,433 hours
  of NPCC Pakistani demand vs REWDP 6-city demand-weighted temperature (Jul 2023 – Nov
  2024). Real Pakistani model — not the old Bangladesh proxy.
- **Transfers between provinces:** simplified proportional zonal — surplus provinces
  supply deficit provinces proportionally, assuming unconstrained national interconnection.
- **Corridor stress:** required inter-provincial transfer vs **measured** rated cut-set
  capacity from the NTDC PSS/E case (SP-2025-Normal, 5,251 buses). Thermal upper bounds,
  capacity-proportional routing — not solved line flows.
- **API endpoints:** `GET /health`, `GET /baseline?scenario=&temperature_c=`,
  `POST /scenario`, `GET /plants`.

---

## Data — what's measured vs estimated

**The project's core rule: every number carries a label — `measured`, `estimated`,
`assumption`, or `derived`. Never present a derived or synthetic figure as measured.**

Headline figures: **48,316 MW** installed capacity mapped across **231 plants** (173 have
capacity data) · **3,887 nodes / 3,924 edges** in the graph · **99.5 %** of the NTDC
backbone route-km in one connected component.

| Source | Status | Used for |
|---|---|---|
| NTDC GIS KMZ (Sep 2024) — **permissioned via ISMO** | primary | Transmission geometry: 100 grid stations, ~15,700 route-km, planned + 765 kV |
| NTDC PSS/E case SP-2025-Normal — **permissioned, confidential** | primary | Measured inter-provincial cut-set capacities |
| NPCC hourly demand FY2015-16→FY2024-25 — **permissioned via ISMO** | primary | The Pakistani demand signal + temperature response |
| NTDC DISCO MTLF 2026-35 — **permissioned** | filed, not yet integrated | Will replace the PTGM population proxy for demand shares |
| OSM Overpass (Jun 2026) | legacy | The engine's graph topology (78.7 % km connected) + lower-voltage map layers |
| OpenGridPK (May 2026) | primary | Substation centroids, plant list, generation data |
| PTGM 2015 | proxy | City→substation demand allocation (currently how provincial demand shares are set) |
| gridfinder | visual only | Estimated MV wiring layer — never in any math |
| World Bank 2017, mapyourgrid, disco_maps PDFs | evaluated, not used | See `SOURCES.md` for why |

**The permissioned NTDC/ISMO files are confidential** — don't publish raw files or
bus-level detail; only aggregated corridor numbers get cited.

### Known limitations (stated openly on the Methodology page)

1. The **engine's graph is still the OSM one, 21.3 % fragmented** (Balochistan 66 kV,
   AJK/GB and KPK run-of-river clusters). The NTDC layer closed this for the *map* only —
   rebuilding the engine's topology on NTDC routes is future work.
2. **38 plants snap >5 km** from any mapped line (micro-hydro in GB/upper KPK), flagged
   `snap_flagged=True`.
3. Capacity is **nameplate**, not available/dispatched — no seasonal derating.
4. Provincial demand shares are a **population proxy** (PTGM 2015), not metered.
5. Province assignment from coordinates is rule-based, ~85–90 % accurate; plants within
   ~30 km of a border may be misclassified.
6. The **LSTM demand forecaster** (`models/lstm_demand_model.pt`, MAE 232 MW / MAPE
   2.13 %) is trained on **Bangladesh** hourly load — it transfers as a *temporal shape*
   approximation only, and is **not** what drives the province engine. Don't cite it as a
   Pakistani forecast.

---

## Design system (front-end)

- **Theme: "Ember sunset"** — burnt coral/orange on a cool slate canvas, light **and**
  dark, flipped by `next-themes` (`.dark` class); **default is dark**.
- **⚠️ Naming trap:** the Tailwind token is still called **`amber` but it is coral**
  (`--amber` = `#C2410C` light / `#F97316` dark; `amber.dark #C2410C` backs the primary
  button). The `cat.*` "category" tokens are likewise misnamed — `cat.blue` is orange,
  `cat.teal` is pink, `cat.green` is gold. Names were kept to avoid renaming every usage.
  Don't assume a colour from a token name.
- **Type: Inter everywhere** (400–800) via `next/font/google` → `--font-body`. Tailwind
  `display`/`sans`/`mono` all map to it — **no monospace anywhere**. Headings tracked
  `-0.022em`, body `-0.006em`, figures `tabular-nums` (`.num`).
- **Layout is de-carded** — marketing sections use open colour-accented grids, not
  bordered boxes. Only functional surfaces (console panels, data tables) stay boxed.
  The Explore console is **full-width** (no 1200px cap).
- Page background: faint CSS **topographic contour** texture + a warm radial ember bloom
  (`globals.css` `body::before`). Tokens live in `web/tailwind.config.ts` + `globals.css`.
- Logo: live Inter wordmark in `web/components/logo.tsx`; SVG marks/lockups in
  `web/public/logo/`. Hero photos `web/public/hero-pylons.jpg` + `grid-night.jpg`.
- **Voice: plain English first, technical detail on demand.** Layers, KPIs and results are
  written for a non-engineer; jargon and sources hide behind ⓘ tooltips and collapsible
  "Data & sources" / "More lines" / "Show full breakdown" disclosures.

---

## Conventions and gotchas

- `src/` and `models/` are the modelling side of the project — the front-end reads their
  outputs, and changes there should be deliberate.
- `api/main.py` must stay a thin serialiser: all balance logic belongs in
  `src/regional_balance.py` / `src/corridor_stress.py`.
- Map layer **IDs** in `web/components/explore/console.tsx` are load-bearing (the map keys
  off them) — relabel freely, never rename an id.
- **Known stale bits:** `web/README.md`'s "Brand" section still describes the old Source
  Serif / paper theme (superseded by Ember + Inter); `web/lib/site.ts` still exports
  `SCENARIO_TOOLS` and `VIEW_MODES`, which are **dead code** — the console defines its own.
- Root `README.md` is the data/pipeline reference; `SOURCES.md` records every dataset
  evaluated *including the rejected ones and why*; `analysis/psse_cutset_notes.md` is the
  audit trail for corridor capacities.

## Sensible next steps

Rebuild the engine graph on NTDC routes (closes limitation 1) · swap the PTGM population
proxy for the real DISCO MTLF peaks (closes limitation 4) · wire the contact form to a
real inbox · deploy (needs `API_BASE` to become an env var and a host for the FastAPI
service) · battery storage + line-addition tools once the engine can model them.
