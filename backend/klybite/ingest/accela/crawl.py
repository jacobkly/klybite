"""Fetch the county's place pages and inspection reports, slowly.

The list has no dates, so a new inspection only shows up on the place's own page. Each pull
fetches the pages we don't have yet and the oldest quarter of the rest, and then the reports
of routine inspections we haven't read. Every place is saved as soon as it's done, so a
first load that takes days can stop and pick up where it left off.

Reports are read as they arrive and only the lines we need are saved. The PDFs name people.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from pathlib import Path

import httpx

from klybite.ingest import pdf
from klybite.ingest.accela import happened, inspection_type, page, report
from klybite.ingest.accela.client import AccelaClient
from klybite.ingest.envision.crawl import _read, _write
from klybite.ingest.polite import refused

log = logging.getLogger(__name__)

LISTING_LASTS = timedelta(days=7)
REFRESH_SHARE = 4  # each pull refetches 1 in this many places, so all of them in a month
REFRESH_AFTER = timedelta(days=21)
REPORTS_SINCE = timedelta(days=731)  # ratings use the last 24 months
MAX_IN_A_ROW = 5  # this many failures in a row is the site, not one bad page


def saved_listing(client: AccelaClient, path: Path, today: date, *, fresh: bool) -> list[dict]:
    """The list from an earlier try this week, or a new one."""
    saved = None if fresh else _read(path)
    if saved and today < date.fromisoformat(saved["listed"]) + LISTING_LASTS:
        return saved["places"]
    rows = page.listing(client.listing())
    _write(path, {"listed": today.isoformat(), "places": rows})
    return rows


def merge(new: list[dict], saved: list[dict]) -> list[dict]:
    """The page's inspections, plus older ones it used to show. A page with room to spare
    shows everything, so what's missing from it was taken down."""
    if len(new) < page.ROWS_PER_PAGE:
        return new
    ids, oldest = {r["id"] for r in new}, min(r["date"] for r in new)
    return new + [r for r in saved if r["id"] not in ids and r["date"] <= oldest]


class Crawl:
    def __init__(self, client: AccelaClient, cache: Path, today: date):
        self.client, self.cache, self.today = client, cache, today
        self.counts = {"pages_fetched": 0, "pages_failed": 0, "reports_fetched": 0}
        self._failed = 0

    def _try(self, get):
        """One request, or None when only this page is broken."""
        try:
            out = get()
        except (page.NotAPlacePage, httpx.HTTPStatusError) as e:
            self._failed += 1
            if refused(e) or self._failed >= MAX_IN_A_ROW:
                raise
            log.warning("%s", e)
            return None
        self._failed = 0
        return out

    def _report(self, permit: str, inspection_id: str) -> dict:
        data = self._try(lambda: self.client.report(permit, inspection_id))
        self.counts["reports_fetched"] += 1
        if data is None:
            return {"error": "the site failed"}
        if not data.startswith(b"%PDF"):
            return {"error": page.why_no_report(data)}
        try:
            if lines := pdf.lines(data):
                return report.keep(data, lines)
            return report.keep(data, pdf.ocr(data), ocr=True)
        except pdf.Unreadable as e:
            return {"error": str(e)}

    def _place(self, permit: str, saved: dict | None) -> dict | None:
        found = self._try(lambda: page.place(self.client.place(permit), permit))
        if found is None:
            self.counts["pages_failed"] += 1
            return saved
        self.counts["pages_fetched"] += 1
        old = saved or {"page": {"inspections": []}, "reports": {}}
        found["inspections"] = merge(found["inspections"], old["page"]["inspections"])
        since = (self.today - REPORTS_SINCE).isoformat()
        reports = {}
        for row in found["inspections"]:
            kept = old["reports"].get(row["id"])
            wanted = inspection_type(row["type"]) == "routine" and row["date"] >= since
            if wanted and happened(row) and (kept is None or "error" in kept):
                kept = self._report(permit, row["id"])
            if kept:
                reports[row["id"]] = kept
        record = {"fetched": self.today.isoformat(), "page": found, "reports": reports}
        _write(self.cache / f"{permit}.json", record)
        return record

    def places(self, permits: list[str]) -> dict[str, dict]:
        """Permit -> what we have about it. A page we never got is left out."""
        have = {}
        for permit in permits:
            if saved := _read(self.cache / f"{permit}.json"):
                have[permit] = saved
        old = sorted(
            (r["fetched"], permit)
            for permit, r in have.items()
            if date.fromisoformat(r["fetched"]) <= self.today - REFRESH_AFTER
        )
        due = {permit for _, permit in old[: -(-len(permits) // REFRESH_SHARE)]}
        todo = [p for p in permits if p in due or p not in have]
        for n, permit in enumerate(todo, 1):
            if record := self._place(permit, have.get(permit)):
                have[permit] = record
            if n % 100 == 0:
                log.info("%d of %d places, %s", n, len(todo), self.counts)
        return have
