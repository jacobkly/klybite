"""Find every place with one search per first letter, then get the inspections of each place
and the report of each inspection that has points.

The search answers with one row per inspection, so a place whose count changed has a new
inspection. After the first pull only those are fetched, plus a quarter of the rest to catch
corrections. Each place is saved as soon as it's done, so a pull that stops partway picks up
where it left off.
"""

from __future__ import annotations

import logging
import string
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

import httpx

from klybite.ingest.envision.crawl import _read, _write
from klybite.ingest.mason import ANNUAL, MOBILE, report
from klybite.ingest.mason.client import MasonClient
from klybite.ingest.pdf import Unreadable
from klybite.ingest.polite import refused

log = logging.getLogger(__name__)

STARTS = string.ascii_lowercase + string.digits
REFRESH_SHARE = 4  # each pull refetches 1 in this many places
REFRESH_AFTER = timedelta(days=7)
MAX_IN_A_ROW = 5  # this many unusable reports in a row is the site, not one bad report


def list_places(client: MasonClient) -> dict[str, int]:
    """Place key, like "1-133", -> how many inspections it has."""
    found: Counter = Counter()
    for form in (ANNUAL, MOBILE):
        for start in STARTS:
            found.update(f"{form}-{place}" for place in client.search(form, start))
    return dict(found)


class Crawl:
    def __init__(self, client: MasonClient, cache: Path, today: date):
        self.client, self.cache, self.today = client, cache, today
        self.counts = Counter(places_fetched=0, reports_fetched=0, reports_unread=0)
        self._in_a_row = 0

    def places(self, listing: dict[str, int]) -> list[dict]:
        """Every listed place: its key and its inspections, with what we read from the reports."""
        have = {}
        for key, count in listing.items():
            saved = _read(self.cache / f"{key}.json")
            if saved and saved["count"] == count:
                have[key] = saved
        old = sorted(
            (r["fetched"], key)
            for key, r in have.items()
            if date.fromisoformat(r["fetched"]) <= self.today - REFRESH_AFTER
        )
        for _, key in old[: -(-len(listing) // REFRESH_SHARE)]:
            del have[key]

        out = []
        for key, count in sorted(listing.items()):
            place = have.get(key)
            if place is None:
                place = self._fetch(key, count)
                _write(self.cache / f"{key}.json", place)
                self.counts["places_fetched"] += 1
                if self.counts["places_fetched"] % 50 == 0:
                    log.info("%d of %d places", len(out) + 1, len(listing))
            out.append(place)
        return out

    def _fetch(self, key: str, count: int) -> dict:
        form, place = key.split("-")
        before = _read(self.cache / f"{key}.json")
        known = {v["id"]: v for v in before["visits"]} if before else {}
        visits = []
        for v in self.client.visits(form, place):
            old = known.get(v["id"], {})
            kept = old.get("report")
            same = all(old.get(k) == v[k] for k in ("totalPoint", "inspectionDate"))
            if v["totalPoint"] in ("0", None, ""):
                kept = None  # no points, so there are no violations to read
            elif not (kept and same and "unread" not in kept):
                kept = self._report(form, v["id"])
            visits.append(v | {"report": kept})
        return {
            "key": key,
            "fetched": self.today.isoformat(),
            "count": count,
            "visits": sorted(visits, key=lambda v: v["id"]),
        }

    def _report(self, form: str, inspection: int) -> dict:
        self.counts["reports_fetched"] += 1
        try:
            kept = report.read(self.client.report(form, inspection))
        except (report.Unread, Unreadable) as e:
            reason, error = str(e), e
        except httpx.HTTPStatusError as e:
            if refused(e):
                raise
            reason, error = "the site couldn't show it", e
        else:
            self._in_a_row = 0
            return kept
        log.warning("report %s-%s: %s", form, inspection, reason)
        self.counts["reports_unread"] += 1
        self._in_a_row += 1
        if self._in_a_row == MAX_IN_A_ROW:
            raise error
        return {"unread": reason}
