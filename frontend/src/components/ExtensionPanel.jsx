import { useState } from "react";
import { grabTextFromPage } from "../pageGrabber";
import { factCheck } from "../Api";
import ClaimCard from "./ClaimCard";
import TrustBadge from "./TrustBadge";
import ExtensionImageCheck from "./ExtensionImageCheck";
import LiveCaption from "./LiveCaption";

/* ── Shared claim-count pills ────────────────────────── */
const COUNT_STATS = [
  { key: "total",        label: "Claims",       cls: "text-slate-300" },
  { key: "true",         label: "True",         cls: "text-emerald-400" },
  { key: "false",        label: "False",        cls: "text-rose-400" },
  { key: "misleading",   label: "Misleading",   cls: "text-amber-400" },
  { key: "unverifiable", label: "Can't tell",   cls: "text-slate-400" },
];

function countClaims(claims) {
  return {
    total:        claims.length,
    true:         claims.filter(c => (c.verdict || "").toUpperCase() === "TRUE").length,
    false:        claims.filter(c => (c.verdict || "").toUpperCase() === "FALSE").length,
    misleading:   claims.filter(c => (c.verdict || "").toUpperCase() === "MISLEADING").length,
    unverifiable: claims.filter(c => !["TRUE","FALSE","MISLEADING"].includes((c.verdict||"").toUpperCase())).length,
  };
}

function CountRow({ counts }) {
  return (
    <div className="flex gap-1.5 flex-wrap mb-3">
      {COUNT_STATS.map(({ key, label, cls }) => (
        <div
          key={key}
          className="flex flex-col items-center px-3 py-2 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-center min-w-[52px]"
        >
          <span className={`text-base font-bold leading-none mb-0.5 ${cls}`}>{counts[key]}</span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">{label}</span>
        </div>
      ))}
    </div>
  );
}

/* ── Shared empty / loading / error states ───────────── */
function LoadingState({ label }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10">
      <div className="spinner" />
      <span className="text-sm text-slate-500 dark:text-slate-400">{label}</span>
    </div>
  );
}

function ErrorState({ error, onRetry, retryLabel = "Try Again" }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-4 text-sm">
        {error}
      </div>
      <button
        className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
        onClick={onRetry}
      >
        {retryLabel}
      </button>
    </div>
  );
}

/* ── Page fact-check panel ───────────────────────────── */
function PagePanel() {
  const [phase,     setPhase]     = useState("idle");
  const [claims,    setClaims]    = useState(null);
  const [pageTrust, setPageTrust] = useState(null);
  const [error,     setError]     = useState("");
  const [loadLabel, setLoadLabel] = useState("");

  async function handleAnalyze() {
    setPhase("loading");
    setError("");
    setClaims(null);
    setPageTrust(null);
    try {
      setLoadLabel("Extracting page text...");
      const text = await grabTextFromPage();
      setLoadLabel("Checking claims with AI + fact-checkers...");
      const { claims: result, pageTrust: trust } = await factCheck(text);
      setClaims(result);
      setPageTrust(trust ?? null);
      setPhase("results");
    } catch (err) {
      setError(err.message);
      setPhase("error");
    }
  }

  function handleReset() {
    setPhase("idle");
    setClaims(null);
    setPageTrust(null);
    setError("");
  }

  if (phase === "idle") {
    return (
      <div className="flex flex-col items-center gap-4 py-8 text-center">
        <div className="w-11 h-11 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center">
          <svg className="w-5 h-5 text-violet-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-800 dark:text-white mb-1">Fact-check this page</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[220px] mx-auto leading-relaxed">
            Extracts visible text and checks every claim with AI and independent fact-checkers.
          </p>
        </div>
        <button
          className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-900/20 active:scale-95 transition-all duration-150"
          onClick={handleAnalyze}
        >
          Analyze Page
        </button>
      </div>
    );
  }

  if (phase === "loading") return <LoadingState label={loadLabel} />;
  if (phase === "error")   return <ErrorState error={error} onRetry={handleReset} />;

  const counts = countClaims(claims);

  return (
    <div className="flex flex-col gap-3">
      {/* Overall trust score */}
      <TrustBadge score={pageTrust} compact />

      {/* Claim counts */}
      <CountRow counts={counts} />

      {/* Claim cards */}
      <div className="flex flex-col gap-3">
        {claims.map((c, i) => <ClaimCard key={i} claim={c} />)}
      </div>

      <button
        className="py-2.5 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
        onClick={handleReset}
      >
        Analyze Another Page
      </button>
    </div>
  );
}

/* ── Tab definitions ─────────────────────────────────── */
const TABS = [
  {
    id: "page",
    label: "Page",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
        <polyline points="14 2 14 8 20 8" />
      </svg>
    ),
  },
  {
    id: "image",
    label: "Image",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <polyline points="21 15 16 10 5 21" />
      </svg>
    ),
  },
  {
    id: "live",
    label: "Live",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
        <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
      </svg>
    ),
  },
];

/* ── Main panel ──────────────────────────────────────── */
export default function ExtensionPanel() {
  const [activeTab, setActiveTab] = useState("page");

  return (
    <div className="flex flex-col h-full">
      {/* Tab bar */}
      <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1 mb-4">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all duration-200 ${
              activeTab === tab.id
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Panel content */}
      <div className="flex-1 overflow-y-auto">
        {activeTab === "page"  && <PagePanel />}
        {activeTab === "image" && <ExtensionImageCheck />}
        {activeTab === "live"  && <LiveCaption />}
      </div>
    </div>
  );
}
