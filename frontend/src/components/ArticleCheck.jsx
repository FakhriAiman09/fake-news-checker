import { useState } from "react";
import { factCheck } from "../Api";
import LoadingCard from "./LoadingCard";
import ResultsSummary from "./ResultsSummary";
import ClaimCard from "./ClaimCard";
import { stageInfo } from "../verdicts";

const DEMO = `Breaking news everyone! Scientists just confirmed that drinking 3 cups of coffee per day reduces your risk of cancer by 50 percent. NASA officially announced they discovered liquid water on Mars last week. The US government just passed a law banning all single-use plastics starting January 2025. Eating carrots actually improves your eyesight — that's been proven by multiple studies. Also, climate scientists are now saying global temperatures have NOT risen in the last 10 years and global warming is actually slowing down.`;

export default function ArticleCheck() {
  const [text,      setText]      = useState("");
  const [loading,   setLoading]   = useState(false);
  const [progress,  setProgress]  = useState(0);
  const [progLabel, setProgLabel] = useState("");
  const [stage,     setStage]     = useState(null);
  const [claims,    setClaims]    = useState(null);
  const [pageTrust, setPageTrust] = useState(null);
  const [filter,    setFilter]    = useState("ALL");
  const [error,     setError]     = useState("");

  function prog(pct, label) {
    setProgress(pct);
    setProgLabel(label);
  }

  async function analyze() {
    if (!text.trim()) { setError("Paste some text to analyze."); return; }
    setError("");
    setClaims(null);
    setPageTrust(null);
    setFilter("ALL");
    setLoading(true);
    setStage(null);
    prog(5, "Starting the check...");
    try {
      const { claims: result, pageTrust: trust } = await factCheck(text.trim(), null, {
        onProgress: (id) => {
          const info = stageInfo(id);
          if (info) { setStage(id); prog(info.pct, info.label + "..."); }
        },
      });
      prog(100, "Done!");
      setTimeout(() => {
        setLoading(false);
        setClaims(result);
        setPageTrust(trust ?? null);
      }, 300);
    } catch (err) {
      setLoading(false);
      setError("Error: " + err.message);
    }
  }

  function reset() {
    setText("");
    setClaims(null);
    setPageTrust(null);
    setFilter("ALL");
    setError("");
  }

  const counts = claims && {
    total:        claims.length,
    true:         claims.filter(c => c.verdict === "TRUE").length,
    false:        claims.filter(c => c.verdict === "FALSE").length,
    misleading:   claims.filter(c => c.verdict === "MISLEADING").length,
    unverifiable: claims.filter(c => !["TRUE","FALSE","MISLEADING"].includes((c.verdict||"").toUpperCase())).length,
  };

  const visibleClaims = claims
    ? filter === "ALL" ? claims : claims.filter(c => (c.verdict || "UNVERIFIABLE").toUpperCase() === filter)
    : [];

  return (
    <div className="flex flex-col gap-4">

      {/* Input area */}
      {!claims && (
        <>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 pt-3 pb-1 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                Article / Text
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500">{text.length} chars</span>
            </div>
            <textarea
              className="w-full bg-transparent px-4 pb-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 resize-none focus:outline-none min-h-[200px] leading-relaxed"
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder="Paste any article, news story, or text here to fact-check every claim it makes..."
              disabled={loading}
            />
            <div className="flex items-center justify-between px-4 py-2.5 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs text-slate-400 dark:text-slate-500">
                Paste any text — news articles, social posts, speeches, etc.
              </span>
              <button
                className="text-xs text-violet-500 hover:text-violet-400 transition-colors duration-150"
                onClick={() => setText(DEMO)}
              >
                load example
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-4 text-sm">
              {error}
            </div>
          )}

          <div className="flex justify-end">
            <button
              className="px-6 py-2.5 rounded-xl text-sm font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-900/20 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={analyze}
              disabled={loading || !text.trim()}
            >
              {loading ? "Analyzing..." : "Analyze claims"}
            </button>
          </div>
        </>
      )}

      {loading && <LoadingCard progress={progress} label={progLabel} stage={stage} />}

      {/* Results */}
      {claims && counts && (
        <>
          <ResultsSummary
            counts={counts}
            activeFilter={filter}
            onFilter={setFilter}
            pageTrust={pageTrust}
          />

          <div className="flex flex-col gap-3">
            {visibleClaims.length === 0 ? (
              <p className="text-sm text-slate-400 dark:text-slate-500 py-4 text-center">
                No claims match this filter.
              </p>
            ) : (
              visibleClaims.map((c, i) => <ClaimCard key={i} claim={c} />)
            )}
          </div>

          <button
            className="py-2.5 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
            onClick={reset}
          >
            Check another text
          </button>
        </>
      )}
    </div>
  );
}
