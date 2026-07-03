"""
GridTwin — Pakistan electricity grid map
========================================

A simple interactive map built with Streamlit + pydeck.

It shows two things on a map of Pakistan:
  * Power plants  -> dots, coloured by fuel, sized by capacity (MW)
  * Transmission network -> lines, coloured by voltage (kV)

Use the checkboxes on the left to show or hide each layer.

Run it from the project ROOT folder with:
    streamlit run app/streamlit_app.py

This file only READS data from ../data/. It never changes your teammate's files.
"""

from pathlib import Path
import json
import math

import pandas as pd
import pydeck as pdk
import streamlit as st

# ---------------------------------------------------------------------------
# 1. Where the data lives
# ---------------------------------------------------------------------------
# This file is .../gridtwin/app/streamlit_app.py
#   .parent        -> .../gridtwin/app
#   .parent.parent -> .../gridtwin   (the project root)
# Building the path this way means the app works no matter which folder you
# launch it from.
ROOT = Path(__file__).resolve().parent.parent
CLEAN = ROOT / "data" / "clean"

# ---------------------------------------------------------------------------
# 2. Colours
# ---------------------------------------------------------------------------
# A colour is just [Red, Green, Blue], each from 0 to 255. pydeck draws with it.

VOLTAGE_COLORS = {
    "66 kV":           [ 46, 204, 113],   # green
    "132 kV":          [ 52, 152, 219],   # blue
    "220 kV":          [230, 126,  34],   # orange
    "500 kV":          [231,  76,  60],   # red
    "Unknown / other": [150, 150, 150],   # grey
}

FUEL_COLORS = {
    "solar":   [241, 196,  15],   # yellow
    "hydro":   [ 41, 128, 185],   # blue
    "wind":    [ 26, 188, 156],   # turquoise
    "gas":     [230, 126,  34],   # orange
    "oil":     [127, 140, 141],   # grey
    "coal":    [ 44,  62,  80],   # near-black
    "nuclear": [155,  89, 182],   # purple
    "other":   [200, 200, 200],   # light grey (mixed / unknown fuels)
}

# Muted lavender — visually distinct from every HV voltage colour, dim enough
# not to compete with the real transmission network.
MV_LINE_COLOR = [160, 130, 210, 65]   # [R, G, B, A]  (A=65 ≈ 25% opacity)

MV_DISCLAIMER = (
    "Modeled/predicted medium-voltage lines from satellite + population data "
    "(gridfinder, ~75% global accuracy; the source flags Pakistan as a weak case). "
    "Not measured infrastructure. Shown for spatial density only; excluded from "
    "all balance/scenario calculations."
)

# ---------------------------------------------------------------------------
# 3. Load + prepare the data
# ---------------------------------------------------------------------------
# @st.cache_data tells Streamlit: "run this once, then remember the result".
# Without it, the files would be re-read every time you tick a checkbox.

@st.cache_data
def load_plants():
    df = pd.read_csv(CLEAN / "plants_master.csv")

    # Keep only rows that actually have coordinates to place on the map.
    df = df.dropna(subset=["lat", "lon"]).copy()

    # Tidy the fuel label: lowercase it, and put anything unusual in "other".
    def clean_fuel(value):
        if not isinstance(value, str):
            return "other"
        name = value.strip().lower()
        return name if name in FUEL_COLORS else "other"

    df["fuel_clean"] = df["fuel"].apply(clean_fuel)
    df["color"] = df["fuel_clean"].map(FUEL_COLORS)

    # Size each dot by capacity. Square-root keeps the biggest plant from
    # dwarfing everything. Plants with no capacity get a small default size.
    def radius(cap):
        if pd.isna(cap):
            return 2500.0
        return 2000.0 + math.sqrt(max(cap, 0.0)) * 600.0

    df["radius"] = df["capacity_mw"].apply(radius)

    # pydeck wants each point's location as a [longitude, latitude] pair.
    df["position"] = df[["lon", "lat"]].values.tolist()

    # The text that appears when you hover over a dot.
    def tip(row):
        cap = "unknown capacity" if pd.isna(row["capacity_mw"]) else f"{row['capacity_mw']:.0f} MW"
        return f"{row['name']}  ·  {row['fuel_clean']}  ·  {cap}"

    df["tip"] = df.apply(tip, axis=1)
    return df


@st.cache_data
def load_edges():
    nodes = pd.read_csv(CLEAN / "nodes.csv")
    edges = pd.read_csv(CLEAN / "edges.csv")

    # An edge only stores two node IDs ("connect node A to node B"). To draw a
    # line we need the coordinates of A and B, which live in nodes.csv. So we
    # look each end up by its node_id.
    coords = nodes.set_index("node_id")[["longitude", "latitude"]]

    edges = edges.join(
        coords.rename(columns={"longitude": "from_lon", "latitude": "from_lat"}),
        on="from_node",
    )
    edges = edges.join(
        coords.rename(columns={"longitude": "to_lon", "latitude": "to_lat"}),
        on="to_node",
    )
    # Drop any line where we couldn't find a coordinate (none, for this data).
    edges = edges.dropna(subset=["from_lon", "from_lat", "to_lon", "to_lat"]).copy()

    # Group the raw voltage number into a clean, readable label.
    def bucket(v):
        try:
            v = float(v)
        except (TypeError, ValueError):
            return "Unknown / other"
        if v in (66, 132, 220, 500):
            return f"{int(v)} kV"
        return "Unknown / other"   # covers -1 (unknown) and rare values

    edges["volt_label"] = edges["voltage_kv"].apply(bucket)
    edges["color"] = edges["volt_label"].map(VOLTAGE_COLORS)

    # Draw higher-voltage lines a little thicker.
    width = {"500 kV": 3.0, "220 kV": 2.0, "132 kV": 1.2, "66 kV": 1.0, "Unknown / other": 0.6}
    edges["width"] = edges["volt_label"].map(width)

    # pydeck wants each line's two ends as [longitude, latitude] pairs.
    edges["source"] = edges[["from_lon", "from_lat"]].values.tolist()
    edges["target"] = edges[["to_lon", "to_lat"]].values.tolist()
    edges["tip"] = edges["volt_label"] + " line"
    return edges


@st.cache_data
def load_mv_lines():
    """Load predicted MV distribution lines (gridfinder). Visual layer only."""
    mv_path = ROOT / "data" / "external" / "gridfinder" / "pakistan_mv_predicted.geojson"
    if not mv_path.exists():
        return None
    with open(mv_path) as f:
        return json.load(f)


# ---------------------------------------------------------------------------
# 4. The page
# ---------------------------------------------------------------------------

st.set_page_config(page_title="GridTwin — Pakistan grid map", layout="wide")
st.title("⚡ GridTwin — Pakistan electricity grid")
st.caption("Power plants and the transmission network. Use the controls on the left to show or hide layers.")

plants = load_plants()
edges = load_edges()

# ---- Sidebar: the checkboxes ----------------------------------------------
st.sidebar.header("Layers")

show_plants = st.sidebar.checkbox("Power plants", value=True)

st.sidebar.markdown("**Transmission lines (by voltage)**")
voltage_order = ["500 kV", "220 kV", "132 kV", "66 kV", "Unknown / other"]
show_voltage = {}
for label in voltage_order:
    count = int((edges["volt_label"] == label).sum())
    # Unknown lines start hidden so the map isn't too busy on first view.
    default_on = label != "Unknown / other"
    show_voltage[label] = st.sidebar.checkbox(f"{label}   ({count})", value=default_on)

st.sidebar.markdown("---")
st.sidebar.markdown("**Estimated distribution (modeled)**")
show_mv = st.sidebar.checkbox(
    "Est. MV distribution (gridfinder)   (78,086)",
    value=False,
    help=MV_DISCLAIMER,
)
if show_mv:
    st.sidebar.info(MV_DISCLAIMER, icon="⚠️")

# ---- Build the map layers from whatever is currently ticked ---------------
layers = []

# MV estimated layer goes in FIRST so it renders beneath the real HV network.
if show_mv:
    mv_data = load_mv_lines()
    if mv_data is not None:
        layers.append(
            pdk.Layer(
                "GeoJsonLayer",
                data=mv_data,
                get_line_color=MV_LINE_COLOR,
                line_width_min_pixels=0.5,
                line_width_max_pixels=1.5,
                pickable=False,
            )
        )

selected_volts = [label for label, on in show_voltage.items() if on]
edges_shown = edges[edges["volt_label"].isin(selected_volts)]
if not edges_shown.empty:
    layers.append(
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
    layers.append(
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

# Start the map centred on Pakistan.
view = pdk.ViewState(latitude=30.4, longitude=69.3, zoom=4.6)

st.pydeck_chart(
    pdk.Deck(
        layers=layers,
        initial_view_state=view,
        map_provider="carto",   # free basemap, no account/token needed
        map_style="light",
        tooltip={"html": "{tip}", "style": {"backgroundColor": "#333", "color": "white"}},
    )
)

# ---- A small legend so the colours mean something -------------------------
def swatch(color, label):
    r, g, b = color[:3]
    box = (
        f"<span style='display:inline-block;width:12px;height:12px;"
        f"background:rgb({r},{g},{b});margin-right:6px;border-radius:2px;'></span>"
    )
    return box + label

col1, col2 = st.columns(2)
with col1:
    st.markdown("**Plant fuel**")
    st.markdown("<br>".join(swatch(c, f) for f, c in FUEL_COLORS.items()), unsafe_allow_html=True)
with col2:
    st.markdown("**Line voltage**")
    st.markdown("<br>".join(swatch(c, v) for v, c in VOLTAGE_COLORS.items()), unsafe_allow_html=True)
    if show_mv:
        st.markdown(
            swatch(MV_LINE_COLOR[:3], "Est. MV dist. (gridfinder, modeled — not measured)"),
            unsafe_allow_html=True,
        )
