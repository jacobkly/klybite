"""The county's public portal. It has no documented API, so this asks for what its own
search page asks for.

The portal's answers carry owners' names, phone numbers and emails. `VISIT` and `PLACE` are
the only fields that leave this file, so nothing about a person can be saved by accident.
"""

from __future__ import annotations

import httpx

from klybite.ingest.mason import ANNUAL, BASE_URL, MOBILE
from klybite.ingest.polite import PoliteClient

DELAY = 2.0  # seconds between requests
VISIT = (
    "id", "inspectionDate", "purposeofInspection", "permit", "establishmentType",
    "riskCategory", "totalPoint", "isDeleted",
)  # fmt: skip
PLACE = ("estName", "estAddress", "estCity", "estState", "estZipCode", "permit", "isDeleted")
REPORTS = {ANNUAL: "GeneratePermitCertificatepdf", MOBILE: "GeneratePermitCertificatepdfM"}


class PageChanged(ValueError):
    """The portal answered with something we don't know, so nothing of it is used."""


class MasonClient(PoliteClient):
    def __init__(self, *, client: httpx.Client | None = None, delay: float = DELAY, **kw):
        super().__init__(client=client, delay=delay, **kw)

    def search(self, form: str, prefix: str) -> list[str]:
        """The place IDs whose name starts with the prefix, one for every inspection."""
        rows = self._send(
            "POST",
            f"{BASE_URL}/AutoComplete",
            httpx.Response.json,
            data={"prefix": prefix, "Form": form},
        )
        if not isinstance(rows, list) or any("val" not in r for r in rows):
            raise PageChanged("the search answered in another shape")
        return [str(r["val"]) for r in rows]

    def visits(self, form: str, place: str) -> list[dict]:
        """The inspections of one place, only the fields we use."""
        body = self.get_json(f"{BASE_URL}/GetAllInspection", {"Estid": place, "formid": form})
        rows = body.get("data") if isinstance(body, dict) else None
        if rows is None or any(
            not r.get("estName") or not set(VISIT) <= set(r) or not set(PLACE) <= set(r["estName"])
            for r in rows
        ):
            raise PageChanged(f"the inspections of {form}-{place} came in another shape")
        return [{k: r[k] for k in VISIT} | {"place": _only(r["estName"])} for r in rows]

    def report(self, form: str, inspection: int) -> bytes:
        """The report of one inspection. It names people, so it's read and never saved."""
        return self._send(
            "GET", f"{BASE_URL}/{REPORTS[form]}", lambda r: r.content, params={"id": inspection}
        )


def _only(place: dict) -> dict:
    return {k: place[k] for k in PLACE}
