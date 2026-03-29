from flask import Flask, request, jsonify
from flask_cors import CORS
from youtube_transcript_api import YouTubeTranscriptApi
from urllib.parse import urlparse, parse_qs
import firebase_admin
from firebase_admin import credentials, firestore
import os

app = Flask(__name__)
CORS(app, origins=["http://localhost:5173"])

# Initialize Firebase
cred = credentials.Certificate("firebase-key.json")
firebase_admin.initialize_app(cred)
db = firestore.client()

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

    # Check Firestore for existing results
    doc = db.collection("fact_checks").document(video_id).get()
    if doc.exists:
        print(f"Cache hit for {video_id}")
        return jsonify({"cached": True, "data": doc.to_dict()})

    return jsonify({"cached": False})


@app.route("/results", methods=["POST"])
def save_results():
    body = request.get_json()
    video_id = body.get("videoId")
    claims   = body.get("claims")
    schema_version = body.get("schemaVersion")

    if not video_id or claims is None:
        return jsonify({"error": "Missing videoId or claims."}), 400

    # Save to Firestore under the video ID
    payload = {
        "videoId": video_id,
        "claims":  claims,
        "cachedAt": firestore.SERVER_TIMESTAMP,
    }
    if schema_version is not None:
        payload["schemaVersion"] = schema_version

    db.collection("fact_checks").document(video_id).set(payload)

    print(f"Saved results for {video_id}")
    return jsonify({"saved": True})


if __name__ == "__main__":
    print("✅ Python backend running at http://localhost:3001")
    app.run(port=3001, debug=True)

    
