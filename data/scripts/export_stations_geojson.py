"""Grid demand stations -> web/public/data/stations.geojson.

Every station in data/interim/station_demand_spatial.csv with demand and a
coordinate (measured MTLF stations, KE synthetic allocation points, class-
modelled stations). Aggregate view for the map: name, DISCO, kV, peak MW,
plus flags the frontend uses to gate zoom reveal and label modelled points
honestly. Coordinate tier is carried so the popup can say "approximate".
"""
import csv
import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SRC = REPO / "data/interim/station_demand_spatial.csv"
OUT = REPO / "web/public/data/stations.geojson"

feats = []
with SRC.open() as fh:
    fh.readline()
    for r in csv.DictReader(fh):
        mw = float(r["peak_mw"] or r["modelled_peak_mw"] or 0)
        if mw <= 0 or not r["lat"] or not r["lon"]:
            continue
        feats.append({
            "type": "Feature",
            "geometry": {"type": "Point",
                         "coordinates": [round(float(r["lon"]), 5),
                                         round(float(r["lat"]), 5)]},
            "properties": {
                "name": r["station"].title(),
                "disco": r["disco"],
                "kv": r["kv"],
                "mw": round(mw, 1),
                "method": r["demand_method"],
                "coord_tier": r["coord_tier"],
            },
        })

OUT.write_text(json.dumps(
    {"type": "FeatureCollection", "name": "demand_stations",
     "features": feats}, separators=(",", ":")))
big = sorted((f["properties"]["mw"] for f in feats), reverse=True)
print(f"wrote {OUT.relative_to(REPO)}: {len(feats)} stations, "
      f"{OUT.stat().st_size // 1024} KB")
for t in (300, 200, 150, 100, 60):
    print(f"  mw >= {t}: {sum(1 for v in big if v >= t)}")
