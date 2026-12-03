"""Central configuration. Everything tunable lives in backend/.env (see .env.example)."""
import os
import re
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent


def load_local_env():
    env_path = BASE_DIR / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = re.split(r"\s+#", value, maxsplit=1)[0]  # allow "KEY=value   # comment"
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_local_env()


def _env(name, default=""):
    return os.environ.get(name, default).strip()


def _int(name, default):
    try:
        return int(_env(name, str(default)))
    except ValueError:
        return default


PORT = _int("PORT", 3001)
DEBUG = _env("FLASK_DEBUG", "0") == "1"
CORS_ORIGINS = [o.strip() for o in _env("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
MAX_UPLOAD_MB = _int("MAX_UPLOAD_MB", 200)

# Models: defaults are the cheapest. Use claude-sonnet-5-5 (or better) for higher accuracy.
EXTRACT_MODEL = _env("EXTRACT_MODEL", "claude-haiku-5-5")      # stage 1: pull claims out
FACTCHECK_MODEL = _env("FACTCHECK_MODEL", "claude-haiku-5-5")  # stage 3: verify with web search
VISION_MODEL = _env("VISION_MODEL", "claude-haiku-5-5")
TIKTOK_MODEL = _env("TIKTOK_MODEL", "claude-haiku-5-5")
# Max web searches per fact-check request (billed per search). 0 disables web search.
WEB_SEARCH_MAX_USES = _int("WEB_SEARCH_MAX_USES", 4)
MAX_CLAIMS = _int("MAX_CLAIMS", 5)  # claims verified per request (cost control)
# Skip paid web search for claims that Google Fact Check results already settle (1 = on).
SKIP_SEARCH_WHEN_FACTCHECKED = _env("SKIP_SEARCH_WHEN_FACTCHECKED", "1") == "1"
MAX_TRANSCRIPT_CHARS = _int("MAX_TRANSCRIPT_CHARS", 30000)

# Requests per minute per client for the routes that cost money (fact-check, image, video, TikTok). 0 = no limit.
RATE_LIMIT_PER_MIN = _int("RATE_LIMIT_PER_MIN", 20)
# Ask Claude for schema-checked answers via tool use (falls back to plain JSON automatically). 0 = plain JSON only.
STRUCTURED_OUTPUT = _env("STRUCTURED_OUTPUT", "1") == "1"

WHISPER_MODEL = _env("WHISPER_MODEL", "base")

# Cache: "sqlite" (default, zero setup) or "firebase" (needs backend/firebase-key.json).
CACHE_BACKEND = _env("CACHE_BACKEND", "sqlite").lower()
FIREBASE_KEY_PATH = _env("FIREBASE_KEY_PATH", str(BASE_DIR / "firebase-key.json"))
SQLITE_PATH = _env("SQLITE_PATH", str(BASE_DIR / "cache.sqlite3"))


def get_anthropic_api_key():
    key = _env("ANTHROPIC_API_KEY")
    if not key:
        raise RuntimeError("ANTHROPIC_API_KEY is not configured on the backend (backend/.env).")
    return key


def get_google_fact_check_key():
    return _env("GOOGLE_FACT_CHECK_KEY")
