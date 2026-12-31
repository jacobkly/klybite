"""A Thurston County run against the database, and what the API says about it."""

import gzip
import json
from datetime import date, timedelta

import httpx
import pytest
from test_ingest_db import statuses
from test_thurston import FILLERS, FIXTURE, IN_FIXTURE, NOTE, TODAY, fillers, row, table

from klybite import export
from klybite.ingest.normalize import public_id
from klybite.ingest.polite import PoliteClient
from klybite.ingest.run import ADAPTERS, BY_NAME_ONLY, paused, run_thurston
from klybite.ingest.thurston import PAGE_URL, SOURCE_SLUG
from klybite.ingest.thurston.matches import Matches
from klybite.ingest.thurston.page import PageChanged

pytestmark = pytest.mark.anyio
PAGE = FIXTURE + fillers()
SAFURA, SAFURAS = "safura|1|6th ave se||", "safuras|1|6th ave se||"


class FakeSite:
    def __init__(self, html="", status=200):
        self.html, self.status, self.calls = html, status, []
        self.client = PoliteClient(
            client=httpx.Client(transport=httpx.MockTransport(self.handle)),
            sleep=lambda s: None,
        )

    def handle(self, request):
        self.calls.append(str(request.url))
        return httpx.Response(self.status, text=self.html)


async def run(db, root, html=PAGE, today=TODAY, site=None, **kw):
    kw.setdefault("matches", Matches())
    return await run_thurston(
        db, client=(site or FakeSite(html)).client, root=root, today=today, **kw
    )


async def keys(db) -> dict[str, str]:
    """Place key -> public id."""
    return {
        r["source_business_id"]: r["public_id"]
        for r in await db.fetch(
            "select l.source_business_id, e.public_id from establishment e "
            "join establishment_source_link l on l.establishment_id = e.id "
            "join source s on s.id = l.source_id where s.slug = $1",
            SOURCE_SLUG,
        )
    }


async def test_a_run_then_a_forced_rerun_changes_nothing(db, tmp_path):
    first = await run(db, tmp_path)
    c, q = first["counts"], first["quality"]
    total = IN_FIXTURE + FILLERS
    assert first["status"] == "success"
    assert c["rows"] == total + 2 and c["establishments_new"] == c["establishments"]
    assert c["inspections"] == c["inspections_new"] == c["raw_new"] == total
    # Cold and hot holding are two codes each, told apart by the points these records don't have
    assert q["violation_codes"]["violation_codes_unknown"] == {"21": 2, "17": 1}
    assert q["similar_names"] == [
        [
            "wagners bakery and deli|1013|capitol way s||",
            "wagners bakery and deli|1013|capitol way s||bakery",
        ],
        [
            "wetzels pretzels kiosk|625|black lake blvd||",
            "wetzels pretzels|625|black lake blvd sw||",
        ],
    ]
    stamp = await db.fetchval("select max(updated_at) from establishment")

    c = (await run(db, tmp_path, force=True))["counts"]
    for k in (
        "raw_new", "establishments_new", "establishments_updated", "establishments_joined",
        "inspections_new", "inspections_updated", "violations_new", "violations_updated",
        "violations_removed", "klybite_ratings_written", "trends_written",
    ):  # fmt: skip
        assert c[k] == 0, k
    assert await db.fetchval("select max(updated_at) from establishment") == stamp


async def test_a_newer_page_removes_no_places(db, tmp_path):
    older = fillers(90, "8/10/26")
    await run(db, tmp_path, older, today=date(2026, 8, 20))
    before = await keys(db)
    out = await run(db, tmp_path, PAGE + table("Made Up Cafe 1 - 1 Main St", row("12/21/26")))
    assert "establishments_unlisted" not in out["counts"]
    after = await keys(db)
    assert before.items() <= after.items() and len(before) == 90
    assert set((await statuses(db)).values()) == {"active"}
    # And back to a much smaller page, which is normal here
    later = TODAY + timedelta(days=30)
    await run(db, tmp_path, fillers(40, "1/20/27"), today=later)
    assert await keys(db) == after and set((await statuses(db)).values()) == {"active"}
    assert await db.fetchval("select count(*) from inspection") == 90 + 60 + 40


async def test_it_asks_once_a_week(db, tmp_path):
    site = FakeSite(PAGE)
    await run(db, tmp_path, site=site)
    assert site.calls == [PAGE_URL]
    out = await run(db, tmp_path, site=site, today=TODAY + timedelta(days=6))
    assert out["counts"]["skipped"] and len(site.calls) == 1
    out = await run(db, tmp_path, site=site, today=TODAY + timedelta(days=7))
    assert "skipped" not in out["counts"] and len(site.calls) == 2


async def test_a_page_that_changed_is_saved_but_not_stored(db, tmp_path, caplog):
    await run(db, tmp_path)
    before = await keys(db)
    broken = PAGE.replace("Red Points", "Priority Points")
    with pytest.raises(PageChanged):
        await run(db, tmp_path, broken, force=True)
    assert await keys(db) == before and await paused(db) == {}
    failed = await db.fetchrow("select * from source_run where status = 'failed'")
    assert "PageChanged" in failed["error"] and NOTE not in failed["error"] + caplog.text
    assert "Last good pull: 2026-12-28" in caplog.text
    saved = next(tmp_path.rglob(f"{failed['id']}.html.gz"))
    assert gzip.decompress(saved.read_bytes()).decode() == broken


@pytest.mark.parametrize("status", [401, 403, 429])
async def test_a_site_that_turns_us_away_is_paused(db, tmp_path, status):
    with pytest.raises(httpx.HTTPStatusError):
        await run(db, tmp_path, site=FakeSite(status=status))
    assert str(status) in (await paused(db))[SOURCE_SLUG]


async def test_notes_never_reach_the_tables(db, tmp_path):
    out = await run(db, tmp_path)
    assert "Made up note" not in json.dumps(out, default=str)
    for t in ("establishment", "inspection", "violation", "raw_record", "source_run"):
        n = await db.fetchval(f"select count(*) from {t} t where t::text like '%Made up note%'")
        assert n == 0, t


async def test_no_type_from_the_county_and_items_link_to_the_state_codes(db, tmp_path):
    await run(db, tmp_path)
    assert (
        await db.fetchval("select count(*) from inspection where inspection_type <> 'routine'") == 0
    )
    assert await db.fetchval("select count(native_inspection_type) from inspection") == 0
    rows = await db.fetch(
        "select v.native_code, v.points, c.code from violation v "
        "left join violation_code c on c.id = v.violation_code_id where v.points is not null"
    )
    assert rows and all(r["code"].startswith(r["native_code"]) for r in rows)


async def test_an_answer_puts_two_places_together_and_old_links_still_work(db, tmp_path):
    def page(*days):
        return fillers() + "".join(days)

    a = table("Safura - 1 6th Ave SE, Lacey", row("12/10/26"), row("12/20/26"))
    b = table("Safuras - 1 6th Ave SE, Lacey", row("12/01/26", "5", "0", "5", "#1 x"), row())
    out = await run(db, tmp_path, page(a, b))
    assert out["quality"]["similar_names"] == [[SAFURAS, SAFURA]]
    before = await keys(db)

    answer = Matches(same={SAFURAS: SAFURA})
    out = await run(db, tmp_path, page(a), force=True, matches=answer)
    assert out["counts"]["establishments_joined"] == 1
    assert out["quality"]["similar_names"] == []
    after = await keys(db)
    assert after[SAFURA] == after[SAFURAS] == before[SAFURA]
    visits = await db.fetch(
        "select i.source_inspection_id from inspection i join establishment e "
        "on e.id = i.establishment_id where e.public_id = $1 order by i.inspection_date",
        before[SAFURA],
    )
    assert [r[0] for r in visits] == [
        f"{SAFURA}|{d}" for d in ("2026-12-01", "2026-12-10", "2026-12-20")
    ]
    alias = (
        "select e.public_id from establishment_alias a "
        "join establishment e on e.id = a.establishment_id where a.public_id = $1"
    )
    assert await db.fetchval(alias, before[SAFURAS]) == before[SAFURA]

    # Typed the other way again, it's the same place
    c = (await run(db, tmp_path, page(b), force=True, matches=answer))["counts"]
    assert c["establishments_new"] == c["establishments_joined"] == c["inspections_new"] == 0
    assert (
        await db.fetchval(
            "select count(*) from inspection where source_inspection_id like 'safura%'"
        )
        == 3
    )


async def test_a_rebuild_with_the_answers_keeps_the_old_id_working(db, tmp_path):
    page = fillers() + table("Safura - 1 6th Ave SE", row())
    await run(db, tmp_path, page, matches=Matches(same={SAFURAS: SAFURA}))
    alias = await db.fetchval(
        "select e.public_id from establishment_alias a join establishment e "
        "on e.id = a.establishment_id where a.public_id = $1",
        public_id("us-wa-thurston", SAFURAS, set()),
    )
    assert alias == (await keys(db))[SAFURA]


async def test_the_site_says_the_county_only_posts_its_latest_inspections(api, db, tmp_path):
    assert SOURCE_SLUG in ADAPTERS and SOURCE_SLUG not in BY_NAME_ONLY
    await run(db, tmp_path / "t")
    listed = (await api.get("/v1/jurisdictions")).json()["data"]
    county = next(j for j in listed if j["slug"] == "us-wa-thurston")
    assert county["places"] > 0 and county["rated_places"] == 0
    assert [s["short_history"] for s in county["sources"]] == [True]
    pid = next(iter((await keys(db)).values()))
    place = (await api.get(f"/v1/places/{pid}")).json()["data"]
    assert place["source"]["short_history"] is True and place["klybite"]["tier"] == "NEW"
    assert not await db.fetchval("select full_list from source where slug = $1", SOURCE_SLUG)
    done = await export.build_all(db, tmp_path / "out")
    assert "us-wa-thurston" not in [x["jurisdiction"] for x in done]
