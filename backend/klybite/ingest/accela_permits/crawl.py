"""Fetch the permit pages and the typed inspection reports, slowly.

It works like Pierce County's crawl: the list has no dates, so each pull opens the permits we
don't have yet and the quarter that was checked longest ago. Every place is saved when it's
done, so a first load that takes a day can stop and pick up where it left off.

Reports are read as they arrive and only the ticked boxes are saved. The PDFs name people.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path

from klybite.ingest import pdf
from klybite.ingest.accela import crawl as accela_crawl
from klybite.ingest.accela_permits import page, report
from klybite.ingest.accela_permits.client import PermitClient
from klybite.ingest.envision.crawl import _read, _write

TYPED_SINCE = "2026-08-01"  # reports before this are scans of handwriting, so don't look


def saved_listing(client: PermitClient, path: Path, today: date, *, fresh: bool) -> list[dict]:
    """The list from an earlier try this week, or a new one."""
    saved = None if fresh else _read(path)
    if saved and today < date.fromisoformat(saved["listed"]) + accela_crawl.LISTING_LASTS:
        return saved["places"]
    rows = page.listing(client.listing(), client.portal.statuses)
    _write(path, {"listed": today.isoformat(), "places": rows})
    return rows


class Crawl(accela_crawl.Crawl):
    client: PermitClient

    def _report(self, documents: str, button: str) -> dict:
        data = self._try(lambda: self.client.document(documents, button))
        self.counts["reports_fetched"] += 1
        if data is None:
            return {"error": "the site failed"}
        try:
            return report.keep(data, pdf.lines(data))
        except pdf.Unreadable as e:
            return {"error": str(e)}

    def _reports(self, rows: list[dict], saved: dict[str, dict]) -> dict[str, dict]:
        """File name -> what we kept of it. The site's file list doesn't say which inspection
        a report is for, so it's only asked for when a visit has no report yet."""
        read = {r["id"] for r in saved.values() if r.get("id")}
        if all(r["id"] in read or r["date"] < TYPED_SINCE for r in rows):
            return saved
        documents = self._try(self.client.documents)
        files = self._try(lambda: page.reports(documents)) if documents else None
        out = dict(saved)
        for name, button in (files or {}).items():
            if name not in out or "error" in out[name]:
                out[name] = self._report(documents, button)
        return out

    def _open(self, permit: str, saved: list[dict]) -> dict:
        """The permit and all its finished inspections. They come five at a time, the ones
        from the site's new system last, so a changed total means turning every page."""
        url, markup = self.client.permit(permit)
        found = page.permit(markup, permit)
        shown = self.client.inspections(url, markup)
        total, rows = page.finished(shown), page.inspections(shown)
        if total == len(saved) and {r["id"] for r in rows} <= {r["id"] for r in saved}:
            rows += saved
        while len(rows) < total and (button := page.next_button(shown)):
            shown = self.client.inspections(url, shown, button)
            rows += page.inspections(shown)
        rows = {r["id"]: r for r in reversed(rows)}  # the newest copy of each one wins
        if len(rows) != total:
            raise page.NotAPlacePage(f"{permit} has {total} inspections, we got {len(rows)}")
        newest_first = sorted(rows.values(), key=lambda r: (r["date"], r["id"]), reverse=True)
        return found | {"inspections": newest_first}

    def _place(self, permit: str, saved: dict | None) -> dict | None:
        old = saved or {"page": {"inspections": []}, "reports": {}}
        found = self._try(lambda: self._open(permit, old["page"]["inspections"]))
        if found is None:
            self.counts["pages_failed"] += 1
            return saved
        self.counts["pages_fetched"] += 1
        record = {
            "fetched": self.today.isoformat(),
            "page": found,
            "reports": self._reports(found["inspections"], old["reports"]),
        }
        _write(self.cache / f"{permit}.json", record)
        return record
