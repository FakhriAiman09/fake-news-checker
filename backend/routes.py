"""HTTP routes."""
import json
import os
import queue
import tempfile
import threading

from flask import Blueprint, Response, jsonify, request, stream_with_context
from youtube_transcript_api import YouTubeTranscriptApi

import config
from cache import get_cache
from google_factcheck import search_text
from claude_client import analyze_frames, analyze_image, call_claude_tiktok
from pipeline import media_verdict, run_fact_check
from provenance import inspect_image
from ratelimit import rate_limited
from schemas import FactCheckRequest, FeedbackRequest, ImageCheckRequest, TikTokRequest, VideoCheckRequest, validated
from transcripts import choose_transcript, get_video_id, get_whisper_model

bp = Blueprint("api", __name__)


@bp.route("/health")
def health():
    """Which optional services are configured? Handy when setting things up."""
    return jsonify({
        "ok": True,
        "anthropic": bool(os.environ.get("ANTHROPIC_API_KEY")),
        "googleFactCheck": bool(config.get_google_fact_check_key()),
        "cache": config.CACHE_BACKEND,
        "factCheckModel": config.FACTCHECK_MODEL,
    })


@bp.route("/transcript")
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


@bp.route("/results", methods=["GET"])
def get_results():
    video_id = request.args.get("videoId")
    if not video_id:
        return jsonify({"error": "Missing videoId parameter."}), 400
    data = get_cache().get(video_id)
    if data is not None:
        return jsonify({"cached": True, "data": data})
    return jsonify({"cached": False})


@bp.route("/results", methods=["POST"])
def save_results():
    body = request.get_json(silent=True) or {}
    video_id = body.get("videoId")
    claims = body.get("claims")
    schema_version = body.get("schemaVersion")

    if not video_id or claims is None:
        return jsonify({"error": "Missing videoId or claims."}), 400

    payload = {"videoId": video_id, "claims": claims}
    if schema_version is not None:
        payload["schemaVersion"] = schema_version
    get_cache().set(video_id, payload)
    return jsonify({"saved": True})


@bp.route("/transcribe", methods=["POST"])
def transcribe():
    if "file" not in request.files:
        return jsonify({"error": "No audio file provided"}), 400

    audio_file = request.files["file"]
    suffix = os.path.splitext(audio_file.filename or "audio.mp3")[1] or ".mp3"

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        audio_file.save(tmp.name)
        tmp_path = tmp.name

    try:
        try:
            model = get_whisper_model()
        except RuntimeError as err:
            return jsonify({"error": str(err)}), 501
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

@bp.route("/fact-check", methods=["POST"])
@rate_limited
@validated(FactCheckRequest)
def fact_check(body):
    """content -> extract claims -> Google Fact Check -> Claude verify (multinational) -> confidence."""
    try:
        return jsonify(run_fact_check(body.transcript, body.sourceLanguageName, body.sourceLanguage, body.snippets))
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


@bp.route("/fact-check/stream", methods=["POST"])
@rate_limited
@validated(FactCheckRequest)
def fact_check_stream(body):
    """Same as /fact-check, but streams progress as Server-Sent Events:
    `event: progress` (stage = extracting | factchecking | verifying | scoring), then `event: result` or `event: error`."""
    events = queue.Queue()

    def work():
        try:
            result = run_fact_check(
                body.transcript, body.sourceLanguageName, body.sourceLanguage, body.snippets,
                progress=lambda stage, info: events.put(("progress", {"stage": stage, **info})),
            )
            events.put(("result", result))
        except RuntimeError as err:
            events.put(("error", {"error": str(err)}))
        except Exception as err:  # never leave the browser waiting on a dead stream
            print(f"[fact-check/stream] unexpected error: {err!r}")
            events.put(("error", {"error": "Something went wrong while checking. Please try again."}))
        finally:
            events.put(None)

    threading.Thread(target=work, daemon=True).start()

    def generate():
        while True:
            try:
                item = events.get(timeout=15)
            except queue.Empty:
                yield ": keep-alive\n\n"
                continue
            if item is None:
                return
            name, data = item
            yield f"event: {name}\ndata: {json.dumps(data)}\n\n"

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@bp.route("/google-fact-check", methods=["GET"])
def google_fact_check_search():
    """Standalone Google Fact Check search (all languages)."""
    query = request.args.get("query", "").strip()
    if not query:
        return jsonify({"error": "Missing query parameter."}), 400
    if not config.get_google_fact_check_key():
        return jsonify({"error": "Google Fact Check API key not configured."}), 503
    return jsonify({"results": search_text(query, page_size=10)})


@bp.route("/image-check", methods=["POST"])
@rate_limited
@validated(ImageCheckRequest)
def image_check(body):
    try:
        analysis = analyze_image(body.base64Image, body.mimeType)  # Claude: AI estimate + OCR + description
        provenance = inspect_image(body.base64Image)               # free metadata signals (AI label, C2PA, EXIF)
        result = media_verdict(analysis, body.imageUrl, provenance)  # Google Fact Check filter
        extracted = analysis["extractedText"]
        text_claims, text_trust = None, None
        if extracted and len(extracted) > 30:
            try:
                checked = run_fact_check(extracted)
                text_claims, text_trust = checked["claims"], checked["pageTrust"]
            except Exception as err:  # image result is still useful without the text check
                print(f"[image-check] text fact-check skipped: {err}")
        result.update({"hasText": analysis["hasText"], "extractedText": extracted,
                       "textClaims": text_claims, "textTrustScore": text_trust})
        return jsonify(result)
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


@bp.route("/video-ai-check", methods=["POST"])
@rate_limited
@validated(VideoCheckRequest)
def video_ai_check(body):
    """Frames sampled in the browser -> Claude judges them together -> Google Fact Check filter."""
    try:
        analysis = analyze_frames(body.frames, body.mimeType)
        return jsonify(media_verdict(analysis, body.videoUrl))
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


@bp.route("/tiktok-fact-check", methods=["POST"])
@rate_limited
@validated(TikTokRequest)
def tiktok_fact_check(body):
    try:
        return jsonify(call_claude_tiktok(body.script))
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


@bp.route("/feedback", methods=["POST"])
@rate_limited
@validated(FeedbackRequest)
def save_feedback(body):
    """'This is wrong' reports. Stored in the same cache backend; use them to grow the benchmark set."""
    get_cache().add_feedback(body.model_dump(exclude_none=True))
    return jsonify({"saved": True})


@bp.route("/feedback", methods=["GET"])
def list_feedback():
    """Review reports (local use only)."""
    if request.remote_addr not in ("127.0.0.1", "::1"):
        return jsonify({"error": "Feedback can only be read from the machine running the backend."}), 403
    return jsonify({"feedback": get_cache().list_feedback()})
