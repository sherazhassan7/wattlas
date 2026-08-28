"""
Build the 5-zone province polygons for the Wattlas balance-shading layer.

Source: Natural Earth 10m admin-1 states/provinces, v5.1.1 (public domain),
        https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_1_states_provinces.zip
        Downloaded on demand into data/external/naturalearth/ (not committed —
        15 MB; the URL + version pin here are the provenance).

Zone merge (matches the balance/corridor model exactly):
  Punjab       <- Punjab + F.C.T. (ICT folded into Punjab, as in the corridor
                  model: the PSS/E case files IESCO under Punjab)
  KPK          <- K.P. + F.A.T.A. (FATA merged into KPK by the 25th Amendment,
                  2018; Natural Earth still ships it separately)
  AJK/GB       <- Azad Kashmir + Northern Areas (Gilgit-Baltistan)
                  + Jammu and Kashmir + Siachen Glacier — see DISPUTED below
  Sindh        <- Sind
  Balochistan  <- Baluchistan

DISPUTED TERRITORY — READ BEFORE CHANGING THE AJK/GB MERGE

Natural Earth files the Kashmir region as four separate admin-1 units: Azad
Kashmir and Northern Areas under Pakistan, Jammu and Kashmir under India, and
the Siachen Glacier under no country at all. Taking only the first two produces
a Pakistan whose north-east has a bite out of it, which is not a depiction this
project can publish.

All four are merged into AJK/GB. That is a deliberate cartographic choice about
disputed ground, not an oversight, and it does not touch a single number: these
polygons are shading extents only, and every balance figure comes from the
audited zone tables elsewhere.

This was previously done by hand, to the output file rather than here, and the
consequence was that running this script silently reverted it. If you change the
merge, change it here.

Ladakh is deliberately NOT in this list. It is drawn separately by
build_ladakh_shape.py, in a flat "no data" tone with a dashed outline, because
unlike the four above we model nothing there and shading it as a province would
imply we did.

Output: web/public/data/provinces.geojson — 5 polygons, simplified to ~0.01
degree for map weight; properties carry zone name + source label. Boundaries
are cartographic context for shading ONLY — they play no role in any balance
computation (province assignment elsewhere uses province_label / the audited
PSS/E table).

Also writes web/public/data/pk_mask.geojson, the inverse-country focus mask the
maps dim the surround with. It is generated from the same union, in the same
run, because the two must agree: a mask cut to an older outline leaves newly
added ground — the Siachen wedge, when it was added — sitting under the dimming
layer while everything beside it is bright.
"""

from __future__ import annotations

import io
import json
import urllib.request
import zipfile
from pathlib import Path

import shapefile  # pyshp
from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union

REPO = Path(__file__).resolve().parents[2]
NE_DIR = REPO / "data/external/naturalearth"
NE_ZIP = NE_DIR / "ne_10m_admin_1_states_provinces.zip"
NE_URL = ("https://naciscdn.org/naturalearth/10m/cultural/"
          "ne_10m_admin_1_states_provinces.zip")
OUT = REPO / "web/public/data/provinces.geojson"
MASK_OUT = REPO / "web/public/data/pk_mask.geojson"

# The frame the maps actually show. Wide enough that panning never runs off the
# dimmed area, small enough that the polygon stays cheap.
MASK_BOX = (50.0, 5.0, 90.0, 45.0)

ZONE_OF = {
    "Punjab": "Punjab",
    "F.C.T.": "Punjab",            # ICT folded into Punjab (corridor model)
    "K.P.": "KPK",
    "F.A.T.A.": "KPK",             # merged into KPK (25th Amendment, 2018)
    "Azad Kashmir": "AJK/GB",
    "Northern Areas": "AJK/GB",    # Gilgit-Baltistan
    "Sind": "Sindh",
    "Baluchistan": "Balochistan",
}

# Units Natural Earth does NOT file under Pakistan, keyed (admin, name). See the
# DISPUTED note at the top of this file.
DISPUTED_INTO = {
    ("India", "Jammu and Kashmir"): "AJK/GB",
    ("Siachen Glacier", "Kashmir"): "AJK/GB",
}

SOURCE = ("Natural Earth 10m admin-1 v5.1.1 (public domain); AJK+GB+J&K+Siachen "
          "merged, FATA in KPK, ICT folded into Punjab — cartographic context only")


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

    parts: dict[str, list] = {}
    seen_disputed: set = set()
    for sr in r.iterShapeRecords():
        d = dict(zip(flds, sr.record))
        key = (d.get("admin"), d.get("name"))
        if key in DISPUTED_INTO:
            seen_disputed.add(key)
            parts.setdefault(DISPUTED_INTO[key], []).append(
                shape(sr.shape.__geo_interface__))
            continue
        if d.get("admin") != "Pakistan":
            continue
        zone = ZONE_OF.get(d.get("name"))
        if zone is None:
            raise SystemExit(f"unmapped Pakistan admin-1 unit: {d.get('name')!r}")
        parts.setdefault(zone, []).append(shape(sr.shape.__geo_interface__))

    # Fail loudly rather than quietly shipping a map with a bite out of it.
    missing = set(DISPUTED_INTO) - seen_disputed
    if missing:
        raise SystemExit(f"disputed units not found in this Natural Earth build: {missing}")

    feats = []
    for zone in ("Punjab", "Sindh", "KPK", "Balochistan", "AJK/GB"):
        geom = unary_union(parts[zone]).simplify(0.01, preserve_topology=True)
        feats.append({
            "type": "Feature",
            "geometry": mapping(geom),
            "properties": {"zone": zone, "source": SOURCE},
        })
        print(f"  {zone:<12} merged {len(parts[zone])} unit(s)")

    fc = {"type": "FeatureCollection", "name": "provinces", "features": feats}
    OUT.write_text(json.dumps(fc, ensure_ascii=False))
    print(f"wrote {OUT} ({OUT.stat().st_size/1024:.0f} KB)")

    country = unary_union([shape(f["geometry"]) for f in feats])
    mask = box(*MASK_BOX).difference(country)
    mfc = {
        "type": "FeatureCollection",
        "name": "pk_mask",
        "features": [{
            "type": "Feature",
            "geometry": mapping(mask),
            "properties": {"note": "inverse-country focus mask, generated from "
                                   "provinces.geojson in the same run"},
        }],
    }
    MASK_OUT.write_text(json.dumps(mfc, ensure_ascii=False))
    print(f"wrote {MASK_OUT} ({MASK_OUT.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    main()
