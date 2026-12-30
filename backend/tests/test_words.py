"""Splitting a search into words."""

import re

import pytest

from klybite.api import words


def test_filler_goes_unless_it_is_all_there_is():
    assert words.words(words.clean("McDonald\u2019s on S. 320th")) == ["mcdonalds", "s", "320th"]
    assert words.words("the") == ["the"]


@pytest.mark.parametrize(
    ("word", "text", "hit"),
    [
        ("320th", "2302 s 320th st", True),
        ("320th", "s 320 st", True),
        ("320th", "s 3200 st", False),
        ("20th", "s 320th st", False),
        ("street", "9 a st", True),
        ("street", "9 a starbucks", False),
        ("st", "9 a street", True),
        ("northeast", "4411 ne sunset blvd", True),
        ("starb", "starbucks", True),
    ],
)
def test_pattern(word, text, hit):
    # Postgres writes \m and \M for the start and end of a word
    rx = words.pattern(word).replace(r"\m", r"\b").replace(r"\M", r"\b")
    assert bool(re.search(rx, text)) is hit
