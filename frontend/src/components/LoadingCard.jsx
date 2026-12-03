import { STAGES } from "../verdicts";

// stage: optional id from /fact-check/stream ("extracting" | "factchecking" | "verifying" | "scoring").
// When it is set, the card shows the pipeline as a checklist instead of a bare spinner.
export default function LoadingCard({ progress, label, stage = null }) {
  const current = STAGES.findIndex((s) => s.id === stage);

  return (
    <div
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 my-4"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 mb-3">
        <div className="spinner" aria-hidden="true" />
        <span className="text-sm text-slate-600 dark:text-slate-300">{label}</span>
      </div>
      <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-violet-600 to-violet-400 rounded-full transition-all duration-500"
          style={{ width: `${progress}%` }}
        />
      </div>

      {current >= 0 && (
        <ol className="mt-4 flex flex-col gap-1.5">
          {STAGES.map((s, i) => {
            const done = i < current;
            const active = i === current;
            return (
              <li key={s.id} className="flex items-center gap-2 text-xs">
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold ${
                    done
                      ? "bg-emerald-500/15 text-emerald-500"
                      : active
                      ? "bg-violet-500/15 text-violet-500 animate-pulse"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-400"
                  }`}
                  aria-hidden="true"
                >
                  {done ? "✓" : i + 1}
                </span>
                <span
                  className={
                    done
                      ? "text-slate-500 dark:text-slate-400"
                      : active
                      ? "text-slate-800 dark:text-slate-100 font-medium"
                      : "text-slate-400 dark:text-slate-600"
                  }
                >
                  {s.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
        A full check usually takes 15–60 seconds, longer when news searches run.
      </p>
    </div>
  );
}
