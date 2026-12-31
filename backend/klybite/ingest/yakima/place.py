"""Which place a row is about.

The county gives its places no ID, so the key comes from the name and the address. See
places.py. This takes the city and ZIP code off the end of an address first, since only some
rows have them.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from klybite.ingest import places

CITIES = {
    c.upper(): c
    for c in (
        "Yakima", "Union Gap", "Selah", "Sunnyside", "Toppenish", "Grandview", "Wapato", "Zillah",
        "Granger", "Moxee", "Naches", "Tieton", "Mabton", "Harrah", "Cowiche", "White Swan",
        "Buena", "Outlook", "Parker", "Brownstown", "Wiley City", "Gleed", "Tampico", "Ahtanum",
    )
} | {"ZILAH": "Zillah"}  # fmt: skip
_CITY = "|".join(sorted(CITIES, key=len, reverse=True))
# ", YAKIMA, WA 98902" or ", YAKIMA 98902" or ". - UNION GAP" at the end of an address
_END = re.compile(
    rf"[\s,.-]*[,-]\s*(?P<city>{_CITY})?\b(?:\s*[NSEW]\b)?(?:,?\s*\bWA(?:SHINGTON)?\b)?(?:,?\s+(?P<zip>\d+))?$",
    re.I,
)


@dataclass(frozen=True)
class Place:
    key: str
    name: str
    address_line1: str | None
    locality: str | None
    postal_code: str | None


def _line(street: str) -> str:
    """ "401 W. NOB HILL BLVD W" says the side twice, and no geocoder knows it that way."""
    m = re.fullmatch(r"(\d+) ([NSEW])\.? (.+?)\.? \2((?:,| #).*)?", street, re.I)
    return f"{m[1]} {m[2]} {m[3]}{m[4] or ''}" if m else street


def read(name: str | None, address: str | None, city: str | None) -> Place | None:
    """The place a row names, or None when it has no name."""
    name, line, city = (places.tidy(s) for s in (name, address, city))
    if not places.name_key(name):
        return None
    postal = None
    while (m := _END.search(line)) and (m["city"] or m["zip"]):  # some say the city twice
        city = m["city"] or city
        if m["zip"] and re.fullmatch(r"98\d{3}", m["zip"]):
            postal = m["zip"]
        line = line[: m.start()]
    return Place(
        key=places.key(name, line),
        name=name,
        address_line1=_line(line) or None,
        locality=CITIES.get(city.upper()) or city.title() or None,
        postal_code=postal,
    )
