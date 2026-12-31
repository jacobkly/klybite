"""A key for a place whose county gives it no ID.

The same address is typed several ways: "1218 6TH ST S" one month and "1218 S 6TH STREET" the
next. So the key is built from the text and leaves out what changes:

    tacos el rey|1218|6th||
    name        |house|street

It has the same five parts as a Thurston key, so the same code can find look-alikes and join
them. The last two are always empty here.

The public ID comes from this key. Changing how a key is built changes public IDs, so once a
county that uses it is published these rules can't change.
"""

from __future__ import annotations

import re
import unicodedata

from klybite.ingest.text import normalize_name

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


def tidy(s: str | None) -> str:
    s = (s or "").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return re.sub(r"\s+", " ", s).strip()


def _words(s: str) -> list[str]:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return normalize_name(s).split()


def name_key(name: str) -> str:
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


def key(name: str, address: str) -> str:
    """`address` is only the street line. A city at the end would end up in the key."""
    house = re.match(r"(\d+)\s+(?=\S)", address)
    street = address[house.end() :] if house else address
    return "|".join((name_key(name), house[1] if house else "", _street_key(street), "", ""))
