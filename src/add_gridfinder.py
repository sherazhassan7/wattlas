"""
add_gridfinder.py — clip global gridfinder dataset to Pakistan and export for frontends.

SOURCE
------
Arderne, C., Zorn, C., Nicolas, C., & Koks, E. (2020).
"Predictive mapping of the global power system using open data."
Nature Scientific Data 7, 19.  https://doi.org/10.1038/s41597-019-0347-4

Dataset: Zenodo 10.5281/zenodo.3538890 (CC BY 4.0)
  grid.gpkg: 724 MB global vector GeoPackage of predicted + OSM-tagged MV/HV lines.
  'source' column: lines tagged 'openstreetmap*' are OSM-mapped; all others are predicted.

WHAT WE KEEP
------------
Only the PREDICTED lines (source != 'openstreetmap*') within Pakistan's bounding box.
OSM-tagged lines are excluded — we already have those in nodes.csv / edges.csv from our
own OSM export. Mixing them would show duplicates.

LABEL (required by project accuracy policy)
-------------------------------------------
"Modeled/predicted medium-voltage distribution lines from satellite imagery and population
data (gridfinder, Arderne et al. 2020). Global accuracy ~75%; Pakistan flagged as a weak
case due to limited ground-truth data. NOT measured infrastructure. Shown for spatial
density only; excluded from all balance/scenario calculations."

USAGE
-----
Run from project root with the project venv (requires fiona, geopandas):
    python src/add_gridfinder.py

Inputs:
    data/external/gridfinder/grid.gpkg           (download from Zenodo — NOT in git)
Outputs:
    data/external/gridfinder/pakistan_mv_predicted.geojson   (committed — Pakistan only)
    web/public/data/mv.geojson                               (copy for Next.js — committed)
"""

import fiona
import json
import math
import os
import shutil
from pathlib import Path

ROOT  = Path(__file__).resolve().parent.parent
GPKG  = ROOT / "data/external/gridfinder/grid.gpkg"
OUT   = ROOT / "data/external/gridfinder/pakistan_mv_predicted.geojson"
WEB_OUT = ROOT / "web/public/data/mv.geojson"   # Next.js static asset

# Pakistan bounding box (degrees)
PK_BBOX = (60.0, 23.0, 77.5, 37.5)

COORD_PRECISION = 4   # ~11 m at equator — sufficient for visual display


def r4(x: float) -> float:
    return round(float(x), COORD_PRECISION)


def haversine_line(coords: list) -> float:
    """Great-circle length of a polyline in km."""
    total = 0.0
    for i in range(len(coords) - 1):
        lon1, lat1 = coords[i]
        lon2, lat2 = coords[i + 1]
        dlat = math.radians(lat2 - lat1)
        dlon = math.radians(lon2 - lon1)
        a = (math.sin(dlat / 2) ** 2
             + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2))
             * math.sin(dlon / 2) ** 2)
        total += 6371 * 2 * math.asin(math.sqrt(a))
    return total


def main() -> None:
    if not GPKG.exists():
        raise FileNotFoundError(
            f"Download grid.gpkg from https://zenodo.org/records/3538890 "
            f"and place it at {GPKG}"
        )

    print(f"Reading Pakistan bbox from {GPKG.name} ...")
    features_raw = []
    with fiona.open(str(GPKG)) as src:
        for feat in src.filter(bbox=PK_BBOX):
            features_raw.append(feat)
    print(f"  features in bbox: {len(features_raw):,}")

    # Keep only predicted lines — exclude OSM-tagged (we already have those)
    predicted = [
        f for f in features_raw
        if not (f.properties.get("source") or "").lower().startswith("openstreetmap")
    ]
    osm_count = len(features_raw) - len(predicted)
    print(f"  predicted-only: {len(predicted):,}  (excluded {osm_count:,} OSM-tagged)")

    # Compute total km
    total_km = sum(
        haversine_line(f.geometry["coordinates"]) for f in predicted
    )
    print(f"  total MV km: {total_km:,.0f} km")

    # Build GeoJSON with reduced coordinate precision
    features_out = []
    for f in predicted:
        coords = [[r4(x), r4(y)] for x, y in f.geometry["coordinates"]]
        features_out.append({
            "type": "Feature",
            "properties": {"source": "gridfinder_predicted"},
            "geometry": {"type": "LineString", "coordinates": coords},
        })

    fc = {"type": "FeatureCollection", "features": features_out}

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w") as fh:
        json.dump(fc, fh, separators=(",", ":"))

    size_kb = OUT.stat().st_size / 1024
    print(f"\nSaved → {OUT.relative_to(ROOT)}")
    print(f"  {len(predicted):,} features | {total_km:,.0f} km | {size_kb:.0f} KB")

    # Copy to Next.js public/data/ if that folder exists (frontend branch)
    if WEB_OUT.parent.exists():
        shutil.copy(OUT, WEB_OUT)
        web_kb = WEB_OUT.stat().st_size / 1024
        print(f"Copied → {WEB_OUT.relative_to(ROOT)}  ({web_kb:.0f} KB)")
    else:
        print(f"(web/public/data/ not found — skipping Next.js copy)")

    print(f"\nLabel for use in frontends:")
    print("  'Modeled/predicted medium-voltage lines (gridfinder, Arderne et al. 2020,")
    print("  Zenodo 10.5281/zenodo.3538890). Global accuracy ~75%; Pakistan is a weak")
    print("  case. NOT measured infrastructure. Visual density only.'")


if __name__ == "__main__":
    main()
