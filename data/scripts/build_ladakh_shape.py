"""
Build the Ladakh depiction polygon for the Wattlas maps.

Source: Natural Earth 10m admin-1 states/provinces, v5.1.1 (public domain) —
        the same file and the same version pin as build_province_shapes.py, so
        Ladakh's boundary and Pakistan's are drawn from one dataset and meet
        without a seam.

WHY THIS EXISTS

Ladakh is disputed territory. Its status is unresolved and different states
require different depictions of it; a map published from Pakistan that omits the
region, or draws it as somebody else's settled territory, is a compliance problem
rather than a design choice. So it is drawn as part of the map.

WHY IT IS ONLY LADAKH

Azad Kashmir, Gilgit-Baltistan, the Kashmir Valley and Jammu are already inside
the AJK/GB zone that build_province_shapes.py emits, and are already drawn as
Pakistan in the province colour. Depicting them again here laid a flat grey over
ground the map was highlighting, which is what it looked like.

WHY THE BOUNDARY IS NOT DRAWN BY HAND

It was, once, as a smooth arc, and it read as a circle sitting on top of the
basemap's own visible administrative lines. Natural Earth carries Ladakh as a
real admin-1 unit, so the honest boundary was one file away.

NOTE ON WHAT IS NOT INCLUDED

Natural Earth carries the Siachen Glacier as a separate admin of its own. It is
not merged in here: that is a further political call, and one nobody has asked
this script to make. Add it deliberately or not at all.

Output: web/public/data/kashmir_region.geojson — one polygon, simplified to
~0.01 degree to match the provinces, carrying NO data of any kind. The rendering
side (web/components/explore/disputed-layer.ts) draws it in the flat "no data"
tone with a dashed outline.
"""

from __future__ import annotations

import io
import json
import urllib.request
import zipfile
from pathlib import Path

import shapefile  # pyshp
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

REPO = Path(__file__).resolve().parents[2]
NE_DIR = REPO / "data/external/naturalearth"
NE_ZIP = NE_DIR / "ne_10m_admin_1_states_provinces.zip"
NE_URL = ("https://naciscdn.org/naturalearth/10m/cultural/"
          "ne_10m_admin_1_states_provinces.zip")
OUT = REPO / "web/public/data/kashmir_region.geojson"

SOURCE = ("Natural Earth 10m admin-1 v5.1.1 (public domain) — depiction only, "
          "no data modelled for this region")


def main() -> None:
    if not NE_ZIP.exists():
        NE_DIR.mkdir(parents=True, exist_ok=True)
        print(f"downloading {NE_URL} …")
        urllib.request.urlretrieve(NE_URL, NE_ZIP)

    zf = zipfile.ZipFile(NE_ZIP)
    def load(ext):
        name = next(n for n in zf.namelist() if n.endswith(ext))
        return io.BytesIO(zf.read(name))
    r = shapefile.Reader(shp=load(".shp"), dbf=load(".dbf"), shx=load(".shx"))
    flds = [f[0] for f in r.fields[1:]]

    parts = []
    for sr in r.iterShapeRecords():
        d = dict(zip(flds, sr.record))
        if d.get("name") == "Ladakh":
            parts.append(shape(sr.shape.__geo_interface__))

    if not parts:
        raise SystemExit("no admin-1 unit named 'Ladakh' in this Natural Earth build")

    geom = unary_union(parts).simplify(0.01, preserve_topology=True)
    minx, miny, maxx, maxy = geom.bounds
    print(f"  Ladakh: {len(parts)} unit(s), "
          f"lon {minx:.2f}–{maxx:.2f}, lat {miny:.2f}–{maxy:.2f}")

    fc = {
        "type": "FeatureCollection",
        "name": "disputed_region_depiction",
        "features": [{
            "type": "Feature",
            "geometry": mapping(geom),
            "properties": {
                "name": "Ladakh (depiction, no data)",
                "status": "disputed",
                "source": SOURCE,
                "note": ("Depicted for completeness. No grid, demand or "
                         "generation data is modelled here."),
            },
        }],
    }
    OUT.write_text(json.dumps(fc, ensure_ascii=False))
    print(f"wrote {OUT} ({OUT.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    main()
