const VERDICT_STYLE = {
  TRUE:         { tag: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25", bar: "bg-emerald-400" },
  FALSE:        { tag: "bg-rose-500/10 text-rose-400 border-rose-500/25",          bar: "bg-rose-500" },
  MISLEADING:   { tag: "bg-amber-400/10 text-amber-400 border-amber-400/25",       bar: "bg-amber-400" },
  UNVERIFIABLE: { tag: "bg-slate-500/10 text-slate-400 border-slate-500/25",       bar: "bg-slate-500" },
};

function formatTimestamp(seconds) {
  if (typeof seconds !== "number" || Number.isNaN(seconds) || seconds < 0) return null;
  const totalSeconds = Math.floor(seconds);
  const hours   = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs    = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

export default function ClaimCard({ claim, videoId }) {
  const verdict    = (claim.verdict || "UNVERIFIABLE").toUpperCase();
  const confidence = claim.confidence ?? 70;
  const style      = VERDICT_STYLE[verdict] || VERDICT_STYLE.UNVERIFIABLE;

  const timestampLabel = formatTimestamp(claim.timestampStart);
  const timestampUrl = videoId && timestampLabel
    ? `https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(claim.timestampStart)}s`
    : null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 transition-all duration-150 hover:border-slate-300 dark:hover:border-slate-700">

      {/* Top row: verdict tag + claim text */}
      <div className="flex items-start gap-3 mb-3">
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border flex-shrink-0 mt-0.5 ${style.tag}`}>
          {verdict}
        </span>
        <span className="text-sm font-medium text-slate-800 dark:text-slate-100 leading-snug">
          {claim.claim}
        </span>
      </div>

      {/* Explanation */}
      <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-3.5 py-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-3">
        {claim.explanation}
      </div>

      {/* Regional coverage + pipeline flags */}
      {claim.regionalNote && (
        <div className="text-xs text-slate-500 dark:text-slate-400 mb-3 leading-relaxed">
          <span className="font-semibold text-slate-600 dark:text-slate-300">How regions report it: </span>{claim.regionalNote}
        </div>
      )}
      {(claim.flags || []).length > 0 && (
        <ul className="mb-3 flex flex-col gap-1">
          {claim.flags.map((flag, i) => (
            <li key={i} className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-400/10 border border-amber-400/20 rounded-md px-2 py-1">{flag}</li>
          ))}
        </ul>
      )}
      {claim.breakdown && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3 text-[10px]">
          <span className="text-slate-400 uppercase tracking-widest font-semibold">Evidence from</span>
          {(claim.breakdown.regions || []).length === 0 && (
            <span className="text-slate-400">{(claim.sources || []).length ? "unplaced outlets" : "no verified sources"}</span>
          )}
          {(claim.breakdown.regions || []).map((r) => (
            <span key={r} className="px-1.5 py-0.5 rounded-full bg-sky-500/10 text-sky-500 border border-sky-500/20">{r}</span>
          ))}
          <span className="text-slate-400 ml-1" title={(claim.breakdown.adjustments || []).map((a) => `${a.reason} (${a.delta > 0 ? "+" : ""}${a.delta})`).join("\n")}>
            · AI {claim.breakdown.aiConfidence}% · fact-checkers {claim.breakdown.factCheckers}
          </span>
        </div>
      )}

      {/* Transcript snippet */}
      {claim.primarySnippetText && (
        <div className="border-l-2 border-violet-500/40 pl-3 mb-3 text-xs text-slate-500 dark:text-slate-400 italic leading-relaxed">
          From transcript: &ldquo;{claim.primarySnippetText}&rdquo;
        </div>
      )}

      {/* Footer: confidence + timestamp + sources */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          <span className="text-xs text-slate-400 dark:text-slate-500 w-20 flex-shrink-0">Confidence</span>
          <div className="flex-1 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div className={`h-full rounded-full transition-all duration-500 ${style.bar}`} style={{ width: `${confidence}%` }} />
          </div>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 w-9 text-right">{confidence}%</span>
        </div>

        {(claim.sources || []).length === 0 && (
          <div className="text-xs text-amber-500/90 dark:text-amber-400/90">
            Confidence reduced — no credible source found.
          </div>
        )}

        {timestampUrl && timestampLabel && (
          <a
            className="text-xs text-violet-500 hover:text-violet-400 transition-colors duration-150 w-fit"
            href={timestampUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            At {timestampLabel}
          </a>
        )}

        {/* Model sources (with publisher country) */}
        {(claim.sources || []).length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {(claim.sources || []).map((source, i) => {
              if (source && typeof source === "object" && source.url) {
                return (
                  <a
                    key={i}
                    className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors duration-150 max-w-[200px] truncate"
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {source.name || source.url}{source.country && source.country !== "??" ? ` · ${source.country}` : ""}
                  </a>
                );
              }
              return (
                <span key={i} className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700">
                  {typeof source === "string" ? source : "Source"}
                </span>
              );
            })}
          </div>
        )}

        {/* Google Fact Check sources */}
        {(claim.googleSources || []).length > 0 && (
          <div className="mt-1">
            <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-1.5">
              Fact-checkers
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(claim.googleSources || []).map((source, i) => (
                <a
                  key={i}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-col px-2.5 py-1.5 rounded-lg text-[11px] bg-violet-500/8 dark:bg-violet-500/10 text-violet-500 dark:text-violet-400 hover:bg-violet-500/15 border border-violet-500/20 transition-colors duration-150 max-w-[220px]"
                >
                  <span className="font-semibold truncate">{source.name}</span>
                  {source.rating && (
                    <span className="text-[10px] text-violet-400/70 dark:text-violet-500/70 truncate">{source.rating}</span>
                  )}
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
