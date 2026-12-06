"""Finds cuss words in a review (English, Hindi and Telugu, romanised or in script) before it is saved.

It looks through the usual disguises: capital letters, numbers for letters (f0ck), symbols (sh!t, f*ck),
stretched letters (fuuuck), spaced or dotted letters (f u c k, f.u.c.k) and short forms (mc, bc, bsdk, wtf).
It returns WHERE the words are, so the page can underline them; it never keeps the text.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from app.services.kindness.wordlists import ALLOW, BLOCK_EXACT, BLOCK_SCRIPT, ENGLISH_STEMS, INDIC_PREFIXES

KIND_MESSAGE = "Keep it kind \U0001F64F Please change the underlined words and post again."

_LEET = str.maketrans({"0": "o", "1": "i", "!": "i", "|": "i", "3": "e", "4": "a", "@": "a", "5": "s", "$": "s", "7": "t", "8": "b", "9": "g", "+": "t", "€": "e", "£": "l"})
_INVISIBLE = dict.fromkeys(map(ord, "\u200b\u200c\u200d\u2060\ufeff\u00ad"), None)
_WORD = re.compile(r"[^\s]+", re.UNICODE)


@dataclass(frozen=True)
class Flag:
    start: int
    end: int


def _fold(token: str) -> str:
    """Lower case, accents off, numbers/symbols back to letters, and runs of the same letter squeezed."""
    t = unicodedata.normalize("NFKD", token.translate(_INVISIBLE)).casefold()
    t = "".join(ch for ch in t if not unicodedata.combining(ch) or ch > "\u0900")  # keep Indic vowel signs
    t = t.translate(_LEET)
    t = re.sub(r"[^\w]", "", t, flags=re.UNICODE).replace("_", "")
    return t


def _squeezed(t: str) -> list[str]:
    """Versions of a word with repeated letters shortened: fuuuuck -> fuck, and 3+ -> 2 (keeps 'ass' vs 'aaass')."""
    return list({re.sub(r"(.)\1{2,}", r"\1", t), re.sub(r"(.)\1{2,}", r"\1\1", t), re.sub(r"(.)\1+", r"\1", t)})


def _bad_word(token: str) -> bool:
    for t in {token, *_squeezed(token)}:
        if not t or t in ALLOW:
            continue
        if t in BLOCK_EXACT:
            return True
        if any(t.startswith(p) for p in INDIC_PREFIXES):
            return True
        if any(s in t for s in ENGLISH_STEMS):
            # innocent words that contain a stem are listed in ALLOW (scunthorpe, shiitake)
            if not any(a in t and s in a for a in ALLOW for s in ENGLISH_STEMS):
                return True
    return False


def check_text(text: str | None) -> list[Flag]:
    """Spans (start, end) of every unkind word. Empty list = fine to post."""
    if not text:
        return []
    flags: list[Flag] = []
    raw = text.translate(_INVISIBLE)
    if raw != text:  # invisible characters shift positions; compare on the cleaned text
        text = raw
    # native script: matched as written, anywhere
    low = text.casefold()
    for w in BLOCK_SCRIPT:
        for m in re.finditer(re.escape(w), low):
            flags.append(Flag(m.start(), m.end()))

    tokens = [(m.start(), m.end(), m.group()) for m in _WORD.finditer(text)]
    i = 0
    while i < len(tokens):
        s, e, tok = tokens[i]
        # spaced or dotted letters: f u c k / f.u.c.k  -> join a run of single characters
        j = i
        letters = []
        while j < len(tokens) and len(_fold(tokens[j][2])) <= 1 and len(tokens[j][2]) <= 2:
            letters.append(_fold(tokens[j][2]))
            j += 1
        if j - i >= 3:
            joined = "".join(letters)
            if _bad_word(joined):
                flags.append(Flag(tokens[i][0], tokens[j - 1][1]))
                i = j
                continue
        # dotted inside one token (f.u.c.k) is handled by _fold removing the dots
        # also split on slashes/hyphens/underscores/dots inside a token so "you-bastard" or "this.is.shit" still hits
        parts = [p for p in re.split(r"[-_/.,;:]+", tok)] if re.search(r"[-_/.,;:]", tok) else []
        hit = _bad_word(_fold(tok))
        if not hit and parts:
            hit = any(_bad_word(_fold(p)) for p in parts if len(_fold(p)) > 1)
        if hit:
            flags.append(Flag(s, e))
        i += 1

    # merge overlaps, sorted
    flags.sort(key=lambda f: (f.start, f.end))
    merged: list[Flag] = []
    for f in flags:
        if merged and f.start <= merged[-1].end:
            merged[-1] = Flag(merged[-1].start, max(merged[-1].end, f.end))
        else:
            merged.append(f)
    return merged
