from flask import Flask, request, jsonify
from flask_cors import CORS
from youtube_transcript_api import YouTubeTranscriptApi
from urllib.parse import urlparse, parse_qs

app = Flask(__name__)
CORS(app, origins=["http://localhost:5173"])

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

if __name__ == "__main__":
    print("✅ Python backend running at http://localhost:3001")
    app.run(port=3001, debug=True)

    