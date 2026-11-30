"""YouTube transcript helpers and the (optional, lazily loaded) local Whisper model."""
from urllib.parse import parse_qs, urlparse

import config

_whisper_model = None


def get_whisper_model():
    global _whisper_model
    if _whisper_model is None:
        try:
            from faster_whisper import WhisperModel
        except ImportError as err:
            raise RuntimeError(
                "Local transcription needs faster-whisper: pip install -r requirements-whisper.txt"
            ) from err
        _whisper_model = WhisperModel(config.WHISPER_MODEL, device="cpu", compute_type="int8")
    return _whisper_model

def get_video_id(url):
    try:
        u = urlparse(url)
        if u.hostname == "youtu.be":
            return u.path.lstrip("/")
        if u.path.startswith("/shorts/"):
            return u.path.split("/shorts/")[1]
        return parse_qs(u.query).get("v", [None])[0]
    except Exception:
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
