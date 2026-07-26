"""Aggregate station demand -> district choropleth payload.

Spatially joins data/interim/station_demand_spatial.csv points (peak_mw,
plus modelled_peak_mw additive estimates) to the 160 adm2 districts and
writes web/public/data/district_demand.json with per-district MW and a
QUANTILE class (7 classes over districts with demand; zero-demand
districts pinned to class 0 so every district still shades).

Labels: station MW measured/derived per the spatial table; the district
aggregation and classing are DERIVED. Placement caveat inherited: most
stations sit on district-modelled coordinates, so district sums are the
honest aggregation level for this data.
"""
import csv
import json
from pathlib import Path

from shapely.geometry import Point, shape
from shapely.prepared import prep

REPO = Path(__file__).resolve().parents[2]
SRC = REPO / "data/interim/station_demand_spatial.csv"
DISTRICTS = REPO / "web/public/data/pk_districts_simplified.geojson"
OUT = REPO / "web/public/data/district_demand.json"

N_CLASSES = 7

g = json.loads(DISTRICTS.read_text())
dists = []
for f in g["features"]:
    p = f["properties"]
    geom = shape(f["geometry"])
    dists.append(dict(pcode=p["adm2_pcode"], name=p["adm2_name"],
                      adm1=p["adm1_name"], prep=prep(geom), mw=0.0, n=0))

unassigned = 0
with SRC.open() as fh:
    fh.readline()
    for r in csv.DictReader(fh):
        mw = float(r["peak_mw"] or r["modelled_peak_mw"] or 0)
        if mw <= 0:
            continue
        pt = Point(float(r["lon"]), float(r["lat"]))
        for d in dists:
            if d["prep"].contains(pt):
                d["mw"] += mw
                d["n"] += 1
                break
        else:
            unassigned += 1

vals = sorted(d["mw"] for d in dists if d["mw"] > 0)
breaks = [vals[int(len(vals) * (i + 1) / N_CLASSES) - 1]
          for i in range(N_CLASSES)]

def cls(mw):
    if mw <= 0:
        return 0
    for i, b in enumerate(breaks):
        if mw <= b:
            return i + 1
    return N_CLASSES

out = dict(
    label="District demand (FY2024-25 station peak MW, aggregated)",
    note=("DERIVED: station peaks (measured MTLF / KE allocation / class-"
          "modelled) summed per adm2 district; quantile classes (7) over "
          "districts with demand, zero-demand districts class 0. District "
          "level is the honest aggregation for the modelled placements."),
    scale="quantile",
    breaks_mw=[round(b, 1) for b in breaks],
    districts={d["pcode"]: dict(name=d["name"], adm1=d["adm1"],
                                mw=round(d["mw"], 1), n=d["n"],
                                cls=cls(d["mw"]))
               for d in dists},
)
OUT.write_text(json.dumps(out, separators=(",", ":")))
tot = sum(d["mw"] for d in dists)
nz = sum(1 for d in dists if d["mw"] > 0)
print(f"wrote {OUT.relative_to(REPO)}: {len(dists)} districts "
      f"({nz} with demand), {tot:,.0f} MW, {unassigned} points unassigned")
print("quantile breaks (MW):", [round(b) for b in breaks])
top = sorted(dists, key=lambda d: -d["mw"])[:5]
print("top districts:", [(d["name"], round(d["mw"])) for d in top])
