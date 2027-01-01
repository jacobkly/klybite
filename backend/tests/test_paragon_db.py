"""A Southeastern Idaho run against the database: hidden, rated and repeatable."""

from datetime import timedelta
from functools import partial

import httpx
import pytest
from test_ingest_db import statuses
from test_paragon import CAFE, SCHOOL, TODAY, TRUCK, FakeSite

from klybite.ingest.paragon import IDAHO_FALLS, POCATELLO, source
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, paused, run_crawled

pytestmark = pytest.mark.anyio
SOURCE = next(s for s in source.SOURCES if s.slug == POCATELLO.source_slug)
NOTHING_NEW = (
    "raw_new", "establishments_new", "establishments_updated", "inspections_new",
    "inspections_updated", "violations_new", "violations_updated", "violations_removed",
    "klybite_ratings_written", "trends_written",
)  # fmt: skip


async def run(db, site, root, today=TODAY, **kw):
    return await run_crawled(db, source=SOURCE, client=site.client, root=root, today=today, **kw)


async def letters(db) -> dict[str, tuple]:
    rows = await db.fetch(
        "select l.source_business_id as id, k.tier, k.metric, k.method_version "
        "from klybite_rating k join establishment_source_link l "
        "on l.establishment_id = k.establishment_id where k.is_current"
    )
    return {
        r["id"]: (r["tier"], r["metric"] and float(r["metric"]), r["method_version"]) for r in rows
    }


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    site = FakeSite()
    first = await run(db, site, tmp_path)
    c, q = first["counts"], first["quality"]
    assert first["status"] == "success"
    assert (c["rows"], c["establishments_new"], c["inspections"]) == (11, 3, 8)
    assert c["places_fetched"] == 3 and q["unknown_values"] == {}
    assert q["violation_codes"]["violation_codes_unknown"] == {}

    c = (await run(db, site, tmp_path, force=True))["counts"]
    assert {k: c[k] for k in NOTHING_NEW} == dict.fromkeys(NOTHING_NEW, 0)
    assert c["places_fetched"] == 0


async def test_idaho_places_get_idahos_method(db, tmp_path):
    await run(db, FakeSite(), tmp_path)
    assert await letters(db) == {
        CAFE: ("A", 1.0, "kly-id-v1"),  # 2 and 0. The one from 2014 is too old
        TRUCK: ("A", 0.5, "kly-id-v1"),
        SCHOOL: ("NEW", None, "kly-id-v1"),  # one routine inspection
    }


async def test_it_pulls_once_a_week(db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    site.calls.clear()
    out = await run(db, site, tmp_path, today=TODAY + timedelta(days=6))
    assert out["counts"]["skipped"] and site.calls == []
    await run(db, site, tmp_path, today=TODAY + timedelta(days=7))
    assert site.calls == ["list"]  # every page is newer than three weeks


async def test_a_place_that_leaves_the_list_is_marked(db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    del site.places[TRUCK]
    await run(db, site, tmp_path, force=True)
    after = await statuses(db)
    assert after.pop(TRUCK) == "unknown" and set(after.values()) == {"active"}


@pytest.mark.parametrize("status", [401, 403, 429])
async def test_a_site_that_turns_us_away_is_paused(db, tmp_path, status):
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, FakeSite(status=status), tmp_path)
    assert str(status) in (await paused(db))[SOURCE.slug]


async def test_both_areas_are_hidden_and_run_by_name(api):
    listed = {j["slug"] for j in (await api.get("/v1/jurisdictions")).json()["data"]}
    for portal in (POCATELLO, IDAHO_FALLS):
        assert isinstance(ADAPTERS[portal.source_slug], partial)
        assert portal.source_slug in BY_NAME_ONLY
    assert not {"us-id-southeastern", "us-id-eastern", "us-id-central"} & listed
