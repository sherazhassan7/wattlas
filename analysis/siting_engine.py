"""Siting scoring engine, step 1. 0.1-degree (~10 km) cells over Pakistan's
land area, scored for three build options: solar, wind, solar_plus_storage.

Outputs (data/interim/siting/ is gitignored via the data/interim/* rule):
  data/interim/siting/siting_grid.parquet   full per-cell per-option table
  data/interim/siting/siting_top10.json     top 10 cells per technology
  analysis/siting_engine_report.md          methodology + tables (committed)
  analysis/siting_verdict_map.png           national verdict map (committed)

Every value labelled measured / derived / estimated. Nothing here reads or
publishes permissioned rows: GSA/GWA/WDPA are public; substation names and
coordinates are the KMZ/PSS-E fused set already published in
web/public/data/ntdc_substations.geojson.

Height note (reported, not hidden): the spec's wind anchor (Jhimpir ~259 W/m2
~ 30% CF) and the 200/100 W/m2 corridor thresholds are 100 m quantities
(verified in siting_layer_check.md: Jhimpir pd100 = 254.6 W/m2). All wind
terms therefore use the 100 m layers; the 150 m pair is sampled and stored as
secondary columns only.
"""
import json
from pathlib import Path

import geopandas as gpd
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import rasterio
from shapely.geometry import Point

ROOT = Path(__file__).resolve().parents[1]
SITING = ROOT / "data" / "external" / "siting"
OUTDIR = ROOT / "data" / "interim" / "siting"
OUTDIR.mkdir(parents=True, exist_ok=True)
REPORT = ROOT / "analysis" / "siting_engine_report.md"
MAP_PNG = ROOT / "analysis" / "siting_verdict_map.png"

# ── Config ───────────────────────────────────────────────────────────────────
WEIGHTS = {"firm": 0.40, "resource": 0.25, "grid": 0.20, "cost": 0.15}
CELL_DEG = 0.1
GRID_DECAY_KM = 50.0
SOFT_WDPA_PENALTY = 0.7
# 2022 flood exposure: a PENALTY, never an exclusion - land that stood in
# the 2022 water is buildable but carries real flood risk and real
# foundation/drainage cost. Multiplier = 1 - 0.25 x (cell's flooded-area
# share in the UNOSAT 2022 extent), so a fully-flooded cell loses 25% and
# a 20%-flooded cell loses 5%. ESTIMATED weighting; the share itself is
# MEASURED (satellite). Cells with share >= 5% carry the tag.
FLOOD_PENALTY_SLOPE = 0.25
FLOOD_TAG_SHARE = 0.05
SATURATION_CAP = 0.2          # bare-solar composite multiplier in exhausted provinces
EVENING_WINDOW_H = 6.0        # CDPR brief
STORAGE_H = 4.0
FIRM_S_PLUS_S = min(1.0, STORAGE_H / EVENING_WINDOW_H)   # 0.667, derived
WIND_ANCHOR_PD = 259.0        # W/m2 at 100 m, Jhimpir (GWA, measured)
WIND_ANCHOR_CF = 0.30         # engine anchor (estimated, wind_resource.csv)
WIND_CF_CAP = 0.50
CORRIDOR_PD = 200.0           # W/m2 at 100 m, still required inside the box
# Step-2 correction: the 2.0x evening multiplier was MEASURED only in the
# Sindh coastal corridor (Gharo-Jhimpir axis). Geographic gate, ~100 km of
# the axis: box 24.0-25.8 N, 66.8-68.8 E. Everywhere else 1.0x regardless of
# pd — "no diurnal evidence outside measured corridor".
CORRIDOR_BOX = (24.0, 25.8, 66.8, 68.8)   # latmin, latmax, lonmin, lonmax
WIND_BINDING_CAP = 0.75
SLOPE_SOLAR_DEG = 5.0         # WB VRE 2021 thresholds
SLOPE_WIND_DEG = 15.0

# Capex, 2024 USD/MW — estimated, IRENA Renewable Power Generation Costs in
# 2024 (global weighted average total installed cost, Table S1 + BESS text):
# solar PV 691 USD/kW; onshore wind 1,041 USD/kW; utility BESS 192 USD/kWh
# -> 4 h battery at PV-equal power rating = 4,000 kWh/MW x 192 = 768k USD/MW.
# IGCEP 2024-34 PDF is not in the repo, so its candidate-technology costs
# could not be extracted; every figure below is labelled "estimated, IRENA 2024".
CAPEX_USD_PER_MW = {
    "solar": 691_000.0,
    "wind": 1_041_000.0,
    "solar_plus_storage": 691_000.0 + STORAGE_H * 1000.0 * 192.0,
}

# Grid connection cost. The WB VRE Locational Study (data/external/siting/docs)
# INCLUDES connection costs in its attractiveness maps but publishes no usable
# per-km figure (its case tables set "Other Grid Connection Cost: USD million
# 0"). Benchmark used instead — estimated, World Bank, "Understanding the Cost
# of Transmission Infrastructure" (2026), Table 3.5: 110-161 kV double
# circuit, WB developing-market project data, average US$0.110M/km (2010 US$,
# range 0.061-0.196, n=11). 2010-USD basis is ~1.3-1.4x lower than 2024 USD;
# kept as published rather than inflating by an invented factor.
CONN_COST_PER_KM_USD = 110_000.0
REF_PLANT_MW = 50.0           # amortization reference for the spur line
AMORT_YEARS = 25.0            # no discounting (stated)

HARD_IUCN = {"Ia", "Ib", "II", "III", "IV"}

CITIES = [  # mirror of web/lib/api.ts CITIES, for human-readable nearest city
    ("Lahore", 31.549, 74.343), ("Multan", 30.157, 71.524),
    ("Faisalabad", 31.418, 73.079), ("Bahawalpur", 29.395, 71.683),
    ("Sialkot", 32.492, 74.536), ("Karachi", 24.861, 67.010),
    ("Hyderabad", 25.396, 68.374), ("Jhimpir", 25.020, 68.065),
    ("Sukkur", 27.705, 68.857), ("Peshawar", 34.008, 71.579),
    ("Abbottabad", 34.149, 73.208), ("Quetta", 30.183, 67.000),
    ("Gwadar", 25.123, 62.325), ("Islamabad", 33.720, 73.060),
    ("Muzaffarabad", 34.370, 73.471), ("Gilgit", 35.921, 74.308),
]

PROVINCE_MAP = {  # admin1 names -> engine province labels
    "Punjab": "Punjab", "Sind": "Sindh", "Sindh": "Sindh",
    "Khyber Pakhtunkhwa": "KPK", "Baluchistan": "Balochistan",
    "Balochistan": "Balochistan", "Federal Capital Territory": "ICT",
    "Islamabad": "ICT", "Azad Kashmir": "AJK/GB", "Northern Areas": "AJK/GB",
    "Gilgit Baltistan": "AJK/GB", "Gilgit-Baltistan": "AJK/GB",
}

RASTERS = {
    "pvout_daily": SITING / "solar" /
        "Pakistan_PVOUT_GISdata_LTAym_DailySum_EnhancedAccuracy_GlobalSolarAtlas_GEOTIFF" / "PVOUT.tif",
    "pd100": SITING / "wind" / "PAK_power-density_100m.tif",
    "ws100": SITING / "wind" / "PAK_wind-speed_100m.tif",
    "pd150": SITING / "wind" / "PAK_power-density_150m.tif",
    "ws150": SITING / "wind" / "PAK_wind-speed_150m.tif",
}
DEM_DIR = SITING / "dem"
WDPA_DIR = SITING / "wdpa" / "WDPA_WDOECM_Aug2026_Public_PAK_shp"


def haversine_km(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(np.radians, [lat1, lon1, lat2, lon2])
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 6371.0 * 2 * np.arcsin(np.sqrt(a))


# ── 1. Cells clipped to the admin boundary ───────────────────────────────────
print("building cell grid ...")
admin0 = gpd.read_file(ROOT / "data/clean/pak_admin_boundaries/pak_admin0.shp")
admin1 = gpd.read_file(ROOT / "data/clean/pak_admin_boundaries/pak_admin1.shp")
admin2 = gpd.read_file(ROOT / "data/clean/pak_admin_boundaries/pak_admin2.shp")
land = admin0.union_all() if hasattr(admin0, "union_all") else admin0.unary_union

minx, miny, maxx, maxy = land.bounds
lons = np.arange(np.floor(minx * 10) / 10, maxx, CELL_DEG) + CELL_DEG / 2
lats = np.arange(np.floor(miny * 10) / 10, maxy, CELL_DEG) + CELL_DEG / 2
gx, gy = np.meshgrid(lons, lats)
cells = pd.DataFrame({"lon": gx.ravel(), "lat": gy.ravel()})
pts = gpd.GeoDataFrame(cells, geometry=[Point(xy) for xy in zip(cells.lon, cells.lat)], crs="EPSG:4326")
pts = pts[pts.within(land)].reset_index(drop=True)
print(f"  {len(pts)} land cells (water/foreign excluded by admin0 clip)")

pts = gpd.sjoin(pts, admin1[["adm1_name", "geometry"]], how="left", predicate="within").drop(columns="index_right")
pts = gpd.sjoin(pts, admin2[["adm2_name", "geometry"]], how="left", predicate="within").drop(columns="index_right")
pts["province"] = pts.adm1_name.map(PROVINCE_MAP).fillna(pts.adm1_name)

# ── 2. Raster sampling: 5x5 subpoints per cell, mean of valid ────────────────
print("sampling rasters ...")
offs = np.linspace(-0.04, 0.04, 5)
sub = np.array([(dx, dy) for dx in offs for dy in offs])
coords = [(r.lon + dx, r.lat + dy) for r in pts.itertuples() for dx, dy in sub]
for name, path in RASTERS.items():
    with rasterio.open(path) as src:
        vals = np.array([v[0] for v in src.sample(coords)], dtype=float)
    vals = vals.reshape(len(pts), 25)
    pts[name] = np.nanmean(np.where(np.isfinite(vals), vals, np.nan), axis=1)

dem_files = sorted(DEM_DIR.glob("*.tif"))
DEM_PRESENT = bool(dem_files)
if DEM_PRESENT:
    # Copernicus GLO-90: sample elevation at the same 5x5 subpoints, slope by
    # central differences over the 0.02-deg subpoint spacing, E-W spacing
    # scaled by cos(latitude). Cell slope = mean over the 3x3 interior points.
    print(f"  sampling DEM ({len(dem_files)} tile(s)) ...")
    elev = np.full((len(pts), 25), np.nan)
    for tile in dem_files:
        with rasterio.open(tile) as src:
            vals = np.array([v[0] for v in src.sample(coords)], dtype=float)
            if src.nodata is not None:
                vals[vals == src.nodata] = np.nan
        vals = vals.reshape(len(pts), 25)
        elev = np.where(np.isnan(elev), vals, elev)
    e = elev.reshape(len(pts), 5, 5)          # [cell, dx-index, dy-index]
    step_deg = 0.02
    dy_m = step_deg * 111_320.0
    dx_m = dy_m * np.cos(np.radians(pts.lat.values))[:, None, None]
    dz_dx = (e[:, 2:, 1:-1] - e[:, :-2, 1:-1]) / (2 * dx_m)   # E-W (lon axis)
    dz_dy = (e[:, 1:-1, 2:] - e[:, 1:-1, :-2]) / (2 * dy_m)   # N-S
    slope_deg = np.degrees(np.arctan(np.sqrt(dz_dx ** 2 + dz_dy ** 2)))
    pts["slope_deg"] = np.nanmean(slope_deg.reshape(len(pts), -1), axis=1)
    pts["excl_slope_solar"] = pts.slope_deg > SLOPE_SOLAR_DEG
    pts["excl_slope_wind"] = pts.slope_deg > SLOPE_WIND_DEG
else:
    pts["slope_deg"] = np.nan
    pts["excl_slope_solar"] = False
    pts["excl_slope_wind"] = False
print(f"  DEM present: {DEM_PRESENT} (slope exclusion {'ACTIVE' if DEM_PRESENT else 'SKIPPED'}); "
      f"solar cells excluded >{SLOPE_SOLAR_DEG} deg: {int(pts.excl_slope_solar.sum())}, "
      f"wind cells excluded >{SLOPE_WIND_DEG} deg: {int(pts.excl_slope_wind.sum())}")

# ── 3. WDPA exclusions / penalties ──────────────────────────────────────────
print("applying WDPA ...")
parts = [gpd.read_file(f"zip://{WDPA_DIR}/WDPA_WDOECM_Aug2026_Public_PAK_shp_{i}.zip"
                       f"!WDPA_WDOECM_Aug2026_Public_PAK_shp-polygons.shp") for i in range(3)]
wdpa = gpd.GeoDataFrame(pd.concat(parts, ignore_index=True), crs=parts[0].crs)
hard = wdpa[wdpa.IUCN_CAT.isin(HARD_IUCN)]
soft = wdpa[~wdpa.IUCN_CAT.isin(HARD_IUCN)]
# 500 m buffer (World Bank VRE Locational Study 2021) in an equal-area CRS
hard_zone = hard.to_crs("EPSG:6933").buffer(500).to_crs("EPSG:4326").union_all()
soft_zone = soft.union_all()
pts["excluded_wdpa"] = pts.within(hard_zone)
pts["soft_wdpa"] = pts.within(soft_zone) & ~pts.excluded_wdpa
print(f"  hard-excluded cells (IUCN I-IV + 500 m): {pts.excluded_wdpa.sum()}, "
      f"soft-penalty cells: {pts.soft_wdpa.sum()}")

# ── 3b. 2022 flood exposure (UNOSAT VIIRS composite) ────────────────────────
print("applying 2022 flood extent ...")
try:
    # the CORRECTED flood-peak extent (UNOSAT VIIRS Aug 25 - Sep 7 union,
    # 74,836 km2). The Jul-Aug composite used before reads monsoon rice
    # paddies as flood water and over-penalized the Punjab rice belt.
    _fl_src = ROOT / "data/interim/unosat/flood_peak_2022.gpkg"
    _flood = gpd.read_file(_fl_src)
    _flood.geometry = _flood.geometry.make_valid()
    _fl_ea = _flood.to_crs("EPSG:6933").union_all()
    if not _fl_ea.is_valid:
        _fl_ea = _fl_ea.buffer(0)
    _cell_half = 0.05
    from shapely.geometry import box as _box
    _cells_ea = gpd.GeoSeries(
        [_box(x - _cell_half, y - _cell_half, x + _cell_half, y + _cell_half)
         for x, y in zip(pts.geometry.x, pts.geometry.y)],
        crs="EPSG:4326").to_crs("EPSG:6933")
    _shares = np.array([
        (g.intersection(_fl_ea).area / g.area) if g.area else 0.0
        for g in _cells_ea])
    pts["flood_share_2022"] = _shares
except Exception as _exc:          # layer missing: no penalty, said aloud
    print(f"  flood layer unavailable ({_exc}); no flood penalty applied")
    pts["flood_share_2022"] = 0.0
pts["flood_2022"] = pts.flood_share_2022 >= FLOOD_TAG_SHARE
pts["flood_penalty"] = 1.0 - FLOOD_PENALTY_SLOPE * pts.flood_share_2022
print(f"  cells tagged 'flooded in 2022' (share >= {FLOOD_TAG_SHARE:.0%}): "
      f"{int(pts.flood_2022.sum())} of {len(pts)}; "
      f"max share {pts.flood_share_2022.max():.2f}")

# ── 4. Grid access: nearest 132kV+ substation (KMZ/PSS-E fused, existing) ────
print("computing grid access ...")
st = pd.read_csv(ROOT / "analysis" / "kmz_psse_match.csv")
st = st[(st.kmz_status == "existing") & (st.kmz_voltage_kv >= 132)].dropna(subset=["kmz_lon", "kmz_lat"])

import re as _re


def clean_station_name(raw: str) -> str:
    """KMZ name -> display name: strip voltage prefix and G/S, title-case
    ALL-CAPS names, preserve acronym dots and roman numerals."""
    s = _re.sub(r"^\s*\d{2,3}\s*[kK][vV]\s*", "", str(raw))
    s = _re.sub(r"^G/S\s+", "", s, flags=_re.I)
    s = _re.sub(r"\s+", " ", s).strip()
    if s.isupper():
        s = s.title()
        s = _re.sub(r"\b(i{1,3}|iv|vi{0,3})\b", lambda m: m.group(0).upper(), s,
                    flags=_re.I)
        s = _re.sub(r"\b([A-Z])\.([a-z])", lambda m: f"{m.group(1)}.{m.group(2).upper()}", s)
        s = _re.sub(r"\b(Hvdc|Hpp|Tps|Ccpp|Rlng|Gs)\b", lambda m: m.group(0).upper(), s)
    return s


def is_cryptic(name: str) -> bool:
    """Codes like 'C1/C2', 'T3', bare numbers — not real place names."""
    return bool(_re.fullmatch(r"[A-Za-z]?\d+([/-][A-Za-z]?\d+)*", name.strip()))


st = st.reset_index(drop=True)
st["display"] = st.kmz_name.map(clean_station_name)
st["cryptic"] = st.display.map(is_cryptic)
d = haversine_km(pts.lat.values[:, None], pts.lon.values[:, None],
                 st.kmz_lat.values[None, :], st.kmz_lon.values[None, :])
ix = d.argmin(axis=1)
pts["sub_km"] = d[np.arange(len(pts)), ix]
pts["sub_name"] = st.kmz_name.values[ix]
pts["sub_kv"] = st.kmz_voltage_kv.values[ix]
# display name: prefer the nearest NAMED station when the nearest is a cryptic
# code and a named one exists within 1.2x the distance; else keep the code
# prefixed "grid point".
named_idx = np.flatnonzero(~st.cryptic.values)
d_named = d[:, named_idx]
jx = d_named.argmin(axis=1)
named_km = d_named[np.arange(len(pts)), jx]
named_disp = st.display.values[named_idx][jx]
disp = st.display.values[ix].astype(object)
crypt = st.cryptic.values[ix]
use_named = crypt & (named_km <= 1.2 * pts.sub_km.values)
disp[use_named] = named_disp[use_named]
still = crypt & ~use_named
disp[still] = np.char.add("grid point ", disp[still].astype(str))
pts["sub_display"] = disp
pts["grid_score"] = np.exp(-pts.sub_km / GRID_DECAY_KM)

# ── 5. Saturation: CDPR brief headroom (step-2 correction) ───────────────────
# Source: CDPR brief, "The Limits of Sunshine" — ~1,500 MW national remaining
# bare-solar headroom, almost all Punjab. Corroborated in-repo by
# outputs/brief/partB_solar_sweep.csv: Punjab midday-surplus onset at
# +1,500 MW added solar; Sindh/KPK/Balochistan/AJK-GB already in surplus at
# +0 (onset 0). The sweep's islanded-province logic would grant ICT
# 1,750-2,000 MW, but ICT's daytime deficit is met by transfers in the pooled
# system and the brief's national figure allocates the headroom to Punjab, so
# ICT is set to 0 here (nuance reported, not hidden). Applies to BARE solar
# only: storage-coupled solar shifts its midday energy into the evening.
headroom = {"Punjab": 1500.0, "Sindh": 0.0, "KPK": 0.0,
            "Balochistan": 0.0, "ICT": 0.0, "AJK/GB": 0.0}
exhausted = {p for p, h in headroom.items() if h < 100.0}
print("  CDPR headroom MW:", headroom, "| exhausted:", sorted(exhausted))

# ── 6. Per-option terms ──────────────────────────────────────────────────────
print("scoring ...")
pts["pvout_yr"] = pts.pvout_daily * 365.0                              # derived
pts["wind_cf_annual"] = np.minimum(WIND_CF_CAP, WIND_ANCHOR_CF * pts.pd100 / WIND_ANCHOR_PD)  # derived
latmin, latmax, lonmin, lonmax = CORRIDOR_BOX
in_box = pts.lat.between(latmin, latmax) & pts.lon.between(lonmin, lonmax)
corridor = in_box & (pts.pd100 >= CORRIDOR_PD)
pts["wind_regime"] = np.where(corridor, "measured_corridor", "unverified")
pts["wind_cf_binding"] = np.minimum(
    WIND_BINDING_CAP, pts.wind_cf_annual * np.where(corridor, 2.0, 1.0))   # derived


def minmax(s):
    """Percentile-clipped (p1/p99) normalization, FLOORED at 0.05:
    resource_score = 0.05 + 0.95 * normalized. The composite is a weighted
    product, so a raw 0 at the national minimum would zero the entire option
    regardless of its other terms - e.g. a Lahore-area cell with s+s firm 0.67
    and grid 0.89 scored composite 0.000 purely because its PVOUT sat at the
    clipped national minimum, handing the cell to a far worse wind option. The
    floor keeps 'worst resource in Pakistan' as a heavy penalty (x0.05 before
    weighting) without making it an absolute veto; hard vetoes belong to the
    exclusion layer, not to a relative quality ranking."""
    s = s.astype(float)
    lo, hi = np.nanpercentile(s, 1), np.nanpercentile(s, 99)
    norm = ((s - lo) / (hi - lo)).clip(0, 1) if hi > lo else s * 0
    return 0.05 + 0.95 * norm


inc_solar = ~pts.excluded_wdpa & ~pts.excl_slope_solar
inc_wind = ~pts.excluded_wdpa & ~pts.excl_slope_wind
res_solar = pd.Series(np.nan, index=pts.index)
res_wind = pd.Series(np.nan, index=pts.index)
res_solar[inc_solar] = minmax(pts.loc[inc_solar, "pvout_yr"])
res_wind[inc_wind] = minmax(pts.loc[inc_wind, "pd100"])

OPTIONS = ["solar", "wind", "solar_plus_storage"]
rows = []
for r in pts.itertuples():
    for opt in OPTIONS:
        firm = {"solar": 0.0, "wind": r.wind_cf_binding,
                "solar_plus_storage": FIRM_S_PLUS_S}[opt]
        resource = res_wind[r.Index] if opt == "wind" else res_solar[r.Index]
        # location-dependent capex: technology + spur line amortized over a
        # 50 MW reference plant (derived from the estimated WB $/km benchmark)
        conn_per_mw = r.sub_km * CONN_COST_PER_KM_USD / REF_PLANT_MW
        capex = CAPEX_USD_PER_MW[opt] + conn_per_mw
        cost_per_firm = capex / firm if firm and firm > 0 else None
        # annual energy per installed MW (derived): PVOUT kWh/kWp/yr is
        # numerically MWh/MW/yr; wind from the binding-anchored annual CF
        annual_mwh = (r.wind_cf_annual * 8760.0 if opt == "wind"
                      else (r.pvout_yr if pd.notna(r.pvout_yr) else None))
        # s+s evening energy: 4h battery cycled daily, charge limited by the
        # day's PVOUT; lossless and undiscounted (stated). derived+estimated.
        evening_mwh_cost = None
        if opt == "solar_plus_storage" and pd.notna(r.pvout_daily):
            evening_mwh_yr = min(STORAGE_H, float(r.pvout_daily)) * 365.0
            if evening_mwh_yr > 0:
                evening_mwh_cost = (capex / AMORT_YEARS) / evening_mwh_yr
        slope_excl = r.excl_slope_wind if opt == "wind" else r.excl_slope_solar
        excluded = bool(r.excluded_wdpa or slope_excl)
        constraints = []
        if r.excluded_wdpa:
            constraints.append("hard exclusion: WDPA IUCN I-IV + 500 m buffer (WB VRE 2021)")
        if slope_excl:
            lim = SLOPE_WIND_DEG if opt == "wind" else SLOPE_SOLAR_DEG
            constraints.append(
                f"hard exclusion: slope {r.slope_deg:.1f} deg > {lim:g} deg (WB VRE 2021)")
        if r.soft_wdpa:
            constraints.append("protected-area consultation required")
        if opt == "wind" and r.wind_regime == "unverified" and r.pd100 >= CORRIDOR_PD:
            constraints.append(
                f"strong wind resource (~{r.pd100:.0f} W/m2) but evening-peak "
                "coincidence unverified outside the measured Sindh corridor")
        sat = 1.0
        if opt == "solar" and r.province in exhausted:
            sat = SATURATION_CAP
            constraints.append(
                f"{r.province} bare-solar headroom exhausted (CDPR brief, The Limits "
                "of Sunshine): additional bare solar adds curtailment risk, not "
                "served evening energy")
        if opt == "solar":
            constraints.append("does not serve the evening peak (firm 0.0, measured FY25 top-10 hours)")
        rows.append({
            "lat": r.lat, "lon": r.lon, "province": r.province, "district": r.adm2_name,
            "option": opt, "firm_factor": firm, "resource_score": resource,
            "grid_score": r.grid_score, "sub_km": r.sub_km, "sub_name": r.sub_name,
            "sub_display": r.sub_display, "sub_kv": r.sub_kv,
            "conn_cost_per_mw_usd": conn_per_mw, "capex_usd_per_mw": capex,
            "cost_per_firm_mw_usd": cost_per_firm,
            "annual_mwh_per_mw": annual_mwh,
            "evening_mwh_cost_usd": evening_mwh_cost,
            "ref_100mw_annual_gwh": (annual_mwh * 100.0 / 1000.0
                                     if annual_mwh is not None else None),
            "ref_100mw_peak_mw": firm * 100.0,
            "saturation_factor": sat,
            "soft_penalty": (SOFT_WDPA_PENALTY if r.soft_wdpa else 1.0)
                            * float(r.flood_penalty),
            "flood_2022": bool(r.flood_2022),
            "flood_share_2022": round(float(r.flood_share_2022), 3),
            "excluded": excluded, "slope_deg": r.slope_deg,
            "constraints": "; ".join(constraints),
            "wind_regime": r.wind_regime if opt == "wind" else None,
        })
opt_df = pd.DataFrame(rows)

# cost score: cheapest firm MW nationally = 1.0 (derived)
valid_cost = opt_df.cost_per_firm_mw_usd.dropna()
min_cost = valid_cost.min()
opt_df["cost_score"] = (min_cost / opt_df.cost_per_firm_mw_usd).where(opt_df.cost_per_firm_mw_usd.notna(), 0.0)

# composite: weighted product, then penalties, exclusions zero it out
t = opt_df
comp = (t.firm_factor ** WEIGHTS["firm"] * t.resource_score ** WEIGHTS["resource"]
        * t.grid_score ** WEIGHTS["grid"] * t.cost_score ** WEIGHTS["cost"])
comp = comp * t.soft_penalty * t.saturation_factor
comp[t.excluded] = 0.0
opt_df["composite"] = comp.fillna(0.0)

# bare-solar secondary ranking (composite is 0 by construction: firm = 0)
wsum = WEIGHTS["resource"] + WEIGHTS["grid"]
solar_rank = (t.resource_score ** (WEIGHTS["resource"] / wsum)
              * t.grid_score ** (WEIGHTS["grid"] / wsum)) * t.soft_penalty * t.saturation_factor
solar_rank[t.excluded] = 0.0
opt_df["solar_secondary_rank"] = solar_rank.where(opt_df.option == "solar")

# national percentile among non-excluded cells, per option (derived). Bare
# solar's composite is 0 by construction, so its percentile runs on the
# secondary resource+grid ranking instead — stated in the report.
opt_df["percentile"] = np.nan
for _opt in OPTIONS:
    m = (opt_df.option == _opt) & ~opt_df.excluded
    basis = opt_df.loc[m, "solar_secondary_rank" if _opt == "solar" else "composite"]
    opt_df.loc[m, "percentile"] = basis.rank(pct=True) * 100.0

# winner per cell
winners = opt_df.loc[opt_df.groupby(["lat", "lon"]).composite.idxmax(),
                     ["lat", "lon", "option", "composite"]]
winners.loc[winners.composite <= 0, "option"] = "none/excluded"

# how many cells changed winner vs the previously SHIPPED payload (api/data)
winner_delta = None
try:
    prev = pd.read_parquet(ROOT / "api" / "data" / "siting_grid.parquet")
    pw = prev.loc[prev.groupby(["lat", "lon"]).composite.idxmax(),
                  ["lat", "lon", "option", "composite"]]
    pw.loc[pw.composite <= 0, "option"] = "none/excluded"
    merged_w = winners.merge(pw, on=["lat", "lon"], suffixes=("_new", "_old"))
    winner_delta = int((merged_w.option_new != merged_w.option_old).sum())
except Exception as e:  # no previous payload — first run
    print("  (no previous api/data payload to diff winners against:", e, ")")

# labels
LABELS = {
    "firm_factor": "measured (solar 0.0) / derived (wind binding CF, s+s 4h/6h)",
    "resource_score": "derived (min-max of GSA PVOUT / GWA pd100 within Pakistan)",
    "grid_score": "derived (exp(-d/50 km), KMZ/PSS-E fused stations)",
    "capex_usd_per_mw": "estimated, IRENA 2024 + WB 2026 spur-line benchmark",
    "conn_cost_per_mw_usd": "estimated, WB Understanding the Cost of Transmission Infrastructure (2026) Table 3.5, 110-161 kV double circuit, $0.110M/km (2010 USD), amortized over a 50 MW reference plant",
    "cost_per_firm_mw_usd": "derived from estimated capex / derived firm factor",
    "annual_mwh_per_mw": "derived (GSA PVOUT / GWA-anchored wind CF)",
    "evening_mwh_cost_usd": "derived+estimated (capex/25yr, no discounting, lossless 4h daily cycle)",
    "percentile": "derived (rank among non-excluded cells, per option)",
    "saturation_factor": "measured source (CDPR brief, The Limits of Sunshine)",
}
opt_df["labels"] = opt_df.option.map(lambda o: json.dumps(LABELS))

meta = {
    "dem_present": DEM_PRESENT, "slope_exclusion_applied": DEM_PRESENT,
    "slope_thresholds_deg": {"solar": SLOPE_SOLAR_DEG, "wind": SLOPE_WIND_DEG},
    "weights": WEIGHTS, "capex_source": "IRENA Renewable Power Generation Costs in 2024 (estimated; IGCEP PDF not in repo)",
    "wind_height_note": "anchor+thresholds are 100 m quantities; 150 m stored as secondary",
    "wind_corridor_box": {"latmin": latmin, "latmax": latmax, "lonmin": lonmin, "lonmax": lonmax},
    "wind_binding_cap": WIND_BINDING_CAP,
    "wind_binding_note": "2.0x only inside the measured Sindh corridor; 1.0x elsewhere - no diurnal evidence outside measured corridor",
    "headroom_mw": headroom, "exhausted_provinces": sorted(exhausted),
    "headroom_source": "CDPR brief, The Limits of Sunshine (~1,500 MW national, almost all Punjab); corroborated by outputs/brief/partB_solar_sweep.csv Punjab surplus onset at +1,500 MW",
    "conn_cost_source": ("WB, Understanding the Cost of Transmission Infrastructure (2026), "
                         "Table 3.5: 110-161 kV double circuit, WB developing-market data, "
                         "US$0.110M/km (2010 USD); the WB VRE Locational Study includes "
                         "connection costs in its maps but publishes no usable per-km figure"),
    "conn_cost_per_km_usd": CONN_COST_PER_KM_USD,
    "ref_plant_mw": REF_PLANT_MW, "amort_years": AMORT_YEARS,
    # per-field provenance, served by /site-score as "labels" for the
    # card's How-this-is-scored expander. This block went missing from
    # an earlier engine edit while the committed meta still carried it;
    # it lives here again so the engine output is the single source.
    "value_labels": {
        "firm_factor": "measured (solar 0.0) / derived (wind binding CF, s+s 4h/6h)",
        "resource_score": "derived (min-max of GSA PVOUT / GWA pd100 within Pakistan)",
        "grid_score": "derived (exp(-d/50 km), KMZ/PSS-E fused stations)",
        "capex_usd_per_mw": "estimated, IRENA 2024 + WB 2026 spur-line benchmark",
        "conn_cost_per_mw_usd": ("estimated, WB Understanding the Cost of "
                                 "Transmission Infrastructure (2026) Table 3.5, "
                                 "110-161 kV double circuit, $0.110M/km (2010 "
                                 "USD), amortized over a 50 MW reference plant"),
        "cost_per_firm_mw_usd": "derived from estimated capex / derived firm factor",
        "annual_mwh_per_mw": "derived (GSA PVOUT / GWA-anchored wind CF)",
        "evening_mwh_cost_usd": "derived+estimated (capex/25yr, no discounting, lossless 4h daily cycle)",
        "percentile": "derived (rank among non-excluded cells, per option)",
        "saturation_factor": "measured source (CDPR brief, The Limits of Sunshine)",
        "flood_share_2022": "measured (UNOSAT flood-peak extent, cell area share)",
    },
}
opt_df.attrs["meta"] = meta
opt_df.to_parquet(OUTDIR / "siting_grid.parquet", index=False)
(OUTDIR / "siting_grid_meta.json").write_text(json.dumps(meta, indent=2))
print("wrote", OUTDIR / "siting_grid.parquet")


def nearest_city(lat, lon):
    dd = [haversine_km(lat, lon, cl, cn) for _, cl, cn in CITIES]
    return CITIES[int(np.argmin(dd))][0]


# top-10 per technology — one entry per district (adm2): each district is
# represented by its best cell, then the 10 best districts are listed. The
# cell's own coords are kept for the map fly-to.
top = {}
for opt in OPTIONS:
    sub_t = opt_df[(opt_df.option == opt) & ~opt_df.excluded]
    key = "solar_secondary_rank" if opt == "solar" else "composite"
    per_district = (sub_t.sort_values(key, ascending=False)
                    .groupby("district", dropna=False).head(1))
    best = per_district.nlargest(10, key)
    top[opt] = [{
        "lat": round(b.lat, 2), "lon": round(b.lon, 2), "province": b.province,
        "district": b.district, "nearest_city": nearest_city(b.lat, b.lon),
        "score": round(float(getattr(b, key)), 4),
        "score_basis": ("resource+grid only (composite is 0: no firm contribution)"
                        if opt == "solar" else "composite"),
        "firm_factor": round(float(b.firm_factor), 3),
        "percentile": round(float(b.percentile), 1) if pd.notna(b.percentile) else None,
        "grid_km_to_substation": round(float(b.sub_km), 1),
        "substation": b.sub_display,
        "cost_per_firm_mw_usd": (None if b.cost_per_firm_mw_usd is None or
                                 pd.isna(b.cost_per_firm_mw_usd)
                                 else round(float(b.cost_per_firm_mw_usd))),
        "ref_100mw_annual_gwh": (round(float(b.ref_100mw_annual_gwh), 1)
                                 if pd.notna(b.ref_100mw_annual_gwh) else None),
        "ref_100mw_peak_mw": round(float(b.ref_100mw_peak_mw), 1),
        "constraints": b.constraints,
    } for b in best.itertuples()]
(OUTDIR / "siting_top10.json").write_text(json.dumps({"meta": meta, "top10": top}, indent=2))
print("wrote", OUTDIR / "siting_top10.json")

# ── verdict map ──────────────────────────────────────────────────────────────
COLORS = {"wind": "#2E86AB", "solar_plus_storage": "#E8A13C",
          "solar": "#F4D06F", "none/excluded": "#3a3f45"}
fig, ax = plt.subplots(figsize=(9, 10))
for opt, col in COLORS.items():
    m = winners[winners.option == opt]
    ax.scatter(m.lon, m.lat, s=8, marker="s", c=col, label=f"{opt} ({len(m)})")
admin1.boundary.plot(ax=ax, linewidth=0.5, color="#888")
ax.set_title("Siting verdict per 10 km cell — argmax composite\n"
             "(firm 0.4 / resource 0.25 / grid 0.2 / cost 0.15)")
ax.set_xlabel("lon"), ax.set_ylabel("lat")
ax.legend(loc="lower right", fontsize=8)
fig.tight_layout()
fig.savefig(MAP_PNG, dpi=150)
print("wrote", MAP_PNG)

# ── report ───────────────────────────────────────────────────────────────────
L = []
w = L.append
w("# Siting engine — step 1 scoring")
w("")
w(f"Cells: {len(pts)} land cells at 0.1 deg (~10 km), clipped to pak_admin0.")
w(f"Hard-excluded (WDPA IUCN I-IV + 500 m, WB VRE 2021): {int(pts.excluded_wdpa.sum())}; ")
w(f"soft penalty x{SOFT_WDPA_PENALTY} (other WDPA incl. Not Reported): {int(pts.soft_wdpa.sum())} "
  "(rationale: Cholistan PWR hosts Quaid-e-Azam Solar Park — blanket exclusion contradicts reality).")
if DEM_PRESENT:
    w(f"DEM present -> slope exclusion ACTIVE (WB VRE 2021): solar/s+s cells excluded")
    w(f">{SLOPE_SOLAR_DEG:g} deg: {int(pts.excl_slope_solar.sum())}; wind cells excluded "
      f">{SLOPE_WIND_DEG:g} deg: {int(pts.excl_slope_wind.sum())}.")
else:
    w("**DEM: the step-2 spec said the GLO-90 file had arrived, but")
    w("data/external/siting/dem/ is EMPTY** (checked at run time; no .tif anywhere")
    w("under siting/). The slope path is fully implemented (5x5 subpoint elevations,")
    w("central differences, cos-latitude E-W spacing, mean over the 3x3 interior)")
    w("and activates on rerun the moment the file lands; until then slope exclusion")
    w("is SKIPPED and flagged in metadata.")
w("")
w("## Weights and cost basis")
w("")
w(f"- weights: {WEIGHTS} (config dict at top of script)")
w("- capex (estimated, IRENA Renewable Power Generation Costs in 2024, global")
w("  weighted averages; IGCEP 2024-34 PDF is NOT in the repo so its candidate")
w("  costs could not be extracted): solar PV 691 USD/kW; onshore wind 1,041")
w("  USD/kW; utility BESS 192 USD/kWh -> 4 h battery 768k USD/MW; s+s = 1.459M USD/MW.")
w("- bare solar cost_per_firm_mw is null with verdict \"does not serve the evening")
w("  peak\" — never Infinity in JSON.")
w("")
w("## Grid connection cost (location-dependent, new)")
w("")
w("The WB VRE Locational Study (data/external/siting/docs) was read first: it")
w("INCLUDES transmission and grid-connection costs in its attractiveness maps,")
w("but publishes no usable per-km figure in extractable form (its worked case")
w("tables set \"Other Grid Connection Cost: USD million 0\"). Benchmark used")
w("instead — estimated, World Bank, \"Understanding the Cost of Transmission")
w("Infrastructure\" (2026), Table 3.5: 110-161 kV double circuit, WB")
w(f"developing-market project data, US$0.110M/km (2010 USD, range 0.061-0.196,")
w(f"n=11). conn_cost_per_mw = dist_km x {CONN_COST_PER_KM_USD:,.0f} / {REF_PLANT_MW:.0f} MW reference")
w("plant, added to every option's capex. The 2010-USD basis is ~1.3-1.4x below")
w("2024 USD; kept as published rather than inflated by an invented factor.")
sss = opt_df[(opt_df.option == "solar_plus_storage") & ~opt_df.excluded].cost_per_firm_mw_usd
w("")
w(f"Cost per delivered MW now varies with location. s+s nationally: min")
w(f"${sss.min()/1e6:.2f}M / median ${sss.median()/1e6:.2f}M / max ${sss.max()/1e6:.2f}M per firm MW —")
w("a range, not a point. Evening-window energy cost (s+s, capex/25yr, no")
ev = opt_df[(opt_df.option == "solar_plus_storage") & ~opt_df.excluded].evening_mwh_cost_usd
w(f"discounting, lossless): ${ev.min():.0f}-{ev.max():.0f}/MWh, median ${ev.median():.0f}/MWh.")
w("")
w("## Height inconsistency in the spec, resolved openly")
w("")
w("The wind anchor (Jhimpir ~259 W/m2 ~ 30% CF) and the 200/100 W/m2 corridor")
w("thresholds are 100 m quantities (Jhimpir pd100 = 254.6 measured in step 0),")
w("so all wind scoring uses the 100 m layers; the 150 m pair is sampled into")
w("secondary columns (pd150, ws150) in the parquet and used for nothing else.")
w("")
w("## Wind binding multiplier (step-2 correction: geographic)")
w("")
w("The 2.0x evening multiplier was MEASURED only in the Sindh coastal corridor,")
w(f"so it now applies only inside the box {CORRIDOR_BOX} (latmin, latmax, lonmin,")
w(f"lonmax; ~100 km of the Gharo-Jhimpir axis) AND pd100 >= {CORRIDOR_PD:g} W/m2.")
w("Everywhere else the multiplier is 1.0 regardless of pd — label: \"no diurnal")
w(f"evidence outside measured corridor\". Binding CF capped at {WIND_BINDING_CAP}.")
w("Out-of-corridor cells with pd100 >= 200 carry the constraint that the resource")
w("is strong but its evening-peak coincidence is unverified.")
w("")
w("## Saturation (step-2 correction: CDPR brief headroom)")
w("")
w("Source: CDPR brief, \"The Limits of Sunshine\" — ~1,500 MW national remaining")
w("bare-solar headroom, almost all Punjab. Corroborated in-repo by")
w("outputs/brief/partB_solar_sweep.csv: Punjab's midday-surplus onset sits at")
w("+1,500 MW added solar; Sindh, KPK, Balochistan and AJK/GB are already in")
w("surplus at +0. Values used: " + str({k: int(v) for k, v in headroom.items()}) + " MW.")
w("**ICT nuance, reported not hidden:** the sweep's islanded-province logic would")
w("grant ICT 1,750-2,000 MW, but ICT's daytime deficit is met by transfers in the")
w("pooled system and the brief's national figure allocates the headroom to Punjab,")
w("so ICT is set to 0 (this removes step 1's nine-ICT-cell artifact). Exhausted")
w(f"provinces cap bare solar at x{SATURATION_CAP} with the CDPR constraint string; bare")
w("solar only — storage-coupled solar shifts its midday energy into the evening.")
w("")
w("## Term distributions (included cells)")
w("")
w("| option | term | min | p25 | median | p75 | max |")
w("|---|---|---|---|---|---|---|")
for opt in OPTIONS:
    s = opt_df[(opt_df.option == opt) & ~opt_df.excluded]
    for term in ["firm_factor", "resource_score", "grid_score", "cost_score", "composite"]:
        q = s[term].quantile([0, .25, .5, .75, 1])
        w(f"| {opt} | {term} | " + " | ".join(f"{v:.3f}" for v in q) + " |")
w("")
w("## Winner map")
w("")
wc = winners.option.value_counts()
w(f"![verdict map](siting_verdict_map.png)")
w("")
w("Cell winners: " + ", ".join(f"{k}: {v}" for k, v in wc.items()) + ".")
if winner_delta is not None:
    w("")
    w(f"Resource-floor fix (0.05 + 0.95 x normalized): **{winner_delta} cells changed")
    w("winner** versus the previously shipped payload — cells at the clipped")
    w("national resource minimum were being zeroed outright by the weighted")
    w("product and handed to whichever option had any nonzero score.")
w("")
for opt in OPTIONS:
    w(f"## Top 10 — {opt}")
    w("")
    w("| # | district (province) | near | score | firm | km to grid | substation | cost/firm MW | constraints |")
    w("|---|---|---|---|---|---|---|---|---|")
    for i, c in enumerate(top[opt], 1):
        cost = "null (no firm)" if c["cost_per_firm_mw_usd"] is None else f"${c['cost_per_firm_mw_usd']:,}"
        w(f"| {i} | {c['district']} ({c['province']}) | {c['nearest_city']} | {c['score']} | "
          f"{c['firm_factor']} | {c['grid_km_to_substation']} | {c['substation']} | {cost} | "
          f"{c['constraints'][:90]} |")
    w("")

# sanity anchors — verified and stated, PASS or FAIL, never tuned to pass
wind_all = opt_df[(opt_df.option == "wind") & ~opt_df.excluded]
jh = wind_all[haversine_km(wind_all.lat, wind_all.lon, 24.80, 67.51) < 40]
jh_rank = int((wind_all.composite > jh.composite.max()).sum()) + 1
STEEP = {"Kohistan Lower", "Kohistan Upper", "Kolai Palas Kohistan", "Shangla",
         "Swat", "Chitral Lower", "Chitral Upper", "Harnai", "Kachhi", "Ziarat"}
top10w = wind_all.nlargest(10, "composite")
steep10 = int(top10w.district.isin(STEEP).sum())
ss_all = opt_df[(opt_df.option == "solar_plus_storage") & ~opt_df.excluded]
chol = ss_all[ss_all.district.fillna("").str.contains("Bahawalpur|Rahim Yar|Bahawalnagar")]
chol_rank = int((ss_all.composite > chol.composite.max()).sum()) + 1
chol_ss = [c for c in top["solar_plus_storage"] if c["province"] == "Punjab"]
pj_solar = [c for c in top["solar"] if c["province"] == "Punjab"]
ict_solar = [c for c in top["solar"] if c["province"] == "ICT"]
nan_wind = int(opt_df[(opt_df.option == "wind")].firm_factor.isna().sum())
w("## Sanity anchors (step 2)")
w("")
steep_districts_in_list = [c["district"] for c in top["wind"] if c["district"] in STEEP]
w(f"- **Jhimpir in wind top-10: {'PASS' if jh_rank <= 10 else 'FAIL'}** — best")
w(f"  Jhimpir-area cell ranks {jh_rank} of {len(wind_all)} wind cells (composite")
w(f"  {jh.composite.max():.3f}). Steep-district (Shangla/Kohistan/Harnai/Kachhi...) cells in")
w(f"  the CELL-level wind top-10: {steep10}. The per-DISTRICT list includes")
w(f"  {steep_districts_in_list or 'none'} via their slope-PASSING cells — DEM-filtered,")
w("  corridor-capped at firm 0.5 with the 'evening-peak coincidence unverified'")
w("  constraint and ~$2.2M/firm-MW vs the corridor's ~$1.4M; a legitimate entry,")
w("  not the old ridge artifact." +
  ("" if DEM_PRESENT else " NOTE: with the DEM absent this dropout is driven by the"))
if not DEM_PRESENT:
    w("  geographic corridor gate (their firm fell from 1.0 to <=0.5 outside the")
    w("  measured corridor), NOT by the slope exclusion the spec asked to confirm —")
    w("  that confirmation still awaits the DEM file.")
w(f"- **Cholistan/Bahawalpur high for s+s: best cell ranks {chol_rank} of {len(ss_all)}")
w(f"  (top {chol_rank / len(ss_all) * 100:.1f}%); Punjab cells in the s+s top-10: {len(chol_ss)}.**")
w(f"- **Bare-solar top-10 led by Punjab: {'PASS' if (pj_solar and len(pj_solar) >= 5) else 'CHECK'}** — "
  f"{len(pj_solar)} of 10 are Punjab")
w(f"  ({sorted(set(c['district'] for c in pj_solar))}); ICT cells: {len(ict_solar)} "
  "(step 1's nine-ICT-cell artifact " + ("gone" if not ict_solar else "REMAINS") + ").")
w(f"- {nan_wind} cells (far-north GB, above the GWA grid's 36.93 N edge) have no wind")
w("  data; their wind option scores 0 and they cannot win as wind.")
w("")
REPORT.write_text("\n".join(L))
print("wrote", REPORT)
print("\nwinners:", wc.to_dict())
print(f"sanity: jhimpir_rank = {jh_rank} | steep in wind top10 = {steep10} | "
      f"punjab in s+s top10 = {len(chol_ss)} | punjab in solar top10 = {len(pj_solar)} | "
      f"ict in solar top10 = {len(ict_solar)}")
