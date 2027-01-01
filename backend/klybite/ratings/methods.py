"""Which method rates which state. States don't score inspections the same way, so a letter
only ever compares places within one state."""

from __future__ import annotations

from types import ModuleType

from klybite.ratings import kly_id, kly_wa

BY_STATE: dict[str, ModuleType] = {"US-WA": kly_wa, "US-ID": kly_id}
