import { useState, useEffect } from "react";
import "./App.css";
import { factCheck } from "./Api";
import { getTranscript, getVideoId } from "./youtube";

import Header from "./components/Header";
import Hero from "./components/Hero";
import TranscriptInput from "./components/TranscriptInput";
import LoadingCard from "./components/LoadingCard";
import ResultsSummary from "./components/ResultsSummary";
import ClaimCard from "./components/ClaimCard";
import ImageCheck from "./components/ImageCheck";
import ExtensionPanel from "./components/ExtensionPanel";
import { IS_EXTENSION } from "./pageGrabber";
import TikTokChecker from "./components/TikTokChecker";

export default function App() {
  const [theme,       setTheme]       = useState("dark");
  const [mode,        setMode]        = useState("text");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  function toggleTheme() {
    setTheme(t => t === "dark" ? "light" : "dark");
  }

  const [youtubeUrl,  setYoutubeUrl]  = useState("");
  const [videoId,     setVideoId]     = useState(null);
  const [transcript,  setTranscript]  = useState("");
  const [transcriptSnippets, setTranscriptSnippets] = useState([]);
  const [sourceLanguage, setSourceLanguage] = useState(null);
  const [sourceLanguageName, setSourceLanguageName] = useState(null);
  const [fetching,    setFetching]    = useState(false);
  const [loading,     setLoading]     = useState(false);
  const [progress,    setProgress]    = useState(0);
  const [progLabel,   setProgLabel]   = useState("");
  const [claims,      setClaims]      = useState(null);
  const [fromCache,   setFromCache]   = useState(false);
  const [error,       setError]       = useState("");
  const [filter,      setFilter]      = useState("ALL");

  function prog(pct, label) {
    setProgress(pct);
    setProgLabel(label);
  }

  function handleTranscriptChange(value) {
    setTranscript(value);
    setTranscriptSnippets([]);
    setVideoId(null);
    setSourceLanguage(null);
    setSourceLanguageName(null);
  }

  async function fetchFromYoutube() {
    if (!youtubeUrl.trim()) { setError("Paste a YouTube URL first."); return; }
    setError("");
    setFetching(true);
    setTranscript("");
    setTranscriptSnippets([]);
    setVideoId(null);
    setSourceLanguage(null);
    setSourceLanguageName(null);
    try {
      const id = getVideoId(youtubeUrl.trim());
      console.log("[fetch] Extracted videoId:", id);
      const data = await getTranscript(youtubeUrl.trim());
      console.log("[fetch] Got transcript, length:", data.transcript.length);
      setTranscript(data.transcript);
      setTranscriptSnippets(Array.isArray(data.snippets) ? data.snippets : []);
      setVideoId(data.videoId || id);
      setSourceLanguage(data.sourceLanguage || null);
      setSourceLanguageName(data.sourceLanguageName || null);
    } catch (err) {
      setError("YouTube error: " + err.message);
    } finally {
      setFetching(false);
    }
  }

  async function analyze() {
    if (!transcript.trim()) { setError("Paste a transcript to analyze."); return; }

    console.log("[analyze] Starting — videoId:", videoId);

    setError("");
    setClaims(null);
    setFromCache(false);
    setFilter("ALL");
    setLoading(true);
    prog(10, "Connecting to OpenAI...");

    try {
      prog(40, videoId ? "Checking cache..." : "Extracting and verifying claims...");
      const { claims: result, fromCache: cached } = await factCheck(transcript, videoId, {
        sourceLanguage,
        sourceLanguageName,
        snippets: transcriptSnippets,
      });

      console.log("[analyze] Done — fromCache:", cached, "claims:", result.length);

      prog(100, cached ? "Loaded from cache!" : "Done!");
      setTimeout(() => {
        setLoading(false);
        setClaims(result);
        setFromCache(cached);
      }, 300);
    } catch (err) {
      console.error("[analyze] Error:", err);
      setLoading(false);
      setError("Error: " + err.message);
    }
  }

  const counts = claims && {
    total: claims.length,
    true:  claims.filter(c => c.verdict === "TRUE").length,
    false: claims.filter(c => c.verdict === "FALSE").length,
    misleading: claims.filter(c => c.verdict === "MISLEADING").length,
    unverifiable: claims.filter(c => c.verdict === "UNVERIFIABLE").length,
  };

  const visibleClaims = claims
    ? filter === "ALL"
      ? claims
      : claims.filter(c => (c.verdict || "UNVERIFIABLE").toUpperCase() === filter)
    : [];

  const sortedVisibleClaims = [...visibleClaims].sort((a, b) => {
    const aHasTimestamp = typeof a.timestampStart === "number";
    const bHasTimestamp = typeof b.timestampStart === "number";

    if (aHasTimestamp && bHasTimestamp) {
      return a.timestampStart - b.timestampStart;
    }

    if (aHasTimestamp) return -1;
    if (bHasTimestamp) return 1;

    const aHasSnippet = Number.isInteger(a.primarySnippetIndex);
    const bHasSnippet = Number.isInteger(b.primarySnippetIndex);

    if (aHasSnippet && bHasSnippet) {
      return a.primarySnippetIndex - b.primarySnippetIndex;
    }

    if (aHasSnippet) return -1;
    if (bHasSnippet) return 1;

    return 0;
  });

  if (IS_EXTENSION) {
    return (
      <div className="app">
        <Header theme={theme} onToggleTheme={toggleTheme} />
        <main className="main ext-main">
          <ExtensionPanel />
        </main>
      </div>
    );
  }

  return (
    <div className="app">
      <Header theme={theme} onToggleTheme={toggleTheme} />

      <main className="main">
        <Hero />

        <div className="mode-tabs">
          <button
            className={`mode-tab${mode === "text"  ? " mode-tab--active" : ""}`}
            onClick={() => setMode("text")}
          >
            📝 Youtube URL
          </button>
          <button
            className={`mode-tab${mode === "image" ? " mode-tab--active" : ""}`}
            onClick={() => setMode("image")}
          >
            🖼️ Image
          </button>
          <button
            className={`mode-tab${mode === "tiktok" ? " mode-tab--active" : ""}`}
            onClick={() => setMode("tiktok")}
          >
            🎵 TikTok Video
          </button>
        </div>

        <div className="mode-panel">
          {mode === "text" && (
            <>
              <TranscriptInput
                youtubeUrl={youtubeUrl}
                setYoutubeUrl={setYoutubeUrl}
                transcript={transcript}
                setTranscript={handleTranscriptChange}
                fetching={fetching}
                loading={loading}
                onFetchYoutube={fetchFromYoutube}
                onAnalyze={analyze}
              />

              {error && <div className="error-card">{error}</div>}

              {loading && <LoadingCard progress={progress} label={progLabel} />}

              {claims && counts && (
                <>
                  <ResultsSummary
                    counts={counts}
                    activeFilter={filter}
                    onFilter={setFilter}
                  />

                  {fromCache && (
                    <div style={{
                      display: "inline-flex", alignItems: "center", gap: 6,
                      background: "rgba(37,244,238,0.08)",
                      border: "1px solid rgba(37,244,238,0.2)",
                      color: "#25f4ee", fontSize: 12, padding: "6px 14px",
                      borderRadius: 20, marginBottom: 16
                    }}>
                      ⚡ Loaded from cache — no API call used
                    </div>
                  )}

                  <div className="claims-list">
                    {sortedVisibleClaims.length === 0 ? (
                      <div className="empty-filter">No claims match this filter.</div>
                    ) : (
                      sortedVisibleClaims.map((c, i) => (
                      <ClaimCard key={i} claim={c} videoId={videoId} />
                    ))
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {mode === "image" && <ImageCheck />}

        {mode === "tiktok" && <TikTokChecker />}
        </div>
      </main>
    </div>
  );
}
