"""A Kitsap County run against the database, what the API says, and what stays hidden."""

from datetime import timedelta

import httpx
import pytest
from test_ingest_db import statuses
from test_kitsap import HOTEL, TODAY, WOK, FakeSite

from klybite.ingest.kitsap import SOURCE_SLUG
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, paused, run_kitsap

pytestmark = pytest.mark.anyio
PLACES = 7  # 8 in the list, and one of them is the county's test row


async def run(db, site, root, today=TODAY, **kw):
    return await run_kitsap(db, client=site.client, root=root, today=today, **kw)


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    site = FakeSite()
    first = await run(db, site, tmp_path)
    c, q = first["counts"], first["quality"]
    assert first["status"] == "success"
    assert c["rows"] == c["establishments_new"] == PLACES
    assert q["unknown_values"] == {} and q["points_unexplained"] == 0
    assert q["violation_codes"]["violation_codes_unknown"] == {}

    c = (await run(db, site, tmp_path, force=True))["counts"]
    for k in (
        "raw_new", "places_fetched", "establishments_new", "establishments_updated",
        "inspections_new", "inspections_updated", "violations_new", "violations_updated",
        "violations_removed", "klybite_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k


async def test_it_pulls_once_a_week(db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    site.calls.clear()
    out = await run(db, site, tmp_path, today=TODAY + timedelta(days=6))
    assert out["counts"]["skipped"] and site.calls == []
    out = await run(db, site, tmp_path, today=TODAY + timedelta(days=7))
    assert "skipped" not in out["counts"] and site.calls[0] == "list"


async def test_a_place_that_leaves_the_list_is_marked(db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    del site.places[HOTEL]
    await run(db, site, tmp_path, force=True)
    after = await statuses(db)
    assert after.pop(HOTEL) == "unknown" and set(after.values()) == {"active"}


async def test_violations_link_to_the_state_codes(db, tmp_path):
    await run(db, FakeSite(), tmp_path)
    found = await db.fetch(
        "select v.native_code, v.points, c.code, c.default_points from violation v "
        "left join violation_code c on c.id = v.violation_code_id"
    )
    assert found and all(r["code"].startswith(r["native_code"]) for r in found)
    assert all(r["points"] == r["default_points"] for r in found)


async def test_a_closure_in_the_last_90_days_is_a_d(db, tmp_path):
    await run(db, FakeSite(), tmp_path)
    row = await db.fetchrow(
        "select k.tier, k.override_reason from klybite_rating k join establishment_source_link l "
        "on l.establishment_id = k.establishment_id "
        "where l.source_business_id = $1 and k.is_current",
        WOK,
    )
    assert (row["tier"], row["override_reason"]) == ("D", "recent_closure")


@pytest.mark.parametrize("status", [401, 403, 429])
async def test_a_site_that_turns_us_away_is_paused(db, tmp_path, status):
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, FakeSite(status=status), tmp_path)
    assert str(status) in (await paused(db))[SOURCE_SLUG]


async def test_the_api_says_which_way_the_score_goes_once_it_is_public(db, tmp_path, api):
    await run(db, FakeSite(), tmp_path)
    pid = await db.fetchval(
        "select e.public_id from establishment e join establishment_source_link l "
        "on l.establishment_id = e.id where l.source_business_id = $1",
        WOK,
    )
    url = f"/v1/places/{pid}/inspections"
    assert (await api.get(url)).status_code == 404
    await db.execute("update source set active = true where slug = $1", SOURCE_SLUG)
    data = (await api.get(url)).json()["data"]
    assert data[0]["score"] == 81.25 and data[0]["score_direction"] == "higher_better"
    assert data[0]["closed_business"] is True


def test_it_only_runs_when_named():
    assert SOURCE_SLUG in ADAPTERS and SOURCE_SLUG in BY_NAME_ONLY
