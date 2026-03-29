import { useState } from "react";
import { grabTextFromPage } from "../pageGrabber";

const DEMO = `Breaking news everyone! Scientists just confirmed that drinking 3 cups of coffee per day reduces your risk of cancer by 50 percent. NASA officially announced they discovered liquid water on Mars last week. The US government just passed a law banning all single-use plastics starting January 2025. Eating carrots actually improves your eyesight — that's been proven by multiple studies. Also, climate scientists are now saying global temperatures have NOT risen in the last 10 years and global warming is actually slowing down.`;

export default function GrabInput({
  transcript,
  setTranscript,
  loading,
  onAnalyze,
}) {
  const [grabbing,  setGrabbing]  = useState(false);
  const [grabError, setGrabError] = useState("");

  async function handleGrab() {
    setGrabbing(true);
    setGrabError("");
    try {
      const text = await grabTextFromPage();
      setTranscript(text);
    } catch (err) {
      setGrabError(err.message);
    } finally {
      setGrabbing(false);
    }
  }

  return (
    <>
      {/* Grab button row */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <button
          className="px-4 py-2.5 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
          onClick={handleGrab}
          disabled={grabbing}
        >
          {grabbing ? "Grabbing..." : "Grab text from this page"}
        </button>
        <span className="text-xs text-slate-400 dark:text-slate-500">
          or highlight text first to grab a selection
        </span>
      </div>

      {grabError && (
        <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-3 text-xs mb-3">
          {grabError}
        </div>
      )}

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
          placeholder="Grabbed text will appear here — or paste it manually."
        />
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-slate-100 dark:border-slate-800">
          <span className="text-xs text-slate-400 dark:text-slate-500">{transcript.length} characters</span>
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
