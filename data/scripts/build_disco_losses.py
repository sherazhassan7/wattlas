"""DISCO-wise T&D losses and theft proxy, FY2024-25.

SOURCE (transcribed): NEPRA State of Industry Report 2025, "Performance of
the Distribution & Supply Sector", pp. 75-77 (docs/sir_2025.md extraction;
the Pakistan Electricity Review 2026 p.31 reprints the same table from the
same source). Three series per DISCO:
  actual_pct    - actual T&D losses, FY2024-25 (measured, NEPRA)
  allowed_pct   - NEPRA's allowed (target) loss level, FY2024-25
  impact_rs_mn  - NEPRA's financial impact of units lost beyond target,
                  Rs million, FY2024-25 (negative = performed under target)
Recovery ratios: the FY2023-24 column of the same table - the NEPRA SIR
2024 figures (sec 5.5), as requested - plus FY2024-25 for context.

AT&C LOSSES (the basis of loss-based load-shedding):
  AT&C = 1 - (1 - T&D loss) x recovery ratio
  computed here from FY2024-25 T&D losses x FY2023-24 recovery ratios -
  a MIXED-YEAR figure, labelled: the latest published value of each series.

AVERAGE SALE RATE: Rs 42.59/kWh, DERIVED from the SIR 2025 billing tables
(amount billed / units billed, FY2024-25): XWDISCOs 96,218.10 GWh /
Rs 3,955,989.01 M + KE 15,248.59 GWh / Rs 791,116.48 M. The ten DISCO
rows sum to the table's own totals exactly, so the transcription checks.

PROXY LABEL: "actual minus allowed" is used as the theft-and-admin-loss
proxy. ESTIMATED - allowed losses are a regulatory target, not a physics
floor, so the gap mixes theft, billing failure and under-investment; it is
the best regulator-published split available.

HAZECO has no separate NEPRA determination (carved out of PESCO): it
carries PESCO's loss RATES for display and load-shedding weighting,
labelled estimated, carries no rupee figure, and is excluded from the
cut-losses scenario so nothing is counted twice.

peak_demand_mw joins each DISCO's share of the measured FY25 23:00 peak
from web/public/data/disco_balance.json (derived there; basis-aligned to
the 29,201 MW NPCC peak).

Outputs (both committed):
  data/clean/disco_losses_fy25.json   - engine input (CUT_LOSSES action)
  web/public/data/disco_losses.json   - map layer + allocation weighting
"""
from __future__ import annotations

import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]

# DISCO: (actual_pct, allowed_pct, impact_rs_mn FY25,
#         recovery_pct FY2023-24, recovery_pct FY2024-25)
SIR_2025_TABLE = {
    "PESCO": (37.15, 19.26,  87_483, 91.91,  91.48),
    "TESCO": ( 8.30,  8.89,    -479, 105.66, 91.89),
    "IESCO": ( 8.61,  7.31,   4_778, 97.03, 100.97),
    "GEPCO": (10.60,  8.90,   5_499, 96.21, 101.49),
    "LESCO": (13.70,  9.46,  35_169, 96.11, 101.30),
    "FESCO": ( 9.02,  8.38,   2_965, 97.61, 101.02),
    "MEPCO": (13.81, 11.34,  14_005, 97.20, 101.71),
    "HESCO": (27.89, 17.55,  27_144, 76.40,  74.76),
    "SEPCO": (39.18, 16.31,  36_037, 65.41,  74.21),
    "QESCO": (38.44, 13.81,  52_409, 31.79,  38.68),
    "KE":    (14.74, 14.58,   1_050, 91.54,  90.56),
}
SECTOR_TOTAL = {"actual_pct": 17.55, "allowed_pct": 11.43,
                "impact_rs_mn": 265_010}

# Derived from the SIR 2025 billing tables (see module docstring).
SALE_RATE = dict(
    rs_per_kwh=round((3_955_989.01 + 791_116.48)
                     / (96_218.10 + 15_248.59), 2),
    basis=("derived estimate: NEPRA SIR 2025 billing tables, FY2024-25 "
           "amount billed over units billed, XWDISCOs + KE"),
)


def main() -> None:
    bal = json.load(open(REPO / "web/public/data/disco_balance.json"))
    peak = {d["disco"]: (d["demand_2300_mw"], d["zone"]) for d in bal["discos"]}

    discos = []
    for name, (mw, zone) in sorted(peak.items()):
        proxy = name == "HAZECO"
        src = SIR_2025_TABLE.get("PESCO" if proxy else name)
        actual, allowed, rs_mn, rec24, rec25 = src
        excess = round(actual - allowed, 2)
        # AT&C = 1 - (1 - T&D) x recovery: wire losses plus unpaid bills.
        # FY2024-25 T&D x FY2023-24 recovery (latest of each series).
        atc = round((1 - (1 - actual / 100) * rec24 / 100) * 100, 2)
        discos.append(dict(
            disco=name, zone=zone,
            peak_demand_mw=round(mw, 1),
            actual_pct=actual, allowed_pct=allowed,
            excess_pts=excess,
            atc_pct=atc,
            impact_rs_bn=None if proxy else round(rs_mn / 1000, 1),
            recovery_pct_fy2024=rec24 if not proxy else None,
            recovery_pct_fy2025=rec25 if not proxy else None,
            loss_basis=("estimated: PESCO's FY2024-25 rates applied - "
                        "HAZECO has no separate NEPRA determination"
                        if proxy else
                        "measured: NEPRA SIR 2025 (FY2024-25)"),
            in_scenario=(not proxy) and excess > 0,
        ))

    dem_tot = sum(d["peak_demand_mw"] for d in discos)
    atc_avg = round(sum(d["peak_demand_mw"] * d["atc_pct"]
                        for d in discos) / dem_tot, 2)

    out = dict(
        label=("DISCO-wise T&D losses FY2024-25, actual vs NEPRA allowed, "
               "with NEPRA's rupee valuation of units lost beyond target. "
               "Source: NEPRA SIR 2025 pp.75-77 (the Pakistan Electricity "
               "Review 2026 p.31 reprints the same table). 'Actual minus "
               "allowed' is the theft-and-admin-loss proxy - ESTIMATED: "
               "the gap mixes theft, billing failure and under-investment. "
               "Recovery ratios: FY2023-24 (NEPRA SIR 2024 figures) and "
               "FY2024-25. peak_demand_mw: the DISCO's share of the "
               "measured FY25 23:00 peak (derived, disco_balance.json)."),
        scenario_rule=("Cut losses to NEPRA target: the excess share of "
                       "the DISCO's peak demand is freed; HALF becomes "
                       "paid demand (still drawn) and HALF disappears "
                       "(people use less once they pay), so peak demand "
                       "falls by half the excess. ESTIMATED split. Yearly "
                       "saving = NEPRA's financial impact of units lost "
                       "beyond target."),
        atc_label=("AT&C = 1 - (1 - T&D loss) x recovery ratio: wire "
                   "losses plus unpaid bills, the basis of loss-based "
                   "load-shedding. MIXED YEARS, labelled: FY2024-25 T&D "
                   "losses x FY2023-24 recovery ratios (NEPRA SIR 2024 "
                   "figures, the latest published)."),
        atc_avg_pct=atc_avg,
        atc_avg_label=("demand-weighted system average AT&C, weighted by "
                       "each DISCO's share of the FY25 23:00 peak "
                       "(derived)"),
        sale_rate=SALE_RATE,
        sector_total=SECTOR_TOTAL,
        discos=discos,
    )
    for path in (REPO / "data/clean/disco_losses_fy25.json",
                 REPO / "web/public/data/disco_losses.json"):
        path.write_text(json.dumps(out, indent=1))
        print("wrote", path.relative_to(REPO))
    print(f"  system avg AT&C {atc_avg:.2f}% | sale rate "
          f"Rs {SALE_RATE['rs_per_kwh']}/kWh")
    for d in discos:
        cut = d["peak_demand_mw"] * max(0, d["excess_pts"]) / 100 * 0.5
        print(f"  {d['disco']:<7} T&D {d['actual_pct']:>6.2f}% vs "
              f"{d['allowed_pct']:>6.2f}% | AT&C {d['atc_pct']:>6.2f}% | "
              f"peak cut at target {cut:>6.1f} MW | "
              f"Rs {d['impact_rs_bn'] or 0:>5.1f} bn"
              f"{'' if d['in_scenario'] else '  (not in scenario)'}")


if __name__ == "__main__":
    main()
