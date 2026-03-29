from flask import Flask, request, jsonify
from flask_cors import CORS
from youtube_transcript_api import YouTubeTranscriptApi
from urllib.parse import urlparse, parse_qs
from faster_whisper import WhisperModel
import tempfile
import os

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024  # 200 MB
CORS(app, origins=["http://localhost:5173"])

_whisper_model = None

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
        fetched = ytt.fetch(video_id)
        text = " ".join(snippet.text for snippet in fetched)
        return jsonify({"transcript": text})

    except Exception as e:
        msg = str(e)
        if "disabled" in msg.lower() or "no transcript" in msg.lower():
            return jsonify({"error": "No captions available for this video. Paste the transcript manually."}), 404
        return jsonify({"error": "Could not fetch transcript: " + msg}), 500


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


if __name__ == "__main__":
    print("Python backend running at http://localhost:3001")
    app.run(port=3001, debug=True)
