"""2022 flood supply-side impact: which plants and corridors the water takes.

ESTIMATED throughout - this file exists so the flood scenario hits supply,
not just demand. Two rules, both plain and both labelled:

PLANTS (data/clean/plants_master.csv x the UNOSAT flood-peak union):
  A plant is flood-affected only if its DISTRICT meaningfully flooded
  (UNOSAT's own per-district share >= 10%, the same threshold the station
  exposure uses). The raw water union contains river channels at monsoon
  stage and rice-paddy inundation, which would "flood" Tarbela, Sahiwal
  and Bin Qasim - plants the 2022 floods never touched - so proximity to
  mapped water alone is not damage. Within a flooded district:
      inside the water union          -> offline
      within 5 km of the union edge   -> derated 50%
  ESTIMATED: no per-plant damage assessment exists; this is geometry.

CORRIDORS (the 11 flooded NTDC grid stations x corridor member lines):
  A corridor is cut to 50% capacity when one of its member transmission
  lines (web/public/data/corridor_lines.geojson, NTDC names) terminates at
  a flooded grid station - matched by station name token, derived, no
  hand-picked list. The Matiari-Lahore HVDC keeps its setpoint: neither
  converter station stood in the water. ESTIMATED: a flooded switchyard
  does not meter out exactly half its rating.

Inputs (all committed or reproducible):
  data/interim/unosat/flood_peak_2022.gpkg   (cache built by flood_exposure.py)
  web/public/data/district_climate_risk.json (district flood shares, UNOSAT)
  web/public/data/pk_districts.geojson       (district polygons, COD)
  data/clean/plants_master.csv
  data/clean/flood_2022_summary.json         (the 11 flooded NTDC subs)
  data/clean/flood_2022_exposure.csv         (the 16 flooded demand stations)
  web/public/data/corridor_lines.geojson     (corridor member line names)

Output: data/clean/flood_supply_impact.json  (engine + map input, committed)
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely.geometry import Point
from shapely.prepared import prep

REPO = Path(__file__).resolve().parents[2]
EQ_AREA = 6933
DISTRICT_SHARE_MIN = 0.10   # same bar as flood_exposure.py's modelled stations
EDGE_KM = 5.0
DERATE_FACTOR = 0.5

# Corridor-station name tokens that are too short for the generic >=4-char
# rule but are real station names on member lines (Uch I / Uch II).
TOKEN_EXCEPTIONS = {"UCH"}


def station_tokens(name: str) -> set[str]:
    """Name tokens a flooded grid station answers to, for line-name matching.
    Voltage prefixes, digits and filler words are stripped."""
    s = re.sub(r"\d+\s*KV", " ", name.upper())
    s = re.sub(r"[^A-Z]+", " ", s)
    drop = {"GRID", "STATION", "NEW", "DAM", "LINE"}
    out = set()
    for w in s.split():
        if w in drop:
            continue
        if len(w) >= 4 or w in TOKEN_EXCEPTIONS:
            out.add(w)
    return out


def main() -> None:
    # ── flood union + district gate ──────────────────────────────────────
    flood = gpd.read_file(REPO / "data/interim/unosat/flood_peak_2022.gpkg")
    fu = flood.geometry.union_all()
    fu_ea = gpd.GeoSeries([fu], crs=4326).to_crs(EQ_AREA).iloc[0]
    fu_prep = prep(fu_ea)

    risk = json.load(open(REPO / "web/public/data/district_climate_risk.json"))
    shares = {n: d.get("flood_share", 0.0) for n, d in risk["districts"].items()}
    dist = gpd.read_file(REPO / "web/public/data/pk_districts.geojson")
    dist = dist[["adm2_name", "geometry"]].to_crs(4326)
    sidx = dist.sindex

    def district_of(pt: Point):
        for j in sidx.query(pt):
            if dist.iloc[j].geometry.contains(pt):
                return dist.iloc[j]["adm2_name"]
        return None

    # ── plants ───────────────────────────────────────────────────────────
    pl = pd.read_csv(REPO / "data/clean/plants_master.csv")
    pl = pl[pl.capacity_mw.notna() & pl.lat.notna() & pl.lon.notna()]
    pts = gpd.GeoDataFrame(
        pl, geometry=[Point(xy) for xy in zip(pl.lon, pl.lat)], crs=4326)
    pts_ea = pts.to_crs(EQ_AREA)

    plants = []
    for r, rea in zip(pts.itertuples(), pts_ea.itertuples()):
        dname = district_of(r.geometry)
        share = shares.get(dname, 0.0)
        if share < DISTRICT_SHARE_MIN:
            continue
        inside = fu_prep.contains(rea.geometry)
        d_km = 0.0 if inside else rea.geometry.distance(fu_ea) / 1000
        if not inside and d_km > EDGE_KM:
            continue
        plants.append(dict(
            name=None if pd.isna(r.name) else str(r.name),
            fuel=str(r.fuel), capacity_mw=round(float(r.capacity_mw), 1),
            lat=round(float(r.lat), 5), lon=round(float(r.lon), 5),
            district=dname, district_flood_share=round(share, 3),
            impact="offline" if inside else "derated_50",
            dist_to_water_km=round(d_km, 2)))
    plants.sort(key=lambda p: (-p["capacity_mw"], p["name"] or ""))

    # ── corridors through flooded NTDC stations ──────────────────────────
    summary = json.load(open(REPO / "data/clean/flood_2022_summary.json"))
    flooded_subs = summary["ntdc_subs_flooded_names"]
    lines = json.load(open(REPO / "web/public/data/corridor_lines.geojson"))

    hits: dict[str, set[str]] = {}
    for sub in flooded_subs:
        toks = station_tokens(sub)
        for f in lines["features"]:
            lname = str(f["properties"]["kmz_name"]).upper()
            if any(t in lname for t in toks):
                hits.setdefault(f["properties"]["corridor"], set()).add(sub)
    corridor_cuts = [
        dict(corridor=c, factor=DERATE_FACTOR, via=sorted(v))
        for c, v in sorted(hits.items())]

    # ── flooded demand stations (for the map's red markers) ──────────────
    exp = pd.read_csv(REPO / "data/clean/flood_2022_exposure.csv")
    demand_flooded = exp[(exp.kind == "demand_station") & exp.flooded
                         & exp.method.str.startswith("point")]
    demand_names = sorted(str(n) for n in demand_flooded.name.dropna())

    out = dict(
        label=("ESTIMATED 2022 flood supply impact: plants inside the UNOSAT "
               "flood-peak union go offline and plants within 5 km of its "
               "edge are derated 50%, counted only in districts UNOSAT's own "
               "table shows >=10% flooded (monsoon river and paddy water is "
               "not flood damage); corridors are cut to 50% where a member "
               "line terminates at a flooded NTDC grid station (name-"
               "matched, derived). No per-plant damage assessment exists; "
               "this is geometry against the measured extent."),
        rule=dict(district_share_min=DISTRICT_SHARE_MIN, edge_km=EDGE_KM,
                  derate_factor=DERATE_FACTOR),
        plants=plants,
        plants_offline_nameplate_mw=round(sum(
            p["capacity_mw"] for p in plants if p["impact"] == "offline"), 1),
        plants_derated_nameplate_mw=round(sum(
            p["capacity_mw"] for p in plants if p["impact"] == "derated_50"), 1),
        corridor_cuts=corridor_cuts,
        ntdc_subs_flooded_names=flooded_subs,
        demand_stations_flooded_names=demand_names,
    )
    path = REPO / "data/clean/flood_supply_impact.json"
    path.write_text(json.dumps(out, indent=1))
    print(f"wrote {path.relative_to(REPO)}")
    print(f"  plants: {len(plants)} "
          f"(offline {out['plants_offline_nameplate_mw']:,.0f} MW, "
          f"derated {out['plants_derated_nameplate_mw']:,.0f} MW nameplate)")
    for c in corridor_cuts:
        print(f"  corridor {c['corridor']} x{c['factor']} via {', '.join(c['via'])}")
    print(f"  demand stations flooded: {len(demand_names)}")


if __name__ == "__main__":
    main()
