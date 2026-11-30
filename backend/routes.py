"""HTTP routes."""
import os
import tempfile

from flask import Blueprint, jsonify, request
from youtube_transcript_api import YouTubeTranscriptApi

import config
from cache import get_cache
from google_factcheck import search_text
from claude_client import analyze_frames, analyze_image, call_claude_tiktok
from pipeline import media_verdict, run_fact_check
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
def fact_check():
    """content -> extract claims -> Google Fact Check -> Claude verify (multinational) -> confidence."""
    payload = request.get_json(silent=True) or {}
    transcript = str(payload.get("transcript") or "").strip()
    snippets = payload.get("snippets") or []
    if not transcript:
        return jsonify({"error": "Missing transcript."}), 400
    if not isinstance(snippets, list):
        return jsonify({"error": "snippets must be an array."}), 400
    try:
        return jsonify(run_fact_check(
            transcript, payload.get("sourceLanguageName"), payload.get("sourceLanguage"), snippets
        ))
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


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
def image_check():
    payload = request.get_json(silent=True) or {}
    base64_image = str(payload.get("base64Image") or "").strip()
    mime_type = str(payload.get("mimeType") or "image/jpeg").strip() or "image/jpeg"
    if not base64_image:
        return jsonify({"error": "Missing base64Image."}), 400
    try:
        analysis = analyze_image(base64_image, mime_type)       # Claude: AI estimate + OCR + description
        result = media_verdict(analysis, payload.get("imageUrl"))  # Google Fact Check filter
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
def video_ai_check():
    """Frames sampled in the browser -> Claude judges them together -> Google Fact Check filter."""
    payload = request.get_json(silent=True) or {}
    frames = [f for f in (payload.get("frames") or []) if isinstance(f, str) and f]
    if not frames:
        return jsonify({"error": "No frames provided."}), 400
    try:
        analysis = analyze_frames(frames, str(payload.get("mimeType") or "image/jpeg"))
        return jsonify(media_verdict(analysis, payload.get("videoUrl")))
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502


@bp.route("/tiktok-fact-check", methods=["POST"])
def tiktok_fact_check():
    payload = request.get_json(silent=True) or {}
    script = str(payload.get("script") or "").strip()
    if not script:
        return jsonify({"error": "Missing script."}), 400
    try:
        return jsonify(call_claude_tiktok(script))
    except RuntimeError as err:
        return jsonify({"error": str(err)}), 502
