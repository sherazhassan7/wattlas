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
  AJK/GB       <- Azad Kashmir + Northern Areas (Gilgit-Baltistan) — one
                  engine zone
  Sindh        <- Sind
  Balochistan  <- Baluchistan

Output: web/public/data/provinces.geojson — 5 polygons, simplified to ~0.01
degree for map weight; properties carry zone name + source label. Boundaries
are cartographic context for shading ONLY — they play no role in any balance
computation (province assignment elsewhere uses province_label / the audited
PSS/E table).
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
OUT = REPO / "web/public/data/provinces.geojson"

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
SOURCE = ("Natural Earth 10m admin-1 v5.1.1 (public domain); AJK+GB merged, "
          "FATA in KPK, ICT folded into Punjab — cartographic context only")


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
    for sr in r.iterShapeRecords():
        d = dict(zip(flds, sr.record))
        if d.get("admin") != "Pakistan":
            continue
        zone = ZONE_OF.get(d.get("name"))
        if zone is None:
            raise SystemExit(f"unmapped Pakistan admin-1 unit: {d.get('name')!r}")
        parts.setdefault(zone, []).append(shape(sr.shape.__geo_interface__))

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


if __name__ == "__main__":
    main()
