"""CO2 emissions for the Wattlas engine: per-plant factors and dispatch.

EMISSION FACTORS (tCO2 per MWh of electricity sent out)
    factor = fuel_CO2 [tCO2/TJ] x 0.0036 [TJ/MWh] / plant efficiency

  - Fuel CO2 contents are the IPCC 2006 Guidelines defaults (Vol. 2,
    Table 2.2): lignite 101.0, other bituminous coal 94.6, natural gas
    56.1, residual fuel oil 77.4, gas/diesel oil 74.1 tCO2/TJ. ESTIMATED
    (international defaults; Thar lignite and imported bituminous match
    the IPCC fuel classes).
  - Plant efficiency: NEPRA State of Industry Report 2025 plant-level
    value where one survived the OCR consistency check
    (data/clean/plant_efficiencies_sir2025.csv, 43 plants - measured by
    NEPRA, OCR-extracted, each row's heat rate and efficiency agree to
    2 pp). Otherwise the per-tier default below, labelled estimated.
  - Hydro, nuclear, wind, solar and batteries emit nothing at the point
    of generation: factor 0. Bagasse/biomass is biogenic CO2, which the
    IPCC reports outside the energy-sector total (a memo item), so its
    factor is 0 here too, stated rather than hidden.
  - Dual-fuel plants (KAPCO, Jamshoro TPS) burn an RFO/gas mix; their
    factor uses the mean of the two fuel carbon contents at the plant's
    efficiency. ESTIMATED: the true split varies month to month.

RUNNING ORDER (merit dispatch for hours where supply exceeds demand)
    must-run first: hydro, nuclear, wind, solar, bagasse
    then fossil tiers, cheapest fuel first:
      1 local (Thar/Lakhra) coal  2 imported coal  3 domestic gas
      4 RLNG  5 furnace oil  6 diesel
    within a tier, the most efficient plant runs first. The marginal
    plant is part-loaded; everything below it stays off. When demand
    meets or exceeds everything available (the evening peak with a
    shortfall), every available plant runs - the dispatch and the
    all-on case are the same rule.

    Domestic gas was not in the ordering supplied for this layer; it is
    slotted before RLNG because its regulated wellhead price sits below
    imported LNG. Flagged as an assumption.

Scope: generation-side CO2 only. No T&D losses, no upstream methane, no
start-up fuel, no part-load efficiency penalty.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from regional_balance import row_availability

ROOT = Path(__file__).resolve().parent.parent
SIR_EFF_CSV = ROOT / "data/clean/plant_efficiencies_sir2025.csv"

# IPCC 2006 Vol.2 Table 2.2 defaults, tCO2/TJ (net calorific basis)
FUEL_CO2_TJ = {
    "coal_local": 101.0,     # lignite (Thar, Lakhra)
    "coal_imported": 94.6,   # other bituminous coal
    "gas_domestic": 56.1,    # natural gas
    "rlng": 56.1,            # natural gas (imported as LNG)
    "rfo": 77.4,             # residual fuel oil
    "diesel": 74.1,          # gas/diesel oil
    "mixed_oil_gas": (77.4 + 56.1) / 2,
}

# Tier default efficiencies where no SIR plant value exists. ESTIMATED:
# representative of the Pakistani fleet (SIR 2025 ranges per class).
DEFAULT_EFF = {
    "coal_local": 0.32,      # old lignite units (Lakhra class)
    "coal_imported": 0.39,   # supercritical imports run 38.6-40.7 in SIR
    "gas_domestic": 0.42,    # mix of CCGT and open cycle
    "rlng": 0.55,            # modern CCGT fleet runs 50-63 in SIR
    "rfo": 0.40,             # RFO engines/steam run 32-46 in SIR
    "diesel": 0.41,          # SIR: Tapal 41.1
    "mixed_oil_gas": 0.42,
}

MERIT = ["coal_local", "coal_imported", "gas_domestic", "rlng",
         "rfo", "diesel", "mixed_oil_gas"]
MUST_RUN = {"hydro", "nuclear", "wind", "solar", "biomass",
            "biomass;coal", "battery"}

# Local-lignite plants, by plants_master name. Everything else with
# fuel=coal burns imported bituminous.
LOCAL_COAL = {
    "Lakhra Coal Power Plant", "Khushab Coal-Fired Thermal Power Plant",
    "Engro Thar Coal Power Project", "Thar Block I Power Plant",
    "Thar Energy Limited (TEL)", "ThalNova Power Thar Limited",
    "Lucky Electric Power Company",
}
# Gas plants on dedicated domestic fields; the remaining gas plants are
# treated as RLNG burners. ESTIMATED split: several swing with supply.
DOMESTIC_GAS = {
    "Uch Power Plant", "TNB Liberty Daharki Power Plant",
    "Engro Powergen Qadirpur Limited", "Foundation Power Company",
    "Fauji Kabirwala Power Plant", "Habibullah Coastal Power Plant",
    "Guddu Thermal Power Station", "Sindh Nooriabad Power Plant",
    "SITE Gas Turbine Power Station", "Korangi Town Gas Engine Power Station",
    "Korangi Combined Cycle Power Plant", "Kotri CCGT Power Station",
    "Bin Qasim Power Plant", "AquaGen (Karsaz Powerplant)",
}


def fuel_tier(row) -> str | None:
    """The merit/EF tier for one plant row; None for must-run."""
    f = str(row.fuel).lower().strip()
    if f in MUST_RUN:
        return None
    name = str(getattr(row, "name", "") or "")
    if f == "coal":
        return "coal_local" if name in LOCAL_COAL else "coal_imported"
    if f == "gas":
        return "gas_domestic" if name in DOMESTIC_GAS else "rlng"
    if f in ("oil",):
        return "rfo"
    if f == "diesel":
        return "diesel"
    if f in ("oil;gas", "gas;oil"):
        return "mixed_oil_gas"
    return "rfo"  # unknown thermal: priced like oil, flagged by caller


def _sir_efficiencies() -> dict[str, float]:
    if not SIR_EFF_CSV.exists():
        return {}
    d = pd.read_csv(SIR_EFF_CSV)
    return dict(zip(d.plants_master_name, d.efficiency_pct / 100.0))


def annotate_emissions(plants: pd.DataFrame) -> pd.DataFrame:
    """Add ef_tco2_per_mwh, ef_tier, ef_eff, ef_basis columns."""
    sir = _sir_efficiencies()
    out = plants.copy()
    tiers, effs, factors, basis = [], [], [], []
    for r in out.itertuples():
        tier = fuel_tier(r)
        if tier is None:
            tiers.append(None); effs.append(None); factors.append(0.0)
            f = str(r.fuel).lower()
            basis.append("biogenic CO2, outside the fossil total (IPCC)"
                         if "biomass" in f else "no combustion")
            continue
        name = str(getattr(r, "name", "") or "")
        eff = sir.get(name)
        if eff is not None and np.isfinite(eff):
            basis.append("SIR 2025 plant heat rate (NEPRA, OCR-checked)")
        else:
            eff = DEFAULT_EFF[tier]
            basis.append(f"tier default ({tier}, estimated)")
        tiers.append(tier); effs.append(round(float(eff), 4))
        factors.append(round(FUEL_CO2_TJ[tier] * 0.0036 / eff, 4))
    out["ef_tier"] = tiers
    out["ef_eff"] = effs
    out["ef_tco2_per_mwh"] = factors
    out["ef_basis"] = basis
    return out


def dispatch_emissions(plants: pd.DataFrame, demand_mw: float,
                       scenario: str) -> dict:
    """Run the merit order at one scenario hour; return tCO2/h and detail.

    Must-run plants generate at availability. Fossil tiers fill the rest
    in MERIT order, best efficiency first within a tier; the marginal
    plant is part-loaded. demand >= total available means everything
    runs (the shortfall case).
    """
    d = annotate_emissions(plants[plants.capacity_mw.notna()])
    d["avail_mw"] = [float(r.capacity_mw) * row_availability(r, scenario)
                     for r in d.itertuples()]
    must = d[d.ef_tier.isna()]
    fossil = d[d.ef_tier.notna()].copy()
    must_mw = float(must.avail_mw.sum())
    residual = max(0.0, float(demand_mw) - must_mw)

    order = {t: i for i, t in enumerate(MERIT)}
    fossil["_rank"] = fossil.ef_tier.map(order)
    fossil = fossil.sort_values(["_rank", "ef_eff"],
                                ascending=[True, False])
    run = np.minimum(fossil.avail_mw.to_numpy(),
                     np.maximum(0.0, residual - np.concatenate(
                         ([0.0], fossil.avail_mw.cumsum().to_numpy()[:-1]))))
    fossil["dispatch_mw"] = run
    tonnes = float((fossil.dispatch_mw * fossil.ef_tco2_per_mwh).sum())
    by_tier = (fossil.groupby("ef_tier")
               .agg(avail_mw=("avail_mw", "sum"),
                    dispatch_mw=("dispatch_mw", "sum"))
               .round(1).to_dict("index"))
    served = must_mw + float(fossil.dispatch_mw.sum())
    return dict(
        tonnes_co2_per_h=round(tonnes, 1),
        demand_mw=round(float(demand_mw), 1),
        must_run_mw=round(must_mw, 1),
        fossil_dispatched_mw=round(float(fossil.dispatch_mw.sum()), 1),
        shortfall_mw=round(max(0.0, float(demand_mw) - served -
                               max(0.0, must_mw - float(demand_mw))), 1),
        all_plants_running=bool(residual >=
                                float(fossil.avail_mw.sum()) - 0.01),
        intensity_t_per_mwh=round(tonnes / served, 4) if served else None,
        by_tier=by_tier,
        label=("DERIVED: merit-order dispatch over availability-derated "
               "capacity. Factors: IPCC 2006 fuel defaults at SIR-2025 "
               "plant efficiencies where available, tier defaults "
               "otherwise. Generation-side CO2 only; biogenic bagasse "
               "counted zero."),
    )
