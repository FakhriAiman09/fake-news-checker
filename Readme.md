# Siasat

[![CI](https://github.com/FakhriAiman09/fake-news-checker/actions/workflows/ci.yml/badge.svg)](https://github.com/FakhriAiman09/fake-news-checker/actions/workflows/ci.yml)

Siasat is an AI-assisted fact-checker. Paste a YouTube link, upload a video or image, or paste text. It pulls out
each factual claim, checks it against published fact-checks and news from several world regions, and shows the
verdict with the evidence behind it. A Chrome extension does the same for the page you're reading.

> Results are AI-assisted estimates, not human fact-checks. Every claim links to its sources, and the in-app
> **How it works** page explains exactly how scores are calculated.

## Contents
- [Features](#features)
- [Quick start (Windows)](#quick-start-windows)
- [How a fact-check works](#how-a-fact-check-works)
- [AI-image and video detection](#ai-image-and-video-detection)
- [Tests and benchmark](#tests-and-benchmark)
- [Services and cost](#services-and-cost)
- [Configuration](#configuration)
- [Project layout](#project-layout)
- [Privacy](#privacy)

## Features
| Tab | What it does |
|---|---|
| **YouTube URL** | Fetches the captions and fact-checks each claim, with a link to the moment it was said. |
| **Video transcription** | Upload a video: transcribes the speech (optional local Whisper) and gives a narrative check of the creator's argument. |
| **Media** | Accepts images and video files. AI-generated estimate (videos: 6 sampled frames), file-metadata check (AI labels, C2PA, camera EXIF), and a fact-check of any text in an image. |
| **Text** | Paste an article or post and check every claim in it. |
| **Chrome extension** | Side panel that checks the current page, its images and live captions. |

On every claim card:
- a hedged verdict (*Likely true*, *Likely false*, *Misleading*, *Can't verify*) and what it's based on
- live progress while it runs: extracting → fact-checks → regional news → scoring
- **Why this score?**, showing each rule that moved the confidence up or down
- source outlets with their country, and ratings from professional fact-checkers
- **Report a mistake**, which saves a correction for the team to review and add to the benchmark

## Quick start (Windows)
Joining a team that already has keys? Follow **[SETUP.md](SETUP.md)** instead.

1. Install **Python 3.12** (tick *Add Python to PATH*) and **Node.js 20 LTS**.
2. Double-click **`setup.bat`**. It creates the Python environment, installs everything and creates `backend/.env`.
3. Open `backend/.env` and paste your `ANTHROPIC_API_KEY` (and, recommended, a free `GOOGLE_FACT_CHECK_KEY`).
4. Double-click **`start.bat`**. The backend runs on `http://localhost:3001` and the app opens at `http://localhost:5173`.
5. Open `http://localhost:3001/health` to see which services are connected.

<details>
<summary>Manual setup (macOS, Linux or Windows without the .bat files)</summary>

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # then add your keys
python server.py

# second terminal
cd frontend
npm install
npm run dev
```
</details>

### Chrome extension
```bash
cd frontend && npm run build
```
Then in Chrome: `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → choose `frontend/dist`.
Click the Siasat (FactCheckTT) toolbar icon to open the side panel. The backend must be running.

## How a fact-check works
```
content (YouTube captions, video transcript, article, image text, live captions)
  1. Claude extracts up to 5 checkable claims       claim, English translation, countries involved
  2. Google Fact Check Tools looks each one up       published ratings from fact-checkers worldwide
  3. Claude verifies the claims                       sees step 2's ratings; web-searches in English and the local
                                                      language, using outlets from at least 2 world regions
                                                      (skipped when fact-checkers have already settled the claim)
  4. Dead, soft-404 and low-value links are dropped
  5. Confidence is calculated by plain code (not AI), so the same evidence always gives the same score
```

| Evidence | Confidence change |
|---|---|
| Published fact-checkers agree with the verdict | +15 |
| Sources confirm it across 3+ world regions | +8 |
| Outlets can't be placed by country | −5 |
| Fact-checkers have ruled, but Claude said *Can't verify* | −10 |
| All sources come from one region | −10 |
| Media in different regions disagree | −15 |
| Only state-affiliated media found | −20 |
| No verifiable sources | −25 |
| Published fact-checkers disagree with the verdict | −25 |

The final confidence is kept between 5 and 98. A claim's trust score is the chance it is true, and a claim that
fact-checkers rated false is never shown above 45. The outlet → country/region list is in
`backend/media_regions.py`; add outlets there.

Claude returns its answers through a JSON schema (tool use), with an automatic fallback to plain JSON.
`/fact-check/stream` sends live progress as Server-Sent Events, and `/fact-check` returns the same result in one response.

## AI-image and video detection
Three signals, strongest first:
1. **File metadata** (`backend/provenance.py`, free): an embedded label saying an AI tool made the file (IPTC
   "trained algorithmic media", C2PA Content Credentials, generator names, Stable Diffusion settings) raises the
   score to at least 95%. Camera EXIF lowers it slightly, because EXIF can be forged. Missing metadata proves nothing.
2. **Fact-checkers**: a reverse-image match rated AI-generated, altered or authentic overrides the estimate.
   This needs a public image URL. Text matches on the image description only nudge the score.
3. **Claude vision**: an estimate from visible artifacts, capped at 70% confidence and labelled *Claude estimate*.

Videos are never uploaded for this check. The browser samples 6 evenly spaced frames (max 768 px) and sends only those.

C2PA *presence* is detected without extra packages. To also verify C2PA signatures, install the free
`c2pa-python` package: `pip install -r backend/requirements-c2pa.txt`.

## Tests and benchmark
**Unit tests** mock every Claude and Google call, so they're free and need no keys:
```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest
```
GitHub Actions (`.github/workflows/ci.yml`) runs the tests and a frontend build on every push.

**Benchmark**: measures accuracy on claims with known answers, using the real APIs (about 1–3 cents per claim):
```bash
python benchmark/run_benchmark.py --dry-run     # list claims and rough cost, spends nothing
python benchmark/run_benchmark.py --limit 5     # cheap smoke test
python benchmark/run_benchmark.py               # all claims in benchmark/claims.csv
```
It prints strict accuracy, a lenient score (*Likely false* ≈ *Misleading*), a confusion table and every miss,
and saves details to `benchmark/results/` (git-ignored). Check each `expected` answer in `claims.csv` against its
reference before trusting the number, and add claims from *Report a mistake* reports (`GET /feedback` on the
backend machine lists them).

## Services and cost
| Service | Used for | Required? | Cost |
|---|---|---|---|
| **Anthropic API** (`ANTHROPIC_API_KEY`) | Claim extraction, verification with web search, image/video analysis | **Yes** (the only required key) | Pay per use; default model `claude-haiku-5-5`; web search $10 per 1,000 searches |
| **Google Fact Check Tools API** (`GOOGLE_FACT_CHECK_KEY`) | Pipeline step 2 and the AI-media filter | Strongly recommended | Free |
| **youtube-transcript-api** | YouTube captions | Built in | Free, no key |
| **Pillow** / **c2pa-python** | Image metadata check | Pillow built in, C2PA optional | Free |
| **faster-whisper** (local) | Transcribing uploaded videos | Optional (`requirements-whisper.txt`) | Free, runs on your CPU |
| **Firebase Firestore** or SQLite | Result cache and mistake reports | SQLite needs nothing | Free (Spark plan) |

A typical check costs about 3–8 cents with Claude Haiku. To keep it low:
- Claims that fact-checkers have already settled are verified **without paid web search**.
- `WEB_SEARCH_MAX_USES=4` caps searches per request, and `MAX_CLAIMS=5` caps claims.
- YouTube results are cached, so re-checking a video is free.
- `RATE_LIMIT_PER_MIN=20` stops runaway requests.
- Set a monthly spend limit in the Anthropic Console (Settings → Limits).

## Configuration
Everything is in `backend/.env` (see `backend/.env.example`). The most useful settings:

| Setting | Default | Meaning |
|---|---|---|
| `FACTCHECK_MODEL` | `claude-haiku-5-5` | Model for verification; `claude-sonnet-5-5` is more accurate and costs more |
| `WEB_SEARCH_MAX_USES` | `4` | Paid web searches per request (0 = off) |
| `MAX_CLAIMS` | `5` | Claims verified per request |
| `SKIP_SEARCH_WHEN_FACTCHECKED` | `1` | Skip paid search when fact-checkers have settled a claim |
| `CACHE_BACKEND` | `sqlite` | `firebase` uses Firestore (needs `backend/firebase-key.json`) and falls back to SQLite if the key is missing |
| `RATE_LIMIT_PER_MIN` | `20` | Requests per minute per client on paid routes (0 = off) |
| `STRUCTURED_OUTPUT` | `1` | Schema-checked Claude answers |

**Firebase:** project `siasat-factcheck`, Firestore in `nam5` with locked-down rules (only the backend's Admin
SDK can read or write). Collections: `fact_checks` (one document per YouTube video) and `feedback`.

## Project layout
```
backend/
  server.py            app factory, JSON error handling
  routes.py            HTTP endpoints
  schemas.py           request validation (Pydantic)
  ratelimit.py         per-client rate limit
  pipeline.py          the fact-check stages and the media verdict
  claude_client.py     Anthropic API calls (structured output, web search, vision)
  prompts.py           system prompts
  google_factcheck.py  Google Fact Check Tools lookups
  trust.py             confidence and trust scoring
  media_regions.py     outlet -> country / region / type
  sources.py           source URL validation
  provenance.py        image metadata (AI labels, C2PA, EXIF)
  transcripts.py       YouTube captions and Whisper
  cache.py             SQLite / Firestore cache and feedback
  config.py            settings from backend/.env
  tests/               pytest suite (no API calls)
benchmark/             accuracy benchmark (claims.csv, run_benchmark.py)
frontend/              React + Vite + Tailwind app; `npm run build` also builds the Chrome extension into dist/
```

### API endpoints
| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Which services are configured |
| POST | `/fact-check` | Fact-check text (`transcript`, optional `snippets`) |
| POST | `/fact-check/stream` | Same, with live progress (Server-Sent Events) |
| POST | `/image-check` | AI-image estimate, metadata check and text fact-check |
| POST | `/video-ai-check` | AI-video estimate from sampled frames |
| POST | `/tiktok-fact-check` | Narrative check of a video script |
| GET | `/transcript` | YouTube captions |
| POST | `/transcribe` | Local Whisper transcription (optional) |
| GET/POST | `/results` | Cached results per video |
| POST | `/feedback` | Save a *Report a mistake* report |
| GET | `/feedback` | List reports (only from the backend machine) |
| GET | `/google-fact-check` | Direct Google Fact Check search |

## Privacy
- Text, sampled frames and images are sent to Anthropic's API for analysis. Claim text is sent to Google Fact Check.
- Uploaded files and frames are processed in memory and not stored. Only results (verdicts, scores, sources) are cached.
- Mistake reports store the claim, the verdict and the optional comment.
- Never commit `backend/.env` or `backend/firebase-key.json`. Both are in `.gitignore`.
