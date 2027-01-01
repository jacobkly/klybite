"""One ingest run for one source: fetch, check, store raw, normalize, rate, log.

Every run gets a `source_run` row that's written before any work starts, so a failed
run is still on record. The data work happens in one transaction: either the whole
pull lands or none of it does.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
from collections import Counter
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date, datetime, time, timedelta
from functools import partial
from pathlib import Path
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

import asyncpg

from klybite import chains
from klybite.ingest import (
    accela,
    envision,
    king,
    kitsap,
    mason,
    raw,
    thurston,
    violation_codes,
    yakima,
)
from klybite.ingest.accela import adapter as accela_adapter
from klybite.ingest.accela import crawl as accela_crawl
from klybite.ingest.accela.client import AccelaClient
from klybite.ingest.accela_permits import source as permits_source
from klybite.ingest.envision import adapter as envision_adapter
from klybite.ingest.envision import crawl
from klybite.ingest.envision.client import EnvisionClient
from klybite.ingest.king import adapter as king_adapter
from klybite.ingest.king import legacy
from klybite.ingest.kitsap import adapter as kitsap_adapter
from klybite.ingest.kitsap import crawl as kitsap_crawl
from klybite.ingest.mason import adapter as mason_adapter
from klybite.ingest.mason import crawl as mason_crawl
from klybite.ingest.mason.client import MasonClient
from klybite.ingest.normalize import normalize
from klybite.ingest.paragon import source as paragon_source
from klybite.ingest.polite import PoliteClient, refused
from klybite.ingest.small import CrawledSource, SmallSource
from klybite.ingest.socrata import SocrataClient, SourceChanged, diff_columns
from klybite.ingest.spokane import adapter as spokane_adapter
from klybite.ingest.thurston import adapter as thurston_adapter
from klybite.ingest.thurston import matches as thurston_matches
from klybite.ingest.whitman import adapter as whitman_adapter
from klybite.ingest.yakima import adapter as yakima_adapter
from klybite.ingest.yakima.client import YakimaClient
from klybite.ratings.store import rate_jurisdiction

log = logging.getLogger(__name__)

MIN_ROW_RATIO = 0.5  # a pull with under half the rows of the last good one fails
# So does one that drops more than this share of the places, unless it's only a few.
# King County drops about 4 places a day, so a catch-up after months still passes.
MAX_UNLISTED_RATIO = 0.1
MIN_UNLISTED_ALARM = 50
ACCELA_PULL_EVERY = timedelta(days=7)
ENVISION_PULL_EVERY = timedelta(days=7)
KITSAP_PULL_EVERY = timedelta(days=7)
MASON_PULL_EVERY = timedelta(days=7)
THURSTON_PULL_EVERY = timedelta(days=7)
YAKIMA_PULL_EVERY = timedelta(days=7)


class RunFailed(Exception):
    pass


def code_version() -> str:
    if v := os.environ.get("KLYBITE_CODE_VERSION"):
        return v
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, timeout=5
        )
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return "dev"


def local_today(tz: str) -> date:
    return datetime.now(ZoneInfo(tz)).date()


async def _source(conn: asyncpg.Connection, slug: str) -> asyncpg.Record:
    src = await conn.fetchrow(
        """
        select s.id, s.slug, s.adapter, s.native_rating_system_id, j.id as jurisdiction_id,
          j.slug as jurisdiction_slug, j.timezone
        from source s join jurisdiction j on j.id = s.jurisdiction_id
        where s.slug = $1
        """,
        slug,
    )
    if src is None:
        raise SystemExit(f"unknown source {slug}")
    return src


async def _last_success(conn: asyncpg.Connection, source_id: UUID) -> asyncpg.Record | None:
    return await conn.fetchrow(
        """
        select watermark_to, counts from source_run
        where source_id = $1 and status in ('success', 'partial') and counts ? 'rows'
        order by started_at desc limit 1
        """,
        source_id,
    )


async def paused(conn: asyncpg.Connection) -> dict[str, str]:
    """Sources nothing is pulled from right now, with why."""
    rows = await conn.fetch(
        "select slug, paused_reason from source where paused_reason is not null"
    )
    return {r["slug"]: r["paused_reason"] for r in rows}


async def set_pause(conn: asyncpg.Connection, slug: str, reason: str | None) -> None:
    """Pause a source, or start it again with no reason."""
    done = await conn.execute("update source set paused_reason = $2 where slug = $1", slug, reason)
    if done == "UPDATE 0":
        raise SystemExit(f"unknown source {slug}")


@asynccontextmanager
async def only_run(conn: asyncpg.Connection, slug: str) -> AsyncIterator[bool]:
    """Holds a source while it's pulled, so two scheduled jobs never ask a site for the same
    pages at once. False when another run has it. Postgres lets go if this one dies."""
    key = "(hashtext('ingest'), hashtext($1))"
    ours = await conn.fetchval(f"select pg_try_advisory_lock{key}", slug)
    try:
        yield ours
    finally:
        if ours and not conn.is_closed():
            await conn.execute(f"select pg_advisory_unlock{key}", slug)


async def _start_run(conn: asyncpg.Connection, source_id: UUID, last) -> UUID:
    return await conn.fetchval(
        "insert into source_run (source_id, status, code_version, watermark_from) "
        "values ($1, 'running', $2, $3) returning id",
        source_id,
        code_version(),
        last["watermark_to"] if last else None,
    )


async def _fail_run(conn, run_id: UUID, e: Exception, counts: dict, quality: dict) -> None:
    await conn.execute(
        "update source_run set status = 'failed', finished_at = now(), error = $2, "
        "counts = $3, quality = $4 where id = $1",
        run_id,
        f"{type(e).__name__}: {e}"[:2000],
        json.dumps(counts),
        json.dumps(quality, default=str),
    )


async def _finish_run(conn, run_id: UUID, status: str, watermark, counts: dict, quality: dict):
    await conn.execute(
        "update source_run set status = $2, finished_at = now(), watermark_to = $3, "
        "counts = $4, quality = $5 where id = $1",
        run_id,
        status,
        watermark,
        json.dumps(counts),
        json.dumps(quality, default=str),
    )
    return {"run_id": str(run_id), "status": status, "counts": counts, "quality": quality}


async def _mark_success(conn, source_id: UUID, watermark: str | None) -> None:
    await conn.execute(
        "update source set last_success_at = now(), "
        "last_source_data_at = to_timestamp($2::bigint) where id = $1",
        source_id,
        int(watermark) if watermark and watermark.isdigit() else None,
    )


def _fetch(client: SocrataClient, dataset_id: str, watermark: str) -> tuple[list[dict], str]:
    """Every row and the watermark they match. Pulls again once if the source
    refreshes partway through."""
    try:
        rows = client.fetch_all(dataset_id)
    except SourceChanged:
        rows = client.fetch_all(dataset_id)
        watermark = str(client.metadata(dataset_id).get("rowsUpdatedAt"))
    return rows, watermark


def _check_drop(rows: int, last_rows: int) -> None:
    if last_rows and rows < MIN_ROW_RATIO * last_rows:
        raise RunFailed(f"row count fell from {last_rows} to {rows}")


def _check_count(client: SocrataClient, dataset_id: str, rows: list, last_rows: int) -> None:
    expected = client.count(dataset_id)
    if expected != len(rows):
        raise RunFailed(f"got {len(rows)} rows, source says {expected}")
    _check_drop(len(rows), last_rows)


def _check_unlisted(counts: dict) -> None:
    """Hiding a lot of places at once is more likely a bad pull than real closures."""
    gone = counts["establishments_unlisted"]
    before = counts["establishments"] - counts["establishments_new"]
    before += gone - counts["establishments_relisted"]
    if gone > MIN_UNLISTED_ALARM and gone > MAX_UNLISTED_RATIO * before:
        raise RunFailed(
            f"{gone} of {before} places are missing from this pull. "
            "Use --force if the source really dropped them"
        )


async def _rate(conn, src, as_of: date, counts: dict, quality: dict) -> str:
    """Rebuild the jurisdiction's ratings. Returns the run status."""
    rating_counts, rating_quality = await rate_jurisdiction(
        conn,
        jurisdiction_id=src["jurisdiction_id"],
        # King's placard is the only official rating we also work out, to check our copy.
        rating_system_id=(
            src["native_rating_system_id"] if src["slug"] == king.SOURCE_SLUG else None
        ),
        as_of=as_of,
    )
    counts |= rating_counts
    quality["ratings"] = rating_quality
    return "success" if rating_quality.get("agreement_gate_passed", True) else "partial"


def king_quality(rows: list[dict]) -> dict:
    """Values outside the ones we've mapped. Warnings, not failures."""
    unknown: dict[str, Counter] = {
        "inspection_type": Counter(),
        "risk_category": Counter(),
        "violation_type": Counter(),
        "inspection_result": Counter(),
        "grade": Counter(),
        "classification": Counter(),
    }
    known = {
        "inspection_type": king.INSPECTION_TYPES,
        "risk_category": king.RISK_LEVELS,
        "violation_type": king.VIOLATION_TYPES,
        "inspection_result": king_adapter.RESULTS,
        "grade": king.GRADES,
        "classification": king_adapter.TYPES,
    }
    for r in rows:
        for f, ok in known.items():
            v = r.get(f)
            if v and v not in ok:
                unknown[f][v] += 1
    return {f: dict(c.most_common(10)) for f, c in unknown.items() if c}


async def run_king(
    conn: asyncpg.Connection,
    *,
    force: bool = False,
    client: SocrataClient | None = None,
    root: Path | None = None,
    today: date | None = None,
) -> dict:
    src = await _source(conn, king.SOURCE_SLUG)
    client = client or SocrataClient(king.DOMAIN, app_token=os.environ.get("SOCRATA_APP_TOKEN"))
    root = root or raw.raw_dir()
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])
    last_rows = json.loads(last["counts"])["rows"] if last else 0

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    watermark = None
    try:
        drift = diff_columns(king.EXPECTED_COLUMNS, client.columns(king.DATASET_ID))
        quality["column_drift"] = str(drift)
        if drift.breaking:
            raise RunFailed(f"breaking column drift: {drift}")

        watermark = str(client.metadata(king.DATASET_ID).get("rowsUpdatedAt"))
        unchanged = not force and last is not None and last["watermark_to"] == watermark

        async with conn.transaction():
            if unchanged:
                counts["skipped"] = "source unchanged since the last run"
            else:
                rows, watermark = _fetch(client, king.DATASET_ID, watermark)
                _check_count(client, king.DATASET_ID, rows, last_rows)
                counts["rows"] = len(rows)
                quality["unknown_values"] = king_quality(rows)

                ids = king_adapter.record_ids(rows)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=list(zip(ids, rows, strict=True)),
                )
                staged = king_adapter.parse(rows, ids)
                counts["establishments"] = len(staged)
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=src["native_rating_system_id"],
                    as_of=as_of,
                    staged=staged,
                    raw_ids=raw_ids,
                )
                if not force:
                    _check_unlisted(counts)
                await _mark_success(conn, src["id"], watermark)

            # Ratings depend on today's date (windows, closures), so they run every time.
            status = await _rate(conn, src, as_of, counts, quality)
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            if unchanged:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


async def run_king_legacy(
    conn: asyncpg.Connection,
    *,
    force: bool = False,
    client: SocrataClient | None = None,
    root: Path | None = None,
    today: date | None = None,
) -> dict:
    """History before 2021 from the frozen legacy dataset. See king/legacy.py.

    It only adds inspections to places the current dataset has, so the current
    source has to have run first.
    """
    src = await _source(conn, legacy.SOURCE_SLUG)
    cur = await _source(conn, king.SOURCE_SLUG)
    client = client or SocrataClient(king.DOMAIN, app_token=os.environ.get("SOCRATA_APP_TOKEN"))
    root = root or raw.raw_dir()
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])
    last_rows = json.loads(last["counts"])["rows"] if last else 0

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    status = "success"
    watermark = None
    try:
        if await _last_success(conn, cur["id"]) is None:
            raise RunFailed(f"run {king.SOURCE_SLUG} first. History attaches to its places")
        drift = diff_columns(legacy.EXPECTED_COLUMNS, client.columns(legacy.DATASET_ID))
        quality["column_drift"] = str(drift)
        if drift.breaking:
            raise RunFailed(f"breaking column drift: {drift}")

        watermark = str(client.metadata(legacy.DATASET_ID).get("rowsUpdatedAt"))
        unchanged = not force and last is not None and last["watermark_to"] == watermark

        async with conn.transaction():
            if unchanged:
                # The dataset is frozen, so this is every run after the first.
                counts["skipped"] = "source unchanged since the last run"
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
            else:
                rows, watermark = _fetch(client, legacy.DATASET_ID, watermark)
                _check_count(client, legacy.DATASET_ID, rows, last_rows)
                counts["rows"] = len(rows)
                rows = [r for r in rows if legacy.usable(r)]
                counts["rows_unusable"] = counts["rows"] - len(rows)

                ids = legacy.record_ids(rows)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=list(zip(ids, rows, strict=True)),
                )
                counts |= await legacy.crosswalk(
                    conn,
                    rows,
                    legacy_source_id=src["id"],
                    current_source_id=cur["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                )

                # From the cutover on, and for any visit the current dataset also has,
                # the current dataset wins.
                in_current = {
                    r["source_inspection_id"]
                    for r in await conn.fetch(
                        "select source_inspection_id from inspection where source_id = $1",
                        cur["id"],
                    )
                }
                keep = [
                    (rid, legacy.adapt(r))
                    for rid, r in zip(ids, rows, strict=True)
                    if date.fromisoformat(r["inspection_date"][:10]) < legacy.CUTOVER
                    and legacy.SERIAL_PREFIX + r["inspection_serial_num"] not in in_current
                ]
                counts["rows_before_cutover"] = len(keep)
                quality["unknown_values"] = king_quality([r for _, r in keep])
                staged = king_adapter.parse([r for _, r in keep], [rid for rid, _ in keep])
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=None,  # this dataset's grade isn't the placard
                    as_of=as_of,
                    staged=staged,
                    raw_ids=raw_ids,
                    link_only=True,
                )
                await _mark_success(conn, src["id"], watermark)

                # Older inspections can change the reproduced placard.
                status = await _rate(conn, cur, as_of, counts, quality)
                quality["violation_codes"] = await violation_codes.load(conn)
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


async def run_envision(
    conn: asyncpg.Connection,
    *,
    portal: envision.Portal,
    force: bool = False,
    client: EnvisionClient | None = None,
    root: Path | None = None,
    today: date | None = None,
) -> dict:
    """A county whose site runs on EnvisionConnect. See envision/SCHEMA.md.

    The site has no file to download, so a pull walks the search. It runs once a week,
    and the days between only rebuild the ratings. Each place is saved as it's fetched,
    so a pull that stops partway picks up where it left off next time.

    If the site turns us away, the source is paused until a person starts it again.
    """
    src = await _source(conn, portal.source_slug)
    client = client or EnvisionClient(portal)
    root = root or raw.raw_dir()
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])
    last_rows = json.loads(last["counts"])["rows"] if last else 0

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    watermark = last["watermark_to"] if last else None  # the day of the last pull
    try:
        recent = (
            not force
            and last is not None
            and as_of < date.fromisoformat(watermark) + ENVISION_PULL_EVERY
        )
        if recent:
            counts["skipped"] = f"pulled on {watermark}, next pull is a week later"
        else:
            # All the slow requests happen before the transaction opens.
            saved = root / src["slug"]
            listing = crawl.saved_listing(client, saved / "listing.json", as_of, fresh=force)
            places, fetched = crawl.fetch_places(
                client, listing.places.values(), saved / "places", as_of
            )
            counts |= {
                "facilities": len(places),
                "facilities_fetched": fetched,
                "searches": listing.searches,
            }
            quality["listing_gaps"] = len(listing.gaps)

        async with conn.transaction():
            if not recent:
                staged, found = envision_adapter.parse(places, portal)
                quality |= found.as_dict()
                counts["rows"] = counts["establishments"] = len(staged)
                _check_drop(len(staged), last_rows)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=envision_adapter.raw_records(places),
                )
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=src["native_rating_system_id"],
                    as_of=as_of,
                    staged=staged,
                    raw_ids=raw_ids,
                )
                if not force:
                    _check_unlisted(counts)
                watermark = as_of.isoformat()
                newest = max(
                    (i.inspection_date for e in staged for i in e.inspections), default=None
                )
                await _mark_success(conn, src["id"], _epoch(newest, as_of, src["timezone"]))

            status = await _rate(conn, src, as_of, counts, quality)
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            if recent:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        if refused(e):
            await set_pause(conn, src["slug"], f"The site turned us away on {as_of}: {e}")
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


async def run_kitsap(
    conn: asyncpg.Connection,
    *,
    force: bool = False,
    client: PoliteClient | None = None,
    root: Path | None = None,
    today: date | None = None,
) -> dict:
    """Kitsap County: one request for the list of places, then one page for each.
    See kitsap/SCHEMA.md.

    It runs once a week, and the days between only rebuild the ratings. Each place is saved
    as it's fetched, so a pull that stops partway picks up where it left off next time.

    If the site turns us away, the source is paused until a person starts it again.
    """
    src = await _source(conn, kitsap.SOURCE_SLUG)
    client = client or PoliteClient(delay=kitsap_crawl.DELAY)
    root = root or raw.raw_dir()
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])
    last_rows = json.loads(last["counts"])["rows"] if last else 0

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    watermark = last["watermark_to"] if last else None  # the day of the last pull
    try:
        recent = (
            not force
            and last is not None
            and as_of < date.fromisoformat(watermark) + KITSAP_PULL_EVERY
        )
        if recent:
            counts["skipped"] = f"pulled on {watermark}, next pull is a week later"
        else:
            # All the slow requests happen before the transaction opens.
            listing = kitsap_crawl.list_places(client)
            _check_drop(len(listing), last_rows)
            places, fetches = kitsap_crawl.fetch_places(
                client, listing, root / src["slug"] / "places", as_of
            )
            counts |= {"places": len(places)} | fetches

        async with conn.transaction():
            if not recent:
                staged, found = kitsap_adapter.parse(places, as_of)
                quality |= found.as_dict()
                counts["rows"] = counts["establishments"] = len(staged)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=kitsap_adapter.raw_records(places),
                )
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=src["native_rating_system_id"],
                    as_of=as_of,
                    staged=staged,
                    raw_ids=raw_ids,
                )
                if not force:
                    _check_unlisted(counts)
                watermark = as_of.isoformat()
                newest = max(
                    (i.inspection_date for e in staged for i in e.inspections), default=None
                )
                await _mark_success(conn, src["id"], _epoch(newest, as_of, src["timezone"]))

            status = await _rate(conn, src, as_of, counts, quality)
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            if recent:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        if refused(e):
            await set_pause(conn, src["slug"], f"The site turned us away on {as_of}: {e}")
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


async def run_mason(
    conn: asyncpg.Connection,
    *,
    force: bool = False,
    client: MasonClient | None = None,
    root: Path | None = None,
    today: date | None = None,
) -> dict:
    """Mason County: a search per letter for the list of places, then the inspections of each
    place and the PDF report of each inspection with points. See mason/SCHEMA.md.

    It runs once a week, and the days between only rebuild the ratings. Each place is saved
    as it's fetched, so a pull that stops partway picks up where it left off next time.

    If the site turns us away, the source is paused until a person starts it again.
    """
    src = await _source(conn, mason.SOURCE_SLUG)
    client = client or MasonClient()
    root = root or raw.raw_dir()
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])
    last_rows = json.loads(last["counts"])["rows"] if last else 0

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    watermark = last["watermark_to"] if last else None  # the day of the last pull
    try:
        recent = (
            not force
            and last is not None
            and as_of < date.fromisoformat(watermark) + MASON_PULL_EVERY
        )
        if recent:
            counts["skipped"] = f"pulled on {watermark}, next pull is a week later"
        else:
            # All the slow requests happen before the transaction opens.
            listing = mason_crawl.list_places(client)
            _check_drop(len(listing), last_rows)
            crawl = mason_crawl.Crawl(client, root / src["slug"] / "places", as_of)
            places = crawl.places(listing)
            counts |= {"places": len(places)} | crawl.counts

        async with conn.transaction():
            if not recent:
                staged, found = mason_adapter.parse(places, as_of)
                quality |= found.as_dict()
                counts["rows"] = counts["establishments"] = len(staged)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=mason_adapter.raw_records(places),
                )
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=src["native_rating_system_id"],
                    as_of=as_of,
                    staged=staged,
                    raw_ids=raw_ids,
                )
                if not force:
                    _check_unlisted(counts)
                watermark = as_of.isoformat()
                newest = max(
                    (i.inspection_date for e in staged for i in e.inspections), default=None
                )
                await _mark_success(conn, src["id"], _epoch(newest, as_of, src["timezone"]))

            status = await _rate(conn, src, as_of, counts, quality)
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            if recent:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        if refused(e):
            await set_pause(conn, src["slug"], f"The site turned us away on {as_of}: {e}")
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


async def run_thurston(
    conn: asyncpg.Connection,
    *,
    force: bool = False,
    client: PoliteClient | None = None,
    root: Path | None = None,
    today: date | None = None,
    matches: thurston_matches.Matches | None = None,
) -> dict:
    """Thurston County's look-up page. See thurston/SCHEMA.md.

    One request, once a week. The page only holds the last month or so, so nothing here
    treats a missing place as gone, and the page has its own checks instead of the ones that
    compare with the last pull. The whole page is saved before any of them, so a pull that
    fails can still be read later.

    If the site turns us away, the source is paused until a person starts it again.
    """
    src = await _source(conn, thurston.SOURCE_SLUG)
    client = client or PoliteClient(delay=10, retries=3)
    root = root or raw.raw_dir()
    matches = thurston_matches.read() if matches is None else matches
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    watermark = last["watermark_to"] if last else None  # the day of the last pull
    try:
        recent = (
            not force
            and last is not None
            and as_of < date.fromisoformat(watermark) + THURSTON_PULL_EVERY
        )
        if recent:
            counts["skipped"] = f"pulled on {watermark}, next pull is a week later"
        else:
            html = client.get_text(thurston.PAGE_URL)
            raw.write_page(root, f"{src['slug']}/{as_of}/{run_id}.html.gz", html)
            pull = thurston_adapter.parse(html, as_of, matches)
            quality |= pull.quality.as_dict()

        async with conn.transaction():
            if not recent:
                counts["rows"] = pull.quality.rows
                counts["establishments"] = len(pull.staged)
                counts["inspections"] = len(pull.raw_records)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=pull.raw_records,
                )
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=src["native_rating_system_id"],
                    as_of=as_of,
                    staged=pull.staged,
                    raw_ids=raw_ids,
                )
                counts["establishments_joined"] = await thurston_matches.join(
                    conn,
                    source_id=src["id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    matches=matches,
                )
                known = await conn.fetch(
                    "select source_business_id from establishment_source_link where source_id = $1",
                    src["id"],
                )
                quality["similar_names"] = thurston_matches.unanswered(
                    (r["source_business_id"] for r in known), pull.keys, matches
                )
                watermark = as_of.isoformat()
                newest = max(i.inspection_date for e in pull.staged for i in e.inspections)
                await _mark_success(conn, src["id"], _epoch(newest, as_of, src["timezone"]))

            status = await _rate(conn, src, as_of, counts, quality)
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            if recent:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        log.warning(
            "%s failed. Last good pull: %s. Inspections leave the page after about a month, "
            "and ones we miss are gone for good",
            src["slug"],
            last["watermark_to"] if last else "never",
        )
        if refused(e):
            await set_pause(conn, src["slug"], f"The site turned us away on {as_of}: {e}")
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


async def run_yakima(
    conn: asyncpg.Connection,
    *,
    force: bool = False,
    client: YakimaClient | None = None,
    root: Path | None = None,
    today: date | None = None,
    matches: thurston_matches.Matches | None = None,
) -> dict:
    """Yakima County's Power BI report. See yakima/SCHEMA.md.

    About four requests, once a week. The county gives places no ID, so look-alikes are joined
    the way Thurston's are, and a missing place isn't treated as gone. The whole table is saved
    before any check, so a pull that fails can still be read later.

    If the site turns us away, the source is paused until a person starts it again.
    """
    src = await _source(conn, yakima.SOURCE_SLUG)
    client = client or YakimaClient()
    root = root or raw.raw_dir()
    matches = thurston_matches.read(yakima.MATCHES) if matches is None else matches
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])
    last_rows = json.loads(last["counts"])["rows"] if last else 0

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    watermark = last["watermark_to"] if last else None  # the day of the last pull
    try:
        recent = (
            not force
            and last is not None
            and as_of < date.fromisoformat(watermark) + YAKIMA_PULL_EVERY
        )
        if recent:
            counts["skipped"] = f"pulled on {watermark}, next pull is a week later"
        else:
            table = client.rows()
            raw.write_page(root, f"{src['slug']}/{as_of}/{run_id}.json.gz", json.dumps(table))
            pull = yakima_adapter.parse(table, as_of, matches)
            quality |= pull.quality.as_dict()
            _check_drop(pull.quality.rows, last_rows)

        async with conn.transaction():
            if not recent:
                counts["rows"] = pull.quality.rows
                counts["establishments"] = len(pull.staged)
                counts["inspections"] = len(pull.raw_records)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=pull.raw_records,
                )
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=src["native_rating_system_id"],
                    as_of=as_of,
                    staged=pull.staged,
                    raw_ids=raw_ids,
                )
                counts["establishments_joined"] = await thurston_matches.join(
                    conn,
                    source_id=src["id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    matches=matches,
                )
                known = await conn.fetch(
                    "select source_business_id from establishment_source_link where source_id = $1",
                    src["id"],
                )
                quality["similar_names"] = thurston_matches.unanswered(
                    (r["source_business_id"] for r in known), pull.keys, matches
                )
                watermark = as_of.isoformat()
                newest = max(i.inspection_date for e in pull.staged for i in e.inspections)
                await _mark_success(conn, src["id"], _epoch(newest, as_of, src["timezone"]))

            status = await _rate(conn, src, as_of, counts, quality)
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            if recent:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        if refused(e):
            await set_pause(conn, src["slug"], f"The site turned us away on {as_of}: {e}")
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


async def run_small(
    conn: asyncpg.Connection,
    *,
    source: SmallSource,
    force: bool = False,
    client: PoliteClient | None = None,
    root: Path | None = None,
    today: date | None = None,
) -> dict:
    """Any county whose whole list comes in a few requests. See small.py.

    The answer is saved before it's read, so a pull that fails can still be looked at later.
    """

    def get(root: Path, as_of: date, run_id: UUID) -> tuple[Any, dict]:
        answer = source.fetch(client or PoliteClient(delay=source.delay))
        raw.write_page(root, f"{source.slug}/{as_of}/{run_id}.json.gz", json.dumps(answer))
        return answer, {}

    return await _run(conn, source=source, get=get, force=force, root=root, today=today)


async def run_crawled(
    conn: asyncpg.Connection,
    *,
    source: CrawledSource,
    force: bool = False,
    client: PoliteClient | None = None,
    root: Path | None = None,
    today: date | None = None,
) -> dict:
    """Any source that needs a page for each place. See small.py.

    Each place is saved as it's fetched. A pull that stops partway picks up where it left off,
    and nothing reaches the database until the whole area is in.
    """

    def get(root: Path, as_of: date, run_id: UUID) -> tuple[Any, dict]:
        return source.crawl(client or source.client(), root / source.slug, as_of, force)

    return await _run(conn, source=source, get=get, force=force, root=root, today=today)


async def _run(
    conn: asyncpg.Connection,
    *,
    source: SmallSource | CrawledSource,
    get: Callable[[Path, date, UUID], tuple[Any, dict]],
    force: bool,
    root: Path | None,
    today: date | None,
) -> dict:
    """What `run_small` and `run_crawled` share. `get` does all the requests, before the
    transaction opens. If the site turns us away, the source is paused until a person starts it
    again.
    """
    src = await _source(conn, source.slug)
    root = root or raw.raw_dir()
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])
    last_rows = json.loads(last["counts"])["rows"] if last else 0

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    watermark = last["watermark_to"] if last else None  # the day of the last pull
    try:
        recent = (
            not force and last is not None and as_of < date.fromisoformat(watermark) + source.every
        )
        if recent:
            counts["skipped"] = (
                f"pulled on {watermark}, next pull is {source.every.days} days later"
            )
        else:
            answer, found = get(root, as_of, run_id)
            counts |= found
            pull = source.parse(answer, as_of)
            quality |= pull.quality
            _check_drop(len(pull.raw_records), last_rows)

        async with conn.transaction():
            if not recent:
                counts["rows"] = len(pull.raw_records)
                counts["inspections"] = sum(len(e.inspections) for e in pull.staged)
                counts["establishments"] = len(pull.staged)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=pull.raw_records,
                )
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=src["native_rating_system_id"],
                    as_of=as_of,
                    staged=pull.staged,
                    raw_ids=raw_ids,
                )
                if not force and "establishments_unlisted" in counts:
                    _check_unlisted(counts)
                watermark = as_of.isoformat()
                newest = max(
                    (i.inspection_date for e in pull.staged for i in e.inspections), default=None
                )
                await _mark_success(conn, src["id"], _epoch(newest, as_of, src["timezone"]))

            status = await _rate(conn, src, as_of, counts, quality)
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            if recent:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        if refused(e):
            await set_pause(conn, src["slug"], f"The site turned us away on {as_of}: {e}")
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


async def run_accela(
    conn: asyncpg.Connection,
    *,
    force: bool = False,
    client: AccelaClient | None = None,
    root: Path | None = None,
    today: date | None = None,
) -> dict:
    """Pierce County's permit site. See accela/SCHEMA.md.

    A pull reads a page for each place and a PDF for each routine inspection, 10 seconds
    apart, so the first one takes about two days. It works like `run_envision`: each place is
    saved as it's fetched, a pull that stops partway picks up where it left off, and nothing
    reaches the database until the whole county is in.

    If the site turns us away, the source is paused until a person starts it again.
    """
    src = await _source(conn, accela.SOURCE_SLUG)
    client = client or AccelaClient()
    root = root or raw.raw_dir()
    as_of = today or local_today(src["timezone"])
    last = await _last_success(conn, src["id"])
    last_rows = json.loads(last["counts"])["rows"] if last else 0

    run_id = await _start_run(conn, src["id"], last)
    counts: dict = {}
    quality: dict = {}
    watermark = last["watermark_to"] if last else None  # the day of the last pull
    try:
        recent = (
            not force
            and last is not None
            and as_of < date.fromisoformat(watermark) + ACCELA_PULL_EVERY
        )
        if recent:
            counts["skipped"] = f"pulled on {watermark}, next pull is a week later"
        else:
            # All the slow requests happen before the transaction opens.
            saved = root / src["slug"]
            listing = accela_crawl.saved_listing(client, saved / "listing.json", as_of, fresh=force)
            crawler = accela_crawl.Crawl(client, saved / "places", as_of)
            places = crawler.places(accela_adapter.permits(listing))
            counts |= crawler.counts

        async with conn.transaction():
            if not recent:
                staged, found = accela_adapter.parse(listing, places)
                quality |= found.as_dict()
                counts["rows"] = counts["establishments"] = len(staged)
                _check_drop(len(staged), last_rows)
                raw_ids, counts["raw_new"] = await raw.store(
                    conn,
                    root=root,
                    source_id=src["id"],
                    source_slug=src["slug"],
                    run_id=run_id,
                    run_date=as_of.isoformat(),
                    records=accela_adapter.raw_records(listing, places),
                )
                counts |= await normalize(
                    conn,
                    source_id=src["id"],
                    jurisdiction_id=src["jurisdiction_id"],
                    jurisdiction_slug=src["jurisdiction_slug"],
                    rating_system_id=src["native_rating_system_id"],
                    as_of=as_of,
                    staged=staged,
                    raw_ids=raw_ids,
                )
                if not force:
                    _check_unlisted(counts)
                watermark = as_of.isoformat()
                newest = max(
                    (i.inspection_date for e in staged for i in e.inspections), default=None
                )
                await _mark_success(conn, src["id"], _epoch(newest, as_of, src["timezone"]))

            status = await _rate(conn, src, as_of, counts, quality)
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            if recent:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await _fail_run(conn, run_id, e, counts, quality)
        if refused(e):
            await set_pause(conn, src["slug"], f"The site turned us away on {as_of}: {e}")
        raise
    return await _finish_run(conn, run_id, status, watermark, counts, quality)


def _epoch(day: date | None, today: date, tz: str) -> str | None:
    """The start of the newest inspection day, as the source's own "last updated"."""
    if day is None:
        return None
    return str(int(datetime.combine(min(day, today), time(), ZoneInfo(tz)).timestamp()))


CRAWLED = (*paragon_source.SOURCES, *permits_source.SOURCES)

# Order matters for `run --all`: the legacy history attaches to the current source's places,
# and a first load from an EnvisionConnect site takes hours, so those go last.
ADAPTERS = {
    king.SOURCE_SLUG: run_king,
    legacy.SOURCE_SLUG: run_king_legacy,
    envision.SNOHOMISH.source_slug: partial(run_envision, portal=envision.SNOHOMISH),
    thurston.SOURCE_SLUG: run_thurston,
    kitsap.SOURCE_SLUG: run_kitsap,
    mason.SOURCE_SLUG: run_mason,
    yakima.SOURCE_SLUG: run_yakima,
    whitman_adapter.SOURCE.slug: partial(run_small, source=whitman_adapter.SOURCE),
    spokane_adapter.SOURCE.slug: partial(run_small, source=spokane_adapter.SOURCE),
    accela.SOURCE_SLUG: run_accela,
    **{s.slug: partial(run_crawled, source=s) for s in CRAWLED},
}
# Left out of `run --all`. Their first download takes hours or days, and we don't show them
# until then.
BY_NAME_ONLY = {accela.SOURCE_SLUG, *(s.slug for s in CRAWLED)}
