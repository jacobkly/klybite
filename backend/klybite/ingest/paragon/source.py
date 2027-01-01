"""The Paragon sites, ready for the runner."""

from __future__ import annotations

from datetime import date
from functools import partial
from pathlib import Path

from klybite.ingest.paragon import PORTALS, Portal, adapter
from klybite.ingest.paragon.crawl import DELAY, Crawl, list_places
from klybite.ingest.polite import PoliteClient
from klybite.ingest.small import CrawledSource, Pull


def _crawl(portal: Portal, client: PoliteClient, saved: Path, today: date, force: bool):
    crawler = Crawl(client, portal, saved / "places", today)
    return crawler.places(list_places(client, portal)), crawler.counts


def _parse(portal: Portal, places: dict[str, dict], today: date) -> Pull:
    staged, quality = adapter.parse(places, portal, today)
    return Pull(staged, adapter.raw_records(places), quality.as_dict())


SOURCES = tuple(
    CrawledSource(
        slug=portal.source_slug,
        client=partial(PoliteClient, delay=DELAY),
        crawl=partial(_crawl, portal),
        parse=partial(_parse, portal),
    )
    for portal in PORTALS
)
