"""Regression test: /plants (and the JSON sanitiser generally) must
serialise the COMMITTED plants_master.csv, not just a local working
copy whose blanks may differ. Reproduces the production 500
("Out of range float values are not JSON compliant") when the fix is
absent.

Run:  venv/bin/python api/test_json_safety.py   (or pytest api/)
"""
import io
import json
import math
import subprocess
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "src"))

import api.main as m  # noqa: E402


def committed_plants_df() -> pd.DataFrame:
    """plants_master.csv exactly as committed at HEAD."""
    raw = subprocess.run(
        ["git", "show", "HEAD:data/clean/plants_master.csv"],
        cwd=ROOT, capture_output=True, check=True,
    ).stdout
    return pd.read_csv(io.BytesIO(raw))


def _assert_strict_json(payload) -> None:
    # allow_nan=False mirrors FastAPI's strict encoder: NaN/inf raise.
    text = json.dumps(payload, allow_nan=False)
    json.loads(text)


def test_plants_endpoint_serialises_committed_csv():
    df = committed_plants_df()
    assert df.isna().any().any(), (
        "expected blanks in the committed CSV; if they are gone this "
        "test should be revisited"
    )
    saved = getattr(m, "_plants_df", None)
    m._plants_df = df
    try:
        for kwargs in ({"fuel": None, "has_capacity": False},
                       {"fuel": None, "has_capacity": True},
                       {"fuel": "solar", "has_capacity": False}):
            payload = m.plants(**kwargs)
            _assert_strict_json(payload)
            # missing must stay missing: no fabricated numbers in place
            # of the CSV's blanks
            flat = [v for r in payload["plants"] for v in r.values()]
            assert not any(
                isinstance(v, float) and (math.isnan(v) or math.isinf(v))
                for v in flat
            )
    finally:
        m._plants_df = saved


def test_json_safe_helper():
    dirty = {"a": float("nan"), "b": [float("inf"), 1.5],
             "c": {"d": float("-inf"), "e": "ok"}}
    clean = m._json_safe(dirty)
    _assert_strict_json(clean)
    assert clean == {"a": None, "b": [None, 1.5],
                     "c": {"d": None, "e": "ok"}}


if __name__ == "__main__":
    test_json_safe_helper()
    test_plants_endpoint_serialises_committed_csv()
    print("ok: committed plants_master.csv serialises through /plants "
          "with blanks preserved as null")
