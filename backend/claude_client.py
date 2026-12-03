"""Anthropic (Claude) client: claim extraction, web-search verification, image/frame analysis, TikTok narrative check.

Plain HTTPS (no SDK) so there is nothing extra to install. Replies are requested as JSON in the prompt,
then parsed and validated here.
"""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import config
from prompts import (
    EXTRACT_SNIPPET_FIELDS,
    EXTRACT_SNIPPET_RULES,
    EXTRACT_SYSTEM_PROMPT,
    TIKTOK_SYSTEM_PROMPT,
    VERIFY_SYSTEM_PROMPT,
)

API_URL = "https://api.anthropic.com/v1/messages"
API_VERSION = "2023-06-01"
VERDICTS = {"TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE"}
STANCES = {"supports", "refutes", "mixed"}
SUBMIT_TOOL = "submit_result"
STRUCTURED_NOTE = (
    "\n\nDeliver your final answer by calling the submit_result tool with the same fields as the JSON described "
    "above (instead of writing JSON as text). Do not write anything else after calling it."
)


class ApiError(RuntimeError):
    """Anthropic returned an HTTP error. `status` lets callers tell a bad request (400) from an outage."""

    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


class _Fallback(Exception):
    """Structured output did not work out; use the plain-JSON path instead."""


# JSON schemas for tool-use ("structured") answers. The parsing code below still validates everything.
_STR_LIST = {"type": "array", "items": {"type": "string"}}
EXTRACT_SCHEMA = {
    "type": "object",
    "properties": {"claims": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "id": {"type": "integer"}, "claim": {"type": "string"}, "claimEnglish": {"type": "string"},
            "countries": _STR_LIST, "primarySnippetIndex": {"type": "integer"},
            "snippetIndexes": {"type": "array", "items": {"type": "integer"}},
        },
        "required": ["claim", "claimEnglish", "countries"],
    }}},
    "required": ["claims"],
}
VERIFY_SCHEMA = {
    "type": "object",
    "properties": {"claims": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "id": {"type": "integer"},
            "verdict": {"type": "string", "enum": sorted(VERDICTS)},
            "confidence": {"type": "integer", "minimum": 0, "maximum": 100},
            "explanation": {"type": "string"},
            "regionalNote": {"type": "string"},
            "agreesWithFactCheckers": {"type": ["boolean", "null"]},
            "sources": {"type": "array", "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"}, "url": {"type": "string"}, "country": {"type": "string"},
                    "stance": {"type": "string", "enum": sorted(STANCES)},
                },
                "required": ["name", "url", "country", "stance"],
            }},
        },
        "required": ["id", "verdict", "confidence", "explanation", "sources"],
    }}},
    "required": ["claims"],
}
IMAGE_SCHEMA = {
    "type": "object",
    "properties": {
        "hasText": {"type": "boolean"}, "extractedText": {"type": ["string", "null"]},
        "description": {"type": "string"}, "aiLikelihood": {"type": "integer", "minimum": 0, "maximum": 100},
        "signals": _STR_LIST,
    },
    "required": ["hasText", "description", "aiLikelihood", "signals"],
}


# ── low level ────────────────────────────────────────────────────────────────

def post_claude(payload, timeout=240):
    req = Request(
        API_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "content-type": "application/json",
            "x-api-key": config.get_anthropic_api_key(),
            "anthropic-version": API_VERSION,
        },
        method="POST",
    )
    try:
        with urlopen(req, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as err:
        body = err.read().decode("utf-8", errors="replace")
        try:
            message = (json.loads(body).get("error") or {}).get("message")
        except json.JSONDecodeError:
            message = None
        raise ApiError(message or f"Anthropic API error {err.code}", status=err.code) from err
    except URLError as err:
        raise RuntimeError(f"Could not reach Anthropic: {err.reason}") from err


def final_text(data):
    """Text of the final answer only (drops the 'let me search…' text that precedes tool calls)."""
    parts = []
    for block in data.get("content") or []:
        kind = block.get("type")
        if kind in ("server_tool_use", "web_search_tool_result", "tool_use"):
            parts = []
        elif kind == "text":
            parts.append(block.get("text") or "")
    return "".join(parts).strip()


def parse_json(text):
    text = (text or "").strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.I).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            try:
                return json.loads(text[start:end + 1])
            except json.JSONDecodeError:
                pass
    raise ValueError("model did not return valid JSON")


def _submitted(data):
    for block in data.get("content") or []:
        if block.get("type") == "tool_use" and block.get("name") == SUBMIT_TOOL and isinstance(block.get("input"), dict):
            return block["input"]
    return None


def _ask_structured(model, system, user_content, schema, max_tokens, tools):
    """Schema-checked answer through tool use. Raises _Fallback when the plain-JSON path should be used instead."""
    submit = {"name": SUBMIT_TOOL, "description": "Submit the final answer.", "input_schema": schema}
    messages = [{"role": "user", "content": user_content}]
    for _ in range(4):  # server-tool loops can pause; resume them
        payload = {"model": model, "max_tokens": max_tokens, "system": system + STRUCTURED_NOTE, "messages": messages}
        if tools:  # web search needs the model to decide when to stop searching, so it cannot be forced
            payload["tools"] = list(tools) + [submit]
        else:
            payload["tools"] = [submit]
            payload["tool_choice"] = {"type": "tool", "name": SUBMIT_TOOL}
        try:
            data = post_claude(payload)
        except ApiError as err:
            if err.status == 400:
                raise _Fallback(str(err)) from err  # request shape rejected before anything was spent
            raise
        if data.get("stop_reason") == "refusal":
            raise RuntimeError("Claude declined to analyze this content.")
        result = _submitted(data)
        if result is not None:
            return result
        if data.get("stop_reason") != "pause_turn":
            try:
                return parse_json(final_text(data))  # model answered in text instead: still fine
            except ValueError as err:
                raise _Fallback("no structured answer") from err
        messages = messages + [{"role": "assistant", "content": data["content"]}]
    raise _Fallback("too many pauses")


def ask_json(model, system, user_content, max_tokens=2000, tools=None, schema=None):
    """Call Claude and return parsed JSON. With `schema`, tries a schema-checked tool-use answer first.
    Handles pause_turn (long web searches) and one repair retry on the plain-JSON path."""
    if schema and config.STRUCTURED_OUTPUT:
        try:
            return _ask_structured(model, system, user_content, schema, max_tokens, tools)
        except _Fallback as why:
            print(f"[claude] structured output skipped ({why}); using plain JSON.")
    messages = [{"role": "user", "content": user_content}]
    for attempt in range(2):
        data = None
        for _ in range(4):  # server-tool loops can pause; resume them
            payload = {"model": model, "max_tokens": max_tokens, "system": system, "messages": messages}
            if tools:
                payload["tools"] = tools
            data = post_claude(payload)
            if data.get("stop_reason") != "pause_turn":
                break
            messages = messages + [{"role": "assistant", "content": data["content"]}]
        if data.get("stop_reason") == "refusal":
            raise RuntimeError("Claude declined to analyze this content.")
        text = final_text(data)
        try:
            return parse_json(text)
        except ValueError:
            if attempt == 1:
                raise RuntimeError(f"Could not parse Claude's response. It started with: {text[:200]!r}")
            messages = [
                {"role": "user", "content": user_content},
                {"role": "assistant", "content": text or "{}"},
                {"role": "user", "content": "That was not valid JSON. Reply again with ONLY the JSON object, no prose, no markdown fences."},
            ]
            tools = None  # no need to search again just to reformat


def _int(value, default=50):
    try:
        return max(0, min(100, int(round(float(value)))))
    except (TypeError, ValueError):
        return default


def _clip(text, limit):
    return (text or "")[:limit]


# ── Stage 1: extract claims ──────────────────────────────────────────────────

def build_snippet_transcript(snippets):
    return "\n".join(f"[{s.get('index')}] {str(s.get('text') or '').strip()}" for s in snippets)


def extract_claims(transcript, source_language_name=None, source_language=None, snippets=None):
    snippets = snippets if isinstance(snippets, list) else []
    with_snippets = bool(snippets)
    system = EXTRACT_SYSTEM_PROMPT.format(
        max_claims=config.MAX_CLAIMS,
        snippet_rules=EXTRACT_SNIPPET_RULES if with_snippets else "",
        snippet_fields=EXTRACT_SNIPPET_FIELDS if with_snippets else "",
    )
    lang = ""
    if source_language_name or source_language:
        lang = f"Content language: {source_language_name or 'Unknown'}{f' ({source_language})' if source_language else ''}\n\n"
    body = build_snippet_transcript(snippets) if with_snippets else transcript
    parsed = ask_json(config.EXTRACT_MODEL, system, lang + _clip(body, config.MAX_TRANSCRIPT_CHARS), max_tokens=3000,
                       schema=EXTRACT_SCHEMA)

    valid_idx = {s.get("index") for s in snippets}
    claims = []
    for raw in (parsed.get("claims") if isinstance(parsed, dict) else None) or []:
        if not isinstance(raw, dict) or not str(raw.get("claim") or "").strip():
            continue
        item = {
            "id": len(claims) + 1,
            "claim": str(raw["claim"]).strip(),
            "claimEnglish": str(raw.get("claimEnglish") or raw["claim"]).strip(),
            "countries": [str(c).upper()[:3] for c in (raw.get("countries") or []) if isinstance(c, str)][:5],
        }
        if with_snippets:
            idx = [i for i in (raw.get("snippetIndexes") or []) if i in valid_idx][:5]
            primary = raw.get("primarySnippetIndex")
            if primary in valid_idx and primary not in idx:
                idx = [primary] + idx[:4]
            if not idx:
                continue
            item["primarySnippetIndex"] = primary if primary in idx else idx[0]
            item["snippetIndexes"] = idx
        claims.append(item)
        if len(claims) >= config.MAX_CLAIMS:
            break
    return claims


# ── Stage 3: verify with web search + fact-checker evidence ──────────────────

def _evidence_block(claim, google):
    lines = [f"Claim {claim['id']}: {claim['claim']}"]
    if claim["claimEnglish"] != claim["claim"]:
        lines.append(f"  English: {claim['claimEnglish']}")
    lines.append(f"  Countries involved: {', '.join(claim['countries']) or 'global / none'}")
    reviews = google["reviews"]
    if reviews:
        lines.append("  Published fact-checks:")
        for r in reviews:
            lines.append(f"   - {r['name']} ({r['country']}, {r['date'] or 'n.d.'}) rated \"{r['rating']}\" "
                         f"the claim: \"{r['claimReviewed'][:160]}\" <{r['url']}>")
    else:
        lines.append("  Published fact-checks: none found")
    return "\n".join(lines)


def _web_search_tool():
    return {"type": "web_search_20250305", "name": "web_search", "max_uses": config.WEB_SEARCH_MAX_USES}


NO_SEARCH_NOTE = """

WEB SEARCH IS OFF for this batch: professional fact-checkers have already ruled on every claim below.
Judge each claim from those published fact-checks and well-established knowledge. Use the fact-check pages
(their URLs are given in <...>) as your "sources", with "country" as listed and the stance they take.
Do not invent other URLs. If the fact-checks do not actually match the claim, say so and use UNVERIFIABLE."""


def verify_claims(claims, google_results, use_search=True):
    """Returns the claims with verdict fields. Claims Claude skipped come back UNVERIFIABLE.
    use_search=False: cheap path for claims fact-checkers have already settled (no per-search fee)."""
    if not claims:
        return []
    user = "Verify these claims.\n\n" + "\n\n".join(_evidence_block(c, g) for c, g in zip(claims, google_results))
    system = VERIFY_SYSTEM_PROMPT
    tools = [_web_search_tool()] if use_search and config.WEB_SEARCH_MAX_USES > 0 else None
    if not tools:
        system = VERIFY_SYSTEM_PROMPT.replace("1. Use web search to verify every claim.", "1. Verify every claim.") + NO_SEARCH_NOTE
    try:
        parsed = ask_json(config.FACTCHECK_MODEL, system, user, max_tokens=8000, tools=tools, schema=VERIFY_SCHEMA)
    except RuntimeError as err:
        if tools and "web" in str(err).lower() and "search" in str(err).lower():
            print(f"[verify] web search unavailable ({err}); verifying without it.")
            parsed = ask_json(config.FACTCHECK_MODEL, system + NO_SEARCH_NOTE, user, max_tokens=8000, schema=VERIFY_SCHEMA)
        else:
            raise

    by_id = {}
    for raw in (parsed.get("claims") if isinstance(parsed, dict) else None) or []:
        if not isinstance(raw, dict):
            continue
        try:
            cid = int(raw.get("id"))
        except (TypeError, ValueError):
            continue
        verdict = str(raw.get("verdict") or "UNVERIFIABLE").upper()
        sources = []
        for s in (raw.get("sources") or [])[:5]:
            if isinstance(s, dict) and str(s.get("url") or "").startswith("https://"):
                stance = str(s.get("stance") or "").lower()
                sources.append({
                    "name": str(s.get("name") or s["url"]).strip(),
                    "url": s["url"].strip(),
                    "country": str(s.get("country") or "").upper()[:3],
                    "stance": stance if stance in STANCES else "mixed",
                })
        agrees = raw.get("agreesWithFactCheckers")
        by_id[cid] = {
            "verdict": verdict if verdict in VERDICTS else "UNVERIFIABLE",
            "confidence": _int(raw.get("confidence")),
            "explanation": str(raw.get("explanation") or "").strip(),
            "regionalNote": str(raw.get("regionalNote") or "").strip(),
            "agreesWithFactCheckers": agrees if isinstance(agrees, bool) else None,
            "sources": sources,
        }

    out = []
    for c in claims:
        v = by_id.get(c["id"]) or {
            "verdict": "UNVERIFIABLE", "confidence": 30, "explanation": "The checker did not return a result for this claim.",
            "regionalNote": "", "agreesWithFactCheckers": None, "sources": [],
        }
        out.append({**c, **v})
    return out


# ── images / video frames ────────────────────────────────────────────────────

IMAGE_SYSTEM_PROMPT = """You are a careful visual forensics and OCR assistant.
For the image(s) you are given:
1. Transcribe any readable text (headlines, captions, posts, signs, subtitles). Skip this for video frames.
2. Write "description": one neutral sentence naming who/what/where is shown, as someone would search for it
   (e.g. "flooded street in Kuala Lumpur with submerged cars"). No judgement words.
3. Estimate how likely the image is AI-generated or heavily manipulated, using visible evidence only:
   anatomy/hands/teeth, warped or gibberish text, inconsistent lighting/shadows/reflections, over-smooth
   skin or textures, repeating patterns, impossible geometry, odd backgrounds, watermarks of AI tools.
Be calibrated: you cannot be certain from pixels alone. Use 40-60 when evidence is mixed or the image is
low-resolution, and keep extreme values for obvious cases. Real photos with heavy filters can look synthetic.
Reply with ONLY one JSON object, no markdown fences:
{"hasText": boolean, "extractedText": string or null, "description": "...", "aiLikelihood": 0-100 integer, "signals": ["short observation", ...]}"""

_MEDIA_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp"}


def _image_block(b64, mime):
    mime = mime if mime in _MEDIA_TYPES else "image/jpeg"
    return {"type": "image", "source": {"type": "base64", "media_type": mime, "data": b64}}


def _clean_analysis(data):
    text = data.get("extractedText")
    text = text.strip() if isinstance(text, str) and text.strip() else None
    return {
        "hasText": bool(data.get("hasText")) and bool(text),
        "extractedText": text,
        "description": str(data.get("description") or "").strip()[:300],
        "aiLikelihood": _int(data.get("aiLikelihood")),
        "signals": [str(s) for s in (data.get("signals") or []) if isinstance(s, str)][:6],
    }


def analyze_image(base64_image, mime_type):
    content = [_image_block(base64_image, mime_type), {"type": "text", "text": "Analyze this image."}]
    return _clean_analysis(ask_json(config.VISION_MODEL, IMAGE_SYSTEM_PROMPT, content, max_tokens=1200,
                                   schema=IMAGE_SCHEMA))


def analyze_frames(frames_b64, mime_type="image/jpeg"):
    """frames_b64: a handful of frames sampled across one video."""
    content = []
    for i, frame in enumerate(frames_b64[:8], start=1):
        content.append({"type": "text", "text": f"Frame {i}:"})
        content.append(_image_block(frame, mime_type))
    content.append({"type": "text", "text": "These are frames sampled from ONE video. Judge the video as a whole; ignore text transcription (hasText=false)."})
    return _clean_analysis(ask_json(config.VISION_MODEL, IMAGE_SYSTEM_PROMPT, content, max_tokens=1200,
                                   schema=IMAGE_SCHEMA))


# ── TikTok / video narrative ─────────────────────────────────────────────────

def call_claude_tiktok(script):
    user_msg = (
        "Read this TikTok video transcript as a complete narrative from start to finish.\n\n"
        "STEP 1: Read every line before doing anything else. Understand the full arc of what the creator is saying.\n"
        "STEP 2: Only after reading everything, identify their argument and fact-check the claims they use to support it.\n\n"
        "Each line is a Whisper segment (grammatically complete sentence) with its real timestamp.\n\n"
        + _clip(script, config.MAX_TRANSCRIPT_CHARS)
    )
    result = ask_json(config.TIKTOK_MODEL, TIKTOK_SYSTEM_PROMPT, user_msg, max_tokens=3000)
    if not isinstance(result, dict):
        raise RuntimeError("Claude returned an unexpected response.")
    return result
