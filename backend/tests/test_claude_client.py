import pytest

import claude_client as cc
import config


def text_response(text, stop="end_turn"):
    return {"stop_reason": stop, "content": [{"type": "text", "text": text}]}


def tool_response(data):
    return {"stop_reason": "tool_use", "content": [{"type": "tool_use", "name": "submit_result", "input": data}]}


def test_parse_json_variants():
    assert cc.parse_json('{"a": 1}') == {"a": 1}
    assert cc.parse_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert cc.parse_json('Sure! Here it is: {"a": 1} hope that helps') == {"a": 1}
    with pytest.raises(ValueError):
        cc.parse_json("no json here")


def test_final_text_drops_text_before_tool_calls():
    data = {"content": [
        {"type": "text", "text": "Let me search for that."},
        {"type": "server_tool_use"}, {"type": "web_search_tool_result"},
        {"type": "text", "text": '{"claims": []}'},
    ]}
    assert cc.final_text(data) == '{"claims": []}'


def test_structured_answer_is_used_and_forced_without_search(monkeypatch):
    seen = {}

    def fake(payload, timeout=240):
        seen.update(payload)
        return tool_response({"claims": [1]})

    monkeypatch.setattr(cc, "post_claude", fake)
    assert cc.ask_json("m", "sys", "hi", schema=cc.EXTRACT_SCHEMA) == {"claims": [1]}
    assert seen["tool_choice"] == {"type": "tool", "name": "submit_result"}
    assert seen["tools"][0]["input_schema"] is cc.EXTRACT_SCHEMA


def test_with_web_search_the_tool_choice_is_not_forced(monkeypatch):
    seen = {}

    def fake(payload, timeout=240):
        seen.update(payload)
        return tool_response({"claims": []})

    monkeypatch.setattr(cc, "post_claude", fake)
    search = {"type": "web_search_20250305", "name": "web_search"}
    cc.ask_json("m", "sys", "hi", tools=[search], schema=cc.VERIFY_SCHEMA)
    assert "tool_choice" not in seen
    assert [t["name"] for t in seen["tools"]] == ["web_search", "submit_result"]


def test_text_answer_is_accepted_in_structured_mode(monkeypatch):
    monkeypatch.setattr(cc, "post_claude", lambda p, timeout=240: text_response('{"claims": []}'))
    assert cc.ask_json("m", "s", "u", schema=cc.EXTRACT_SCHEMA) == {"claims": []}


def test_falls_back_to_plain_json_when_the_request_is_rejected(monkeypatch):
    calls = []

    def fake(payload, timeout=240):
        calls.append(payload)
        if len(calls) == 1:
            raise cc.ApiError("tools not supported", status=400)
        return text_response('{"claims": []}')

    monkeypatch.setattr(cc, "post_claude", fake)
    assert cc.ask_json("m", "s", "u", schema=cc.EXTRACT_SCHEMA) == {"claims": []}
    assert "tools" not in calls[1]


def test_outages_are_not_retried_as_plain_json(monkeypatch):
    monkeypatch.setattr(cc, "post_claude", lambda p, timeout=240: (_ for _ in ()).throw(cc.ApiError("overloaded", status=529)))
    with pytest.raises(cc.ApiError):
        cc.ask_json("m", "s", "u", schema=cc.EXTRACT_SCHEMA)


def test_structured_output_can_be_switched_off(monkeypatch):
    monkeypatch.setattr(config, "STRUCTURED_OUTPUT", False)
    seen = {}

    def fake(payload, timeout=240):
        seen.update(payload)
        return text_response('{"ok": true}')

    monkeypatch.setattr(cc, "post_claude", fake)
    assert cc.ask_json("m", "s", "u", schema=cc.EXTRACT_SCHEMA) == {"ok": True}
    assert "tools" not in seen


def test_plain_json_path_repairs_once(monkeypatch):
    replies = iter([text_response("oops not json"), text_response('{"ok": 1}')])
    monkeypatch.setattr(cc, "post_claude", lambda p, timeout=240: next(replies))
    assert cc.ask_json("m", "s", "u") == {"ok": 1}


def test_refusal_is_reported(monkeypatch):
    monkeypatch.setattr(cc, "post_claude", lambda p, timeout=240: {"stop_reason": "refusal", "content": []})
    with pytest.raises(RuntimeError, match="declined"):
        cc.ask_json("m", "s", "u")


def test_pause_turn_is_resumed(monkeypatch):
    replies = iter([{"stop_reason": "pause_turn", "content": [{"type": "text", "text": "..."}]},
                    text_response('{"done": true}')])
    monkeypatch.setattr(cc, "post_claude", lambda p, timeout=240: next(replies))
    assert cc.ask_json("m", "s", "u") == {"done": True}


def test_extract_claims_cleans_and_limits(monkeypatch):
    monkeypatch.setattr(config, "MAX_CLAIMS", 2)
    raw = {"claims": [
        {"claim": "A is true", "claimEnglish": "A is true", "countries": ["my", 5], "primarySnippetIndex": 1, "snippetIndexes": [1, 99]},
        {"claim": "", "claimEnglish": ""},
        {"claim": "Not tied to a snippet", "snippetIndexes": [99]},
        {"claim": "B is true", "countries": ["ID"], "snippetIndexes": [0]},
        {"claim": "C is true", "snippetIndexes": [0]},
    ]}
    monkeypatch.setattr(cc, "ask_json", lambda *a, **k: raw)
    snippets = [{"index": 0, "text": "x"}, {"index": 1, "text": "y"}]
    claims = cc.extract_claims("ignored", snippets=snippets)
    assert [c["claim"] for c in claims] == ["A is true", "B is true"]  # empty, untied and over-limit claims dropped
    assert claims[0]["countries"] == ["MY"] and claims[0]["snippetIndexes"] == [1]
    assert claims[1]["claimEnglish"] == "B is true"


def test_extract_claims_without_snippets(monkeypatch):
    monkeypatch.setattr(cc, "ask_json", lambda *a, **k: {"claims": [{"claim": "Water boils at 100 C", "countries": []}]})
    claims = cc.extract_claims("Water boils at 100 C")
    assert claims == [{"id": 1, "claim": "Water boils at 100 C", "claimEnglish": "Water boils at 100 C", "countries": []}]


def test_verify_claims_normalises_model_output(monkeypatch):
    raw = {"claims": [{"id": 1, "verdict": "false", "confidence": "90", "explanation": " nope ",
                       "agreesWithFactCheckers": True,
                       "sources": [{"url": "http://insecure.org/x", "name": "bad"},
                                   {"url": "https://a.org/x", "name": "A", "country": "my", "stance": "weird"}]}]}
    monkeypatch.setattr(cc, "ask_json", lambda *a, **k: raw)
    claims = [{"id": 1, "claim": "c1", "claimEnglish": "c1", "countries": []},
              {"id": 2, "claim": "c2", "claimEnglish": "c2", "countries": []}]
    google = [{"reviews": [], "summary": {}}] * 2
    out = cc.verify_claims(claims, google, use_search=False)
    assert out[0]["verdict"] == "FALSE" and out[0]["confidence"] == 90 and out[0]["explanation"] == "nope"
    assert out[0]["sources"] == [{"name": "A", "url": "https://a.org/x", "country": "MY", "stance": "mixed"}]
    assert out[1]["verdict"] == "UNVERIFIABLE" and out[1]["confidence"] == 30  # the model skipped claim 2


def test_verify_claims_without_search_tells_the_model(monkeypatch):
    seen = {}

    def fake(model, system, user, **kw):
        seen["system"], seen["tools"] = system, kw.get("tools")
        return {"claims": []}

    monkeypatch.setattr(cc, "ask_json", fake)
    cc.verify_claims([{"id": 1, "claim": "c", "claimEnglish": "c", "countries": []}],
                     [{"reviews": [], "summary": {}}], use_search=False)
    assert seen["tools"] is None and "WEB SEARCH IS OFF" in seen["system"]


def test_image_analysis_is_cleaned(monkeypatch):
    monkeypatch.setattr(cc, "ask_json", lambda *a, **k: {
        "hasText": True, "extractedText": "  ", "description": "x" * 500, "aiLikelihood": 250, "signals": ["a", 3]})
    out = cc.analyze_image("AAAA", "image/png")
    assert out["hasText"] is False and out["extractedText"] is None   # blank text means no text
    assert out["aiLikelihood"] == 100 and len(out["description"]) == 300 and out["signals"] == ["a"]


def test_analyze_frames_sends_at_most_eight_frames(monkeypatch):
    seen = {}
    monkeypatch.setattr(cc, "ask_json", lambda model, system, content, **k: seen.setdefault("c", content) and
                        {"hasText": False, "description": "", "aiLikelihood": 10, "signals": []})
    cc.analyze_frames(["AAA"] * 12)
    assert sum(1 for b in seen["c"] if b.get("type") == "image") == 8
