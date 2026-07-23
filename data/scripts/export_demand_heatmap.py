"""Export station_demand_spatial.csv -> web/public/data/demand_heatmap.json
for the /explore demand-intensity heat layer. Serialization only.

mw per point = peak_mw (measured MTLF / KE synthetic allocation) or
modelled_peak_mw (class-modelled additive estimate). Tier + method kept in
the payload so the UI can filter/style later.
"""
import csv
import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SRC = REPO / "data/interim/station_demand_spatial.csv"
OUT = REPO / "web/public/data/demand_heatmap.json"

pts = []
with SRC.open() as f:
    f.readline()
    for r in csv.DictReader(f):
        mw = r["peak_mw"] or r["modelled_peak_mw"]
        if not mw:
            continue
        pts.append(dict(station=r["station"], disco=r["disco"],
                        mw=round(float(mw), 1),
                        lat=round(float(r["lat"]), 5),
                        lon=round(float(r["lon"]), 5),
                        tier=r["coord_tier"],
                        method=r["demand_method"]))

out = dict(
    label="Station demand intensity (FY2024-25 peak MW)",
    note=("peak MW measured (NTDC MTLF FY2024-25, permissioned) except: "
          "KE = derived allocation of measured 3,468 MW; "
          "class_modelled = additive estimates. Coordinates: kmz_measured "
          "| osm_estimated | district_modelled (most MW sits on modelled "
          "placements - a demand FIELD, not exact site markers)."),
    total_mw=round(sum(p["mw"] for p in pts), 1),
    points=pts,
)
OUT.write_text(json.dumps(out, separators=(",", ":")))
print(f"wrote {OUT.relative_to(REPO)}: {len(pts)} points, "
      f"{out['total_mw']:,.0f} MW")
