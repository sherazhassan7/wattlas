# GridTwin

An interactive digital twin / simulator of Pakistan's high-voltage electricity grid.

The tool lets a user add a hypothetical solar or wind plant to any region and
immediately see the effect on supply, demand, and transmission capacity.

---

## Project structure

```
gridtwin/
├── data/
│   ├── raw/           # Original, unmodified source files
│   └── clean/         # Structured / cleaned files ready for analysis
├── src/               # Python scripts (one script per processing step)
├── outputs/           # Generated maps, charts, and reports
├── requirements.txt
└── README.md
```

---

## Data files

### data/raw/export.geojson
**Source:** OpenStreetMap (Overpass API export, June 2026)
**Contents:** High-voltage transmission lines and substations across Pakistan.
Each feature has a `geometry` (LineString or Point) and OSM `tags` (e.g. `voltage`,
`power`, `name`). This is the raw, unfiltered input for building the transmission
network graph.

### data/clean/plants_clean.csv
**Source:** Curated from NEPRA / public reports
**Contents:** 62 major Pakistani power plants.
Columns: `name`, `capacity_mw`, `latitude`, `longitude`, `fuel_type`

### data/clean/bd_demand_weather_ml.csv
**Source:** Historical NTDC load + weather station data
**Contents:** Hourly electricity demand alongside weather variables (temperature,
humidity, etc.). Used for demand forecasting models (later step).

### data/clean/solar_resource.csv
**Source:** Derived from NASA POWER / PVGIS satellite data
**Contents:** Hourly or monthly solar capacity factors for 6 Pakistani cities.
Capacity factor = fraction of peak output actually produced at that time.

### data/clean/wind_resource.csv
**Source:** Pakistan Meteorological Department / NREL
**Contents:** Wind capacity factor time-series for Pakistan's main wind corridor
(Gharo–Jhimpir area in Sindh).

---

## Setup

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

## Running the pipeline

```bash
# Step 2 — build transmission network graph
python src/build_network.py
```
