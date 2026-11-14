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
    "Zonal estimate with capacity-proportional routing, NOT power-flow-"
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


def derate_edges(edges: list[dict], factors: dict[str, float]) -> list[dict]:
    """A copy of the corridor edges with per-corridor capacity factors
    applied (the flood scenario's 50% cuts). Edges not named keep their
    measured capacity; derated ones carry a `flood_derated` share so the
    display can label them. ESTIMATED where applied."""
    out = []
    for e in edges:
        f = float(factors.get(e["id"], 1.0))
        e2 = dict(e)
        if f < 0.9999:
            for k in ("cap", "cap_min", "cap_max"):
                e2[k] = e2[k] * f
            e2["flood_derated"] = round(1.0 - f, 3)
        out.append(e2)
    return out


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
        row = dict(
            corridor=e["id"], kind=e["kind"],
            required_mw=round(req, 1),
            capacity=e["cap"],
            capacity_min=e["cap_min"], capacity_max=e["cap_max"],
            utilization=round(req / e["cap"], 4),
        )
        if "flood_derated" in e:
            row["flood_derated"] = e["flood_derated"]
        out.append(row)
    return out


# ══════════════════════════════════════════════════════════════════════════
# N-1 CORRIDOR CONTINGENCY — zonal energy-balance ADEQUACY (NOT power flow)
# ══════════════════════════════════════════════════════════════════════════

N1_HONEST_LABEL = (
    "Zonal N-1 corridor contingency: energy-balance ADEQUACY only. Each "
    "inter-zonal corridor is removed in turn and the question asked is: can "
    "the remaining measured cut-set capacities (PSS/E SP-2025-Normal) still "
    "carry the transfers the balance engine requires, and which zone falls "
    "short by how much. Deliverability = max-flow over the reduced corridor "
    "graph (derived); rationing = the engine's proportional pool rule "
    "(derived). NOT a power-flow or stability simulation: no frequency, "
    "voltage/reactive power, protection, or cascading-trip effects are "
    "modeled. The capacity-proportional routing shown per corridor remains "
    "a display rule, not a dispatch prediction."
)


def _zone_positions(balance_df: pd.DataFrame):
    """Zonal surplus / raw deficit / base delivered-import (MW) from the
    engine balance table (ICT folded into Punjab)."""
    zb = zone_balances(balance_df)
    surplus = {r["zone"]: r["balance_mw"] for r in zb if r["balance_mw"] > 0}
    deficit = {r["zone"]: -r["balance_mw"] for r in zb if r["balance_mw"] < 0}
    base_in = {r["zone"]: r["transfer_mw"] for r in zb if r["balance_mw"] < 0}
    return surplus, deficit, base_in


def _connected(edges: list[dict], zones_needed: set[str]) -> bool:
    """BFS guard: are all zones with nonzero injections still in one
    component? (No single removal disconnects the current 5-zone graph —
    every zone has >=2 corridors — but guard for future N-k use.)"""
    if not zones_needed:
        return True
    adj: dict[str, set] = {}
    for e in edges:
        adj.setdefault(e["a"], set()).add(e["b"])
        adj.setdefault(e["b"], set()).add(e["a"])
    start = next(iter(zones_needed))
    seen, stack = {start}, [start]
    while stack:
        for nb in adj.get(stack.pop(), ()):
            if nb not in seen:
                seen.add(nb)
                stack.append(nb)
    return zones_needed <= seen


def _cap_of(e: dict, cap_key: str) -> float:
    return float(e["cap"] if cap_key == "cap" else e[cap_key])


def max_deliverable_simple(edges: list[dict], surplus: dict[str, float],
                           sink_caps: dict[str, float],
                           cap_key: str = "cap") -> float:
    """_max_deliverable without the networkx dependency: Edmonds-Karp on
    the same graph (undirected corridors as arcs both ways, parallel
    corridors summed, super source/sink). The corridor graph has 5 zones
    and <=8 edges, so BFS augmentation is instant. Deterministic: nodes
    are visited in sorted order. Used by the engine's flood corridor caps,
    which run inside the API where networkx is not installed."""
    arcs: dict[tuple[str, str], float] = {}
    for e in edges:
        c = _cap_of(e, cap_key)
        for u, v in ((e["a"], e["b"]), (e["b"], e["a"])):
            arcs[(u, v)] = arcs.get((u, v), 0.0) + c
    for z, s in surplus.items():
        arcs[("_SRC", z)] = arcs.get(("_SRC", z), 0.0) + float(s)
    for z, c in sink_caps.items():
        arcs[(z, "_SNK")] = arcs.get((z, "_SNK"), 0.0) + float(c)

    nodes = sorted({n for uv in arcs for n in uv})
    res = dict(arcs)
    flow = 0.0
    while True:
        prev: dict[str, str | None] = {"_SRC": None}
        queue = ["_SRC"]
        while queue and "_SNK" not in prev:
            u = queue.pop(0)
            for v in nodes:
                if v not in prev and res.get((u, v), 0.0) > 1e-9:
                    prev[v] = u
                    queue.append(v)
        if "_SNK" not in prev:
            return flow
        path = []
        v = "_SNK"
        while prev[v] is not None:
            path.append((prev[v], v))
            v = prev[v]                      # type: ignore[assignment]
        aug = min(res[(u, w)] for u, w in path)
        for u, w in path:
            res[(u, w)] -= aug
            res[(w, u)] = res.get((w, u), 0.0) + aug
        flow += aug


def _max_deliverable(edges: list[dict], surplus: dict[str, float],
                     sink_caps: dict[str, float],
                     cap_key: str = "cap") -> float:
    """Maximum MW deliverable from surplus zones to the given sinks over the
    corridor graph (undirected edges at measured cut-set capacity; parallel
    corridors sum). Derived from measured capacities via max-flow."""
    import networkx as nx                    # lazy — keeps API import light
    caps: dict[tuple[str, str], float] = {}
    for e in edges:
        c = _cap_of(e, cap_key)
        for u, v in ((e["a"], e["b"]), (e["b"], e["a"])):
            caps[(u, v)] = caps.get((u, v), 0.0) + c
    G = nx.DiGraph()
    for (u, v), c in caps.items():
        G.add_edge(u, v, capacity=c)
    for z, s in surplus.items():
        G.add_edge("_SRC", z, capacity=float(s))
    for z, c in sink_caps.items():
        G.add_edge(z, "_SNK", capacity=float(c))
    if "_SRC" not in G or "_SNK" not in G:
        return 0.0
    total, _ = nx.maximum_flow(G, "_SRC", "_SNK")
    return float(total)


def _ration(total: float, weights: dict[str, float],
            caps: dict[str, float]) -> dict[str, float]:
    """Proportional water-fill: split `total` across keys proportionally to
    `weights` (the engine's pool rule), capping each at caps[k] and
    redistributing freed headroom among uncapped keys. With the current
    5-zone graph (2 deficit zones / 3 surplus zones) singleton caps + the
    joint max-flow total capture all cut constraints exactly."""
    alloc = {k: 0.0 for k in weights}
    active = {k for k, w in weights.items() if w > 0 and caps.get(k, 0.0) > 1e-9}
    remaining = float(total)
    for _ in range(len(weights) + 1):
        if remaining <= 1e-9 or not active:
            break
        wsum = sum(weights[k] for k in active)
        over = [k for k in sorted(active)
                if alloc[k] + remaining * weights[k] / wsum > caps[k] + 1e-9]
        if not over:
            for k in active:
                alloc[k] += remaining * weights[k] / wsum
            remaining = 0.0
            break
        for k in over:
            remaining -= caps[k] - alloc[k]
            alloc[k] = caps[k]
            active.discard(k)
    return alloc


def corridor_n1_adequacy(balance_df: pd.DataFrame,
                         edges: list[dict] | None = None,
                         cap_key: str = "cap",
                         tol_mw: float = 1.0) -> dict:
    """Single-corridor (N-1) contingency sweep on the zonal energy balance.

    For each corridor: remove it, compute max-flow deliverability on the
    reduced graph, ration deliverable supply with the engine's proportional
    pool rule, and compare per-zone delivered imports against the base case.

    cap_key: "cap" (in-service, the headline) | "cap_min" | "cap_max"
             (boundary-bus assignment uncertainty band) — feasibility caps
             only; the per-corridor display routing keeps the standard rule.

    Returns dict(label, capacity_basis, base, contingencies). All outputs
    derived; corridor capacities measured (PSS/E SP-2025-Normal cut-sets).
    """
    if edges is None:
        edges = load_corridors()
    surplus, deficit, base_import = _zone_positions(balance_df)
    base_pool = min(sum(surplus.values()), sum(deficit.values()))
    base_deliverable = min(_max_deliverable(edges, surplus, deficit, cap_key),
                           base_pool)
    base_flows = allocate(edges, zone_injections(balance_df))

    contingencies = []
    for k in edges:
        rem = [e for e in edges if e["id"] != k["id"]]

        # 1. Feasibility on the reduced graph (derived, max-flow)
        T = min(_max_deliverable(rem, surplus, deficit, cap_key), base_pool)

        # 2. Per-zone deliverability caps, then pool-rule rationing (derived)
        d_caps = {z: min(_max_deliverable(rem, surplus, {z: deficit[z]}, cap_key),
                         deficit[z]) for z in deficit}
        imp_alloc = _ration(T, deficit, d_caps)
        e_caps = {z: min(_max_deliverable(rem, {z: surplus[z]}, deficit, cap_key),
                         surplus[z]) for z in surplus}
        exp_alloc = _ration(T, surplus, e_caps)

        add_unserved = {z: round(base_import.get(z, 0.0) - imp_alloc.get(z, 0.0), 1) + 0.0
                        for z in deficit}                    # +0.0 clears -0.0
        add_total = round(base_deliverable - T, 1) + 0.0

        # 3. Redistribution DISPLAY on the reduced graph (existing routing
        #    rule; flag—not enforce—any corridor the rule pushes past its cap)
        inj = {z: 0.0 for z in ZONES}
        for z, v in exp_alloc.items():
            inj[z] += v
        for z, v in imp_alloc.items():
            inj[z] -= v
        display_flows, overloaded = None, []
        needed = {z for z, v in inj.items() if abs(v) > 0.1}
        if rem and _connected(rem, needed):
            display_flows = {cid: round(f, 1)
                             for cid, f in allocate(rem, inj).items()}
            overloaded = [
                dict(corridor=e["id"], flow_mw=display_flows[e["id"]],
                     capacity_mw=_cap_of(e, cap_key),
                     ratio=round(display_flows[e["id"]] / _cap_of(e, cap_key), 3))
                for e in rem
                if display_flows[e["id"]] > _cap_of(e, cap_key) + 0.5
            ]

        base_flow_k = round(base_flows[k["id"]], 1)
        contingencies.append(dict(
            corridor=k["id"], kind=k["kind"],
            capacity_mw=_cap_of(k, cap_key),
            base_flow_mw=base_flow_k,                       # derived (display rule)
            deliverable_mw=round(T, 1),                     # derived (max-flow)
            additional_unserved_mw=add_unserved,            # derived, per zone
            additional_unserved_total_mw=add_total,         # derived
            absorbed_mw=round(min(base_flow_k, base_flow_k - add_total), 1),
            not_absorbed_mw=add_total,
            classification="critical" if add_total > tol_mw else "absorbed",
            display_flows_mw=display_flows,                 # display rule only
            display_rule_overloads=overloaded,
        ))

    return dict(
        label=N1_HONEST_LABEL,
        capacity_basis={"cap": "in_service_mva (measured)",
                        "cap_min": "min_mva (measured, conservative "
                                   "boundary-assignment band)",
                        "cap_max": "max_mva (measured, optimistic "
                                   "boundary-assignment band)"}[cap_key],
        base=dict(pool_mw=round(base_pool, 1),
                  deliverable_mw=round(base_deliverable, 1),
                  network_feasible=bool(base_deliverable + 0.2 >= base_pool),
                  surplus_mw={z: round(v, 1) for z, v in surplus.items()},
                  deficit_mw={z: round(v, 1) for z, v in deficit.items()},
                  base_import_mw={z: round(v, 1) for z, v in base_import.items()}),
        contingencies=contingencies,
    )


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


if __name__ == "__main__":
    # Report runner: N-1 corridor sweep on the FY25 evening-peak baseline.
    from regional_balance import compute_regional_balance, load_regional_state

    state = load_regional_state()
    bal = compute_regional_balance(state, "peak")

    for basis in ("cap", "cap_min"):
        res = corridor_n1_adequacy(bal, cap_key=basis)
        b = res["base"]
        print(f"\n{'═' * 78}")
        print(f"N-1 CORRIDOR SWEEP — peak scenario | capacity basis: "
              f"{res['capacity_basis']}")
        print("═" * 78)
        print(f"  Base: pool {b['pool_mw']:,.0f} MW moved | network-feasible: "
              f"{b['network_feasible']} | deliverable {b['deliverable_mw']:,.0f} MW")
        print(f"  Surplus {b['surplus_mw']}")
        print(f"  Deficit {b['deficit_mw']}")
        hdr = (f"  {'Corridor removed':<24} {'cap':>7} {'base':>7} "
               f"{'deliv':>7} {'ΔPunjab':>8} {'ΔSindh':>7} {'Δtotal':>7}  class")
        print(hdr)
        print("  " + "-" * (len(hdr) - 2))
        for c in res["contingencies"]:
            au = c["additional_unserved_mw"]
            print(f"  {c['corridor']:<24} {c['capacity_mw']:>7,.0f} "
                  f"{c['base_flow_mw']:>7,.0f} {c['deliverable_mw']:>7,.0f} "
                  f"{au.get('Punjab', 0):>+8,.1f} {au.get('Sindh', 0):>+7,.1f} "
                  f"{c['additional_unserved_total_mw']:>+7,.1f}  "
                  f"{c['classification'].upper()}")
            for o in c["display_rule_overloads"]:
                print(f"      display-rule overload: {o['corridor']} "
                      f"{o['flow_mw']:,.0f}/{o['capacity_mw']:,.0f} MW "
                      f"({o['ratio']:.0%}) — display heuristic, not adequacy")
        print(f"\n  {N1_HONEST_LABEL}")
