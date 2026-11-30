"""The fact-check pipeline.

  content
    -> 1. Claude extracts checkable claims          (claude_client.extract_claims, no web search, cheap)
    -> 2. Google Fact Check looks each claim up     (google_factcheck.lookup_claims, free, all languages)
    -> 3. Claude verifies with web search, seeing   (claude_client.verify_claims, multinational sources)
          the fact-checkers' ratings
    -> 4. Dead/low-value source links are dropped   (sources.validate_claim_sources)
    -> 5. Confidence + trust are calculated         (trust.score_claim: AI confidence, fact-checker
                                                     agreement, regional diversity of sources)

Media (image / video frames) uses a filter of its own: Claude's visual estimate, then Google Fact Check
(reverse image lookup when a public URL is known, plus text lookups) can raise or lower the AI score.
"""
from concurrent.futures import ThreadPoolExecutor

import config
from claude_client import extract_claims, verify_claims
from google_factcheck import lookup_claims, search_image, search_text, summarize
from sources import validate_claim_sources
from trust import calculate_page_trust, score_claim

PIPELINE_VERSION = 2


def run_fact_check(text, source_language_name=None, source_language=None, snippets=None):
    claims = extract_claims(text, source_language_name, source_language, snippets)
    if not claims:
        return {"claims": [], "pageTrust": None, "pipelineVersion": PIPELINE_VERSION}
    google = lookup_claims(claims)

    # Cost saver: claims that fact-checkers have clearly settled are verified without paid web searches.
    settled, open_ = [], []
    for i, g in enumerate(google):
        s = g["summary"]
        clear = s["consensus"] in ("supports", "refutes") and s["counts"]["supports" if s["consensus"] == "refutes" else "refutes"] == 0
        (settled if config.SKIP_SEARCH_WHEN_FACTCHECKED and clear else open_).append(i)

    def run(indexes, use_search):
        return verify_claims([claims[i] for i in indexes], [google[i] for i in indexes], use_search=use_search)

    with ThreadPoolExecutor(max_workers=2) as pool:
        f_open = pool.submit(run, open_, True)
        f_settled = pool.submit(run, settled, False)
        by_index = dict(zip(open_, f_open.result())) | dict(zip(settled, f_settled.result()))

    verified = validate_claim_sources([by_index[i] for i in range(len(claims))])
    scored = []
    for i, (c, g) in enumerate(zip(verified, google)):
        item = score_claim(c, g)
        item["webSearched"] = i in open_
        scored.append(item)
    return {
        "claims": scored,
        "pageTrust": calculate_page_trust(scored),
        "pipelineVersion": PIPELINE_VERSION,
        "searchedClaims": len(open_),
        "settledByFactCheckers": len(settled),
    }


def _verdict(score):
    if score >= 0.75:
        return "LIKELY_AI"
    if score >= 0.45:
        return "POSSIBLY_AI"
    if score <= 0.25:
        return "LIKELY_REAL"
    return "UNCERTAIN"


def media_verdict(analysis, image_url=None):
    """Combine Claude's visual estimate with what fact-checkers have published about this media."""
    score = analysis["aiLikelihood"] / 100
    adjustments, flags = [], []

    # Strong evidence: a reverse-image match means fact-checkers reviewed THIS image.
    exact = search_image(image_url) if image_url else []
    exact_summary = summarize(exact)
    # Weak evidence: text matches on the description / OCR text may be about a similar but different image.
    queries = [q for q in (analysis.get("description"), (analysis.get("extractedText") or "")[:200]) if q]
    related = [r for q in queries for r in search_text(q, page_size=3) if r["url"] not in {e["url"] for e in exact}][:5]
    related_summary = summarize(related)

    capped = True  # pixels alone never give near-certainty
    if exact_summary["aiFlagged"]:
        score = max(score, 0.92); capped = False
        adjustments.append(("Fact-checkers rated this exact image AI-generated", "+"))
    elif exact_summary["manipulatedFlagged"]:
        score = max(score, 0.75); capped = False
        adjustments.append(("Fact-checkers rated this exact image altered or out of context", "+"))
        flags.append("Fact-checkers found this image manipulated or used out of context (not necessarily AI-made).")
    elif exact_summary["consensus"] == "supports":
        score = min(score, 0.2); capped = False
        adjustments.append(("Fact-checkers confirmed this exact image", "-"))
    elif related_summary["aiFlagged"] or related_summary["manipulatedFlagged"]:
        score = min(1.0, score + 0.15)
        adjustments.append(("Similar content was flagged by fact-checkers", "+"))
        flags.append("Fact-checkers flagged similar content. Check the linked reviews to see if it is the same image.")

    verdict = _verdict(score)
    if exact_summary["manipulatedFlagged"] and not exact_summary["aiFlagged"]:
        verdict = "MANIPULATED"  # real media that was edited or reused out of context, not AI-made
    confidence = int(abs(score - 0.5) * 200)
    confidence = min(70, confidence) if capped else min(95, max(confidence, 75))
    return {
        "verdict": verdict,
        "aiScore": round(score, 3),
        "confidence": confidence,
        "source": "claude-vision+factcheck" if (exact or related) else "claude-vision",
        "estimate": capped,
        "signals": analysis.get("signals", []),
        "description": analysis.get("description", ""),
        "factChecks": exact + related,
        "exactMatch": bool(exact),
        "adjustments": [{"reason": r, "direction": d} for r, d in adjustments],
        "flags": flags,
    }
