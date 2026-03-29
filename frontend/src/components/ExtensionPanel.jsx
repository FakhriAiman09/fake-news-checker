import { useState } from "react";
import { grabTextFromPage } from "../pageGrabber";
import { factCheck } from "../Api";
import ClaimCard from "./ClaimCard";
import ExtensionImageCheck from "./ExtensionImageCheck";
import LiveCaption from "./LiveCaption";

/* ── Verdict helpers ─────────────────────────────────── */
const VERDICT_META = {
  TRUE:         { label: "Mostly Accurate",    tagClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25", bannerClass: "bg-emerald-500/5 border-emerald-500/20" },
  FALSE:        { label: "Likely False",        tagClass: "bg-rose-500/10 text-rose-400 border-rose-500/25",         bannerClass: "bg-rose-500/5 border-rose-500/20" },
  MISLEADING:   { label: "Possibly Misleading", tagClass: "bg-amber-400/10 text-amber-400 border-amber-400/25",      bannerClass: "bg-amber-400/5 border-amber-400/20" },
  UNVERIFIABLE: { label: "Cannot Be Verified",  tagClass: "bg-slate-500/10 text-slate-400 border-slate-500/25",      bannerClass: "bg-slate-500/5 border-slate-500/20" },
};

function computeSummary(claims) {
  const counts = { TRUE: 0, FALSE: 0, MISLEADING: 0, UNVERIFIABLE: 0 };
  let totalConf = 0;
  claims.forEach((c) => {
    const v = (c.verdict || "UNVERIFIABLE").toUpperCase();
    if (v in counts) counts[v]++;
    totalConf += c.confidence ?? 70;
  });
  const avgConf = Math.round(totalConf / claims.length);
  const dominant = ["FALSE", "MISLEADING", "UNVERIFIABLE", "TRUE"].find((v) => counts[v] > 0) || "UNVERIFIABLE";
  return { counts, avgConf, dominant };
}

function getFindings(counts) {
  const chips = [];
  if (counts.FALSE > 0)        chips.push({ text: `${counts.FALSE} false claim${counts.FALSE > 1 ? "s" : ""}`,                  tagClass: "bg-rose-500/10 text-rose-400 border-rose-500/25" });
  if (counts.MISLEADING > 0)   chips.push({ text: `${counts.MISLEADING} misleading statement${counts.MISLEADING > 1 ? "s" : ""}`, tagClass: "bg-amber-400/10 text-amber-400 border-amber-400/25" });
  if (counts.UNVERIFIABLE > 0) chips.push({ text: `${counts.UNVERIFIABLE} unverifiable`,                                          tagClass: "bg-slate-500/10 text-slate-400 border-slate-500/25" });
  if (counts.TRUE > 0)         chips.push({ text: `${counts.TRUE} accurate`,                                                      tagClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" });
  return chips;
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

/* ── Page fact-check sub-panel ───────────────────────── */
function PagePanel() {
  const [phase,     setPhase]     = useState("idle");
  const [claims,    setClaims]    = useState(null);
  const [error,     setError]     = useState("");
  const [loadLabel, setLoadLabel] = useState("");

  async function handleAnalyze() {
    setPhase("loading");
    setError("");
    setClaims(null);
    try {
      setLoadLabel("Extracting page text...");
      const text = await grabTextFromPage();
      setLoadLabel("Analyzing claims...");
      const { claims: result } = await factCheck(text);
      setClaims(result);
      setPhase("results");
    } catch (err) {
      setError(err.message);
      setPhase("error");
    }
  }

  function handleReset() {
    setPhase("idle");
    setClaims(null);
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
            Extracts visible text and checks for false, misleading, or unverifiable claims.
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

  if (phase === "loading") {
    return (
      <div className="flex flex-col items-center gap-3 py-10">
        <div className="spinner" />
        <span className="text-sm text-slate-500 dark:text-slate-400">{loadLabel}</span>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="flex flex-col gap-3">
        <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-4 text-sm">
          {error}
        </div>
        <button
          className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
          onClick={handleReset}
        >
          Try Again
        </button>
      </div>
    );
  }

  // Results
  const summary  = computeSummary(claims);
  const meta     = VERDICT_META[summary.dominant];
  const findings = getFindings(summary.counts);

  return (
    <div className="flex flex-col gap-3">
      <div className={`border rounded-xl p-4 ${meta.bannerClass}`}>
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${meta.tagClass}`}>
            {meta.label}
          </span>
          <span className="text-xs text-slate-400 dark:text-slate-500 ml-auto">
            avg. {summary.avgConf}% confidence
          </span>
        </div>
        {findings.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {findings.map((f, i) => (
              <span key={i} className={`text-[11px] px-2.5 py-0.5 rounded-full border font-medium ${f.tagClass}`}>
                {f.text}
              </span>
            ))}
          </div>
        )}
      </div>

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
