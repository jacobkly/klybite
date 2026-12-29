"""The answers in matches.toml, and putting two places together in the database."""

from __future__ import annotations

import tomllib
from collections.abc import Iterable
from dataclasses import dataclass, field
from itertools import combinations
from pathlib import Path
from uuid import UUID

import asyncpg

from klybite.ingest.normalize import public_id
from klybite.ingest.thurston.place import similar

FILE = Path(__file__).with_name("matches.toml")


@dataclass(frozen=True)
class Matches:
    same: dict[str, str] = field(default_factory=dict)  # other key -> the key we keep
    different: frozenset[frozenset[str]] = frozenset()

    def key(self, key: str) -> str:
        return self.same.get(key, key)


def read(path: Path = FILE) -> Matches:
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    same: dict[str, str] = {}
    for m in data.get("same", []):
        for k in m["also"]:
            if k in same or k == m["keep"]:
                raise ValueError(f"{path.name}: {k} is listed twice")
            same[k] = m["keep"]
    pairs = [frozenset(p) for m in data.get("different", []) for p in combinations(m["keys"], 2)]
    keys = [*same, *same.values(), *(k for p in pairs for k in p)]
    if bad := [k for k in keys if k.count("|") != 4]:
        raise ValueError(f"{path.name}: not a place key: {bad[0]}")
    if chained := set(same) & set(same.values()):
        raise ValueError(f"{path.name}: {min(chained)} is both kept and joined")
    return Matches(same, frozenset(pairs))


def unanswered(known: Iterable[str], fresh: Iterable[str], matches: Matches) -> list[list[str]]:
    """Look-alikes nobody has answered yet, for a person to read."""
    known = {matches.key(k) for k in known}
    fresh = {matches.key(k) for k in fresh}
    return [list(p) for p in similar(known, fresh) if frozenset(p) not in matches.different]


async def join(
    conn: asyncpg.Connection,
    *,
    source_id: UUID,
    jurisdiction_slug: str,
    matches: Matches,
) -> int:
    """Put places we already have together when the file says they're one. Returns how many
    were joined. Run it before the ratings are rebuilt.

    The inspections move over under the kept key. Where both have one on the same day it's one
    record typed twice, so the kept place's stays. The joined place's public ID turns into an
    alias, also on a fresh database, so a saved link never breaks.
    """
    links = {
        r["source_business_id"]: r["establishment_id"]
        for r in await conn.fetch(
            "select source_business_id, establishment_id from establishment_source_link "
            "where source_id = $1",
            source_id,
        )
    }
    joined = 0
    for other, keep in matches.same.items():
        to = links.get(keep)
        if to is None:
            continue
        old = links.get(other)
        if old is not None and old != to:
            await _move(conn, source_id, old, to, other, keep)
            joined += 1
        await conn.execute(
            "insert into establishment_alias (public_id, establishment_id, reason) "
            "select $1, $2, 'merge' where not exists "
            "(select 1 from establishment where public_id = $1) on conflict do nothing",
            public_id(jurisdiction_slug, other, set()),
            to,
        )
    return joined


async def _move(conn, source_id: UUID, old: UUID, to: UUID, other: str, keep: str) -> None:
    # Ids are "<key>|<date>", see adapter.py
    await conn.execute(
        """
        update inspection i set establishment_id = $3,
          source_inspection_id = $5 || substr(i.source_inspection_id, length($4) + 1)
        where i.source_id = $1 and i.establishment_id = $2 and not exists (
          select 1 from inspection k where k.source_id = $1 and k.source_inspection_id
            = $5 || substr(i.source_inspection_id, length($4) + 1))
        """,
        source_id, old, to, other, keep,
    )  # fmt: skip
    await conn.execute(
        "delete from violation v using inspection i "
        "where v.inspection_id = i.id and i.establishment_id = $1",
        old,
    )
    await conn.execute("delete from inspection where establishment_id = $1", old)
    for table in ("klybite_rating", "klybite_trend", "native_rating", "chain_member"):
        await conn.execute(f"delete from {table} where establishment_id = $1", old)
    for table in ("establishment_source_link", "establishment_alias", "correction_request"):
        await conn.execute(
            f"update {table} set establishment_id = $2 where establishment_id = $1", old, to
        )
    pid, first, last = await conn.fetchrow(
        "delete from establishment where id = $1 returning public_id, first_seen_at, last_seen_at",
        old,
    )
    await conn.execute(
        "update establishment set first_seen_at = least(first_seen_at, $2), "
        "last_seen_at = greatest(last_seen_at, $3) where id = $1",
        to, first, last,
    )  # fmt: skip
    await conn.execute(
        "insert into establishment_alias (public_id, establishment_id, reason) "
        "values ($1, $2, 'merge')",
        pid,
        to,
    )
