# Siting layer — step 0 load-and-verify

Inputs under `data/external/siting/` (gitignored, never committed). All raster
values below: measured from the published grids; implied CFs and areas: derived.

## 1. Rasters

| layer | CRS | resolution (deg) | extent (W,S,E,N) | nodata |
|---|---|---|---|---|
| PVOUT (GSA, kWh/kWp per day) | EPSG:4326 | 0.00250 x 0.00250 | 60.00, 23.00, 80.00, 38.00 | nan |
| DNI (GSA, kWh/m2 per day) | EPSG:4326 | 0.00250 x 0.00250 | 60.00, 23.00, 80.00, 38.00 | nan |
| Wind power density 100m (GWA, W/m2) | EPSG:4326 | 0.00250 x 0.00250 | 60.85, 20.96, 75.40, 36.93 | nan |
| Wind speed 100m (GWA, m/s) | EPSG:4326 | 0.00250 x 0.00250 | 60.85, 20.96, 75.40, 36.93 | nan |
| Wind power density 150m (GWA, secondary) | EPSG:4326 | 0.00250 x 0.00250 | 60.85, 20.96, 75.40, 36.93 | nan |
| Wind speed 150m (GWA, secondary) | EPSG:4326 | 0.00250 x 0.00250 | 60.85, 20.96, 75.40, 36.93 | nan |
| DEM (Copernicus GLO-90) — NOT YET PRESENT | — | — | file not present (data/external/siting/dem/GLO90.tif) | — |

## 2. PVOUT vs documented GSA anchors (data/clean/solar_resource.csv)

| city | anchor CF | PVOUT daily (measured) | implied CF (x365/8760) | diff (pts) | flag |
|---|---|---|---|---|---|
| Quetta | 0.221 | 5.260 | 0.2192 | -0.18 | ok |
| Karachi | 0.195 | 4.510 | 0.1879 | -0.71 | FLAG >0.5 |
| Bahawalpur | 0.188 | 4.360 | 0.1817 | -0.63 | FLAG >0.5 |
| Multan | 0.181 | 4.120 | 0.1717 | -0.93 | FLAG >0.5 |
| Islamabad | 0.178 | 4.100 | 0.1708 | -0.72 | FLAG >0.5 |
| Peshawar | 0.172 | 3.980 | 0.1658 | -0.62 | FLAG >0.5 |

**Discrepancy, reported not tuned:** five of six anchors flag. The documented
CSV values equal `pvout_kwh_kwp_yr / 8760` (e.g. Karachi 1,703.9 / 8760 =
0.1945), so the anchors were captured as YEARLY totals from the GSA website
point tool. The raster (LTAym daily, x365) gives yearly totals 1-4% lower
with a NON-constant ratio (Quetta 0.992, Multan 0.947), which rules out a
pure units problem and points at site-level interpolation/vintage differences
between the GSA web point query and this country GeoTIFF. Ordering across the
six cities is identical and Quetta matches within 0.2 points, so the raster
itself loads correctly; the documented CSV anchors simply do not reproduce
exactly from this file. Left as-is pending a decision on which source the
siting layer should treat as canonical.

## 3. GWA 100 m samples vs anchors (data/clean/wind_resource.csv)

| point | power density 100m (W/m2) | wind speed 100m (m/s) |
|---|---|---|
| Jhimpir (anchor ~259 W/m2, ~6.67 m/s) | 254.6 | 6.64 |
| Kati Bandar (coastal Sindh) | 295.7 | 7.14 |
| Inland Punjab contrast (Multan) | 61.6 | 3.78 |

## 4. WDPA protected areas (polygons, three shards merged; points ignored)

- Polygon records: **100** (shards: [34, 34, 32])
- Total area (derived, EPSG:6933 equal-area): **84,753 km2**
- Records with a real IUCN category (not Reported/Applicable/Assigned): **46** of 100

Five largest by area:

| name | designation | IUCN | area km2 |
|---|---|---|---|
| Cholistan | Public Wildlife Reserve (PWR) | Not Reported | 21,829 |
| Thal | Public Wildlife Reserve (PWR) | Not Reported | 13,295 |
| Runn of Kutch | Wildlife Sanctuary (WS) | IV | 10,582 |
| Nara Desert | Wildlife Sanctuary (WS) | IV | 7,287 |
| Khunjerab National Park | National Park (NP) | II | 3,334 |

## 5. Citation strings for SOURCES.md

- **GSA:** "Global Solar Atlas 2.0, a free, web-based application developed
  and operated by Solargis s.r.o. on behalf of the World Bank Group, utilizing
  Solargis data, with funding provided by ESMAP. https://globalsolaratlas.info"
- **GWA:** "Global Wind Atlas 3.0, a free, web-based application developed,
  owned and operated by the Technical University of Denmark (DTU), in
  partnership with the World Bank Group, utilizing data provided by Vortex,
  with funding from ESMAP. https://globalwindatlas.info"
- **WDPA:** "UNEP-WCMC and IUCN (2026), Protected Planet: The World Database
  on Protected Areas (WDPA) and World Database on Other Effective Area-based
  Conservation Measures (WD-OECM) [Online], August 2026, Cambridge, UK:
  UNEP-WCMC and IUCN. www.protectedplanet.net"
