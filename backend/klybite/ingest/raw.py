"""Raw store (F13).

Every fetched source record is hashed. Versions we haven't seen before are written
to a gzipped NDJSON file on disk and get a `raw_record` row pointing at their line.
Unchanged records only get their `last_seen_run` bumped. So the database keeps
hashes and pointers, and the disk keeps exactly what the source sent.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
from pathlib import Path
from uuid import UUID

import asyncpg


def canonical(record: dict) -> str:
    return json.dumps(record, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def content_hash(record: dict) -> str:
    return hashlib.sha256(canonical(record).encode()).hexdigest()


def raw_dir() -> Path:
    return Path(os.environ.get("KLYBITE_RAW_DIR", "data/raw"))


def write_blob(root: Path, rel: str, records: list[dict]) -> None:
    """Write records as gzipped NDJSON, one per line, atomically."""
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        for r in records:
            f.write(canonical(r) + "\n")
    tmp.replace(path)


def write_page(root: Path, rel: str, text: str) -> None:
    """Save a web page as we got it, gzipped."""
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wt", encoding="utf-8", newline="") as f:
        f.write(text)


def read_blob_line(root: Path, rel: str, line: int) -> dict:
    with gzip.open(root / rel, "rt", encoding="utf-8") as f:
        for i, text in enumerate(f):
            if i == line:
                return json.loads(text)
    raise IndexError(f"{rel} has no line {line}")


async def store(
    conn: asyncpg.Connection,
    *,
    root: Path,
    source_id: UUID,
    source_slug: str,
    run_id: UUID,
    run_date: str,
    records: list[tuple[str, dict]],
) -> tuple[dict[str, int], int]:
    """Store (record_id, record) pairs. Returns record_id -> raw_record.id, and how many were new.

    Record ids must be unique within one call.
    """
    hashed = [(rid, content_hash(rec), rec) for rid, rec in records]
    known = {
        (r["source_record_id"], r["content_hash"]): r["id"]
        for r in await conn.fetch(
            "select id, source_record_id, content_hash from raw_record where source_id = $1",
            source_id,
        )
    }
    new = [(rid, h, rec) for rid, h, rec in hashed if (rid, h) not in known]
    ids = {rid: known[(rid, h)] for rid, h, _ in hashed if (rid, h) in known}

    if ids:
        await conn.execute(
            "update raw_record set last_seen_run = $1 where id = any($2::bigint[])",
            run_id,
            list(ids.values()),
        )
    if new:
        rel = f"{source_slug}/{run_date}/{run_id}.ndjson.gz"
        write_blob(root, rel, [rec for _, _, rec in new])
        rows = await conn.fetch(
            """
            insert into raw_record (source_id, source_record_id, content_hash, blob_uri,
              blob_line, first_seen_run, last_seen_run)
            select $1, r.rid, r.h, $2, r.line, $3, $3
            from unnest($4::text[], $5::text[], $6::int[]) as r (rid, h, line)
            returning id, source_record_id
            """,
            source_id,
            rel,
            run_id,
            [rid for rid, _, _ in new],
            [h for _, h, _ in new],
            list(range(len(new))),
        )
        ids.update({r["source_record_id"]: r["id"] for r in rows})
    return ids, len(new)
