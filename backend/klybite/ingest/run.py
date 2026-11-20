"""One ingest run for one source: fetch, check, store raw, normalize, rate, log.

Every run gets a `source_run` row that's written before any work starts, so a failed
run is still on record. The data work happens in one transaction: either the whole
pull lands or none of it does.
"""

from __future__ import annotations

import json
import os
import subprocess
from collections import Counter
from datetime import date, datetime
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo

import asyncpg

from klybite import chains
from klybite.ingest import king, raw, violation_codes
from klybite.ingest.king import adapter as king_adapter
from klybite.ingest.normalize import normalize
from klybite.ingest.socrata import SocrataClient, SourceChanged, diff_columns
from klybite.ratings.store import rate_jurisdiction

MIN_ROW_RATIO = 0.5  # a pull with under half the rows of the last good one fails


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
        "inspection_result": king.INSPECTION_RESULTS,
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

    run_id = await conn.fetchval(
        "insert into source_run (source_id, status, code_version, watermark_from) "
        "values ($1, 'running', $2, $3) returning id",
        src["id"],
        code_version(),
        last["watermark_to"] if last else None,
    )
    counts: dict = {}
    quality: dict = {}
    status = "success"
    watermark = None
    try:
        drift = diff_columns(king.EXPECTED_COLUMNS, client.columns(king.DATASET_ID))
        quality["column_drift"] = str(drift)
        if drift.breaking:
            raise RunFailed(f"breaking column drift: {drift}")

        meta = client.metadata(king.DATASET_ID)
        watermark = str(meta.get("rowsUpdatedAt"))
        unchanged = not force and last is not None and last["watermark_to"] == watermark

        async with conn.transaction():
            if unchanged:
                counts["skipped"] = "source unchanged since the last run"
            else:
                try:
                    rows = client.fetch_all(king.DATASET_ID)
                except SourceChanged:
                    rows = client.fetch_all(king.DATASET_ID)
                    watermark = str(client.metadata(king.DATASET_ID).get("rowsUpdatedAt"))
                expected = client.count(king.DATASET_ID)
                if expected != len(rows):
                    raise RunFailed(f"got {len(rows)} rows, source says {expected}")
                if last and len(rows) < MIN_ROW_RATIO * last_rows:
                    raise RunFailed(f"row count fell from {last_rows} to {len(rows)}")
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
                await conn.execute(
                    "update source set last_success_at = now(), "
                    "last_source_data_at = to_timestamp($2::bigint) where id = $1",
                    src["id"],
                    int(watermark) if watermark and watermark.isdigit() else None,
                )

            # Ratings depend on today's date (windows, closures), so they run every time.
            rating_counts, rating_quality = await rate_jurisdiction(
                conn,
                jurisdiction_id=src["jurisdiction_id"],
                rating_system_id=src["native_rating_system_id"],
                as_of=as_of,
            )
            counts |= rating_counts
            counts |= await chains.assign(conn, src["jurisdiction_id"])
            quality["violation_codes"] = await violation_codes.load(conn)
            quality["ratings"] = rating_quality
            if not rating_quality.get("agreement_gate_passed", True):
                status = "partial"
            if unchanged:
                await conn.execute(
                    "update source set last_success_at = now() where id = $1", src["id"]
                )
    except Exception as e:
        await conn.execute(
            "update source_run set status = 'failed', finished_at = now(), error = $2, "
            "counts = $3, quality = $4 where id = $1",
            run_id,
            f"{type(e).__name__}: {e}"[:2000],
            json.dumps(counts),
            json.dumps(quality, default=str),
        )
        raise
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


ADAPTERS = {king.SOURCE_SLUG: run_king}
