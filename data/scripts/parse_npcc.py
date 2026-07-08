"""
Parse NPCC hourly demand data (Copy of NPCC Hourly Data.xlsx) into a tidy CSV.

Output: data/clean/npcc_hourly.csv

Columns produced:
  datetime              - ISO timestamp, hour-beginning (local Pakistan time, no tz stored)
  fiscal_year           - e.g. "2015-16"
  computed_demand_mw    - Computed Demand = Load Recorded + all load management (true demand)
  load_recorded_mw      - Actual load supplied (= demand minus load shedding), null FY2023-25
  npcc_lm_mw            - NPCC-ordered load management / load shedding (MW)
  reg_lm_mw             - Regional/DISCO-level load shedding (MW)
  wapda_hydel_mw        - WAPDA hydroelectric dispatch (MW), FY2020-21+
  ipps_hydel_mw         - IPPs hydroelectric dispatch (MW), FY2020-21+
  total_hydel_mw        - Total hydro dispatch (MW), FY2020-21+
  gencos_mw             - GENCOs fossil dispatch (MW), FY2020-21+
  ipps_fossil_mw        - IPPs fossil fuel dispatch (MW), FY2020-21+
  baggasse_mw           - Bagasse/biomass dispatch (MW), FY2020-21+
  nuclear_mw            - Nuclear dispatch (MW), FY2020-21+
  solar_mw              - Solar dispatch (MW), FY2020-21+
  wind_mw               - Wind dispatch (MW), FY2020-21+
  total_gen_mw          - Total generation dispatched (MW), FY2020-21+
  data_flag             - Empty or "outage_jan2021" for the 12 affected hours

Source: NPCC Hourly Data, provided by Tauseef Ur Rehman, Deputy Director Planning, ISMO.
        Used with permission (Jul 2026).
"""

import sys
from pathlib import Path
from datetime import datetime, timedelta

import openpyxl
import pandas as pd

REPO = Path(__file__).resolve().parents[2]
XL_PATH = REPO / "data/external/npcc/NPCC_Hourly_Data.xlsx"
OUT_PATH = REPO / "data/clean/npcc_hourly.csv"

# ── Per-sheet column offsets ──────────────────────────────────────────────────
# Derived by inspecting header row (row index 2 / row 3 in Excel 1-based).
# Keys: year,month,day,hour — positional indices in the data row (0-based).
# lr=Load Recorded, cd=Computed Demand, nl=NPCC LM, rl=REG LM
# gen=None means no per-fuel columns; otherwise dict of {field: col_index}

GEN_COLS_2021 = {   # FY2020-21: gen cols 6-16 (includes Import KE at 17)
    "wapda_hydel":  6,
    "ipps_hydel":   7,
    "total_hydel":  8,
    "gencos":       9,
    "ipps_fossil": 10,
    "baggasse":    11,
    "nuclear":     12,
    "solar":       13,
    "wind":        14,
    "total_gen":   16,   # col 15 = RE (solar+wind sum), col 16 = grand total
}

GEN_COLS_STD = {    # FY2021-22 onwards: same positions
    "wapda_hydel":  6,
    "ipps_hydel":   7,
    "total_hydel":  8,
    "gencos":       9,
    "ipps_fossil": 10,
    "baggasse":    11,
    "nuclear":     12,
    "solar":       13,
    "wind":        14,
    "total_gen":   16,
}

SHEET_CFG: dict = {
    "2015-16":  {"lr": 6,    "cd": 7,  "nl": 8,  "rl": 9,  "gen": None},
    "2016-17":  {"lr": 6,    "cd": 7,  "nl": 8,  "rl": 9,  "gen": None},
    "2017-18":  {"lr": 6,    "cd": 7,  "nl": 8,  "rl": 9,  "gen": None},
    "2018-19":  {"lr": 6,    "cd": 7,  "nl": 8,  "rl": 9,  "gen": None},
    "2019-20":  {"lr": 6,    "cd": 7,  "nl": 8,  "rl": 9,  "gen": None},
    "2020-21":  {"lr": 18,   "cd": 19, "nl": 21, "rl": 22, "gen": GEN_COLS_2021},
    "2021-22":  {"lr": 17,   "cd": 18, "nl": 19, "rl": 20, "gen": GEN_COLS_STD},
    "2022-23":  {"lr": 17,   "cd": 18, "nl": 19, "rl": 20, "gen": GEN_COLS_STD},
    "2023-24 ": {"lr": None, "cd": 17, "nl": 18, "rl": 19, "gen": GEN_COLS_STD},
    "2024-25":  {"lr": None, "cd": 17, "nl": 18, "rl": 19, "gen": GEN_COLS_STD},
}

# Fiscal year start dates (July 1 of the calendar year the FY begins)
FY_START: dict[str, datetime] = {
    "2015-16":  datetime(2015, 7, 1),
    "2016-17":  datetime(2016, 7, 1),
    "2017-18":  datetime(2017, 7, 1),
    "2018-19":  datetime(2018, 7, 1),
    "2019-20":  datetime(2019, 7, 1),
    "2020-21":  datetime(2020, 7, 1),
    "2021-22":  datetime(2021, 7, 1),
    "2022-23":  datetime(2022, 7, 1),
    "2023-24 ": datetime(2023, 7, 1),
    "2024-25":  datetime(2024, 7, 1),
}

# Known outage windows — Load Recorded drops near zero; CD flagged null for these hours.
OUTAGES: list[tuple[datetime, datetime, str]] = [
    (datetime(2021, 1,  9, 23, 0), datetime(2021, 1, 10, 10, 0), "outage_jan2021"),
    (datetime(2023, 1, 23,  7, 0), datetime(2023, 1, 23, 23, 0), "outage_jan2023"),
]

GEN_FIELDS = ["wapda_hydel", "ipps_hydel", "total_hydel", "gencos",
              "ipps_fossil", "baggasse", "nuclear", "solar", "wind", "total_gen"]


def _num(row: tuple, idx) -> "float | None":
    if idx is None or idx >= len(row):
        return None
    v = row[idx]
    if isinstance(v, (int, float)):
        return float(v)
    return None


def parse_sheet(ws, sheet_name: str, cfg: dict) -> list[dict]:
    """Parse one annual sheet into a list of row dicts."""
    rows = list(ws.iter_rows(values_only=True))
    fy_start = FY_START[sheet_name]
    records = []

    for row in rows[3:]:   # skip 3-row header
        year = row[1] if len(row) > 1 else None
        if not isinstance(year, (int, float)):
            continue

        month = row[2]
        day   = row[3]
        hour  = row[4]   # 1-24 (hour-ending convention → convert to hour-beginning)

        if not all(isinstance(v, (int, float)) for v in [month, day, hour]):
            continue

        # Convert hour 1-24 to 0-23 (hour-beginning)
        h0 = int(hour) - 1
        try:
            dt = datetime(int(year), int(month), int(day), h0)
        except ValueError:
            continue

        cd = _num(row, cfg["cd"])
        lr = _num(row, cfg["lr"])
        nl = _num(row, cfg["nl"])
        rl = _num(row, cfg["rl"])

        flag = ""

        # If CD is missing but LR + LM are present, reconstruct it
        if (cd is None or cd < 500) and lr is not None and nl is not None and rl is not None:
            reconstructed = lr + nl + rl
            if reconstructed > 1_000:
                cd   = reconstructed
                flag = "cd_reconstructed"

        # If still missing/implausible, null it
        if cd is None or cd < 500:
            cd = None

        # Check outage windows — null CD and add flag
        for o_start, o_end, o_label in OUTAGES:
            if o_start <= dt <= o_end:
                flag = o_label
                cd   = None
                break

        rec: dict = {
            "datetime":           dt.isoformat(sep=" "),
            "fiscal_year":        sheet_name.strip(),
            "computed_demand_mw": cd,
            "load_recorded_mw":   lr,
            "npcc_lm_mw":         nl,
            "reg_lm_mw":          rl,
            "data_flag":          flag,
        }

        gen_cfg = cfg.get("gen")
        for field in GEN_FIELDS:
            rec[f"{field}_mw"] = _num(row, gen_cfg[field]) if gen_cfg and field in gen_cfg else None

        records.append(rec)

    return records


def main() -> None:
    print(f"Reading {XL_PATH} …")
    wb = openpyxl.load_workbook(XL_PATH, read_only=True, data_only=True)

    all_records: list[dict] = []
    for sheet_name, cfg in SHEET_CFG.items():
        if sheet_name not in wb.sheetnames:
            print(f"  WARNING: sheet '{sheet_name}' not found — skipping")
            continue
        ws = wb[sheet_name]
        recs = parse_sheet(ws, sheet_name, cfg)
        print(f"  {sheet_name}: {len(recs):,} rows parsed")
        all_records.extend(recs)

    wb.close()

    df = pd.DataFrame(all_records)
    df["datetime"] = pd.to_datetime(df["datetime"])
    df = df.sort_values("datetime").reset_index(drop=True)

    # Check for duplicate timestamps
    dupes = df["datetime"].duplicated().sum()
    if dupes:
        print(f"  WARNING: {dupes} duplicate timestamps — keeping first occurrence")
        df = df.drop_duplicates(subset="datetime", keep="first")

    df.to_csv(OUT_PATH, index=False, float_format="%.3f")

    # Report
    print(f"\n=== OUTPUT SUMMARY ===")
    print(f"  Rows: {len(df):,}")
    print(f"  Date range: {df['datetime'].min()} → {df['datetime'].max()}")
    valid_cd = df["computed_demand_mw"].dropna()
    print(f"  Computed Demand: min={valid_cd.min():,.0f}  max={valid_cd.max():,.0f}  avg={valid_cd.mean():,.0f} MW")
    print(f"  Null computed_demand rows: {df['computed_demand_mw'].isna().sum()}")
    flags = df["data_flag"].value_counts()
    for flag_val, cnt in flags.items():
        if flag_val:
            print(f"  Flagged '{flag_val}': {cnt} rows")
    print(f"  Gen columns populated: {df['total_gen_mw'].notna().sum():,} rows (FY2020-21+)")
    print(f"\n  Written: {OUT_PATH}")


if __name__ == "__main__":
    main()
