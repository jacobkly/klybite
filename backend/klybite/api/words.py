"""Splits a search into words, so "mcdonald's 320th street" finds the McDonald's at 2302 S 320TH ST.

Every word has to start a word of the place's name, street, city or ZIP code.
"""

from __future__ import annotations

import re

from klybite.ingest.text import normalize_name

# Counties write streets short, people often don't.
_SHORT = {
    "avenue": "ave",
    "boulevard": "blvd",
    "circle": "cir",
    "court": "ct",
    "drive": "dr",
    "east": "e",
    "highway": "hwy",
    "lane": "ln",
    "north": "n",
    "northeast": "ne",
    "northwest": "nw",
    "parkway": "pkwy",
    "place": "pl",
    "road": "rd",
    "south": "s",
    "southeast": "se",
    "southwest": "sw",
    "street": "st",
    "suite": "ste",
    "west": "w",
}
_LONG = {short: long for long, short in _SHORT.items()}
# Words that only join the others, plus the state in a pasted address.
_FILLER = {"and", "at", "by", "in", "near", "of", "on", "the", "wa"}
_ORDINAL = re.compile(r"(\d+)(?:st|nd|rd|th)")


def clean(q: str) -> str:
    """Like the names we match against. Phones type a curly apostrophe."""
    return normalize_name(q.replace("\N{RIGHT SINGLE QUOTATION MARK}", "'"))


def words(cleaned: str) -> list[str]:
    found = list(dict.fromkeys(cleaned.split()))
    return [w for w in found if w not in _FILLER] or found


def pattern(word: str) -> str:
    """A Postgres regex for one word. The start of a word is enough, so it works while typing."""
    other = _SHORT.get(word) or _LONG.get(word)
    if ordinal := _ORDINAL.fullmatch(word):
        other = ordinal[1]  # "S 320 ST"
    return rf"\m({word}|{other}\M)" if other else rf"\m{word}"


def spelled(word: str) -> bool:
    """Long enough to still know the word with a typo in it."""
    return len(word) >= 5 and word.isalpha() and word not in _SHORT
