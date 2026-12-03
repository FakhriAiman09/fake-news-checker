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
import ArticleCheck from "./components/ArticleCheck";
import ExtensionPanel from "./components/ExtensionPanel";
import Methodology from "./components/Methodology";
import { stageInfo } from "./verdicts";
import { IS_EXTENSION } from "./pageGrabber";

const TikTokChecker = lazy(() => import("./components/TikTokChecker"));

const TABS = [
  {
    id: "text",
    label: "Youtube URL",
    icon: (
      <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
        <path d="M23.498 6.186a3.016 3.016 0 00-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 00.502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 002.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 002.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
      </svg>
    ),
  },
  {
    id: "image",
    label: "Media",
    icon: (
      <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <polyline points="21 15 16 10 5 21" />
      </svg>
    ),
  },
  {
    id: "tiktok",
    label: "Video transcription",
    icon: (
      <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" />
      </svg>
    ),
  },
  {
    id: "article",
    label: "Text",
    icon: (
      <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <polyline points="10 9 9 9 8 9" />
      </svg>
    ),
  },
];

export default function App() {
  const [theme,       setTheme]       = useState("dark");
  const [mode,        setMode]        = useState("text");
  const [page,        setPage]        = useState(() => window.location.hash === "#methodology" ? "methodology" : "home");

  useEffect(() => {
    const onHash = () => {
      setPage(window.location.hash === "#methodology" ? "methodology" : "home");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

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
  const [stage,       setStage]       = useState(null);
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
    setStage(null);
    prog(5, videoId ? "Checking for a saved result..." : "Starting the check...");

    try {
      const { claims: result, fromCache: cached, pageTrust: trust } = await factCheck(transcript, videoId, {
        snippets,
        sourceLanguage,
        sourceLanguageName,
        onProgress: (id) => {
          const info = stageInfo(id);
          if (info) { setStage(id); prog(info.pct, info.label + "..."); }
        },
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
        <Header theme={theme} onToggleTheme={toggleTheme} compact />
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
        {page === "methodology" ? <Methodology /> : (<>
        <Hero />

        {/* Mode tabs */}
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1 mb-6 w-fit max-w-full">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setMode(tab.id)}
              aria-pressed={mode === tab.id}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                mode === tab.id
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              {tab.icon}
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

              {loading && <LoadingCard progress={progress} label={progLabel} stage={stage} />}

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

          {mode === "image"   && <ImageCheck />}
          {mode === "article" && <ArticleCheck />}
          {mode === "tiktok" && (
            <Suspense fallback={
              <div className="bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-sm text-slate-400 text-center">
                Loading video transcription...
              </div>
            }>
              <TikTokChecker />
            </Suspense>
          )}
        </div>
        </>)}
      </main>
    </div>
  );
}
