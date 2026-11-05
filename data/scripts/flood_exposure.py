"""2022 flood exposure of the grid: which stations stood in the water.

Flood extent: UNOSAT satellite-detected water (HDX). Preferred layer is
the Sentinel-1 cumulative maximum extent (FL20220808PAK geodatabase,
through early Sep 2022); fallback is the VIIRS 375 m composite
(Jul 1 - Aug 31 2022). MEASURED (satellite classification; UNOSAT's own
caveats about sensor gaps apply). The script states which layer it used.

Station coordinates are NOT all real. stations.geojson carries
coord_tier: kmz_measured (95) and osm_estimated (139) are treated as
point locations; district_modelled (1,424) are placed somewhere inside
their district, so a point-in-water test there would be fake precision.
Those stations instead get an EXPECTED exposure = station MW x their
district's flooded-area share - an estimate, labelled as one, reported
separately from the located stations.

Outputs:
  data/clean/flood_2022_exposure.csv     per station
  data/clean/flood_2022_summary.json     counts + MW by province (engine input)
  web/public/data/flood_2022.geojson     simplified extent for the map layer
"""
from __future__ import annotations

import json
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely.geometry import shape

REPO = Path(__file__).resolve().parents[2]
EXT = REPO / "data/external/unosat_floods"
EQ_AREA = 6933  # equal-area, for shares

DISCO_PROV = {"LESCO": "Punjab", "GEPCO": "Punjab", "FESCO": "Punjab",
              "MEPCO": "Punjab", "IESCO": "Punjab", "PESCO": "KPK",
              "TESCO": "KPK", "HESCO": "Sindh", "SEPCO": "Sindh",
              "QESCO": "Balochistan", "KE": "Sindh"}


def load_flood() -> tuple[gpd.GeoDataFrame, str]:
    """National maximum extent = union of the UNOSAT VIIRS flood-water
    composites (375 m, NOAA classification, 'Flood Water' class only),
    Jul 1 - Sep 7 2022, so the early-September Sindh peak is included.
    One consistent sensor nationally; the geodatabase's Sentinel-1 /
    Sentinel-2 / Landsat scenes are regional and higher-resolution, left
    for finer work."""
    # Tested and REJECTED: a union of the three VIIRS windows
    # (Jul 1-Aug 31, Aug 25-31, Sep 1-7) gives 215,488 km2 - 2.5x
    # UNOSAT's own published figure - because the windows barely overlap:
    # 375 m pixels flicker in and out of detection between composites, so
    # a union accumulates noise, not persistent water. The single
    # standalone national composite UNOSAT published (86,641 km2) matches
    # their reported ~85,000 km2 and is used alone; the first September
    # week is therefore not included, said in the report.
    gdb = sorted(EXT.glob("**/*.gdb"))
    if gdb:
        g = gpd.read_file(
            gdb[0], layer="VIIRS_20220701_20220831_FloodExtent_PAK"
        ).to_crs(4326)
        return (g[g.geometry.notna()],
                "UNOSAT VIIRS 375 m flood-water composite, "
                "Jul 1 - Aug 31 2022 (FL20220808PAK.gdb)")
    shp = EXT / "viirs/VIIRS_20220701_20220831_FloodExtent_PAK.shp"
    g = gpd.read_file(shp)
    return g.to_crs(4326), "VIIRS 375 m composite Jul 1 - Aug 31 2022"


def main() -> None:
    flood, layer_used = load_flood()
    flood = flood[flood.geometry.notna()]
    area_km2 = flood.to_crs(EQ_AREA).geometry.area.sum() / 1e6
    print(f"flood layer: {layer_used} | {area_km2:,.0f} km2")
    fu = flood.geometry.union_all()

    # district flood shares
    dist = gpd.read_file(REPO / "web/public/data/pk_districts.geojson")
    dist_ea = dist.to_crs(EQ_AREA)
    flood_ea = gpd.GeoSeries([fu], crs=4326).to_crs(EQ_AREA).iloc[0]
    shares = {}
    for i, row in dist_ea.iterrows():
        a = row.geometry.area
        shares[dist.iloc[i]["adm2_name"]] = (
            row.geometry.intersection(flood_ea).area / a if a > 0 else 0.0)

    # stations
    st = json.load(open(REPO / "web/public/data/stations.geojson"))
    dist4326 = dist.to_crs(4326)
    sindex = dist4326.sindex
    rows = []
    from shapely.geometry import Point
    from shapely.prepared import prep
    fu_prep = prep(fu)
    for f in st["features"]:
        p = f["properties"]
        pt = Point(f["geometry"]["coordinates"])
        disco = p.get("disco")
        prov = DISCO_PROV.get(disco, "unknown")
        tier = p.get("coord_tier")
        # the station's district (for the modelled tier's share)
        cand = list(sindex.query(pt))
        dname = None
        for j in cand:
            if dist4326.iloc[j].geometry.contains(pt):
                dname = dist4326.iloc[j]["adm2_name"]
                break
        share = shares.get(dname, 0.0)
        if tier in ("kmz_measured", "osm_estimated"):
            flooded = bool(fu_prep.contains(pt))
            exp_mw = (p.get("mw") or 0.0) if flooded else 0.0
            method = "point-in-water (located station)"
        else:
            flooded = share >= 0.10
            exp_mw = (p.get("mw") or 0.0) * share
            method = "district flooded-area share (modelled location)"
        rows.append(dict(kind="demand_station", name=p.get("name"),
                         disco=disco, province=prov, district=dname,
                         mw=p.get("mw") or 0.0, coord_tier=tier,
                         method=method, district_flood_share=round(share, 3),
                         flooded=flooded, exposed_mw=round(exp_mw, 2)))

    subs = json.load(open(REPO / "web/public/data/ntdc_substations.geojson"))
    for f in subs["features"]:
        p = f["properties"]
        pt = Point(f["geometry"]["coordinates"])
        flooded = bool(fu_prep.contains(pt))
        rows.append(dict(kind="ntdc_substation", name=p.get("name"),
                         disco=None, province=None, district=None,
                         mw=0.0, coord_tier="kmz_measured",
                         method="point-in-water (located station)",
                         district_flood_share=None,
                         flooded=flooded, exposed_mw=0.0))

    df = pd.DataFrame(rows)
    df.to_csv(REPO / "data/clean/flood_2022_exposure.csv", index=False)

    ds = df[df.kind == "demand_station"]
    located = ds[ds.method.str.startswith("point")]
    modelled = ds[~ds.method.str.startswith("point")]
    by_prov = {}
    for prov, g in ds.groupby("province"):
        lg = g[g.method.str.startswith("point")]
        mg = g[~g.method.str.startswith("point")]
        by_prov[prov] = dict(
            located_flooded_n=int(lg.flooded.sum()),
            located_flooded_mw=round(float(lg[lg.flooded].mw.sum()), 1),
            modelled_expected_mw=round(float(mg.exposed_mw.sum()), 1),
            modelled_high_share_n=int(mg.flooded.sum()),
            total_exposed_mw=round(float(lg[lg.flooded].mw.sum())
                                   + float(mg.exposed_mw.sum()), 1))
    subs_flooded = df[(df.kind == "ntdc_substation") & df.flooded]
    summary = dict(
        layer=layer_used, flood_area_km2=round(float(area_km2)),
        located_stations_flooded=int(located.flooded.sum()),
        located_stations_flooded_mw=round(float(located[located.flooded].mw.sum()), 1),
        modelled_expected_mw=round(float(modelled.exposed_mw.sum()), 1),
        ntdc_subs_flooded=int(len(subs_flooded)),
        ntdc_subs_flooded_names=sorted(subs_flooded.name),
        by_province=by_prov,
        label=("MEASURED extent x station locations: point-in-water for "
               "located stations (kmz_measured/osm_estimated), expected "
               "value by district flooded-area share for district_modelled "
               "stations - ESTIMATED, the modelled coordinate is not the "
               "real site."))
    (REPO / "data/clean/flood_2022_summary.json").write_text(
        json.dumps(summary, indent=1))
    print(json.dumps({k: v for k, v in summary.items()
                      if k != "ntdc_subs_flooded_names"}, indent=1)[:1200])

    # the map layer: simplified extent
    # keep the map file small: drop slivers under ~2 km2, then simplify
    from shapely.geometry import MultiPolygon
    parts = [g for g in (fu.geoms if hasattr(fu, "geoms") else [fu])]
    ea = gpd.GeoSeries(parts, crs=4326).to_crs(EQ_AREA)
    big = [p for p, a in zip(parts, ea.area) if a >= 2e6]
    simp = (gpd.GeoSeries([MultiPolygon(big)], crs=4326)
            .simplify(0.01, preserve_topology=True))
    gj = json.loads(simp.to_json())
    gj["features"][0]["properties"] = dict(
        source="UNOSAT via HDX", layer=layer_used,
        area_km2=round(float(area_km2)))
    out = REPO / "web/public/data/flood_2022.geojson"
    out.write_text(json.dumps(gj))
    print(f"map layer: {out.stat().st_size/1e6:.2f} MB")


if __name__ == "__main__":
    main()
