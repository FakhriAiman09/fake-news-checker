import { useState, useEffect, lazy, Suspense } from "react";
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

const TikTokChecker = lazy(() => import("./components/TikTokChecker"));

const TABS = [
  { id: "text",   label: "Youtube URL" },
  { id: "image",  label: "Image" },
  { id: "tiktok", label: "Video" },
];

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
  const [snippets,    setSnippets]    = useState([]);
  const [sourceLanguage, setSourceLanguage] = useState(null);
  const [sourceLanguageName, setSourceLanguageName] = useState(null);
  const [fetching,    setFetching]    = useState(false);
  const [loading,     setLoading]     = useState(false);
  const [progress,    setProgress]    = useState(0);
  const [progLabel,   setProgLabel]   = useState("");
  const [claims,      setClaims]      = useState(null);
  const [fromCache,   setFromCache]   = useState(false);
  const [pageTrust,   setPageTrust]   = useState(null);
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
    setVideoId(null);
    setSnippets([]);
    setSourceLanguage(null);
    setSourceLanguageName(null);
    try {
      const id   = getVideoId(youtubeUrl.trim());
      console.log("[fetch] Extracted videoId:", id);
      const data = await getTranscript(youtubeUrl.trim());
      console.log("[fetch] Got transcript, length:", data.transcript.length, "snippets:", data.snippets?.length || 0);
      setTranscript(data.transcript || "");
      setVideoId(data.videoId || id);
      setSnippets(data.snippets || []);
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
      const { claims: result, fromCache: cached, pageTrust: trust } = await factCheck(transcript, videoId, {
        snippets,
        sourceLanguage,
        sourceLanguageName,
      });

      console.log("[analyze] Done — fromCache:", cached, "claims:", result.length, "pageTrust:", trust);

      prog(100, cached ? "Loaded from cache!" : "Done!");
      setTimeout(() => {
        setLoading(false);
        setClaims(result);
        setFromCache(cached);
        setPageTrust(trust ?? null);
      }, 300);
    } catch (err) {
      console.error("[analyze] Error:", err);
      setLoading(false);
      setError("Error: " + err.message);
    }
  }

  const counts = claims && {
    total: claims.length,
    true: claims.filter(c => (c.verdict || "UNVERIFIABLE").toUpperCase() === "TRUE").length,
    false: claims.filter(c => (c.verdict || "UNVERIFIABLE").toUpperCase() === "FALSE").length,
    misleading: claims.filter(c => (c.verdict || "UNVERIFIABLE").toUpperCase() === "MISLEADING").length,
    unverifiable: claims.filter(c => (c.verdict || "UNVERIFIABLE").toUpperCase() === "UNVERIFIABLE").length,
  };

  const visibleClaims = claims
    ? filter === "ALL"
      ? claims
      : claims.filter(c => (c.verdict || "UNVERIFIABLE").toUpperCase() === filter)
    : [];

  if (IS_EXTENSION) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
        <Header theme={theme} onToggleTheme={toggleTheme} />
        <main className="max-w-lg mx-auto px-4 py-6">
          <ExtensionPanel />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <Header theme={theme} onToggleTheme={toggleTheme} />

      <main className="max-w-2xl mx-auto px-4 pb-16">
        <Hero />

        {/* Mode tabs */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1 mb-6 w-fit">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setMode(tab.id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                mode === tab.id
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Mode panel */}
        <div>
          {mode === "text" && (
            <>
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

              {error && (
                <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-4 text-sm my-4">
                  {error}
                </div>
              )}

              {loading && <LoadingCard progress={progress} label={progLabel} />}

              {claims && counts && (
                <>
                  <ResultsSummary
                    counts={counts}
                    activeFilter={filter}
                    onFilter={setFilter}
                    pageTrust={pageTrust}
                  />

                  {fromCache && (
                    <div className="inline-flex items-center gap-2 bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 text-xs px-3.5 py-1.5 rounded-full mb-4">
                      Loaded from cache — no API call used
                    </div>
                  )}

                  <div className="flex flex-col gap-3">
                    {visibleClaims.length === 0 ? (
                      <p className="text-sm text-slate-400 dark:text-slate-500 py-4 text-center">
                        No claims match this filter.
                      </p>
                    ) : (
                      visibleClaims.map((c, i) => <ClaimCard key={i} claim={c} videoId={videoId} />)
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {mode === "image" && <ImageCheck />}
          {mode === "tiktok" && (
            <Suspense fallback={
              <div className="bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-sm text-slate-400 text-center">
                Loading TikTok checker...
              </div>
            }>
              <TikTokChecker />
            </Suspense>
          )}
        </div>
      </main>
    </div>
  );
}
