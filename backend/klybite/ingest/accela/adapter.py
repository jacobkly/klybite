"""Pierce County's list, pages and reports -> staged records. See SCHEMA.md.

One permit is one Klybite place, the same as King County. The page has the date, type and
result of each inspection. Points and violations only come from the report, and only when
the report adds up and agrees with the page.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from collections.abc import Iterator
from dataclasses import dataclass, field, replace
from datetime import date
from decimal import Decimal
from difflib import get_close_matches

from klybite.ingest.accela import CODE_SET, clean, happened, inspection_type, report, result
from klybite.ingest.envision.adapter import Item, items
from klybite.ingest.staged import StagedEstablishment, StagedInspection, StagedViolation

# The number in front of a permit type. Some types are spelled a few ways, the number isn't.
TYPES = {
    code: kind
    for kind, codes in {
        "restaurant": "1020 1021 1022 1023 1024 1027 1053 1620 1621 1622 1624",
        "food_truck": "1017 1019 10CJ 11CJ 1625 1626 1627",
        "caterer": "1001 1026",
        "school_lunch": "2001 2003 2006 2007",
        "institution": "1043 1046 1050 1063 1064 1071 1072",
        "grocery": "1004 1005",
        "commissary": "1002 1030",
        "bakery": "1000",
        "market": "1003 1016 1034 1037 1045",
        "other": "1032 1033 1044 1057 1058 1059 1629 1630 1631 5002",
    }.items()
    for code in codes.split()
}
_CODE = re.compile(r"^\d\d(?:\d\d|CJ)\b")
_RISK = re.compile(r"\b(high|low) risk\b", re.I)
_ZIP = re.compile(r"^\d{5}")
_FOOD_PERMIT = re.compile(r"^(PR|FEP)\d")


@dataclass
class Quality:
    """What didn't fit. Warnings, not failures."""

    unknown: dict[str, Counter] = field(default_factory=lambda: defaultdict(Counter))
    other_permits: int = 0  # in the list, but not for food
    reports_read: int = 0
    reports_ocr: int = 0  # of those, the ones that were a picture
    reports_unread: Counter = field(default_factory=Counter)

    def as_dict(self) -> dict:
        return {
            "unknown_values": {k: dict(c.most_common(10)) for k, c in self.unknown.items()},
            "other_permits": self.other_permits,
            "reports_read": self.reports_read,
            "reports_ocr": self.reports_ocr,
            "reports_unread": dict(self.reports_unread),
        }


def permits(listing: list[dict]) -> list[str]:
    """The food permits in the list, each once."""
    found = {r["License Number"] for r in listing if _FOOD_PERMIT.match(r["License Number"])}
    return sorted(found)


def _known(listing: list[dict], places: dict[str, dict]) -> Iterator[tuple[str, dict, dict]]:
    rows = {r["License Number"]: r for r in listing}
    for permit in permits(listing):
        if permit in places:
            yield permit, rows[permit], places[permit]


def raw_records(listing: list[dict], places: dict[str, dict]) -> list[tuple[str, dict]]:
    """One record per permit and one per inspection, so a new inspection leaves the older
    ones alone."""
    out = []
    for permit, row, place in _known(listing, places):
        about = {k: v for k, v in place["page"].items() if k != "inspections"}
        out.append((f"place:{permit}", {"listing": row, "page": about}))
        for i in place["page"]["inspections"]:
            record = {"permit": permit, "inspection": i, "report": place["reports"].get(i["id"])}
            out.append((f"inspection:{permit}:{i['id']}", record))
    return out


def _titles(places: dict[str, dict]) -> dict[str, list[str]]:
    """Printed code -> the county's titles for it, from the reports that have text."""
    found = defaultdict(set)
    for place in places.values():
        for kept in place["reports"].values():
            if not kept.get("ocr"):
                for v in report.printed(kept):
                    found[v.code].add(v.title)
    return {code: sorted(titles) for code, titles in found.items()}


def _exact(found: report.Report, titles: dict[str, list[str]]) -> report.Report:
    """OCR gets letters wrong. These are the county's words, so take them from a report that
    has them as text, or don't use this one."""
    out = []
    for v in found.violations:
        same = get_close_matches(v.title, titles.get(v.code, ()), n=1, cutoff=0.9)
        if not same:
            raise report.Unread("a picture with a title we can't check")
        out.append(replace(v, title=same[0]))
    return replace(found, violations=tuple(out))


def _read(
    permit: str,
    row: dict,
    kept: dict,
    shown: str | None,
    known: dict[str, Item],
    titles: dict[str, list[str]],
):
    """The report behind one row of the page. Raises Unread when anything disagrees."""
    if "error" in kept:
        raise report.Unread(kept["error"])
    found = report.parse(kept, known)
    ours = found.id == row["id"] if found.permit is None else found.permit == permit
    if not ours or found.day.isoformat() != row["date"]:
        raise report.Unread("another inspection's report")
    if shown and shown != str(found.red):
        # Maybe the county changed the score afterwards. We can't tell which one is right.
        raise report.Unread("the page shows another score")
    return _exact(found, titles) if kept.get("ocr") else found


def _violations(rid: str, found: report.Report, known: dict[str, Item]) -> Iterator:
    seen = Counter()
    for v in found.violations:
        seen[v.code] += 1
        yield StagedViolation(
            source_violation_id=f"{rid}:{v.code}:{seen[v.code]}",
            severity=known[v.item].severity,
            points=Decimal(v.points),
            native_code=v.item,
            original_text=v.title,
            record_id=rid,
        )


def _inspection(
    permit: str,
    row: dict,
    kept: dict | None,
    shown: str | None,
    known: dict,
    titles: dict,
    quality: Quality,
) -> StagedInspection:
    rid = f"inspection:{permit}:{row['id']}"
    kind, outcome = inspection_type(row["type"]), result(row["result"])
    if kind is None:
        quality.unknown["inspection_type"][row["type"]] += 1
    if outcome is None:
        quality.unknown["result"][row["result"]] += 1

    found = None
    if kept is not None:
        try:
            found = _read(permit, row, kept, shown, known, titles)
            quality.reports_read += 1
            quality.reports_ocr += bool(kept.get("ocr"))
        except report.Unread as e:
            quality.reports_unread[str(e)] += 1
    return StagedInspection(
        source_inspection_id=f"{permit}:{row['id']}",
        inspection_date=date.fromisoformat(row["date"]),
        inspection_type=kind or "other",
        native_inspection_type=row["type"],
        score=found and Decimal(found.total),
        score_direction="lower_better",
        red_points=found and Decimal(found.red),
        blue_points=found and Decimal(found.blue),
        native_result=row["result"],
        result_normalized=outcome or "unknown",
        closed_business=outcome == "closed",
        record_ids=(rid,),
        violations=tuple(_violations(rid, found, known)) if found else (),
    )


def _street(address: str) -> str | None:
    """The list writes "5500 Olympic DR NW      STE A104      Gig Harbor WA 98335"."""
    parts = [clean(p) for p in re.split(r"\s{3,}", address.strip())]
    if parts[-1] == "United States":
        parts.pop()
    return " ".join(parts[:-1]) or None  # the last one is the city


def parse(
    listing: list[dict], places: dict[str, dict]
) -> tuple[list[StagedEstablishment], Quality]:
    known, titles = items(CODE_SET), _titles(places)
    quality = Quality()
    quality.other_permits = sum(not _FOOD_PERMIT.match(r["License Number"]) for r in listing)
    out = []
    for permit, row, place in _known(listing, places):
        about = place["page"]
        permit_type = clean(row["Business Name 2"])
        code = _CODE.match(permit_type)
        kind = TYPES.get(code[0]) if code else None
        if kind is None:
            quality.unknown["permit_type"][permit_type] += 1
        risk = _RISK.search(permit_type)
        city, zip_code = clean(row["City"]), _ZIP.match(clean(row["Zip"]))

        rows = about["inspections"]
        # The page's score is the red points of the first row. That's 0 for a booked visit.
        alone = rows and sum(r["date"] == rows[0]["date"] for r in rows) == 1
        out.append(
            StagedEstablishment(
                source_business_id=permit,
                name=clean(row["Business Name"]),
                address_line1=_street(row["Address"]),
                locality=city if len(city) > 2 else None,
                region="WA",  # the list has typos like "WW", and it's all one county
                postal_code=zip_code and zip_code[0],
                country_code="US",
                establishment_type=kind or "other",
                native_type=permit_type or None,
                risk_level=risk[1].lower() if risk else "unknown",
                native_risk_category=risk and risk[0],
                published_rating=about["grade"],
                inspections=tuple(
                    sorted(
                        (
                            _inspection(
                                permit,
                                r,
                                place["reports"].get(r["id"]),
                                about["score"] if n == 0 and alone else None,
                                known,
                                titles,
                                quality,
                            )
                            for n, r in enumerate(rows)
                            if happened(r)
                        ),
                        key=lambda i: (i.inspection_date, i.source_inspection_id),
                    )
                ),
            )
        )
    return out, quality
