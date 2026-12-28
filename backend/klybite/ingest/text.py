"""Text cleanup shared by adapters. The published text is always kept as is.
These only build extra fields for matching and display."""

from __future__ import annotations

import re

_KEEP_UPPER = {
    "LLC", "INC", "BBQ", "USA", "II", "III", "IV", "KFC", "QFC", "PCC", "UW", "YMCA", "AM",
    "PM", "NE", "NW", "SE", "SW", "WA", "DBA", "LLP", "PLLC", "IHOP", "TCBY", "MOD", "PNW",
    "NY", "NYC", "YGF", "AT&T",
}  # fmt: skip
# Short words with no vowels that aren't initials. Any other word with no vowels is
# taken as initials and keeps its capitals: "DQ", "CVS", "BB'S".
_ABBREVIATED = {
    "BLDG", "BLVD", "CTR", "DR", "DWTN", "FT", "JR", "LB", "LK", "LTD", "LVL", "MC", "MGT",
    "MKT", "MR", "MRS", "MT", "MTN", "PL", "RD", "SCTR", "SQ", "SR", "ST",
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


def _initials(m: re.Match) -> str:
    """Capitals back for initials inside a word: "Bb's", "L&l", "Am/Pm", "(Usa)"."""
    up = m.group().upper()
    if up in {"INC", "AM"}:  # "Inc." and "Can-Am" read better as they are
        return m.group()
    if up in _KEEP_UPPER or not (up in _ABBREVIATED or re.search("[AEIOUY]", up)):
        return up
    return m.group()


def _word(w: str, first: bool, last: bool = False) -> str:
    if not w:
        return w
    if "-" in w and any(c.isdigit() for c in w):
        # "7-ELEVEN" -> "7-Eleven", "#2360-14360A" stays as is
        return "-".join(_word(p, first, last) for p in w.split("-"))
    if any(c.isdigit() for c in w) or w.upper() in _KEEP_UPPER:
        # "12TH" -> "12th", the rest stays in capitals: "KC1176"
        return re.sub(r"\b(\d+)(ST|ND|RD|TH)\b", lambda m: m[1] + m[2].lower(), w.upper())
    lw = w.lower()
    if not first and not last and lw in _SMALL:
        return lw
    # Capitalize each part split by - / ( . & so "TERIYAKI-HOUSE" becomes "Teriyaki-House".
    out = re.sub(r"(^|[-/(.&])([a-z])", lambda m: m.group(1) + m.group(2).upper(), lw)
    # "O'DONNELL" -> "O'Donnell", "D'ARTE" -> "D'Arte"
    out = re.sub(r"\b([ODL]')([a-z]{3,})", lambda m: m[1] + m[2].capitalize(), out)
    out = re.sub(r"[A-Za-z]{2,}", _initials, out)
    out = re.sub(r"\bAm(?=[-/]PM\b)", "AM", out)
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
