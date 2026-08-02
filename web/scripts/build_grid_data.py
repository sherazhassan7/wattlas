"""
Build web/public/data/grid.json for the Wattlas map.

Reads the same clean CSVs the Streamlit app uses (READ-ONLY) and emits a compact
JSON the Next.js MapLibre map can load:

    {
      "plants": [ { "name", "fuel", "capacity_mw", "lon", "lat" }, ... ],
      "lines":  { "type": "FeatureCollection", "features": [ LineString + {voltage} ] }
    }

Run from the web/ folder with the project venv:
    ../.venv/bin/python scripts/build_grid_data.py
"""

import json
import math
from pathlib import Path

import pandas as pd

WEB = Path(__file__).resolve().parent.parent          # .../gridtwin/web
ROOT = WEB.parent                                     # .../gridtwin
CLEAN = ROOT / "data" / "clean"
OUT = WEB / "public" / "data" / "grid.json"

def voltage_bucket(v: object) -> str:
    try:
        v = float(v)
    except (TypeError, ValueError):
        return "unknown"
    if v in (66, 132, 220, 500):
        return f"{int(v)} kV"
    return "unknown"


def r5(x: float) -> float:
    return round(float(x), 5)


def build_plants() -> list[dict]:
    df = pd.read_csv(CLEAN / "plants_master.csv")
    df = df.dropna(subset=["lat", "lon"]).copy()
    # fuel_category is the derived column added by the data pipeline;
    # fall back to a simple split on the raw fuel string if absent.
    if "fuel_category" not in df.columns:
        df["fuel_category"] = df["fuel"].apply(
            lambda v: v.split(";")[0].strip().lower() if isinstance(v, str) else "other"
        )
    if "dual_fuel" not in df.columns:
        df["dual_fuel"] = df["fuel"].apply(lambda v: ";" in str(v) if isinstance(v, str) else False)

    plants = []
    for _, row in df.iterrows():
        cap = row.get("capacity_mw")
        plants.append(
            {
                "name": str(row["name"]),
                "fuel": row["fuel_category"],
                "dual_fuel": bool(row["dual_fuel"]),
                "capacity_mw": None if pd.isna(cap) else round(float(cap), 1),
                "lon": r5(row["lon"]),
                "lat": r5(row["lat"]),
            }
        )
    # biggest plants drawn last (on top)
    plants.sort(key=lambda p: (p["capacity_mw"] or 0))
    return plants


def build_lines() -> dict:
    # NOTE: OSM-derived geographic line routes — map display is exactly the
    # use this network is valid for. It is NOT electrical topology (one edge
    # per tower line, parallels collapsed); see analysis/topology_gate_check.md.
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
    edges["volt"] = edges["voltage_kv"].apply(voltage_bucket)

    features = []
    for _, e in edges.iterrows():
        features.append(
            {
                "type": "Feature",
                "properties": {"voltage": e["volt"]},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [r5(e["from_lon"]), r5(e["from_lat"])],
                        [r5(e["to_lon"]), r5(e["to_lat"])],
                    ],
                },
            }
        )
    return {"type": "FeatureCollection", "features": features}


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    plants = build_plants()
    lines = build_lines()

    payload = {"plants": plants, "lines": lines}
    OUT.write_text(json.dumps(payload, separators=(",", ":")))

    by_volt: dict[str, int] = {}
    for f in lines["features"]:
        v = f["properties"]["voltage"]
        by_volt[v] = by_volt.get(v, 0) + 1

    size_kb = OUT.stat().st_size / 1024
    print(f"Wrote {OUT.relative_to(WEB)}  ({size_kb:.0f} KB)")
    print(f"  plants: {len(plants)}")
    print(f"  lines : {len(lines['features'])}  {by_volt}")


if __name__ == "__main__":
    main()
