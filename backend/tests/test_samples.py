"""Saved API samples and the OpenAPI file, for frontend work."""

import json

import pytest
import test_export
from conftest import pid
from test_export import KC_POINT_ADDRESS, SCOOTERS

from klybite import samples

pytestmark = pytest.mark.anyio
loaded = test_export.loaded  # the same fixture: the export test data, loaded and geocoded

KC_POINT = (47.69, -122.32)  # King County address point for KC_POINT_ADDRESS
KC_ONLY = (47.5, -122.2)  # Scooters, which only King County GIS could place
PLACES = "select public_id, geocode_source, st_astext(geom::geometry) from establishment order by 1"


def test_openapi_file_is_current():
    saved = json.loads((samples.OUT / "openapi.json").read_text(encoding="utf-8"))
    assert saved == samples.openapi(), "The API changed. Run: uv run klybite-ingest openapi"


@pytest.mark.parametrize(
    "text",
    [
        '{"lat":47.69,"lng":-122.32,"source":"census"}',
        '["k1",47.69,-122.32,"A",4,0,"restaurant"]',
        '"https://maps.apple.com/directions?destination=47.690000,-122.320000"',
        '{"lat":47.690001,"lng":-122.319999}',
    ],
)
def test_leak_check_finds_coordinates_in_every_shape(text):
    assert samples.leaked(text, {KC_POINT}) == [KC_POINT]


def test_leak_check_ignores_other_numbers():
    assert samples.leaked('{"lat":47.7,"lng":-122.32,"metric":47.69}', {KC_POINT}) == []


async def test_samples_use_open_coordinates_and_change_nothing(loaded, tmp_path, monkeypatch):
    monkeypatch.delenv("KLYBITE_ACCOUNTS")  # has to work with accounts off
    db = loaded
    before = await db.fetch(PLACES)
    out = tmp_path / "samples"
    done = await samples.capture(db, out)
    assert await db.fetch(PLACES) == before

    index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    names = [s["name"] for s in index["samples"]]
    assert len(names) == len(set(names)) == done["samples"]
    assert {p.name for p in out.glob("*.json")} == {f"{n}.json" for n in names} | {"index.json"}
    files = {n: (out / f"{n}.json").read_text(encoding="utf-8") for n in names}
    bodies = {n: json.loads(t) for n, t in files.items()}
    assert {"pins", "place-no-location", "place-food-truck"} <= set(bodies)
    assert bodies["error-not-found"]["status"] == 404
    truck = bodies["place-food-truck"]["data"]
    assert truck["location"] is None and truck["type"] == "food_truck"
    assert bodies["place-no-location"]["data"]["location"] is None
    assert bodies["place-no-location"]["data"]["type"] != "food_truck"

    kc = await db.fetchval(
        "select public_id from establishment where address_line1 = $1", KC_POINT_ADDRESS
    )
    pins = {row[0]: row for row in bodies["pins"]["rows"]}
    assert kc in pins and (pins[kc][1], pins[kc][2]) != KC_POINT
    assert await pid(db, SCOOTERS) not in pins
    everything = "".join(json.dumps(b, separators=(",", ":")) for b in bodies.values())
    assert samples.leaked(everything, {KC_POINT, KC_ONLY}) == []
    assert '"source":"kc_' not in everything
    assert done["coordinates_left_out"] == 2


async def test_a_rebuild_replaces_old_files(loaded, tmp_path):
    out = tmp_path / "samples"
    out.mkdir()
    (out / "gone.json").write_text("{}")
    (out / "README.md").write_text("kept")
    await samples.capture(loaded, out)
    assert not (out / "gone.json").exists()
    assert (out / "README.md").read_text() == "kept"


async def test_a_rebuild_with_the_same_data_writes_the_same_bytes(loaded, tmp_path):
    first, second = tmp_path / "a", tmp_path / "b"
    await samples.capture(loaded, first)
    await samples.capture(loaded, second)
    names = sorted(p.name for p in first.glob("*.json"))
    assert names == sorted(p.name for p in second.glob("*.json"))
    for name in names:
        assert (first / name).read_bytes() == (second / name).read_bytes(), name
    status = json.loads((first / "status.json").read_text(encoding="utf-8"))
    assert status["checked_at"].endswith("T00:00:00Z")
