import { useState } from "react";
import "./App.css";
import { factCheck } from "./Api";
import { getTranscript } from "./youtube";

import Header from "./components/Header";
import Hero from "./components/Hero";
import TranscriptInput from "./components/TranscriptInput";
import LoadingCard from "./components/LoadingCard";
import ResultsSummary from "./components/ResultsSummary";
import ClaimCard from "./components/ClaimCard";

export default function App() {
  const [youtubeUrl,  setYoutubeUrl]  = useState("");
  const [transcript,  setTranscript]  = useState("");
  const [fetching,    setFetching]    = useState(false);
  const [loading,     setLoading]     = useState(false);
  const [progress,    setProgress]    = useState(0);
  const [progLabel,   setProgLabel]   = useState("");
  const [claims,      setClaims]      = useState(null);
  const [error,       setError]       = useState("");
  const [filter,      setFilter]      = useState("ALL");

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
    setFilter("ALL");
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

  const visibleClaims = claims
    ? filter === "ALL"
      ? claims
      : claims.filter(c => (c.verdict || "UNVERIFIABLE").toUpperCase() === filter)
    : [];

  return (
    <div className="app">
      <Header />

      <main className="main">
        <Hero />

        <TranscriptInput
          youtubeUrl={youtubeUrl}
          setYoutubeUrl={setYoutubeUrl}
          transcript={transcript}
          setTranscript={setTranscript}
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

            <div className="claims-list">
              {visibleClaims.length === 0 ? (
                <div className="empty-filter">No claims match this filter.</div>
              ) : (
                visibleClaims.map((c, i) => <ClaimCard key={i} claim={c} />)
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}