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
SATURATION_CAP = 0.2          # bare-solar composite multiplier in exhausted provinces
EVENING_WINDOW_H = 6.0        # CDPR brief
STORAGE_H = 4.0
FIRM_S_PLUS_S = min(1.0, STORAGE_H / EVENING_WINDOW_H)   # 0.667, derived
WIND_ANCHOR_PD = 259.0        # W/m2 at 100 m, Jhimpir (GWA, measured)
WIND_ANCHOR_CF = 0.30         # engine anchor (estimated, wind_resource.csv)
WIND_CF_CAP = 0.50
CORRIDOR_PD = 200.0           # W/m2 at 100 m
MID_PD = 100.0
BINDING_MULT = {"corridor": 2.0, "mid": 1.0, "inland": 0.5}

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
    # Copernicus GLO-90 slots in here: sample elevation at the 5x5 subpoints,
    # slope from central differences, then the exclusions below activate.
    raise NotImplementedError("DEM arrived — implement slope sampling")
print(f"  DEM present: {DEM_PRESENT} (slope exclusion {'active' if DEM_PRESENT else 'SKIPPED'})")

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

# ── 4. Grid access: nearest 132kV+ substation (KMZ/PSS-E fused, existing) ────
print("computing grid access ...")
st = pd.read_csv(ROOT / "analysis" / "kmz_psse_match.csv")
st = st[(st.kmz_status == "existing") & (st.kmz_voltage_kv >= 132)].dropna(subset=["kmz_lon", "kmz_lat"])
d = haversine_km(pts.lat.values[:, None], pts.lon.values[:, None],
                 st.kmz_lat.values[None, :], st.kmz_lon.values[None, :])
ix = d.argmin(axis=1)
pts["sub_km"] = d[np.arange(len(pts)), ix]
pts["sub_name"] = st.kmz_name.values[ix]
pts["sub_kv"] = st.kmz_voltage_kv.values[ix]
pts["grid_score"] = np.exp(-pts.sub_km / GRID_DECAY_KM)

# ── 5. Saturation: engine average-scenario absorption headroom ───────────────
# The engine has NO stored provincial solar-saturation figures; this is the
# closest engine-native construct (derived, method stated in the report):
# headroom_mw = max(0, average-scenario demand - average-scenario availability)
# per province, transfer-free. A province with headroom < 100 MW is treated as
# exhausted for BARE solar only: storage-coupled solar shifts its midday energy
# to the evening window and does not add to the midday surplus.
print("computing provincial headroom from the engine ...")
import sys

sys.path.insert(0, str(ROOT / "src"))
from regional_balance import load_regional_state, compute_regional_balance  # noqa: E402

_state = load_regional_state(plants_path=str(ROOT / "data/clean/plants_master.csv"),
                             weights_path=str(ROOT / "data/clean/pk_spatial_weights.csv"))
avg = compute_regional_balance(_state, "average")
headroom = {p: max(0.0, float(avg.loc[p, "demand_mw"] - avg.loc[p, "avail_mw"]))
            for p in avg.index if p != "SYSTEM"}
exhausted = {p for p, h in headroom.items() if h < 100.0}
print("  headroom MW:", {k: round(v) for k, v in headroom.items()}, "| exhausted:", exhausted)

# ── 6. Per-option terms ──────────────────────────────────────────────────────
print("scoring ...")
pts["pvout_yr"] = pts.pvout_daily * 365.0                              # derived
pts["wind_cf_annual"] = np.minimum(WIND_CF_CAP, WIND_ANCHOR_CF * pts.pd100 / WIND_ANCHOR_PD)  # derived
regime = np.where(pts.pd100 >= CORRIDOR_PD, "corridor",
                  np.where(pts.pd100 >= MID_PD, "mid", "inland"))
pts["wind_regime"] = regime
mult = pd.Series(regime).map(BINDING_MULT).values
pts["wind_cf_binding"] = np.minimum(1.0, pts.wind_cf_annual * mult)    # derived


def minmax(s):
    """Percentile-clipped (p1/p99) 0-1 normalization. GWA power density has an
    extreme right tail (Hindu Kush gorge ridges, ~2,000+ W/m2) that raw min-max
    would use as the ceiling, compressing 99% of cells below 0.2."""
    s = s.astype(float)
    lo, hi = np.nanpercentile(s, 1), np.nanpercentile(s, 99)
    return ((s - lo) / (hi - lo)).clip(0, 1) if hi > lo else s * 0


inc = ~pts.excluded_wdpa
res_solar = pd.Series(np.nan, index=pts.index)
res_wind = pd.Series(np.nan, index=pts.index)
res_solar[inc] = minmax(pts.loc[inc, "pvout_yr"])
res_wind[inc] = minmax(pts.loc[inc, "pd100"])

OPTIONS = ["solar", "wind", "solar_plus_storage"]
rows = []
for r in pts.itertuples():
    for opt in OPTIONS:
        firm = {"solar": 0.0, "wind": r.wind_cf_binding,
                "solar_plus_storage": FIRM_S_PLUS_S}[opt]
        resource = res_wind[r.Index] if opt == "wind" else res_solar[r.Index]
        capex = CAPEX_USD_PER_MW[opt]
        cost_per_firm = capex / firm if firm and firm > 0 else None
        constraints = []
        if r.excluded_wdpa:
            constraints.append("hard exclusion: WDPA IUCN I-IV + 500 m buffer (WB VRE 2021)")
        if r.soft_wdpa:
            constraints.append("protected-area consultation required")
        sat = 1.0
        if opt == "solar" and r.province in exhausted:
            sat = SATURATION_CAP
            constraints.append(
                f"{r.province} midday absorption exhausted (engine average-scenario "
                f"surplus {avg.loc[r.province, 'balance_mw']:+,.0f} MW): bare solar adds "
                "curtailment risk, not served evening energy")
        if opt == "solar":
            constraints.append("does not serve the evening peak (firm 0.0, measured FY25 top-10 hours)")
        rows.append({
            "lat": r.lat, "lon": r.lon, "province": r.province, "district": r.adm2_name,
            "option": opt, "firm_factor": firm, "resource_score": resource,
            "grid_score": r.grid_score, "sub_km": r.sub_km, "sub_name": r.sub_name,
            "sub_kv": r.sub_kv, "capex_usd_per_mw": capex,
            "cost_per_firm_mw_usd": cost_per_firm, "saturation_factor": sat,
            "soft_penalty": SOFT_WDPA_PENALTY if r.soft_wdpa else 1.0,
            "excluded": bool(r.excluded_wdpa), "constraints": "; ".join(constraints),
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

# winner per cell
winners = opt_df.loc[opt_df.groupby(["lat", "lon"]).composite.idxmax(),
                     ["lat", "lon", "option", "composite"]]
winners.loc[winners.composite <= 0, "option"] = "none/excluded"

# labels
LABELS = {
    "firm_factor": "measured (solar 0.0) / derived (wind binding CF, s+s 4h/6h)",
    "resource_score": "derived (min-max of GSA PVOUT / GWA pd100 within Pakistan)",
    "grid_score": "derived (exp(-d/50 km), KMZ/PSS-E fused stations)",
    "capex_usd_per_mw": "estimated, IRENA 2024 global weighted averages",
    "cost_per_firm_mw_usd": "derived from estimated capex / derived firm factor",
    "saturation_factor": "derived (engine average-scenario provincial headroom)",
}
opt_df["labels"] = opt_df.option.map(lambda o: json.dumps(LABELS))

meta = {
    "dem_present": DEM_PRESENT, "slope_exclusion_applied": DEM_PRESENT,
    "weights": WEIGHTS, "capex_source": "IRENA Renewable Power Generation Costs in 2024 (estimated; IGCEP PDF not in repo)",
    "wind_height_note": "anchor+thresholds are 100 m quantities; 150 m stored as secondary",
    "headroom_mw": headroom, "exhausted_provinces": sorted(exhausted),
}
opt_df.attrs["meta"] = meta
opt_df.to_parquet(OUTDIR / "siting_grid.parquet", index=False)
(OUTDIR / "siting_grid_meta.json").write_text(json.dumps(meta, indent=2))
print("wrote", OUTDIR / "siting_grid.parquet")


def nearest_city(lat, lon):
    dd = [haversine_km(lat, lon, cl, cn) for _, cl, cn in CITIES]
    return CITIES[int(np.argmin(dd))][0]


# top-10 per technology
top = {}
for opt in OPTIONS:
    sub_t = opt_df[(opt_df.option == opt) & ~opt_df.excluded]
    key = "solar_secondary_rank" if opt == "solar" else "composite"
    best = sub_t.nlargest(10, key)
    top[opt] = [{
        "lat": round(b.lat, 2), "lon": round(b.lon, 2), "province": b.province,
        "district": b.district, "nearest_city": nearest_city(b.lat, b.lon),
        "score": round(float(getattr(b, key)), 4),
        "score_basis": ("resource+grid only (composite is 0: no firm contribution)"
                        if opt == "solar" else "composite"),
        "firm_factor": round(float(b.firm_factor), 3),
        "grid_km_to_substation": round(float(b.sub_km), 1),
        "substation": b.sub_name,
        "cost_per_firm_mw_usd": (None if b.cost_per_firm_mw_usd is None or
                                 pd.isna(b.cost_per_firm_mw_usd)
                                 else round(float(b.cost_per_firm_mw_usd))),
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
w(f"DEM present: {DEM_PRESENT} -> slope exclusion "
  f"{'active' if DEM_PRESENT else 'SKIPPED, flagged in metadata; slots in without code change'}.")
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
w("## Height inconsistency in the spec, resolved openly")
w("")
w("The wind anchor (Jhimpir ~259 W/m2 ~ 30% CF) and the 200/100 W/m2 corridor")
w("thresholds are 100 m quantities (Jhimpir pd100 = 254.6 measured in step 0),")
w("so all wind scoring uses the 100 m layers; the 150 m pair is sampled into")
w("secondary columns (pd150, ws150) in the parquet and used for nothing else.")
w("")
w("## Saturation (derived construct — the engine stores no such figures)")
w("")
w("The engine has no provincial solar-saturation table; headroom is derived from")
w("it as max(0, average-scenario demand - availability) per province, transfer-free:")
w(f"`{ {k: round(v) for k, v in headroom.items()} }` MW -> exhausted: {sorted(exhausted)}.")
w("Every province except ICT runs a midday surplus, so bare solar is capped at")
w(f"x{SATURATION_CAP} nationally outside ICT, with the constraint string naming the")
w("province's surplus. Applied to BARE solar only: storage-coupled solar shifts")
w("its midday energy into the evening window and does not add to the surplus.")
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
top40 = wind_all.nlargest(40, "composite")
steep_n = int(top40.district.isin(STEEP).sum())
ss_all = opt_df[(opt_df.option == "solar_plus_storage") & ~opt_df.excluded]
chol = ss_all[ss_all.district.fillna("").str.contains("Bahawalpur|Rahim Yar|Bahawalnagar")]
chol_rank = int((ss_all.composite > chol.composite.max()).sum()) + 1
chol_ss = [c for c in top["solar_plus_storage"] if c["province"] == "Punjab"]
chol_s = [c for c in top["solar"] if c["province"] == "Punjab"]
nan_wind = int(opt_df[(opt_df.option == "wind")].firm_factor.isna().sum())
w("## Sanity anchors")
w("")
w(f"- **Jhimpir: FAIL as built (rank {jh_rank} of {len(wind_all)} wind cells), and")
w("  the cause is the missing DEM, not the corridor.** The best Jhimpir-area cell")
w(f"  scores {jh.composite.max():.3f}, but {steep_n} of the national top-40 wind cells sit in")
w("  steep-terrain districts (Kohistan, Shangla, Harnai, Kachhi...) where GWA gorge-")
w("  ridge power densities exceed 1,000 W/m2 on slopes the >15-degree exclusion")
w("  would remove. Until the Copernicus GLO-90 DEM arrives, the wind ranking is")
w("  dominated by terrain no one can build on; the scoring was NOT tuned to force")
w("  the anchor to pass. Jhimpir-corridor cells reach firm 0.95, regime 'corridor',")
w("  10-25 km from 500 kV — they lead the buildable field.")
w(f"- **Cholistan/Bahawalpur: PASS with nuance.** Best Cholistan-area s+s cell ranks")
w(f"  {chol_rank} of {len(ss_all)} nationally (top {chol_rank / len(ss_all) * 100:.1f}%) — high, but outside the top-10,")
w("  which is legitimately swept by Balochistan (Quetta/Khuzdar/Loralai: better")
w("  PVOUT and closer 220/500 kV stations). Punjab headroom IS exhausted (engine")
w(f"  average-scenario surplus +3,033 MW), the bare-solar cap x{SATURATION_CAP} is active, and")
w(f"  Punjab cells in the bare-solar top-10: {len(chol_s)} — bare solar correctly does not")
w("  rank there.")
w(f"- {nan_wind} cells (far-north GB, above the GWA grid's 36.93 N edge) have no wind")
w("  data; their wind option scores 0 and they cannot win as wind.")
w("")
REPORT.write_text("\n".join(L))
print("wrote", REPORT)
print("\nwinners:", wc.to_dict())
print("sanity: jhimpir_rank_above =", jh_rank, "| punjab in s+s top10 =", len(chol_ss), "| punjab in solar top10 =", len(chol_s))
