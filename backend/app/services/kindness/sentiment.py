"""Positive / neutral / negative from the star rating plus plain word lists. No AI.

Stars set the starting point (4-5 positive, 3 neutral, 1-2 negative). If the words clearly argue the
other way (the opposite list leads by 2 or more), the label moves ONE step toward them, never two.
A negator in front of a word ("not good", "never clean", "nahi accha") swaps which list it counts for.
"""
from __future__ import annotations

import re

from app.services.kindness.wordlists import NEGATIVE, NEGATORS, POSITIVE

_TOKEN = re.compile(r"[a-z']+")
_STEPS = ["negative", "neutral", "positive"]


def _scores(text: str | None) -> tuple[int, int]:
    words = _TOKEN.findall((text or "").casefold().replace("’", "'"))
    pos = neg = 0
    for i, w in enumerate(words):
        is_pos, is_neg = w in POSITIVE, w in NEGATIVE
        if not (is_pos or is_neg):
            continue
        negated = any(prev in NEGATORS for prev in words[max(0, i - 2):i])
        if negated:
            is_pos, is_neg = is_neg, is_pos
        pos += int(is_pos)
        neg += int(is_neg)
    return pos, neg


def sentiment_of(rating: int, text: str | None) -> str:
    base = 2 if rating >= 4 else 1 if rating == 3 else 0
    pos, neg = _scores(text)
    if pos - neg >= 2:
        base = min(2, base + 1) if base < 2 else base
        if base == 0:
            base = 1
    elif neg - pos >= 2:
        base = max(0, base - 1)
    return _STEPS[base]
