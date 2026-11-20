"""Text cleanup shared by adapters. The published text is always kept as is.
These only build extra fields for matching and display."""

from __future__ import annotations

import re

_KEEP_UPPER = {
    "LLC", "INC", "BBQ", "USA", "II", "III", "IV", "KFC", "QFC", "PCC", "UW", "YMCA", "AM",
    "PM", "NE", "NW", "SE", "SW", "WA", "DBA", "LLP", "PLLC", "IHOP", "TCBY", "MOD", "PNW",
}  # fmt: skip
_SMALL = {
    "a",
    "an",
    "and",
    "at",
    "by",
    "de",
    "del",
    "for",
    "in",
    "la",
    "of",
    "on",
    "or",
    "the",
    "y",
}


def normalize_name(name: str) -> str:
    """Lowercase, letters and digits only, single spaces. For search and matching."""
    s = name.lower().replace("&", " and ").replace("'", "")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", s)).strip()


def _word(w: str, first: bool, last: bool = False) -> str:
    if not w:
        return w
    if "-" in w and any(c.isdigit() for c in w):
        # "7-ELEVEN" -> "7-Eleven", "#2360-14360A" stays as is
        return "-".join(_word(p, first, last) for p in w.split("-"))
    if any(c.isdigit() for c in w) or w.upper() in _KEEP_UPPER:
        return w.upper()
    lw = w.lower()
    if not first and not last and lw in _SMALL:
        return lw
    # Capitalize each part split by - / ( . so "TERIYAKI-HOUSE" becomes "Teriyaki-House".
    out = re.sub(r"(^|[-/(.])([a-z])", lambda m: m.group(1) + m.group(2).upper(), lw)
    if re.match(r"mc[a-z]", lw):
        out = "Mc" + out[2].upper() + out[3:]
    return out


def display_name(name: str) -> str:
    """Friendlier casing for ALL CAPS names. Best effort, never replaces `name`.

    "LATONA BY GREENLAKE, THE" -> "The Latona by Greenlake"
    "SCOOTER'S BURGERS" -> "Scooter's Burgers"
    """
    s = re.sub(r"\s+", " ", name).strip()
    m = re.match(r"^(.*), THE$", s, flags=re.IGNORECASE)
    if m:
        s = "THE " + m.group(1)
    if s != s.upper():
        return s  # already mixed case, trust it
    words = s.split(" ")
    return " ".join(_word(w, i == 0, i == len(words) - 1) for i, w in enumerate(words))
