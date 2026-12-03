from conftest import review
from google_factcheck import summarize
from trust import calculate_page_trust, diversity, score_claim

NO_GOOGLE = {"reviews": [], "summary": summarize([])}


def google(*reviews):
    return {"reviews": list(reviews), "summary": summarize(list(reviews))}


def claim(verdict="FALSE", confidence=80, urls=(), stance="refutes"):
    return {"id": 1, "claim": "x", "claimEnglish": "x", "countries": [], "verdict": verdict,
            "confidence": confidence, "sources": [{"name": u, "url": u, "country": "", "stance": stance} for u in urls]}


def reasons(result):
    return [a["reason"] for a in result["breakdown"]["adjustments"]]


THREE_REGIONS = ["https://www.bbc.co.uk/a", "https://www.thestar.com.my/a", "https://www.nytimes.com/a"]


def test_no_sources_is_penalised():
    r = score_claim(claim(confidence=80), NO_GOOGLE)
    assert r["confidence"] == 55
    assert "No verifiable sources" in reasons(r)


def test_factcheckers_agreeing_and_three_regions_raise_confidence():
    r = score_claim(claim("FALSE", 70, THREE_REGIONS), google(review("refutes")))
    assert r["confidence"] == 93  # 70 + 15 (fact-checkers) + 8 (3 regions)
    assert r["trustScore"] == 7
    assert r["breakdown"]["regionCount"] == 3
    assert r["breakdown"]["factCheckers"] == "agrees"


def test_disagreeing_with_factcheckers_lowers_and_caps_trust():
    r = score_claim(claim("TRUE", 80, THREE_REGIONS, "supports"), google(review("refutes")))
    assert r["confidence"] == 63  # 80 - 25 + 8
    assert r["trustScore"] <= 45  # never "trustworthy" when fact-checkers rated it false
    assert r["breakdown"]["factCheckers"] == "disagrees"
    assert any("differs from published fact-checks" in f for f in r["flags"])


def test_state_media_alone_is_penalised():
    r = score_claim(claim("TRUE", 60, ["https://www.aljazeera.com/x"], "supports"), NO_GOOGLE)
    assert r["confidence"] == 40
    assert "Only state-affiliated sources" in reasons(r)


def test_single_region_is_penalised():
    r = score_claim(claim("TRUE", 70, ["https://www.nytimes.com/a", "https://www.cnn.com/b"], "supports"), NO_GOOGLE)
    assert r["confidence"] == 60
    assert "Sources from one region only" in reasons(r)


def test_regions_that_disagree_are_flagged():
    sources = [
        {"url": "https://www.nytimes.com/a", "stance": "supports"},
        {"url": "https://www.thestar.com.my/a", "stance": "refutes"},
    ]
    c = {**claim("MISLEADING", 70), "sources": [{"name": "s", "country": "", **s} for s in sources]}
    r = score_claim(c, NO_GOOGLE)
    assert "Regions disagree" in reasons(r)
    assert r["breakdown"]["regionCount"] == 2


def test_unknown_outlets_are_not_counted_as_a_region():
    r = score_claim(claim("FALSE", 70, ["https://some-blog.example/post"]), NO_GOOGLE)
    assert r["breakdown"]["regionCount"] == 0
    assert "Sources not placed by country" in reasons(r)


def test_unverifiable_but_factcheckers_ruled():
    r = score_claim(claim("UNVERIFIABLE", 50, THREE_REGIONS), google(review("refutes")))
    assert "Fact-checkers have ruled on this" in reasons(r)
    assert r["trustScore"] == 40


def test_confidence_is_clamped():
    r = score_claim(claim("FALSE", 98, THREE_REGIONS), google(review("refutes")))
    assert r["confidence"] == 98


def test_every_adjustment_is_explained():
    r = score_claim(claim("FALSE", 70, THREE_REGIONS), google(review("refutes")))
    total = r["breakdown"]["aiConfidence"] + sum(a["delta"] for a in r["breakdown"]["adjustments"])
    assert r["confidence"] == min(98, max(5, total))


def test_diversity_ignores_state_media_for_region_count():
    sources = [{"type": "state", "region": "East Asia"}, {"type": "private", "region": "Europe", "stance": "supports"}]
    assert diversity(sources)["regions"] == ["Europe"]


def test_page_trust_weights_false_claims_more():
    claims = [{"verdict": "TRUE", "trustScore": 100}, {"verdict": "FALSE", "trustScore": 0}]
    assert calculate_page_trust(claims) == 33
    assert calculate_page_trust([]) == 50
