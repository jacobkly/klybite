"""Shared helpers for Socrata open data portals."""

from __future__ import annotations

from dataclasses import dataclass, field


def columns_url(domain: str, dataset_id: str) -> str:
    return f"https://{domain}/api/views/{dataset_id}/columns.json"


def resource_url(domain: str, dataset_id: str) -> str:
    return f"https://{domain}/resource/{dataset_id}.json"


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
    got = {c["fieldName"]: c["dataTypeName"] for c in columns}
    return ColumnDrift(
        missing=sorted(f for f in expected if f not in got),
        changed={f: (t, got[f]) for f, t in expected.items() if f in got and got[f] != t},
        added=sorted(f for f in got if f not in expected),
    )
