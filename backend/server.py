from flask import Flask, request, jsonify
from flask_cors import CORS
from youtube_transcript_api import YouTubeTranscriptApi
from urllib.parse import urlparse, parse_qs
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
import firebase_admin
from firebase_admin import credentials, firestore
from faster_whisper import WhisperModel
import json
import tempfile
import os
import re
import base64 as _b64
import requests as _http_req
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlencode

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024  # 200 MB
CORS(app, origins=["http://localhost:5173"])

_whisper_model = None
OPENAI_API_URL = "https://api.openai.com/v1/responses"
def get_sightengine_creds():
    user   = os.environ.get("SIGHTENGINE_USER", "")
    secret = os.environ.get("SIGHTENGINE_SECRET", "")
    if not user or not secret:
        raise RuntimeError("SIGHTENGINE_USER and SIGHTENGINE_SECRET are not configured on the backend.")
    return user, secret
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
BASE_CLAIM_ITEM_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "claim": {"type": "string"},
        "verdict": {
            "type": "string",
            "enum": ["TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE"],
        },
        "confidence": {"type": "integer", "minimum": 0, "maximum": 100},
        "explanation": {"type": "string"},
        "sources": {
            "type": "array",
            "maxItems": 3,
            "items": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "name": {"type": "string"},
                    "url": {"type": "string"},
                },
                "required": ["name", "url"],
            },
        },
    },
    "required": [
        "claim",
        "verdict",
        "confidence",
        "explanation",
        "sources",
    ],
}
FACT_CHECK_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "claims": {
            "type": "array",
            "items": BASE_CLAIM_ITEM_SCHEMA,
        }
    },
    "required": ["claims"],
}
SNIPPET_CLAIM_ITEM_SCHEMA = {
    **BASE_CLAIM_ITEM_SCHEMA,
    "properties": {
        **BASE_CLAIM_ITEM_SCHEMA["properties"],
        "primarySnippetIndex": {"type": "integer"},
        "snippetIndexes": {
            "type": "array",
            "minItems": 1,
            "maxItems": 5,
            "items": {"type": "integer"},
        },
    },
    "required": [
        *BASE_CLAIM_ITEM_SCHEMA["required"],
        "primarySnippetIndex",
        "snippetIndexes",
    ],
}
SNIPPET_FACT_CHECK_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "claims": {
            "type": "array",
            "items": SNIPPET_CLAIM_ITEM_SCHEMA,
        }
    },
    "required": ["claims"],
}
BASE_SYSTEM_PROMPT = """You are a professional fact-checker.
Given a social media video transcript:
1. Extract every specific, checkable factual claim and skip opinions, predictions, instructions, and feelings.
2. Use web search to verify each claim before assigning a verdict.
3. The transcript may be in any language. Analyze claims in the original language, but write explanations in English.
4. Return only schema-valid JSON.
5. Keep "verdict" exactly one of: "TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE".
6. "confidence" must be an integer from 0 to 100.
7. Prefer primary sources and high-quality reporting.
8. Only include a source after opening the page and confirming it directly supports or refutes the claim.
9. Do not cite pages that are missing, broken, empty, generic homepages, search pages, category pages, tag pages, login pages, or pages showing messages such as "not found" or "content unavailable".
10. If you find credible sources, put them in "sources" using real HTTPS URLs.
11. If you cannot find a credible source for a claim but can still assess it, keep the claim and return "sources": [].
12. Do not put markdown links, bare URLs, citation parentheses, or source names inside "claim" or "explanation".
13. Put all citations only inside the "sources" array.
14. Make sure the sources are real and valid."""
SNIPPET_SYSTEM_PROMPT = f"""{BASE_SYSTEM_PROMPT}
For each claim also include:
- "primarySnippetIndex": the single best supporting transcript snippet index
- "snippetIndexes": 1-5 snippet indexes that support the claim

Rules for snippet references:
- Use only indexes that appear in the provided transcript.
- "primarySnippetIndex" must also appear inside "snippetIndexes".
- Do not invent timestamps.
- If a claim cannot be tied to a provided snippet, omit that claim."""
IMAGE_TEXT_EXTRACT_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "hasText": {"type": "boolean"},
        "extractedText": {"type": ["string", "null"]},
    },
    "required": ["hasText", "extractedText"],
}
IMAGE_TEXT_EXTRACT_PROMPT = """You are an expert at reading text from images.
Examine this image and:
1. Determine if it contains any readable text (headlines, captions, articles, social media posts, signs, subtitles, etc.)
2. If text is found, transcribe it completely and accurately.
Return JSON only: { "hasText": true/false, "extractedText": "full text here or null" }"""

def load_local_env():
    env_path = os.path.join(os.path.dirname(__file__), ".env")
    if not os.path.exists(env_path):
        return

    with open(env_path, "r", encoding="utf-8") as env_file:
        for raw_line in env_file:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip())

load_local_env()

def get_whisper_model():
    global _whisper_model
    if _whisper_model is None:
        _whisper_model = WhisperModel("base", device="cpu", compute_type="int8")
    return _whisper_model

def get_video_id(url):
    try:
        u = urlparse(url)
        if u.hostname == "youtu.be":
            return u.path.lstrip("/")
        if u.path.startswith("/shorts/"):
            return u.path.split("/shorts/")[1]
        return parse_qs(u.query).get("v", [None])[0]
    except:
        return None

def choose_transcript(transcript_list):
    transcripts = list(transcript_list)
    if not transcripts:
        return None

    def score(transcript):
        return (
            0 if transcript.language_code == "en" else 1,
            0 if not transcript.is_generated else 1,
            transcript.language.lower(),
        )

    return sorted(transcripts, key=score)[0]

def build_snippet_transcript(snippets):
    lines = []
    for snippet in snippets:
        index = snippet.get("index")
        text = str(snippet.get("text") or "").strip()
        lines.append(f"[{index}] {text}")
    return "\n".join(lines)

def strip_html_for_validation(content):
    text = re.sub(r"(?is)<script[^>]*>.*?</script>", " ", content)
    text = re.sub(r"(?is)<style[^>]*>.*?</style>", " ", text)
    text = re.sub(r"(?s)<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip().lower()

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

            if any(pattern in combined_text for pattern in SOFT_ERROR_PATTERNS):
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

def extract_refusal(data):
    output = data.get("output") or []
    for item in output:
        content = item.get("content") or []
        for part in content:
            if part.get("type") == "refusal" and part.get("refusal"):
                return part["refusal"]
    return None

def extract_output_text(data):
    output_text = data.get("output_text")
    if isinstance(output_text, str) and output_text.strip():
        return output_text

    output = data.get("output") or []
    for item in output:
        content = item.get("content") or []
        for part in content:
            text = part.get("text") or part.get("output_text")
            if isinstance(text, str) and text.strip():
                return text
    return ""

def explain_empty_response(data):
    error = (data.get("error") or {}).get("message")
    if error:
        return error

    if data.get("status") == "incomplete":
        reason = (data.get("incomplete_details") or {}).get("reason", "unknown")
        return f"OpenAI returned an incomplete response ({reason})."

    refusal = extract_refusal(data)
    if refusal:
        return refusal

    output = data.get("output") or []
    output_types = [item.get("type") for item in output if item.get("type")]
    if output_types:
        return f"OpenAI returned no final text output. Output items: {', '.join(output_types)}."

    return "OpenAI returned an empty response."

def get_openai_api_key():
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not configured on the backend.")
    return api_key

# ── Sightengine ───────────────────────────────────────────────────────────────

def call_sightengine_image(base64_image, mime_type):
    """Send a base64-encoded image to Sightengine's genai model."""
    se_user, se_secret = get_sightengine_creds()
    image_bytes = _b64.b64decode(base64_image)
    ext_map = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}
    ext = ext_map.get(mime_type, "jpg")
    resp = _http_req.post(
        "https://api.sightengine.com/1.0/check.json",
        files={"media": (f"image.{ext}", image_bytes, mime_type)},
        data={"models": "genai", "api_user": se_user, "api_secret": se_secret},
        timeout=30,
    )
    resp.raise_for_status()
    data = resp.json()
    if data.get("status") != "success":
        msg = (data.get("error") or {}).get("message", "Unknown Sightengine error")
        raise RuntimeError(f"Sightengine error: {msg}")
    return data

def call_sightengine_video_bytes(video_bytes, mime_type="video/mp4"):
    """Send raw video bytes to Sightengine's sync video genai check."""
    se_user, se_secret = get_sightengine_creds()
    resp = _http_req.post(
        "https://api.sightengine.com/1.0/video/check-sync.json",
        files={"video": ("video.mp4", video_bytes, mime_type)},
        data={"models": "genai", "api_user": se_user, "api_secret": se_secret},
        timeout=120,
    )
    resp.raise_for_status()
    data = resp.json()
    if data.get("status") != "success":
        msg = (data.get("error") or {}).get("message", "Unknown Sightengine error")
        raise RuntimeError(f"Sightengine error: {msg}")
    return data

def sightengine_score_to_verdict(score):
    if score >= 0.75: return "LIKELY_AI"
    if score >= 0.45: return "POSSIBLY_AI"
    if score <= 0.25: return "LIKELY_REAL"
    return "UNCERTAIN"

def sightengine_score_to_confidence(score):
    """Map 0-1 Sightengine score to 0-100 confidence (distance from 0.5 midpoint)."""
    return min(100, int(abs(score - 0.5) * 200))

def extract_text_from_image(base64_image, mime_type):
    """Use GPT-4.1 Vision to extract any visible text from an image."""
    payload = {
        "model": "gpt-4.1",
        "max_output_tokens": 1000,
        "input": [
            {"role": "system", "content": IMAGE_TEXT_EXTRACT_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "input_image", "image_url": f"data:{mime_type};base64,{base64_image}"},
                    {"type": "input_text", "text": "Extract any text visible in this image."},
                ],
            },
        ],
        "text": {
            "format": {
                "type": "json_schema",
                "name": "image_text_extract",
                "strict": True,
                "schema": IMAGE_TEXT_EXTRACT_SCHEMA,
            }
        },
    }
    data = post_openai(payload)
    raw = extract_output_text(data)
    if not raw.strip():
        return {"hasText": False, "extractedText": None}
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return {"hasText": False, "extractedText": None}

# ── Trust score ───────────────────────────────────────────────────────────────

# Keywords used to classify Google fact-checker textual ratings
_POSITIVE_RATING_WORDS = {
    "true", "correct", "accurate", "verified", "mostly true",
    "mostly correct", "largely true", "largely correct", "confirmed",
}
_NEGATIVE_RATING_WORDS = {
    "false", "fake", "misleading", "incorrect", "inaccurate",
    "mostly false", "largely false", "fabricated", "pants on fire",
    "pinocchio", "wrong", "debunked", "disputed", "unsubstantiated",
    "half true", "half-true", "mixed",
}

def _classify_google_rating(rating_text):
    """Return +1 (positive), -1 (negative), or 0 (neutral) for a textual rating."""
    if not rating_text:
        return 0
    lower = rating_text.lower()
    for word in _POSITIVE_RATING_WORDS:
        if word in lower:
            return 1
    for word in _NEGATIVE_RATING_WORDS:
        if word in lower:
            return -1
    return 0

def calculate_claim_trust_score(claim):
    """
    Combine OpenAI verdict/confidence + Google Fact Check ratings into a single
    trust score 0-100, where 100 = fully trustworthy, 0 = definitely false.
    """
    verdict    = (claim.get("verdict") or "UNVERIFIABLE").upper()
    confidence = max(0, min(100, int(claim.get("confidence") or 50)))

    # Base score — how much do we trust this claim is TRUE?
    base = {
        "TRUE":         confidence,
        "FALSE":        100 - confidence,
        "MISLEADING":   max(0, 50 - round((confidence - 50) * 0.7)),
        "UNVERIFIABLE": 40,
    }.get(verdict, 40)

    # Google modifier ±15 max
    google_sources = claim.get("googleSources") or []
    signals = [_classify_google_rating(s.get("rating", "")) for s in google_sources]
    signals = [s for s in signals if s != 0]  # drop neutrals

    if signals:
        net   = sum(signals)
        total = len(signals)
        delta = round((net / total) * 15)   # -15 to +15
        base  = max(0, min(100, base + delta))

    return base

def calculate_page_trust(claims):
    """
    Weighted average trust across all claims.
    FALSE claims are weighted 2×, MISLEADING 1.5× so they drag the score down more.
    Returns an integer 0-100.
    """
    if not claims:
        return 50

    weight_map = {"TRUE": 1.0, "FALSE": 2.0, "MISLEADING": 1.5, "UNVERIFIABLE": 1.0}
    total_weight = 0.0
    weighted_sum = 0.0

    for c in claims:
        verdict = (c.get("verdict") or "UNVERIFIABLE").upper()
        trust   = c.get("trustScore", 50)
        w       = weight_map.get(verdict, 1.0)
        weighted_sum  += trust * w
        total_weight  += w

    return round(weighted_sum / total_weight) if total_weight else 50

# ── Google Fact Check ─────────────────────────────────────────────────────────

GOOGLE_FACT_CHECK_URL = "https://factchecktools.googleapis.com/v1alpha1/claims:search"

def get_google_fact_check_key():
    return os.environ.get("GOOGLE_FACT_CHECK_KEY", "")

def call_google_fact_check(query, language_code="en", max_results=5):
    """
    Search Google Fact Check Tools API for a claim/query.
    Returns a list of fact-check sources: [{name, url, rating, date}]
    """
    api_key = get_google_fact_check_key()
    if not api_key:
        return []

    params = {
        "query":        query,
        "key":          api_key,
        "languageCode": language_code,
        "pageSize":     max_results,
    }
    url = f"{GOOGLE_FACT_CHECK_URL}?{urlencode(params)}"
    req = Request(url, headers={"Accept": "application/json"}, method="GET")

    try:
        with urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as err:
        print(f"[Google Fact Check] Error querying '{query[:60]}': {err}")
        return []

    sources = []
    for claim in (data.get("claims") or []):
        for review in (claim.get("claimReview") or []):
            publisher = review.get("publisher") or {}
            review_url = review.get("url", "").strip()
            name       = publisher.get("name") or publisher.get("site") or "Fact-checker"
            rating     = review.get("textualRating", "")
            date       = (review.get("reviewDate") or "")[:10]  # YYYY-MM-DD

            if not review_url.startswith("https://"):
                continue

            entry = {"name": name, "url": review_url}
            if rating:
                entry["rating"] = rating
            if date:
                entry["date"] = date
            sources.append(entry)

    return sources

def enrich_claims_with_google(claims, language_code="en"):
    """
    Query Google Fact Check for every claim in parallel, merge sources,
    then calculate a combined trustScore for each claim.
    """
    has_key = bool(get_google_fact_check_key())

    if has_key and claims:
        def fetch(claim_text):
            return call_google_fact_check(claim_text, language_code=language_code)

        with ThreadPoolExecutor(max_workers=min(len(claims), 8)) as executor:
            future_map = {
                executor.submit(fetch, c.get("claim", "")): i
                for i, c in enumerate(claims)
            }
            google_results = [[] for _ in claims]
            for future in as_completed(future_map):
                idx = future_map[future]
                try:
                    google_results[idx] = future.result()
                except Exception:
                    google_results[idx] = []
    else:
        google_results = [[] for _ in claims]

    enriched = []
    for claim, goog_sources in zip(claims, google_results):
        existing_urls = {s.get("url") for s in (claim.get("sources") or []) if s.get("url")}
        new_sources   = [s for s in goog_sources if s["url"] not in existing_urls]
        merged = {
            **claim,
            "sources":       (claim.get("sources") or []) + new_sources,
            "googleSources": goog_sources,
        }
        merged["trustScore"] = calculate_claim_trust_score(merged)
        enriched.append(merged)

    return enriched

def post_openai(payload):
    req = Request(
        OPENAI_API_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {get_openai_api_key()}",
        },
        method="POST",
    )

    try:
        with urlopen(req) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as err:
        body = err.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {}
        message = ((parsed.get("error") or {}).get("message")) or f"OpenAI API error {err.code}"
        raise RuntimeError(message) from err
    except URLError as err:
        raise RuntimeError(f"Could not reach OpenAI: {err.reason}") from err

def call_openai_fact_check(transcript, source_language_name=None, source_language=None, snippets=None):
    snippets = snippets or []
    has_snippets = isinstance(snippets, list) and len(snippets) > 0
    response_schema = SNIPPET_FACT_CHECK_SCHEMA if has_snippets else FACT_CHECK_SCHEMA
    response_schema_name = "snippet_fact_check_result" if has_snippets else "fact_check_result"
    language_context = ""
    if source_language_name or source_language:
        language_context = (
            f"Source transcript language: {source_language_name or 'Unknown'}"
            f"{f' ({source_language})' if source_language else ''}\n\n"
        )

    user_content = (
        "Fact-check this transcript. The transcript is split into indexed snippets. "
        "Use the snippet indexes in your output.\n\n"
        f"{language_context}{build_snippet_transcript(snippets)}"
        if has_snippets else
        f"Fact-check this transcript.\n\n{language_context}{transcript}"
    )

    payload = {
        "model": "gpt-4.1",
        "max_output_tokens": 5000,
        "tools": [{"type": "web_search"}],
        "input": [
            {"role": "system", "content": SNIPPET_SYSTEM_PROMPT if has_snippets else BASE_SYSTEM_PROMPT},
            {"role": "user", "content": user_content},
        ],
        "text": {
            "format": {
                "type": "json_schema",
                "name": response_schema_name,
                "strict": True,
                "schema": response_schema,
            }
        },
    }
    data = post_openai(payload)

    refusal = extract_refusal(data)
    if refusal:
        raise RuntimeError(refusal)

    raw = extract_output_text(data)
    if not raw.strip():
        raise RuntimeError(explain_empty_response(data))

    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as err:
        raise RuntimeError(
            f"Could not parse grounded fact-check response. Raw response starts with: {raw[:200]}"
        ) from err

    claims = parsed.get("claims")
    if not isinstance(claims, list):
        raise RuntimeError("OpenAI returned invalid claim data.")

    return validate_claim_sources(claims)

cred = credentials.Certificate(os.path.join(os.path.dirname(__file__), "firebase-key.json"))
firebase_admin.initialize_app(cred)
db = firestore.client()

@app.route("/transcript")
def transcript():
    url = request.args.get("url")

    if not url:
        return jsonify({"error": "Missing url parameter."}), 400

    video_id = get_video_id(url)
    if not video_id:
        return jsonify({"error": "Invalid YouTube URL."}), 400

    try:
        ytt = YouTubeTranscriptApi()
        transcript_list = ytt.list(video_id)
        selected = choose_transcript(transcript_list)
        if not selected:
            return jsonify({"error": "No captions available for this video."}), 404

        fetched = selected.fetch()
        snippets = [
            {
                "index": index,
                "text": snippet.text,
                "start": snippet.start,
                "duration": snippet.duration,
            }
            for index, snippet in enumerate(fetched)
        ]
        text = " ".join(snippet["text"] for snippet in snippets)
        return jsonify({
            "transcript": text,
            "snippets": snippets,
            "videoId": video_id,
            "sourceLanguage": selected.language_code,
            "sourceLanguageName": selected.language,
            "isGenerated": selected.is_generated,
        })

    except Exception as e:
        msg = str(e)
        if "disabled" in msg.lower() or "no transcript" in msg.lower():
            return jsonify({"error": "No captions available for this video."}), 404
        return jsonify({"error": "Could not fetch transcript: " + msg}), 500

@app.route("/results", methods=["GET"])
def get_results():
    video_id = request.args.get("videoId")
    if not video_id:
        return jsonify({"error": "Missing videoId parameter."}), 400

    doc = db.collection("fact_checks").document(video_id).get()
    if doc.exists:
        print(f"Cache hit for {video_id}")
        return jsonify({"cached": True, "data": doc.to_dict()})

    return jsonify({"cached": False})

@app.route("/results", methods=["POST"])
def save_results():
    body = request.get_json()
    video_id = body.get("videoId")
    claims = body.get("claims")
    schema_version = body.get("schemaVersion")

    if not video_id or claims is None:
        return jsonify({"error": "Missing videoId or claims."}), 400

    payload = {
        "videoId": video_id,
        "claims": claims,
        "cachedAt": firestore.SERVER_TIMESTAMP,
    }
    if schema_version is not None:
        payload["schemaVersion"] = schema_version

    db.collection("fact_checks").document(video_id).set(payload)

    print(f"Saved results for {video_id}")
    return jsonify({"saved": True})


@app.route("/transcribe", methods=["POST"])
def transcribe():
    if "file" not in request.files:
        return jsonify({"error": "No audio file provided"}), 400

    audio_file = request.files["file"]
    suffix = os.path.splitext(audio_file.filename or "audio.mp3")[1] or ".mp3"

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        audio_file.save(tmp.name)
        tmp_path = tmp.name

    try:
        model = get_whisper_model()
        segments_gen, info = model.transcribe(
            tmp_path,
            word_timestamps=True,
            vad_filter=True,
        )

        segments = []
        all_words = []
        for seg in segments_gen:
            segments.append({
                "start": round(seg.start, 3),
                "end":   round(seg.end,   3),
                "text":  seg.text.strip(),
            })
            if seg.words:
                for w in seg.words:
                    all_words.append({
                        "word":  w.word,
                        "start": round(w.start, 3),
                        "end":   round(w.end,   3),
                    })

        return jsonify({
            "segments": segments,
            "words":    all_words,
            "language": info.language,
        })
    finally:
        os.unlink(tmp_path)

@app.route("/fact-check", methods=["POST"])
def fact_check():
    payload = request.get_json(silent=True) or {}
    transcript = str(payload.get("transcript") or "").strip()
    source_language_name = payload.get("sourceLanguageName")
    source_language = payload.get("sourceLanguage")
    snippets = payload.get("snippets") or []

    if not transcript:
        return jsonify({"error": "Missing transcript."}), 400

    if not isinstance(snippets, list):
        return jsonify({"error": "snippets must be an array."}), 400

    try:
        lang = source_language or "en"

        # Run OpenAI fact-check and a broad Google pre-search simultaneously.
        # The Google pre-search on the full transcript warms up results so that
        # per-claim queries later are faster (Google CDN / cache effect).
        with ThreadPoolExecutor(max_workers=2) as pre_exec:
            openai_future = pre_exec.submit(
                call_openai_fact_check,
                transcript,
                source_language_name,
                source_language,
                snippets,
            )
            # Broad Google search runs concurrently — result not used directly,
            # but the API response is cached on Google's side for per-claim queries.
            if get_google_fact_check_key():
                broad_query = transcript[:200]  # first ~200 chars as broad query
                pre_exec.submit(call_google_fact_check, broad_query, lang, 3)

            claims = openai_future.result()   # raises RuntimeError on failure

        # Per-claim Google enrichment + trust score calculation
        claims = enrich_claims_with_google(claims, language_code=lang)
        page_trust = calculate_page_trust(claims)

        return jsonify({"claims": claims, "pageTrust": page_trust})
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


@app.route("/google-fact-check", methods=["GET"])
def google_fact_check_search():
    """Standalone Google Fact Check search — used by the extension or web UI."""
    query = request.args.get("query", "").strip()
    language = request.args.get("language", "en")

    if not query:
        return jsonify({"error": "Missing query parameter."}), 400

    if not get_google_fact_check_key():
        return jsonify({"error": "Google Fact Check API key not configured."}), 503

    results = call_google_fact_check(query, language_code=language, max_results=10)
    return jsonify({"results": results})

@app.route("/image-check", methods=["POST"])
def image_check():
    payload = request.get_json(silent=True) or {}
    base64_image = str(payload.get("base64Image") or "").strip()
    mime_type = str(payload.get("mimeType") or "image/jpeg").strip() or "image/jpeg"

    if not base64_image:
        return jsonify({"error": "Missing base64Image."}), 400

    try:
        # 1. Sightengine AI detection + GPT text extraction in parallel
        with ThreadPoolExecutor(max_workers=2) as exe:
            se_future   = exe.submit(call_sightengine_image, base64_image, mime_type)
            text_future = exe.submit(extract_text_from_image, base64_image, mime_type)
            se_data     = se_future.result()
            text_result = text_future.result()

        ai_score   = float((se_data.get("ai_generated") or {}).get("score", 0))
        verdict    = sightengine_score_to_verdict(ai_score)
        confidence = sightengine_score_to_confidence(ai_score)

        has_text       = text_result.get("hasText", False)
        extracted_text = text_result.get("extractedText") or None

        # 2. Fact-check any text found in the image
        text_claims     = None
        text_trust_score = None
        if has_text and extracted_text and len(extracted_text.strip()) > 30:
            try:
                raw_claims       = call_openai_fact_check(extracted_text)
                enriched         = enrich_claims_with_google(raw_claims)
                text_claims      = enriched
                text_trust_score = calculate_page_trust(enriched)
            except Exception:
                pass

        return jsonify({
            "verdict":        verdict,
            "aiScore":        round(ai_score, 3),
            "confidence":     confidence,
            "source":         "sightengine",
            "hasText":        has_text,
            "extractedText":  extracted_text,
            "textClaims":     text_claims,
            "textTrustScore": text_trust_score,
        })
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


@app.route("/video-ai-check", methods=["POST"])
def video_ai_check():
    if "file" not in request.files:
        return jsonify({"error": "No video file provided."}), 400

    video_file  = request.files["file"]
    video_bytes = video_file.read()
    mime_type   = video_file.content_type or "video/mp4"

    try:
        se_data = call_sightengine_video_bytes(video_bytes, mime_type)

        # Extract average AI score from per-frame data or summary
        frames = (se_data.get("data") or {}).get("frames") or []
        if frames:
            scores = [float((f.get("ai_generated") or {}).get("score", 0)) for f in frames]
            ai_score = sum(scores) / len(scores)
        else:
            summary = (se_data.get("summary") or {}).get("ai_generated") or {}
            ai_score = float(summary.get("score_avg", summary.get("score_max", 0)))

        verdict    = sightengine_score_to_verdict(ai_score)
        confidence = sightengine_score_to_confidence(ai_score)

        return jsonify({
            "verdict":    verdict,
            "aiScore":    round(ai_score, 3),
            "confidence": confidence,
            "source":     "sightengine",
        })
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions"

TIKTOK_SYSTEM_PROMPT = "\n".join([
    "You are an expert fact-checker and media analyst.",
    "",
    "You will receive a TikTok video transcript as a numbered, timestamped script.",
    "Your job has TWO phases - you MUST complete both in order:",
    "",
    "PHASE 1 - READ THE WHOLE VIDEO AS ONE NARRATIVE:",
    "Read every single line from start to finish before drawing any conclusions.",
    "Answer these questions about the video as a whole:",
    "  - What is the ONE main claim or thesis the creator is arguing?",
    "  - What emotion or frustration are they expressing?",
    "  - What is the arc: how do they open, build their case, and conclude?",
    "  - Are they venting, informing, persuading, or mocking?",
    "",
    "PHASE 2 - EXTRACT SUPPORTING POINTS AND FACT-CHECK EACH ONE:",
    "Identify the specific points/reasons the creator gives to SUPPORT their main claim.",
    "These are the building blocks of their argument - each bullet point they make.",
    "Fact-check each supporting point in the context of the full argument.",
    "A point that is technically true can still be misleading.",
    "A point that sounds alarming may be fair when you understand the full context.",
    "",
    "CRITICAL QUOTING RULE:",
    "All quote fields must be copied VERBATIM word-for-word from the numbered transcript.",
    "Always include the [Xs] timestamp. Never paraphrase or rewrite.",
    "",
    'Return ONLY valid JSON - no markdown, no backticks:',
    '{',
    '  "opening_quote": "Line 1 of the transcript verbatim with [Xs] timestamp",',
    '  "framing": "1 sentence: tone - alarmist, educational, opinionated, satirical, promotional, etc.",',
    '  "overall_argument": "2-3 sentences: the creator\'s full narrative arc from open to conclusion",',
    '  "main_claim": "The creator\'s single core thesis in one clear sentence",',
    '  "supporting_points": [',
    '    {',
    '      "point": "One specific reason or piece of evidence the creator gives to support their main claim",',
    '      "quote": "Exact verbatim line(s) with [Xs] timestamp where the creator makes this point",',
    '      "verdict": "true|false|mixed|uncertain",',
    '      "explanation": "Why this verdict in 1-2 sentences, in context of the full argument",',
    '      "sources": ["Brief source or reasoning note"]',
    '    }',
    '  ],',
    '  "argument_verdict": "true|false|mixed|uncertain",',
    '  "argument_verdict_explanation": "1-2 sentences: does the overall argument hold up even if some individual points are true?"',
    '}',
    "",
    "Rules:",
    "- Read the FULL transcript before writing a single word of output.",
    "- main_claim must be ONE sentence summarising the creator's thesis.",
    "- supporting_points are the bullet-point reasons they give - extract 3-6 of them.",
    "- quote fields must be verbatim with [Xs] timestamp.",
    "- argument_verdict judges the whole argument, not just individual points.",
])


@app.route("/tiktok-fact-check", methods=["POST"])
def tiktok_fact_check():
    payload = request.get_json(silent=True) or {}
    script = str(payload.get("script") or "").strip()

    if not script:
        return jsonify({"error": "Missing script."}), 400

    user_msg = (
        "Read this TikTok video transcript as a complete narrative from start to finish.\n\n"
        "STEP 1: Read every line before doing anything else. Understand the full arc of what the creator is saying.\n"
        "STEP 2: Only after reading everything, identify their argument and fact-check the claims they use to support it.\n\n"
        "Each line is a Whisper segment (grammatically complete sentence) with its real timestamp.\n\n"
        + script
    )

    req = Request(
        OPENAI_CHAT_URL,
        data=json.dumps({
            "model": "gpt-4.1",
            "max_tokens": 2000,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": TIKTOK_SYSTEM_PROMPT},
                {"role": "user",   "content": user_msg},
            ],
        }).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {get_openai_api_key()}",
        },
        method="POST",
    )

    try:
        with urlopen(req) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except HTTPError as err:
        body = err.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {}
        msg = ((parsed.get("error") or {}).get("message")) or f"OpenAI API error {err.code}"
        return jsonify({"error": msg}), 502
    except URLError as err:
        return jsonify({"error": f"Could not reach OpenAI: {err.reason}"}), 502

    try:
        result = json.loads(data["choices"][0]["message"]["content"])
    except (KeyError, json.JSONDecodeError) as err:
        return jsonify({"error": f"Could not parse GPT response: {err}"}), 502

    return jsonify(result)


if __name__ == "__main__":
    print("Python backend running at http://localhost:3001")
    app.run(port=3001, debug=True)
