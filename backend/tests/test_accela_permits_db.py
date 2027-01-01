"""A Boise run against the database: hidden, its own counts marked, and repeatable."""

import httpx
import pytest
from test_accela_permits import CAFE, DINER, TODAY, FakeSite, made_up_pdfs  # noqa: F401
from test_ingest_db import statuses
from test_paragon_db import NOTHING_NEW, letters

from klybite.ingest.accela_permits import BOISE, source
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, paused, run_crawled

pytestmark = pytest.mark.anyio
(SOURCE,) = source.SOURCES


async def run(db, site, root, today=TODAY, **kw):
    return await run_crawled(db, source=SOURCE, client=site.client, root=root, today=today, **kw)


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    site = FakeSite()
    first = await run(db, site, tmp_path)
    c, q = first["counts"], first["quality"]
    assert first["status"] == "success"
    assert (c["rows"], c["establishments_new"], c["inspections"]) == (10, 2, 8)
    assert q["unknown_values"] == {} and q["reports_unread"] == {}
    assert q["violation_codes"]["violation_codes_unknown"] == {}

    c = (await run(db, site, tmp_path, force=True))["counts"]
    assert {k: c[k] for k in NOTHING_NEW} == dict.fromkeys(NOTHING_NEW, 0)


async def test_our_counts_give_the_letter(db, tmp_path):
    await run(db, FakeSite(), tmp_path)
    # 3 and 1. The diner has one inspection and no report
    assert await letters(db) == {CAFE: ("C", 2.0, "kly-id-v1"), DINER: ("NEW", None, "kly-id-v1")}
    row = await db.fetchrow(
        "select red_points, blue_points, red_points_low, blue_points_worked_out from inspection "
        "where result_normalized = 'fail' and red_points_low is not null"
    )
    assert tuple(row) == (None, None, 3, 2)


async def test_a_permit_that_ends_is_marked(db, tmp_path):
    site = FakeSite()
    await run(db, site, tmp_path)
    del site.permits[DINER]
    await run(db, site, tmp_path, force=True)
    assert await statuses(db) == {CAFE: "active", DINER: "unknown"}


@pytest.mark.parametrize("status", [401, 403, 429])
async def test_a_site_that_turns_us_away_is_paused(db, tmp_path, status):
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, FakeSite(status=status), tmp_path)
    assert str(status) in (await paused(db))[SOURCE.slug]


def test_it_only_runs_by_name():
    assert BOISE.source_slug in ADAPTERS and BOISE.source_slug in BY_NAME_ONLY
