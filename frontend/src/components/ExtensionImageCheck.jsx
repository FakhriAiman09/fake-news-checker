import { useState, useRef } from "react";
import { checkImageForAI, checkVideoForAI } from "../Api";
import { captureScreenshot, snipFromPage } from "../extensionCapture";
import ClaimCard from "./ClaimCard";
import ProvenanceNote from "./ProvenanceNote";
import TrustBadge from "./TrustBadge";

const VERDICT_LABEL = {
  LIKELY_AI:   "Likely AI-Generated",
  POSSIBLY_AI: "Possibly AI-Generated",
  LIKELY_REAL: "Likely Real",
  UNCERTAIN:   "Uncertain",
  MANIPULATED: "Manipulated / Out of Context",
};

const VERDICT_STYLE = {
  LIKELY_AI:   { tag: "bg-rose-500/10 text-rose-400 border-rose-500/25",          bar: "bg-rose-500" },
  POSSIBLY_AI: { tag: "bg-amber-400/10 text-amber-400 border-amber-400/25",        bar: "bg-amber-400" },
  LIKELY_REAL: { tag: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25",  bar: "bg-emerald-400" },
  UNCERTAIN:   { tag: "bg-slate-500/10 text-slate-400 border-slate-500/25",        bar: "bg-slate-500" },
  MANIPULATED: { tag: "bg-orange-500/10 text-orange-400 border-orange-500/25",    bar: "bg-orange-500" },
};

export default function ExtensionImageCheck() {
  const [media,    setMedia]    = useState(null); // { dataUrl, base64, mimeType, isVideo, file }
  const [loading,  setLoading]  = useState(false);
  const [picking,  setPicking]  = useState(false);
  const [result,   setResult]   = useState(null);
  const [error,    setError]    = useState("");
  const fileInputRef = useRef();

  function setMediaData(data) {
    setMedia(data);
    setResult(null);
    setError("");
  }

  async function handleScreenshot() {
    setError("");
    setLoading(true);
    try {
      const data = await captureScreenshot();
      setMediaData({ ...data, isVideo: false, file: null });
    } catch (err) {
      setError("Screenshot failed: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handlePickFromPage() {
    setError("");
    setPicking(true);
    try {
      const data = await snipFromPage();
      if (data) setMediaData({ ...data, isVideo: false, file: null });
    } catch (err) {
      setError("Could not snip area: " + err.message);
    } finally {
      setPicking(false);
    }
  }

  function handleFileUpload(file) {
    if (!file) return;
    const isVideo = file.type.startsWith("video/");
    const isImage = file.type.startsWith("image/");
    if (!isImage && !isVideo) return;

    if (isVideo) {
      setMediaData({ dataUrl: URL.createObjectURL(file), base64: null, mimeType: file.type, isVideo: true, file });
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target.result;
      setMediaData({ dataUrl, base64: dataUrl.split(",")[1], mimeType: file.type, isVideo: false, file: null });
    };
    reader.readAsDataURL(file);
  }

  async function analyze() {
    if (!media) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = media.isVideo
        ? await checkVideoForAI(media.file)
        : await checkImageForAI(media.base64, media.mimeType);
      setResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const style = result ? (VERDICT_STYLE[result.verdict] || VERDICT_STYLE.UNCERTAIN) : null;

  return (
    <div className="flex flex-col gap-3">

      {/* Source buttons */}
      <div className="grid grid-cols-3 gap-2">
        <button
          onClick={handleScreenshot}
          disabled={loading || picking}
          className="flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-violet-500/50 hover:bg-violet-500/5 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed text-center"
        >
          <svg className="w-5 h-5 text-violet-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <path d="M8 21h8M12 17v4" />
          </svg>
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Screenshot</span>
        </button>

        <button
          onClick={handlePickFromPage}
          disabled={loading || picking}
          className="flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-violet-500/50 hover:bg-violet-500/5 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed text-center"
        >
          {picking ? (
            <div className="spinner" />
          ) : (
            <svg className="w-5 h-5 text-violet-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="1" strokeDasharray="4 2" />
              <path d="M9 3v18M15 3v18M3 9h18M3 15h18" strokeOpacity="0.4" strokeWidth="1" />
              <path d="M8 8l8 8M16 8l-8 8" strokeWidth="1.4" />
            </svg>
          )}
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
            {picking ? "Drag to snip..." : "Snip area"}
          </span>
        </button>

        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={loading || picking}
          className="flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-violet-500/50 hover:bg-violet-500/5 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed text-center"
        >
          <svg className="w-5 h-5 text-violet-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Upload</span>
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => handleFileUpload(e.target.files[0])}
      />

      {/* Preview */}
      {media && (
        <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
          {media.isVideo ? (
            <video src={media.dataUrl} className="w-full max-h-52 object-contain" controls />
          ) : (
            <img src={media.dataUrl} alt="Selected" className="w-full max-h-52 object-contain" />
          )}
          <button
            onClick={() => { setMedia(null); setResult(null); setError(""); }}
            className="absolute top-2 right-2 w-6 h-6 flex items-center justify-center rounded-md bg-slate-900/80 text-slate-300 hover:bg-slate-800 text-xs transition-all duration-150 active:scale-90"
          >
            ✕
          </button>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-3 text-xs">
          {error}
        </div>
      )}

      {/* Analyze button */}
      {media && !result && (
        <button
          onClick={analyze}
          disabled={loading}
          className="w-full py-2.5 rounded-xl text-sm font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-900/20 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <div className="spinner !w-4 !h-4" />
              Analyzing...
            </span>
          ) : "Check for AI"}
        </button>
      )}

      {/* Result */}
      {result && style && (
        <div className="flex flex-col gap-3">

          {/* Google Fact Check + Claude signals */}
          {((result.factChecks || []).length > 0 || (result.flags || []).length > 0 || (result.signals || []).length > 0) && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-2 text-xs">
              {(result.flags || []).map((f, i) => (
                <div key={i} className="text-amber-600 dark:text-amber-400 bg-amber-400/10 border border-amber-400/20 rounded-md px-2 py-1">{f}</div>
              ))}
              {(result.signals || []).length > 0 && (
                <div className="text-slate-500 dark:text-slate-400"><span className="font-semibold">Visual signals: </span>{result.signals.join(" · ")}</div>
              )}
              {(result.factChecks || []).length > 0 && (
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
                    {result.exactMatch ? "Fact-checks of this image" : "Possibly related fact-checks"}
                  </span>
                  {result.factChecks.map((fc, i) => (
                    <a key={i} href={fc.url} target="_blank" rel="noopener noreferrer" className="text-violet-500 hover:underline truncate">
                      {fc.name} ({fc.country}): {fc.rating}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          <ProvenanceNote provenance={result.provenance} />

          {/* AI verdict */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${style.tag}`}>
                  {VERDICT_LABEL[result.verdict] || result.verdict}
                </span>
                <span className="text-[10px] text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-full">
                  {result.estimate === false ? "Backed by evidence" : "Claude estimate"}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-1 min-w-[100px]">
                <div className="flex-1 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full transition-all duration-500 ${style.bar}`} style={{ width: `${Math.round(result.aiScore * 100)}%` }} />
                </div>
                <span className="text-xs font-semibold text-slate-400 w-8 text-right">
                  {Math.round(result.aiScore * 100)}%
                </span>
              </div>
            </div>
          </div>

          {/* Text detected */}
          {result.hasText && result.extractedText && (
            <div className="flex flex-col gap-2">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest mb-1">Text in image</p>
                <p className="text-xs text-slate-600 dark:text-slate-300 italic leading-relaxed">
                  &ldquo;{result.extractedText}&rdquo;
                </p>
              </div>

              {result.textTrustScore != null && (
                <TrustBadge score={result.textTrustScore} compact />
              )}

              {result.textClaims?.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">Fact-check</p>
                  {result.textClaims.map((c, i) => <ClaimCard key={i} claim={c} />)}
                </div>
              )}
            </div>
          )}

          <button
            onClick={() => { setMedia(null); setResult(null); }}
            className="text-xs text-slate-400 hover:text-slate-300 transition-colors duration-150 text-left"
          >
            Check another file
          </button>
        </div>
      )}
    </div>
  );
}
