"""A Mason County run against the database."""

from datetime import timedelta

import httpx
import pytest
from test_ingest_db import statuses
from test_mason import CAFE, DINER, PEOPLE, TODAY, FakeSite, visit

from klybite.ingest.mason import SOURCE_SLUG
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, paused, run_mason

pytestmark = pytest.mark.anyio


async def run(db, site, root, today=TODAY, **kw):
    return await run_mason(db, client=site.client, root=root, today=today, **kw)


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    site = FakeSite()
    first = await run(db, site, tmp_path)
    c, q = first["counts"], first["quality"]
    assert first["status"] == "success"
    assert c["rows"] == c["establishments_new"] == 3
    assert q["unknown_values"] == {} and q["violation_codes"]["violation_codes_unknown"] == {}

    c = (await run(db, site, tmp_path, force=True))["counts"]
    for k in (
        "raw_new", "places_fetched", "reports_fetched", "establishments_new",
        "establishments_updated", "inspections_new", "inspections_updated", "violations_new",
        "violations_updated", "violations_removed", "klybite_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k


async def test_nothing_about_a_person_reaches_the_disk(db, tmp_path):
    await run(db, FakeSite(), tmp_path)
    files = [p.read_bytes() for p in tmp_path.rglob("*") if p.is_file()]
    assert files and not [p for p in PEOPLE for f in files if p.encode() in f]
    kept = await db.fetchval("select string_agg(e::text, '') from establishment e")
    assert "Harbor Diner" in kept and "Jane" not in kept


async def test_it_pulls_once_a_week(db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    site.calls.clear()
    out = await run(db, site, tmp_path, today=TODAY + timedelta(days=6))
    assert out["counts"]["skipped"] and site.calls == []
    out = await run(db, site, tmp_path, today=TODAY + timedelta(days=7))
    assert "skipped" not in out["counts"] and site.calls[0] == "search"


async def test_a_place_that_leaves_the_list_is_marked(db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    del site.places[CAFE]
    await run(db, site, tmp_path, force=True)
    after = await statuses(db)
    assert after.pop(CAFE) == "unknown" and set(after.values()) == {"active"}


async def test_violations_link_to_the_state_codes(db, tmp_path):
    await run(db, FakeSite(), tmp_path)
    found = await db.fetch(
        "select v.native_code, v.points, c.code, c.default_points from violation v "
        "left join violation_code c on c.id = v.violation_code_id"
    )
    assert found and all(r["code"].startswith(r["native_code"]) for r in found)
    assert all(r["points"] == r["default_points"] for r in found)


async def test_two_routine_inspections_get_a_letter(db, tmp_path):
    site = FakeSite()
    site.places[DINER] = [visit(1, "2026-10-01", 7), visit(2, "2025-10-01")]
    await run(db, site, tmp_path)
    rows = await db.fetch(
        "select l.source_business_id as id, k.tier from klybite_rating k "
        "join establishment_source_link l on l.establishment_id = k.establishment_id "
        "where k.is_current"
    )
    tiers = {r["id"]: r["tier"] for r in rows}
    assert tiers[DINER] == "A"  # 5 and 0 red points
    assert tiers[CAFE] == "NEW"  # one routine inspection and one return visit


@pytest.mark.parametrize("status", [401, 403, 429])
async def test_a_site_that_turns_us_away_is_paused(db, tmp_path, status):
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, FakeSite(status=status), tmp_path)
    assert str(status) in (await paused(db))[SOURCE_SLUG]


async def test_the_daily_job_runs_it_while_the_site_hides_it(api):
    assert SOURCE_SLUG in ADAPTERS and SOURCE_SLUG not in BY_NAME_ONLY
    listed = (await api.get("/v1/jurisdictions")).json()["data"]
    assert "us-wa-mason" not in {j["slug"] for j in listed}
