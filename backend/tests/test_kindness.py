import pytest

from app.services.kindness import check_text, sentiment_of


def words(text):
    return [text[f.start:f.end] for f in check_text(text)]


@pytest.mark.parametrize("text", [
    "Great place, loved the PS5 setup and the staff were friendly.",
    "Scunthorpe assassin class pass glass shiitake Claude applauded Brandi grandiose mundane dengue Gandhi hello",
    "The cockpit seat and the cocktail menu were lovely, bass was loud",
    "Very nice, will come again with my cousin Randika",
    "ఆట చాలా బాగుంది", "बहुत अच्छा अनुभव रहा",
])
def test_clean_text_passes(text):
    assert check_text(text) == []


@pytest.mark.parametrize("text,bad", [
    ("this place is shit", "shit"),
    ("F U C K this", "F U C K"),
    ("f.u.c.k you", "f.u.c.k"),
    ("fuuuuck", "fuuuuck"),
    ("sh!t service", "sh!t"),
    ("f*ck", "f*ck"),
    ("what a b1tch", "b1tch"),
    ("owner is an a$$hole", "a$$hole"),
    ("MC BC staff", "MC"),
    ("bsdk waiter", "bsdk"),
    ("chutiya manager", "chutiya"),
    ("madarchod wifi", "madarchod"),
    ("ch00tiya", "ch00tiya"),
    ("lanja kodaka", "lanja"),
    ("dengu ra", "dengu"),
    ("నా కొడకా", "నా కొడకా"),
    ("यह चूतिया है", "चूतिया"),
    ("wtf is this", "wtf"),
    ("you-bastard", "you-bastard"),
])
def test_cuss_words_are_found(text, bad):
    got = words(text)
    assert got and bad in got[0] or any(bad in g for g in got), (text, got)


def test_spans_point_at_the_words():
    t = "the staff are shit and rude"
    f = check_text(t)[0]
    assert t[f.start:f.end] == "shit"


@pytest.mark.parametrize("stars,text,expect", [
    (5, "Loved it", "positive"), (4, "ok", "positive"), (3, "fine", "neutral"), (2, "meh", "negative"), (1, "bad", "negative"),
    (5, "dirty, slow, rude and noisy, terrible", "neutral"),
    (1, "great, friendly, clean and fast, amazing", "neutral"),
    (3, "great friendly clean place", "positive"),
    (3, "dirty slow rude", "negative"),
    (5, "not good, never clean", "neutral"),
    (4, "great", "positive"),
])
def test_sentiment(stars, text, expect):
    assert sentiment_of(stars, text) == expect
