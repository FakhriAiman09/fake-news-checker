"""Validation of source URLs the model cites (drops dead / soft-404 / low-value pages)."""
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

SOURCE_FETCH_TIMEOUT_SECONDS = 6
SOURCE_READ_LIMIT_BYTES = 20000
SOURCE_VALIDATION_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5",
    "Accept-Language": "en-US,en;q=0.9",
}
SOFT_ERROR_PATTERNS = [
    "404",
    "not found",
    "page not found",
    "content unavailable",
    "article removed",
    "page does not exist",
    "this page does not exist",
    "story is unavailable",
    "article is unavailable",
    "article is missing",
    "content is missing",
    "content no longer available",
    "page isn't available",
    "page is unavailable",
]
LOW_VALUE_URL_PATTERNS = [
    "/search",
    "/tag/",
    "/tags/",
    "/category/",
    "/categories/",
    "/archive",
    "/archives",
    "/login",
    "/signin",
]

def strip_html_for_validation(content):
    text = re.sub(r"(?is)<script[^>]*>.*?</script>", " ", content)
    text = re.sub(r"(?is)<style[^>]*>.*?</style>", " ", text)
    text = re.sub(r"(?s)<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip().lower()

def is_soft_error(title_text, body_text):
    """A 200 response that is really an error page. The bare "404" only counts in the title; the longer phrases
    count in the title or the opening of the page, so an article that merely mentions them is not dropped."""
    opening = body_text[:300]
    if "404" in title_text:
        return True
    return any(p in title_text or p in opening for p in SOFT_ERROR_PATTERNS if p != "404")


def validate_source_url(url, cache):
    cached = cache.get(url)
    if cached is not None:
        return cached

    parsed = urlparse(str(url or "").strip())
    if parsed.scheme != "https":
        cache[url] = (False, "non-https url")
        return cache[url]

    path_lower = (parsed.path or "").lower()
    query_lower = (parsed.query or "").lower()
    if any(pattern in path_lower for pattern in LOW_VALUE_URL_PATTERNS) or "search=" in query_lower:
        cache[url] = (False, "low-value url pattern")
        return cache[url]

    req = Request(url, headers=SOURCE_VALIDATION_HEADERS, method="GET")

    try:
        with urlopen(req, timeout=SOURCE_FETCH_TIMEOUT_SECONDS) as response:
            final_url = response.geturl()
            status = getattr(response, "status", None) or response.getcode()
            if status < 200 or status >= 300:
                cache[url] = (False, f"http {status}")
                return cache[url]

            final_parsed = urlparse(final_url)
            final_path_lower = (final_parsed.path or "").lower()
            final_query_lower = (final_parsed.query or "").lower()
            if any(pattern in final_path_lower for pattern in LOW_VALUE_URL_PATTERNS) or "search=" in final_query_lower:
                cache[url] = (False, "redirected to low-value page")
                return cache[url]

            content_type = (response.headers.get("Content-Type") or "").lower()
            if not any(token in content_type for token in ["text/html", "application/xhtml+xml", "text/plain"]):
                cache[url] = (False, f"unsupported content-type {content_type or 'unknown'}")
                return cache[url]

            body = response.read(SOURCE_READ_LIMIT_BYTES).decode("utf-8", errors="ignore")
            body_text = strip_html_for_validation(body)
            title_match = re.search(r"(?is)<title[^>]*>(.*?)</title>", body)
            title_text = strip_html_for_validation(title_match.group(1)) if title_match else ""
            combined_text = f"{title_text} {body_text}".strip()

            if is_soft_error(title_text, body_text):
                cache[url] = (False, "soft error page")
                return cache[url]

            if len(body_text) < 80:
                cache[url] = (False, "insufficient page content")
                return cache[url]

            cache[url] = (True, "ok")
            return cache[url]
    except HTTPError as err:
        cache[url] = (False, f"http {err.code}")
        return cache[url]
    except URLError as err:
        cache[url] = (False, f"url error: {err.reason}")
        return cache[url]
    except Exception as err:
        cache[url] = (False, f"validation error: {err}")
        return cache[url]

def validate_claim_sources(claims):
    """Validate all source URLs across all claims in parallel."""
    # Collect every unique URL we need to check
    all_urls = []
    for claim in claims:
        for source in (claim.get("sources") or []):
            if isinstance(source, dict):
                url = str(source.get("url") or "").strip()
                if url:
                    all_urls.append(url)

    unique_urls = list(set(all_urls))
    validation_cache = {}

    # Validate all URLs concurrently
    if not unique_urls:
        return [{**claim, "sources": []} for claim in claims]

    with ThreadPoolExecutor(max_workers=min(len(unique_urls), 12)) as executor:
        future_map = {executor.submit(validate_source_url, url, {}): url for url in unique_urls}
        for future in as_completed(future_map):
            url = future_map[future]
            try:
                is_valid, reason = future.result()
            except Exception as err:
                is_valid, reason = False, str(err)
            validation_cache[url] = (is_valid, reason)
            if not is_valid:
                print(f"Dropped source: {url} ({reason})")

    validated_claims = []
    for claim in claims:
        valid_sources = [
            s for s in (claim.get("sources") or [])
            if isinstance(s, dict)
            and validation_cache.get(str(s.get("url") or "").strip(), (False,))[0]
        ]
        validated_claims.append({**claim, "sources": valid_sources})


    return validated_claims
