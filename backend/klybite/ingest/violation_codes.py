"""Violation code catalog: each official code's severity, default points and category,
plus Klybite's plain-language title and explanation.

The source of truth is the content files in klybite/content/violations/. One file per
code set lists its codes and the sources that use them. categories.toml holds the
groups every code set maps into.

Plain-language text is written by Klybite, not the health department. Text drafted
with a model is stored as 'llm_draft'. A maintainer approves it by changing its status
to "approved" in the content file. The official text is stored next to it untouched.

Runs with every `run` and on demand with `klybite-ingest violation-codes`. Re-runs on
the same files change nothing.
"""

from __future__ import annotations

import tomllib
from dataclasses import dataclass
from pathlib import Path

import asyncpg

CONTENT = Path(__file__).resolve().parent.parent / "content" / "violations"
LOCALE = "en-US"
STATUSES = {"draft", "llm_draft", "approved"}
SEVERITIES = {"critical", "non_critical", "unknown"}


@dataclass(frozen=True)
class Category:
    key: str
    sort_order: int
    label: str
    blurb: str | None
    status: str


@dataclass(frozen=True)
class Code:
    code: str
    severity: str
    points: float | None
    category: str
    official: str
    title: str | None
    explanation: str | None
    status: str


@dataclass(frozen=True)
class CodeSet:
    code_set: str
    sources: tuple[str, ...]  # publish the full codes, like "2120"
    item_sources: tuple[str, ...]  # publish only the item on the form, like "21"
    codes: tuple[Code, ...]


@dataclass(frozen=True)
class Catalog:
    categories: tuple[Category, ...]
    code_sets: tuple[CodeSet, ...]


def read(root: Path = CONTENT) -> Catalog:
    """Read and check the content files. Raises ValueError on anything malformed."""
    raw = tomllib.loads((root / "categories.toml").read_text(encoding="utf-8"))
    cats = tuple(
        Category(c["key"], i, c["label"], c.get("blurb"), c["status"])
        for i, c in enumerate(raw["category"], start=1)
    )
    keys = [c.key for c in cats]
    if len(set(keys)) != len(keys):
        raise ValueError("categories.toml repeats a key")
    for c in cats:
        if c.status not in STATUSES:
            raise ValueError(f"category {c.key}: unknown status {c.status}")

    sets = []
    for path in sorted(root.glob("*.toml")):
        if path.name == "categories.toml":
            continue
        d = tomllib.loads(path.read_text(encoding="utf-8"))
        codes = tuple(
            Code(
                c["code"], c["severity"], c.get("points"), c["category"], c["official"],
                c.get("title"), c.get("explanation"), c["status"],
            )
            for c in d["code"]
        )  # fmt: skip
        seen: set[str] = set()
        for c in codes:
            where = f"{path.name} {c.code}"
            if c.code in seen:
                raise ValueError(f"{where}: listed twice")
            seen.add(c.code)
            if c.category not in keys:
                raise ValueError(f"{where}: unknown category {c.category}")
            if c.status not in STATUSES:
                raise ValueError(f"{where}: unknown status {c.status}")
            if c.severity not in SEVERITIES:
                raise ValueError(f"{where}: unknown severity {c.severity}")
        sets.append(
            CodeSet(d["code_set"], tuple(d["sources"]), tuple(d.get("item_sources", ())), codes)
        )
    return Catalog(cats, tuple(sets))


def _n(status: str) -> int:
    return int(status.rsplit(" ", 1)[-1])


async def sync(conn: asyncpg.Connection, catalog: Catalog) -> dict:
    """Upsert categories, codes and text. Codes are never deleted, since violations
    point at them. A code dropped from a file just stops being linked."""
    written = 0
    async with conn.transaction():
        written += _n(
            await conn.execute(
                """
                insert into violation_category as c (key, sort_order, label, blurb,
                  review_status)
                select * from unnest($1::text[], $2::int[], $3::text[], $4::text[], $5::text[])
                on conflict (key) do update set sort_order = excluded.sort_order,
                  label = excluded.label, blurb = excluded.blurb,
                  review_status = excluded.review_status
                where (c.sort_order, c.label, c.blurb, c.review_status)
                  is distinct from (excluded.sort_order, excluded.label, excluded.blurb,
                                    excluded.review_status)
                """,
                *map(list, zip(*[
                    (c.key, c.sort_order, c.label, c.blurb, c.status)
                    for c in catalog.categories
                ], strict=True)),
            )
        )  # fmt: skip
        for s in catalog.code_sets:
            cols = list(zip(*[
                (c.code, c.severity, c.points, c.category, c.official, c.title,
                 c.explanation, c.status)
                for c in s.codes
            ], strict=True))  # fmt: skip
            written += _n(
                await conn.execute(
                    """
                    insert into violation_code as v (code_set, code, severity,
                      default_points, category)
                    select $1, * from unnest($2::text[], $3::text[], $4::numeric[], $5::text[])
                    on conflict (code_set, code) do update set severity = excluded.severity,
                      default_points = excluded.default_points, category = excluded.category
                    where (v.severity, v.default_points, v.category)
                      is distinct from (excluded.severity, excluded.default_points,
                                        excluded.category)
                    """,
                    s.code_set,
                    *map(list, cols[:4]),
                )
            )
            written += _n(
                await conn.execute(
                    """
                    insert into violation_code_text as t (violation_code_id, locale,
                      official_text, plain_title, plain_explanation, review_status)
                    select v.id, $2, x.official, x.title, x.explanation, x.status
                    from unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
                      as x (code, official, title, explanation, status)
                    join violation_code v on v.code_set = $1 and v.code = x.code
                    on conflict (violation_code_id, locale) do update set
                      official_text = excluded.official_text,
                      plain_title = excluded.plain_title,
                      plain_explanation = excluded.plain_explanation,
                      review_status = excluded.review_status
                    where (t.official_text, t.plain_title, t.plain_explanation,
                           t.review_status)
                      is distinct from (excluded.official_text, excluded.plain_title,
                                        excluded.plain_explanation, excluded.review_status)
                    """,
                    s.code_set,
                    LOCALE,
                    list(cols[0]),
                    *map(list, cols[4:]),
                )
            )
    return {"violation_catalog_rows_written": written}


async def link(conn: asyncpg.Connection, catalog: Catalog) -> dict:
    """Point each violation at its catalog code, by code set and source. Reports the
    codes we saw that the catalog doesn't know yet."""
    linked = 0
    unknown: dict[str, int] = {}
    total = with_code = 0
    for s in catalog.code_sets:
        linked += _n(
            await conn.execute(
                """
                update violation x set violation_code_id = c.id
                from inspection i, source src, violation_code c
                where x.inspection_id = i.id and i.source_id = src.id
                  and src.slug = any($2::text[])
                  and c.code_set = $1 and c.code = x.native_code
                  and x.violation_code_id is distinct from c.id
                """,
                s.code_set,
                list(s.sources),
            )
        )
        # An item number is the first two digits of the code. Items with two codes (one for
        # each size of temperature problem) are told apart by their points.
        linked += _n(
            await conn.execute(
                """
                with c as (
                  select id, left(code, 2) as item, default_points,
                    count(*) over (partition by left(code, 2)) as codes
                  from violation_code where code_set = $1
                )
                update violation x set violation_code_id = c.id
                from inspection i, source src, c
                where x.inspection_id = i.id and i.source_id = src.id
                  and src.slug = any($2::text[])
                  and c.item = x.native_code and (c.codes = 1 or c.default_points = x.points)
                  and x.violation_code_id is distinct from c.id
                """,
                s.code_set,
                list(s.item_sources),
            )
        )
        rows = await conn.fetch(
            """
            select x.native_code, count(*) as n,
              count(*) filter (where x.violation_code_id is null) as missing
            from violation x
            join inspection i on i.id = x.inspection_id
            join source src on src.id = i.source_id and src.slug = any($1::text[])
            group by x.native_code
            """,
            [*s.sources, *s.item_sources],
        )
        for r in rows:
            total += r["n"]
            if r["native_code"] is not None:
                with_code += r["n"]
                if r["missing"]:
                    unknown[r["native_code"]] = r["missing"]
    missing = sum(unknown.values())
    return {
        "violations_linked": linked,
        "violation_codes_unknown": dict(sorted(unknown.items(), key=lambda kv: -kv[1])[:20]),
        "violation_unknown_code_rate": round(missing / with_code, 4) if with_code else 0.0,
        "violations_without_code": total - with_code,
    }


async def load(conn: asyncpg.Connection, root: Path = CONTENT) -> dict:
    catalog = read(root)
    return await sync(conn, catalog) | await link(conn, catalog)
