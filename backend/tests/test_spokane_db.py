"""A Spokane County run against the database: points worked out by us, all the way to the API.
The county isn't on the site yet."""

from datetime import timedelta

import httpx
import pytest
from test_spokane import COLD, HANDS, HOT, LABELS, ROUTINE, TODAY, FakeSite, place, report, visit

from klybite import export
from klybite.ingest.boundaries import JURISDICTIONS
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, RunFailed, paused, run_small
from klybite.ingest.small import SourceShapeChanged
from klybite.ingest.spokane import SOURCE_SLUG, adapter

pytestmark = pytest.mark.anyio
AREA = "123 W Main AVE"
PLACES = [
    place("Sure Cafe", AREA, visit("03/01/2025", ROUTINE, HANDS), visit("09/01/2025")),
    place("Either Way Cafe", AREA, visit("03/01/2025", ROUTINE, COLD, LABELS), visit("09/01/2025")),
    place("Unclear Cafe", AREA, visit("03/01/2025", ROUTINE, HOT), visit("09/01/2025")),
    place("Once Cafe", AREA, visit("03/01/2025", ROUTINE, HOT)),
    *(place(f"Filler {n}", AREA) for n in range(6)),
]
REPORT = report(*PLACES)


@pytest.fixture(autouse=True)
def small_reports(monkeypatch):
    monkeypatch.setattr(adapter, "MIN_PLACES", 1)


async def run(db, root, answer=REPORT, today=TODAY, site=None, **kw):
    site = site or FakeSite(answer)
    return await run_small(
        db, source=adapter.SOURCE, client=site.client, root=root, today=today, **kw
    )


async def public_id(db, name) -> str:
    return await db.fetchval("select public_id from establishment where name = $1", name)


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    first = await run(db, tmp_path)
    c = first["counts"]
    assert first["status"] == "success"
    assert c["rows"] == c["inspections_new"] == c["raw_new"] == 13
    assert c["establishments_new"] == 10
    assert first["quality"]["unclear_points"] == 3
    c = (await run(db, tmp_path, report(*PLACES[::-1]), force=True))["counts"]
    for k in (
        "raw_new", "establishments_new", "establishments_updated", "inspections_new",
        "inspections_updated", "violations_new", "violations_updated", "violations_removed",
        "klybite_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k


async def test_letters(db, tmp_path):
    await run(db, tmp_path)
    rows = await db.fetch(
        "select e.name, r.tier, r.metric, r.override_reason from klybite_rating r "
        "join establishment e on e.id = r.establishment_id where e.name like '% Cafe'"
    )
    assert {r["name"]: tuple(r)[1:] for r in rows} == {
        "Sure Cafe": ("A", 5, None),
        "Either Way Cafe": ("A", None, None),  # 2.5 or 5
        "Unclear Cafe": ("UNRATED", None, "unclear_points"),  # 2.5 or 12.5
        "Once Cafe": ("NEW", None, None),
    }


async def test_the_api_keeps_our_points_apart_from_the_countys(api, db, tmp_path):
    await run(db, tmp_path)
    await db.execute("update source set active = true where slug = $1", SOURCE_SLUG)
    unclear = (await api.get(f"/v1/places/{await public_id(db, 'Unclear Cafe')}")).json()["data"]
    assert unclear["klybite_rating"]["override_reason"] == "unclear_points"
    sure = await public_id(db, "Sure Cafe")
    for i in (await api.get(f"/v1/places/{sure}/inspections")).json()["data"]:
        assert (i["score"], i["red_points"], i["blue_points"]) == (None, None, None)
    (county,) = [
        j
        for j in (await api.get("/v1/jurisdictions")).json()["data"]
        if j["slug"] == "us-wa-spokane"
    ]
    strict = county["strictness"]
    assert strict["routine_inspections"] == 13 and strict["avg_red_points"] is None
    assert strict["avg_violations"] is not None


async def test_a_place_missing_from_the_next_list_is_left_alone(db, tmp_path):
    await run(db, tmp_path)
    await run(db, tmp_path, report(*PLACES[1:]), today=TODAY + timedelta(days=30))
    status = "select status from establishment where name = 'Sure Cafe'"
    assert await db.fetchval(status) != "unknown"


async def test_it_asks_once_a_month(db, tmp_path):
    site = FakeSite(REPORT)
    await run(db, tmp_path, site=site)
    out = await run(db, tmp_path, site=site, today=TODAY + timedelta(days=29))
    assert out["counts"]["skipped"] and len(site.calls) == 1
    await run(db, tmp_path, site=site, today=TODAY + timedelta(days=30))
    assert len(site.calls) == 2


async def test_a_report_that_changed_stores_nothing(db, tmp_path):
    await run(db, tmp_path)
    with pytest.raises(SourceShapeChanged):
        await run(db, tmp_path, report(*PLACES, title="Pools"), force=True)
    with pytest.raises(RunFailed):  # far fewer than last time
        await run(db, tmp_path, report(*PLACES[:2]), force=True)
    assert await db.fetchval("select count(*) from inspection") == 13
    assert await paused(db) == {}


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
    # 17 and 21 have two codes each, and the report doesn't say which
    assert {(r["native_code"], r["code"]) for r in rows} == {
        ("06", "0600"),
        ("17", None),
        ("21", None),
        ("31", "3100"),
    }


async def test_the_county_is_loaded_but_not_public(api, db, tmp_path):
    assert SOURCE_SLUG in ADAPTERS and SOURCE_SLUG not in BY_NAME_ONLY
    assert "us-wa-spokane" in JURISDICTIONS
    await run(db, tmp_path / "raw")
    listed = (await api.get("/v1/jurisdictions")).json()["data"]
    assert "us-wa-spokane" not in [j["slug"] for j in listed]
    sure = await public_id(db, "Sure Cafe")
    assert (await api.get(f"/v1/places/{sure}")).status_code == 404
    assert (await api.get("/v1/search", params={"q": "sure cafe"})).json()["data"] == []
    done = await export.build_all(db, tmp_path / "out")
    assert "us-wa-spokane" not in [x["jurisdiction"] for x in done]
