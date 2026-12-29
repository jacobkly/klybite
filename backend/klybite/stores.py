"""Stores: several permits that are one place to a person.

Health departments often give each counter in a store its own permit, so one Safeway is a
deli, a bakery and a meat counter in the data. Permits in one jurisdiction with the same
name at the same address are one store. Every permit keeps its own page, inspections and
letter. A store has no letter of its own, because no one inspected the store as a whole.

The counter's name comes from the `program_identifier` in `native_attributes`.
"""

from __future__ import annotations

import re

from klybite.ingest.text import display_name

_TOKEN = re.compile(r"[A-Za-z0-9&']+")
# Words that come and go between a store's name and its counters' names
_FILLER = {"the", "inc", "llc", "ltd", "corp", "co", "store", "stores", "at"}
_BREAK = re.compile(r"[/|(:,@-]")


def _norm(tok: str) -> str:
    t = tok.lower().replace("'", "")
    return t.lstrip("0") or t if t.isdigit() else t


def _words(s: str) -> list[re.Match]:
    return list(_TOKEN.finditer(s))


def counter_name(store: str, published: str | None) -> str | None:
    """The counter's own name, without the store's name around it.

    ("SAFEWAY STORE #1600", "SAFEWAY #1600/BAKERY") -> "Bakery"
    ("SAFEWAY INC #219", "STARBUCKS @ SAFEWAY #0219") -> "Starbucks"

    None when the published name says nothing more than the store's. When it isn't clear
    where the store's name ends, the whole published name stays.
    """
    text = re.sub(r"\s*@\s*", " @ ", re.sub(r"\s+", " ", published or "")).strip()
    own = {_norm(m.group()) for m in _words(store)}
    if {"high", "school"} & own:
        own.add("hs")
    core = [t for t in (_norm(m.group()) for m in _words(store)) if t not in _FILLER]
    words = [_norm(m.group()) for m in _words(text)]
    if not words or all(w in own or w in _FILLER for w in words):
        # "Grocery" at "Lake Connor Grocery" is a counter. "Safeway #555" at itself isn't.
        if not words or not core or core[0] in words:
            return None
    else:
        text = _without_prefix(_without_suffix(text, own), own, core)
    if text == text.lower():
        text = text.upper()
    return display_name(text)


def _without_suffix(text: str, own: set[str]) -> str:
    """Drop "@ SAFEWAY #1471" or "- FAIRMONT OLYMPIC HOTEL" from the end."""
    for m in re.finditer(r"\s*(?:@|-\s|\s-)\s*", text):
        head, tail = text[: m.start()].strip(), [_norm(x.group()) for x in _words(text[m.end() :])]
        if (
            head
            and any(not t.isdigit() for t in tail)
            and all(t in own or t in _FILLER for t in tail)
        ):
            return head
    return text


def _without_prefix(text: str, own: set[str], core: list[str]) -> str:
    """Drop "SAFEWAY STORE #531 -" from the start."""
    words = _words(text)
    i = 0
    while i < len(words) and _norm(words[i].group()) in own | _FILLER:
        i += 1
    seen = [_norm(w.group()) for w in words[:i]]
    if not core or core[0] not in seen or i == len(words):
        return text
    between = text[words[i - 1].end() : words[i].start()]
    whole = all(t in seen for t in core if not any(c.isdigit() for c in t))
    rest = text[words[i].start() :]
    # "Paramount Club" at the Paramount Theatre, or "El Camion #4"
    if not (whole or _BREAK.search(between)) or rest[0].isdigit():
        return text
    if "(" in between and rest.count(")") == 1 and rest.endswith(")"):
        rest = rest[:-1]
    return rest.strip()


# --- SQL -------------------------------------------------------------------------------


def same(a: str, b: str) -> str:
    """SQL: permit `b` is listed and belongs to the same store as permit `a`."""
    return (
        f"{b}.jurisdiction_id = {a}.jurisdiction_id and {b}.name_normalized = {a}.name_normalized "
        f"and {b}.address_line1 = {a}.address_line1 "
        f"and {b}.postal_code is not distinct from {a}.postal_code and {b}.status = 'active'"
    )


def key(e: str = "e") -> str:
    """SQL: the columns that tell one jurisdiction's stores apart."""
    return f"{e}.name_normalized, coalesce({e}.address_line1, {e}.public_id), {e}.postal_code"


def lead(extra: str = "") -> str:
    """SQL condition that keeps one permit `e` per store, so a list shows the store once. One
    with a map location comes first, since a stadium's carts have none and the stadium does.
    `extra` narrows which of the store's permits (as `o`) count."""
    return (
        f"not exists (select 1 from establishment o where {same('e', 'o')} "
        f"and (o.geom is null, o.public_id) < (e.geom is null, e.public_id) {extra})"
    )
