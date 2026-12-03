import sources
from sources import is_soft_error, validate_claim_sources, validate_source_url


class FakeResponse:
    def __init__(self, body, url="https://news.example.org/a", status=200, ctype="text/html; charset=utf-8"):
        self._body, self._url, self.status = body.encode(), url, status
        self.headers = {"Content-Type": ctype}

    def geturl(self):
        return self._url

    def getcode(self):
        return self.status

    def read(self, n=-1):
        return self._body if n < 0 else self._body[:n]

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def page(title, body):
    return f"<html><head><title>{title}</title></head><body><p>{body}</p></body></html>"


GOOD_BODY = "The ministry published new flood statistics on Tuesday, covering twelve districts and several rivers. " * 3


def fetch(monkeypatch, response):
    monkeypatch.setattr(sources, "urlopen", lambda req, timeout=None: response)


def test_good_article_is_kept(monkeypatch):
    fetch(monkeypatch, FakeResponse(page("Flood statistics released", GOOD_BODY)))
    assert validate_source_url("https://news.example.org/a", {}) == (True, "ok")


def test_article_that_merely_mentions_404_is_kept(monkeypatch):
    body = GOOD_BODY + " Reporting on error 404 pages and flight MH404 appears much later in this long article."
    fetch(monkeypatch, FakeResponse(page("Flood statistics released", body)))
    assert validate_source_url("https://news.example.org/a", {})[0] is True


def test_soft_404_in_title_is_dropped(monkeypatch):
    fetch(monkeypatch, FakeResponse(page("404 - Page not found", GOOD_BODY)))
    assert validate_source_url("https://news.example.org/a", {}) == (False, "soft error page")


def test_soft_error_text_at_top_of_page_is_dropped(monkeypatch):
    fetch(monkeypatch, FakeResponse(page("News", "Sorry, this page does not exist. " + GOOD_BODY)))
    assert validate_source_url("https://news.example.org/a", {})[0] is False


def test_http_urls_and_low_value_pages_are_dropped_without_a_request(monkeypatch):
    monkeypatch.setattr(sources, "urlopen", lambda *a, **k: (_ for _ in ()).throw(AssertionError("no request expected")))
    assert validate_source_url("http://news.example.org/a", {})[0] is False
    assert validate_source_url("https://news.example.org/search?q=x", {})[0] is False
    assert validate_source_url("https://news.example.org/tag/floods", {})[0] is False


def test_thin_pages_and_non_html_are_dropped(monkeypatch):
    fetch(monkeypatch, FakeResponse(page("Hi", "short")))
    assert validate_source_url("https://news.example.org/a", {})[1] == "insufficient page content"
    fetch(monkeypatch, FakeResponse("%PDF", ctype="application/pdf"))
    assert validate_source_url("https://news.example.org/b", {})[0] is False


def test_is_soft_error_helper():
    assert is_soft_error("404", "anything")
    assert not is_soft_error("flood report", "a long article " * 50 + "page not found")
    assert is_soft_error("flood report", "page not found. the link may be broken")


def test_validate_claim_sources_filters_per_claim(monkeypatch):
    monkeypatch.setattr(sources, "validate_source_url", lambda url, cache: ("good" in url, "x"))
    claims = [
        {"id": 1, "sources": [{"url": "https://good.org/1"}, {"url": "https://bad.org/1"}]},
        {"id": 2, "sources": [{"url": "https://bad.org/2"}]},
    ]
    out = validate_claim_sources(claims)
    assert [s["url"] for s in out[0]["sources"]] == ["https://good.org/1"]
    assert out[1]["sources"] == []


def test_validate_claim_sources_with_no_urls():
    assert validate_claim_sources([{"id": 1, "sources": []}, {"id": 2}]) == [
        {"id": 1, "sources": []}, {"id": 2, "sources": []}]
