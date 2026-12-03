import config
import pipeline
from conftest import review
from google_factcheck import summarize


def fake_claims(n=2):
    return [{"id": i + 1, "claim": f"claim {i + 1}", "claimEnglish": f"claim {i + 1}", "countries": []} for i in range(n)]


def google_for(*reviews_per_claim):
    return [{"reviews": r, "summary": summarize(r)} for r in reviews_per_claim]


def patch_pipeline(monkeypatch, google, searched):
    monkeypatch.setattr(pipeline, "extract_claims", lambda *a, **k: fake_claims(len(google)))
    monkeypatch.setattr(pipeline, "lookup_claims", lambda claims: google)

    def verify(claims, g, use_search=True):
        searched.append((len(claims), use_search))
        return [{**c, "verdict": "FALSE", "confidence": 80, "explanation": "e", "regionalNote": "",
                 "agreesWithFactCheckers": None, "sources": []} for c in claims]

    monkeypatch.setattr(pipeline, "verify_claims", verify)
    monkeypatch.setattr(pipeline, "validate_claim_sources", lambda claims: claims)


def test_settled_claims_skip_paid_search(monkeypatch):
    monkeypatch.setattr(config, "SKIP_SEARCH_WHEN_FACTCHECKED", True)
    searched = []
    patch_pipeline(monkeypatch, google_for([review("refutes")], []), searched)
    result = pipeline.run_fact_check("text")
    assert result["searchedClaims"] == 1 and result["settledByFactCheckers"] == 1
    assert sorted(searched) == [(1, False), (1, True)] or sorted(searched) == [(1, True), (1, False)]
    assert [c["webSearched"] for c in result["claims"]] == [False, True]
    assert result["pipelineVersion"] == pipeline.PIPELINE_VERSION
    assert isinstance(result["pageTrust"], int)


def test_conflicting_factcheckers_are_not_treated_as_settled(monkeypatch):
    monkeypatch.setattr(config, "SKIP_SEARCH_WHEN_FACTCHECKED", True)
    searched = []
    patch_pipeline(monkeypatch, google_for([review("refutes"), review("supports", name="B")]), searched)
    result = pipeline.run_fact_check("text")
    assert result["settledByFactCheckers"] == 0 and (1, True) in searched


def test_skip_can_be_switched_off(monkeypatch):
    monkeypatch.setattr(config, "SKIP_SEARCH_WHEN_FACTCHECKED", False)
    searched = []
    patch_pipeline(monkeypatch, google_for([review("refutes")]), searched)
    assert pipeline.run_fact_check("text")["settledByFactCheckers"] == 0


def test_no_claims_short_circuits(monkeypatch):
    monkeypatch.setattr(pipeline, "extract_claims", lambda *a, **k: [])
    assert pipeline.run_fact_check("text") == {"claims": [], "pageTrust": None, "pipelineVersion": pipeline.PIPELINE_VERSION}


def test_progress_stages_are_reported_in_order(monkeypatch):
    patch_pipeline(monkeypatch, google_for([]), [])
    stages = []
    pipeline.run_fact_check("text", progress=lambda stage, info: stages.append(stage))
    assert stages == list(pipeline.STAGES)


def test_a_broken_progress_listener_does_not_break_the_check(monkeypatch):
    patch_pipeline(monkeypatch, google_for([]), [])

    def boom(stage, info):
        raise RuntimeError("listener bug")

    assert pipeline.run_fact_check("text", progress=boom)["claims"]


# ── media verdicts ──

ANALYSIS = {"aiLikelihood": 50, "description": "a flooded street in Kuala Lumpur", "extractedText": None, "signals": ["s"]}


def patch_media(monkeypatch, exact=(), related=()):
    monkeypatch.setattr(pipeline, "search_image", lambda url: list(exact))
    monkeypatch.setattr(pipeline, "search_text", lambda q, page_size=3: list(related))


def test_media_estimate_is_capped_without_corroboration(monkeypatch):
    patch_media(monkeypatch)
    r = pipeline.media_verdict({**ANALYSIS, "aiLikelihood": 99})
    assert r["verdict"] == "LIKELY_AI" and r["confidence"] <= 70 and r["estimate"] is True
    assert r["source"] == "claude-vision"


def test_exact_ai_rating_overrides_the_estimate(monkeypatch):
    patch_media(monkeypatch, exact=[review("refutes", ai=True, manipulated=True)])
    r = pipeline.media_verdict({**ANALYSIS, "aiLikelihood": 20}, "https://example.org/i.jpg")
    assert r["verdict"] == "LIKELY_AI" and r["confidence"] >= 75 and r["exactMatch"] and not r["estimate"]


def test_manipulated_but_not_ai_gets_its_own_verdict(monkeypatch):
    patch_media(monkeypatch, exact=[review("refutes", manipulated=True)])
    r = pipeline.media_verdict(ANALYSIS, "https://example.org/i.jpg")
    assert r["verdict"] == "MANIPULATED" and r["flags"]


def test_confirmed_authentic_image_scores_real(monkeypatch):
    patch_media(monkeypatch, exact=[review("supports")])
    assert pipeline.media_verdict({**ANALYSIS, "aiLikelihood": 60}, "https://example.org/i.jpg")["verdict"] == "LIKELY_REAL"


def test_related_flags_only_nudge(monkeypatch):
    patch_media(monkeypatch, related=[review("refutes", ai=True, name="R")])
    r = pipeline.media_verdict({**ANALYSIS, "aiLikelihood": 50})
    assert r["aiScore"] == 0.65 and r["estimate"] is True and r["exactMatch"] is False


def test_embedded_ai_label_is_strong_evidence(monkeypatch):
    patch_media(monkeypatch)
    prov = {"verdict": "ai_marker", "aiMarkers": ["IPTC digital source type: trained algorithmic media (AI-generated)"]}
    r = pipeline.media_verdict({**ANALYSIS, "aiLikelihood": 10}, provenance=prov)
    assert r["verdict"] == "LIKELY_AI" and r["confidence"] >= 75 and not r["estimate"]
    assert r["provenance"] is prov and any("metadata" in a["reason"] for a in r["adjustments"])


def test_camera_metadata_only_nudges_down(monkeypatch):
    patch_media(monkeypatch)
    r = pipeline.media_verdict({**ANALYSIS, "aiLikelihood": 50}, provenance={"verdict": "camera_metadata"})
    assert r["aiScore"] == 0.4 and r["estimate"] is True
