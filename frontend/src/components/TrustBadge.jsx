/**
 * Shared overall trust score badge.
 * score: 0–100 integer combining Claude verdict + Google Fact Check signals.
 * compact: smaller layout for the extension panel.
 */
export default function TrustBadge({ score, compact = false }) {
  if (score === null || score === undefined) return null;

  const s = Math.round(score);

  const { label, barClass, ringClass, textClass, bg } =
    s >= 70
      ? { label: "Mostly reliable",   barClass: "bg-emerald-400", ringClass: "ring-emerald-500/30", textClass: "text-emerald-400", bg: "bg-emerald-500/5 border-emerald-500/20" }
      : s >= 45
      ? { label: "Use caution",       barClass: "bg-amber-400",   ringClass: "ring-amber-400/30",   textClass: "text-amber-400",   bg: "bg-amber-400/5 border-amber-400/20" }
      : { label: "Likely unreliable", barClass: "bg-rose-500",    ringClass: "ring-rose-500/30",    textClass: "text-rose-400",    bg: "bg-rose-500/5 border-rose-500/20" };

  const dialSize   = compact ? "w-11 h-11" : "w-14 h-14";
  const dialCenter = compact ? "cx='22' cy='22' r='18'" : "cx='28' cy='28' r='23'";
  const dialVB     = compact ? "0 0 44 44" : "0 0 56 56";
  const r          = compact ? 18 : 23;
  const circumference = 2 * Math.PI * r;

  return (
    <div className={`flex items-center gap-4 border rounded-xl px-4 py-3.5 mb-4 ${bg}`}>
      {/* Circular dial */}
      <div className={`relative ${dialSize} flex-shrink-0 rounded-full ring-4 ${ringClass} flex items-center justify-center`}>
        <svg className={`absolute inset-0 ${dialSize} -rotate-90`} viewBox={dialVB}>
          <circle
            cx={compact ? 22 : 28} cy={compact ? 22 : 28} r={r}
            fill="none" stroke="currentColor" strokeWidth={compact ? 3 : 4}
            className="text-slate-200 dark:text-slate-800"
          />
          <circle
            cx={compact ? 22 : 28} cy={compact ? 22 : 28} r={r}
            fill="none" strokeWidth={compact ? 3 : 4}
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - s / 100)}
            strokeLinecap="round"
            className={barClass.replace("bg-", "stroke-")}
          />
        </svg>
        <span className={`${compact ? "text-xs" : "text-sm"} font-bold z-10 ${textClass}`}>{s}</span>
      </div>

      {/* Label + bar */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1">
          <span className={`${compact ? "text-xs" : "text-sm"} font-bold ${textClass}`}>{label}</span>
          <span className="text-xs text-slate-400 dark:text-slate-500">Trust score</span>
        </div>
        <div className="h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-700 ${barClass}`}
            style={{ width: `${s}%` }}
          />
        </div>
        <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 leading-snug">
          AI-assisted estimate from Claude, published fact-checks and news sources. Not a human fact-check.{" "}
          <a href="#methodology" className="underline underline-offset-2 hover:text-slate-600 dark:hover:text-slate-300">How it works</a>
        </p>
      </div>
    </div>
  );
}
