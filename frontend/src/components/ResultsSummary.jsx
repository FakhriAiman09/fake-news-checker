import TrustBadge from "./TrustBadge";
import { VERDICT_LABEL } from "../verdicts";

const STATS = [
  { filter: "ALL",          label: "Claims",       numClass: "text-slate-200" },
  { filter: "TRUE",         label: VERDICT_LABEL.TRUE, numClass: "text-emerald-400" },
  { filter: "FALSE",        label: VERDICT_LABEL.FALSE, numClass: "text-rose-400" },
  { filter: "MISLEADING",   label: VERDICT_LABEL.MISLEADING, numClass: "text-amber-400" },
  { filter: "UNVERIFIABLE", label: VERDICT_LABEL.UNVERIFIABLE, numClass: "text-slate-400" },
];

export default function ResultsSummary({ counts, activeFilter, onFilter, pageTrust }) {
  const values = {
    ALL:          counts.total,
    TRUE:         counts.true,
    FALSE:        counts.false,
    MISLEADING:   counts.misleading,
    UNVERIFIABLE: counts.unverifiable,
  };

  return (
    <div className="mb-4">
      <TrustBadge score={pageTrust} />

      <div className="flex gap-2 flex-wrap">
        {STATS.map(({ filter, label, numClass }) => (
          <button
            key={filter}
            onClick={() => onFilter(filter)}
            aria-pressed={activeFilter === filter}
            className={`flex flex-col items-center px-4 py-2.5 rounded-xl border text-center transition-all duration-150 active:scale-95 ${
              activeFilter === filter
                ? "bg-slate-800 border-slate-600 shadow-sm"
                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
            }`}
          >
            <span className={`text-xl font-bold leading-none mb-0.5 ${numClass}`}>
              {values[filter] ?? 0}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              {label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
