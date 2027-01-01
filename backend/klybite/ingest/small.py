"""Sources that only need their own way to get the data and to read it. run.py does the rest:
the weekly schedule, the checks, the ratings, and pausing when a site turns us away.

A `SmallSource` comes in a few requests. A `CrawledSource` needs a page for each place, which
takes hours, so it saves each one as it arrives.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from klybite.ingest.polite import PoliteClient
from klybite.ingest.staged import StagedEstablishment


class SourceShapeChanged(ValueError):
    """The source isn't laid out the way we know, so nothing of it is used."""


@dataclass(frozen=True)
class Pull:
    staged: list[StagedEstablishment]
    raw_records: list[tuple[str, dict]]  # each with its record id
    quality: dict


@dataclass(frozen=True)
class SmallSource:
    slug: str
    fetch: Callable[[PoliteClient], Any]  # anything JSON can hold. It's saved before `parse`
    parse: Callable[[Any, date], Pull]  # raises SourceShapeChanged rather than guess
    delay: float = 2.0  # seconds between requests
    every: timedelta = timedelta(days=7)


@dataclass(frozen=True)
class CrawledSource:
    slug: str
    client: Callable[[], PoliteClient]
    # (client, the source's folder, today, force) -> (what `parse` reads, counts for the run log)
    crawl: Callable[[PoliteClient, Path, date, bool], tuple[Any, dict]]
    parse: Callable[[Any, date], Pull]
    every: timedelta = timedelta(days=7)
