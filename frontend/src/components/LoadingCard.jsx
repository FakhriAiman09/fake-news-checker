export default function LoadingCard({ progress, label }) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 my-4">
      <div className="flex items-center gap-3 mb-3">
        <div className="spinner" />
        <span className="text-sm text-slate-600 dark:text-slate-300">{label}</span>
      </div>
      <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-violet-600 to-violet-400 rounded-full transition-all duration-500"
          style={{ width: `${progress}%` }}
        />
      </div>
      <p className="mt-3 text-xs text-slate-400 dark:text-slate-500">
        Please wait — this usually takes less than 10 seconds.
      </p>
    </div>
  );
}
