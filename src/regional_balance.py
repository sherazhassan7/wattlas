"""
regional_balance.py — Step 9b: Province-level zonal energy balance + scenario engine

REFRAME (replaces Step 9 component-based model)
-----------------------------------------------
The 360 OSM graph components are a DATA ARTIFACT — missing lines in the OSM export,
not real electrical islands. Pakistan runs as ONE synchronous AC grid (NTDC backbone +
K-Electric in Karachi, synchronized since 2009). Modeling balance per OSM component
incorrectly stranded generation: Multan solar and Jhimpir wind showed "no backbone
impact" only because they landed in disconnected graph fragments, not for any physical
reason. This step corrects that.

METHOD: ZONAL ENERGY BALANCE — two simultaneous views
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
• Within-province line congestion — whether Ghazi-Barotha (KPK border) can deliver
  to Lahore within Punjab requires AC power-flow with line impedances (Step 10).
• Inter-provincial transfer limits — Guddu→Muzaffargarh 500 kV has finite capacity.
  The System View assumes unconstrained transfer. This is an upper-bound assumption.
• T&D losses: ~18% nationally (PER-2025 p.19) — not applied here.
• Merit-order dispatch.

PROVINCIAL DEMAND SHARES
--------------------------
Source: PTGM 2015 city-population spatial weights (272 cities, 43.3M people),
assigned to provinces by coordinate. Labeled: "estimated — PTGM 2015 population proxy."
Cross-check: K-Electric (Karachi, Sindh) peak FY24-25 medium scenario = 4,290 MW =
14.7% of the 29,201 MW national peak (FY25 NPCC max; KE anchor: IGCEP-2024 Table 4-7,
measured). Our model's Sindh share will be higher than 14.7% because PTGM captures all
of Sindh (not just Karachi),
and because Karachi's large population doesn't translate linearly to per-MW demand.
No DISCO-wise provincial GWh splits were available in our extracted data.

AVAILABILITY FACTORS: same as Step 8 — labeled as assumptions, with one measured
exception: peak.solar = 0.00 (NPCC grid-solar output is 0.0 MW at the FY25 ~23:00
binding hours; the peak scenario models the evening peak).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import numpy as np
import pandas as pd

# ══════════════════════════════════════════════════════════════════════════
# CONSTANTS
# ══════════════════════════════════════════════════════════════════════════

PROVINCES = ["Punjab", "Sindh", "KPK", "Balochistan", "ICT", "AJK/GB"]

# ── K-Electric anchors (used in the night_peak total and as cross-checks) ────
# KE summer peak: measured reference figure from IGCEP-2024 Table 4-7 (p.33),
# FY24-25 medium scenario ("NTDC=25,579 + KE=4,290") — pk_demand_reference.csv.
KE_PEAK_FY2425_MW = 4_290
KE_SOURCE = "IGCEP-2024 Table 4-7, K-Electric FY24-25 medium scenario peak"

# Winter-evening / summer-peak ratio: ~0.60, implied by TSEP-2024 p.49
# Table 5-8 (Jan-2027 NTDC+DISCOs 15,927 MW vs July-2026 summer ~26-27 GW) —
# recorded as winter_peak_fraction_of_summer in pk_demand_reference.csv.
KE_WINTER_RATIO = 0.60

# DERIVED ESTIMATE — NOT MEASURED. TSEP's Jan-2027 winter-evening case
# excludes K-Electric, but our provincial demand shares (PTGM) include
# Karachi. To keep the total and the shares consistent, a KE winter-evening
# component is DERIVED from two cited anchors and added to the total:
#     KE winter evening ≈ KE summer peak (IGCEP-2024 T4-7, 4,290 MW)
#                         × winter/summer ratio (TSEP-2024-implied, 0.60)
#                       = 2,574 MW
# Anchor choice: the FY24-25 medium-scenario peak (4,290) is used because
# its vintage sits closest to the Jan-2027 TSEP case and it is the
# engine's established KE anchor. The FY22-23 ACTUAL KE peak is 3,654 MW
# (pk_demand_reference.csv, IGCEP Table 4-5) and would give 2,192 MW —
# i.e. the derived component carries roughly ±400 MW anchor sensitivity.
# The national winter/summer ratio is applied to KE for lack of a
# KE-specific winter figure; Karachi's milder winters may make the true
# ratio lower. Labeled "derived estimate" everywhere the total is shown.
KE_NIGHT_PEAK_MW = round(KE_PEAK_FY2425_MW * KE_WINTER_RATIO)   # 2,574

DEMAND_SCENARIOS: dict[str, dict] = {
    # FY25 refresh (demand only; fleet/derating untouched). Basis = NPCC
    # "computed demand" (served + load-management estimate) — the same series
    # PER-2025 p.36 reported as 30,150 MW for FY24 (npcc_hourly.csv holds
    # 30,150.274 at 2023-08-22 14:00; the old label's "Aug-2024" was misdated).
    # FY2024-25 max on this series: 29,201 MW at 2025-06-20 23:00.
    # SIR-2025 p.193's max-day profile (22-Jul-2024, 28,837 MW) matches this
    # series to the MW but predates the Jun-2025 peak; SIR-2025 p.194's
    # month-wise table (28,306 MW, Jul) is demand MET — a lower, served basis.
    # The binding hour is ~23:00: rooftop solar has pushed the net system peak
    # into the evening (47 of the FY25 top-50 demand hours fall 19:00–01:00).
    # The scenario therefore models the EVENING peak — solar availability 0.00
    # (measured: NPCC grid-solar output is 0.0 MW in all top-10 FY25 demand
    # hours) and a 33°C reference temperature (derived — see SCENARIO_REF_TEMP).
    "peak": {
        "mw":   29_201,
        "label": ("measured: NPCC hourly computed demand (permissioned, via "
                  "ISMO), FY2024-25 max, 20-Jun-2025 23:00; same basis as "
                  "PER-2025's FY24 figure (30,150 MW); corroborated by "
                  "SIR-2025 p.193 (22-Jul-2024 hour matches series exactly)"),
        "time":  "summer evening peak ~23:00 (Jun)",
    },
    "night_peak": {
        "mw":   15_927 + KE_NIGHT_PEAK_MW,   # 18,501 — KE-inclusive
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

# Per-fuel availability factors — ASSUMPTIONS, with one measured exception:
# peak.solar = 0.00 — the peak scenario models the ~23:00 FY25 binding hour,
# where NPCC grid-solar output is 0.0 MW (measured, all top-10 demand hours).
# Measured single-hour utilisations at that hour differ from other assumed
# factors too (wind ~0.50 vs 0.22; hydel ~0.64–0.71 vs 0.55; nuclear 0.53 vs
# 0.85 — Jun-2025 outage), but utilisation ≠ availability (dispatch outcome
# vs planning ceiling), so those are FLAGGED here, not folded in.
# Sources: NEPRA SOIR-2024, IGCEP-2024 Annex B-5, PAEC annual reports.
AVAIL: dict[str, dict[str, float]] = {
    "peak": {
        "gas": 0.60, "oil": 0.45, "coal": 0.70, "diesel": 0.45,
        "nuclear": 0.85, "hydro": 0.55, "solar": 0.00, "wind": 0.22,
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
# Battery storage (scenario-only fuel; ADD_BATTERY action) — ASSUMPTIONS:
# discharges at rated power at the evening/night binding hour (1.0);
# energy-neutral across an average day (0.0 — it shifts, it doesn't add).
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
            _SOLAR_SITES = pd.read_csv("data/clean/solar_resource.csv")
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
            _WIND_SITES = pd.read_csv("data/clean/wind_resource.csv")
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
# Source: REAL PAKISTANI DATA — NPCC Computed Demand + REWDP weather, Jul 2023–Nov 2024.
# Method: NPCC hourly demand merged with demand-weighted national temperature (6 REWDP cities:
#   Islamabad, Karachi, Lahore, Multan, Peshawar, Skardu; weighted by provincial demand share).
#   Demand binned by 1°C, linear regression on bin averages in 26-40°C range (15 bins, 12,433 obs).
#   Raw hourly R² = 0.6145 (diurnal/seasonal noise). Bin-mean R² = 0.7129.
# LABEL: measured — NPCC hourly demand + REWDP weather, PK-specific.
#   Replaces Bangladesh proxy (was 435 MW/°C at BD scale, R²=0.906, labelled
#   "Bangladesh proxy — not measured Pakistani temperature response").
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
# peak = 33°C — DERIVED, not measured at the anchor: the FY25 anchor hour
#   (20-Jun-2025 23:00) lies outside the REWDP window (ends Nov-2024), so we use
#   the measured 33.2°C at the analogous 22-Jul-2024 23:00 peak (28,837 MW, same
#   slot) and the top-30 summer 22–23h peak-hour distribution (mean 32.0,
#   p10–p90 30.6–33.2°C). The old 40.0 was mis-anchored even for daytime: the
#   2023-08-22 14:00 anchor hour measured 36.0°C demand-weighted — 40 described
#   Punjab afternoon air temperature, not the demand-weighted scale the slope uses.
# night_peak is excluded — winter evening temperature-demand slope is not reliably
# estimated from the 17-month overlap (mostly warm-season data); Pakistan heating
# demand is negligible anyway.
SCENARIO_REF_TEMP: dict[str, float] = {
    "peak":    33.0,   # derived — evening-peak analogue (see comment above)
    "average": 25.0,   # annual mean — measured 12,557 MW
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
    # component (KE_NIGHT_PEAK_MW — derived estimate, cited anchors), so the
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


# ══════════════════════════════════════════════════════════════════════════
# LOAD DATA
# ══════════════════════════════════════════════════════════════════════════

def load_regional_state(
    plants_path  = "data/clean/plants_master.csv",
    weights_path = "data/clean/pk_spatial_weights.csv",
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
    # component — see DEMAND_SCENARIOS), matching the KE-inclusive shares.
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
        # Per-row availability so scenario solar can carry its LOCATION'S
        # capacity factor (solar_cf column). Semantics: solar is 0.00 at
        # peak/night_peak everywhere (dark at the binding hours); the
        # location CF applies at the "average" scenario only. Rows
        # without solar_cf use the fleet AVAIL table as before.
        def _row_af(r) -> float:
            f = str(r.fuel).lower().strip()
            cf = getattr(r, "solar_cf", None)
            if f == "solar" and cf is not None and pd.notna(cf):
                return 0.0 if scenario in ("peak", "night_peak") else float(cf)
            wcf = getattr(r, "wind_cf", None)
            if f == "wind" and wcf is not None and pd.notna(wcf):
                # location-scaled, nonzero at the peak: wind blows at night
                return avail_d["wind"] * (float(wcf) / WIND_REF_CF)
            return avail_d.get(f, avail_d["unknown"])

        valid["_avail_mw"] = [
            float(r.capacity_mw) * _row_af(r) for r in valid.itertuples()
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
    # This is NOT power-flow — it shows what COULD be delivered if the national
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

    LABEL: measured — NPCC Computed Demand + REWDP weather, PK-specific.
    """
    if scenario not in SCENARIO_REF_TEMP:
        return 0.0, (
            "Temperature adjustment not applied to the night_peak scenario. "
            "The 17-month NPCC/REWDP overlap is summer-heavy and does not reliably "
            "characterise the winter evening temperature-demand slope. "
            "Heating demand is negligible in Pakistan."
        )
    T_ref    = SCENARIO_REF_TEMP[scenario]
    slope_pk = TEMP_SENSITIVITY["slope_pk_mwpc"]   # direct PK slope — no scaling needed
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

def apply_regional_scenario(
    state: RegionalState,
    action: dict,
    scenario: str = "peak",
    baseline_nat_mw: Optional[float] = None,
) -> ScenarioResult:
    """
    Apply one action to the regional model and return before/after.

    action keys
    -----------
    ADD_PLANT   : fuel, capacity_mw, lat, lon, name (optional)
    RETIRE_PLANT: plant_ref (name substring)
    ADD_DEMAND  : demand_mw, plus one of: province (str) | lat+lon

    baseline_nat_mw: override the scenario's default national demand MW
    (used for temperature-adjusted demand). None → use measured scenario value.
    """
    warnings: list[str] = []
    atype = action["type"]

    # Effective baseline demand — may be temperature-adjusted
    eff_nat = baseline_nat_mw if baseline_nat_mw is not None else DEMAND_SCENARIOS[scenario]["mw"]

    before_df  = compute_regional_balance(state, scenario, nat_mw_override=baseline_nat_mw)
    before_sys = before_df.loc["SYSTEM", "balance_mw"]

    plants_mod     = state.plants_df.copy()
    dem_share_mod  = dict(state.province_dem_share)
    nat_override: Optional[float] = baseline_nat_mw  # carry temp adjustment through to after
    action_desc = ""

    # ─────────────────────────────────────────────────────────────────────
    if atype == "ADD_PLANT":
        fuel   = str(action["fuel"]).lower().strip()
        cap_mw = float(action["capacity_mw"])
        lat    = float(action["lat"])
        lon    = float(action["lon"])
        name   = action.get("name", f"Proposed {cap_mw:.0f} MW {fuel}")
        prov   = province_label(lat, lon)
        af     = AVAIL[scenario].get(fuel, AVAIL[scenario]["unknown"])
        solar_cf = None
        wind_cf = None
        cf_note = ""
        if fuel == "wind":
            site, dist_km = nearest_wind_site(lat, lon)
            if site is not None:
                if dist_km > 150:
                    # No characterised site nearby: use the LOW inland
                    # estimate, never the corridor's strength. Inland
                    # Pakistani wind is genuinely poor.
                    wind_cf = WIND_INLAND_FALLBACK_CF
                    cf_note = (f" | wind CF {wind_cf:.1%} "
                               f"(inland regional estimate)")
                    warnings.append(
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
                # scale the scenario factor, do NOT zero at peak: wind
                # blows at night, so the location effect shows at 23:00
                af = AVAIL[scenario]["wind"] * (wind_cf / WIND_REF_CF)
            else:
                warnings.append(
                    "Wind resource file unavailable; fleet-average wind "
                    "factor used for this addition."
                )
        if fuel == "solar":
            site, dist_km = nearest_solar_site(lat, lon)
            if site is not None:
                solar_cf = float(site.capacity_factor)
                cf_note = (f" | solar CF {solar_cf:.1%} "
                           f"({site.city}, {dist_km:.0f} km)")
                if scenario == "average":
                    af = solar_cf
                if dist_km > 150:
                    warnings.append(
                        f"Nearest solar-resource site is {site.city}, "
                        f"{dist_km:.0f} km away; its capacity factor "
                        f"({solar_cf:.1%}) is used as a fallback for this "
                        f"location."
                    )
            else:
                warnings.append(
                    "Solar resource file unavailable; fleet-average solar "
                    "factor used for this addition."
                )
        avail  = cap_mw * af

        action_desc = (
            f"ADD_PLANT: {name} | fuel={fuel} | nameplate={cap_mw:.0f} MW "
            f"| lat={lat}, lon={lon} → province={prov}{cf_note}"
        )

        if fuel == "solar" and scenario == "night_peak":
            warnings.append(
                f"Solar availability at night_peak = 0%. "
                f"The {cap_mw:.0f} MW nameplate contributes 0 MW at "
                f"{DEMAND_SCENARIOS[scenario]['time']}."
            )
        if avail == 0:
            warnings.append(
                f"Effective available MW = 0 (fuel='{fuel}', "
                f"availability={af:.0%} at {scenario}). No balance change."
            )

        new_row = pd.DataFrame([{
            "name": name, "capacity_mw": cap_mw, "fuel": fuel,
            "lat": lat, "lon": lon, "province": prov,
            "source": "scenario (hypothetical)",
            "solar_cf": solar_cf,
            "wind_cf": wind_cf,
        }])
        plants_mod = pd.concat([plants_mod, new_row], ignore_index=True)

    # ─────────────────────────────────────────────────────────────────────
    elif atype == "ADD_BATTERY":
        # Battery storage: power_mw (discharge rating), duration_h (energy
        # = power x duration), province. At the evening-peak snapshot it
        # contributes its full power rating (AVAIL battery peak = 1.0,
        # assumption); the MWh limit across the 21:00-02:00 window is the
        # battery scenario analysis' job (src/battery_scenario.py). All
        # derived.
        power_mw   = float(action["power_mw"])
        duration_h = float(action.get("duration_h", 4))
        prov       = str(action["province"])
        if prov not in PROVINCES:
            raise ValueError(f"Unknown province '{prov}'. Use: {PROVINCES}")
        if power_mw <= 0:
            raise ValueError("power_mw must be positive")
        if duration_h < 1:
            warnings.append(
                f"duration {duration_h:.1f} h < 1 h: the battery cannot "
                f"sustain its rating for the snapshot hour; treating energy "
                f"as limiting in the evening-window analysis."
            )
        name = action.get(
            "name", f"Scenario battery {power_mw:.0f} MW / "
                    f"{power_mw * duration_h:.0f} MWh ({prov})")
        action_desc = (
            f"ADD_BATTERY: {name} | power={power_mw:.0f} MW | "
            f"energy={power_mw * duration_h:.0f} MWh "
            f"({duration_h:.0f} h) | province={prov}"
        )
        if scenario == "average":
            warnings.append(
                "A battery is energy-neutral across an average day; it "
                "shifts demand, it doesn't add supply. Availability 0 at "
                "'average'; evaluate it at the evening peak."
            )
        new_row = pd.DataFrame([{
            "name": name, "capacity_mw": power_mw, "fuel": "battery",
            "lat": None, "lon": None, "province": prov,
            "source": "scenario (hypothetical)",
        }])
        plants_mod = pd.concat([plants_mod, new_row], ignore_index=True)

    # ─────────────────────────────────────────────────────────────────────
    elif atype == "RETIRE_PLANT":
        ref  = action["plant_ref"]
        mask = plants_mod["name"].fillna("").str.contains(ref, case=False, regex=False)
        hits = plants_mod[mask]

        if len(hits) == 0:
            available = list(state.plants_df["name"].dropna().head(30))
            raise ValueError(
                f"No plant matching '{ref}'. "
                f"Sample available names: {available}"
            )
        if len(hits) > 5:
            raise ValueError(
                f"'{ref}' matches {len(hits)} plants. Be more specific.\n"
                + hits[["name", "fuel", "capacity_mw"]].to_string()
            )

        prov = hits["province"].iloc[0] if "province" in hits.columns else "unknown"
        total_cap = hits["capacity_mw"].sum(skipna=True)
        af  = AVAIL[scenario].get(
            str(hits["fuel"].iloc[0]).lower().strip(), AVAIL[scenario]["unknown"]
        )
        action_desc = (
            f"RETIRE_PLANT: '{ref}' → {len(hits)} plant(s) | "
            f"nameplate={total_cap:.0f} MW | province={prov}"
        )
        plants_mod = plants_mod[~mask].copy()

    # ─────────────────────────────────────────────────────────────────────
    elif atype == "ADD_DEMAND":
        delta_mw = float(action["demand_mw"])

        if "province" in action:
            target_prov = action["province"]
            if target_prov not in PROVINCES:
                raise ValueError(
                    f"Unknown province '{target_prov}'. Use one of: {PROVINCES}"
                )
            loc_desc = f"province={target_prov}"
        elif "lat" in action and "lon" in action:
            target_prov = province_label(float(action["lat"]), float(action["lon"]))
            loc_desc    = f"lat={action['lat']}, lon={action['lon']} → {target_prov}"
        else:
            raise ValueError("ADD_DEMAND needs 'province' or 'lat'+'lon'.")

        action_desc = f"ADD_DEMAND: +{delta_mw:.0f} MW at {loc_desc}"

        old_nat = eff_nat          # may be temperature-adjusted baseline
        new_nat = old_nat + delta_mw
        nat_override = new_nat

        # Renormalize: existing provinces proportional to old_nat; new delta → target_prov
        for p in dem_share_mod:
            dem_share_mod[p] = dem_share_mod[p] * old_nat / new_nat
        dem_share_mod[target_prov] = (
            dem_share_mod.get(target_prov, 0.0) + delta_mw / new_nat
        )

    else:
        raise ValueError(
            f"Unknown action type '{atype}'. Use ADD_PLANT, RETIRE_PLANT, or ADD_DEMAND."
        )

    # ── After ─────────────────────────────────────────────────────────────
    after_df = compute_regional_balance(
        state, scenario,
        plants_override=plants_mod,
        nat_mw_override=nat_override,
        dem_share_override=dem_share_mod,
    )
    after_sys = after_df.loc["SYSTEM", "balance_mw"]
    delta_sys = after_sys - before_sys

    # ── Narrative ─────────────────────────────────────────────────────────
    sign = "improves" if delta_sys > 0 else "worsens"

    def _delivered(df: pd.DataFrame, p: str) -> float:
        if p not in df.index:
            return 0.0
        return df.loc[p, "delivered_balance_mw"] if "delivered_balance_mw" in df.columns \
               else df.loc[p, "balance_mw"]

    if atype == "ADD_PLANT":
        prov_b = _delivered(before_df, prov)
        prov_a = _delivered(after_df,  prov)
        narrative = (
            f"Adding {cap_mw:.0f} MW {fuel} near ({lat}, {lon}), assigned to {prov}. "
            f"Availability factor ({scenario}): {af:.0%} → {avail:.0f} MW available. "
            f"System balance {sign}: {before_sys:+,.0f} → {after_sys:+,.0f} MW "
            f"(Δ {delta_sys:+,.0f} MW). "
            f"{prov} delivered balance: {prov_b:+,.0f} → {prov_a:+,.0f} MW."
        )
        if fuel == "solar":
            night_af = AVAIL["night_peak"]["solar"]
            narrative += (
                f" Note: at night_peak, solar contributes {night_af:.0%} of nameplate "
                f"({cap_mw * night_af:.0f} MW)."
            )

    elif atype == "RETIRE_PLANT":
        prov_b = _delivered(before_df, prov)
        prov_a = _delivered(after_df,  prov)
        # Find which deficit provinces lose imports (their delivered balance worsens)
        ripple = []
        for rp in PROVINCES:
            if rp == prov:
                continue
            rb = _delivered(before_df, rp)
            ra = _delivered(after_df,  rp)
            if abs(ra - rb) > 0.5:
                ripple.append(f"{rp}: {rb:+,.0f} → {ra:+,.0f} MW (Δ {ra-rb:+,.0f})")
        narrative = (
            f"Retiring '{ref}' ({total_cap:.0f} MW nameplate, {prov}). "
            f"Available capacity removed: {total_cap * af:.0f} MW. "
            f"System balance {sign}: {before_sys:+,.0f} → {after_sys:+,.0f} MW "
            f"(Δ {delta_sys:+,.0f} MW). "
            f"{prov} delivered balance: {prov_b:+,.0f} → {prov_a:+,.0f} MW."
        )
        if ripple:
            narrative += " Transfer ripple → " + "; ".join(ripple) + "."

    elif atype == "ADD_BATTERY":
        prov_b = _delivered(before_df, prov)
        prov_a = _delivered(after_df,  prov)
        narrative = (
            f"Adding a {power_mw:.0f} MW / {power_mw * duration_h:.0f} MWh "
            f"battery in {prov}. At the {DEMAND_SCENARIOS[scenario]['time']} "
            f"it discharges at rated power (assumption). "
            f"System balance {sign}: {before_sys:+,.0f} → {after_sys:+,.0f} MW "
            f"(Δ {delta_sys:+,.0f} MW). "
            f"{prov} delivered balance: {prov_b:+,.0f} → {prov_a:+,.0f} MW. "
            f"The {duration_h:.0f} h energy limit binds across the evening "
            f"window, not at this snapshot; see the evening-window curve."
        )

    else:
        narrative = (
            f"Adding {delta_mw:.0f} MW demand at {loc_desc} "
            f"(national total: {old_nat:,.0f} → {nat_override:,.0f} MW). "
            f"System balance {sign}: {before_sys:+,.0f} → {after_sys:+,.0f} MW "
            f"(Δ {delta_sys:+,.0f} MW)."
        )

    return ScenarioResult(
        action_desc=action_desc,
        scenario=scenario,
        before_prov=before_df,
        after_prov=after_df,
        before_sys=before_sys,
        after_sys=after_sys,
        delta_sys=delta_sys,
        narrative=narrative,
        warnings=warnings,
    )


# ══════════════════════════════════════════════════════════════════════════
# PRETTY PRINTER
# ══════════════════════════════════════════════════════════════════════════

def print_result(res: ScenarioResult) -> None:
    w = 70
    print(f"\n{'═' * w}")
    print(f"ACTION : {res.action_desc}")
    print(f"CONTEXT: {res.scenario.upper()} — {DEMAND_SCENARIOS[res.scenario]['time']}")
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
    print(f"  {'— BEFORE —':^45}  │  {'— AFTER —':^30}  ")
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
    print(f"\n  Labels — generation: measured (OpenGridPK nameplate MW)")
    print(f"           avail factors: assumption (NEPRA SOIR-2024 / IGCEP-2024 refs)")
    print(f"           demand share: estimated (PTGM 2015 population proxy)")
    print(f"           SYSTEM view: assumes full national interconnection (not power-flow)")


# ══════════════════════════════════════════════════════════════════════════
# MAIN — 3 DEMO SCENARIOS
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
    print(f"\n  Cross-check — KE (Karachi only, Sindh): {ke_share:.1f}% measured vs "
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
    print("SCENARIO A — Add 500 MW solar near Multan")
    print("━"*70)

    r_day   = apply_regional_scenario(state, solar_action, scenario="peak")
    r_night = apply_regional_scenario(state, solar_action, scenario="night_peak")
    print_result(r_day)

    night_base = compute_regional_balance(state, "night_peak")
    nb_sys  = night_base.loc["SYSTEM", "balance_mw"]
    na_sys  = r_night.after_sys
    print(f"\n  NIGHT-PEAK CONTRAST ({DEMAND_SCENARIOS['night_peak']['mw']:,} MW, Jan ~20:00):")
    print(f"    Solar availability at night_peak = 0% — ZERO contribution.")
    print(f"    System balance: {nb_sys:+,.0f} MW → {na_sys:+,.0f} MW (unchanged)")
    print(f"    FY25's summer peak also falls ~23:00 — solar adds ZERO at peak too;")
    print(f"    its effect shows only in the average scenario. To cover evening")
    print(f"    deficits, pair with battery storage or flexible thermal.")

    # ═════════════════════════════════════════════════════════════════════
    # SCENARIO B: Retire Bin Qasim Power Plant (gas, 2,355 MW, Karachi → Sindh)
    # ═════════════════════════════════════════════════════════════════════
    retire_action = {"type": "RETIRE_PLANT", "plant_ref": "Bin Qasim"}

    print(f"\n{'━'*70}")
    print("SCENARIO B — Retire Bin Qasim Power Plant (gas, 2,355 MW, Karachi/Sindh)")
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
    print("SCENARIO C — Add 1,000 MW wind near Jhimpir corridor (Sindh)")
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
    print("COMPARISON TABLE — system balance, all scenarios (peak unless noted)")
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
               "(unchanged — solar=0 at night)" if "night" in label else "")
        print(f"  {label:<46} {bal:>+12,.0f}  {delta:>+13,.0f}  {note}")

    print(f"\n  All figures: zonal energy balance (MW available vs MW demanded by province).")
    print(f"  SYSTEM row assumes full national interconnection — Pakistan is one sync grid.")
    print(f"  Does NOT show: within-province line congestion, inter-provincial transfer")
    print(f"  limits, T&D losses (~18% PER-2025), or merit-order dispatch. (Step 10: power-flow.)")
    print(f"\nStep 9b complete.")


if __name__ == "__main__":
    main()
