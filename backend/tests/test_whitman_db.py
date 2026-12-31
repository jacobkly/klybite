"""A Whitman County run against the database, which also covers `run_small`.
The county isn't on the site yet."""

import gzip
import json
from datetime import timedelta

import httpx
import pytest
from test_ingest_db import statuses
from test_whitman import HANDS, SURFACES, TODAY, FakeSite, fillers, page, place, row

from klybite import export
from klybite.ingest.boundaries import JURISDICTIONS
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, RunFailed, paused, run_small
from klybite.ingest.small import SourceShapeChanged
from klybite.ingest.whitman import SOURCE_SLUG
from klybite.ingest.whitman.adapter import SOURCE

pytestmark = pytest.mark.anyio
CAFE = place(
    "1",
    row(total="15", red="10", blue="5", violations=[HANDS, SURFACES]),
    row(day="03/02/2026", total="10", red="10", violations=[HANDS]),
)
PAGE = page(CAFE, *fillers())


async def run(db, root, html=PAGE, today=TODAY, site=None, **kw):
    site = site or FakeSite(html)
    return await run_small(db, source=SOURCE, client=site.client, root=root, today=today, **kw)


async def public_id(db, key="1") -> str:
    return await db.fetchval(
        "select e.public_id from establishment e "
        "join establishment_source_link l on l.establishment_id = e.id "
        "join source s on s.id = l.source_id where s.slug = $1 and l.source_business_id = $2",
        SOURCE_SLUG,
        key,
    )


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    first = await run(db, tmp_path)
    c = first["counts"]
    assert first["status"] == "success"
    assert c["rows"] == c["inspections"] == c["inspections_new"] == c["raw_new"] == 122
    assert c["establishments_new"] == 121
    assert not first["quality"]["violation_codes"].get("violation_codes_unknown")
    tier = "select r.tier from klybite_rating r join establishment e on e.id = r.establishment_id "
    assert await db.fetchval(tier + "where e.public_id = $1", await public_id(db)) == "B"

    c = (await run(db, tmp_path, page(*reversed([CAFE, *fillers()])), force=True))["counts"]
    for k in (
        "raw_new", "establishments_new", "establishments_updated", "inspections_new",
        "inspections_updated", "violations_new", "violations_updated", "violations_removed",
        "klybite_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k


async def test_a_place_that_left_the_page_is_marked(db, tmp_path):
    await run(db, tmp_path)
    before = await public_id(db)
    await run(db, tmp_path, page(*fillers()), today=TODAY + timedelta(days=7))
    assert (await statuses(db))["1"] == "unknown" and await public_id(db) == before


async def test_it_asks_once_a_week(db, tmp_path):
    site = FakeSite(PAGE)
    await run(db, tmp_path, site=site)
    out = await run(db, tmp_path, site=site, today=TODAY + timedelta(days=6))
    assert out["counts"]["skipped"] and len(site.calls) == 1
    out = await run(db, tmp_path, site=site, today=TODAY + timedelta(days=7))
    assert "skipped" not in out["counts"] and len(site.calls) == 2


async def test_a_page_that_changed_stores_nothing(db, tmp_path):
    await run(db, tmp_path, page(*fillers(250)))
    rows = await db.fetchval("select count(*) from inspection")
    with pytest.raises(SourceShapeChanged):
        await run(db, tmp_path, "<html>We moved</html>", force=True)
    with pytest.raises(RunFailed):  # far fewer than last time
        await run(db, tmp_path, page(*fillers(100)), force=True)
    assert await db.fetchval("select count(*) from inspection") == rows
    assert await paused(db) == {}
    # The page that was refused is kept for a look
    failed = await db.fetch("select id from source_run where status = 'failed' order by started_at")
    saved = next(tmp_path.rglob(f"{failed[0]['id']}.json.gz"))
    assert json.loads(gzip.decompress(saved.read_bytes())) == "<html>We moved</html>"


@pytest.mark.parametrize("status", [401, 403, 429])
async def test_a_site_that_turns_us_away_is_paused(db, tmp_path, status):
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, tmp_path, site=FakeSite(status=status))
    assert str(status) in (await paused(db))[SOURCE_SLUG]


async def test_items_link_to_the_state_codes(db, tmp_path):
    await run(db, tmp_path)
    rows = await db.fetch(
        "select distinct v.native_code, c.code from violation v "
        "left join violation_code c on c.id = v.violation_code_id"
    )
    assert {(r["native_code"], r["code"]) for r in rows} == {("06", "0600"), ("42", "4200")}


async def test_the_county_is_loaded_but_not_public(api, db, tmp_path):
    assert SOURCE_SLUG in ADAPTERS and SOURCE_SLUG not in BY_NAME_ONLY
    assert "us-wa-whitman" in JURISDICTIONS
    await run(db, tmp_path / "raw")
    listed = (await api.get("/v1/jurisdictions")).json()["data"]
    assert "us-wa-whitman" not in [j["slug"] for j in listed]
    assert (await api.get(f"/v1/places/{await public_id(db)}")).status_code == 404
    assert (await api.get("/v1/search", params={"q": "made up cafe"})).json()["data"] == []
    done = await export.build_all(db, tmp_path / "out")
    assert "us-wa-whitman" not in [x["jurisdiction"] for x in done]
