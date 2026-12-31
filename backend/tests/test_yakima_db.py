"""A Yakima County run against the database. The county isn't on the site yet."""

import gzip
import json
from datetime import timedelta

import httpx
import pytest
from test_ingest_db import statuses
from test_yakima import FOLLOW_UP, TODAY, FakeReport, fillers, layout, row

from klybite import export
from klybite.ingest.boundaries import JURISDICTIONS
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, paused, run_yakima
from klybite.ingest.thurston.matches import Matches
from klybite.ingest.yakima import SOURCE_SLUG
from klybite.ingest.yakima.client import ReportChanged

pytestmark = pytest.mark.anyio
CAFE = "made up cafe|1|main||"
TABLE = [
    row(comments="25/30 - 16. Improper cooling. 42. Surfaces not cleaned", result="Failed"),
    row(comments="All previous violations corrected", kind=FOLLOW_UP, day="2026-11-25"),
    row(comments="5/5 - 14. Made up", day="2026-03-02"),
    *fillers(),
]


async def run(db, root, rows=TABLE, today=TODAY, site=None, **kw):
    kw.setdefault("matches", Matches())
    site = site or FakeReport(rows)
    return await run_yakima(db, client=site.client, root=root, today=today, **kw)


async def keys(db) -> dict[str, str]:
    """Place key -> public id."""
    rows = await db.fetch(
        "select l.source_business_id, e.public_id from establishment e "
        "join establishment_source_link l on l.establishment_id = e.id "
        "join source s on s.id = l.source_id where s.slug = $1",
        SOURCE_SLUG,
    )
    return {r["source_business_id"]: r["public_id"] for r in rows}


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    first = await run(db, tmp_path)
    c = first["counts"]
    assert first["status"] == "success"
    assert c["rows"] == c["inspections"] == c["inspections_new"] == c["raw_new"] == len(TABLE)
    assert c["establishments_new"] == len(TABLE) - 2
    assert not first["quality"]["violation_codes"].get("violation_codes_unknown")
    rated = await db.fetchrow(
        "select r.* from klybite_rating r join establishment e on e.id = r.establishment_id "
        "where e.public_id = $1",
        (await keys(db))[CAFE],
    )
    assert rated["tier"] in "ABCD"

    c = (await run(db, tmp_path, list(reversed(TABLE)), force=True))["counts"]
    for k in (
        "raw_new", "establishments_new", "establishments_updated", "establishments_joined",
        "inspections_new", "inspections_updated", "violations_new", "violations_updated",
        "violations_removed", "klybite_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k


async def test_a_place_that_left_the_report_stays(db, tmp_path):
    await run(db, tmp_path)
    before = await keys(db)
    out = await run(db, tmp_path, fillers(), force=True)
    assert "establishments_unlisted" not in out["counts"]
    assert await keys(db) == before and set((await statuses(db)).values()) == {"active"}


async def test_it_asks_once_a_week(db, tmp_path):
    site = FakeReport(TABLE)
    await run(db, tmp_path, site=site)
    asked = len(site.calls)
    out = await run(db, tmp_path, site=site, today=TODAY + timedelta(days=6))
    assert out["counts"]["skipped"] and len(site.calls) == asked
    out = await run(db, tmp_path, site=site, today=TODAY + timedelta(days=7))
    assert "skipped" not in out["counts"] and len(site.calls) == 2 * asked


async def test_a_report_that_changed_stores_nothing(db, tmp_path):
    await run(db, tmp_path)
    before = await keys(db)
    with pytest.raises(ReportChanged):
        await run(db, tmp_path, site=FakeReport(TABLE, layout=layout(tables=0)), force=True)
    with pytest.raises(ReportChanged):
        await run(db, tmp_path, fillers(100), force=True)
    assert await keys(db) == before and await paused(db) == {}
    # The table that was refused is kept for a look
    failed = await db.fetch("select id from source_run where status = 'failed' order by started_at")
    saved = next(tmp_path.rglob(f"{failed[-1]['id']}.json.gz"))
    assert json.loads(gzip.decompress(saved.read_bytes())) == fillers(100)


@pytest.mark.parametrize("status", [401, 403, 429])
async def test_a_site_that_turns_us_away_is_paused(db, tmp_path, status):
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, tmp_path, site=FakeReport(status=status))
    assert str(status) in (await paused(db))[SOURCE_SLUG]


async def test_items_link_to_the_state_codes(db, tmp_path):
    await run(db, tmp_path)
    rows = await db.fetch(
        "select v.native_code, c.code from violation v "
        "left join violation_code c on c.id = v.violation_code_id"
    )
    assert {(r["native_code"], r["code"]) for r in rows} == {
        ("16", "1600"), ("42", "4200"), ("14", "1400")
    }  # fmt: skip


async def test_the_county_is_loaded_but_not_public(api, db, tmp_path):
    assert SOURCE_SLUG in ADAPTERS and SOURCE_SLUG not in BY_NAME_ONLY
    assert "us-wa-yakima" in JURISDICTIONS
    await run(db, tmp_path / "raw")
    listed = (await api.get("/v1/jurisdictions")).json()["data"]
    assert "us-wa-yakima" not in [j["slug"] for j in listed]
    pid = (await keys(db))[CAFE]
    assert (await api.get(f"/v1/places/{pid}")).status_code == 404
    assert (await api.get("/v1/search", params={"q": "made up cafe"})).json()["data"] == []
    done = await export.build_all(db, tmp_path / "out")
    assert "us-wa-yakima" not in [x["jurisdiction"] for x in done]
