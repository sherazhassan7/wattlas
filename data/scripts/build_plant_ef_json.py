"""Static per-plant emission factors for the Explore info panel.

web/public/data/plant_emission_factors.json: {plant name: {ef, tier,
basis}}. Derived in src/emissions.py (IPCC 2006 factors at SIR-2025
plant efficiencies where available); the panel works offline from this
file, the same way the rest of the map does.
"""
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "src"))
import pandas as pd
from emissions import annotate_emissions

df = annotate_emissions(pd.read_csv(REPO / "data/clean/plants_master.csv"))
out = {}
for r in df.itertuples():
    if not isinstance(r.name, str) or not r.name:
        continue
    out[r.name] = dict(
        ef=r.ef_tco2_per_mwh,
        tier=r.ef_tier if isinstance(r.ef_tier, str) else None,
        basis=r.ef_basis,
    )
path = REPO / "web/public/data/plant_emission_factors.json"
path.write_text(json.dumps(out, ensure_ascii=False, indent=0))
print(f"{len(out)} plants -> {path.relative_to(REPO)}")
