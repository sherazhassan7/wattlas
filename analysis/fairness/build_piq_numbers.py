"""Fairness numbers for the load-shedding essay - from an actual run.

Runs ONE scenario against the live engine API (a June peak day with a
+3 degC heatwave today, the existing HEATWAVE action at the "peak"
scenario), reads the response's load-shedding block and the published
DISCO loss file, and writes analysis/fairness/piq_numbers.md. Nothing in
the output is hand-computed: every number is copied from the API response
or from data/clean/disco_losses_fy25.json (itself built by
data/scripts/build_disco_losses.py from NEPRA SIR 2025).

Usage (backend running on :8000):
    venv/bin/python analysis/fairness/build_piq_numbers.py
"""
from __future__ import annotations

import json
import urllib.request
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
API = "http://localhost:8000/scenario"
REQUEST = {
    "actions": [{"type": "HEATWAVE", "delta_c": 3, "year": "today"}],
    "scenario": "peak",
    "temperature_c": None,
}


def main() -> None:
    req = urllib.request.Request(
        API, data=json.dumps(REQUEST).encode(),
        headers={"Content-Type": "application/json"})
    r = json.load(urllib.request.urlopen(req))
    ls = r["load_shedding"]
    if not ls:
        raise SystemExit("run produced no load-shedding block - no shortfall?")
    losses = json.loads(
        (REPO / "data/clean/disco_losses_fy25.json").read_text())
    by_disco = {d["disco"]: d for d in losses["discos"]}
    eq = {d["disco"]: d for d in ls["modes"]["equal"]["discos"]}
    lb = {d["disco"]: d for d in ls["modes"]["loss_based"]["discos"]}

    order = sorted(lb, key=lambda k: -lb[k]["hours_per_day"])
    most, fewest = order[0], order[-1]

    uB = sum(max(0.0, -p["delivered_balance_mw"])
             for p in r["provinces_before"] if p["province"] != "SYSTEM")
    uA = sum(max(0.0, -p["delivered_balance_mw"])
             for p in r["provinces_after"] if p["province"] != "SYSTEM")

    lines = [
        "# Who sits in the dark: load-shedding fairness numbers",
        "",
        f"Generated {date.today().isoformat()} by "
        "`analysis/fairness/build_piq_numbers.py` from one live engine "
        "run. Every number below is copied from that run's API response "
        "or from `data/clean/disco_losses_fy25.json` (NEPRA SIR 2025 "
        "transcription); nothing is computed by hand.",
        "",
        "## The run",
        "",
        f"A June peak day (the measured FY25 evening-peak scenario, "
        f"{r['effective_demand_mw']:,.0f} MW) with a +3°C heatwave "
        f"today (the engine's HEATWAVE action). Shortfall at the 11pm "
        f"peak: {uB:,.0f} MW before the heatwave, {uA:,.0f} MW with it. "
        "The hourly simulation spreads the scenario's solved capability "
        "across the measured peak-day shape; hours per day = the average "
        "hours a customer in that DISCO goes without power.",
        "",
        "## DISCO by DISCO",
        "",
        "| DISCO | T&D loss % (FY25) | Recovery % (FY24) | AT&C % | "
        "Hours/day, equal | Hours/day, loss-based |",
        "|---|---|---|---|---|---|",
    ]
    listed = order + [d for d in sorted(eq) if d not in order]
    for k in listed:
        d = by_disco[k]
        rec = (f"{d['recovery_pct_fy2024']:.2f}"
               if d["recovery_pct_fy2024"] is not None else "n/a*")
        lines.append(
            f"| {k} | {d['actual_pct']:.2f} | {rec} | "
            f"{eq[k]['atc_pct']:.2f} | {eq[k]['hours_per_day']:.2f} | "
            f"{lb[k]['hours_per_day']:.2f} |")
    lines += [
        "",
        "\\* HAZECO has no separate NEPRA determination; PESCO's loss "
        "rates are applied (estimated).",
        "",
        "## The extremes under loss-based sharing",
        "",
        f"- Most hours: **{most}** - {lb[most]['hours_per_day']:.2f} "
        f"hours/day (AT&C {lb[most]['atc_pct']:.2f}%, "
        f"{lb[most]['unserved_mwh']:,.0f} MWh/day unserved).",
        f"- Fewest hours: **{fewest}** - "
        f"{lb[fewest]['hours_per_day']:.2f} hours/day (AT&C "
        f"{lb[fewest]['atc_pct']:.2f}%, "
        f"{lb[fewest]['unserved_mwh']:,.0f} MWh/day unserved)."
        + (" Every DISCO not listed in the loss-based rows sheds 0.00 "
           "hours under that rule."
           if len(order) < len(listed) else ""),
        "",
        "## Money",
        "",
        f"- Loss-based sharing avoids supplying Rs "
        f"{ls['modes']['loss_based']['unpaid_avoided_rs_mn_day']:,.1f} "
        "million per day of electricity that would never be paid for; "
        f"equal hours avoids Rs "
        f"{ls['modes']['equal']['unpaid_avoided_rs_mn_day']:,.1f} million.",
        f"- Difference: **Rs "
        f"{ls['rs_saved_loss_based_vs_equal_mn_day']:,.1f} million per "
        "day** saved by loss-based sharing versus equal hours "
        "(estimated: unserved energy times each DISCO's AT&C share times "
        f"the NEPRA average sale rate of Rs "
        f"{ls['sale_rate']['rs_per_kwh']}/kWh - "
        f"{ls['sale_rate']['basis']}).",
        "",
        "## Definitions and provenance",
        "",
        f"- {losses['atc_label']}",
        f"- System average AT&C: {ls['atc_avg_pct']:.2f}% "
        f"({losses['atc_avg_label']}).",
        "- Loss-based sharing: each hour's shortfall goes to DISCOs in "
        "proportion to their AT&C losses above the system average, "
        "capped at demand, spilling to the rest only when the high-loss "
        "group is fully shed.",
        f"- {ls['improvement_note']}",
        "",
        "## Reproduce it",
        "",
        "```",
        "POST /scenario " + json.dumps(REQUEST, separators=(", ", ": ")),
        "```",
        "against the Wattlas engine API (api/main.py) at the commit this "
        "file was generated on, then read the `load_shedding` block of "
        "the response.",
        "",
    ]
    out = REPO / "analysis/fairness/piq_numbers.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines))
    print("wrote", out.relative_to(REPO))
    print(f"  most {most} {lb[most]['hours_per_day']:.2f} h | fewest "
          f"{fewest} {lb[fewest]['hours_per_day']:.2f} h | saved "
          f"Rs {ls['rs_saved_loss_based_vs_equal_mn_day']:,.1f} mn/day")


if __name__ == "__main__":
    main()
