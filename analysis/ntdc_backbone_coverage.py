"""
Backbone connectivity of the NTDC GIS transmission layer (the map's primary
transmission geometry since the KMZ integration).

Metric — same definition as the earlier OSM stat it supersedes on the
dashboard: share of mapped EXISTING transmission route-km that sits in one
connected component.

Graph construction
  node  = route endpoint (every path endpoint of every existing feature) or
          named grid-station point
  Each feature's own paths are treated as internally connected (one drawn
  route). Features/stations join when endpoints fall within SNAP_KM —
  routes terminate at station gantries, so endpoints at the same station
  cluster within a few hundred metres; 1.5 km is conservative and the
  1.0 / 2.0 km sensitivities are printed alongside.

Source: data/clean/ntdc_lines.geojson + ntdc_substations.geojson
        (NTDC GIS, permissioned; parsed from the Sep-2024 KMZ).
Output: printed report only — the headline number feeds README / Wattlas
        stat cards, quoted with this script as provenance.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
LINES = json.load((REPO / "data/clean/ntdc_lines.geojson").open())
SUBS = json.load((REPO / "data/clean/ntdc_substations.geojson").open())


def hav_km(a, b):
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    dp, dl = math.radians(b[1] - a[1]), math.radians(b[0] - a[0])
    x = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(x))


def path_km(path):
    return sum(hav_km(path[i], path[i + 1]) for i in range(len(path) - 1))


class DSU:
    def __init__(self, n):
        self.p = list(range(n))

    def find(self, x):
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[ra] = rb


def coverage(snap_km: float) -> tuple[float, float, int]:
    feats = [f for f in LINES["features"]
             if f["properties"]["status"] == "existing"]
    pts, owner = [], []          # endpoint -> feature index
    km = []
    for fi, f in enumerate(feats):
        g = f["geometry"]
        paths = [g["coordinates"]] if g["type"] == "LineString" \
            else g["coordinates"]
        km.append(sum(path_km(p) for p in paths))
        for p in paths:
            pts.append(p[0]); owner.append(fi)
            pts.append(p[-1]); owner.append(fi)
    n_feat = len(feats)
    stations = [f["geometry"]["coordinates"] for f in SUBS["features"]]
    dsu = DSU(n_feat + len(stations))

    # spatial hash for endpoint / station proximity
    cell = snap_km / 111.0
    grid: dict[tuple[int, int], list[tuple[int, list]]] = {}

    def key(pt):
        return (int(pt[0] / cell), int(pt[1] / cell))

    def near(pt):
        kx, ky = key(pt)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                yield from grid.get((kx + dx, ky + dy), [])

    entries = [(owner[i], pts[i]) for i in range(len(pts))] + \
              [(n_feat + si, s) for si, s in enumerate(stations)]
    for node, pt in entries:
        for other, opt in near(pt):
            if hav_km(pt, opt) <= snap_km:
                dsu.union(node, other)
        grid.setdefault(key(pt), []).append((node, pt))

    comp_km: dict[int, float] = {}
    for fi in range(n_feat):
        r = dsu.find(fi)
        comp_km[r] = comp_km.get(r, 0.0) + km[fi]
    total = sum(km)
    largest = max(comp_km.values())
    n_comp = len(comp_km)
    return largest / total * 100.0, total, n_comp


if __name__ == "__main__":
    print("NTDC GIS existing network — km-share of largest connected component")
    for snap in (1.0, 1.5, 2.0):
        pct, total, ncomp = coverage(snap)
        tag = "  <-- headline" if snap == 1.5 else ""
        print(f"  snap {snap:.1f} km: {pct:5.1f}% of {total:,.0f} km "
              f"({ncomp} components){tag}")
