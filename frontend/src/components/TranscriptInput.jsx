const DEMO = `Breaking news everyone! Scientists just confirmed that drinking 3 cups of coffee per day reduces your risk of cancer by 50 percent. NASA officially announced they discovered liquid water on Mars last week. The US government just passed a law banning all single-use plastics starting January 2025. Eating carrots actually improves your eyesight — that's been proven by multiple studies. Also, climate scientists are now saying global temperatures have NOT risen in the last 10 years and global warming is actually slowing down.`;

export default function TranscriptInput({
  youtubeUrl,
  setYoutubeUrl,
  transcript,
  setTranscript,
  fetching,
  loading,
  onFetchYoutube,
  onAnalyze,
}) {
  return (
    <>
      {/* YouTube URL row */}
      <div className="flex gap-2 mb-4">
        <input
          type="text"
          className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500/40 focus:border-violet-500 transition-all duration-150"
          placeholder="https://www.youtube.com/watch?v=..."
          value={youtubeUrl}
          onChange={(e) => setYoutubeUrl(e.target.value)}
        />
        <button
          className="px-4 py-2.5 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          onClick={onFetchYoutube}
          disabled={fetching}
        >
          {fetching ? "Fetching..." : "Get transcript"}
        </button>
      </div>

      {/* Transcript textarea */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden mb-4">
        <div className="px-4 pt-3 pb-1">
          <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
            Transcript
          </span>
        </div>
        <textarea
          className="w-full bg-transparent px-4 pb-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 resize-none focus:outline-none min-h-[140px] leading-relaxed"
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          placeholder="Paste the YouTube transcript here — what did the video claim?"
        />
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-slate-100 dark:border-slate-800">
          <span className="text-xs text-slate-400 dark:text-slate-500">
            {transcript.length} characters
            {!youtubeUrl.trim() && " · pasted transcripts won't include timestamps"}
          </span>
          <button
            className="text-xs text-violet-500 hover:text-violet-400 transition-colors duration-150"
            onClick={() => setTranscript(DEMO)}
          >
            load example
          </button>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          className="px-6 py-2.5 rounded-xl text-sm font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-900/20 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
          onClick={onAnalyze}
          disabled={loading}
        >
          {loading ? "Analyzing..." : "Analyze claims"}
        </button>
      </div>
    </>
  );
}
