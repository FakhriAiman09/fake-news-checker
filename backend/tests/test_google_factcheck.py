import pytest

import google_factcheck as gf
from conftest import review


@pytest.mark.parametrize("rating,stance", [
    ("False", "refutes"), ("Mostly true", "supports"), ("Misleading", "mixed"), ("Half true", "mixed"),
    ("Not true", "refutes"), ("Palsu", "refutes"), ("Benar", "supports"), ("Falso", "refutes"),
    ("Partly false", "mixed"), ("", "unknown"), ("Unrated", "unknown"),
])
def test_rating_stance(rating, stance):
    assert gf.classify_rating(rating)["stance"] == stance


def test_ai_and_manipulated_flags():
    ai = gf.classify_rating("AI-generated image")
    assert ai["ai"] and ai["manipulated"] and ai["stance"] == "refutes"
    ctx = gf.classify_rating("Out of context")
    assert ctx["manipulated"] and not ctx["ai"]
    assert not gf.classify_rating("True")["manipulated"]


def test_summarize_consensus():
    assert gf.summarize([])["consensus"] is None
    assert gf.summarize([review("refutes")] * 3 + [review("supports")])["consensus"] == "refutes"
    assert gf.summarize([review("refutes"), review("supports")])["consensus"] == "mixed"
    s = gf.summarize([review("refutes", ai=True)])
    assert s["aiFlagged"] and s["manipulatedFlagged"] is False


def test_without_a_key_nothing_is_looked_up():
    assert gf.search_text("some reasonably long claim text") == []
    out = gf.lookup_claims([{"claim": "a claim to check", "claimEnglish": "a claim to check"}])
    assert out[0]["reviews"] == [] and out[0]["summary"]["consensus"] is None


def test_short_queries_and_non_http_images_are_skipped(monkeypatch):
    monkeypatch.setattr(gf, "_get", lambda *a, **k: pytest.fail("should not call the API"))
    assert gf.search_text("short") == []
    assert gf.search_image("file:///etc/passwd") == []


def test_reviews_from_api_response(monkeypatch):
    payload = {"claims": [{"text": "The earth is flat", "claimant": "x", "claimReview": [
        {"url": "https://factcheck.afp.com/a", "publisher": {"name": "AFP"}, "textualRating": "False",
         "reviewDate": "2025-01-02T00:00:00Z", "languageCode": "en"},
        {"url": "http://insecure.example/a", "textualRating": "False"},
    ]}]}
    monkeypatch.setattr(gf, "_get", lambda *a, **k: payload)
    out = gf.search_text("the earth is flat claim")
    assert len(out) == 1  # the http:// review is dropped
    assert out[0]["name"] == "AFP" and out[0]["stance"] == "refutes" and out[0]["date"] == "2025-01-02"
