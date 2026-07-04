"""
GridTwin — Pakistan electricity grid map + live scenario engine
================================================================
Interactive map with live province-level energy-balance scenarios.

Map layers: power plants, HV transmission lines (measured), estimated MV
distribution (gridfinder, visual only — not in any math).

Scenario engine (src/regional_balance.py — imported directly):
  Add plant / Retire plant / Raise demand → before/after province table + narrative.

All values are labeled:
  generation = measured (OpenGridPK nameplate MW)
  availability factors = assumption (NEPRA SOIR-2024 / IGCEP-2024 Annex B-5)
  demand shares = estimated (PTGM 2015 population proxy)
  SYSTEM view = assumes full national interconnection (not power-flow validated)

Run from project root:
    streamlit run app/streamlit_app.py
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import pandas as pd
import pydeck as pdk
import streamlit as st

# ─────────────────────────────────────────────────────────────────────────────
# Paths + engine import
# ─────────────────────────────────────────────────────────────────────────────
ROOT  = Path(__file__).resolve().parent.parent
CLEAN = ROOT / "data" / "clean"
sys.path.insert(0, str(ROOT / "src"))

from regional_balance import (           # noqa: E402
    AVAIL,
    DEMAND_SCENARIOS,
    PROVINCES,
    SCENARIO_REF_TEMP,
    TEMP_SENSITIVITY,
    ScenarioResult,
    apply_regional_scenario,
    compute_regional_balance,
    load_regional_state,
    province_label,
    temp_demand_delta,
)

# ─────────────────────────────────────────────────────────────────────────────
# Visual constants
# ─────────────────────────────────────────────────────────────────────────────
VOLTAGE_COLORS = {
    "66 kV":           [ 46, 204, 113],
    "132 kV":          [ 52, 152, 219],
    "220 kV":          [230, 126,  34],
    "500 kV":          [231,  76,  60],
    "Unknown / other": [150, 150, 150],
}

FUEL_COLORS = {
    "solar":   [241, 196,  15],
    "hydro":   [ 41, 128, 185],
    "wind":    [ 26, 188, 156],
    "gas":     [230, 126,  34],
    "oil":     [127, 140, 141],
    "coal":    [ 44,  62,  80],
    "nuclear": [155,  89, 182],
    "other":   [200, 200, 200],
}

MV_LINE_COLOR = [160, 130, 210, 65]

MV_DISCLAIMER = (
    "Modeled/predicted medium-voltage lines from satellite + population data "
    "(gridfinder, ~75% global accuracy; the source flags Pakistan as a weak case). "
    "Not measured infrastructure. Shown for spatial density only; excluded from "
    "all balance/scenario calculations."
)

SCENARIO_LABEL = {
    "peak":       "Peak (30,150 MW — Aug daytime, measured)",
    "night_peak": "Night peak (15,927 MW — Jan ~20:00, measured)",
    "average":    "Annual average (12,557 MW, measured)",
}

CITY_PRESETS: dict[str, tuple[float, float] | None] = {
    "Multan (Punjab)":           (30.19,  71.47),
    "Lahore (Punjab)":           (31.55,  74.34),
    "Faisalabad (Punjab)":       (31.42,  73.09),
    "Rawalpindi (Punjab)":       (33.60,  73.04),
    "Islamabad (ICT)":           (33.72,  73.04),
    "Karachi (Sindh)":           (24.86,  67.01),
    "Hyderabad (Sindh)":         (25.40,  68.37),
    "Jhimpir corridor (Sindh)":  (24.93,  67.73),
    "Thar (Sindh)":              (24.45,  69.80),
    "Quetta (Balochistan)":      (30.19,  67.00),
    "Gwadar (Balochistan)":      (25.12,  62.32),
    "Peshawar (KPK)":            (34.01,  71.57),
    "Muzaffarabad (AJK/GB)":     (34.37,  73.47),
    "Enter lat / lon manually":  None,
}

FUEL_OPTIONS = ["solar", "wind", "hydro", "gas", "coal", "nuclear", "oil", "biomass"]

# ─────────────────────────────────────────────────────────────────────────────
# Data loaders
# ─────────────────────────────────────────────────────────────────────────────
@st.cache_data
def load_plants() -> pd.DataFrame:
    df = pd.read_csv(CLEAN / "plants_master.csv")
    df = df.dropna(subset=["lat", "lon"]).copy()

    def clean_fuel(v):
        if not isinstance(v, str):
            return "other"
        n = v.strip().lower()
        return n if n in FUEL_COLORS else "other"

    df["fuel_clean"] = df["fuel"].apply(clean_fuel)
    df["color"]      = df["fuel_clean"].map(FUEL_COLORS)
    df["radius"]     = df["capacity_mw"].apply(
        lambda c: 2000.0 + math.sqrt(max(c, 0.0)) * 600.0 if pd.notna(c) else 2500.0
    )
    df["position"] = df[["lon", "lat"]].values.tolist()
    df["tip"] = df.apply(
        lambda r: (
            f"{r['name']}  ·  {r['fuel_clean']}  ·  "
            + ("unknown capacity" if pd.isna(r["capacity_mw"]) else f"{r['capacity_mw']:.0f} MW")
        ),
        axis=1,
    )
    return df


@st.cache_data
def load_edges() -> pd.DataFrame:
    nodes = pd.read_csv(CLEAN / "nodes.csv")
    edges = pd.read_csv(CLEAN / "edges.csv")
    coords = nodes.set_index("node_id")[["longitude", "latitude"]]
    edges = edges.join(
        coords.rename(columns={"longitude": "from_lon", "latitude": "from_lat"}),
        on="from_node",
    )
    edges = edges.join(
        coords.rename(columns={"longitude": "to_lon", "latitude": "to_lat"}),
        on="to_node",
    )
    edges = edges.dropna(subset=["from_lon", "from_lat", "to_lon", "to_lat"]).copy()

    def bucket(v):
        try:
            v = float(v)
        except (TypeError, ValueError):
            return "Unknown / other"
        return f"{int(v)} kV" if v in (66, 132, 220, 500) else "Unknown / other"

    edges["volt_label"] = edges["voltage_kv"].apply(bucket)
    edges["color"]      = edges["volt_label"].map(VOLTAGE_COLORS)
    width_map = {"500 kV": 3.0, "220 kV": 2.0, "132 kV": 1.2, "66 kV": 1.0, "Unknown / other": 0.6}
    edges["width"]      = edges["volt_label"].map(width_map)
    edges["source"]     = edges[["from_lon", "from_lat"]].values.tolist()
    edges["target"]     = edges[["to_lon", "to_lat"]].values.tolist()
    edges["tip"]        = edges["volt_label"] + " line"
    return edges


@st.cache_data
def load_mv_lines() -> dict | None:
    mv_path = ROOT / "data" / "external" / "gridfinder" / "pakistan_mv_predicted.geojson"
    if not mv_path.exists():
        return None
    with open(mv_path) as f:
        return json.load(f)


@st.cache_resource
def get_engine_state():
    return load_regional_state(
        plants_path=str(CLEAN / "plants_master.csv"),
        weights_path=str(CLEAN / "pk_spatial_weights.csv"),
    )


# ─────────────────────────────────────────────────────────────────────────────
# Page + session state
# ─────────────────────────────────────────────────────────────────────────────
st.set_page_config(
    page_title="GridTwin — Pakistan grid map",
    layout="wide",
    initial_sidebar_state="expanded",
)
st.title("⚡ GridTwin — Pakistan electricity grid")
st.caption(
    "Power plants, transmission network, and live energy-balance scenarios. "
    "Use the sidebar to toggle map layers or run a scenario."
)

if "scenario_result" not in st.session_state:
    st.session_state.scenario_result = None
if "scenario_error" not in st.session_state:
    st.session_state.scenario_error = None

plants = load_plants()
edges  = load_edges()
state  = get_engine_state()

# ─────────────────────────────────────────────────────────────────────────────
# Sidebar — Layers
# ─────────────────────────────────────────────────────────────────────────────
st.sidebar.header("Layers")
show_plants = st.sidebar.checkbox("Power plants", value=True)

st.sidebar.markdown("**Transmission lines (by voltage)**")
voltage_order = ["500 kV", "220 kV", "132 kV", "66 kV", "Unknown / other"]
show_voltage: dict[str, bool] = {}
for label in voltage_order:
    count = int((edges["volt_label"] == label).sum())
    show_voltage[label] = st.sidebar.checkbox(
        f"{label}   ({count:,})", value=(label != "Unknown / other")
    )

st.sidebar.markdown("---")
st.sidebar.markdown("**Estimated distribution (modeled)**")
show_mv = st.sidebar.checkbox(
    "Est. MV distribution (gridfinder)   (78,086)",
    value=False,
    help=MV_DISCLAIMER,
)
if show_mv:
    st.sidebar.info(MV_DISCLAIMER, icon="⚠️")

# ─────────────────────────────────────────────────────────────────────────────
# Sidebar — Scenario engine
# ─────────────────────────────────────────────────────────────────────────────
st.sidebar.markdown("---")
st.sidebar.header("Scenario")

scenario_ctx = st.sidebar.selectbox(
    "Demand context",
    options=list(SCENARIO_LABEL.keys()),
    format_func=lambda k: SCENARIO_LABEL[k],
    index=0,
)

action_type = st.sidebar.radio(
    "Action",
    options=["Add plant", "Retire plant", "Raise demand"],
    horizontal=True,
)

action: dict = {}

# ── Add plant ────────────────────────────────────────────────────────────────
if action_type == "Add plant":
    fuel = st.sidebar.selectbox("Fuel", FUEL_OPTIONS, index=0)
    cap  = st.sidebar.number_input("Capacity (MW)", min_value=1, max_value=20_000,
                                   value=500, step=50)
    city = st.sidebar.selectbox("Location", list(CITY_PRESETS.keys()), index=0)

    if CITY_PRESETS[city] is not None:
        lat_v, lon_v = CITY_PRESETS[city]
        prov_preview = province_label(lat_v, lon_v)
        st.sidebar.caption(f"Coordinates: {lat_v}, {lon_v} → **{prov_preview}**")
    else:
        c1, c2 = st.sidebar.columns(2)
        lat_v = c1.number_input("Lat", value=30.19, format="%.4f")
        lon_v = c2.number_input("Lon", value=71.47, format="%.4f")
        prov_preview = province_label(lat_v, lon_v)
        st.sidebar.caption(f"→ Province: **{prov_preview}**")

    if fuel == "solar" and scenario_ctx == "night_peak":
        st.sidebar.warning("Solar contributes 0 MW at night_peak — zero balance impact.")

    action = {
        "type": "ADD_PLANT",
        "fuel": fuel,
        "capacity_mw": float(cap),
        "lat": lat_v,
        "lon": lon_v,
        "name": f"Proposed {cap:.0f} MW {fuel} ({prov_preview})",
    }

# ── Retire plant ─────────────────────────────────────────────────────────────
elif action_type == "Retire plant":
    plant_df = state.plants_df[state.plants_df["capacity_mw"].notna()].copy()
    plant_df = plant_df.sort_values("capacity_mw", ascending=False)
    plant_labels = [
        f"{row['name']}  ({row.get('fuel','?')}, {row['capacity_mw']:.0f} MW)"
        for _, row in plant_df.iterrows()
        if pd.notna(row.get("name"))
    ]
    selected_label = st.sidebar.selectbox("Plant to retire", plant_labels, index=0)
    plant_name = selected_label.split("  (")[0].strip()
    action = {"type": "RETIRE_PLANT", "plant_ref": plant_name}

# ── Raise demand ─────────────────────────────────────────────────────────────
elif action_type == "Raise demand":
    target_prov = st.sidebar.selectbox("Province", PROVINCES, index=0)
    delta_mode  = st.sidebar.radio("Specify as", ["MW", "% of provincial demand"],
                                   horizontal=True)
    if delta_mode == "MW":
        delta_mw = float(st.sidebar.number_input(
            "Additional demand (MW)", min_value=1, max_value=20_000, value=1000, step=100
        ))
    else:
        pct = st.sidebar.number_input("% increase", min_value=1, max_value=200, value=10)
        prov_share = state.province_dem_share.get(target_prov, 0.0)
        base_mw    = DEMAND_SCENARIOS[scenario_ctx]["mw"] * prov_share
        delta_mw   = base_mw * pct / 100.0
        st.sidebar.caption(
            f"{pct}% of {target_prov} base demand "
            f"({base_mw:,.0f} MW) = **{delta_mw:,.0f} MW**"
        )
    action = {"type": "ADD_DEMAND", "demand_mw": delta_mw, "province": target_prov}

# ── Temperature demand driver ─────────────────────────────────────────────────
st.sidebar.markdown("---")
st.sidebar.markdown("**Temperature driver (demand)**")

_T_REF   = SCENARIO_REF_TEMP.get(scenario_ctx)          # None for night_peak
_RANGES  = {"peak": (28, 48), "average": (15, 38)}
_PRESETS = {"🌡 Heatwave 45°C": 45, "☀ Normal 40°C": 40, "🌧 Monsoon 32°C": 32}

if _T_REF is not None:
    preset_key = st.sidebar.radio(
        "Quick preset", list(_PRESETS.keys()) + ["Custom"],
        index=1, horizontal=True, label_visibility="collapsed",
    )
    T_range = _RANGES.get(scenario_ctx, (15, 48))
    T_default = _PRESETS.get(preset_key, _T_REF)
    temp_c = st.sidebar.slider(
        "Ambient temperature (°C)",
        min_value=T_range[0], max_value=T_range[1],
        value=int(T_default), step=1,
    )
    temp_delta_mw, _temp_label = temp_demand_delta(scenario_ctx, float(temp_c))
    temp_adjusted_demand = DEMAND_SCENARIOS[scenario_ctx]["mw"] + temp_delta_mw
    baseline_nat_override: float | None = float(temp_adjusted_demand) if temp_delta_mw != 0 else None

    if temp_delta_mw != 0:
        _sign = "+" if temp_delta_mw > 0 else ""
        st.sidebar.metric(
            f"Demand at {temp_c}°C",
            f"{temp_adjusted_demand:,.0f} MW",
            delta=f"{_sign}{temp_delta_mw:,.0f} MW vs {_T_REF}°C ref",
        )
        st.sidebar.caption(
            f"*Model estimate (Bangladesh proxy, not measured PK response). "
            f"Slope {TEMP_SENSITIVITY['slope_bd_mwpc']:.0f} MW/°C × "
            f"scale factor → {abs(temp_delta_mw / (temp_c - _T_REF)):,.0f} MW/°C. "
            f"R² = {TEMP_SENSITIVITY['r2_bin_means']:.3f} on bin means.*"
        )
    else:
        st.sidebar.caption(f"At reference temperature ({_T_REF}°C) — no demand adjustment.")
        baseline_nat_override = None
else:
    st.sidebar.caption(
        "Temperature driver not applied for night_peak — "
        "winter evening temp-demand relationship is ambiguous from the Bangladesh proxy."
    )
    temp_c = 15
    temp_delta_mw = 0.0
    baseline_nat_override = None

# ── Run / clear buttons ───────────────────────────────────────────────────────
if st.sidebar.button("▶ Run scenario", type="primary", use_container_width=True):
    try:
        result = apply_regional_scenario(
            state, action, scenario=scenario_ctx,
            baseline_nat_mw=baseline_nat_override,
        )
        st.session_state.scenario_result = result
        st.session_state.scenario_error  = None
    except Exception as exc:
        st.session_state.scenario_result = None
        st.session_state.scenario_error  = str(exc)

if st.sidebar.button("✕ Clear results", use_container_width=True):
    st.session_state.scenario_result = None
    st.session_state.scenario_error  = None

# ─────────────────────────────────────────────────────────────────────────────
# Map
# ─────────────────────────────────────────────────────────────────────────────
map_layers: list = []

if show_mv:
    mv_data = load_mv_lines()
    if mv_data:
        map_layers.append(
            pdk.Layer(
                "GeoJsonLayer",
                data=mv_data,
                get_line_color=MV_LINE_COLOR,
                line_width_min_pixels=0.5,
                line_width_max_pixels=1.5,
                pickable=False,
            )
        )

selected_volts = [v for v, on in show_voltage.items() if on]
edges_shown    = edges[edges["volt_label"].isin(selected_volts)]
if not edges_shown.empty:
    map_layers.append(
        pdk.Layer(
            "LineLayer",
            data=edges_shown,
            get_source_position="source",
            get_target_position="target",
            get_color="color",
            get_width="width",
            width_min_pixels=0.5,
            pickable=True,
        )
    )

if show_plants:
    map_layers.append(
        pdk.Layer(
            "ScatterplotLayer",
            data=plants,
            get_position="position",
            get_fill_color="color",
            get_radius="radius",
            radius_min_pixels=4,
            radius_max_pixels=25,
            pickable=True,
            opacity=0.85,
        )
    )

st.pydeck_chart(
    pdk.Deck(
        layers=map_layers,
        initial_view_state=pdk.ViewState(latitude=30.4, longitude=69.3, zoom=4.6),
        map_provider="carto",
        map_style="light",
        tooltip={"html": "{tip}", "style": {"backgroundColor": "#333", "color": "white"}},
    )
)

# ─────────────────────────────────────────────────────────────────────────────
# Scenario results panel
# ─────────────────────────────────────────────────────────────────────────────
if st.session_state.scenario_error:
    st.error(f"Scenario error: {st.session_state.scenario_error}")

if st.session_state.scenario_result is not None:
    res: ScenarioResult = st.session_state.scenario_result
    ctx_label = SCENARIO_LABEL[res.scenario]
    nat_mw    = DEMAND_SCENARIOS[res.scenario]["mw"]

    st.markdown("---")
    st.subheader(f"Scenario results — {ctx_label}")

    for w in res.warnings:
        st.warning(w)

    # System KPIs
    _after_nat_mw = res.after_prov.loc["SYSTEM", "demand_mw"] if "SYSTEM" in res.after_prov.index else nat_mw
    sign_delta = "+" if res.delta_sys >= 0 else ""
    col_b, col_a, col_d = st.columns(3)
    col_b.metric(
        "System balance before",
        f"{res.before_sys:+,.0f} MW",
        help="National available generation minus national demand, before this action.",
    )
    col_a.metric(
        "System balance after",
        f"{res.after_sys:+,.0f} MW",
        delta=f"{sign_delta}{res.delta_sys:,.0f} MW",
        help="National balance after applying the action.",
    )
    col_d.metric(
        "National demand (after)",
        f"{_after_nat_mw:,.0f} MW",
        help=DEMAND_SCENARIOS[res.scenario]["label"],
    )

    # Narrative
    st.info(res.narrative)

    # Province table — shows both local and delivered (after transfer) balance
    st.markdown(
        "**Province-level balance — local (own generation vs own demand) "
        "and delivered (after proportional inter-provincial transfer)**"
    )
    st.caption(
        "Transfer model: simplified proportional zonal allocation — surplus provinces "
        "supply deficit provinces proportionally. Assumes unconstrained national "
        "interconnection (no line-capacity limits, no T&D losses). Not power-flow validated."
    )

    has_transfer = "transfer_mw" in res.before_prov.columns

    table_rows = []
    for prov in PROVINCES + ["SYSTEM"]:
        if prov not in res.before_prov.index:
            continue
        b = res.before_prov.loc[prov]
        a = res.after_prov.loc[prov]
        row: dict = {
            "Province":         prov,
            "Avail (MW)":       a["avail_mw"],
            "Demand (MW)":      a["demand_mw"],
            "Local bal before": b["balance_mw"],
            "Local bal after":  a["balance_mw"],
            "Δ local":          round(a["balance_mw"] - b["balance_mw"], 1),
        }
        if has_transfer:
            row["Transfer (MW)"]    = a.get("transfer_mw", 0.0)
            row["Deliv bal before"] = b.get("delivered_balance_mw", b["balance_mw"])
            row["Deliv bal after"]  = a.get("delivered_balance_mw", a["balance_mw"])
            row["Δ delivered"]      = round(
                a.get("delivered_balance_mw", a["balance_mw"])
                - b.get("delivered_balance_mw", b["balance_mw"]), 1
            )
        row["Status"] = a["status"]
        table_rows.append(row)

    df_disp = pd.DataFrame(table_rows)

    def _col_balance(val):
        if isinstance(val, float):
            return "color: #27ae60" if val >= 0 else "color: #c0392b"
        return ""

    def _col_delta(val):
        if isinstance(val, float):
            if val > 0.5:
                return "color: #27ae60; font-weight: 600"
            if val < -0.5:
                return "color: #c0392b; font-weight: 600"
        return "color: #999"

    def _bold_system(row):
        style = "font-weight: 700; border-top: 2px solid #ccc"
        return [style if row["Province"] == "SYSTEM" else ""] * len(row)

    fmt: dict = {
        "Avail (MW)":       "{:,.0f}",
        "Demand (MW)":      "{:,.0f}",
        "Local bal before": "{:+,.0f}",
        "Local bal after":  "{:+,.0f}",
        "Δ local":          "{:+,.0f}",
    }
    bal_cols = ["Local bal before", "Local bal after"]
    delta_cols = ["Δ local"]

    if has_transfer:
        fmt["Transfer (MW)"]    = "{:+,.0f}"
        fmt["Deliv bal before"] = "{:+,.0f}"
        fmt["Deliv bal after"]  = "{:+,.0f}"
        fmt["Δ delivered"]      = "{:+,.0f}"
        bal_cols += ["Deliv bal before", "Deliv bal after"]
        delta_cols.append("Δ delivered")

    styled = (
        df_disp.style
        .format(fmt)
        .map(_col_balance, subset=bal_cols)
        .map(_col_delta, subset=delta_cols)
        .apply(_bold_system, axis=1)
    )
    st.dataframe(styled, use_container_width=True, hide_index=True)

    st.caption(
        "Labels: generation = **measured** (OpenGridPK nameplate MW)  ·  "
        "availability factors = **assumption** (NEPRA SOIR-2024 / IGCEP-2024 Annex B-5)  ·  "
        "demand shares = **estimated** (PTGM 2015 population proxy)  ·  "
        "demand scale = **measured** (NEPRA/NTDC)  ·  "
        "demand shape/allocation = **estimated** (PTGM proxy)  ·  "
        "transfer model = **simplified zonal** (proportional, unconstrained interconnection)."
    )

# ─────────────────────────────────────────────────────────────────────────────
# Legend
# ─────────────────────────────────────────────────────────────────────────────
def swatch(color: list, label: str) -> str:
    r, g, b = color[:3]
    box = (
        f"<span style='display:inline-block;width:12px;height:12px;"
        f"background:rgb({r},{g},{b});margin-right:6px;border-radius:2px;'></span>"
    )
    return box + label


col1, col2 = st.columns(2)
with col1:
    st.markdown("**Plant fuel**")
    st.markdown("<br>".join(swatch(c, f) for f, c in FUEL_COLORS.items()),
                unsafe_allow_html=True)
with col2:
    st.markdown("**Line voltage**")
    entries = [swatch(c, v) for v, c in VOLTAGE_COLORS.items()]
    if show_mv:
        entries.append(
            swatch(MV_LINE_COLOR[:3], "Est. MV dist. (gridfinder, modeled — not measured)")
        )
    st.markdown("<br>".join(entries), unsafe_allow_html=True)
