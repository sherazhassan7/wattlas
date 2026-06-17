# GridTwin

An interactive digital twin / simulator of Pakistan's high-voltage electricity grid.

The tool lets a user add a hypothetical solar or wind plant to any region and
immediately see the effect on supply, demand, and transmission capacity.

---

## Current status — topology foundation complete

**Topology coverage: 78.7 % of mapped transmission km in one connected backbone.**

This is the ceiling achievable from open data alone. Five public sources were
evaluated; none beats the OSM + substation-snap pipeline (see Source Inventory).
Remaining fragmentation (21.3 %) reflects genuinely unmapped regional sub-grids
in OSM — not a pipeline deficiency. NTDC/TSEP authoritative data would fix it
but is not publicly available.

---

## Project structure

```
gridtwin/
├── data/
│   ├── raw/            Original, unmodified source files
│   ├── clean/          Processed files ready for analysis
│   └── external/       Third-party datasets (read-only, labelled by source)
│       ├── ptgm/       PTGM 2015 — 40-node academic model (OSM-derived)
│       └── opengridpk/ OpenGridPK 2026 — cleaned OSM layers + generation data
├── src/                Python scripts, one per pipeline step
├── outputs/            Generated maps and reports
├── requirements.txt
└── README.md
```

---

## Data files

### Topology (data/clean/)

| File | Rows | Description |
|------|------|-------------|
| `nodes.csv` | 3,887 | Network nodes: 3,144 OSM line endpoints + 743 OpenGridPK substation anchors |
| `edges.csv` | 3,924 | Transmission edges with `bridge_type` and `inferred` columns |

**edges.csv columns:**
- `from_node`, `to_node` — node IDs (line-endpoint tuples or `sub_<osm_id>`)
- `voltage_kv` — in kV; `-1` = unknown
- `length_km` — geodesic path length for OSM edges; chord distance for inferred bridges
- `inferred` — `False` = original OSM data; `True` = topology inference
- `bridge_type` — `osm_original` | `collinear_join` | `substation_snap`
- `source` — `osm` for all edges in this file

**Final topology stats:**
```
Connected components        : 360
Largest component (nodes)   : 2,357 / 3,887  (60.6 %)
Largest component (OSM km)  : 32,736 km       (78.7 %)
Inferred edges              : 1,107  (92 collinear joins + 1,015 substation snaps)
```

### Plants (data/clean/)

| File | Rows | Description |
|------|------|-------------|
| `plants_master.csv` | 231 | Primary plant list from OpenGridPK; includes `nearest_node_id`, `snap_dist_km`, `in_largest_comp` |
| `plants_clean.csv` | 62 | Original hand-curated list (kept for reference; not overwritten) |

**plants_master.csv columns:**
`name, capacity_mw, fuel, lat, lon, osm_id, source, nearest_node_id, snap_dist_km, in_largest_comp, snap_flagged`

**Plant attachment summary:**
- 231 plants mapped; 173 have capacity data (48,316 MW total installed)
- **79.3 % of known MW (38,332 MW) lands in the backbone component**
- 38 plants flagged with snap distance > 5 km (mostly small Gilgit-Baltistan and KPK run-of-river hydro sites with no nearby OSM lines)

### Demand / resource data (data/clean/)

| File | Description |
|------|-------------|
| `bd_demand_weather_ml.csv` | Hourly electricity demand + weather (NTDC historical load) |
| `solar_resource.csv` | Solar capacity factors for 6 Pakistani cities |
| `wind_resource.csv` | Wind capacity factor for the Gharo–Jhimpir wind corridor |

### Raw inputs (data/raw/)

| File | Description |
|------|-------------|
| `export.geojson` | OSM Overpass export, June 2026 — 3,411 HV lines + 1,178 substations |
| `pakistantransmissionnetwork.geojson` | World Bank 2017 OSM extract (evaluated, not used for topology) |
| `pointfiletransmissionnetwork.geojson` | World Bank 2017 point layer (evaluated, not used) |

---

## Source inventory — what was evaluated

| Source | Vintage | Type | Topology result | Used for |
|--------|---------|------|-----------------|----------|
| **OSM 2026** (Overpass export) | Jun 2026 | Full network | 78.7 % km backbone (with snaps) | **Primary topology** |
| World Bank 2017 | 2017 | OSM extract | 12.3 % km — more fragmented than OSM | Not used |
| PTGM (Nisar et al.) | 2015 | 40-node model | 94.5 % km (220/500 kV only) | Not used for topology |
| OpenGridPK | May 2026 | OSM + cleanup | 13.2 % km standalone (same source, better tags) | **Substation centroids + plant/generation data** |
| mapyourgrid.org / Awesome list | — | Community index | No Pakistan geodata — PDF reports only | Not used |

**Why the WB and OpenGridPK standalone numbers are low:** both datasets have the
same OSM coordinate topology as our export, so the fragmentation (line endpoints
not sharing coordinates) is identical. The improvement comes from the 500 m
substation snap, which uses OpenGridPK's already-computed substation centroids.

---

## HVDC note

The **Matiari–Lahore ±660 kV HVDC line** (887.5 km, 5 segments) is shown on the
final map as a dashed purple layer but is **excluded from the AC graph**. HVDC
connects to the AC system only at its two converter stations; it does not share
intermediate nodes with AC transmission lines.

---

## Known limitations and future work

1. **21.3 % of mapped km remains fragmented** — Balochistan 66 kV network,
   AJK/Gilgit-Baltistan run-of-river hydro clusters, and parts of KPK are not
   connected to the national backbone in OSM. NTDC's Transmission System
   Expansion Plan (TSEP) data or WAPDA grid maps would fill this gap.

2. **38 plants snap > 5 km from any mapped line** — mostly micro-hydro in
   Gilgit-Baltistan and upper KPK (Dasu, Suki Kinari, Misgar). These are
   listed in `plants_master.csv` with `snap_flagged=True`.

3. **Nuclear capacity discrepancy** — OpenGridPK shows KANUPP 2&3 at 2,034 MW;
   cross-check against `plants_clean.csv` and official NEPRA data recommended
   before using for dispatch modelling.

4. **Demand data** (`bd_demand_weather_ml.csv`) covers historical NTDC system
   load, not disaggregated by substation — spatial demand allocation uses
   PTGM's city-to-substation nearest-neighbour assignment as a proxy.

5. **Capacity figures** reflect installed nameplate capacity, not available or
   dispatched capacity. Seasonal derating (especially for run-of-river hydro)
   is not yet modelled.

---

## Pipeline

```
Step 1   project setup            src/   (folder structure, venv, git)
Step 2   build_network.py         OSM GeoJSON → nodes.csv / edges.csv (OSM original)
Step 3a  diagnose_fragmentation.py  threshold sweep (diagnostic, read-only)
Step 3b  apply_proximity_join.py  92 collinear bridges (bridge_type=collinear_join)
Step 3c  apply_substation_snap.py 1,015 substation snaps (bridge_type=substation_snap)
Step 4a  inspect_wb_data.py       World Bank 2017 assessment (read-only)
Step 4b  inspect_ptgm.py          PTGM 2015 assessment (read-only)
Step 4d  inspect_opengridpk.py    OpenGridPK 2026 assessment (read-only)
Step 4c  build_plant_layer.py     plants_master.csv + cross-check vs plants_clean.csv
Step 5   build_plant_layer.py     plant-to-node attachment + MW backbone report
```

## Setup

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

## Running the pipeline (in order)

```bash
python src/build_network.py
python src/apply_proximity_join.py
python src/apply_substation_snap.py
python src/build_plant_layer.py
```

Maps are written to `outputs/`. Open `outputs/grid_map_final.html` in any
browser to view the interactive layered network map.
