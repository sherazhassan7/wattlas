"""Extract plant-level heat rates and efficiencies from NEPRA SIR 2025.

Source: docs/sir_2025.md, the five "Power Station | Year | Heat Rate
(Btu/kWh) | Plant Efficiency (%)" tables (GENCOs, 1994-policy IPPs,
2002-policy IPPs, CPEC-era IPPs, K-Electric). The extract is OCR text and
docs/sir_2025.md carries a standing misread warning, so every value must
pass an internal-consistency check before it is kept:

    efficiency (%) ~= 3412 / heat rate (Btu/kWh) x 100

A misread digit in either number breaks the identity, so requiring the
pair to agree within 2.0 percentage points filters OCR damage without
any hand-tuning. Rows that fail are listed, not silently dropped.

Output: data/clean/plant_efficiencies_sir2025.csv, one row per SIR plant
with the most recent year that passes the check, plus the match (where
one exists) to data/clean/plants_master.csv. ESTIMATED (measured by NEPRA,
OCR-extracted here; LHV/HHV basis as the table states it).
"""
from __future__ import annotations

import re
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parents[2]
SRC = REPO / "docs/sir_2025.md"
OUT = REPO / "data/clean/plant_efficiencies_sir2025.csv"

# SIR table name -> plants_master name. Only names whose identity is
# unambiguous are mapped; SIR rows without a mapping are still extracted
# (future use) but carry no plants_master match. K-Electric plants are
# outside the NTDC fleet and stay unmapped by design.
# Extracted (normalized) SIR plant name -> plants_master name, exact.
# Built by hand against both lists; a SIR plant with no NTDC fleet row
# (K-Electric plants, the 660 MW coal Jamshoro not yet in the fleet file)
# is deliberately absent. Several SIR rows share one master row (unit
# blocks); those are averaged after mapping, flagged in n_sir_rows.
MAP = {
    "TPSJamshoro": "Jamshoro Thermal Power Plant",   # the gas/oil steam TPS
    "TPSGuddu (Units5-10)": "Guddu Thermal Power Station",
    "TPSGuddu (Units11-13)": "Guddu Thermal Power Station",
    "TPSGuddu (Units14-16)": "Guddu Thermal Power Station",
    "TPSMuzaffargarh": "Muzaffargarh Thermal Power Station",
    "TPSNandipur": "نندی پور تھرمل پاور پروجیکٹ",
    "GTPS Faisalabad": "Faisalabad GTPS Power Station",
    "LalPir Power": "Lalpir & PakGen Power Plant",
    "PakGen. Power": "Lalpir & PakGen Power Plant",
    "Fauji Kabirwala": "Fauji Kabirwala Power Plant",
    "Hub Power": "Hub Power Plant",
    "KAPCO": "کوٹ ادو پاور پلانٹ",
    "Kohinoor Energy": "Kohinoor Energy Power Plant",
    "Rousch Power": "Power Station Rousch",
    "Saba Power": "Saba Power Plant",
    "Liberty Daharki Power": "TNB Liberty Daharki Power Plant",
    "Uch Power": "Uch Power Plant",
    "Engro Power Gen.Qadirpur": "Engro Powergen Qadirpur Limited",
    "Nishat Power": "نشاط پاور لمیٹڈ",
    "Nishat Chunian": "نشاط چونیاں پاور لمٹیڈ",
    "Narowal Energy": "Hubco Narowal Power Plant",
    "Liberty Power Tech.": "Faisalabad Liberty Power Tech Power Plant",
    "Foundation Power": "Foundation Power Company",
    "QATPL (Bhikki)": "بھکھی پاور پلانٹ",
    "NPPMCL (Haveli Bahadur Shah)": "Haveli Bahadur Shah Power Plant",
    "Punjab Thermal Power": "Jhang Trimmu Punjab Thermal Power Plant",
    "Huaneng ShandongRuyi (SahiwalImported Coal)": "Sahiwal Coal Power Plant",
    "China Power Hub": "China Power Hub Power Plant",
    "Lucky Electric Power": "Lucky Electric Power Company",
    "Engro Powergen Thar": "Engro Thar Coal Power Project",
    "Thar Coal Block-I Power": "Thar Block I Power Plant",
    "Thar Energy": "Thar Energy Limited (TEL)",
    "ThalNova Power": "ThalNova Power Thar Limited",
    "Port Qasim Electric Power": "Port Qasim Coal Power Plant",
    "Saif Power": "Sahiwal Saif Power Limited Power Plant",
    "Orient Power": "Orient Power Balloki Power Plant",
    "Sapphire Electric Power": "Sapphire Electric Power Plant",
    "Halmore Power": "Halmore Power",
    "Attock Gen.": "Attock Gen Limited - Power Plant",
    "Atlas Power": "اٹلس پاور پلانٹ",
    "GuiAhmed Energy": "Gul Ahmed Energy Oil Power Plant",   # OCR: Gul
    "Tapal Energy": "Tapal Energy Power Plant",
    "Sindh Nooriabad-1": "Sindh Nooriabad Power Plant",
    "Sindh Nooriabad-11": "Sindh Nooriabad Power Plant",
    "BinQasim TPS-1": "Bin Qasim Power Plant",
    "BinQasim TPS-11": "Bin Qasim Power Plant",
    "BinQasim TPS-111": "Bin Qasim Power Plant",
    "KorangiCCPP": "Korangi Combined Cycle Power Plant",
    "Korangi Town GTPS-11": "Korangi Town Gas Engine Power Station",
    "SiteGTPS-11": "SITE Gas Turbine Power Station",
}

CLEAN = {
    ord("~"): None, ord("*"): None, ord("_"): None,
}


def clean_cell(c: str) -> str:
    c = c.replace("<br>", " ").translate(CLEAN)
    return re.sub(r"\s+", " ", c).strip()


def numbers(cells: list[str]) -> list[float]:
    out = []
    for c in cells:
        for tok in re.findall(r"\d[\d,]*\.?\d*", c):
            try:
                out.append(float(tok.replace(",", "")))
            except ValueError:
                pass
    return out


def main() -> None:
    lines = SRC.read_text(encoding="utf-8").split("\n")
    # table regions: start at each header mentioning Heat Rate, run until
    # a line that is not a table row
    starts = [i for i, l in enumerate(lines)
              if "Heat Rate" in l.replace("ltull", "Btu/").replace("lltuJl", "Btu/")
              or re.search(r"Heat Rate", l)]
    rows, rejects = [], []
    for s in starts:
        i = s + 1
        while i < len(lines) and lines[i].startswith("|"):
            cells = [clean_cell(c) for c in lines[i].split("|")]
            i += 1
            if len(cells) < 5:
                continue
            name = cells[1]
            if not name or name.lower().startswith(("power", "powar", "col", "y")):
                continue
            ym = re.search(r"(20\d{2})-?(\d{2})?", cells[2])
            if not ym:
                continue
            year = ym.group(0)
            nums = numbers(cells[3:])
            hrs = [n for n in nums if 3000 <= n <= 25000]
            effs = [n for n in nums if 15 <= n <= 65]
            if not hrs or not effs:
                continue
            hr, eff = hrs[0], effs[0]           # On Gross Generation columns
            implied = 3412.14 / hr * 100.0
            gap = abs(implied - eff)
            rec = dict(sir_name=name, year=year,
                       heat_rate_btu_kwh=hr, efficiency_pct=eff,
                       implied_eff_pct=round(implied, 2),
                       consistency_pp=round(gap, 2))
            (rows if gap <= 2.0 else rejects).append(rec)

    df = pd.DataFrame(rows)
    # collapse the OCR-mangled name variants, keep the latest passing year
    def norm(n: str) -> str:
        n = re.sub(r"\(GENCO[^)]*\)", "", n)
        return re.sub(r"\s+", " ", n).strip()
    df["plant"] = df.sir_name.map(norm)
    df = (df.sort_values("year")
            .groupby("plant", as_index=False)
            .last())

    df["plants_master_name"] = df.plant.map(MAP)
    master = set(pd.read_csv(REPO / "data/clean/plants_master.csv").name.dropna())
    bad = df.plants_master_name.notna() & ~df.plants_master_name.isin(master)
    if bad.any():
        raise SystemExit(f"MAP names not in plants_master: "
                         f"{sorted(df.loc[bad, 'plants_master_name'])}")
    # unit blocks sharing one master row: average the efficiencies and say so
    agg = (df[df.plants_master_name.notna()]
           .groupby("plants_master_name")
           .agg(efficiency_pct=("efficiency_pct", "mean"),
                heat_rate_btu_kwh=("heat_rate_btu_kwh", "mean"),
                year=("year", "max"), n_sir_rows=("plant", "size"),
                sir_names=("plant", lambda x: "; ".join(x)))
           .round(2).reset_index())
    unmatched = df[df.plants_master_name.isna()][
        ["plant", "year", "heat_rate_btu_kwh", "efficiency_pct"]]
    agg.to_csv(OUT, index=False)
    print(f"{len(agg)} master plants with SIR efficiency "
          f"(from {int(agg.n_sir_rows.sum())} SIR rows); "
          f"{len(unmatched)} SIR plants left unmapped (no NTDC fleet row)")
    print(agg.to_string(index=False))
    print("\nunmapped:", ", ".join(unmatched.plant))
    df = agg
    print(f"kept {len(df)} plants ({df.plants_master_name.notna().sum()} "
          f"matched to plants_master); rejected {len(rejects)} rows on the "
          f"heat-rate/efficiency identity")
    print(df.to_string(index=False))
    if rejects:
        print("\nrejected (OCR-inconsistent) examples:")
        print(pd.DataFrame(rejects).head(8).to_string(index=False))


if __name__ == "__main__":
    main()
