"""Violation code catalog: content files, loading, linking and the API."""

import shutil

import pytest
from conftest import pid

from klybite.ingest import violation_codes as vc

pytestmark = pytest.mark.anyio
SCOOTERS = "PFE-PR-3126760"


def test_content_files_are_valid():
    cat = vc.read()
    keys = {c.key for c in cat.categories}
    assert len(keys) == 11
    id_code, id_items, wa = cat.code_sets
    assert wa.code_set == "us-wa-2024" and wa.sources == (
        "us-wa-king-socrata-r878",
        "us-wa-king-socrata-vbyt",
    )
    assert wa.item_sources == (
        "us-wa-kitsap-foodscores",
        "us-wa-mason-inspect2go",
        "us-wa-pierce-accela",
        "us-wa-snohomish-envision",
        "us-wa-spokane-report",
        "us-wa-thurston-lookup",
        "us-wa-whitman-page",
        "us-wa-yakima-powerbi",
    )
    assert len(wa.codes) == 53
    assert {c.category for c in wa.codes} == keys  # every category is used
    by_code = {c.code: c for c in wa.codes}
    assert (by_code["0400"].severity, by_code["0400"].points) == ("critical", 25)
    assert by_code["4800"].severity == "non_critical"
    assert (id_code.code_set, len(id_code.codes)) == ("us-id-food-code", 342)
    assert [c.code for c in id_items.codes] == [f"{n:03d}" for n in range(1, 57)]
    assert {c.category for s in (id_code, id_items) for c in s.codes} <= keys


def test_copy_follows_the_style_rules():
    cat = vc.read()
    texts = [t for c in cat.categories for t in (c.label, c.blurb)]
    texts += [t for s in cat.code_sets for c in s.codes for t in (c.title, c.explanation)]
    for t in texts:
        assert t and "—" not in t and "–" not in t and ";" not in t, t


@pytest.mark.parametrize(
    ("edit", "error"),
    [
        (('category = "pests"', 'category = "bugs"', 1), "unknown category"),
        (('status = "llm_draft"\n', 'status = "maybe"\n', 1), "unknown status"),
        (('code = "0200"', 'code = "0100"', 1), "listed twice"),
        (('severity = "critical"', 'severity = "red"', 1), "unknown severity"),
    ],
)
def test_bad_content_is_refused(tmp_path, edit, error):
    shutil.copytree(vc.CONTENT, tmp_path, dirs_exist_ok=True)
    f = tmp_path / "us-wa-2024.toml"
    f.write_text(f.read_text(encoding="utf-8").replace(*edit), encoding="utf-8")
    with pytest.raises(ValueError, match=error):
        vc.read(tmp_path)


async def test_run_links_every_violation_and_reruns_change_nothing(api, db):
    # The api fixture already ran the pipeline, which loads the catalog.
    missing = await db.fetchval(
        "select count(*) from violation where native_code is not null and violation_code_id is null"
    )
    assert missing == 0
    assert await db.fetchval("select count(*) from violation_code") == 53 + 342 + 56
    again = await vc.load(db)
    assert again["violation_catalog_rows_written"] == 0 and again["violations_linked"] == 0
    assert again["violation_unknown_code_rate"] == 0.0


async def test_unknown_codes_are_reported(api, db):
    await db.execute(
        "update violation set native_code = '9999', violation_code_id = null "
        "where id = (select id from violation order by id limit 1)"
    )
    out = await vc.load(db)
    assert out["violation_codes_unknown"] == {"9999": 1}
    assert out["violation_unknown_code_rate"] > 0


async def test_approving_text_is_one_row(api, db, tmp_path):
    shutil.copytree(vc.CONTENT, tmp_path, dirs_exist_ok=True)
    f = tmp_path / "us-wa-2024.toml"
    s = f.read_text(encoding="utf-8")
    i = s.index('code = "0400"')
    s = s[:i] + s[i:].replace('status = "llm_draft"', 'status = "approved"', 1)
    f.write_text(s, encoding="utf-8")
    out = await vc.load(db, tmp_path)
    assert out["violation_catalog_rows_written"] == 1
    status = await db.fetchval(
        "select t.review_status from violation_code_text t join violation_code c "
        "on c.id = t.violation_code_id where c.code = '0400'"
    )
    assert status == "approved"


async def test_catalog_hides_drafts_by_default(api):
    r = await api.get("/v1/violation-codes")
    assert r.status_code == 200
    d = r.json()["data"]
    assert [c["key"] for c in d["categories"]][:2] == ["training", "staff_hygiene"]
    assert all(c["label"] is None and c["status"] == "draft" for c in d["categories"])
    hands = next(c for c in d["codes"] if c["code"] == "0400")
    assert hands == {
        "code_set": "us-wa-2024",
        "code": "0400",
        "severity": "critical",
        "default_points": 25.0,
        "category": "staff_hygiene",
        "official_text": "Hands washed as required",
        "plain": None,
    }

    r = await api.get("/v1/violation-codes", params={"include_drafts": "true"})
    d = r.json()["data"]
    assert d["categories"][0]["label"] == "Food safety training"
    hands = next(c for c in d["codes"] if c["code"] == "0400")
    assert hands["plain"]["status"] == "draft" and hands["plain"]["title"] == "Handwashing"

    none = await api.get("/v1/violation-codes", params={"code_set": "us-xx-1999"})
    assert none.json()["data"]["codes"] == []


async def test_violations_carry_their_category(api, db):
    p = await pid(db, SCOOTERS)
    page = (await api.get(f"/v1/places/{p}/inspections", params={"limit": 50})).json()["data"]
    viols = [v for i in page for v in i["violations"]]
    assert viols and all(v["code_set"] == "us-wa-2024" and v["category"] for v in viols)
    assert all(v["plain"] is None for v in viols)  # nothing approved yet

    await db.execute(
        "update violation_code_text set review_status = 'approved' where violation_code_id "
        "= (select id from violation_code where code = $1)",
        viols[0]["code"],
    )
    page = (await api.get(f"/v1/places/{p}/inspections", params={"limit": 50})).json()["data"]
    first = next(v for i in page for v in i["violations"] if v["code"] == viols[0]["code"])
    assert first["plain"]["title"]
