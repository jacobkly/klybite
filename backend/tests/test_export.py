"""Bulk export: what goes in the zip, which coordinates are allowed, and the download."""

import csv
import io
import zipfile

import pytest
from conftest import pid
from test_geocode import chain
from test_ingest_db import TODAY, all_rows, fake_client

from klybite import export
from klybite.ingest.geocode import geocode
from klybite.ingest.run import run_king

pytestmark = pytest.mark.anyio
SCOOTERS = "PFE-PR-3126760"
KC_POINT_ADDRESS = "8507 5TH AVE NE"  # placed by King County address points in chain()


def read(path, name):
    with zipfile.ZipFile(path) as z:
        text = z.read(name).decode()
    return text if name.endswith(".md") else list(csv.DictReader(io.StringIO(text)))


@pytest.fixture
async def loaded(db, tmp_path):
    await run_king(db, client=fake_client(all_rows()), root=tmp_path / "raw", today=TODAY)
    first = await geocode(db, providers=chain())
    assert first["asked"]["census_for_export"] == 1  # the place King County placed
    # A place only King County GIS could find. Its coordinate can't go in the export.
    await db.execute(
        """
        update establishment set address_line1 = 'NOWHERE AVE', geocode_source = 'kc_parcel',
          geom = st_setsrid(st_makepoint(-122.2, 47.5), 4326)
        where id = (select establishment_id from establishment_source_link
                    where source_business_id = $1)
        """,
        SCOOTERS,
    )
    return db


async def test_export_contents(loaded, tmp_path):
    db = loaded
    out = tmp_path / "export"
    stats = await export.build(db, "us-wa-king", out, today=TODAY)
    path = out / "us-wa-king.zip"
    assert stats["file"] == str(path) and not list(out.glob(".*.tmp"))
    with zipfile.ZipFile(path) as z:
        assert set(z.namelist()) == {
            "businesses.csv",
            "inspections.csv",
            "violations.csv",
            "feed_info.csv",
            "README.md",
        }

    places = {r["business_id"]: r for r in read(path, "businesses.csv")}
    assert len(places) == stats["places"] == 6
    inspections = read(path, "inspections.csv")
    assert (
        len(inspections)
        == stats["inspections"]
        == await db.fetchval("select count(*) from inspection")
    )
    violations = read(path, "violations.csv")
    assert (
        len(violations)
        == stats["violations"]
        == await db.fetchval("select count(*) from violation")
    )

    # King County GIS coordinates are swapped for Census ones, or left out
    kc_point = next(r for r in places.values() if r["address"] == KC_POINT_ADDRESS)
    assert kc_point["location_source"] == "census"
    assert kc_point["latitude"] and float(kc_point["latitude"]) != 47.69
    scooters = places[await pid(db, SCOOTERS)]
    assert scooters["latitude"] == scooters["longitude"] == scooters["location_source"] == ""
    assert stats["coordinates_left_out"] == 1
    trucks = [r for r in places.values() if r["type"] == "food_truck"]
    assert trucks and all(r["latitude"] == "" for r in trucks)
    assert {r["location_source"] for r in places.values()} == {"census", ""}
    assert stats["with_coordinates"] == 6 - len(trucks) - 1

    # Official results exactly as published, next to Klybite's own
    assert scooters["native_rating"] == "Needs To Improve"
    assert scooters["klybite_tier"] == "D" and scooters["source_business_ids"] == SCOOTERS
    one = next(i for i in inspections if i["inspection_id"] == "PFE-DARL1OPPK")
    row = await db.fetchrow(
        "select inspection_date, native_result, red_points from inspection "
        "where source_inspection_id = 'PFE-DARL1OPPK'"
    )
    assert one["date"] == row["inspection_date"].strftime("%Y%m%d")
    assert one["result"] == row["native_result"]
    assert float(one["red_points"]) == float(row["red_points"])
    assert {i["type"] for i in inspections} <= {
        "routine",
        "followup",
        "complaint",
        "initial",
        "consultation",
        "other",
    }
    texts = {v["description"] for v in violations}
    official = {r["original_text"] for r in await db.fetch("select original_text from violation")}
    assert texts == official

    readme = read(path, "README.md")
    assert "Public Health" in readme and "CC BY 4.0" in readme
    assert "—" not in readme and ";" not in readme  # plain copy

    # Same data, same day, same bytes
    before = path.read_bytes()
    await export.build(db, "us-wa-king", out, today=TODAY)
    assert path.read_bytes() == before


async def test_export_unknown_jurisdiction(db, tmp_path):
    with pytest.raises(ValueError):
        await export.build(db, "us-xx-nowhere", tmp_path)


async def test_export_download(api, db, tmp_path, monkeypatch):
    out = tmp_path / "export"
    monkeypatch.setenv("KLYBITE_EXPORT_DIR", str(out))
    missing = await api.get("/v1/export/us-wa-king.zip")
    assert missing.status_code == 404
    assert missing.headers["content-type"] == "application/problem+json"

    await export.build(db, "us-wa-king", today=TODAY)
    r = await api.get("/v1/export/us-wa-king.zip", headers={"Accept-Encoding": "gzip"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/zip"
    assert "content-encoding" not in r.headers or r.headers["content-encoding"] == "identity"
    assert zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert (await api.get("/v1/export/US_WA.zip")).status_code == 422
    assert (await api.get("/v1/export/..%2Fsecret.zip")).status_code in (404, 422)
