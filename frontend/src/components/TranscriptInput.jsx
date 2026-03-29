import { useState } from "react";
import { grabTextFromPage, IS_EXTENSION } from "../pageGrabber";

const DEMO = `Breaking news everyone! Scientists just confirmed that drinking 3 cups of coffee per day reduces your risk of cancer by 50 percent. NASA officially announced they discovered liquid water on Mars last week. The US government just passed a law banning all single-use plastics starting January 2025. Eating carrots actually improves your eyesight — that's been proven by multiple studies. Also, climate scientists are now saying global temperatures have NOT risen in the last 10 years and global warming is actually slowing down.`;

export default function TranscriptInput({
  youtubeUrl,
  setYoutubeUrl,
  transcript,
  setTranscript,
  fetching,
  loading,
  onFetchYoutube,
  onAnalyze,
}) {
  const [grabbing, setGrabbing] = useState(false);
  const [grabError, setGrabError] = useState("");

  async function handleGrab() {
    setGrabbing(true);
    setGrabError("");
    try {
      const text = await grabTextFromPage();
      setTranscript(text);
    } catch (err) {
      setGrabError(err.message);
    } finally {
      setGrabbing(false);
    }
  }

  return (
    <>
      {/* YouTube URL row */}
      <div className="api-section">
        <div className="input-row">
          <input
            type="text"
            className="api-input"
            placeholder="https://www.youtube.com/watch?v=..."
            value={youtubeUrl}
            onChange={(e) => setYoutubeUrl(e.target.value)}
          />
          <button
            className="btn-secondary"
            onClick={onFetchYoutube}
            disabled={fetching}
          >
            {fetching ? "Fetching…" : "Get transcript"}
          </button>
        </div>
      </div>

      {/* Grab from current page — only shown inside the extension */}
      {IS_EXTENSION && (
        <div className="grab-bar">
          <button
            className="grab-btn"
            onClick={handleGrab}
            disabled={grabbing}
          >
            {grabbing
              ? "Grabbing…"
              : "📋 Grab text from this page"}
          </button>
          <span className="grab-hint">
            or highlight text first to grab a selection
          </span>
          {grabError && <span className="grab-error">{grabError}</span>}
        </div>
      )}

      {/* Transcript textarea */}
      <div className="transcript-box">
        <span className="field-label">Transcript</span>
        <textarea
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          placeholder="Paste the YouTube transcript here — what did the video claim?"
        />
        <div className="textarea-footer">
          <span className="char-count">{transcript.length} characters</span>
          <button className="demo-link" onClick={() => setTranscript(DEMO)}>
            ↗ load example
          </button>
        </div>
      </div>

      <div className="btn-row">
        <button className="btn-primary" onClick={onAnalyze} disabled={loading}>
          {loading ? "Analyzing…" : "🔍 Analyze claims"}
        </button>
      </div>
    </>
  );
}
