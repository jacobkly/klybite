"""The violation code catalog: categories, official text and plain-language text.

Plain-language text is written by Klybite. Drafts are left out unless the caller asks
for them with include_drafts, and every text says whether it is approved.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response

from klybite.api import models as m
from klybite.api.v1 import CACHE, SEVERITY, Conn, _meta, _num, _sources

router = APIRouter(prefix="/v1", responses={422: {"model": m.Problem}})


def _status(s: str) -> str:
    return "approved" if s == "approved" else "draft"


@router.get("/violation-codes", response_model=m.ViolationCatalogEnvelope, tags=["violations"])
async def violation_codes(
    conn: Conn,
    response: Response,
    code_set: Annotated[str | None, Query(max_length=40)] = None,
    include_drafts: bool = False,
) -> dict:
    """Every violation category and code, with the official text exactly as published.
    Use it to group a place's violations and show short explanations. Klybite's own
    labels and explanations are only included once a maintainer approves them, unless
    include_drafts is true. Drafts are marked with status "draft"."""
    cats = await conn.fetch(
        "select key, label, blurb, review_status from violation_category order by sort_order"
    )
    codes = await conn.fetch(
        """
        select c.code_set, c.code, c.severity, c.default_points, c.category,
          t.official_text, t.plain_title, t.plain_explanation, t.review_status
        from violation_code c
        left join violation_code_text t on t.violation_code_id = c.id and t.locale = 'en-US'
        where $1::text is null or c.code_set = $1
        order by c.code_set, c.code
        """,
        code_set,
    )

    def shown(status: str | None) -> bool:
        return status is not None and (include_drafts or status == "approved")

    response.headers["Cache-Control"] = CACHE
    return {
        "data": {
            "categories": [
                {
                    "key": c["key"],
                    "label": c["label"] if shown(c["review_status"]) else None,
                    "blurb": c["blurb"] if shown(c["review_status"]) else None,
                    "status": _status(c["review_status"]),
                }
                for c in cats
            ],
            "codes": [
                {
                    "code_set": c["code_set"],
                    "code": c["code"],
                    "severity": SEVERITY[c["severity"]],
                    "default_points": _num(c["default_points"]),
                    "category": c["category"],
                    "official_text": c["official_text"],
                    "plain": {
                        "title": c["plain_title"],
                        "explanation": c["plain_explanation"],
                        "status": _status(c["review_status"]),
                    }
                    if shown(c["review_status"])
                    else None,
                }
                for c in codes
            ],
        },
        "meta": _meta(await _sources(conn)),
    }
