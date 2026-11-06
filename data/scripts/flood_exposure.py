"""2022 flood exposure of the grid: which stations stood in the water.

Flood extent: UNOSAT satellite-detected water (HDX). CORRECTED to the
FLOOD-PEAK union (VIIRS windows Aug 25-31 + Sep 1-7 2022, 74,836 km2,
matching UNOSAT's published ~75,000 km2). The earlier Jul 1 - Aug 31
composite reads monsoon rice-paddy inundation as flood water and put
Gujranwala at 56% flooded where UNOSAT's own district table says 4.9%.
District shares now come from THAT table (the agency's cloud-masked
per-district maximum flood water extent, max of the two windows) rather
than from any polygon overlay of mine. MEASURED throughout.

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
    """The corrected flood-peak extent: the union of the UNOSAT VIIRS
    Aug 25-31 and Sep 1-7 windows (74,836 km2, matching UNOSAT's
    published ~75,000). Built from the geodatabase on first run and
    cached as a GeoPackage, so a fresh clone only needs the raw
    FL20220808PAK download in data/external/unosat_floods/."""
    pk = REPO / "data/interim/unosat/flood_peak_2022.gpkg"
    if not pk.exists():
        gdb = EXT / "FL20220808PAK.gdb"
        if not gdb.exists():
            raise SystemExit(
                "Neither the cached flood-peak union nor the UNOSAT "
                "geodatabase is present. Download FL20220808PAK_gdb.zip "
                "from HDX (satellite-detected-water-extents-between-01-"
                "and-07-september-2022-over-pakistan) into "
                "data/external/unosat_floods/ and unzip it.")
        print("building the flood-peak union from the geodatabase ...")
        parts = []
        for layer in ("VIIRS_20220825_20220831_FloodExtent_PAK",
                      "VIIRS_20220901_20220907_FloodExtent_PAK"):
            g = gpd.read_file(gdb, layer=layer).to_crs(4326)
            g.geometry = g.geometry.make_valid()
            parts.append(g[g.geometry.notna()])
        allg = gpd.GeoDataFrame(pd.concat(parts, ignore_index=True),
                                crs=4326)
        u = allg.to_crs(6933).union_all()
        pk.parent.mkdir(parents=True, exist_ok=True)
        gpd.GeoDataFrame(
            geometry=[gpd.GeoSeries([u], crs=6933).to_crs(4326).iloc[0]],
            crs=4326).to_file(pk, driver="GPKG")
        print(f"  cached {pk.relative_to(REPO)} "
              f"({u.area / 1e6:,.0f} km2)")
    return (gpd.read_file(pk),
            "UNOSAT VIIRS flood-peak union, Aug 25 - Sep 7 2022")


def unosat_district_shares() -> dict:
    """UNOSAT's own per-district maximum flood water extent (XLSX shipped
    in the FL20220808PAK package), max of the Aug 25-31 and Sep 1-7
    windows, over their district area. Name-matched to the COD districts;
    unmatched names are printed, never guessed."""
    x = pd.read_excel(EXT / "pop_exposure.xlsx",
                      sheet_name="Statistics by district level")
    x = x.iloc[:, [0, 1, 5, 10]]
    x.columns = ["name", "area_km2", "flood_aug", "flood_sep"]
    x = x[pd.to_numeric(x.area_km2, errors="coerce").notna()].copy()
    for c in x.columns[1:]:
        x[c] = pd.to_numeric(x[c], errors="coerce").fillna(0.0)
    x["share"] = x[["flood_aug", "flood_sep"]].max(axis=1) / x.area_km2

    def norm(n: str) -> str:
        return "".join(ch for ch in str(n).upper() if ch.isalpha())

    MANUAL = {
        "SHAHEEDBENAZIRABAD": "Shaheed Benazir Abad",
        "KAMBARSHAHDADKOT": "Kambar Shahdad Kot",
        "MALAKANDPA": "Malakand",
        "TANKFR": "Tank", "DIKHANFR": "D. I. Khan",
        "LASBELA": "Lasbela",
    }
    cod = gpd.read_file(REPO / "web/public/data/pk_districts.geojson")
    cod_by_norm = {norm(n): n for n in cod.adm2_name}
    out, unmatched = {}, []
    for r in x.itertuples():
        key = norm(r.name)
        target = (MANUAL.get(key) if MANUAL.get(key) in set(cod.adm2_name)
                  else cod_by_norm.get(key))
        if target is None and key in MANUAL:
            target = cod_by_norm.get(norm(MANUAL[key]))
        if target is None:
            unmatched.append(str(r.name))
            continue
        out[target] = max(out.get(target, 0.0), float(r.share))
    if unmatched:
        print(f"  UNOSAT names with no COD district match "
              f"({len(unmatched)}): {', '.join(sorted(unmatched)[:12])}")
    return out


def main() -> None:
    flood, layer_used = load_flood()
    flood = flood[flood.geometry.notna()]
    area_km2 = flood.to_crs(EQ_AREA).geometry.area.sum() / 1e6
    print(f"flood layer: {layer_used} | {area_km2:,.0f} km2")
    fu = flood.geometry.union_all()

    # district flood shares: UNOSAT's own curated table, not an overlay
    dist = gpd.read_file(REPO / "web/public/data/pk_districts.geojson")
    shares = unosat_district_shares()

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
        label=("MEASURED flood-peak extent (UNOSAT VIIRS Aug 25 - Sep 7) "
               "x station locations: point-in-water for located stations "
               "(kmz_measured/osm_estimated); expected value for "
               "district_modelled stations uses UNOSAT's own per-district "
               "flood shares - ESTIMATED, the modelled coordinate is not "
               "the real site."))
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
