"""Checks on the migrated schema. Run against a database with all migrations applied."""

import json
from datetime import date
from pathlib import Path

import asyncpg
import pytest

from klybite.ingest import king

MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "supabase" / "migrations"

pytestmark = pytest.mark.anyio


@pytest.fixture
def db_role():
    return None


# Tables in public that belong to an extension (PostGIS's spatial_ref_sys) are
# not ours to lock down.
OWN_TABLES = """
    select c.relname, c.relrowsecurity
    from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind = 'r'
      and not exists (
        select 1 from pg_depend d
        where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e'
      )
    order by c.relname
"""

REFERENCE_SNAPSHOT = """
    select t, row::text as row from (
      select 'jurisdiction' as t, to_jsonb(x) as row from jurisdiction x
      union all select 'rating_system', to_jsonb(x) from rating_system x
      union all select 'source', to_jsonb(x) from source x
      union all select 'rating_method', to_jsonb(x) from rating_method x
    ) s
    order by t, row::text
"""


async def test_every_table_has_row_level_security(db):
    tables = await db.fetch(OWN_TABLES)
    assert len(tables) >= 16
    assert [t["relname"] for t in tables if not t["relrowsecurity"]] == []


async def test_every_table_keeps_updated_at_current(db):
    tables = [t["relname"] for t in await db.fetch(OWN_TABLES)]
    triggers = {
        r["tgname"] for r in await db.fetch("select tgname from pg_trigger where not tgisinternal")
    }
    missing = [t for t in tables if f"{t}_set_updated_at" not in triggers]
    assert missing == []


async def test_king_county_reference_data(db):
    row = await db.fetchrow(
        """
        select s.adapter, s.commercial_ok, j.timezone, rs.labels
        from source s
        join jurisdiction j on j.id = s.jurisdiction_id
        join rating_system rs on rs.id = s.native_rating_system_id
        where s.slug = 'us-wa-king-socrata-r878'
        """
    )
    assert row is not None
    assert row["adapter"] == "king_socrata"
    assert row["timezone"] == "America/Los_Angeles"

    labels = json.loads(row["labels"])
    # Values must match the source's Grade column exactly.
    assert {lb["value"] for lb in labels} == king.GRADES
    assert [(lb["value"], lb["rank"]) for lb in labels] == [
        ("Excellent", 1),
        ("Good", 2),
        ("Okay", 3),
        ("Needs To Improve", 4),
        ("Not Rated", None),
        ("Rating Not Available", None),
    ]
    source = await db.fetchrow(
        "select terms_url, attribution_url, robots_note, capabilities from source "
        "where slug = 'us-wa-king-socrata-r878'"
    )
    assert source["terms_url"] and source["attribution_url"] and source["robots_note"]
    assert json.loads(source["capabilities"])["incremental"] is False
    method = await db.fetchval(
        "select applies_to_rating_systems from rating_method where version = 'kly-wa-v1'"
    )
    assert method == ["us-wa-king-placard"]


async def test_reference_migration_is_idempotent(db):
    (path,) = MIGRATIONS_DIR.glob("*_king_county_reference.sql")
    before = await db.fetch(REFERENCE_SNAPSHOT)
    await db.execute(path.read_text(encoding="utf-8"))
    after = await db.fetch(REFERENCE_SNAPSHOT)
    assert before == after


async def test_only_one_current_rating_per_place_and_method(db):
    jurisdiction_id = await db.fetchval("select id from jurisdiction where slug = 'us-wa-king'")
    place_id = await db.fetchval(
        """
        insert into establishment (public_id, jurisdiction_id, name, name_normalized,
          country_code)
        values ('test0001', $1, 'TEST CAFE', 'test cafe', 'US')
        returning id
        """,
        jurisdiction_id,
    )
    insert = """
        insert into klybite_rating (establishment_id, method_version, as_of, tier,
          inspections_used, confidence)
        values ($1, 'kly-wa-v1', $2::date, 'A', '{}', 'high')
    """
    await db.execute(insert, place_id, date(2026, 11, 1))
    with pytest.raises(asyncpg.UniqueViolationError):
        await db.execute(insert, place_id, date(2026, 11, 2))
