"""
corridor_stress.py — required inter-provincial transfer vs measured corridor
capacity. Shared by the Wattlas API (live scenarios) and
analysis/corridor_stress.py (precomputed static fallback + audit CSV).

WHAT THIS IS (and is not)
  The regional balance engine computes each province's REQUIRED TRANSFER
  (surplus provinces export, deficit provinces import; the pool conserves).
  This module routes those zonal net positions over the inter-provincial
  corridor graph and reports, per corridor:

      utilization = |allocated required transfer| / measured cut-set capacity

  It is a ZONAL ESTIMATE. It is NOT a solved AC/DC power flow and must never
  be presented as "actual line flow". Capacities are measured (PSS/E
  SP-2025-Normal cut-sets); required transfers are modeled (balance engine);
  the routing rule is a labeled modeling choice.

ROUTING RULE — capacity-proportional (Laplacian)
  Corridors form a 5-zone graph (ICT folds into Punjab: the PSS/E case files
  the IESCO area under Punjab and the ICT cut-sets carry zero in-service
  capacity in the central assignment). Each corridor gets a conductance
  proportional to its in-service capacity; node potentials solve
  L·theta = injections and corridor flow = g·(theta_i − theta_j).
  Deterministic, conserves power, splits parallel routes in proportion to
  capacity. The Punjab<->Sindh AC cut-set and the Matiari–Lahore HVDC are
  parallel edges under this rule and therefore show the same utilisation —
  in reality the HVDC setpoint is dispatcher-controlled.

UNITS
  AC capacities are thermal MVA; transfers are MW. Utilisation assumes
  ~1 MW per MVA at the corridor interface (PF ~ 1). HVDC is MW natively.
"""

from __future__ import annotations

import csv
from pathlib import Path

import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parents[1]
CAP_CSV = REPO / "analysis/psse_corridor_capacity.csv"

ZONES = ["Punjab", "Sindh", "KPK", "Balochistan", "AJK/GB"]  # ICT -> Punjab

HONEST_LABEL = (
    "Corridor utilisation = required inter-provincial transfer (zonal balance "
    "model) vs rated cut-set capacity (measured, PSS/E SP-2025-Normal). "
    "Zonal estimate with capacity-proportional routing — NOT power-flow-"
    "solved line flows. AC capacity in MVA vs transfer in MW (PF~1 assumed); "
    "the HVDC setpoint is dispatcher-controlled, shown under the same "
    "proportional rule. ICT is folded into Punjab (PSS/E files IESCO under "
    "Punjab; ICT cut-sets carry no separate in-service capacity)."
)


def load_corridors(cap_csv: Path = CAP_CSV) -> list[dict]:
    """Corridor edges between the 5 zones, with measured capacities."""
    rows = list(csv.DictReader(cap_csv.open()))
    edges = []
    for r in rows:
        name = r["corridor"]
        if "ICT" in name:
            continue                      # folded into Punjab (zero in-service)
        if "HVDC" in name:
            a, b, kind, cid = "Punjab", "Sindh", "hvdc", "Punjab<->Sindh HVDC"
        else:
            a, b = name.split("<->")
            kind, cid = "ac", name
        cap = float(r["in_service_mva"])
        if cap <= 0:
            continue
        edges.append(dict(
            id=cid, a=a, b=b, kind=kind, cap=cap,
            cap_min=float(r["min_mva"]), cap_max=float(r["max_mva"]),
            n_circuits=int(r["n_circuits"]),
        ))
    return edges


def allocate(edges: list[dict], injections: dict[str, float]) -> dict[str, float]:
    """Capacity-proportional (Laplacian) routing of zonal net positions.

    injections: MW per zone, exporters positive, importers negative, sum ~0
    (the engine rounds to 0.1 MW; the residual is rebalanced).
    Returns |flow| in MW per corridor id.
    """
    pair_g: dict[tuple[str, str], float] = {}
    for e in edges:
        key = tuple(sorted((e["a"], e["b"])))
        pair_g[key] = pair_g.get(key, 0.0) + e["cap"]

    idx = {z: k for k, z in enumerate(ZONES)}
    n = len(ZONES)
    L = np.zeros((n, n))
    for (a, b), g in pair_g.items():
        i, j = idx[a], idx[b]
        L[i, i] += g
        L[j, j] += g
        L[i, j] -= g
        L[j, i] -= g
    inj = np.array([injections.get(z, 0.0) for z in ZONES], dtype=float)
    resid = inj.sum()
    assert abs(resid) < 1.0, f"injections must sum to ~0, got {resid}"
    if len(inj) and resid:
        inj[np.argmax(np.abs(inj))] -= resid
    theta = np.zeros(n)
    theta[:-1] = np.linalg.solve(L[:-1, :-1], inj[:-1])

    flows = {}
    for e in edges:
        key = tuple(sorted((e["a"], e["b"])))
        total = pair_g[key] * (theta[idx[key[0]]] - theta[idx[key[1]]])
        flows[e["id"]] = abs(total) * e["cap"] / pair_g[key]
    return flows


def zone_injections(balance_df: pd.DataFrame) -> dict[str, float]:
    """Engine balance table -> zonal injections (exports +), ICT into Punjab."""
    inj = {z: 0.0 for z in ZONES}
    for prov, v in balance_df["transfer_mw"].items():
        if prov == "SYSTEM":
            continue
        z = "Punjab" if prov == "ICT" else str(prov)
        inj[z] += -float(v)               # importer transfer_mw>0 -> withdraw
    return inj


def corridor_stress_from_balance(balance_df: pd.DataFrame,
                                 edges: list[dict] | None = None) -> list[dict]:
    """Per-corridor required transfer / capacity / utilisation for one
    engine balance table (the `compute_regional_balance` output)."""
    if edges is None:
        edges = load_corridors()
    flows = allocate(edges, zone_injections(balance_df))
    out = []
    for e in edges:
        req = flows[e["id"]]
        out.append(dict(
            corridor=e["id"], kind=e["kind"],
            required_mw=round(req, 1),
            capacity=e["cap"],
            capacity_min=e["cap_min"], capacity_max=e["cap_max"],
            utilization=round(req / e["cap"], 4),
        ))
    return out


def zone_balances(balance_df: pd.DataFrame) -> list[dict]:
    """Engine balance table -> the same 5 zones the corridor graph uses
    (ICT folded into Punjab), for the map's province-shading layer.

    delivered_balance_mw = local balance + inter-provincial transfer (the
    engine's proportional pool) — what the results panel already shows,
    aggregated to zones. Negative = unserved deficit even after transfers.
    """
    zones = {z: dict(zone=z, avail_mw=0.0, demand_mw=0.0, balance_mw=0.0,
                     transfer_mw=0.0, delivered_balance_mw=0.0)
             for z in ZONES}
    for prov in balance_df.index:
        if prov == "SYSTEM":
            continue
        z = "Punjab" if prov == "ICT" else str(prov)
        row = balance_df.loc[prov]
        d = zones[z]
        d["avail_mw"] += float(row["avail_mw"])
        d["demand_mw"] += float(row["demand_mw"])
        d["balance_mw"] += float(row["balance_mw"])
        d["transfer_mw"] += float(row["transfer_mw"])
        d["delivered_balance_mw"] += float(row["delivered_balance_mw"])
    out = []
    for z in ZONES:
        d = zones[z]
        out.append({k: (round(v, 1) if isinstance(v, float) else v)
                    for k, v in d.items()})
    return out
