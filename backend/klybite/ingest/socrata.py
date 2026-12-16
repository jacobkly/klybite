"""Shared helpers for Socrata open data portals."""

from __future__ import annotations

from dataclasses import dataclass, field

from klybite.ingest.polite import PoliteClient

PAGE_SIZE = 50_000


def columns_url(domain: str, dataset_id: str) -> str:
    return f"https://{domain}/api/views/{dataset_id}/columns.json"


def resource_url(domain: str, dataset_id: str) -> str:
    return f"https://{domain}/resource/{dataset_id}.json"


def metadata_url(domain: str, dataset_id: str) -> str:
    return f"https://{domain}/api/views/{dataset_id}.json"


class SourceChanged(Exception):
    """The dataset was refreshed while we were paging through it."""


class SocrataClient(PoliteClient):
    """A polite SODA client: one request a second (robots.txt crawl delay), retries
    with backoff on 429 and 5xx, and an optional app token for higher limits."""

    def __init__(self, domain: str, *, app_token: str | None = None, **kw):
        super().__init__(headers={"X-App-Token": app_token} if app_token else None, **kw)
        self.domain = domain

    def metadata(self, dataset_id: str) -> dict:
        return self.get_json(metadata_url(self.domain, dataset_id))

    def columns(self, dataset_id: str) -> list[dict]:
        return trim_columns(self.get_json(columns_url(self.domain, dataset_id)))

    def count(self, dataset_id: str) -> int:
        rows = self.get_json(resource_url(self.domain, dataset_id), {"$select": "count(*)"})
        return int(rows[0]["count"])

    def fetch_all(self, dataset_id: str, page_size: int = PAGE_SIZE) -> list[dict]:
        """Every row, paged in a stable order. Fails if the dataset refreshes mid-pull."""
        before = self.metadata(dataset_id).get("rowsUpdatedAt")
        rows: list[dict] = []
        while True:
            page = self.get_json(
                resource_url(self.domain, dataset_id),
                {"$limit": page_size, "$offset": len(rows), "$order": ":id"},
            )
            rows.extend(page)
            if len(page) < page_size:
                break
        if self.metadata(dataset_id).get("rowsUpdatedAt") != before:
            raise SourceChanged(dataset_id)
        return rows


def trim_columns(columns: list[dict]) -> list[dict]:
    """Keep only the parts of columns.json that describe the schema.

    The full file also carries cached value counts that change with every refresh.
    """
    return [
        {
            "fieldName": c["fieldName"],
            "name": c["name"],
            "dataTypeName": c["dataTypeName"],
            "position": c["position"],
        }
        for c in sorted(columns, key=lambda c: c["position"])
    ]


@dataclass
class ColumnDrift:
    missing: list[str] = field(default_factory=list)
    changed: dict[str, tuple[str, str]] = field(default_factory=dict)  # field: (expected, got)
    added: list[str] = field(default_factory=list)

    @property
    def breaking(self) -> bool:
        """Missing or retyped columns break the adapter. New columns don't."""
        return bool(self.missing or self.changed)

    def __str__(self) -> str:
        parts = []
        if self.missing:
            parts.append(f"missing: {', '.join(self.missing)}")
        if self.changed:
            changes = (f"{k} {a}->{b}" for k, (a, b) in sorted(self.changed.items()))
            parts.append(f"changed: {', '.join(changes)}")
        if self.added:
            parts.append(f"added: {', '.join(self.added)}")
        return "; ".join(parts) or "no drift"


def diff_columns(expected: dict[str, str], columns: list[dict]) -> ColumnDrift:
    """Compare a dataset's columns.json against the field types an adapter expects."""
    # Socrata adds ":@computed_region_*" columns on its own (spatial joins). They aren't source data
    got = {
        c["fieldName"]: c["dataTypeName"]
        for c in columns
        if not c["fieldName"].startswith(":@computed_region_")
    }
    return ColumnDrift(
        missing=sorted(f for f in expected if f not in got),
        changed={f: (t, got[f]) for f, t in expected.items() if f in got and got[f] != t},
        added=sorted(f for f in got if f not in expected),
    )
