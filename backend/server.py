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

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024  # 200 MB
CORS(app, origins=["http://localhost:5173"])

_whisper_model = None
OPENAI_API_URL = "https://api.openai.com/v1/responses"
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
IMAGE_CHECK_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "verdict": {"type": "string", "enum": ["LIKELY_AI", "POSSIBLY_AI", "LIKELY_REAL", "UNCERTAIN"]},
        "confidence": {"type": "integer"},
        "explanation": {"type": "string"},
        "signals": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["verdict", "confidence", "explanation", "signals"],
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
IMAGE_SYSTEM_PROMPT = """You are an expert at detecting AI-generated images.
Analyze the image and determine whether it was generated by AI or is a real photograph.
Look for telltale signs such as: unnatural textures, lighting inconsistencies, distorted hands/fingers/teeth,
watermarks or artifacts from diffusion models, overly smooth skin, background anomalies, and impossible geometry.
Return a JSON object with:
- verdict: LIKELY_AI, POSSIBLY_AI, LIKELY_REAL, or UNCERTAIN
- confidence: integer 0-100
- explanation: 1-3 sentences explaining your assessment
- signals: array of specific visual signals you observed (up to 5)"""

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
    validation_cache = {}
    validated_claims = []

    for claim in claims:
        sources = claim.get("sources") or []
        valid_sources = []

        for source in sources:
            if not isinstance(source, dict):
                continue

            source_url = str(source.get("url") or "").strip()
            if not source_url:
                continue

            is_valid, reason = validate_source_url(source_url, validation_cache)
            if is_valid:
                valid_sources.append(source)
            else:
                print(f"Dropped source for validation failure: {source_url} ({reason})")

        validated_claims.append({
            **claim,
            "sources": valid_sources,
        })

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

def call_openai_image_check(base64_image, mime_type):
    payload = {
        "model": "gpt-4.1",
        "max_output_tokens": 500,
        "input": [
            {"role": "system", "content": IMAGE_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "input_image", "image_url": f"data:{mime_type};base64,{base64_image}"},
                    {"type": "input_text", "text": "Analyze this image for signs of AI generation."},
                ],
            },
        ],
        "text": {
            "format": {
                "type": "json_schema",
                "name": "image_check_result",
                "strict": True,
                "schema": IMAGE_CHECK_SCHEMA,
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
            f"Could not parse image-check response. Raw response starts with: {raw[:200]}"
        ) from err

    required = ["verdict", "confidence", "explanation", "signals"]
    if not all(key in parsed for key in required):
        raise RuntimeError("OpenAI returned invalid image-check data.")

    return parsed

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
        claims = call_openai_fact_check(
            transcript,
            source_language_name=source_language_name,
            source_language=source_language,
            snippets=snippets,
        )
        return jsonify({"claims": claims})
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502

@app.route("/image-check", methods=["POST"])
def image_check():
    payload = request.get_json(silent=True) or {}
    base64_image = str(payload.get("base64Image") or "").strip()
    mime_type = str(payload.get("mimeType") or "image/jpeg").strip() or "image/jpeg"

    if not base64_image:
        return jsonify({"error": "Missing base64Image."}), 400

    try:
        result = call_openai_image_check(base64_image, mime_type)
        return jsonify(result)
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


if __name__ == "__main__":
    print("Python backend running at http://localhost:3001")
    app.run(port=3001, debug=True)
