"""Schema drift checks for King County r878-4sxa, against recorded fixtures and the live API.

The live test only runs with KLYBITE_LIVE=1, so CI never depends on the portal being up.
"""

import json
import os
from pathlib import Path

import httpx
import pytest

from klybite.ingest import king, socrata

FIXTURES = Path(__file__).parent / "fixtures" / "king"
CASES = [
    "normal",
    "zero_violation",
    "closure",
    "return_inspection",
    "mobile_food_unit",
    "null_risk",
]


def load(name: str):
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def test_recorded_columns_match_expected():
    drift = socrata.diff_columns(king.EXPECTED_COLUMNS, load("columns"))
    assert str(drift) == "no drift"
    assert [c["fieldName"] for c in load("columns")] == list(king.EXPECTED_COLUMNS)


def test_diff_columns_reports_each_kind_of_drift():
    columns = [
        {"fieldName": "name", "dataTypeName": "text"},
        {"fieldName": "inspection_score", "dataTypeName": "text"},
        {"fieldName": "latitude", "dataTypeName": "number"},
    ]
    drift = socrata.diff_columns(
        {"name": "text", "inspection_score": "number", "business_id": "text"}, columns
    )
    assert drift.missing == ["business_id"]
    assert drift.changed == {"inspection_score": ("number", "text")}
    assert drift.added == ["latitude"]
    assert drift.breaking


def test_added_column_alone_is_not_breaking():
    columns = [
        {"fieldName": "name", "dataTypeName": "text"},
        {"fieldName": "phone", "dataTypeName": "text"},
    ]
    drift = socrata.diff_columns({"name": "text"}, columns)
    assert not drift.breaking
    assert drift.added == ["phone"]


@pytest.mark.parametrize("case", CASES)
def test_fixture_rows_use_known_fields_and_values(case):
    rows = load(case)
    assert rows, case
    assert len({r["business_id"] for r in rows}) == 1
    for r in rows:
        assert set(r) <= set(king.EXPECTED_COLUMNS)
        assert r["inspection_type"] in king.INSPECTION_TYPES
        assert r.get("inspection_result") in king.INSPECTION_RESULTS | {None}
        assert r.get("risk_category") in king.RISK_LEVELS.keys() | {None}
        assert r.get("violation_type") in king.VIOLATION_TYPES.keys() | {None}
        assert r["inspection_closed_business"] in {"Yes", "No"}
        assert r["grade"] in king.GRADES


def test_fixtures_cover_the_cases_they_are_named_for():
    assert any(r["inspection_closed_business"] == "Yes" for r in load("closure"))
    assert any(r["inspection_type"] == "Return Inspection" for r in load("return_inspection"))
    assert all(r["classification"] == "Mobile Food Unit" for r in load("mobile_food_unit"))
    assert all("risk_category" not in r for r in load("null_risk"))
    assert any("violation_type" not in r for r in load("zero_violation"))
    assert any(r.get("violation_type") == "RED" for r in load("normal"))


@pytest.mark.live
@pytest.mark.skipif(os.environ.get("KLYBITE_LIVE") != "1", reason="set KLYBITE_LIVE=1")
def test_live_columns_match_expected():
    r = httpx.get(socrata.columns_url(king.DOMAIN, king.DATASET_ID), timeout=60)
    r.raise_for_status()
    drift = socrata.diff_columns(king.EXPECTED_COLUMNS, socrata.trim_columns(r.json()))
    assert str(drift) == "no drift"


def test_socrata_computed_region_columns_are_ignored():
    columns = [
        {"fieldName": "name", "dataTypeName": "text"},
        {"fieldName": ":@computed_region_6hpt_4ha3", "dataTypeName": "number"},
    ]
    drift = socrata.diff_columns({"name": "text"}, columns)
    assert drift.added == []
