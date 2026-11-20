"""Re-record the King County r878-4sxa fixtures from the live API.

    uv run python tests/fixtures/king/record.py
    uv run python tests/fixtures/king/record.py legacy   # legacy.json only

Each case file holds every row for one business, exactly as the API returned
it, so tests see real inspection histories. Businesses are picked by a fixed
rule (first match by business_id with 2 to 8 inspections), so re-recording only
changes the files when King's data changes. One request a second, per the
portal's robots.txt crawl delay.

legacy.json holds every row the legacy dataset (vbyt-shxd) has for the same
businesses, found through the inspection serials they share.
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

import httpx

from klybite.ingest import king, socrata
from klybite.ingest.king import legacy

HERE = Path(__file__).parent
URL = socrata.resource_url(king.DOMAIN, king.DATASET_ID)
LEGACY_URL = socrata.resource_url(king.DOMAIN, legacy.DATASET_ID)

# case -> SoQL where clause that the business must have at least one row for.
CASES = {
    "normal": (
        "risk_category = '3' AND grade = 'Good' AND violation_type = 'RED' "
        "AND classification = 'General Food Services'"
    ),
    "zero_violation": "grade = 'Excellent' AND risk_category = '3' AND violation_type IS NULL",
    "closure": "inspection_closed_business = 'Yes'",
    "return_inspection": "inspection_type = 'Return Inspection'",
    "mobile_food_unit": "classification = 'Mobile Food Unit'",
    "null_risk": "risk_category IS NULL",
}
MIN_INSPECTIONS, MAX_INSPECTIONS = 2, 8


def get(client: httpx.Client, params: dict, url: str = URL) -> list[dict]:
    time.sleep(1)
    r = client.get(url, params=params)
    r.raise_for_status()
    return r.json()


def rows_for(client: httpx.Client, business_id: str, url: str = URL) -> list[dict]:
    return get(
        client,
        {
            "$where": f"business_id = '{business_id}'",
            "$order": "inspection_date, inspection_serial_num, violation_description",
            "$limit": 1000,
        },
        url,
    )


def legacy_rows(client: httpx.Client, current: list[dict]) -> list[dict]:
    """Legacy rows for the businesses that share a serial with these current rows."""
    serials = sorted({r["inspection_serial_num"].removeprefix("PFE-") for r in current})
    found = get(
        client,
        {
            "$select": "business_id",
            "$where": "inspection_serial_num in ({})".format(", ".join(f"'{s}'" for s in serials)),
            "$group": "business_id",
            "$order": "business_id",
        },
        LEGACY_URL,
    )
    return [r for b in found for r in rows_for(client, b["business_id"], LEGACY_URL)]


def pick(client: httpx.Client, where: str) -> list[dict]:
    candidates = get(
        client,
        {
            "$select": "business_id",
            "$where": where,
            "$group": "business_id",
            "$order": "business_id",
            "$limit": 25,
        },
    )
    for c in candidates:
        rows = rows_for(client, c["business_id"])
        n = len({r["inspection_serial_num"] for r in rows})
        if MIN_INSPECTIONS <= n <= MAX_INSPECTIONS:
            return rows
    raise RuntimeError(f"no business with {MIN_INSPECTIONS}-{MAX_INSPECTIONS} inspections: {where}")


def write(name: str, data) -> None:
    path = HERE / f"{name}.json"
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {path.name}")


def main(legacy_only: bool = False) -> None:
    headers = {"User-Agent": "klybite-fixtures"}
    if token := os.environ.get("SOCRATA_APP_TOKEN"):
        headers["X-App-Token"] = token
    with httpx.Client(headers=headers, timeout=60) as client:
        if not legacy_only:
            r = client.get(socrata.columns_url(king.DOMAIN, king.DATASET_ID))
            r.raise_for_status()
            write("columns", socrata.trim_columns(r.json()))
        r = client.get(socrata.columns_url(king.DOMAIN, legacy.DATASET_ID))
        r.raise_for_status()
        write("legacy_columns", socrata.trim_columns(r.json()))
        old = []
        for case, where in CASES.items():
            if legacy_only:
                rows = json.loads((HERE / f"{case}.json").read_text(encoding="utf-8"))
            else:
                rows = pick(client, where)
                write(case, rows)
            old += legacy_rows(client, rows)
        write("legacy", old)


if __name__ == "__main__":
    main(legacy_only=sys.argv[1:] == ["legacy"])
