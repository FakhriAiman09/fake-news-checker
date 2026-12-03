import base64
import io

from PIL import Image

import config
import routes


def png_b64(extra=b""):
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "green").save(buf, "PNG")
    return base64.b64encode(buf.getvalue() + extra).decode()


def test_health(client):
    body = client.get("/health").get_json()
    assert body["ok"] is True and body["anthropic"] is True and body["cache"] == "sqlite"


def test_unknown_route_returns_json(client):
    r = client.get("/nope")
    assert r.status_code == 404 and "error" in r.get_json()


# ── validation ──

def test_fact_check_rejects_bad_bodies(client):
    assert client.post("/fact-check", json={}).status_code == 400
    r = client.post("/fact-check", json={"transcript": "   "})
    assert r.status_code == 400 and r.get_json()["error"].startswith("Invalid request: transcript")
    assert client.post("/fact-check", data="not json", content_type="text/plain").status_code == 400
    assert client.post("/fact-check", json=["list"]).status_code == 400
    assert client.post("/fact-check", json={"transcript": "x", "snippets": "oops"}).status_code == 400


def test_other_routes_validate_too(client):
    assert client.post("/image-check", json={}).status_code == 400
    assert client.post("/video-ai-check", json={"frames": []}).status_code == 400
    assert client.post("/video-ai-check", json={"frames": ["a"] * 9}).status_code == 400
    assert client.post("/tiktok-fact-check", json={"script": ""}).status_code == 400
    assert client.post("/feedback", json={"suggestedVerdict": "MAYBE"}).status_code == 400


# ── fact-check ──

def test_fact_check_calls_the_pipeline(client, monkeypatch):
    seen = {}

    def fake(text, name, code, snippets, progress=None):
        seen.update(text=text, name=name, code=code, snippets=snippets)
        return {"claims": [], "pageTrust": None}

    monkeypatch.setattr(routes, "run_fact_check", fake)
    r = client.post("/fact-check", json={"transcript": " hello ", "sourceLanguageName": "Malay", "sourceLanguage": "ms"})
    assert r.status_code == 200 and seen == {"text": "hello", "name": "Malay", "code": "ms", "snippets": []}


def test_fact_check_reports_upstream_errors_as_502(client, monkeypatch):
    monkeypatch.setattr(routes, "run_fact_check", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("Anthropic is down")))
    r = client.post("/fact-check", json={"transcript": "x"})
    assert r.status_code == 502 and r.get_json()["error"] == "Anthropic is down"


def test_stream_sends_progress_then_result(client, monkeypatch):
    def fake(text, name, code, snippets, progress=None):
        progress("extracting", {})
        progress("verifying", {"claims": 2})
        return {"claims": [{"id": 1}], "pageTrust": 40}

    monkeypatch.setattr(routes, "run_fact_check", fake)
    r = client.post("/fact-check/stream", json={"transcript": "x"})
    text = r.get_data(as_text=True)
    assert r.mimetype == "text/event-stream"
    assert text.index('event: progress\ndata: {"stage": "extracting"}') < text.index('"stage": "verifying"') < text.index("event: result")
    assert '"pageTrust": 40' in text


def test_stream_reports_errors_in_band(client, monkeypatch):
    monkeypatch.setattr(routes, "run_fact_check", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("quota exceeded")))
    text = client.post("/fact-check/stream", json={"transcript": "x"}).get_data(as_text=True)
    assert "event: error" in text and "quota exceeded" in text


def test_stream_hides_unexpected_error_details(client, monkeypatch):
    monkeypatch.setattr(routes, "run_fact_check", lambda *a, **k: (_ for _ in ()).throw(KeyError("secret-internal")))
    text = client.post("/fact-check/stream", json={"transcript": "x"}).get_data(as_text=True)
    assert "event: error" in text and "secret-internal" not in text


# ── rate limiting ──

def test_paid_routes_are_rate_limited(client, monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_PER_MIN", 2)
    monkeypatch.setattr(routes, "run_fact_check", lambda *a, **k: {"claims": []})
    codes = [client.post("/fact-check", json={"transcript": "x"}).status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    blocked = client.post("/fact-check", json={"transcript": "x"})
    assert int(blocked.headers["Retry-After"]) >= 1 and "Too many" in blocked.get_json()["error"]
    assert client.get("/health").status_code == 200  # free routes are not limited


# ── images / video ──

ANALYSIS = {"hasText": False, "extractedText": None, "description": "a cat", "aiLikelihood": 40, "signals": []}


def test_image_check_returns_verdict_and_provenance(client, monkeypatch):
    monkeypatch.setattr(routes, "analyze_image", lambda b64, mime: ANALYSIS)
    r = client.post("/image-check", json={"base64Image": png_b64()})
    body = r.get_json()
    assert r.status_code == 200 and body["verdict"] in {"UNCERTAIN", "LIKELY_REAL"}
    assert body["provenance"]["verdict"] == "none" and body["estimate"] is True


def test_image_with_embedded_ai_label_is_flagged(client, monkeypatch):
    monkeypatch.setattr(routes, "analyze_image", lambda b64, mime: ANALYSIS)
    body = client.post("/image-check", json={"base64Image": png_b64(b"trainedAlgorithmicMedia")}).get_json()
    assert body["verdict"] == "LIKELY_AI" and body["provenance"]["verdict"] == "ai_marker"


def test_image_text_is_fact_checked_too(client, monkeypatch):
    monkeypatch.setattr(routes, "analyze_image", lambda b64, mime: {**ANALYSIS, "hasText": True,
                        "extractedText": "BREAKING: the moon is made of cheese, officials confirm today"})
    monkeypatch.setattr(routes, "run_fact_check", lambda text: {"claims": [{"id": 1}], "pageTrust": 12})
    body = client.post("/image-check", json={"base64Image": png_b64()}).get_json()
    assert body["textClaims"] == [{"id": 1}] and body["textTrustScore"] == 12


def test_video_check_uses_frames(client, monkeypatch):
    seen = {}
    monkeypatch.setattr(routes, "analyze_frames", lambda frames, mime: seen.setdefault("n", len(frames)) and ANALYSIS)
    r = client.post("/video-ai-check", json={"frames": ["AAA", "BBB", "CCC"]})
    assert r.status_code == 200 and seen["n"] == 3 and r.get_json()["provenance"] is None


# ── cache + feedback ──

def test_results_roundtrip(client):
    assert client.get("/results?videoId=abc").get_json() == {"cached": False}
    assert client.post("/results", json={"videoId": "abc", "claims": [{"id": 1}], "schemaVersion": 4}).get_json() == {"saved": True}
    got = client.get("/results?videoId=abc").get_json()
    assert got["cached"] and got["data"]["claims"] == [{"id": 1}] and got["data"]["schemaVersion"] == 4
    assert client.get("/results").status_code == 400
    assert client.post("/results", json={"videoId": "abc"}).status_code == 400


def test_feedback_roundtrip_is_local_only(client):
    assert client.post("/feedback", json={"claim": "Water is dry", "verdict": "TRUE", "suggestedVerdict": "FALSE",
                                          "comment": "obviously wrong"}).get_json() == {"saved": True}
    items = client.get("/feedback").get_json()["feedback"]
    assert items[0]["claim"] == "Water is dry" and items[0]["suggestedVerdict"] == "FALSE"
    outside = client.get("/feedback", environ_overrides={"REMOTE_ADDR": "8.8.8.8"})
    assert outside.status_code == 403
