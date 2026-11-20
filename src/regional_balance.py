"""
regional_balance.py - Step 9b: Province-level zonal energy balance + scenario engine

REFRAME (replaces Step 9 component-based model)
-----------------------------------------------
The 360 OSM graph components are a DATA ARTIFACT - missing lines in the OSM export,
not real electrical islands. Pakistan runs as ONE synchronous AC grid (NTDC backbone +
K-Electric in Karachi, synchronized since 2009). Modeling balance per OSM component
incorrectly stranded generation: Multan solar and Jhimpir wind showed "no backbone
impact" only because they landed in disconnected graph fragments, not for any physical
reason. This step corrects that.

METHOD: ZONAL ENERGY BALANCE - two simultaneous views
------------------------------------------------------
For every scenario, two views are computed:

  PROVINCE VIEW: Each province's own generation availability vs. its allocated share
    of national demand. Does NOT assume inter-provincial transfer. Reveals which
    provinces are structurally long or short on generation.

  SYSTEM VIEW: National sum of all available generation vs. national demand total.
    Explicitly labeled: "assumes Pakistan is one interconnected synchronous grid;
    inter-provincial transfer is not power-flow-validated."

WHAT THIS MODEL CANNOT SHOW
----------------------------
• Within-province line congestion - whether Ghazi-Barotha (KPK border) can deliver
  to Lahore within Punjab requires AC power-flow with line impedances (Step 10).
• Inter-provincial transfer limits - Guddu→Muzaffargarh 500 kV has finite capacity.
  The System View assumes unconstrained transfer. This is an upper-bound assumption.
• T&D losses: ~18% nationally (PER-2025 p.19) - not applied here.
• Merit-order dispatch.

PROVINCIAL DEMAND SHARES
--------------------------
Source: PTGM 2015 city-population spatial weights (272 cities, 43.3M people),
assigned to provinces by coordinate. Labeled: "estimated - PTGM 2015 population proxy."
Cross-check: K-Electric (Karachi, Sindh) peak FY24-25 medium scenario = 4,290 MW =
14.7% of the 29,201 MW national peak (FY25 NPCC max; KE anchor: IGCEP-2024 Table 4-7,
measured). Our model's Sindh share will be higher than 14.7% because PTGM captures all
of Sindh (not just Karachi),
and because Karachi's large population doesn't translate linearly to per-MW demand.
No DISCO-wise provincial GWh splits were available in our extracted data.

AVAILABILITY FACTORS: same as Step 8 - labeled as assumptions, with one measured
exception: peak.solar = 0.00 (NPCC grid-solar output is 0.0 MW at the FY25 ~23:00
binding hours; the peak scenario models the evening peak).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd

# Repo root: file reads below must not depend on the process working
# directory (the Docker image runs uvicorn from /app; scripts run anywhere).
_REPO_ROOT = Path(__file__).resolve().parent.parent

# ══════════════════════════════════════════════════════════════════════════
# CONSTANTS
# ══════════════════════════════════════════════════════════════════════════

PROVINCES = ["Punjab", "Sindh", "KPK", "Balochistan", "ICT", "AJK/GB"]

# ── K-Electric anchors (used in the night_peak total and as cross-checks) ────
# KE summer peak: measured reference figure from IGCEP-2024 Table 4-7 (p.33),
# FY24-25 medium scenario ("NTDC=25,579 + KE=4,290") - pk_demand_reference.csv.
KE_PEAK_FY2425_MW = 4_290
KE_SOURCE = "IGCEP-2024 Table 4-7, K-Electric FY24-25 medium scenario peak"

# Winter-evening / summer-peak ratio: ~0.60, implied by TSEP-2024 p.49
# Table 5-8 (Jan-2027 NTDC+DISCOs 15,927 MW vs July-2026 summer ~26-27 GW) -
# recorded as winter_peak_fraction_of_summer in pk_demand_reference.csv.
KE_WINTER_RATIO = 0.60

# DERIVED ESTIMATE - NOT MEASURED. TSEP's Jan-2027 winter-evening case
# excludes K-Electric, but our provincial demand shares (PTGM) include
# Karachi. To keep the total and the shares consistent, a KE winter-evening
# component is DERIVED from two cited anchors and added to the total:
#     KE winter evening ≈ KE summer peak (IGCEP-2024 T4-7, 4,290 MW)
#                         × winter/summer ratio (TSEP-2024-implied, 0.60)
#                       = 2,574 MW
# Anchor choice: the FY24-25 medium-scenario peak (4,290) is used because
# its vintage sits closest to the Jan-2027 TSEP case and it is the
# engine's established KE anchor. The FY22-23 ACTUAL KE peak is 3,654 MW
# (pk_demand_reference.csv, IGCEP Table 4-5) and would give 2,192 MW -
# i.e. the derived component carries roughly ±400 MW anchor sensitivity.
# The national winter/summer ratio is applied to KE for lack of a
# KE-specific winter figure; Karachi's milder winters may make the true
# ratio lower. Labeled "derived estimate" everywhere the total is shown.
KE_NIGHT_PEAK_MW = round(KE_PEAK_FY2425_MW * KE_WINTER_RATIO)   # 2,574

DEMAND_SCENARIOS: dict[str, dict] = {
    # FY25 refresh (demand only; fleet/derating untouched). Basis = NPCC
    # "computed demand" (served + load-management estimate) - the same series
    # PER-2025 p.36 reported as 30,150 MW for FY24 (npcc_hourly.csv holds
    # 30,150.274 at 2023-08-22 14:00; the old label's "Aug-2024" was misdated).
    # FY2024-25 max on this series: 29,201 MW at 2025-06-20 23:00.
    # SIR-2025 p.193's max-day profile (22-Jul-2024, 28,837 MW) matches this
    # series to the MW but predates the Jun-2025 peak; SIR-2025 p.194's
    # month-wise table (28,306 MW, Jul) is demand MET - a lower, served basis.
    # The binding hour is ~23:00: rooftop solar has pushed the net system peak
    # into the evening (47 of the FY25 top-50 demand hours fall 19:00–01:00).
    # The scenario therefore models the EVENING peak - solar availability 0.00
    # (measured: NPCC grid-solar output is 0.0 MW in all top-10 FY25 demand
    # hours) and a 33°C reference temperature (derived - see SCENARIO_REF_TEMP).
    "peak": {
        "mw":   29_201,
        "label": ("measured: NPCC hourly computed demand (permissioned, via "
                  "ISMO), FY2024-25 max, 20-Jun-2025 23:00; same basis as "
                  "PER-2025's FY24 figure (30,150 MW); corroborated by "
                  "SIR-2025 p.193 (22-Jul-2024 hour matches series exactly)"),
        "time":  "summer evening peak ~23:00 (Jun)",
    },
    # The monsoon moment of the worst-case climate year: the FY25 August
    # binding hour, 2024-08-01 00:00 on the same NPCC series (27,132 MW).
    # Hydro and wind availability for this scenario are the MEASURED
    # output at that hour over fleet capacity (hydel 7,200/12,867 = 0.560,
    # wind 960/1,842 = 0.521); solar measured 0 (dark). Thermal and
    # nuclear keep the peak-scenario assumptions.
    "august_peak": {
        "mw":   27_132,
        "label": ("measured: NPCC hourly computed demand (permissioned, via "
                  "ISMO), FY2025 August max, 01-Aug-2024 00:00; hydro and "
                  "wind availability measured at the same hour"),
        "time":  "August evening/midnight peak (monsoon)",
    },
    "night_peak": {
        "mw":   15_927 + KE_NIGHT_PEAK_MW,   # 18,501 - KE-inclusive
        "label": ("planning model + derived estimate: TSEP-2024 p.49 "
                  "Table 5-8 Jan-2027 NTDC+DISCOs winter-evening load-flow "
                  "(15,927 MW, excludes KE) + derived KE winter-evening "
                  f"component {KE_NIGHT_PEAK_MW:,} MW (= KE FY24-25 peak "
                  f"{KE_PEAK_FY2425_MW:,} MW [IGCEP-2024 Table 4-7] × "
                  f"{KE_WINTER_RATIO:.2f} winter/summer ratio [TSEP-2024-"
                  "implied]; derived estimate, not measured)"),
        "time":  "winter evening ~20:00 (Jan)",
    },
    "average": {
        "mw":   12_557,
        "label": "measured: NEPRA SOIR FY24, 110,000 GWh / 8,760 h (PER-2025 p.4)",
        "time":  "annual average",
    },
}

# Per-fuel availability factors - ASSUMPTIONS, with one measured exception:
# peak.solar = 0.00 - the peak scenario models the ~23:00 FY25 binding hour,
# where NPCC grid-solar output is 0.0 MW (measured, all top-10 demand hours).
# Measured single-hour utilisations at that hour differ from other assumed
# factors too (wind ~0.50 vs 0.22; hydel ~0.64–0.71 vs 0.55; nuclear 0.53 vs
# 0.85 - Jun-2025 outage), but utilisation ≠ availability (dispatch outcome
# vs planning ceiling), so those are FLAGGED here, not folded in.
# Sources: NEPRA SOIR-2024, IGCEP-2024 Annex B-5, PAEC annual reports.
AVAIL: dict[str, dict[str, float]] = {
    "peak": {
        "gas": 0.60, "oil": 0.45, "coal": 0.70, "diesel": 0.45,
        "nuclear": 0.85, "hydro": 0.55, "solar": 0.00, "wind": 0.22,
        "biomass": 0.00, "oil;gas": 0.52, "gas;oil": 0.52,
        "biomass;coal": 0.35, "unknown": 0.55,
    },
    # august_peak: hydro and wind are MEASURED at the FY25 August binding
    # hour (2024-08-01 00:00): hydel 7,200 MW / 12,867 fleet = 0.560;
    # wind 960 / 1,842 = 0.521; solar 0 (dark, measured). Thermal and
    # nuclear keep the peak assumptions.
    "august_peak": {
        "gas": 0.60, "oil": 0.45, "coal": 0.70, "diesel": 0.45,
        "nuclear": 0.85, "hydro": 0.56, "solar": 0.00, "wind": 0.52,
        "biomass": 0.00, "oil;gas": 0.52, "gas;oil": 0.52,
        "biomass;coal": 0.35, "unknown": 0.55,
    },
    "night_peak": {
        "gas": 0.60, "oil": 0.45, "coal": 0.70, "diesel": 0.45,
        "nuclear": 0.85, "hydro": 0.30, "solar": 0.00, "wind": 0.32,
        "biomass": 0.40, "oil;gas": 0.52, "gas;oil": 0.52,
        "biomass;coal": 0.50, "unknown": 0.55,
    },
    "average": {
        "gas": 0.55, "oil": 0.40, "coal": 0.65, "diesel": 0.40,
        "nuclear": 0.85, "hydro": 0.40, "solar": 0.20, "wind": 0.28,
        "biomass": 0.35, "oil;gas": 0.48, "gas;oil": 0.48,
        "biomass;coal": 0.40, "unknown": 0.55,
    },
}
# Battery storage (scenario-only fuel; ADD_BATTERY action) - ASSUMPTIONS:
# discharges at rated power at the evening/night binding hour (1.0);
# energy-neutral across an average day (0.0 - it shifts, it doesn't add).
# The energy (MWh) limit across the evening window is handled by the
# battery scenario analysis, not by this snapshot factor.
for _scn, _af in (("peak", 1.0), ("night_peak", 1.0), ("average", 0.0)):
    AVAIL[_scn]["battery"] = _af

# ── Per-location solar resource (Global Solar Atlas, measured) ───────────────
# data/clean/solar_resource.csv: city, province, lat, lon, PVOUT, capacity
# factor. Used by ADD_PLANT solar so a scenario addition yields the
# LOCATION'S capacity factor at the "average" scenario instead of the
# fleet blanket. At peak/night_peak solar remains 0.00 everywhere:
# panels are dark at the binding hours regardless of location.
_SOLAR_SITES: Optional[pd.DataFrame] = None


def nearest_solar_site(lat: float, lon: float):
    """(site_row, distance_km) for the nearest GSA resource point, or
    (None, None) if the resource file is unavailable."""
    global _SOLAR_SITES
    if _SOLAR_SITES is None:
        try:
            _SOLAR_SITES = pd.read_csv(_REPO_ROOT / "data/clean/solar_resource.csv")
        except OSError:
            _SOLAR_SITES = pd.DataFrame()
    if _SOLAR_SITES.empty:
        return None, None
    d = _SOLAR_SITES.copy()
    # equirectangular approximation, plenty at city scale
    dx = (d.longitude - lon) * np.cos(np.radians(lat)) * 111.32
    dy = (d.latitude - lat) * 110.57
    d["dist_km"] = np.sqrt(dx * dx + dy * dy)
    row = d.loc[d.dist_km.idxmin()]
    return row, float(row.dist_km)


# ── Per-location wind resource (Global Wind Atlas) ───────────────────────────
# data/clean/wind_resource.csv currently characterises ONE site, the
# Gharo/Jhimpir corridor (est. CF 0.30, itself a derived estimate from
# GWA wind speed and power density). Additions far from a characterised
# site fall back to the nearest one with a low-confidence warning; real
# inter-location variation appears as more sites are added. Unlike
# solar, wind is NOT zeroed at the evening peak: the location CF scales
# the scenario factors (peak/night/average) by cf / WIND_REF, keeping
# the diurnal structure while making the level location-true.
_WIND_SITES: Optional[pd.DataFrame] = None
WIND_REF_CF = 0.28   # the fleet AVAIL["average"]["wind"] slot
# Fallback CF for locations with no characterised site within range.
# LOW on purpose: the national wind atlases (NREL 2007, World Bank/
# ESMAP mesoscale maps) class most non-corridor Pakistani terrain as
# poor resource, and the measured inland anchor (Islamabad, 1.33 m/s
# at 10 m) is far weaker still. Low-confidence regional ESTIMATE.
WIND_INLAND_FALLBACK_CF = 0.12


def nearest_wind_site(lat: float, lon: float):
    """(site_row, distance_km) for the nearest GWA wind point, or
    (None, None) if the resource file is unavailable."""
    global _WIND_SITES
    if _WIND_SITES is None:
        try:
            _WIND_SITES = pd.read_csv(_REPO_ROOT / "data/clean/wind_resource.csv")
        except OSError:
            _WIND_SITES = pd.DataFrame()
    if _WIND_SITES.empty:
        return None, None
    d = _WIND_SITES.copy()
    dx = (d.longitude - lon) * np.cos(np.radians(lat)) * 111.32
    dy = (d.latitude - lat) * 110.57
    d["dist_km"] = np.sqrt(dx * dx + dy * dy)
    row = d.loc[d.dist_km.idxmin()]
    return row, float(row.dist_km)


# ── Temperature-demand sensitivity ────────────────────────────────────────────
# Source: REAL PAKISTANI DATA - NPCC Computed Demand + REWDP weather, Jul 2023–Nov 2024.
# Method: NPCC hourly demand merged with demand-weighted national temperature (6 REWDP cities:
#   Islamabad, Karachi, Lahore, Multan, Peshawar, Skardu; weighted by provincial demand share).
#   Demand binned by 1°C, linear regression on bin averages in 26-40°C range (15 bins, 12,433 obs).
#   Raw hourly R² = 0.6145 (diurnal/seasonal noise). Bin-mean R² = 0.7129.
# LABEL: measured - NPCC hourly demand + REWDP weather, PK-specific.
#   Replaces Bangladesh proxy (was 435 MW/°C at BD scale, R²=0.906, labelled
#   "Bangladesh proxy - not measured Pakistani temperature response").
#   Slope is in PK MW/°C directly; no scaling needed.
TEMP_SENSITIVITY: dict = {
    "slope_pk_mwpc":   377.3,    # MW/°C at Pakistan scale (26-40°C range, bin means)
    "r2_bin_means":    0.7129,   # R² on 15 bin-mean points (26-40°C)
    "r2_raw_hourly":   0.6145,   # R² on 12,433 raw hourly obs (higher than BD because 17-month window is summer-heavy)
    "n_obs":           12_433,   # raw observations in PK overlap (Jul 2023–Nov 2024)
    "source":          "NPCC Computed Demand + REWDP 6-city demand-weighted temperature, Jul 2023–Nov 2024",
}

# Reference temperature per scenario: the demand-weighted REWDP temperature that
# the scenario's measured demand anchor corresponds to (same scale as the slope fit).
# peak = 33°C - DERIVED, not measured at the anchor: the FY25 anchor hour
#   (20-Jun-2025 23:00) lies outside the REWDP window (ends Nov-2024), so we use
#   the measured 33.2°C at the analogous 22-Jul-2024 23:00 peak (28,837 MW, same
#   slot) and the top-30 summer 22–23h peak-hour distribution (mean 32.0,
#   p10–p90 30.6–33.2°C). The old 40.0 was mis-anchored even for daytime: the
#   2023-08-22 14:00 anchor hour measured 36.0°C demand-weighted - 40 described
#   Punjab afternoon air temperature, not the demand-weighted scale the slope uses.
# night_peak is excluded - winter evening temperature-demand slope is not reliably
# estimated from the 17-month overlap (mostly warm-season data); Pakistan heating
# demand is negligible anyway.
SCENARIO_REF_TEMP: dict[str, float] = {
    "peak":    33.0,   # derived - evening-peak analogue (see comment above)
    "average": 25.0,   # annual mean - measured 12,557 MW
}

# PK bin-average demand at each reference temperature (cross-check only; not used in calculation)
# Measured from NPCC Computed Demand over Jul 2023–Nov 2024 overlap.
PK_DEMAND_AT_REF: dict[str, float] = {
    "peak":    23_147.0,   # PK mean demand when national temp = 33°C (bin mean, n=597, Jul-2023–Nov-2024)
    "average": 16_476.0,   # PK mean demand when national temp = 25°C (bin average, FY2023-25)
}


# ══════════════════════════════════════════════════════════════════════════
# PROVINCE ASSIGNMENT
# ══════════════════════════════════════════════════════════════════════════

def province_label(lat: float, lon: float) -> str:
    """
    Rule-based province from coordinates. ~85-90% accurate for transmission assets.
    Plants within ~30 km of provincial borders may be misclassified.
    NOT derived from official administrative boundary shapefiles.

    Calibrated against known locations:
      Karachi (24.97, 66.93)  → Sindh ✓   Hub Power (24.91, 66.70) → Balochistan ✓
      KANUPP  (24.85, 66.77)  → Sindh ✓   Bin Qasim (24.78, 67.36) → Sindh ✓
      Multan  (30.25, 71.61)  → Punjab ✓   Tarbela  (34.09, 72.69) → KPK ✓
      Mangla  (33.13, 73.64)  → AJK/GB ✓  Ghazi-Barotha (33.78, 72.26) → Punjab ✓
      Guddu   (28.43, 69.70)  → Sindh ✓   Islamabad (33.48, 73.19) → ICT ✓
      Quetta-area (30.28, 66.97) → Balochistan ✓  Dasu (35.27, 73.23) → KPK ✓
    """
    # AJK/GB: very high north or northeast
    if lat > 35.5:
        return "AJK/GB"
    if lat > 33.0 and lon > 73.5:
        return "AJK/GB"   # Mangla, Neelum-Jhelum, Gilgit
    # KPK: high northwest and northeast face of mountains
    if lat > 34.0 and 71.5 < lon < 74.0:
        return "KPK"      # Tarbela, Swat, Malakand
    if lat > 33.0 and lon < 72.0:
        return "KPK"      # Peshawar, Mardan, DI Khan corridor
    # ICT: small Islamabad federal pocket
    if 33.3 < lat < 34.1 and 72.8 < lon < 73.4:
        return "ICT"
    # Balochistan: western plateau (Quetta, Mastung, Pishin, Loralai)
    if lat > 30.0 and lon < 68.0:
        return "Balochistan"
    # KPK: western tribal belt / DI Khan at mid-latitude
    if lat > 30.0 and lon < 70.0:
        return "KPK"
    # Punjab: broad central plains
    if lat > 30.0:
        return "Punjab"
    # Mid-south (lat 27.5–30): Punjab/Sindh split near lon 70
    if lat > 27.5:
        if lon >= 70.0:
            return "Punjab"    # Rahim Yar Khan, DG Khan belt
        if lon >= 67.5:
            return "Sindh"     # Ghotki, Sukkur, Guddu ✓
        return "Balochistan"
    # Coastal south (lat ≤ 27.5): Hub/Balochistan vs Karachi/Sindh split at lon ~66.72
    if lon < 66.72:
        return "Balochistan"   # Hub Power, China Power Hub ✓
    return "Sindh"             # Karachi, KANUPP, Bin Qasim, Jhimpir ✓


# ══════════════════════════════════════════════════════════════════════════
# DATA STRUCTURES
# ══════════════════════════════════════════════════════════════════════════

@dataclass
class RegionalState:
    plants_df:          pd.DataFrame   # with 'province' column added
    province_gen:       pd.DataFrame   # index=province, cols=fuel nameplate sums
    province_dem_share: dict           # province → fraction of national demand (sums to 1.0)
    dem_share_source:   str            # provenance label for demand shares
    # night_peak reconciliation lives in DEMAND_SCENARIOS: the KE-exclusive
    # TSEP total is made KE-inclusive by ADDING a derived KE winter-evening
    # component (KE_NIGHT_PEAK_MW - derived estimate, cited anchors), so the
    # KE-inclusive PTGM shares apply to every scenario uniformly.


@dataclass
class ScenarioResult:
    action_desc:   str
    scenario:      str
    before_prov:   pd.DataFrame   # province-level before
    after_prov:    pd.DataFrame   # province-level after
    before_sys:    float          # system balance before
    after_sys:     float          # system balance after
    delta_sys:     float
    narrative:     str
    warnings:      list[str] = field(default_factory=list)
    # one entry per change applied, in order (stacked scenarios)
    actions:       list = field(default_factory=list)
    # the modified grid, so callers that need to re-solve it (the battery
    # charge check) see what the stack actually built
    plants_after:      Optional[pd.DataFrame] = None
    dem_share_after:   Optional[dict] = None
    nat_mw_after:      Optional[float] = None


# ══════════════════════════════════════════════════════════════════════════
# LOAD DATA
# ══════════════════════════════════════════════════════════════════════════

def load_regional_state(
    plants_path  = _REPO_ROOT / "data/clean/plants_master.csv",
    weights_path = _REPO_ROOT / "data/clean/pk_spatial_weights.csv",
) -> RegionalState:
    plants_df  = pd.read_csv(plants_path)
    weights_df = pd.read_csv(weights_path)

    # Assign province to every plant
    plants_df = plants_df.copy()
    plants_df["province"] = plants_df.apply(
        lambda r: province_label(r["lat"], r["lon"])
        if pd.notna(r["lat"]) and pd.notna(r["lon"]) else "unknown",
        axis=1,
    )

    # Assign province to every demand-weight node (using lon/lat columns)
    weights_df = weights_df.copy()
    weights_df["province"] = weights_df.apply(
        lambda r: province_label(r["latitude"], r["longitude"]), axis=1
    )

    # Provincial demand shares from PTGM spatial weights
    prov_dem = weights_df.groupby("province")["demand_weight"].sum()
    # Normalise (should already sum to 1.0, but floating-point safety)
    prov_dem = prov_dem / prov_dem.sum()
    # Ensure all six provinces appear, even if weight = 0
    for p in PROVINCES:
        if p not in prov_dem.index:
            prov_dem[p] = 0.0

    dem_share_source = (
        "estimated: PTGM 2015 city-population proximity weights (272 cities, 43.3M people), "
        "allocated to provinces by coordinate. Cross-check: KE Karachi peak FY24-25 = "
        f"{KE_PEAK_FY2425_MW:,} MW = {KE_PEAK_FY2425_MW/DEMAND_SCENARIOS['peak']['mw']*100:.1f}% "
        f"of national peak ({KE_SOURCE})."
    )

    # Pre-compute per-province nameplate capacity by fuel
    valid = plants_df[plants_df["capacity_mw"].notna()].copy()
    province_gen = (
        valid.groupby(["province", "fuel"])["capacity_mw"]
        .sum()
        .unstack(fill_value=0.0)
    )
    # Ensure all provinces exist
    for p in PROVINCES:
        if p not in province_gen.index:
            province_gen.loc[p] = 0.0

    return RegionalState(
        plants_df=plants_df,
        province_gen=province_gen,
        province_dem_share=prov_dem.to_dict(),
        dem_share_source=dem_share_source,
    )


# ══════════════════════════════════════════════════════════════════════════
# CORE BALANCE COMPUTATION
# ══════════════════════════════════════════════════════════════════════════

def row_availability(r, scenario: str) -> float:
    """Availability factor for ONE plant row at a scenario hour.

    The single source of truth for both the zonal balance and the
    emissions dispatch: scenario solar carries its location capacity
    factor (zero at the dark binding hours), scenario wind is scaled by
    its site CF against the fleet reference, and everything else takes
    the fleet AVAIL table.
    """
    avail_d = AVAIL[scenario]
    f = str(r.fuel).lower().strip()
    cf = getattr(r, "solar_cf", None)
    if f == "solar" and cf is not None and pd.notna(cf):
        return 0.0 if scenario in ("peak", "night_peak") else float(cf)
    wcf = getattr(r, "wind_cf", None)
    if f == "wind" and wcf is not None and pd.notna(wcf):
        # location-scaled, nonzero at the peak: wind blows at night
        return avail_d["wind"] * (float(wcf) / WIND_REF_CF)
    return avail_d.get(f, avail_d["unknown"])


def compute_regional_balance(
    state: RegionalState,
    scenario: str,
    plants_override: Optional[pd.DataFrame] = None,
    nat_mw_override: Optional[float] = None,
    dem_share_override: Optional[dict] = None,
) -> pd.DataFrame:
    """
    Returns DataFrame indexed by province with:
      nameplate_mw, avail_mw, demand_mw, balance_mw, balance_pct, status
    Plus a 'SYSTEM' row for the national total.
    """
    avail_d  = AVAIL[scenario]
    nat_mw   = nat_mw_override if nat_mw_override is not None \
               else DEMAND_SCENARIOS[scenario]["mw"]
    # All scenario totals are KE-inclusive (night_peak carries a derived KE
    # component - see DEMAND_SCENARIOS), matching the KE-inclusive shares.
    dem_share = dem_share_override if dem_share_override is not None \
                else state.province_dem_share

    # Available gen per province
    avail_by_prov = None
    if plants_override is not None:
        valid = plants_override[plants_override["capacity_mw"].notna()].copy()
        pgen = (
            valid.groupby(["province", "fuel"])["capacity_mw"]
            .sum()
            .unstack(fill_value=0.0)
        )
        valid["_avail_mw"] = [
            float(r.capacity_mw) * row_availability(r, scenario)
            for r in valid.itertuples()
        ]
        avail_by_prov = valid.groupby("province")["_avail_mw"].sum()
    else:
        pgen = state.province_gen.copy()

    rows = []
    for prov in PROVINCES:
        if prov in pgen.index:
            prow = pgen.loc[prov]
        else:
            prow = pd.Series(dtype=float)

        nameplate = prow.sum() if len(prow) else 0.0
        if avail_by_prov is not None:
            avail = float(avail_by_prov.get(prov, 0.0))
        else:
            avail = sum(
                cap * avail_d.get(str(fuel).lower().strip(), avail_d["unknown"])
                for fuel, cap in prow.items()
                if cap > 0
            )
        dem = nat_mw * dem_share.get(prov, 0.0)
        bal = avail - dem
        rows.append({
            "province":     prov,
            "nameplate_mw": round(nameplate, 1),
            "avail_mw":     round(avail, 1),
            "demand_mw":    round(dem, 1),
            "balance_mw":   round(bal, 1),
            "balance_pct":  round(bal / dem * 100, 1) if dem > 0 else float("nan"),
            "status":       "SURPLUS" if bal >= 0 else "DEFICIT",
        })

    df = pd.DataFrame(rows).set_index("province")

    # System row
    sys_bal = df["balance_mw"].sum()
    sys_dem = df["demand_mw"].sum()
    df.loc["SYSTEM"] = {
        "nameplate_mw": round(df["nameplate_mw"].sum(), 1),
        "avail_mw":     round(df["avail_mw"].sum(), 1),
        "demand_mw":    round(sys_dem, 1),
        "balance_mw":   round(sys_bal, 1),
        "balance_pct":  round(sys_bal / sys_dem * 100, 1) if sys_dem > 0 else float("nan"),
        "status":       "SURPLUS" if sys_bal >= 0 else "DEFICIT",
    }

    # ── Transfer step: distribute surplus to deficit provinces ────────────────
    # Label: simplified proportional zonal transfer. Assumes unconstrained
    # inter-provincial transmission (no line capacity limits, no T&D losses).
    # Surplus provinces contribute proportionally to a pool; deficit provinces
    # draw from that pool proportionally to their deficit share.
    # This is NOT power-flow - it shows what COULD be delivered if the national
    # grid were uncongested. Actual delivery depends on specific line ratings.
    prov_only = df.loc[PROVINCES].copy()
    surplus_mask = prov_only["balance_mw"] > 0
    deficit_mask = prov_only["balance_mw"] < 0
    total_surplus = prov_only.loc[surplus_mask, "balance_mw"].sum()
    total_deficit  = prov_only.loc[deficit_mask, "balance_mw"].abs().sum()

    df["transfer_mw"] = 0.0
    if total_surplus > 0 and total_deficit > 0:
        export_pool = min(total_surplus, total_deficit)
        for p in PROVINCES:
            b = df.loc[p, "balance_mw"]
            if b > 0:
                df.loc[p, "transfer_mw"] = round(-b / total_surplus * export_pool, 1)
            elif b < 0:
                df.loc[p, "transfer_mw"] = round(abs(b) / total_deficit * export_pool, 1)

    df["delivered_balance_mw"] = (df["balance_mw"] + df["transfer_mw"]).round(1)
    # SYSTEM: transfers cancel → delivered = local (conservation holds)
    df.loc["SYSTEM", "transfer_mw"] = 0.0
    df.loc["SYSTEM", "delivered_balance_mw"] = round(sys_bal, 1)

    return df


# ══════════════════════════════════════════════════════════════════════════
# TEMPERATURE DEMAND DRIVER
# ══════════════════════════════════════════════════════════════════════════

def temp_demand_delta(scenario: str, temp_c: float) -> tuple[float, str]:
    """
    Estimate the demand change (MW) from a temperature departure for a given
    scenario context. Returns (delta_mw, label).

    delta_mw > 0 → hotter than reference → more demand
    delta_mw = 0 if scenario not in SCENARIO_REF_TEMP (night_peak)

    LABEL: measured - NPCC Computed Demand + REWDP weather, PK-specific.
    """
    if scenario not in SCENARIO_REF_TEMP:
        return 0.0, (
            "Temperature adjustment not applied to the night_peak scenario. "
            "The 17-month NPCC/REWDP overlap is summer-heavy and does not reliably "
            "characterise the winter evening temperature-demand slope. "
            "Heating demand is negligible in Pakistan."
        )
    T_ref    = SCENARIO_REF_TEMP[scenario]
    slope_pk = TEMP_SENSITIVITY["slope_pk_mwpc"]   # direct PK slope - no scaling needed
    delta    = slope_pk * (temp_c - T_ref)
    label = (
        f"measured PK: slope {slope_pk:.0f} MW/°C (NPCC Computed Demand + REWDP 6-city "
        f"demand-weighted temperature, 26-40°C bin means, Jul 2023–Nov 2024). "
        f"R² = {TEMP_SENSITIVITY['r2_bin_means']:.4f} (15 temperature-bin means, {TEMP_SENSITIVITY['n_obs']:,} obs). "
        f"Reference temp {T_ref}°C; ΔT = {temp_c - T_ref:+.1f}°C → Δdemand = {delta:+,.0f} MW."
    )
    return round(delta, 0), label


# ══════════════════════════════════════════════════════════════════════════
# SCENARIO ENGINE
# ══════════════════════════════════════════════════════════════════════════

# ══════════════════════════════════════════════════════════════════════════
# SCENARIOS - one or many changes, applied to ONE working state
# ══════════════════════════════════════════════════════════════════════════
#
# Changes are applied CUMULATIVELY to a single copy of the grid, which is
# then solved once. They are never solved separately and added up: the
# transfer pool is proportional and non-linear, demand additions renormalise
# every province's share, and a battery's charging headroom depends on what
# generation the other changes added. Summed deltas would be wrong the moment
# two changes touch each other, which is the normal case.

MAX_STACKED_ACTIONS = 10

# Rows the scenario itself appended. RETIRE_PLANT ignores them, so "add a
# wind farm, then retire 'wind'" cannot retire the farm just added - which
# it could when the retire matched against the working copy.
SCENARIO_ROW_COL = "_scenario_added"


@dataclass
class _Working:
    """The single grid state that every stacked change is applied to."""
    state:     "RegionalState"
    scenario:  str
    plants:    pd.DataFrame
    dem_share: dict
    nat_mw:    float                    # running national demand total
    warnings:  list = field(default_factory=list)


def _fleet(w: _Working) -> pd.DataFrame:
    """The original fleet only - scenario-added rows excluded."""
    if SCENARIO_ROW_COL not in w.plants.columns:
        return w.plants
    return w.plants[w.plants[SCENARIO_ROW_COL] != True]  # noqa: E712


def _append_plant(w: _Working, row: dict) -> None:
    row = dict(row)
    row[SCENARIO_ROW_COL] = True
    w.plants = pd.concat([w.plants, pd.DataFrame([row])], ignore_index=True)


# ── one change ────────────────────────────────────────────────────────────
# Each returns a `facts` dict. Every branch variable is local to its own
# function, so stacked changes cannot read each other's leftovers - the bug
# that made the old single-branch narrative builder unsafe to loop.

def _do_add_plant(action: dict, w: _Working) -> dict:
    fuel   = str(action["fuel"]).lower().strip()
    cap_mw = float(action["capacity_mw"])
    lat    = float(action["lat"])
    lon    = float(action["lon"])
    name   = action.get("name", f"Proposed {cap_mw:.0f} MW {fuel}")
    prov   = province_label(lat, lon)
    af     = AVAIL[w.scenario].get(fuel, AVAIL[w.scenario]["unknown"])
    solar_cf = None
    wind_cf  = None
    cf_note  = ""

    # Resource-aware availability, unchanged from the single-action engine:
    # wind is scaled by the nearest characterised site (never zeroed at peak,
    # because wind blows at night); solar takes the site CF in the average
    # scenario and stays at the scenario factor otherwise.
    if fuel == "wind":
        site, dist_km = nearest_wind_site(lat, lon)
        if site is not None:
            if dist_km > 150:
                wind_cf = WIND_INLAND_FALLBACK_CF
                cf_note = (f" | wind CF {wind_cf:.1%} "
                           f"(inland regional estimate)")
                w.warnings.append(
                    f"No wind-characterised site within 150 km "
                    f"(nearest: {site.site}, {dist_km:.0f} km). Using "
                    f"the low-confidence inland estimate "
                    f"({wind_cf:.0%}), consistent with the poor "
                    f"non-corridor resource in the national wind "
                    f"atlases."
                )
            else:
                wind_cf = float(site.est_capacity_factor)
                cf_note = (f" | wind CF {wind_cf:.1%} est. "
                           f"({site.site}, {dist_km:.0f} km)")
            af = AVAIL[w.scenario]["wind"] * (wind_cf / WIND_REF_CF)
        else:
            w.warnings.append(
                "Wind resource file unavailable; fleet-average wind "
                "factor used for this addition."
            )
    if fuel == "solar":
        site, dist_km = nearest_solar_site(lat, lon)
        if site is not None:
            solar_cf = float(site.capacity_factor)
            cf_note = (f" | solar CF {solar_cf:.1%} "
                       f"({site.city}, {dist_km:.0f} km)")
            if w.scenario == "average":
                af = solar_cf
            if dist_km > 150:
                w.warnings.append(
                    f"Nearest solar-resource site is {site.city}, "
                    f"{dist_km:.0f} km away; its capacity factor "
                    f"({solar_cf:.1%}) is used as a fallback for this "
                    f"location."
                )
        else:
            w.warnings.append(
                "Solar resource file unavailable; fleet-average solar "
                "factor used for this addition."
            )

    avail = cap_mw * af
    if fuel == "solar" and w.scenario == "night_peak":
        w.warnings.append(
            f"Solar availability at night_peak = 0%. The {cap_mw:.0f} MW "
            f"nameplate contributes 0 MW at "
            f"{DEMAND_SCENARIOS[w.scenario]['time']}."
        )
    if avail == 0:
        w.warnings.append(
            f"Effective available MW = 0 (fuel='{fuel}', availability="
            f"{af:.0%} at {w.scenario}). No balance change."
        )

    _append_plant(w, {
        "name": name, "fuel": fuel, "capacity_mw": cap_mw,
        "lat": lat, "lon": lon, "province": prov,
        "solar_cf": solar_cf, "wind_cf": wind_cf,
    })

    return dict(
        type="ADD_PLANT", province=prov, fuel=fuel, capacity_mw=cap_mw,
        avail_mw=avail, af=af, lat=lat, lon=lon, name=name,
        desc=(f"ADD_PLANT: {name} | fuel={fuel} | nameplate={cap_mw:.0f} MW "
              f"| lat={lat}, lon={lon} → province={prov}{cf_note}"),
        sentence=(f"added {cap_mw:.0f} MW {fuel} near ({lat}, {lon}) in {prov}, "
                  f"{af:.0%} available at {w.scenario} → {avail:.0f} MW"),
    )


def _do_add_battery(action: dict, w: _Working) -> dict:
    power_mw   = float(action["power_mw"])
    duration_h = float(action.get("duration_h", 4))
    prov       = str(action["province"])
    if prov not in PROVINCES:
        raise ValueError(f"Unknown province '{prov}'. Use: {PROVINCES}")
    if power_mw <= 0:
        raise ValueError("power_mw must be positive")
    if duration_h < 1:
        w.warnings.append(
            f"duration {duration_h:.1f} h < 1 h: the battery cannot sustain "
            f"its rating for the snapshot hour; treating energy as limiting "
            f"in the evening-window analysis."
        )
    name = action.get(
        "name", f"Scenario battery {power_mw:.0f} MW / "
                f"{power_mw * duration_h:.0f} MWh ({prov})")

    _append_plant(w, {
        "name": name, "fuel": "battery", "capacity_mw": power_mw,
        "lat": None, "lon": None, "province": prov,
        "solar_cf": None, "wind_cf": None,
    })

    return dict(
        type="ADD_BATTERY", province=prov, power_mw=power_mw,
        duration_h=duration_h, energy_mwh=power_mw * duration_h, name=name,
        desc=(f"ADD_BATTERY: {name} | power={power_mw:.0f} MW | "
              f"energy={power_mw * duration_h:.0f} MWh "
              f"({duration_h:.0f} h) | province={prov}"),
        sentence=(f"added a {power_mw:.0f} MW / {power_mw * duration_h:.0f} MWh "
                  f"battery in {prov}"),
    )


def _do_retire_plant(action: dict, w: _Working) -> dict:
    ref   = action["plant_ref"]
    fleet = _fleet(w)
    mask  = fleet["name"].fillna("").str.contains(ref, case=False, regex=False)
    hits  = fleet[mask]

    if len(hits) == 0:
        available = list(w.state.plants_df["name"].dropna().head(30))
        raise ValueError(
            f"No plant matching '{ref}'. Sample available names: {available}"
        )
    if len(hits) > 5:
        raise ValueError(
            f"'{ref}' matches {len(hits)} plants. Be more specific.\n"
            + hits[["name", "fuel", "capacity_mw"]].to_string()
        )

    prov      = hits["province"].iloc[0] if "province" in hits.columns else "unknown"
    total_cap = hits["capacity_mw"].sum(skipna=True)
    af = AVAIL[w.scenario].get(
        str(hits["fuel"].iloc[0]).lower().strip(), AVAIL[w.scenario]["unknown"]
    )
    # drop by identity, so appended rows are untouched whatever the index is
    w.plants = w.plants.drop(index=hits.index)

    return dict(
        type="RETIRE_PLANT", province=prov, ref=ref, n_hits=int(len(hits)),
        nameplate_mw=float(total_cap), avail_removed_mw=float(total_cap * af),
        af=af,
        desc=(f"RETIRE_PLANT: '{ref}' → {len(hits)} plant(s) | "
              f"nameplate={total_cap:.0f} MW | province={prov}"),
        sentence=(f"retired '{ref}' ({len(hits)} plant(s), {total_cap:.0f} MW "
                  f"nameplate) in {prov}, removing {total_cap * af:.0f} MW "
                  f"available"),
    )


def _do_add_demand(action: dict, w: _Working) -> dict:
    delta_mw = float(action["demand_mw"])
    if "province" in action and action["province"]:
        target_prov = str(action["province"])
        if target_prov not in PROVINCES:
            raise ValueError(f"Unknown province '{target_prov}'. Use: {PROVINCES}")
        loc_desc = target_prov
    elif "lat" in action and "lon" in action:
        target_prov = province_label(float(action["lat"]), float(action["lon"]))
        loc_desc = f"({action['lat']}, {action['lon']}) → {target_prov}"
    else:
        raise ValueError("ADD_DEMAND needs either 'province' or 'lat'+'lon'.")

    # The running national total, NOT the baseline. Stacked demand changes
    # must compound: renormalising from the baseline each time would throw
    # away every addition before this one.
    old_nat = w.nat_mw
    new_nat = old_nat + delta_mw
    w.nat_mw = new_nat
    for p in w.dem_share:
        w.dem_share[p] = w.dem_share[p] * old_nat / new_nat
    w.dem_share[target_prov] = (
        w.dem_share.get(target_prov, 0.0) + delta_mw / new_nat
    )

    return dict(
        type="ADD_DEMAND", province=target_prov, delta_mw=delta_mw,
        nat_before=old_nat, nat_after=new_nat, loc_desc=loc_desc,
        desc=f"ADD_DEMAND: +{delta_mw:.0f} MW at {loc_desc}",
        sentence=(f"added {delta_mw:.0f} MW of demand at {loc_desc} "
                  f"(national {old_nat:,.0f} → {new_nat:,.0f} MW)"),
    )


# Heat derating of supply, per degree C above the scenario reference.
# ESTIMATED, from published literature:
#  - gas turbines/CCGTs: -0.6%/degC of capacity (De Sa & Al Zubaidy 2011,
#    Applied Thermal Engineering 31: ~1.47 MW per degC on a 265 MW GT
#    ~ 0.55%/degC; GE application data runs 0.5-0.9%/degC)
#  - solar PV: -0.4%/degC (crystalline-Si power temperature coefficient,
#    typical -0.35 to -0.45%/degC; module datasheet consensus). Applied
#    ONLY to heat above the reference - GSA PVOUT already prices normal
#    summer temperatures into the resource layer.
#  - transmission ampacity: -1.0%/degC ambient above design (Bartos et
#    al. 2016, Environ. Res. Lett. 11: summertime transmission capacity
#    falls ~2-6% for ~2-5 degC of warming). The zonal balance carries no
#    line limits, so this reaches the corridor display, not the balance.
HEAT_DERATE_PER_C = {"gas": 0.006, "solar": 0.004, "line": 0.010}
_GAS_LIKE = {"gas", "oil;gas", "gas;oil"}

# CMIP6 JJA tasmax anomalies for Pakistan (World Bank CCKP, multi-model
# median vs 1995-2014). FORECAST. data/clean/climate_tasmax_projections.json
_PROJ_PATH = "data/clean/climate_tasmax_projections.json"
_proj_cache: Optional[dict] = None


def warming_anomaly_c(year: str, pathway: str) -> Optional[float]:
    """Baseline warming (degC) for 'today'/'2035'/'2050' under a pathway."""
    global _proj_cache
    if year in (None, "", "today"):
        return 0.0
    if _proj_cache is None:
        import json as _json
        from pathlib import Path as _Path
        for base in (_Path(_PROJ_PATH),
                     _Path(__file__).resolve().parent.parent / _PROJ_PATH):
            if base.exists():
                _proj_cache = _json.loads(base.read_text())
                break
        else:
            return None
    key = {"2035": "2030s", "2050": "2050s"}.get(str(year))
    if key is None:
        return None
    return _proj_cache["anomaly_c"].get(str(pathway), {}).get(key)


def _do_heatwave(action: dict, w: _Working) -> dict:
    wave_c = float(action.get("delta_c", 0.0))
    if not 0.0 <= wave_c <= 5.0:
        raise ValueError("delta_c must be between 0 and 5 degC")
    year = str(action.get("year", "today"))
    pathway = str(action.get("pathway", "ssp245"))
    if pathway not in ("ssp245", "ssp585"):
        raise ValueError("pathway must be ssp245 or ssp585")
    base_c = warming_anomaly_c(year, pathway)
    if base_c is None:
        raise ValueError(
            f"No warming projection for year='{year}', pathway='{pathway}'. "
            f"Use year in (today, 2035, 2050), pathway in (ssp245, ssp585).")
    dt = base_c + wave_c
    if dt <= 0:
        raise ValueError("A heatwave of +0 degC in 'today' changes nothing.")

    # demand: the measured slope, 377.3 MW/degC past the 33 degC reference
    # (NPCC x REWDP regression). night_peak has no fitted slope - the
    # regression is summer-heavy - so demand holds and a warning says so.
    if w.scenario in SCENARIO_REF_TEMP:
        demand_rise = TEMP_SENSITIVITY["slope_pk_mwpc"] * dt
        w.nat_mw += demand_rise
    else:
        demand_rise = 0.0
        w.warnings.append(
            "No fitted demand-temperature slope for this scenario's season; "
            "the heatwave derates supply only here.")

    # supply: derate gas-like and solar capacity in place, counting the
    # loss at THIS scenario's availability so the sentence matches the
    # balance change
    gas_f = HEAT_DERATE_PER_C["gas"] * dt
    sol_f = HEAT_DERATE_PER_C["solar"] * dt
    lost = 0.0
    fuels = w.plants.fuel.astype(str).str.lower().str.strip()
    for mask, frac in ((fuels.isin(_GAS_LIKE), gas_f),
                       ((fuels == "solar"), sol_f)):
        for i in w.plants.index[mask & w.plants.capacity_mw.notna()]:
            r = w.plants.loc[i]
            lost += float(r.capacity_mw) * frac * row_availability(r, w.scenario)
        w.plants.loc[mask, "capacity_mw"] = (
            w.plants.loc[mask, "capacity_mw"] * (1.0 - frac))

    pathway_name = {"ssp245": "SSP2-4.5", "ssp585": "SSP5-8.5"}[pathway]
    label = "today" if year == "today" else f"{year} {pathway_name}"
    return dict(
        type="HEATWAVE", province=None, delta_c=dt, wave_c=wave_c,
        base_warming_c=base_c, year=year, pathway=pathway,
        demand_rise_mw=round(demand_rise, 1), supply_fall_mw=round(lost, 1),
        line_derate=HEAT_DERATE_PER_C["line"] * dt,
        desc=(f"HEATWAVE: +{dt:.1f} degC ({label}: {base_c:.1f} warming "
              f"+ {wave_c:.1f} wave) | demand +{demand_rise:.0f} MW | "
              f"supply -{lost:.0f} MW | lines -{HEAT_DERATE_PER_C['line'] * dt:.1%}"),
        sentence=((f"ran a heatwave of +{dt:.1f} degC today: "
                   if year == "today"
                   else f"ran a {label} heatwave of +{dt:.1f} degC: ")
                  + f"demand up {demand_rise:,.0f} MW, generation down "
                  f"{lost:,.0f} MW"),
    )


# 2022 flood exposure of the grid, precomputed by
# data/scripts/flood_exposure.py from the UNOSAT satellite extent and
# the station layers. data/clean/flood_2022_summary.json.
_FLOOD_PATH = "data/clean/flood_2022_summary.json"
_flood_cache: Optional[dict] = None


def _flood_summary() -> Optional[dict]:
    global _flood_cache
    if _flood_cache is None:
        import json as _json
        from pathlib import Path as _Path
        for base in (_Path(_FLOOD_PATH),
                     _Path(__file__).resolve().parent.parent / _FLOOD_PATH):
            if base.exists():
                _flood_cache = _json.loads(base.read_text())
                break
    return _flood_cache


# Supply-side flood impact, precomputed by data/scripts/flood_supply_impact.py:
# plants in the water (offline / derated 50%, district-share gated) and the
# corridors cut to half where a member line terminates at a flooded NTDC
# station. ESTIMATED throughout - the file carries the full method label.
_FLOOD_SUPPLY_PATH = "data/clean/flood_supply_impact.json"
_flood_supply_cache: Optional[dict] = None


def _flood_supply() -> Optional[dict]:
    global _flood_supply_cache
    if _flood_supply_cache is None:
        import json as _json
        from pathlib import Path as _Path
        for base in (_Path(_FLOOD_SUPPLY_PATH),
                     _Path(__file__).resolve().parent.parent / _FLOOD_SUPPLY_PATH):
            if base.exists():
                _flood_supply_cache = _json.loads(base.read_text())
                break
    return _flood_supply_cache


def _do_flood_2022(action: dict, w: _Working) -> dict:
    """Repeat of the 2022 floods: demand, generation and corridors all take
    the hit.

    Demand at flooded stations is REMOVED from the balance - these are
    connections under water, not relief - so the headline shortfall can
    fall while the sentence says what actually happened. Supply: plants
    inside the flood extent go offline and plants within 5 km of its edge
    are derated 50% (ESTIMATED, district-share gated - see
    flood_supply_impact.json); corridors with a member line terminating at
    a flooded NTDC grid station are cut to half capacity (ESTIMATED), which
    the solver applies as a cap on inter-provincial transfers.
    """
    fs = _flood_summary()
    if fs is None:
        raise ValueError(
            "flood_2022_summary.json is missing - run "
            "data/scripts/flood_exposure.py first.")
    per_prov = {p: v["total_exposed_mw"] for p, v in fs["by_province"].items()
                if p in PROVINCES and v["total_exposed_mw"] > 0}
    tot = sum(per_prov.values())
    old_nat = w.nat_mw
    new_nat = old_nat - tot
    # shares: each province loses its own flooded MW
    for p in w.dem_share:
        flooded_p = per_prov.get(p, 0.0)
        w.dem_share[p] = max(0.0, (w.dem_share[p] * old_nat - flooded_p)) / new_nat
    w.nat_mw = new_nat

    # ── supply: flooded plants off or derated (ESTIMATED) ────────────────
    sup = _flood_supply()
    if sup is None:
        raise ValueError(
            "flood_supply_impact.json is missing - run "
            "data/scripts/flood_supply_impact.py first.")
    gen_cut = 0.0
    n_off = n_der = 0
    fleet_mask = (w.plants[SCENARIO_ROW_COL] != True   # noqa: E712
                  if SCENARIO_ROW_COL in w.plants.columns
                  else pd.Series(True, index=w.plants.index))
    plants_affected = []
    for p in sup["plants"]:
        if not p.get("name"):
            continue
        m = fleet_mask & (w.plants["name"] == p["name"])
        if not m.any():
            continue   # already retired in this stack, or renamed upstream
        factor = 0.0 if p["impact"] == "offline" else 0.5
        for i in w.plants.index[m]:
            r = w.plants.loc[i]
            if pd.notna(r.capacity_mw):
                gen_cut += (float(r.capacity_mw) * (1.0 - factor)
                            * row_availability(r, w.scenario))
        w.plants.loc[m, "capacity_mw"] = (
            w.plants.loc[m, "capacity_mw"] * factor)
        if p["impact"] == "offline":
            n_off += 1
        else:
            n_der += 1
        plants_affected.append({k: p[k] for k in
                                ("name", "fuel", "capacity_mw", "lat",
                                 "lon", "impact")})

    # ── corridors through flooded grid stations: half capacity ───────────
    corridor_cuts = sup.get("corridor_cuts", [])
    cap_cut = 0.0
    try:
        import corridor_stress as _cs
        for e in _cs.load_corridors():
            for c in corridor_cuts:
                if e["id"] == c["corridor"]:
                    cap_cut += e["cap"] * (1.0 - float(c["factor"]))
    except Exception:
        pass   # display total only; the caps themselves never depend on this

    n_located = int(fs["located_stations_flooded"]) + int(fs["ntdc_subs_flooded"])
    top = sorted(per_prov, key=per_prov.get, reverse=True)[:2]
    w.warnings.append(
        f"{n_located} stations are at surveyed locations "
        f"({fs['located_stations_flooded_mw']:.0f} MW). The rest is an "
        "estimate based on how much of each district flooded.")
    w.warnings.append(
        f"Supply damage is estimated from the flood extent: {n_off} plants "
        f"in the water go offline, {n_der} near its edge run at half "
        f"capacity, and {len(corridor_cuts)} corridors through flooded "
        "grid stations carry half their rating.")
    return dict(
        type="FLOOD_2022", province=None,
        stations_offline=n_located, exposed_mw=round(tot, 1),
        per_province={k: round(v, 1) for k, v in per_prov.items()},
        supply_cut_mw=round(gen_cut, 1),
        plants_offline=n_off, plants_derated=n_der,
        plants_affected=plants_affected,
        corridor_cuts=corridor_cuts,
        corridor_capacity_cut_mw=round(cap_cut, 1),
        stations_flooded_names=sup.get("ntdc_subs_flooded_names", []),
        demand_stations_flooded=sup.get("demand_stations_flooded_names", []),
        desc=(f"FLOOD_2022: {n_located} stations at surveyed coordinates in "
              f"the 2022 water | demand -{tot:.0f} MW "
              f"({', '.join(f'{p} {per_prov[p]:.0f}' for p in top)} worst) "
              f"| generation -{gen_cut:.0f} MW ({n_off} plants off, "
              f"{n_der} at half, estimated) | {len(corridor_cuts)} corridors "
              f"at half capacity (-{cap_cut:.0f} MVA, estimated)"),
        sentence=(f"repeated the 2022 floods: {n_located} grid stations at "
                  f"surveyed locations go under water, an estimated "
                  f"{tot:,.0f} MW of demand loses supply, mostly in "
                  f"{' and '.join(top)}, and flooded plants and corridors "
                  f"take {gen_cut:,.0f} MW of generation off the grid"),
    )


# Drought reference: June 2022, the lowest hydel capability of the
# normalizable years (FCA monthly GWh over SIR installed capacity).
# data/clean/drought_reference.json carries the full derivation.
_DROUGHT_PATH = "data/clean/drought_reference.json"
_drought_cache: Optional[dict] = None


def _drought_ref() -> Optional[dict]:
    global _drought_cache
    if _drought_cache is None:
        import json as _json
        from pathlib import Path as _Path
        for base in (_Path(_DROUGHT_PATH),
                     _Path(__file__).resolve().parent.parent / _DROUGHT_PATH):
            if base.exists():
                _drought_cache = _json.loads(base.read_text())
                break
    return _drought_cache


def _do_drought(action: dict, w: _Working) -> dict:
    """A drought year: hydro falls to its worst recorded June.

    June 2022 ran at a 0.439 capacity factor against installed hydel
    (FCA generation / SIR capacity) vs 0.653 in June 2025 - a 0.672
    ratio. Every hydro plant's capacity is scaled by that ratio, so the
    peak loses hydro at the peak availability factor and the average
    hour loses it at the average one. Reservoir operations could
    concentrate the remaining water into the evening peak; no
    dispatch-of-storage model exists here, so the cut is uniform and
    that choice is stated.
    """
    ref = _drought_ref()
    if ref is None:
        raise ValueError("drought_reference.json missing - see "
                         "data/clean/drought_reference.json provenance.")
    ratio = float(ref["drought_ratio_vs_fy25"])
    year = int(ref["drought_year"])
    fuels = w.plants.fuel.astype(str).str.lower().str.strip()
    mask = (fuels == "hydro") & w.plants.capacity_mw.notna()
    lost = 0.0
    for i in w.plants.index[mask]:
        r = w.plants.loc[i]
        lost += float(r.capacity_mw) * (1 - ratio) * row_availability(r, w.scenario)
    w.plants.loc[mask, "capacity_mw"] = (
        w.plants.loc[mask, "capacity_mw"] * ratio)
    w.warnings.append(
        "Drought cut applied uniformly across hydro; reservoir operators "
        "would shift the remaining water toward the evening peak, which "
        "this model does not represent - the peak loss shown is therefore "
        "toward the pessimistic end.")
    return dict(
        type="DROUGHT", province=None, ratio=ratio, drought_year=year,
        hydro_lost_mw=round(lost, 1),
        desc=(f"DROUGHT: hydro at the June-{year} level ({ratio:.0%} of "
              f"normal) | -{lost:.0f} MW at this hour"),
        sentence=(f"ran a drought like {year}: dams produce {lost:,.0f} MW "
                  f"less at this hour ({1 - ratio:.0%} below normal)"),
    )


# DISCO-wise T&D losses vs NEPRA targets (FY2024-25, SIR 2025), built by
# data/scripts/build_disco_losses.py. Carries each DISCO's peak demand
# share, excess loss points and NEPRA's rupee valuation of the excess.
_DISCO_LOSS_PATH = "data/clean/disco_losses_fy25.json"
_disco_loss_cache: Optional[dict] = None


def disco_losses() -> Optional[dict]:
    global _disco_loss_cache
    if _disco_loss_cache is None:
        import json as _json
        from pathlib import Path as _Path
        for base in (_Path(_DISCO_LOSS_PATH),
                     _Path(__file__).resolve().parent.parent / _DISCO_LOSS_PATH):
            if base.exists():
                _disco_loss_cache = _json.loads(base.read_text())
                break
    return _disco_loss_cache


def _do_cut_losses(action: dict, w: _Working) -> dict:
    """Cut T&D losses to the NEPRA target in the chosen DISCOs.

    The excess share of each DISCO's peak demand is freed; HALF becomes
    paid demand (still drawn) and HALF disappears (people use less once
    they pay), so demand falls by half the excess - ESTIMATED split. The
    yearly saving is NEPRA's own valuation of units lost beyond target
    (SIR 2025). TESCO is already below target; HAZECO has no separate
    NEPRA determination - neither can be cut here.
    """
    data = disco_losses()
    if data is None:
        raise ValueError(
            "disco_losses_fy25.json is missing - run "
            "data/scripts/build_disco_losses.py first.")
    by_name = {d["disco"]: d for d in data["discos"]}
    eligible = {n: d for n, d in by_name.items() if d["in_scenario"]}
    sel_raw = action.get("discos")
    if not sel_raw or sel_raw == "all":
        sel = sorted(eligible)
        all_chosen = True
    else:
        req = [str(s).strip().upper() for s in sel_raw]
        unknown = [s for s in req if s not in by_name]
        if unknown:
            raise ValueError(
                f"Unknown DISCO(s): {', '.join(unknown)}. "
                f"Use: {sorted(by_name)}")
        skipped = [s for s in req if s not in eligible]
        if skipped:
            w.warnings.append(
                f"{', '.join(skipped)}: already at or below the NEPRA "
                "loss target, or no separate NEPRA figure (HAZECO); "
                "nothing to cut there.")
        sel = sorted(s for s in req if s in eligible)
        all_chosen = False
        if not sel:
            raise ValueError(
                "None of the chosen DISCOs has losses above its NEPRA "
                "target.")

    per_prov: dict[str, float] = {}
    per_disco = []
    cut_total = 0.0
    rs_bn = 0.0
    for name in sel:
        d = eligible[name]
        freed = d["peak_demand_mw"] * d["excess_pts"] / 100.0
        cut = freed * 0.5
        per_prov[d["zone"]] = per_prov.get(d["zone"], 0.0) + cut
        cut_total += cut
        rs_bn += d["impact_rs_bn"] or 0.0
        per_disco.append(dict(
            disco=name, cut_mw=round(cut, 1),
            excess_pts=d["excess_pts"],
            rs_bn=d["impact_rs_bn"]))

    old_nat = w.nat_mw
    new_nat = old_nat - cut_total
    for p in w.dem_share:
        less = per_prov.get(p, 0.0)
        w.dem_share[p] = max(0.0, (w.dem_share[p] * old_nat - less)) / new_nat
    w.nat_mw = new_nat

    who = "every DISCO" if all_chosen else ", ".join(sel)
    return dict(
        type="CUT_LOSSES", province=None,
        discos=sel, per_disco=per_disco,
        demand_cut_mw=round(cut_total, 1),
        rs_bn_saved=round(rs_bn, 1),
        desc=(f"CUT_LOSSES: {who} to the NEPRA loss target | demand "
              f"-{cut_total:.0f} MW at the hour (half the excess becomes "
              f"paid demand, half disappears, estimated) | saves "
              f"~Rs {rs_bn:.0f} bn/yr (NEPRA SIR 2025 valuation)"),
        sentence=(f"cut T&D losses to the NEPRA target in {who}: peak "
                  f"demand falls {cut_total:,.0f} MW (half the excess, "
                  f"estimated) and the sector saves about "
                  f"Rs {rs_bn:,.0f} billion a year"),
    )


_ACTION_HANDLERS = {
    "HEATWAVE":     _do_heatwave,
    "FLOOD_2022":   _do_flood_2022,
    "DROUGHT":      _do_drought,
    "CUT_LOSSES":   _do_cut_losses,
    "ADD_PLANT":    _do_add_plant,
    "ADD_BATTERY":  _do_add_battery,
    "RETIRE_PLANT": _do_retire_plant,
    "ADD_DEMAND":   _do_add_demand,
}


def _fresh_working(state: "RegionalState", scenario: str,
                   eff_nat: float) -> _Working:
    plants = state.plants_df.copy()
    if SCENARIO_ROW_COL not in plants.columns:
        plants[SCENARIO_ROW_COL] = False
    return _Working(
        state=state, scenario=scenario, plants=plants,
        dem_share=dict(state.province_dem_share), nat_mw=eff_nat,
    )


def _run_actions(actions: list, w: _Working) -> list:
    """Apply every change in order to `w`. Raises ValueError naming the index."""
    facts = []
    for i, action in enumerate(actions):
        if not isinstance(action, dict) or "type" not in action:
            raise ValueError(f"Change {i + 1}: missing 'type'.")
        atype = str(action["type"]).upper()
        handler = _ACTION_HANDLERS.get(atype)
        if handler is None:
            raise ValueError(
                f"Change {i + 1}: unknown action type '{atype}'. "
                f"Use one of {sorted(_ACTION_HANDLERS)}."
            )
        try:
            f = handler(action, w)
        except (KeyError, TypeError) as exc:
            raise ValueError(f"Change {i + 1} ({atype}): bad or missing field {exc}")
        except ValueError as exc:
            raise ValueError(f"Change {i + 1} ({atype}): {exc}")
        f["index"] = i
        facts.append(f)
    return facts


def _apply_corridor_caps(df: pd.DataFrame, derate: dict[str, float],
                         warnings: list) -> pd.DataFrame:
    """Re-run the transfer step with inter-provincial corridor capacities as
    hard caps (the flood scenario's halved corridors). ESTIMATED.

    The default pool is unconstrained; here deliverability is max-flow over
    the corridor graph at the derated capacities (measured PSS/E cut-sets x
    the estimated flood factor), rationed with the engine's proportional
    pool rule - the same machinery as the N-1 sweep. Zone allocations are
    folded back to provinces pro-rata (ICT rides with Punjab). Only the
    transfer and delivered columns change; local balances stay as solved.
    """
    import corridor_stress as _cs

    edges = _cs.derate_edges(_cs.load_corridors(), derate)
    zone_of = (lambda p: "Punjab" if p == "ICT" else p)
    prov_bal = {p: float(df.loc[p, "balance_mw"])
                for p in PROVINCES if p in df.index}
    zbal: dict[str, float] = {}
    for p, b in prov_bal.items():
        zbal[zone_of(p)] = zbal.get(zone_of(p), 0.0) + b
    surplus = {z: v for z, v in zbal.items() if v > 0}
    deficit = {z: -v for z, v in zbal.items() if v < 0}
    pool = min(sum(surplus.values()), sum(deficit.values()))
    if pool <= 0:
        return df

    T = min(_cs.max_deliverable_simple(edges, surplus, deficit), pool)
    d_caps = {z: min(_cs.max_deliverable_simple(edges, surplus,
                                                {z: deficit[z]}), deficit[z])
              for z in deficit}
    imp_alloc = _cs._ration(T, deficit, d_caps)
    e_caps = {z: min(_cs.max_deliverable_simple(edges, {z: surplus[z]},
                                                deficit), surplus[z])
              for z in surplus}
    exp_alloc = _cs._ration(T, surplus, e_caps)

    for p, b in prov_bal.items():
        z = zone_of(p)
        if b < 0 and deficit.get(z, 0) > 0:
            t = imp_alloc.get(z, 0.0) * (-b) / deficit[z]
        elif b > 0 and surplus.get(z, 0) > 0:
            t = -exp_alloc.get(z, 0.0) * b / surplus[z]
        else:
            t = 0.0
        df.loc[p, "transfer_mw"] = round(t, 1)
        df.loc[p, "delivered_balance_mw"] = round(b + t, 1)

    stranded = pool - T
    if stranded > 0.5:
        warnings.append(
            f"Flooded corridors cannot carry the full transfer: "
            f"{stranded:,.0f} MW of spare power is stuck behind "
            f"half-capacity routes, so areas outside the flood zone go "
            f"short (estimated).")
    return df


def apply_regional_scenarios(
    state: "RegionalState",
    actions: list,
    scenario: str = "peak",
    baseline_nat_mw: Optional[float] = None,
) -> "ScenarioResult":
    """
    Apply a stack of changes to ONE copy of the grid and solve it once.

    Changes are applied in the order given; order matters where it should
    (retiring a plant and adding one are different the other way round) and
    not where it shouldn't (two additions commute). Every change is validated
    on a throwaway copy first, so a bad change at position 3 fails the whole
    run rather than half-applying it.
    """
    if not isinstance(actions, list) or len(actions) == 0:
        raise ValueError("No changes given. Send at least one.")
    if len(actions) > MAX_STACKED_ACTIONS:
        raise ValueError(
            f"{len(actions)} changes requested; the limit is "
            f"{MAX_STACKED_ACTIONS} per run."
        )

    eff_nat = (baseline_nat_mw if baseline_nat_mw is not None
               else DEMAND_SCENARIOS[scenario]["mw"])

    # ── validate all before applying any ──────────────────────────────────
    # A dry run over a scratch copy: mutation is cheap, solving is not, and
    # this way an invalid change 3 never produces a half-applied result.
    _run_actions(actions, _fresh_working(state, scenario, eff_nat))

    # ── apply for real, then solve once ───────────────────────────────────
    before_df  = compute_regional_balance(state, scenario,
                                          nat_mw_override=baseline_nat_mw)
    before_sys = before_df.loc["SYSTEM", "balance_mw"]

    w = _fresh_working(state, scenario, eff_nat)
    facts = _run_actions(actions, w)

    nat_override = (w.nat_mw
                    if any(f["type"] in ("ADD_DEMAND", "HEATWAVE",
                                         "FLOOD_2022", "CUT_LOSSES")
                           and f.get("demand_rise_mw", 1) != 0
                           for f in facts)
                    else baseline_nat_mw)
    after_df = compute_regional_balance(
        state, scenario,
        plants_override=w.plants,
        nat_mw_override=nat_override,
        dem_share_override=w.dem_share,
    )
    # Flood corridor cuts cap the transfer pool (estimated). Applies only
    # when a FLOOD_2022 change named corridors; every other run keeps the
    # unconstrained pool untouched.
    corridor_derate: dict[str, float] = {}
    for f in facts:
        for c in f.get("corridor_cuts") or []:
            corridor_derate[c["corridor"]] = min(
                corridor_derate.get(c["corridor"], 1.0), float(c["factor"]))
    if corridor_derate:
        after_df = _apply_corridor_caps(after_df, corridor_derate, w.warnings)
    after_sys = after_df.loc["SYSTEM", "balance_mw"]
    delta_sys = after_sys - before_sys

    # ── narrative, built from the per-change facts ────────────────────────
    def _delivered(df: pd.DataFrame, p: str) -> float:
        if p not in df.index:
            return 0.0
        return (df.loc[p, "delivered_balance_mw"]
                if "delivered_balance_mw" in df.columns
                else df.loc[p, "balance_mw"])

    sign = "improves" if delta_sys > 0 else "worsens"
    if len(facts) == 1:
        head = facts[0]["sentence"].capitalize() + "."
    else:
        head = (f"{len(facts)} changes applied in order: "
                + "; ".join(f"({i + 1}) {f['sentence']}" for i, f in enumerate(facts))
                + ".")
    lines = [head,
             f"System balance {sign}: {before_sys:+,.0f} → {after_sys:+,.0f} MW "
             f"(Δ {delta_sys:+,.0f} MW)."]
    touched = []
    for p in PROVINCES:
        b, a = _delivered(before_df, p), _delivered(after_df, p)
        if abs(a - b) > 0.5:
            touched.append(f"{p}: {b:+,.0f} → {a:+,.0f} MW (Δ {a - b:+,.0f})")
    if touched:
        lines.append("Delivered balance by province → " + "; ".join(touched) + ".")
    if len(facts) > 1:
        lines.append(
            "Solved as one modified grid, not as separate runs added "
            "together: the transfer pool, demand shares and availability "
            "interact."
        )
    narrative = " ".join(lines)

    return ScenarioResult(
        action_desc=" + ".join(f["desc"] for f in facts),
        scenario=scenario,
        before_prov=before_df,
        after_prov=after_df,
        before_sys=before_sys,
        after_sys=after_sys,
        delta_sys=delta_sys,
        narrative=narrative,
        warnings=w.warnings,
        actions=facts,
        plants_after=w.plants,
        dem_share_after=dict(w.dem_share),
        nat_mw_after=nat_override,
    )


def apply_regional_scenario(
    state: "RegionalState",
    action: dict,
    scenario: str = "peak",
    baseline_nat_mw: Optional[float] = None,
) -> "ScenarioResult":
    """One change. Thin alias for apply_regional_scenarios([action], ...)."""
    return apply_regional_scenarios(
        state, [action], scenario=scenario, baseline_nat_mw=baseline_nat_mw
    )


# ══════════════════════════════════════════════════════════════════════════
# PRETTY PRINTER
# ══════════════════════════════════════════════════════════════════════════

def print_result(res: ScenarioResult) -> None:
    w = 70
    print(f"\n{'═' * w}")
    print(f"ACTION : {res.action_desc}")
    print(f"CONTEXT: {res.scenario.upper()} - {DEMAND_SCENARIOS[res.scenario]['time']}")
    print(f"{'═' * w}")
    if res.warnings:
        for warn in res.warnings:
            print(f"  WARNING: {warn}")
        print()

    # Province table: before vs after
    cols_b = ["avail_mw", "demand_mw", "balance_mw"]
    before = res.before_prov[cols_b]
    after  = res.after_prov[cols_b]

    hdr = (f"  {'Province':<14}  {'Avail(MW)':>10}  {'Demand(MW)':>10}  "
           f"{'Bal(MW)':>10}  │  {'Avail(MW)':>10}  {'Bal(MW)':>10}  {'Δ Bal':>9}  "
           f"{'Status':<8}")
    print(f"  {'- BEFORE -':^45}  │  {'- AFTER -':^30}  ")
    print(hdr)
    print("  " + "─" * (len(hdr) - 2))
    for prov in list(PROVINCES) + ["SYSTEM"]:
        if prov not in before.index:
            continue
        b_av = before.loc[prov, "avail_mw"]
        b_dm = before.loc[prov, "demand_mw"]
        b_bl = before.loc[prov, "balance_mw"]
        a_av = after.loc[prov,  "avail_mw"]
        a_dm = after.loc[prov,  "demand_mw"]
        a_bl = after.loc[prov,  "balance_mw"]
        delta = a_bl - b_bl
        status = res.after_prov.loc[prov, "status"]
        sep   = "═" if prov == "SYSTEM" else " "
        flag  = "◄" if abs(delta) > 0.5 else " "
        print(f"  {prov:<14}  {b_av:>10,.0f}  {b_dm:>10,.0f}  {b_bl:>+10,.0f}"
              f"  │  {a_av:>10,.0f}  {a_bl:>+10,.0f}  {delta:>+8,.0f} {flag} {status}")

    print(f"\n  SUMMARY: {res.narrative}")
    print(f"\n  Labels - generation: measured (OpenGridPK nameplate MW)")
    print(f"           avail factors: assumption (NEPRA SOIR-2024 / IGCEP-2024 refs)")
    print(f"           demand share: estimated (PTGM 2015 population proxy)")
    print(f"           SYSTEM view: assumes full national interconnection (not power-flow)")


# ══════════════════════════════════════════════════════════════════════════
# MAIN - 3 DEMO SCENARIOS
# ══════════════════════════════════════════════════════════════════════════

def main():
    print("Loading regional state…")
    state = load_regional_state()

    # ── Print province demand shares (provenance) ─────────────────────────
    print("\n=== PROVINCIAL DEMAND SHARES (used throughout) ===")
    nat_mw = DEMAND_SCENARIOS["peak"]["mw"]
    for p in PROVINCES:
        sh = state.province_dem_share.get(p, 0.0)
        print(f"  {p:<15}: {sh*100:.1f}%  ({sh*nat_mw:,.0f} MW at peak)")
    print(f"  Source: {state.dem_share_source}")
    ke_share = KE_PEAK_FY2425_MW / nat_mw * 100
    sindh_sh  = state.province_dem_share.get("Sindh", 0) * 100
    print(f"\n  Cross-check - KE (Karachi only, Sindh): {ke_share:.1f}% measured vs "
          f"Sindh PTGM total {sindh_sh:.1f}%. Difference = non-Karachi Sindh demand "
          f"(HESCO/SEPCO) plus PTGM population-demand ratio effect.")

    # ── Baseline ──────────────────────────────────────────────────────────
    print(f"\n=== BASELINE (PEAK, {DEMAND_SCENARIOS['peak']['mw']:,} MW) ===")
    base_df = compute_regional_balance(state, "peak")
    cols = ["nameplate_mw", "avail_mw", "demand_mw", "balance_mw", "balance_pct", "status"]
    print(base_df[cols].to_string())
    print(f"\n  (Labels: gen=measured/OpenGridPK; avail=assumption; "
          f"demand=estimated/PTGM; SYSTEM=assumes full interconnection)")

    # ═════════════════════════════════════════════════════════════════════
    # SCENARIO A: Add 500 MW solar near Multan
    # ═════════════════════════════════════════════════════════════════════
    solar_action = {
        "type": "ADD_PLANT", "fuel": "solar", "capacity_mw": 500,
        "lat": 30.19, "lon": 71.47, "name": "Proposed Multan Solar Park (500 MW)",
    }
    print(f"\n{'━'*70}")
    print("SCENARIO A - Add 500 MW solar near Multan")
    print("━"*70)

    r_day   = apply_regional_scenario(state, solar_action, scenario="peak")
    r_night = apply_regional_scenario(state, solar_action, scenario="night_peak")
    print_result(r_day)

    night_base = compute_regional_balance(state, "night_peak")
    nb_sys  = night_base.loc["SYSTEM", "balance_mw"]
    na_sys  = r_night.after_sys
    print(f"\n  NIGHT-PEAK CONTRAST ({DEMAND_SCENARIOS['night_peak']['mw']:,} MW, Jan ~20:00):")
    print(f"    Solar availability at night_peak = 0% - ZERO contribution.")
    print(f"    System balance: {nb_sys:+,.0f} MW → {na_sys:+,.0f} MW (unchanged)")
    print(f"    FY25's summer peak also falls ~23:00 - solar adds ZERO at peak too;")
    print(f"    its effect shows only in the average scenario. To cover evening")
    print(f"    deficits, pair with battery storage or flexible thermal.")

    # ═════════════════════════════════════════════════════════════════════
    # SCENARIO B: Retire Bin Qasim Power Plant (gas, 2,355 MW, Karachi → Sindh)
    # ═════════════════════════════════════════════════════════════════════
    retire_action = {"type": "RETIRE_PLANT", "plant_ref": "Bin Qasim"}

    print(f"\n{'━'*70}")
    print("SCENARIO B - Retire Bin Qasim Power Plant (gas, 2,355 MW, Karachi/Sindh)")
    print("━"*70)
    hit = state.plants_df[
        state.plants_df["name"].str.contains("Bin Qasim", case=False, na=False)
    ]
    af_gas = AVAIL["peak"]["gas"]
    print(f"  Plant: {hit[['name','fuel','capacity_mw','province']].to_string(index=False)}")
    print(f"  Available MW being removed (peak, gas {af_gas:.0%}): "
          f"{hit['capacity_mw'].sum() * af_gas:,.0f} MW")

    r_retire = apply_regional_scenario(state, retire_action, scenario="peak")
    print_result(r_retire)

    # ═════════════════════════════════════════════════════════════════════
    # SCENARIO C: Add 1,000 MW wind near Jhimpir (Sindh)
    # ═════════════════════════════════════════════════════════════════════
    wind_action = {
        "type": "ADD_PLANT", "fuel": "wind", "capacity_mw": 1_000,
        "lat": 24.93, "lon": 67.73, "name": "Jhimpir Wind Extension (1,000 MW)",
    }
    print(f"\n{'━'*70}")
    print("SCENARIO C - Add 1,000 MW wind near Jhimpir corridor (Sindh)")
    print("━"*70)
    print("  Jhimpir (lat 24.93, lon 67.73): Pakistan's primary wind corridor.")
    print(f"  Existing Gharo/Jhimpir capacity ~600 MW. Province: Sindh.")

    r_wind_peak = apply_regional_scenario(state, wind_action, scenario="peak")
    r_wind_avg  = apply_regional_scenario(state, wind_action, scenario="average")
    print_result(r_wind_peak)

    avg_base = compute_regional_balance(state, "average")
    av_bs = avg_base.loc["SYSTEM", "balance_mw"]
    av_af = r_wind_avg.after_sys
    wf_avg = AVAIL["average"]["wind"]
    print(f"\n  AVERAGE CONTEXT: wind factor {wf_avg:.0%} → "
          f"{1000*wf_avg:.0f} MW available. "
          f"System: {av_bs:+,.0f} → {av_af:+,.0f} MW (Δ {av_af-av_bs:+,.0f} MW)")

    # ═════════════════════════════════════════════════════════════════════
    # COMPARISON TABLE
    # ═════════════════════════════════════════════════════════════════════
    base_sys = base_df.loc["SYSTEM", "balance_mw"]
    print(f"\n{'═'*70}")
    print("COMPARISON TABLE - system balance, all scenarios (peak unless noted)")
    print(f"{'═'*70}")
    print(f"  {'Scenario':<46} {'Sys balance':>12}  {'Δ vs baseline':>14}")
    print(f"  {'-'*74}")
    rows_tbl = [
        (f"Baseline (peak, {DEMAND_SCENARIOS['peak']['mw']:,} MW)", base_sys, 0.0),
        ("A1: +500 MW solar Multan   (peak ~23:00)", r_day.after_sys,       r_day.delta_sys),
        ("A2: +500 MW solar Multan   (night)",     r_night.after_sys,       0.0),
        ("B:  Retire Bin Qasim 2,355 MW gas",      r_retire.after_sys,      r_retire.delta_sys),
        ("C1: +1,000 MW wind Jhimpir (peak)",      r_wind_peak.after_sys,   r_wind_peak.delta_sys),
        ("C2: +1,000 MW wind Jhimpir (average)",   r_wind_avg.after_sys,    r_wind_avg.delta_sys),
    ]
    for label, bal, delta in rows_tbl:
        note = "← baseline" if "Baseline" in label else (
               "(unchanged - solar=0 at night)" if "night" in label else "")
        print(f"  {label:<46} {bal:>+12,.0f}  {delta:>+13,.0f}  {note}")

    print(f"\n  All figures: zonal energy balance (MW available vs MW demanded by province).")
    print(f"  SYSTEM row assumes full national interconnection - Pakistan is one sync grid.")
    print(f"  Does NOT show: within-province line congestion, inter-provincial transfer")
    print(f"  limits, T&D losses (~18% PER-2025), or merit-order dispatch. (Step 10: power-flow.)")
    print(f"\nStep 9b complete.")


if __name__ == "__main__":
    main()
