import { useState } from "react";
import "./App.css";
import { factCheck } from "./api";
import { getTranscript } from "./youtube";

const DEMO = `Breaking news everyone! Scientists just confirmed that drinking 3 cups of coffee per day reduces your risk of cancer by 50 percent. NASA officially announced they discovered liquid water on Mars last week. The US government just passed a law banning all single-use plastics starting January 2025. Eating carrots actually improves your eyesight — that's been proven by multiple studies. Also, climate scientists are now saying global temperatures have NOT risen in the last 10 years and global warming is actually slowing down.`;

const VERDICT_COLOR = {
  TRUE:         "#00e5a0",
  FALSE:        "#ff5555",
  MISLEADING:   "#ffd60a",
  UNVERIFIABLE: "#888898",
};

export default function App() {
  const [youtubeUrl,  setYoutubeUrl]  = useState("");
  const [transcript, setTranscript] = useState("");
  const [fetching,   setFetching]   = useState(false);
  const [loading,    setLoading]    = useState(false);
  const [progress,   setProgress]   = useState(0);
  const [progLabel,  setProgLabel]  = useState("");
  const [claims,     setClaims]     = useState(null);
  const [error,      setError]      = useState("");

  function prog(pct, label) {
    setProgress(pct);
    setProgLabel(label);
  }

  async function fetchFromYoutube() {
    if (!youtubeUrl.trim()) { setError("Paste a YouTube URL first."); return; }
    setError("");
    setFetching(true);
    setTranscript("");
    try {
      const text = await getTranscript(youtubeUrl.trim());
      setTranscript(text);
    } catch (err) {
      setError("YouTube error: " + err.message);
    } finally {
      setFetching(false);
    }
  }

  async function analyze() {
    if (!transcript.trim()) { setError("Paste a transcript to analyze."); return; }

    setError("");
    setClaims(null);
    setLoading(true);
    prog(10, "Connecting to OpenAI...");

    try {
      prog(40, "Extracting and verifying claims...");
      const results = await factCheck(transcript);
      prog(100, "Done!");
      setTimeout(() => {
        setLoading(false);
        setClaims(results);
      }, 300);
    } catch (err) {
      setLoading(false);
      setError("Error: " + err.message);
    }
  }

  const counts = claims && {
    total: claims.length,
    true:  claims.filter(c => c.verdict === "TRUE").length,
    false: claims.filter(c => c.verdict === "FALSE").length,
    other: claims.filter(c => !["TRUE", "FALSE"].includes(c.verdict)).length,
  };

  return (
    <div className="app">
      <header className="header">
        <div className="logo-mark">🎵</div>
        <span className="logo-text">Fact<span className="accent">Check</span>TT</span>
        <span className="pill">GPT-4o mini</span>
        <div className="status">
          <div className="status-dot" />
          OpenAI
        </div>
      </header>

      <main className="main">
        <div className="hero">
          <div className="hero-eyebrow">AI Fact Checker</div>
          <h1>
            Is this TikTok<br />
            <span className="dim">actually true?</span>
          </h1>
          <p className="hero-sub">
            Paste any video transcript. GPT-4o mini extracts every factual claim
            and gives you a verdict for each one.
          </p>
        </div>

        {/* YouTube URL */}
        <div className="api-section">
          <span className="field-label">YouTube URL (optional)</span>
          <div style={{ display: "flex", gap: 10 }}>
            <input
              type="text"
              className="api-input"
              placeholder="https://www.youtube.com/watch?v=..."
              value={youtubeUrl}
              onChange={e => setYoutubeUrl(e.target.value)}
            />
            <button
              className="btn-primary"
              onClick={fetchFromYoutube}
              disabled={fetching}
              style={{ whiteSpace: "nowrap" }}
            >
              {fetching ? "Fetching…" : "Get transcript"}
            </button>
          </div>
        </div>

        {/* Transcript */}
        <div className="transcript-box">
          <span className="field-label">Transcript</span>
          <textarea
            value={transcript}
            onChange={e => setTranscript(e.target.value)}
            placeholder="Paste the TikTok transcript here — what did the video claim?"
          />
          <div className="textarea-footer">
            <span className="char-count">{transcript.length} characters</span>
            <button className="demo-link" onClick={() => setTranscript(DEMO)}>
              ↗ load example
            </button>
          </div>
        </div>

        <div className="btn-row" style={{ marginBottom: 28 }}>
          <button className="btn-primary" onClick={analyze} disabled={loading}>
            {loading ? "Analyzing…" : "🔍 Analyze claims"}
          </button>
        </div>

        {/* Error */}
        {error && <div className="error-card">{error}</div>}

        {/* Loading */}
        {loading && (
          <div className="loading-card">
            <div className="loading-row">
              <div className="spinner" />
              <span className="loading-label">{progLabel}</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {/* Results */}
        {claims && counts && (
          <>
            <div className="summary-strip">
              <div className="stat-cell">
                <span className="stat-num" style={{ color: "#e8e8f0" }}>{counts.total}</span>
                <span className="stat-lbl">Claims</span>
              </div>
              <div className="stat-cell">
                <span className="stat-num" style={{ color: "#00e5a0" }}>{counts.true}</span>
                <span className="stat-lbl">True</span>
              </div>
              <div className="stat-cell">
                <span className="stat-num" style={{ color: "#ff5555" }}>{counts.false}</span>
                <span className="stat-lbl">False</span>
              </div>
              <div className="stat-cell">
                <span className="stat-num" style={{ color: "#ffd60a" }}>{counts.other}</span>
                <span className="stat-lbl">Misleading / unclear</span>
              </div>
            </div>

            <div className="claims-list">
              {claims.map((c, i) => {
                const v    = (c.verdict || "UNVERIFIABLE").toUpperCase();
                const conf  = c.confidence ?? 70;
                const color = VERDICT_COLOR[v] || "#888898";
                return (
                  <div key={i} className="claim-card">
                    <div className="claim-top">
                      <span className={`verdict-tag vt-${v}`}>{v}</span>
                      <span className="claim-text">{c.claim}</span>
                    </div>
                    <div className="claim-explanation">{c.explanation}</div>
                    <div className="claim-footer">
                      <div className="conf-row">
                        Confidence
                        <div className="conf-bar">
                          <div className="conf-inner" style={{ width: `${conf}%`, background: color }} />
                        </div>
                        {conf}%
                      </div>
                      {(c.sources || []).map((s, j) => (
                        <span key={j} className="source-chip">{s}</span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </main>
    </div>
  );
}