"""Which place a row is about.

The county gives its places no ID, and the same address is typed several ways: "1218 6TH ST S"
one month and "1218 S 6TH STREET" the next. So the key is built from the text and leaves out
what changes:

    tacos el rey|1218|6th||
    name        |house|street

It has the same five parts as a Thurston key, so the same code finds look-alikes and joins
them. The last two are always empty here.

The public ID comes from this key. Changing how a key is built changes public IDs, so once
places are published these rules can't change.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from klybite.ingest.text import normalize_name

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
_SIDES = {
    "north": "n", "south": "s", "east": "e", "west": "w", "northeast": "ne", "northwest": "nw",
    "southeast": "se", "southwest": "sw",
}  # fmt: skip
_TYPES = {
    "st", "street", "ave", "avenue", "av", "blvd", "boulevard", "rd", "road", "dr", "drive", "ln",
    "lane", "way", "hwy", "highway", "pl", "place", "ct", "court", "pkwy", "parkway", "loop",
    "cir", "circle",
}  # fmt: skip
_ORDINALS = {
    "first": "1st", "second": "2nd", "third": "3rd", "fourth": "4th", "fifth": "5th",
    "sixth": "6th", "seventh": "7th", "eighth": "8th", "ninth": "9th", "tenth": "10th",
}  # fmt: skip


@dataclass(frozen=True)
class Place:
    key: str
    name: str
    address_line1: str | None
    locality: str | None
    postal_code: str | None


def _tidy(s: str | None) -> str:
    s = (s or "").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return re.sub(r"\s+", " ", s).strip()


def _words(s: str) -> list[str]:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return normalize_name(s).split()


def _name_key(name: str) -> str:
    return re.sub(r"^the | (?:llc|inc)$", "", " ".join(_words(name)))


def _street_key(street: str) -> str:
    """The street's own name: "S. 72ND AVE S, #160" is "72nd"."""
    words = [_ORDINALS.get(w, w) for w in _words(re.split(r"[,#]", street)[0])]
    core = []
    for w in words:
        if core and (w in _TYPES or w in ("suite", "ste", "unit")):
            break
        if w not in _TYPES and w not in _SIDES and w not in _SIDES.values():
            core.append(w)
    # "E STREET" is all sides and types, so it's kept whole
    return "".join(core) or " ".join(words)


def _line(street: str) -> str:
    """ "401 W. NOB HILL BLVD W" says the side twice, and no geocoder knows it that way."""
    m = re.fullmatch(r"(\d+) ([NSEW])\.? (.+?)\.? \2((?:,| #).*)?", street, re.I)
    return f"{m[1]} {m[2]} {m[3]}{m[4] or ''}" if m else street


def read(name: str | None, address: str | None, city: str | None) -> Place | None:
    """The place a row names, or None when it has no name."""
    name, line, city = _tidy(name), _tidy(address), _tidy(city)
    if not _name_key(name):
        return None
    postal = None
    while (m := _END.search(line)) and (m["city"] or m["zip"]):  # some say the city twice
        city = m["city"] or city
        if m["zip"] and re.fullmatch(r"98\d{3}", m["zip"]):
            postal = m["zip"]
        line = line[: m.start()]
    house = re.match(r"(\d+)\s+(?=\S)", line)
    street = line[house.end() :] if house else line
    key = "|".join((_name_key(name), house[1] if house else "", _street_key(street), "", ""))
    return Place(
        key=key,
        name=name,
        address_line1=_line(line) or None,
        locality=CITIES.get(city.upper()) or city.title() or None,
        postal_code=postal,
    )
