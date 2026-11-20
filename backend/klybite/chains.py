"""Chains: group a jurisdiction's places by brand, from their names.

Each place's normalized name becomes a brand key: store numbers and everything after
them are cut, and filler like "inc" or "store" is dropped. So "SAFEWAY INC #494" and
"Safeway Store 1966" both become "safeway". A short curated list joins keys that are
the same brand ("starbucks coffee" and "starbucks"). Every other key with places at
three or more addresses is a chain on its own.

Chains are per jurisdiction. The same brand in two counties is two chains with the
same slug. Places at one address (stands in a stadium) never make a chain on their
own. This is derived data, rebuilt on every run, and each member keeps the key that
matched it.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from uuid import UUID

import asyncpg

from klybite.ingest.text import display_name

MIN_ADDRESSES = 3  # a name-only chain needs this many distinct addresses
MIN_ADDRESSES_CURATED = 2

_FILLER = {"inc", "llc", "ltd", "corp", "corporation", "co", "company", "store", "stores", "mkt"}

# Keys too generic to mean one brand: "Pho 99" and "Pho 175" aren't a chain.
IGNORE = {
    "bakery", "bar", "building", "cafe", "coffee", "deli", "espresso", "food", "grill",
    "kitchen", "market", "mart", "ms building", "pho", "pizza", "restaurant", "sushi",
    "taqueria", "teriyaki", "union", "amazon block",
}  # fmt: skip

# slug -> (name, key prefixes). A key matches a prefix when it is the prefix or starts
# with it followed by a space. Each slug with spaces must match one of its own prefixes.
CURATED: dict[str, tuple[str, tuple[str, ...]]] = {
    "7-eleven": ("7-Eleven", ("7 eleven", "seven eleven")),
    "afc-sushi": ("AFC Sushi", ("afc zenshi", "afc sushi")),
    "canteen": ("Canteen", ("canteen",)),
    "chevron": ("Chevron", ("chevron",)),
    "chipotle": ("Chipotle", ("chipotle",)),
    "costco": ("Costco", ("costco",)),
    "cvs": ("CVS", ("cvs",)),
    "dicks-drive-in": ("Dick's Drive-In", ("dicks drive in",)),
    "dominos": ("Domino's", ("dominos",)),
    "dough-zone": ("Dough Zone", ("dough zone",)),
    "five-guys": ("Five Guys", ("five guys",)),
    "fred-meyer": ("Fred Meyer", ("fred meyer",)),
    "h-mart": ("H Mart", ("h mart",)),
    "habit-burger": ("The Habit Burger Grill", ("habit burger",)),
    "ivars": ("Ivar's", ("ivars",)),
    "jimmy-johns": ("Jimmy John's", ("jimmy johns",)),
    "little-caesars": ("Little Caesars", ("little caesars",)),
    "macrina-bakery": ("Macrina Bakery", ("macrina bakery",)),
    "mcdonalds": ("McDonald's", ("mcdonalds",)),
    "mod-pizza": ("MOD Pizza", ("mod pizza", "mod superfast pizza", "mod super fast pizza")),
    "metropolitan-market": ("Metropolitan Market", ("metropolitan market",)),
    "papa-murphys": ("Papa Murphy's", ("papa murphys",)),
    "pcc-community-markets": ("PCC Community Markets", ("pcc",)),
    "qfc": ("QFC", ("qfc", "quality food center", "quality food centers")),
    "safeway": ("Safeway", ("safeway",)),
    "sodexo": ("Sodexo", ("sodexo",)),
    "starbucks": ("Starbucks", ("starbucks",)),
    "supreme-produce": ("Supreme Produce", ("supreme produce",)),
    "us-foods-chefstore": ("US Foods CHEF'STORE", ("us foods chefs", "us foods chefstore")),
    "uwajimaya": ("Uwajimaya", ("uwajimaya",)),
    "walgreens": ("Walgreens", ("walgreens", "walgreen")),
    "whole-foods-market": ("Whole Foods Market", ("whole foods",)),
    "yummi-sushi": ("Yummi Sushi", ("yummi sushi",)),
}
# "Pagliacci Pizza INC" -> "Pagliacci Pizza", "Boeing Co -" -> "Boeing Co"
_LEGAL_SUFFIX = re.compile(r"(?:[\s,.-]+(?:inc|llc|ltd|corp)\.?)*[\s,.-]*$", re.IGNORECASE)
_PREFIXES = sorted(
    ((p, slug) for slug, (_, ps) in CURATED.items() for p in ps), key=lambda x: -len(x[0])
)


def brand_key(name_normalized: str) -> str:
    """'safeway inc 494' -> 'safeway'. '7 eleven store 2360 14360a' -> '7 eleven'."""
    toks = name_normalized.split()
    if toks[:1] == ["the"]:
        toks = toks[1:]
    out: list[str] = []
    for i, t in enumerate(toks):
        if i and any(c.isdigit() for c in t):
            break  # a store number. What follows is usually the branch name
        out.append(t)
    while out and out[-1] in _FILLER:
        out.pop()
    return " ".join(out)


def curated(key: str) -> str | None:
    """The curated slug for a key, longest prefix first."""
    for p, slug in _PREFIXES:
        if key == p or key.startswith(p + " "):
            return slug
    return None


@dataclass(frozen=True)
class Place:
    id: UUID
    name_normalized: str
    display_name: str | None
    address: str | None


def group(places: list[Place]) -> tuple[dict[str, tuple[str, str]], dict[UUID, tuple[str, str]]]:
    """Returns (chains, members). chains: slug -> (name, match).
    members: establishment_id -> (slug, matched key)."""
    by_slug: dict[str, list[tuple[Place, str]]] = defaultdict(list)
    for p in places:
        key = brand_key(p.name_normalized)
        if not key or key in IGNORE or key.endswith(" school"):  # school kitchens
            continue
        slug = curated(key) or key.replace(" ", "-")
        by_slug[slug].append((p, key))

    chains: dict[str, tuple[str, str]] = {}
    members: dict[UUID, tuple[str, str]] = {}
    for slug, found in by_slug.items():
        addresses = {p.address for p, _ in found if p.address}
        if slug in CURATED:
            if len(addresses) < MIN_ADDRESSES_CURATED:
                continue
            chains[slug] = (CURATED[slug][0], "curated")
        else:
            if len(addresses) < MIN_ADDRESSES:
                continue
            chains[slug] = (_name([p for p, _ in found], found[0][1]), "name")
        for p, key in found:
            members[p.id] = (slug, key)
    return chains, members


def _name(places: list[Place], key: str) -> str:
    """The most common display name without a store number, else the key itself."""
    clean = Counter(
        p.display_name
        for p in places
        if p.display_name and not any(c.isdigit() or c == "#" for c in p.display_name)
    )
    if clean:
        best = min(clean, key=lambda n: (-clean[n], len(n), n))
        return _LEGAL_SUFFIX.sub("", best) or best
    return display_name(key.upper())


async def assign(conn: asyncpg.Connection, jurisdiction_id: UUID) -> dict:
    """Rebuild a jurisdiction's chains. Changes nothing when the names haven't changed."""
    rows = await conn.fetch(
        "select id, name_normalized, display_name, upper(address_line1) as address "
        "from establishment where jurisdiction_id = $1",
        jurisdiction_id,
    )
    chains, members = group([Place(*r.values()) for r in rows])

    status = await conn.execute(
        """
        insert into chain (jurisdiction_id, slug, name, match)
        select $1, s, n, m from unnest($2::text[], $3::text[], $4::text[]) as r (s, n, m)
        on conflict (jurisdiction_id, slug) do update set name = excluded.name,
          match = excluded.match
        where (chain.name, chain.match) is distinct from (excluded.name, excluded.match)
        """,
        jurisdiction_id,
        list(chains),
        [v[0] for v in chains.values()],
        [v[1] for v in chains.values()],
    )
    written = int(status.rsplit(" ", 1)[-1])
    status = await conn.execute(
        """
        insert into chain_member (establishment_id, chain_id, matched_key)
        select r.eid, c.id, r.k
        from unnest($2::uuid[], $3::text[], $4::text[]) as r (eid, s, k)
        join chain c on c.jurisdiction_id = $1 and c.slug = r.s
        on conflict (establishment_id) do update set chain_id = excluded.chain_id,
          matched_key = excluded.matched_key
        where (chain_member.chain_id, chain_member.matched_key)
          is distinct from (excluded.chain_id, excluded.matched_key)
        """,
        jurisdiction_id,
        list(members),
        [v[0] for v in members.values()],
        [v[1] for v in members.values()],
    )
    written += int(status.rsplit(" ", 1)[-1])
    status = await conn.execute(
        """
        delete from chain_member m using establishment e
        where e.id = m.establishment_id and e.jurisdiction_id = $1
          and not m.establishment_id = any($2::uuid[])
        """,
        jurisdiction_id,
        list(members),
    )
    removed = int(status.rsplit(" ", 1)[-1])
    status = await conn.execute(
        "delete from chain where jurisdiction_id = $1 and not slug = any($2::text[])",
        jurisdiction_id,
        list(chains),
    )
    removed += int(status.rsplit(" ", 1)[-1])
    return {"chains": len(chains), "chain_rows_written": written, "chain_rows_removed": removed}
