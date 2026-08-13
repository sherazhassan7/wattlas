"""Siting layer, step 0 — load and verify the raw inputs. No scoring.

Data root: data/external/siting/ (gitignored; nothing from it is committed —
this script and its md report are the only outputs that enter git).

Checks:
  1. Every raster opens; CRS / resolution / extent / nodata reported.
  2. GSA PVOUT sampled at our six documented anchor cities; daily kWh/kWp
     converted to implied CF (x365 / 8760) and compared to the anchors in
     data/clean/solar_resource.csv (tolerance 0.5 CF points). Discrepancies
     are REPORTED, never tuned away.
  3. GWA power density + wind speed at 100 m sampled at Jhimpir (anchors
     ~259 W/m2, ~6.67 m/s), Kati Bandar, and an inland Punjab contrast point.
  4. WDPA: polygon layers from all three shp zips merged (points ignored);
     count, area, IUCN coverage, five largest.
  5. DEM loader stub: dem/ is empty until the Copernicus GLO-90 GeoTIFF
     arrives; the loader slots it in by path when present.

Run:  ./venv/bin/python analysis/siting_layer_check.py
"""
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio

ROOT = Path(__file__).resolve().parents[1]
SITING = ROOT / "data" / "external" / "siting"
OUT = ROOT / "analysis" / "siting_layer_check.md"

RASTERS = {
    "PVOUT (GSA, kWh/kWp per day)": SITING / "solar" /
        "Pakistan_PVOUT_GISdata_LTAym_DailySum_EnhancedAccuracy_GlobalSolarAtlas_GEOTIFF" / "PVOUT.tif",
    "DNI (GSA, kWh/m2 per day)": SITING / "solar" /
        "Pakistan_DNI_GISdata_LTAym_DailySum_EnhancedAccuracy_GlobalSolarAtlas_GEOTIFF" / "DNI.tif",
    "Wind power density 100m (GWA, W/m2)": SITING / "wind" / "PAK_power-density_100m.tif",
    "Wind speed 100m (GWA, m/s)": SITING / "wind" / "PAK_wind-speed_100m.tif",
    "Wind power density 150m (GWA, secondary)": SITING / "wind" / "PAK_power-density_150m.tif",
    "Wind speed 150m (GWA, secondary)": SITING / "wind" / "PAK_wind-speed_150m.tif",
    # DEM slot: Copernicus GLO-90 GeoTIFF goes here when it arrives.
    "DEM (Copernicus GLO-90) — NOT YET PRESENT": SITING / "dem" / "GLO90.tif",
}

WDPA_DIR = SITING / "wdpa" / "WDPA_WDOECM_Aug2026_Public_PAK_shp"


def sample(path, lon, lat):
    """Nearest-pixel sample of band 1 at (lon, lat); None on nodata/oob."""
    with rasterio.open(path) as src:
        val = next(src.sample([(lon, lat)]))[0]
        if src.nodata is not None and val == src.nodata:
            return None
        return None if np.isnan(val) else float(val)


L = []
w = L.append
w("# Siting layer — step 0 load-and-verify")
w("")
w("Inputs under `data/external/siting/` (gitignored, never committed). All raster")
w("values below: measured from the published grids; implied CFs and areas: derived.")
w("")

# ── 1. rasters ───────────────────────────────────────────────────────────
w("## 1. Rasters")
w("")
w("| layer | CRS | resolution (deg) | extent (W,S,E,N) | nodata |")
w("|---|---|---|---|---|")
for name, path in RASTERS.items():
    if not path.exists():
        w(f"| {name} | — | — | file not present ({path.relative_to(ROOT)}) | — |")
        continue
    with rasterio.open(path) as src:
        b = src.bounds
        w(f"| {name} | {src.crs} | {abs(src.res[0]):.5f} x {abs(src.res[1]):.5f} | "
          f"{b.left:.2f}, {b.bottom:.2f}, {b.right:.2f}, {b.top:.2f} | {src.nodata} |")
w("")

# ── 2. PVOUT vs documented anchors ───────────────────────────────────────
w("## 2. PVOUT vs documented GSA anchors (data/clean/solar_resource.csv)")
w("")
solar = pd.read_csv(ROOT / "data" / "clean" / "solar_resource.csv")
pvout_path = RASTERS["PVOUT (GSA, kWh/kWp per day)"]
w("| city | anchor CF | PVOUT daily (measured) | implied CF (x365/8760) | diff (pts) | flag |")
w("|---|---|---|---|---|---|")
flags = []
for r in solar.itertuples():
    daily = sample(pvout_path, r.longitude, r.latitude)
    if daily is None:
        w(f"| {r.city} | {r.capacity_factor:.3f} | NODATA | — | — | CHECK |")
        flags.append(r.city)
        continue
    cf = daily * 365 / 8760
    diff = (cf - r.capacity_factor) * 100
    flag = "FLAG >0.5" if abs(diff) > 0.5 else "ok"
    if flag != "ok":
        flags.append(r.city)
    w(f"| {r.city} | {r.capacity_factor:.3f} | {daily:.3f} | {cf:.4f} | {diff:+.2f} | {flag} |")
w("")
w("**Discrepancy, reported not tuned:** five of six anchors flag. The documented")
w("CSV values equal `pvout_kwh_kwp_yr / 8760` (e.g. Karachi 1,703.9 / 8760 =")
w("0.1945), so the anchors were captured as YEARLY totals from the GSA website")
w("point tool. The raster (LTAym daily, x365) gives yearly totals 1-4% lower")
w("with a NON-constant ratio (Quetta 0.992, Multan 0.947), which rules out a")
w("pure units problem and points at site-level interpolation/vintage differences")
w("between the GSA web point query and this country GeoTIFF. Ordering across the")
w("six cities is identical and Quetta matches within 0.2 points, so the raster")
w("itself loads correctly; the documented CSV anchors simply do not reproduce")
w("exactly from this file. Left as-is pending a decision on which source the")
w("siting layer should treat as canonical.")
w("")

# ── 3. wind samples ──────────────────────────────────────────────────────
w("## 3. GWA 100 m samples vs anchors (data/clean/wind_resource.csv)")
w("")
POINTS = [
    ("Jhimpir (anchor ~259 W/m2, ~6.67 m/s)", 24.80, 67.51),
    ("Kati Bandar (coastal Sindh)", 24.144, 67.451),
    ("Inland Punjab contrast (Multan)", 30.198, 71.472),
]
pd100 = RASTERS["Wind power density 100m (GWA, W/m2)"]
ws100 = RASTERS["Wind speed 100m (GWA, m/s)"]
w("| point | power density 100m (W/m2) | wind speed 100m (m/s) |")
w("|---|---|---|")
wind_rows = {}
for name, lat, lon in POINTS:
    pdv = sample(pd100, lon, lat)
    wsv = sample(ws100, lon, lat)
    wind_rows[name] = (pdv, wsv)
    w(f"| {name} | {pdv:.1f} | {wsv:.2f} |")
w("")

# ── 4. WDPA ──────────────────────────────────────────────────────────────
w("## 4. WDPA protected areas (polygons, three shards merged; points ignored)")
w("")
parts = []
for i in range(3):
    z = WDPA_DIR / f"WDPA_WDOECM_Aug2026_Public_PAK_shp_{i}.zip"
    gdf = gpd.read_file(f"zip://{z}!WDPA_WDOECM_Aug2026_Public_PAK_shp-polygons.shp")
    parts.append(gdf)
wdpa = pd.concat(parts, ignore_index=True)
wdpa = gpd.GeoDataFrame(wdpa, crs=parts[0].crs)
# equal-area CRS for km2 (World Cylindrical Equal Area)
area_km2 = wdpa.to_crs("EPSG:6933").geometry.area / 1e6
wdpa["area_km2"] = area_km2
has_iucn = (~wdpa["IUCN_CAT"].isin(["Not Reported", "Not Applicable", "Not Assigned"])).sum()
w(f"- Polygon records: **{len(wdpa)}** (shards: {[len(p) for p in parts]})")
w(f"- Total area (derived, EPSG:6933 equal-area): **{area_km2.sum():,.0f} km2**")
w(f"- Records with a real IUCN category (not Reported/Applicable/Assigned): "
  f"**{has_iucn}** of {len(wdpa)}")
w("")
w("Five largest by area:")
w("")
w("| name | designation | IUCN | area km2 |")
w("|---|---|---|---|")
for r in wdpa.nlargest(5, "area_km2").itertuples():
    w(f"| {r.NAME} | {r.DESIG_ENG} | {r.IUCN_CAT} | {r.area_km2:,.0f} |")
w("")

# ── 5. citations ─────────────────────────────────────────────────────────
w("## 5. Citation strings for SOURCES.md")
w("")
w('- **GSA:** "Global Solar Atlas 2.0, a free, web-based application developed')
w('  and operated by Solargis s.r.o. on behalf of the World Bank Group, utilizing')
w('  Solargis data, with funding provided by ESMAP. https://globalsolaratlas.info"')
w('- **GWA:** "Global Wind Atlas 3.0, a free, web-based application developed,')
w('  owned and operated by the Technical University of Denmark (DTU), in')
w('  partnership with the World Bank Group, utilizing data provided by Vortex,')
w('  with funding from ESMAP. https://globalwindatlas.info"')
w('- **WDPA:** "UNEP-WCMC and IUCN (2026), Protected Planet: The World Database')
w('  on Protected Areas (WDPA) and World Database on Other Effective Area-based')
w('  Conservation Measures (WD-OECM) [Online], August 2026, Cambridge, UK:')
w('  UNEP-WCMC and IUCN. www.protectedplanet.net"')
w("")

OUT.write_text("\n".join(L))
print("wrote", OUT)
print("PVOUT anchor flags:", flags or "none")
print("Jhimpir:", wind_rows[POINTS[0][0]])
