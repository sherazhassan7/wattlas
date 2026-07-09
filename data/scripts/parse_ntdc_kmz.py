"""
Parse the NTDC network KMZ into clean GeoJSON map layers.

Source: data/external/ntdc/NTDC_as_on_12-09-2024.kmz — NTDC GIS (permissioned,
        via ISMO, Jul 2026). Full NTDC 220/500kV (+ ongoing 765kV) network:
        named grid stations and tower-level line routes, grouped by folders
        Existing Network / Ongoing Projects / Future Projects and by voltage.

Outputs:
  data/clean/ntdc_substations.geojson  - named grid-station points
  data/clean/ntdc_lines.geojson        - line routes (LineString / MultiLineString)

Properties kept on every feature:
  name        - placemark name (may be "Untitled Path" for some ongoing routes)
  voltage_kv  - 500 / 220 / 765, parsed from the KMZ folder name
  status      - existing / ongoing / future, from the KMZ folder tree
  folder      - the exact source folder name (audit trail)
  source      - "NTDC GIS (permissioned)"

Tower points inside T/Line folders are NOT emitted as substations (they are
route waypoints; the routes themselves carry the geometry). This is a MAP
layer only — nothing here feeds the electrical engine.
"""

import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

REPO = Path(__file__).resolve().parents[2]
KMZ = REPO / "data/external/ntdc/NTDC_as_on_12-09-2024.kmz"
OUT_SUBS = REPO / "data/clean/ntdc_substations.geojson"
OUT_LINES = REPO / "data/clean/ntdc_lines.geojson"

NS = {"k": "http://www.opengis.net/kml/2.2"}
SOURCE = "NTDC GIS (permissioned)"


def load_kml_root():
    with zipfile.ZipFile(KMZ) as z:
        kml_name = next(n for n in z.namelist() if n.endswith(".kml"))
        txt = z.read(kml_name).decode("utf-8")
    # Google Earth export bug: xsi: attributes without the xmlns:xsi declaration
    txt = re.sub(r'\s+xsi:schemaLocation="[^"]*"', "", txt)
    return ET.fromstring(txt)


def folder_meta(folder_name: str) -> dict:
    m = re.search(r"(\d{3})\s*kV", folder_name, re.IGNORECASE)
    kv = int(m.group(1)) if m else None
    low = folder_name.lower()
    status = ("existing" if "existing" in low
              else "ongoing" if "ongoing" in low
              else "future" if "future" in low else None)
    is_gs = ("g/s" in low) or ("grid station" in low)
    is_line = "t/l" in low
    return dict(kv=kv, status=status, is_gs=is_gs, is_line=is_line)


def coords_of(text: str) -> list:
    pts = []
    for c in text.split():
        parts = c.split(",")
        if len(parts) >= 2:
            pts.append([round(float(parts[0]), 6), round(float(parts[1]), 6)])
    return pts


def main():
    root = load_kml_root()
    subs, lines = [], []
    line_tower_pts = 0

    def walk(el, ancestry):
        for child in list(el):
            tag = child.tag.split("}")[-1]
            if tag in ("Folder", "Document"):
                nm = child.find("k:name", NS)
                walk(child, ancestry + [nm.text if nm is not None else "?"])
            elif tag == "Placemark":
                handle_placemark(child, ancestry)

    def handle_placemark(pm, ancestry):
        nonlocal line_tower_pts
        # innermost folder that carries kv/status info wins
        meta = dict(kv=None, status=None, is_gs=False, is_line=False)
        folder_name = ancestry[-1] if ancestry else ""
        for f in ancestry:
            m = folder_meta(f)
            if m["kv"] is not None or m["status"] is not None:
                # merge, later (deeper) folders override
                meta = {k: (m[k] if m[k] not in (None, False) else meta[k])
                        for k in meta}
                folder_name = f
        nm = pm.find("k:name", NS)
        name = nm.text.strip() if nm is not None and nm.text else ""
        props = dict(name=name, voltage_kv=meta["kv"], status=meta["status"],
                     folder=folder_name, source=SOURCE)

        linestrings = pm.findall(".//k:LineString/k:coordinates", NS)
        point = pm.find(".//k:Point/k:coordinates", NS)

        if linestrings:
            paths = [coords_of(ls.text) for ls in linestrings]
            paths = [p for p in paths if len(p) >= 2]
            if not paths:
                return
            geom = ({"type": "LineString", "coordinates": paths[0]}
                    if len(paths) == 1 else
                    {"type": "MultiLineString", "coordinates": paths})
            lines.append({"type": "Feature", "geometry": geom,
                          "properties": props})
        elif point is not None:
            if meta["is_line"]:
                line_tower_pts += 1   # tower waypoint, not a substation
                return
            pts = coords_of(point.text)
            if not pts:
                return
            subs.append({"type": "Feature",
                         "geometry": {"type": "Point", "coordinates": pts[0]},
                         "properties": props})

    walk(root, [])

    for path, feats in [(OUT_SUBS, subs), (OUT_LINES, lines)]:
        fc = {"type": "FeatureCollection",
              "name": path.stem,
              "features": feats}
        path.write_text(json.dumps(fc, ensure_ascii=False))

    # report
    def breakdown(feats):
        from collections import Counter
        return Counter((f["properties"]["status"], f["properties"]["voltage_kv"])
                       for f in feats)

    print(f"substations: {len(subs)}  -> {OUT_SUBS}")
    for k, v in sorted(breakdown(subs).items(), key=str):
        print(f"   {k}: {v}")
    print(f"lines: {len(lines)}  -> {OUT_LINES}")
    for k, v in sorted(breakdown(lines).items(), key=str):
        print(f"   {k}: {v}")
    print(f"tower waypoints skipped (not substations): {line_tower_pts:,}")
    km = 0.0
    import math
    def hav(a, b):
        R = 6371.0
        p1, p2 = math.radians(a[1]), math.radians(b[1])
        dp, dl = math.radians(b[1] - a[1]), math.radians(b[0] - a[0])
        x = math.sin(dp/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
        return 2 * R * math.asin(math.sqrt(x))
    for f in lines:
        g = f["geometry"]
        paths = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        for p in paths:
            km += sum(hav(p[i], p[i+1]) for i in range(len(p) - 1))
    print(f"total route length: {km:,.0f} km")


if __name__ == "__main__":
    main()
