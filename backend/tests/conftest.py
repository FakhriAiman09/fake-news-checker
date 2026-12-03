import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cache as cache_module  # noqa: E402
import config  # noqa: E402
import ratelimit  # noqa: E402


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    """Every test gets its own SQLite cache, a clean rate limiter and no real API keys."""
    monkeypatch.setattr(config, "SQLITE_PATH", str(tmp_path / "cache.sqlite3"))
    monkeypatch.setattr(config, "CACHE_BACKEND", "sqlite")
    monkeypatch.setattr(cache_module, "_cache", None)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setenv("GOOGLE_FACT_CHECK_KEY", "")
    ratelimit.limiter.reset()
    yield


@pytest.fixture
def app():
    from server import create_app
    return create_app()


@pytest.fixture
def client(app):
    return app.test_client()


def review(stance="refutes", ai=False, manipulated=False, region="Europe", name="Checker"):
    """A fake Google Fact Check review, shaped like google_factcheck._reviews_from output."""
    return {"name": name, "url": f"https://example.org/{name}", "rating": stance, "date": "", "language": "en",
            "claimReviewed": "", "claimant": "", "country": "GB", "region": region,
            "stance": stance, "ai": ai, "manipulated": manipulated}
