"""Which sources `klybite-ingest run` pulls."""

import sys

import pytest

from klybite.ingest import cli


class FakeConn:
    async def close(self):
        pass


@pytest.fixture
def run(monkeypatch):
    """Runs the command with fake sources. Returns the exit code and what was pulled."""
    pulled = []

    def adapter(slug):
        async def pull(conn, force=False):
            pulled.append(slug)
            return {"status": "success"}

        return pull

    async def connect(url):
        return FakeConn()

    async def nothing(conn):
        return {}

    async def on_hold(conn):
        return {"held": "the county asked us to stop"}

    monkeypatch.setenv("DATABASE_URL", "postgresql://unused")
    monkeypatch.setattr(cli.asyncpg, "connect", connect)
    monkeypatch.setattr(cli, "ADAPTERS", {s: adapter(s) for s in ("one", "two", "held", "three")})
    monkeypatch.setattr(cli, "geocode", nothing)
    monkeypatch.setattr(cli, "paused", on_hold)
    monkeypatch.setattr(cli.export, "build_all", nothing)

    def go(*args):
        monkeypatch.setattr(sys, "argv", ["klybite-ingest", "run", *args])
        with pytest.raises(SystemExit) as stop:
            cli.main()
        return stop.value.code, pulled

    return go


def test_runs_only_the_sources_it_was_given(run):
    assert run("one", "three") == (0, ["one", "three"])


def test_all_runs_every_source_that_is_not_paused(run):
    assert run("--all") == (0, ["one", "two", "three"])


def test_all_leaves_out_a_source_we_dont_show_yet(run, monkeypatch):
    monkeypatch.setattr(cli, "BY_NAME_ONLY", {"two"})
    assert run("--all") == (0, ["one", "three"])
    assert run("two") == (0, ["one", "three", "two"])


def test_a_paused_source_is_skipped_even_by_name(run, capsys):
    assert run("held", "--force") == (0, [])
    assert "the county asked us to stop" in capsys.readouterr().out


def test_a_wrong_name_stops_it_before_anything_is_pulled(run):
    assert run("one", "typo") == (2, [])


def test_needs_a_source_or_all(run):
    assert run() == (2, [])
