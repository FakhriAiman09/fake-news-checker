import cache as cache_module
import config
from cache import SQLiteCache


def test_sqlite_roundtrip(tmp_path):
    c = SQLiteCache(str(tmp_path / "c.db"))
    assert c.get("vid") is None
    c.set("vid", {"videoId": "vid", "claims": [1, 2]})
    got = c.get("vid")
    assert got["claims"] == [1, 2] and got["cachedAt"]
    c.set("vid", {"videoId": "vid", "claims": []})  # overwrite
    assert c.get("vid")["claims"] == []


def test_feedback_is_stored_newest_first(tmp_path):
    c = SQLiteCache(str(tmp_path / "c.db"))
    c.add_feedback({"claim": "first"})
    c.add_feedback({"claim": "second", "suggestedVerdict": "TRUE"})
    items = c.list_feedback()
    assert [i["claim"] for i in items] == ["second", "first"] and items[0]["createdAt"]


def test_missing_firebase_key_falls_back_to_sqlite(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "CACHE_BACKEND", "firebase")
    monkeypatch.setattr(config, "FIREBASE_KEY_PATH", str(tmp_path / "does-not-exist.json"))
    monkeypatch.setattr(cache_module, "_cache", None)
    assert isinstance(cache_module.get_cache(), SQLiteCache)
