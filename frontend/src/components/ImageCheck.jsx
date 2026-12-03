import { useState, useRef } from "react";
import { checkImageForAI, checkVideoForAI } from "../Api";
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

export default function ImageCheck() {
  const [media,    setMedia]    = useState(null); // { dataUrl, base64, mimeType, isVideo, file }
  const [dragging, setDragging] = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [result,   setResult]   = useState(null);
  const [error,    setError]    = useState("");
  const inputRef = useRef();

  function handleFile(file) {
    if (!file) return;
    const isVideo = file.type.startsWith("video/");
    const isImage = file.type.startsWith("image/");
    if (!isImage && !isVideo) return;

    if (isVideo) {
      setMedia({ dataUrl: URL.createObjectURL(file), base64: null, mimeType: file.type, isVideo: true, file });
      setResult(null);
      setError("");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target.result;
      setMedia({ dataUrl, base64: dataUrl.split(",")[1], mimeType: file.type, isVideo: false, file: null });
      setResult(null);
      setError("");
    };
    reader.readAsDataURL(file);
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    handleFile(e.dataTransfer.files[0]);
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

  function clear() {
    setMedia(null);
    setResult(null);
    setError("");
  }

  const style = result ? (VERDICT_STYLE[result.verdict] || VERDICT_STYLE.UNCERTAIN) : null;

  return (
    <div className="flex flex-col gap-4">

      {/* Drop zone */}
      <div
        className={`relative border-2 border-dashed rounded-xl transition-all duration-200 ${
          dragging
            ? "border-violet-500 bg-violet-500/5"
            : media
            ? "border-slate-700 bg-slate-900/30 cursor-default"
            : "border-slate-200 dark:border-slate-700 hover:border-violet-500/60 hover:bg-violet-500/5 bg-slate-50 dark:bg-slate-900/30 cursor-pointer"
        }`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        {media ? (
          <div className="relative">
            {media.isVideo ? (
              <video src={media.dataUrl} className="w-full max-h-72 rounded-xl" controls />
            ) : (
              <img src={media.dataUrl} className="w-full max-h-72 object-contain rounded-xl" alt="Uploaded" />
            )}
            <button
              className="absolute top-2 right-2 w-7 h-7 flex items-center justify-center rounded-lg bg-slate-900/80 text-slate-300 hover:bg-slate-800 text-xs transition-all duration-150 active:scale-90"
              onClick={clear}
              title="Remove"
            >
              ✕
            </button>
          </div>
        ) : (
          <div
            className="flex flex-col items-center gap-2.5 py-12 px-6 text-center"
            onClick={() => inputRef.current.click()}
          >
            <svg className="w-10 h-10 text-slate-400 dark:text-slate-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M4 16l4-4 4 4 4-6 4 6" strokeLinecap="round" strokeLinejoin="round" />
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" stroke="none" />
            </svg>
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
              {dragging ? "Drop it here" : "Drag & drop an image or video"}
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-600">PNG · JPG · WEBP · MP4 · MOV</span>
            <button
              className="mt-1 px-4 py-2 rounded-lg text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
              onClick={(e) => { e.stopPropagation(); inputRef.current.click(); }}
            >
              Browse files
            </button>
          </div>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => handleFile(e.target.files[0])}
      />

      {/* Action buttons */}
      <div className="flex gap-2">
        <button
          className="px-6 py-2.5 rounded-xl text-sm font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-900/20 active:scale-95 transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
          onClick={analyze}
          disabled={!media || loading}
        >
          {loading ? "Analyzing..." : "Check for AI"}
        </button>
        {media && (
          <button
            className="px-4 py-2.5 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
            onClick={() => inputRef.current.click()}
          >
            Change file
          </button>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-4 text-sm">
          {error}
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="spinner" />
            <span className="text-sm text-slate-600 dark:text-slate-300">
              Analyzing{!media?.isVideo ? " + extracting text..." : " video frames..."}
            </span>
          </div>
          <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-violet-600 to-violet-400 rounded-full w-[65%]" />
          </div>
        </div>
      )}

      {/* Result */}
      {result && style && (
        <div className="flex flex-col gap-4">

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

          {/* AI detection card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold border ${style.tag}`}>
                  {VERDICT_LABEL[result.verdict] || result.verdict}
                </span>
                <span className="text-[11px] text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700">
                  {result.estimate === false ? "Backed by evidence" : "Claude estimate"}
                </span>
              </div>
              <div className="flex items-center gap-2.5 flex-1 min-w-[160px]">
                <span className="text-xs text-slate-400 dark:text-slate-500 flex-shrink-0">AI Score</span>
                <div className="flex-1 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full transition-all duration-500 ${style.bar}`} style={{ width: `${Math.round(result.aiScore * 100)}%` }} />
                </div>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 w-9 text-right">
                  {Math.round(result.aiScore * 100)}%
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-xs text-slate-400 dark:text-slate-500 w-20 flex-shrink-0">Confidence</span>
              <div className="flex-1 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-500 ${style.bar}`} style={{ width: `${result.confidence}%` }} />
              </div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 w-9 text-right">{result.confidence}%</span>
            </div>
          </div>

          {/* Text fact-check section */}
          {result.hasText && result.extractedText && (
            <div className="flex flex-col gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2">Text detected in image</p>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed italic">
                  &ldquo;{result.extractedText}&rdquo;
                </p>
              </div>

              {result.textTrustScore != null && (
                <TrustBadge score={result.textTrustScore} />
              )}

              {result.textClaims?.length > 0 && (
                <div className="flex flex-col gap-3">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest">Fact-check results</p>
                  {result.textClaims.map((c, i) => <ClaimCard key={i} claim={c} />)}
                </div>
              )}

              {result.hasText && !result.textClaims?.length && (
                <div className="text-xs text-slate-400 bg-slate-100 dark:bg-slate-800 rounded-xl p-3 text-center">
                  No verifiable factual claims found in the image text.
                </div>
              )}
            </div>
          )}

          {result.hasText === false && (
            <div className="text-xs text-slate-400 bg-slate-100 dark:bg-slate-800 rounded-xl p-3 text-center">
              No text detected in this image.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
