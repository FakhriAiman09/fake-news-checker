"""Stage 4: turn the AI verdict + fact-checker ratings + source diversity into one confidence and trust score.

confidence  how sure we are of the VERDICT (0-100)
trustScore  how likely the CLAIM is true (0-100; 100 = true, 0 = false)

Every adjustment is recorded in claim["breakdown"] so the UI can show why the number is what it is.
"""
from media_regions import classify_source

VERDICT_STANCE = {"TRUE": "supports", "FALSE": "refutes", "MISLEADING": "mixed", "UNVERIFIABLE": None}

# Source types that can show a position but should not, alone, establish a contested fact.
_WEAK_TYPES = {"state"}


def _clamp(value, lo=0, hi=100):
    return max(lo, min(hi, int(round(value))))


def annotate_sources(sources):
    """Attach country/region/type to every source (uses our list, not the model's word, when we know the outlet)."""
    out = []
    for s in sources:
        origin = classify_source(s.get("url"), s.get("country"))
        out.append({**s, "country": origin["country"], "region": origin["region"], "type": origin["type"]})
    return out


def diversity(sources):
    independent = [s for s in sources if s.get("type") not in _WEAK_TYPES and s.get("region") != "Unknown"]
    regions = sorted({s["region"] for s in independent})
    # Disagreement between regions: one region's outlets support while another's refute.
    stance_by_region = {}
    for s in independent:
        stance_by_region.setdefault(s["region"], set()).add(s.get("stance"))
    supporting = {r for r, st in stance_by_region.items() if "supports" in st}
    refuting = {r for r, st in stance_by_region.items() if "refutes" in st}
    conflict = bool(supporting and refuting and (supporting != refuting or len(supporting) > 1))
    return {
        "regions": regions,
        "regionCount": len(regions),
        "stateMediaOnly": bool(sources) and not independent and any(s.get("type") in _WEAK_TYPES for s in sources),
        "regionalConflict": conflict,
    }


def score_claim(claim, google):
    """claim: verified claim from Claude; google: {"reviews", "summary"} from google_factcheck."""
    verdict = claim.get("verdict", "UNVERIFIABLE")
    ai_conf = _clamp(claim.get("confidence", 50))
    sources = annotate_sources(claim.get("sources") or [])
    div = diversity(sources)
    summary = google["summary"]
    flags, adjustments = [], []
    conf = ai_conf

    # 1) Professional fact-checkers
    expected = VERDICT_STANCE.get(verdict)
    if summary["consensus"] is None:
        fact_check = "not covered"
    elif expected and summary["consensus"] == expected:
        fact_check = "agrees"
        conf += 15
        adjustments.append(("Fact-checkers agree", +15))
    elif expected is None:
        fact_check = "covered"  # we said UNVERIFIABLE but checkers have ruled: nudge down, flag it
        conf -= 10
        adjustments.append(("Fact-checkers have ruled on this", -10))
        flags.append("Professional fact-checkers have published a verdict; see their ratings.")
    else:
        fact_check = "disagrees"
        conf -= 25
        adjustments.append(("Fact-checkers disagree", -25))
        flags.append("This verdict differs from published fact-checks. Read both before relying on it.")
    if summary["aiFlagged"]:
        flags.append("Fact-checkers report AI-generated or deepfake media connected to this claim.")

    # 2) Breadth of evidence across world regions
    if not sources:
        conf -= 25
        adjustments.append(("No verifiable sources", -25))
    elif div["stateMediaOnly"]:
        conf -= 20
        adjustments.append(("Only state-affiliated sources", -20))
        flags.append("Only state-affiliated media were found; treat as one government's position.")
    elif div["regionCount"] == 0:
        conf -= 5
        adjustments.append(("Sources not placed by country", -5))
        flags.append("These outlets aren't in our region list, so cross-region confirmation couldn't be checked.")
    elif div["regionCount"] == 1:
        conf -= 10
        adjustments.append(("Sources from one region only", -10))
        flags.append("All sources come from one region; coverage elsewhere may differ.")
    elif div["regionCount"] >= 3:
        conf += 8
        adjustments.append(("Confirmed across 3+ regions", +8))
    if div["regionalConflict"]:
        conf -= 15
        adjustments.append(("Regions disagree", -15))
        flags.append("Media in different regions report this differently.")

    conf = _clamp(conf, 5, 98)

    # Trust = probability the claim is true, from verdict + final confidence.
    trust = {
        "TRUE": conf,
        "FALSE": 100 - conf,
        "MISLEADING": _clamp(50 - (conf - 50) * 0.7),
        "UNVERIFIABLE": 40,
    }.get(verdict, 40)
    if summary["consensus"] == "refutes" and fact_check == "disagrees":
        trust = min(trust, 45)  # never call something trustworthy that fact-checkers rated false

    return {
        **claim,
        "sources": sources,
        "googleSources": google["reviews"],
        "confidence": conf,
        "trustScore": _clamp(trust),
        "breakdown": {
            "aiConfidence": ai_conf,
            "factCheckers": fact_check,
            "factCheckerCount": summary["count"],
            "regions": div["regions"],
            "regionCount": div["regionCount"],
            "adjustments": [{"reason": r, "delta": d} for r, d in adjustments],
        },
        "flags": flags,
    }


def calculate_page_trust(claims):
    """Weighted average trust across claims; FALSE x2, MISLEADING x1.5 so they pull the score down more."""
    if not claims:
        return 50
    weights = {"TRUE": 1.0, "FALSE": 2.0, "MISLEADING": 1.5, "UNVERIFIABLE": 1.0}
    total = sum(weights.get(c.get("verdict"), 1.0) for c in claims)
    weighted = sum(c.get("trustScore", 50) * weights.get(c.get("verdict"), 1.0) for c in claims)
    return round(weighted / total) if total else 50
