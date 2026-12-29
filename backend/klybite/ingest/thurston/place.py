"""Which place a heading is about.

The county gives its places no ID, only a line typed by hand like
"Costco #64 Bakery-5500 Littlerock Rd, Tumwater". So the key is built from the text:

    costco 64|5500|littlerock rd||bakery
    name     |house|street     |unit|counter

The public ID comes from this key. Changing how a key is built changes public IDs, so once
places are published these rules can't change.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from difflib import SequenceMatcher

from klybite.ingest.text import normalize_name

CITIES = (
    "Olympia", "Lacey", "Tumwater", "Yelm", "Tenino", "Rainier", "Rochester", "Bucoda",
    "Grand Mound", "Littlerock", "East Olympia",
)  # fmt: skip
# Shopping centers typed between the name and the address
_VENUE = re.compile(r"\s*[-–,]\s*(?:Capital Mall|Lacey Depot)$", re.I)
# "(commissary)" says a truck's address is the kitchen it works from. It moves around the line.
_COMMISSARY = re.compile(r"\s*\(commissary\)", re.I)

COUNTERS = (
    "bakery", "deli", "meat", "seafood", "grocery", "produce cutting", "produce", "food court",
    "sampling", "espresso", "catering",
)  # fmt: skip
_WORDS = "|".join(COUNTERS)
# After a store number, or set off from the name. "Main Street Bakery" is just a name.
_COUNTER = re.compile(
    rf"^(?P<store>.*?#\s?\w+|.+?(?=\s*[,/(]|\s*[-–]\s))[\s\-–/,.(]*(?:FE-)?(?P<counter>{_WORDS})\)?$",
    re.I,
)
_COUNTER_LAST = re.compile(rf"\s*[-–,]\s*(?P<counter>{_WORDS})$", re.I)

_TYPE = (
    r"(?:road|rd|avenue|ave|street|st|boulevard|blvd|drive|dr|lane|ln|place|pl|court|ct|way|loop|"
    r"highway|hwy|parkway|pkwy|circle|cir|terrace|trail|sr)"
)
_SIDE = r"(?:north|south|east|west|northeast|northwest|southeast|southwest|n|s|e|w|ne|nw|se|sw)"
_ROUTE = r"(?:old\s+)?(?:state\s+)?(?:route|highway|hwy|sr)\s+\d+"
_STREET = re.compile(
    rf"(?:{_ROUTE}|(?:[\w.'-]+\s+){{1,5}}?{_TYPE}\b\.?(?:\s+{_TYPE}\b\.?)?)"
    rf"(?:,?\s+{_SIDE}\b\.?)?(?=$|[\s,.–-])",
    re.I,
)
_NUMBER = r"(?P<house>\d+)(?!\s*(?:st|nd|rd|th)\b)\s+(?=\S)"
_HOUSE = re.compile(rf"\s*[-–,]\s*{_NUMBER}", re.I)
_HOUSE_BARE = re.compile(rf"\s+{_NUMBER}", re.I)
_UNIT_LABEL = r"(?:suite|ste|unit|building|bldg|apt|space)\b\.?\s*#?|#"
_UNIT = re.compile(rf"(?:(?:{_UNIT_LABEL})\s*[A-Z0-9][A-Z0-9-]*\s*)+", re.I)
_CITY = re.compile(rf"\b(?:{'|'.join(CITIES)})\b", re.I)
_CITY_LAST = re.compile(rf",\s*(?:{'|'.join(CITIES)})$", re.I)
_ZIP = re.compile(r"\b98\d{3}\b")

_SPELLING = {
    "road": "rd", "avenue": "ave", "street": "st", "boulevard": "blvd", "drive": "dr",
    "lane": "ln", "place": "pl", "court": "ct", "highway": "hwy", "parkway": "pkwy",
    "circle": "cir", "pt": "point", "north": "n", "south": "s", "east": "e", "west": "w",
    "northeast": "ne", "northwest": "nw", "southeast": "se", "southwest": "sw",
}  # fmt: skip
_LOOSE = {
    "rd", "ave", "st", "blvd", "dr", "ln", "pl", "ct", "hwy", "pkwy", "cir", "way", "loop", "sr",
    "n", "s", "e", "w", "ne", "nw", "se", "sw",
}  # fmt: skip


@dataclass(frozen=True)
class Place:
    key: str
    name: str
    counter: str | None
    address_line1: str | None
    locality: str | None
    postal_code: str | None


def _tidy(s: str) -> str:
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return re.sub(r"\s+", " ", s).strip()


def _split(line: str) -> tuple[str, str | None, str]:
    """(name, house number, the rest). The house number is the one with a street after it, and
    one after a dash or comma beats one in the middle of the words."""
    found = [m for m in _HOUSE.finditer(line) if m.start()]
    for m in found:
        if _STREET.match(line, m.end()):
            return line[: m.start()], m["house"], line[m.end() :]
    if found:
        m = found[-1]
        return line[: m.start()], m["house"], line[m.end() :]
    for m in _HOUSE_BARE.finditer(line):
        if _STREET.match(line, m.end()):
            return line[: m.start()], m["house"], line[m.end() :]
    parts = re.split(r"\s+[-–]\s*|[-–]\s+|,\s+", line, maxsplit=1)
    return parts[0], None, parts[1] if len(parts) > 1 else ""


def _street(rest: str) -> tuple[str, str]:
    """(street, what follows it)"""
    if m := _STREET.match(rest):
        return m.group(), rest[m.end() :]
    # "1200 Cooper Point Ste 410", "625 Black Lake, Capital Mall": no Road or Avenue to end on
    m = re.match(rf".*?(?=$|\s*,|\s+[-–]\s|\s+(?:{_UNIT_LABEL}))", rest, re.I)
    return m.group(), rest[m.end() :]


def _unit(tail: str) -> str | None:
    for part in re.split(r"[,–]|-\s", tail):
        part = _CITY.sub("", part, count=1) if _CITY.match(part.strip()) else part
        if m := _UNIT.match(part.strip()):
            return m.group().strip()
    return None


def _address(house: str, street: str, unit: str | None) -> str:
    street = re.sub(
        r"\b(ne|nw|se|sw)\b", lambda m: m.group().upper(), street.replace(",", ""), flags=re.I
    )
    return " ".join(p for p in (house, street.strip(" .-"), unit) if p)


def _words(s: str, spelling: dict[str, str] | None = None) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()  # Café, Cafe
    return " ".join((spelling or {}).get(w, w) for w in normalize_name(s).split())


def _street_key(street: str) -> str:
    return re.sub(r"\bstate (?:route|hwy)\b", "sr", _words(street, _SPELLING))


def _name_key(name: str) -> str:
    return re.sub(r"^the | the$", "", _words(name))


def _unit_key(unit: str | None) -> str:
    """Only the ids, since "Ste 2" one month is "#2" the next."""
    ids = re.sub(_UNIT_LABEL, " ", unit or "", flags=re.I).lower().replace("-", "")
    return " ".join(ids.split())


def read(heading: str, permit_counter: str | None = None) -> Place | None:
    """The place a heading names, or None when there's no name in it. `permit_counter` is the
    counter from the permit type, for a store that has it there and not in its name."""
    line = _tidy(_COMMISSARY.sub("", heading))
    name, house, rest = _split(line)
    name = _VENUE.sub("", name.strip(" -–,"))
    counter = None
    if last := _COUNTER_LAST.search(rest):
        counter, rest = last["counter"], rest[: last.start()]
    if inside := _COUNTER.match(name):
        name, counter = inside["store"].strip(" -–,/."), inside["counter"]
    counter = counter or permit_counter
    counter = counter and counter[0].upper() + counter[1:]
    if not _name_key(name):
        return None

    address = unit = None
    tail = rest
    if house:
        street, tail = _street(rest)
        unit = _unit(tail)
        address = _address(house, street, unit)
    else:
        # Not an address, so it only goes in the key: "Olympia Farmer's Market"
        street = _CITY_LAST.sub("", rest)
    city = _CITY.search(tail) if house else _CITY_LAST.search(rest)
    named = city and city.group().strip(", ").lower()
    postal = _ZIP.search(tail) if house else None
    key = (_name_key(name), house or "", _street_key(street), _unit_key(unit))
    return Place(
        key="|".join((*key, (counter or "").lower())),
        name=name,
        counter=counter,
        address_line1=address,
        locality=next((c for c in CITIES if c.lower() == named), None),
        postal_code=postal and postal.group(),
    )


def _similar_names(a: str, b: str) -> bool:
    if a == b:
        return True
    x, y = a.split(), b.split()
    inside = set(x) <= set(y) or set(y) <= set(x)
    ratio = SequenceMatcher(None, a, b).ratio()
    return ratio >= 0.85 or (x[0] == y[0] and (inside or ratio >= 0.7))


def similar(keys: set[str], fresh: set[str]) -> list[tuple[str, str]]:
    """Pairs of keys that could be one place typed two ways: the same house number and street
    and nearly the same name. At least one of the two is in `fresh`."""
    at: dict[tuple, list[str]] = {}
    for k in sorted(keys | fresh):
        _, house, street, _, _ = k.split("|")
        loose = " ".join(sorted(w for w in street.split() if w not in _LOOSE)) or street
        at.setdefault((house, loose), []).append(k)
    out = []
    for group in at.values():
        for i, a in enumerate(group):
            for b in group[i + 1 :]:
                (an, *_, ac), (bn, *_, bc) = a.split("|"), b.split("|")
                two_counters = ac and bc and ac != bc
                if not two_counters and {a, b} & fresh and _similar_names(an, bn):
                    out.append((a, b))
    return out
