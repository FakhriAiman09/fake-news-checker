import os

import pytest
from pydantic import ValidationError

import config
from ratelimit import RateLimiter
from schemas import FeedbackRequest, FactCheckRequest, ImageCheckRequest, VideoCheckRequest


def test_env_file_supports_inline_comments(tmp_path, monkeypatch):
    (tmp_path / ".env").write_text(
        "# comment\nTEST_CFG_A=firebase   # use firestore\nTEST_CFG_B=\"quoted value\"\nTEST_CFG_C=https://x.org/#frag\n",
        encoding="utf-8")
    monkeypatch.setattr(config, "BASE_DIR", tmp_path)
    for name in ("TEST_CFG_A", "TEST_CFG_B", "TEST_CFG_C"):
        os.environ.pop(name, None)
    try:
        config.load_local_env()
        assert os.environ["TEST_CFG_A"] == "firebase"
        assert os.environ["TEST_CFG_B"] == "quoted value"
        assert os.environ["TEST_CFG_C"] == "https://x.org/#frag"  # '#' without a space before it is part of the value
    finally:
        for name in ("TEST_CFG_A", "TEST_CFG_B", "TEST_CFG_C"):
            os.environ.pop(name, None)


def test_missing_anthropic_key_has_a_helpful_error(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    with pytest.raises(RuntimeError, match="ANTHROPIC_API_KEY"):
        config.get_anthropic_api_key()


def test_bad_integers_fall_back_to_defaults(monkeypatch):
    monkeypatch.setenv("TEST_INT", "abc")
    assert config._int("TEST_INT", 7) == 7


def test_fact_check_request_requires_text():
    with pytest.raises(ValidationError):
        FactCheckRequest(transcript="   ")
    assert FactCheckRequest(transcript=" hello ").transcript == "hello"


def test_image_request_accepts_data_urls():
    assert ImageCheckRequest(base64Image="data:image/png;base64,AAAA").base64Image == "AAAA"
    assert ImageCheckRequest(base64Image="AAAA", mimeType="").mimeType == "image/jpeg"


def test_video_request_limits_frames():
    assert VideoCheckRequest(frames=["AAA"] * 6).frames == ["AAA"] * 6
    with pytest.raises(ValidationError):
        VideoCheckRequest(frames=["AAA"] * 9)
    with pytest.raises(ValidationError):
        VideoCheckRequest(frames=[])


def test_feedback_request_validates_verdict_and_confidence():
    assert FeedbackRequest(suggestedVerdict="TRUE", confidence=80).suggestedVerdict == "TRUE"
    with pytest.raises(ValidationError):
        FeedbackRequest(suggestedVerdict="MAYBE")
    with pytest.raises(ValidationError):
        FeedbackRequest(confidence=150)


def test_rate_limiter_blocks_then_recovers():
    rl = RateLimiter(window_seconds=60)
    assert rl.check("a", 2, now=0) == (True, 0)
    assert rl.check("a", 2, now=1) == (True, 0)
    allowed, retry = rl.check("a", 2, now=2)
    assert not allowed and retry >= 1
    assert rl.check("b", 2, now=2)[0]            # other clients unaffected
    assert rl.check("a", 2, now=61)[0]           # window passed


def test_rate_limit_of_zero_means_unlimited():
    rl = RateLimiter()
    assert all(rl.check("a", 0)[0] for _ in range(100))
