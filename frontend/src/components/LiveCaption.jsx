import { useState, useRef, useEffect } from "react";
import { factCheck } from "../Api";
import ClaimCard from "./ClaimCard";

const SpeechRecognition =
  typeof window !== "undefined" &&
  (window.SpeechRecognition || window.webkitSpeechRecognition);

export default function LiveCaption() {
  const [phase,        setPhase]        = useState("idle");   // idle | listening | checking | results | error
  const [transcript,   setTranscript]   = useState("");
  const [interim,      setInterim]      = useState("");
  const [claims,       setClaims]       = useState(null);
  const [error,        setError]        = useState("");
  const [progLabel,    setProgLabel]    = useState("");
  const recognitionRef = useRef(null);
  const transcriptRef  = useRef("");  // stable ref for the onresult handler
  const scrollRef      = useRef(null);

  // Keep ref in sync so the recognition handler always sees the latest value
  useEffect(() => { transcriptRef.current = transcript; }, [transcript]);

  // Auto-scroll transcript to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcript, interim]);

  async function startListening() {
    if (!SpeechRecognition) return;

    // Extensions run on chrome-extension:// origin, which needs its own mic
    // permission. Calling getUserMedia first triggers the permission prompt and
    // ensures SpeechRecognition doesn't get "not-allowed".
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop()); // release immediately; SR manages its own stream
    } catch (err) {
      setError("Microphone error: " + (err.name === "NotAllowedError" ? "permission denied" : err.message));
      setPhase("error");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous     = true;
    recognition.interimResults = true;
    recognition.lang           = navigator.language || "en-US";

    recognition.onresult = (event) => {
      let finalChunk = "";
      let interimChunk = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) {
          finalChunk += r[0].transcript;
        } else {
          interimChunk += r[0].transcript;
        }
      }

      if (finalChunk) {
        const separator = transcriptRef.current && !transcriptRef.current.endsWith(" ") ? " " : "";
        setTranscript(prev => prev + separator + finalChunk);
      }
      setInterim(interimChunk);
    };

    recognition.onerror = (event) => {
      if (event.error === "aborted") return;
      setError("Microphone error: " + event.error);
      setPhase("error");
      setInterim("");
    };

    recognition.onend = () => {
      // Auto-restart unless we stopped it intentionally (recognitionRef is
      // cleared by stopListening, so this is the reliable check)
      if (recognitionRef.current === recognition) {
        try { recognition.start(); } catch { /* already stopped */ }
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
    setPhase("listening");
    setError("");
  }

  function stopListening() {
    const r = recognitionRef.current;
    recognitionRef.current = null;
    try { r?.stop(); } catch { /* ignore */ }
    setInterim("");
  }

  async function handleFactCheck() {
    const text = (transcript + " " + interim).trim();
    if (!text) return;

    stopListening();
    setTranscript(text);
    setInterim("");
    setPhase("checking");
    setProgLabel("Extracting and verifying claims...");
    setError("");

    try {
      const { claims: result } = await factCheck(text);
      setClaims(result);
      setPhase("results");
    } catch (err) {
      setError(err.message);
      setPhase("error");
    }
  }

  function reset() {
    stopListening();
    setTranscript("");
    setInterim("");
    setClaims(null);
    setError("");
    setProgLabel("");
    setPhase("idle");
  }

  const wordCount = transcript.trim().split(/\s+/).filter(Boolean).length;
  const hasContent = transcript.trim().length > 20;

  /* ── Not supported ────────────────────────────────── */
  if (!SpeechRecognition) {
    return (
      <div className="bg-amber-400/10 border border-amber-400/25 text-amber-400 rounded-xl p-4 text-sm text-center">
        Live captioning requires Chrome or Edge. This browser does not support the Web Speech API.
      </div>
    );
  }

  /* ── Results ──────────────────────────────────────── */
  if (phase === "results" && claims) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
            {claims.length} claim{claims.length !== 1 ? "s" : ""} checked
          </span>
          <button
            onClick={reset}
            className="text-xs text-violet-500 hover:text-violet-400 transition-colors duration-150"
          >
            Start over
          </button>
        </div>

        {/* Transcript summary */}
        <details className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <summary className="px-4 py-2.5 cursor-pointer text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 transition-colors duration-150 select-none">
            Transcript · {wordCount} words
          </summary>
          <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-3 text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-h-32 overflow-y-auto">
            {transcript}
          </div>
        </details>

        <div className="flex flex-col gap-3">
          {claims.map((c, i) => <ClaimCard key={i} claim={c} />)}
        </div>
      </div>
    );
  }

  /* ── Checking ─────────────────────────────────────── */
  if (phase === "checking") {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center gap-3 mb-3">
          <div className="spinner" />
          <span className="text-sm text-slate-600 dark:text-slate-300">{progLabel}</span>
        </div>
        <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full bg-gradient-to-r from-violet-600 to-violet-400 rounded-full animate-pulse w-2/3" />
        </div>
      </div>
    );
  }

  /* ── Idle / Listening ─────────────────────────────── */
  return (
    <div className="flex flex-col gap-3">

      {/* Status bar */}
      <div className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border transition-all duration-300 ${
        phase === "listening"
          ? "bg-rose-500/5 border-rose-500/20"
          : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800"
      }`}>
        {phase === "listening" ? (
          <>
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse flex-shrink-0" />
            <span className="text-sm font-medium text-rose-400">Listening...</span>
            <span className="ml-auto text-xs text-slate-400 dark:text-slate-500">{wordCount} words</span>
          </>
        ) : (
          <>
            <svg className="w-4 h-4 text-slate-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
              <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
            </svg>
            <span className="text-sm text-slate-500 dark:text-slate-400">
              {transcript ? "Paused · " + wordCount + " words" : "Ready to listen"}
            </span>
          </>
        )}
      </div>

      {/* Transcript box */}
      <div
        ref={scrollRef}
        className="min-h-[120px] max-h-48 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-sm leading-relaxed"
      >
        {transcript || interim ? (
          <>
            <span className="text-slate-800 dark:text-slate-200">{transcript}</span>
            {interim && (
              <span className="text-slate-400 dark:text-slate-600 italic"> {interim}</span>
            )}
          </>
        ) : (
          <span className="text-slate-400 dark:text-slate-600 text-xs">
            {phase === "listening"
              ? "Transcribed speech will appear here in real time..."
              : "Press Start to begin. Speak or play audio — text appears instantly."}
          </span>
        )}
      </div>

      {/* How it works hint */}
      {phase === "idle" && !transcript && (
        <p className="text-[11px] text-slate-400 dark:text-slate-600 leading-relaxed text-center px-2">
          Uses your microphone to transcribe spoken audio in real time.
          Works while a video is playing through your speakers.
        </p>
      )}

      {/* Error */}
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-3 text-xs">
          {error}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex gap-2">
        {phase !== "listening" ? (
          <button
            onClick={startListening}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/20 active:scale-95 transition-all duration-150 flex items-center justify-center gap-2"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
              <path d="M19 10v2a7 7 0 01-14 0v-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            {transcript ? "Resume" : "Start"}
          </button>
        ) : (
          <button
            onClick={stopListening}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 active:scale-95 transition-all duration-150"
          >
            Pause
          </button>
        )}

        {hasContent && (
          <button
            onClick={handleFactCheck}
            className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-900/20 active:scale-95 transition-all duration-150"
          >
            Fact-check
          </button>
        )}

        {transcript && (
          <button
            onClick={reset}
            className="px-3 py-2.5 rounded-xl text-sm bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
            title="Clear and reset"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="1 4 1 10 7 10" />
              <path d="M3.51 15a9 9 0 102.13-9.36L1 10" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
