"""
Wattlas FastAPI backend - thin wrapper over src/regional_balance.py.

All energy-balance logic lives in the engine. This module only:
  - loads engine state once at startup
  - serialises engine output to JSON
  - applies CORS so localhost:3000 can call localhost:8000

Run from the project ROOT:
    venv/bin/uvicorn api.main:app --reload --port 8000

Endpoints
---------
GET  /health
GET  /baseline?scenario=peak|night_peak|average
POST /scenario
GET  /plants
"""

from __future__ import annotations

import logging
import math
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

import pandas as pd
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded

# ── Engine import ─────────────────────────────────────────────────────────────
# The engine lives in src/, which is not a package on sys.path by default.
# Adding it here keeps the engine untouched (no __init__.py pollution).
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from regional_balance import (          # noqa: E402  (after sys.path manipulation)
    apply_regional_scenarios,
    DEMAND_SCENARIOS,
    PROVINCES,
    SCENARIO_REF_TEMP,
    TEMP_SENSITIVITY,
    ScenarioResult,
    apply_regional_scenario,
    compute_regional_balance,
    load_regional_state,
    temp_demand_delta,
)
from corridor_stress import (           # noqa: E402
    HONEST_LABEL as CORRIDOR_MODEL_LABEL,
    corridor_stress_from_balance,
    load_corridors,
    zone_balances,
)
from battery_scenario import evening_battery_analysis  # noqa: E402
from emissions import annotate_emissions, dispatch_emissions  # noqa: E402
from load_shedding import shedding_block  # noqa: E402
from regional_balance import AVAIL, disco_losses  # noqa: E402

# ── Application state ─────────────────────────────────────────────────────────

_state: Any = None          # RegionalState, populated at startup
_plants_df: pd.DataFrame    # plants_master.csv, populated at startup
_corridors: list = []       # measured cut-set edges, populated at startup
_siting_df: Optional[pd.DataFrame] = None   # siting grid (api/data), at startup
_siting_meta: dict = {}
_siting_top10: dict = {}
_day_sim: dict = {}        # peak-day hourly simulator (load-shedding block)

SITING_DATA = Path(__file__).resolve().parent / "data"
SITING_CELL_DEG = 0.1

# ── Runtime data manifest ─────────────────────────────────────────────────────
# Every data file the API reads after boot, relative to the repo root. Checked
# at startup so a deployment that leaves one out (a Dockerfile COPY line, a
# changed path) fails loudly in the logs instead of erroring only when a user
# runs the matching scenario. Keep in step with the Dockerfile COPY list.
REQUIRED_RUNTIME_FILES = [
    # engine baseline
    "data/clean/plants_master.csv",
    "data/clean/pk_spatial_weights.csv",
    "data/clean/solar_resource.csv",              # ADD_PLANT solar resource
    "data/clean/wind_resource.csv",               # ADD_PLANT wind resource
    # climate layer
    "data/clean/plant_efficiencies_sir2025.csv",  # emissions: SIR efficiencies
    "data/clean/climate_tasmax_projections.json", # HEATWAVE 2035/2050 baselines
    "data/clean/flood_2022_summary.json",         # FLOOD_2022
    "data/clean/flood_supply_impact.json",        # FLOOD_2022 supply side
    "data/clean/drought_reference.json",          # DROUGHT
    "data/clean/disco_losses_fy25.json",          # CUT_LOSSES + shedding
    # corridors (the heatwave derate scales these rows)
    "analysis/psse_corridor_capacity.csv",
    # battery evening analysis
    "web/public/data/day_sim.json",
    # siting layer (served from api/data)
    "api/data/siting_grid.parquet",
    "api/data/siting_grid_meta.json",
    "api/data/siting_top10.json",
]


def _check_runtime_files() -> None:
    missing = [p for p in REQUIRED_RUNTIME_FILES if not (ROOT / p).is_file()]
    if missing:
        msg = (
            "FATAL: this deployment is missing runtime data files:\n  "
            + "\n  ".join(missing)
            + "\nEvery file above is tracked in git; the image build left it "
            "out. Fix the Dockerfile COPY list and redeploy."
        )
        logging.getLogger("uvicorn.error").critical(msg)
        raise RuntimeError(msg)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _state, _plants_df, _corridors, _siting_df, _siting_meta, \
        _siting_top10, _day_sim
    _check_runtime_files()
    _state = load_regional_state(
        plants_path  = str(ROOT / "data" / "clean" / "plants_master.csv"),
        weights_path = str(ROOT / "data" / "clean" / "pk_spatial_weights.csv"),
    )
    _plants_df = pd.read_csv(ROOT / "data" / "clean" / "plants_master.csv")
    _corridors = load_corridors()
    # Siting layer: derived scores from open data (GSA/GWA/WDPA/IRENA),
    # precomputed by analysis/siting_engine.py; nothing from data/external/.
    _siting_df = pd.read_parquet(SITING_DATA / "siting_grid.parquet")
    _siting_df["_key"] = (_siting_df.lat.round(3).astype(str) + ","
                          + _siting_df.lon.round(3).astype(str))
    import json as _json
    _siting_meta = _json.loads((SITING_DATA / "siting_grid_meta.json").read_text())
    _siting_top10 = _json.loads((SITING_DATA / "siting_top10.json").read_text())
    _day_sim = _json.loads(
        (ROOT / "web" / "public" / "data" / "day_sim.json").read_text())
    yield


# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Wattlas engine API",
    description=(
        "Energy-balance engine for Pakistan's electricity grid. "
        "NOT a power-flow model - no line impedances, no AC load flow. "
        "All estimates carry source labels."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

# CORS: local dev origins by default; in production set ALLOWED_ORIGINS
# to a comma-separated list (e.g. "https://wattlas.vercel.app").
_origins = [
    o.strip()
    for o in os.environ.get(
        "ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# ── Rate limiting ─────────────────────────────────────────────────────────────
# Render sits behind a proxy, so request.client.host is the proxy's IP and
# every visitor would share one bucket. Key on the first hop of
# X-Forwarded-For (the real client), falling back to the socket address.


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


limiter = Limiter(key_func=_client_ip)
app.state.limiter = limiter


def _rate_limit_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    # JSON the frontend can display - not slowapi's default HTML/text page.
    return JSONResponse(
        status_code=429,
        content={
            "error": "rate_limited",
            "detail": (
                f"Too many requests (limit {exc.detail}). "
                "Wait a moment and try again."
            ),
        },
    )


app.add_exception_handler(RateLimitExceeded, _rate_limit_handler)

# ── Helpers ───────────────────────────────────────────────────────────────────

def _clean(v: Any) -> Any:
    """Replace NaN/Inf with None so json.dumps never chokes."""
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    return v


def _json_safe(obj: Any) -> Any:
    """Recursively sanitise dataframe-derived output for JSON: NaN and
    +/-inf become None (missing stays missing, never a fabricated 0),
    numpy scalars become plain Python. Applied to every endpoint that
    returns dataframe data, so no path can hand FastAPI's strict
    encoder an out-of-range float."""
    if isinstance(obj, dict):
        return {k: _json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_json_safe(v) for v in obj]
    if hasattr(obj, "item") and not isinstance(obj, (str, bytes)):
        try:
            obj = obj.item()   # numpy scalar -> python
        except (AttributeError, ValueError):
            pass
    return _clean(obj)


def _df_to_rows(df: pd.DataFrame) -> list[dict]:
    """Convert a province balance DataFrame to a list of JSON-safe dicts."""
    rows = []
    for idx, row in df.iterrows():
        d: dict[str, Any] = {"province": str(idx)}
        for col in df.columns:
            d[col] = _clean(row[col])
        rows.append(d)
    return rows


def _derate_corridors(rows: list, actions: list) -> list:
    """Hot conductors carry less. A heatwave in the stack scales corridor
    capacity by its line derate (Bartos et al. 2016, ~1%/degC) and the
    utilization is recomputed. Display-level: the zonal balance itself
    carries no line limits, and the corridor label already says so."""
    factor = 1.0
    for f in actions or []:
        if f.get("type") == "HEATWAVE":
            factor *= max(0.0, 1.0 - float(f.get("line_derate", 0.0)))
    if factor >= 0.9999:
        return rows
    out = []
    for r in rows:
        r = dict(r)
        for k in ("capacity", "capacity_min", "capacity_max"):
            if r.get(k) is not None:
                r[k] = round(float(r[k]) * factor, 1)
        if r.get("capacity"):
            r["utilization"] = round(float(r["required_mw"]) / r["capacity"], 3)
        r["heat_derated"] = round(1.0 - factor, 3)
        out.append(r)
    return out


def _flood_corridors(actions: list) -> list:
    """The corridor edge list for the AFTER display: flood runs halve the
    corridors named by the action's cuts (estimated), so the stress rows
    show the derated capacity and the matching utilisation."""
    factors: dict[str, float] = {}
    for f in actions or []:
        for c in f.get("corridor_cuts") or []:
            factors[c["corridor"]] = min(
                factors.get(c["corridor"], 1.0), float(c["factor"]))
    if not factors:
        return _corridors
    from corridor_stress import derate_edges
    return derate_edges(_corridors, factors)


def _validate_scenario(scenario: str) -> None:
    if scenario not in DEMAND_SCENARIOS:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown scenario '{scenario}'. Use: {list(DEMAND_SCENARIOS)}",
        )


def _temp_baseline(scenario: str, temperature_c: Optional[float]) -> tuple[Optional[float], float, str]:
    """
    Return (baseline_nat_mw, temp_delta_mw, temp_label).
    baseline_nat_mw is None when no temperature override applies.
    """
    if temperature_c is None or scenario not in SCENARIO_REF_TEMP:
        return None, 0.0, ""
    delta_mw, label = temp_demand_delta(scenario, temperature_c)
    base_mw = DEMAND_SCENARIOS[scenario]["mw"]
    baseline_nat_mw = float(base_mw + delta_mw) if delta_mw != 0 else None
    return baseline_nat_mw, float(delta_mw), label


# ── Request / response models ─────────────────────────────────────────────────

class ActionBody(BaseModel):
    """
    action fields mirror regional_balance.py apply_regional_scenario() docs:
      ADD_PLANT    : type, fuel, capacity_mw, lat, lon, name (optional)
      RETIRE_PLANT : type, plant_ref
      ADD_DEMAND   : type, demand_mw, province OR lat+lon
      HEATWAVE     : type, delta_c (0-5), year (today|2035|2050),
                     pathway (ssp245|ssp585)
    """
    type: str
    # ADD_PLANT
    fuel: Optional[str] = None
    capacity_mw: Optional[float] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    name: Optional[str] = None
    # RETIRE_PLANT
    plant_ref: Optional[str] = None
    # ADD_DEMAND
    demand_mw: Optional[float] = None
    province: Optional[str] = None
    # HEATWAVE
    delta_c: Optional[float] = None
    year: Optional[str] = None
    pathway: Optional[str] = None
    # ADD_BATTERY (also uses province)
    power_mw: Optional[float] = None
    duration_h: Optional[float] = None
    # CUT_LOSSES: DISCO names, or omit for all with losses above target
    discos: Optional[list[str]] = None


MAX_ACTIONS = 10


class ScenarioRequest(BaseModel):
    """
    A stack of changes, applied cumulatively to one grid state and solved
    once. `action` (singular) is kept as a one-element alias so a frontend
    deployed before stacking keeps working unchanged.
    """
    actions: Optional[list[ActionBody]] = None
    action: Optional[ActionBody] = None
    scenario: str = "peak"
    temperature_c: Optional[float] = None

    def action_list(self) -> list[ActionBody]:
        if self.actions is not None and self.action is not None:
            raise HTTPException(
                status_code=422,
                detail="Send either 'actions' (a list) or 'action' (one), not both.",
            )
        items = self.actions if self.actions is not None else (
            [self.action] if self.action is not None else []
        )
        if not items:
            raise HTTPException(
                status_code=422,
                detail="No changes given. Send at least one in 'actions'.",
            )
        if len(items) > MAX_ACTIONS:
            raise HTTPException(
                status_code=422,
                detail=(f"{len(items)} changes requested; the limit is "
                        f"{MAX_ACTIONS} per run."),
            )
        return items


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    return {
        "status": "ok",
        "engine": "regional_balance",
        "scenarios": list(DEMAND_SCENARIOS.keys()),
        "provinces": PROVINCES,
    }


@app.get("/baseline")
@limiter.limit("60/minute")
def baseline(
    request: Request,
    scenario: str = Query(default="peak", description="peak | night_peak | average"),
    temperature_c: Optional[float] = Query(default=None, description="Ambient temperature °C"),
):
    """
    Province-level baseline balance for the requested demand scenario.
    Includes local balance AND delivered balance (after proportional transfer).
    """
    _validate_scenario(scenario)
    baseline_nat_mw, temp_delta_mw, temp_label = _temp_baseline(scenario, temperature_c)

    df = compute_regional_balance(_state, scenario, nat_mw_override=baseline_nat_mw)

    return _json_safe({
        "scenario": scenario,
        "scenario_label": DEMAND_SCENARIOS[scenario]["label"],
        "scenario_time": DEMAND_SCENARIOS[scenario]["time"],
        "temperature_c": temperature_c,
        "temp_delta_mw": temp_delta_mw or None,
        "temp_label": temp_label or None,
        "national_demand_mw": float(DEMAND_SCENARIOS[scenario]["mw"]),
        "effective_demand_mw": float(baseline_nat_mw or DEMAND_SCENARIOS[scenario]["mw"]),
        "system_balance_mw": _clean(df.loc["SYSTEM", "balance_mw"]),
        "system_delivered_balance_mw": _clean(df.loc["SYSTEM", "delivered_balance_mw"]),
        "transfer_model": (
            "simplified proportional zonal: surplus provinces supply deficit provinces "
            "proportionally. Assumes unconstrained national interconnection. Not power-flow."
        ),
        "provinces": _df_to_rows(df),
        "corridors": corridor_stress_from_balance(df, _corridors),
        "zones": zone_balances(df),
        "corridor_model": CORRIDOR_MODEL_LABEL,
    })


@app.post("/scenario")
@limiter.limit("30/minute")  # runs the engine - most expensive endpoint
def scenario(request: Request, req: ScenarioRequest):
    """
    Apply one action to the engine and return before/after province tables.

    action.type  ADD_PLANT | RETIRE_PLANT | ADD_DEMAND
    temperature_c  optional - shifts the baseline demand before the action runs.
    """
    _validate_scenario(req.scenario)

    action_dicts = [a.model_dump(exclude_none=True) for a in req.action_list()]

    baseline_nat_mw, temp_delta_mw, temp_label = _temp_baseline(
        req.scenario, req.temperature_c
    )

    try:
        result: ScenarioResult = apply_regional_scenarios(
            _state,
            action_dicts,
            scenario=req.scenario,
            baseline_nat_mw=baseline_nat_mw,
        )
    except ValueError as exc:
        # every change is validated on a throwaway copy before any is
        # applied, so a rejection here leaves nothing half-applied
        raise HTTPException(status_code=422, detail=str(exc))

    # ADD_BATTERY extras: evening-window curve + energy-limited dispatch +
    # charge check (src/battery_scenario.py) and the solar contrast - the
    # same MW of solar run through the engine at the same hour. Derived.
    batteries = []
    for act in action_dicts:
        if act["type"] != "ADD_BATTERY" or req.scenario != "peak":
            continue
        power = float(act["power_mw"])
        # The charge check runs against the STACKED grid, so a solar farm
        # added in the same run shows up in the midday surplus this battery
        # charges from.
        block = evening_battery_analysis(
            _state, result.before_prov, result.after_prov,
            power_mw=power,
            duration_h=float(act.get("duration_h", 4)),
            plants_override=result.plants_after,
            dem_share_override=result.dem_share_after,
        )
        prov_pt = {
            "Punjab": (31.0, 72.5), "Sindh": (25.5, 68.5),
            "KPK": (34.0, 71.8), "Balochistan": (28.5, 66.0),
            "ICT": (33.7, 73.05), "AJK/GB": (34.4, 73.8),
        }[str(act["province"])]
        solar_res = apply_regional_scenarios(
            _state,
            [{"type": "ADD_PLANT", "fuel": "solar", "capacity_mw": power,
              "lat": prov_pt[0], "lon": prov_pt[1],
              "name": f"Contrast solar {power:.0f} MW"}],
            scenario="peak",
            baseline_nat_mw=baseline_nat_mw,
        )
        block["solar_contrast"] = {
            "capacity_mw": power,
            "battery_delta_mw": _clean(result.delta_sys),
            "solar_delta_mw": _clean(solar_res.delta_sys),
            "note": ("same MW through the same engine at the 23:00 peak. "
                     "Grid-solar output at the FY25 binding hours is 0 MW "
                     "(measured); only firm capacity moves the evening "
                     "shortfall"),
        }
        batteries.append(block)
    # `battery` stays singular for the pre-stacking frontend
    battery_block = batteries[0] if batteries else None

    # CO2 at the scenario hour, before and after the stack. Derived:
    # merit dispatch over the same availability-derated fleet the balance
    # uses, so the two always describe the same grid.
    eff_demand = float(baseline_nat_mw or DEMAND_SCENARIOS[req.scenario]["mw"])
    demand_after = float(result.nat_mw_after) if result.nat_mw_after else eff_demand
    em_before = dispatch_emissions(_state.plants_df, eff_demand, req.scenario)
    em_after = dispatch_emissions(result.plants_after, demand_after, req.scenario)
    emissions_block = {
        "before_t_per_h": em_before["tonnes_co2_per_h"],
        "after_t_per_h": em_after["tonnes_co2_per_h"],
        "delta_t_per_h": round(em_after["tonnes_co2_per_h"]
                               - em_before["tonnes_co2_per_h"], 1),
        "before_intensity": em_before["intensity_t_per_mwh"],
        "after_intensity": em_after["intensity_t_per_mwh"],
        "all_running_before": em_before["all_plants_running"],
        "all_running_after": em_after["all_plants_running"],
        "label": em_after["label"],
    }

    # How the cuts are shared: the hourly load-shedding comparison (equal
    # vs loss-based on AT&C), computed over the peak-day simulator when
    # the solved day actually runs short. Derived; None otherwise.
    ls_block = None
    try:
        losses_data = disco_losses()
        if losses_data is not None:
            ls_block = shedding_block(
                _day_sim, losses_data, result.after_prov,
                result.plants_after, req.scenario,
                solar_avail_zero=AVAIL[req.scenario].get("solar", 0) == 0)
    except Exception:
        logging.getLogger("uvicorn.error").exception(
            "load-shedding block failed; response continues without it")

    return _json_safe({
        "load_shedding": ls_block,
        "emissions": emissions_block,
        "battery": battery_block,
        "batteries": batteries,
        # one entry per change, in the order applied. No per-change MW
        # attribution: with interactions it is not a well-defined quantity.
        "actions": [
            {k: v for k, v in f.items() if k in
             ("index", "type", "province", "desc", "sentence",
              # per-action INPUT magnitudes (what the action changed),
              # not output attribution - that stays undefined for stacks
              "exposed_mw", "stations_offline", "demand_rise_mw",
              "supply_fall_mw", "hydro_lost_mw", "delta_c",
              "drought_year",
              # FLOOD_2022 supply side (estimated): what the water takes
              # out, for the card and the map's damage overlay
              "supply_cut_mw", "plants_offline", "plants_derated",
              "plants_affected", "corridor_cuts",
              "corridor_capacity_cut_mw", "stations_flooded_names",
              "demand_stations_flooded",
              # CUT_LOSSES (estimated split; NEPRA valuation)
              "discos", "per_disco", "demand_cut_mw", "rs_bn_saved")}
            for f in result.actions
        ],
        "scenario": result.scenario,
        "scenario_label": DEMAND_SCENARIOS[result.scenario]["label"],
        "action_desc": result.action_desc,
        "temperature_c": req.temperature_c,
        "temp_delta_mw": temp_delta_mw or None,
        "temp_label": temp_label or None,
        "effective_demand_mw": float(
            baseline_nat_mw or DEMAND_SCENARIOS[req.scenario]["mw"]
        ),
        "system_before_mw": _clean(result.before_sys),
        "system_after_mw": _clean(result.after_sys),
        "system_delta_mw": _clean(result.delta_sys),
        "narrative": result.narrative,
        "warnings": result.warnings,
        "transfer_model": (
            "simplified proportional zonal: surplus provinces supply deficit provinces "
            "proportionally. Assumes unconstrained national interconnection. Not power-flow."
        ),
        "provinces_before": _df_to_rows(result.before_prov),
        "provinces_after": _df_to_rows(result.after_prov),
        "corridors_before": corridor_stress_from_balance(result.before_prov,
                                                         _corridors),
        "corridors_after": _derate_corridors(
            corridor_stress_from_balance(result.after_prov,
                                         _flood_corridors(result.actions)),
            result.actions),
        "zones_before": zone_balances(result.before_prov),
        "zones_after": zone_balances(result.after_prov),
        "corridor_model": CORRIDOR_MODEL_LABEL,
    })


@app.get("/site-score")
@limiter.limit("60/minute")
def site_score(
    request: Request,
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
):
    """
    Siting verdict for the 0.1-degree (~10 km) cell containing (lat, lon).
    Derived scores from open data (GSA / GWA / WDPA / IRENA 2024); computed by
    analysis/siting_engine.py. 404 for points outside Pakistan's land cells.
    """
    # containing cell centre (cells are centred on the 0.05 half-step)
    clat = round((lat // SITING_CELL_DEG) * SITING_CELL_DEG + SITING_CELL_DEG / 2, 3)
    clon = round((lon // SITING_CELL_DEG) * SITING_CELL_DEG + SITING_CELL_DEG / 2, 3)
    rows = _siting_df[_siting_df._key == f"{clat},{clon}"]
    if rows.empty:
        raise HTTPException(
            status_code=404,
            detail="Point is outside Pakistan's land area (no siting cell here). "
                   "The siting grid covers onshore Pakistan only.",
        )
    options = {}
    for r in rows.itertuples():
        options[r.option] = {
            "composite_score": r.composite,
            "percentile": (None if pd.isna(r.percentile) else r.percentile),
            "firm_factor": r.firm_factor,
            "resource_score": r.resource_score,
            "grid_score": r.grid_score,
            "cost_score": r.cost_score,
            "capex_usd_per_mw": r.capex_usd_per_mw,
            "conn_cost_per_mw_usd": r.conn_cost_per_mw_usd,
            # null-safe: bare solar has no firm contribution, never Infinity
            "cost_per_firm_mw_usd": (None if pd.isna(r.cost_per_firm_mw_usd)
                                     else r.cost_per_firm_mw_usd),
            "annual_mwh_per_mw": (None if pd.isna(r.annual_mwh_per_mw)
                                  else r.annual_mwh_per_mw),
            "evening_mwh_cost_usd": (None if pd.isna(r.evening_mwh_cost_usd)
                                     else r.evening_mwh_cost_usd),
            "ref_100mw_annual_gwh": (None if pd.isna(r.ref_100mw_annual_gwh)
                                     else r.ref_100mw_annual_gwh),
            "ref_100mw_peak_mw": r.ref_100mw_peak_mw,
            "saturation_factor": r.saturation_factor,
            "flood_2022": bool(getattr(r, "flood_2022", False)),
            "flood_share_2022": float(getattr(r, "flood_share_2022", 0.0)),
            "excluded": bool(r.excluded),
            "constraints": [c for c in r.constraints.split("; ") if c],
            "wind_regime": r.wind_regime,
        }
    best = rows.loc[rows.composite.idxmax()]
    verdict = ("excluded" if bool(rows.excluded.all()) or best.composite <= 0
               else best.option)
    any_row = rows.iloc[0]
    return _json_safe({
        "cell": {"lat": clat, "lon": clon, "size_deg": SITING_CELL_DEG,
                 "province": any_row.province, "district": any_row.district},
        "verdict": verdict,
        "winning_score": best.composite if verdict != "excluded" else None,
        "options": options,
        "flood_2022": bool(getattr(any_row, "flood_2022", False)),
        "flood_share_2022": float(getattr(any_row, "flood_share_2022", 0.0)),
        "grid_access": {"substation": any_row.sub_display,
                        "substation_raw": any_row.sub_name,
                        "substation_kv": any_row.sub_kv,
                        "distance_km": any_row.sub_km},
        "slope": {"slope_deg": (None if pd.isna(any_row.slope_deg) else any_row.slope_deg),
                  "dem_present": _siting_meta.get("dem_present", False),
                  "exclusion_applied": _siting_meta.get("slope_exclusion_applied", False)},
        "labels": _siting_meta.get("value_labels", {}),
        "meta": {k: _siting_meta.get(k) for k in
                 ("weights", "capex_source", "headroom_source", "wind_binding_note")},
    })


@app.get("/site-top10")
@limiter.limit("60/minute")
def site_top10(request: Request):
    """Precomputed national top-10 cells per technology (siting engine)."""
    return _json_safe(_siting_top10)


@app.get("/plants")
@limiter.limit("60/minute")
def plants(
    request: Request,
    fuel: Optional[str] = Query(default=None, description="Filter by fuel_category"),
    has_capacity: bool = Query(default=False, description="Only return plants with known capacity"),
):
    """
    Plant list from plants_master.csv including fuel_category and dual_fuel.
    Used for the retire dropdown and map layer.
    """
    df = annotate_emissions(_plants_df)
    if has_capacity:
        df = df[df["capacity_mw"].notna()]
    if fuel:
        col = "fuel_category" if "fuel_category" in df.columns else "fuel"
        df = df[df[col].str.lower() == fuel.lower()]

    records = df[[
        c for c in [
            "name", "fuel", "fuel_category", "dual_fuel",
            "capacity_mw", "lat", "lon", "source",
            "nearest_node_id", "in_largest_comp",
            "ef_tco2_per_mwh", "ef_tier", "ef_eff", "ef_basis",
        ]
        if c in df.columns
    ]].to_dict(orient="records")

    return _json_safe({"count": len(records), "plants": records})
