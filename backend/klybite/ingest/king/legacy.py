"""King County legacy inspections (vbyt-shxd), 2006 to November 2025. See SCHEMA.md.

The dataset stopped updating when the county moved to its new Permit Center in
December 2025. Klybite uses it for history before the current dataset begins:

- Only inspections before CUTOVER are taken. From then on the current dataset
  (r878-4sxa) is the county's live record and wins.
- Business IDs changed format between the systems (PR0089260 became
  PFE-PR-3147569), but inspection serials carried over with a PFE- prefix. A legacy
  business is linked to the current place it shares serials with. If none, a place
  with the same name and address in the same ZIP code. Otherwise it's left out.
- This source never creates a place or changes one's details. It only adds older
  inspections to places the current dataset already has.

The rows have the same shape as the current dataset's, so the King adapter parses
them once they're adapted.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date

import asyncpg

from klybite.ingest.text import normalize_name

DATASET_ID = "vbyt-shxd"
SOURCE_SLUG = "us-wa-king-socrata-vbyt"
CUTOVER = date(2021, 1, 1)
SERIAL_PREFIX = "PFE-"  # current serial = prefix + legacy serial

# fieldName -> dataTypeName from columns.json. Any change here needs SCHEMA.md and
# the fixtures updated too.
EXPECTED_COLUMNS: dict[str, str] = {
    "name": "text",
    "program_identifier": "text",
    "inspection_date": "calendar_date",
    "description": "text",
    "address": "text",
    "city": "text",
    "zip_code": "text",
    "phone": "text",
    "longitude": "number",
    "latitude": "number",
    "inspection_business_name": "text",
    "inspection_type": "text",
    "inspection_score": "number",
    "inspection_result": "text",
    "inspection_closed_business": "checkbox",
    "violation_type": "text",
    "violation_description": "text",
    "violation_points": "number",
    "business_id": "text",
    "inspection_serial_num": "text",
    "violation_record_id": "text",
    "grade": "number",
    "location_point": "point",
}


def usable(row: dict) -> bool:
    """419 rows have no date, type or serial. There's nothing to keep in them."""
    return bool(row.get("inspection_date") and row.get("inspection_serial_num"))


def record_ids(rows: list[dict]) -> list[str]:
    """Serial plus the source's own violation_record_id, so ids survive a re-pull.
    Rows with no violation get 'none', and a repeat gets a counter."""
    seen: dict[str, int] = defaultdict(int)
    out = []
    for r in rows:
        base = f"{r['inspection_serial_num']}:{r.get('violation_record_id') or 'none'}"
        n = seen[base]
        seen[base] += 1
        out.append(base if n == 0 else f"{base}:{n}")
    return out


def adapt(row: dict) -> dict:
    """A legacy row in the current dataset's shape, for the King adapter.

    The closure flag is a checkbox here and Yes/No text there. The legacy grade is a
    number from 1 to 4 and isn't used, since the current dataset has the placard.
    """
    out = {k: v for k, v in row.items() if k != "grade"}
    out["inspection_closed_business"] = "Yes" if row.get("inspection_closed_business") else "No"
    return out


def zip5(v: str | None) -> str:
    return (v or "").strip()[:5]


def address_key(v: str | None) -> str:
    return " ".join((v or "").upper().split())


async def crosswalk(
    conn: asyncpg.Connection,
    rows: list[dict],
    *,
    legacy_source_id,
    current_source_id,
    jurisdiction_id,
) -> dict[str, int]:
    """Link legacy business IDs to current places. Links are kept once made, so a
    place's history never moves. Returns counts by how each business matched."""
    pairs = sorted({(r["business_id"], r["inspection_serial_num"]) for r in rows})
    latest: dict[str, dict] = {}
    for r in rows:
        b = r["business_id"]
        if b not in latest or r["inspection_date"] > latest[b]["inspection_date"]:
            latest[b] = r

    await conn.execute("drop table if exists stg_legacy_serial, stg_legacy_biz")
    await conn.execute(
        "create temp table stg_legacy_serial (business_id text, serial text) on commit drop"
    )
    await conn.copy_records_to_table(
        "stg_legacy_serial", records=[(b, SERIAL_PREFIX + s) for b, s in pairs]
    )
    await conn.execute(
        "create temp table stg_legacy_biz (business_id text, name_normalized text, "
        "address text, zip text) on commit drop"
    )
    await conn.copy_records_to_table(
        "stg_legacy_biz",
        records=[
            (b, normalize_name(r.get("name") or ""), address_key(r.get("address")),
             zip5(r.get("zip_code")))
            for b, r in sorted(latest.items())
        ],
    )  # fmt: skip

    by_serial = await conn.execute(
        """
        insert into establishment_source_link (establishment_id, source_id,
          source_business_id, match_method, match_confidence)
        select min(i.establishment_id::text)::uuid, $1, s.business_id, 'inspection_serial', 1.0
        from stg_legacy_serial s
        join inspection i on i.source_id = $2 and i.source_inspection_id = s.serial
        group by s.business_id
        having count(distinct i.establishment_id) = 1
        on conflict do nothing
        """,
        legacy_source_id,
        current_source_id,
    )
    by_name = await conn.execute(
        """
        insert into establishment_source_link (establishment_id, source_id,
          source_business_id, match_method, match_confidence)
        select min(e.id::text)::uuid, $1, b.business_id, 'name_address', 0.8
        from stg_legacy_biz b
        join establishment e on e.jurisdiction_id = $3
          and e.name_normalized = b.name_normalized
          and upper(regexp_replace(trim(e.address_line1), '\\s+', ' ', 'g')) = b.address
          and left(e.postal_code, 5) = b.zip
        join establishment_source_link cur on cur.establishment_id = e.id
          and cur.source_id = $2
        where b.name_normalized <> '' and b.address <> ''
          and not exists (select 1 from establishment_source_link l
                          where l.source_id = $1 and l.source_business_id = b.business_id)
        group by b.business_id
        having count(distinct e.id) = 1
        on conflict do nothing
        """,
        legacy_source_id,
        current_source_id,
        jurisdiction_id,
    )
    stats = await conn.fetchrow(
        """
        select count(*) as businesses,
          count(*) filter (where l.match_method = 'inspection_serial') as by_serial,
          count(*) filter (where l.match_method = 'name_address') as by_name_address,
          count(*) filter (where l.source_business_id is null) as unlinked
        from stg_legacy_biz b
        left join establishment_source_link l
          on l.source_id = $1 and l.source_business_id = b.business_id
        """,
        legacy_source_id,
    )
    return {
        "legacy_businesses": stats["businesses"],
        "legacy_linked_by_serial": stats["by_serial"],
        "legacy_linked_by_name_address": stats["by_name_address"],
        "legacy_unlinked": stats["unlinked"],
        "legacy_links_new": _n(by_serial) + _n(by_name),
    }


def _n(status: str) -> int:
    return int(status.rsplit(" ", 1)[-1])
