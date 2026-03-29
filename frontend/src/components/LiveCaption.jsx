import { useState, useRef, useEffect } from "react";
import { factCheck } from "../Api";
import ClaimCard from "./ClaimCard";
import TrustBadge from "./TrustBadge";

// ---------------------------------------------------------------------------
// These two functions are injected into the active tab via chrome.scripting.
// They MUST be self-contained — no closures over outer-scope variables.
// SpeechRecognition runs on the page's origin so mic permission is already
// granted by the user for that site, bypassing the extension origin issue.
// ---------------------------------------------------------------------------

function injectedStartSR() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    chrome.runtime.sendMessage({ type: "FC_SR_ERROR", error: "not-supported" });
    return;
  }

  // Stop any previous instance
  if (window.__fc_sr) {
    const prev = window.__fc_sr;
    window.__fc_sr = null;
    try { prev.stop(); } catch { /* ignore */ }
  }

  const recognition = new SR();
  recognition.continuous     = true;
  recognition.interimResults = true;
  recognition.lang           = navigator.language || "en-US";

  recognition.onresult = (event) => {
    let finalChunk = "";
    let interimChunk = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) finalChunk   += r[0].transcript;
      else           interimChunk += r[0].transcript;
    }
    chrome.runtime.sendMessage({ type: "FC_SR_RESULT", final: finalChunk, interim: interimChunk });
  };

  recognition.onerror = (event) => {
    if (event.error === "aborted") return;
    chrome.runtime.sendMessage({ type: "FC_SR_ERROR", error: event.error });
  };

  recognition.onend = () => {
    // Auto-restart unless stopListening cleared the ref
    if (window.__fc_sr === recognition) {
      try { recognition.start(); } catch { /* ignore */ }
    }
  };

  window.__fc_sr = recognition;
  recognition.start();
}

function injectedStopSR() {
  if (window.__fc_sr) {
    const sr = window.__fc_sr;
    window.__fc_sr = null;
    try { sr.stop(); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------

export default function LiveCaption() {
  const [phase,     setPhase]     = useState("idle"); // idle | listening | checking | results | error
  const [transcript, setTranscript] = useState("");
  const [interim,   setInterim]   = useState("");
  const [claims,    setClaims]    = useState(null);
  const [pageTrust, setPageTrust] = useState(null);
  const [error,     setError]     = useState("");
  const [progLabel, setProgLabel] = useState("");
  const scrollRef = useRef(null);

  // Listen for messages from the injected SR running in the active tab
  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) return;

    function handler(message) {
      if (message.type === "FC_SR_RESULT") {
        if (message.final) {
          setTranscript(prev => {
            const sep = prev && !prev.endsWith(" ") ? " " : "";
            return prev + sep + message.final;
          });
        }
        setInterim(message.interim || "");
      } else if (message.type === "FC_SR_ERROR") {
        const label = message.error === "not-supported"
          ? "Speech recognition not supported on this page"
          : "Microphone error: " + message.error;
        setError(label);
        setPhase("error");
        setInterim("");
      }
    }

    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, []);

  // Auto-scroll transcript box
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcript, interim]);

  // Stop SR in the tab when the component unmounts
  useEffect(() => {
    return () => { stopListening(); };
  }, []);

  async function injectIntoTab(func) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "ISOLATED",
      func,
    });
  }

  async function startListening() {
    setError("");
    try {
      await injectIntoTab(injectedStartSR);
      setPhase("listening");
    } catch (err) {
      setError("Could not start: " + err.message);
      setPhase("error");
    }
  }

  async function stopListening() {
    try { await injectIntoTab(injectedStopSR); } catch { /* tab may be gone */ }
    setInterim("");
  }

  async function handlePause() {
    await stopListening();
    setPhase("idle");
  }

  async function handleFactCheck() {
    const text = (transcript + " " + interim).trim();
    if (!text) return;

    await stopListening();
    setTranscript(text);
    setInterim("");
    setPhase("checking");
    setProgLabel("Extracting and verifying claims...");
    setError("");

    try {
      const { claims: result, pageTrust: trust } = await factCheck(text);
      setClaims(result);
      setPageTrust(trust ?? null);
      setPhase("results");
    } catch (err) {
      setError(err.message);
      setPhase("error");
    }
  }

  async function reset() {
    await stopListening();
    setTranscript("");
    setInterim("");
    setClaims(null);
    setPageTrust(null);
    setError("");
    setProgLabel("");
    setPhase("idle");
  }

  const wordCount  = transcript.trim().split(/\s+/).filter(Boolean).length;
  const hasContent = transcript.trim().length > 20;

  /* ── Results ──────────────────────────────────────── */
  if (phase === "results" && claims) {
    const counts = {
      total:        claims.length,
      true:         claims.filter(c => (c.verdict||"").toUpperCase() === "TRUE").length,
      false:        claims.filter(c => (c.verdict||"").toUpperCase() === "FALSE").length,
      misleading:   claims.filter(c => (c.verdict||"").toUpperCase() === "MISLEADING").length,
      unverifiable: claims.filter(c => !["TRUE","FALSE","MISLEADING"].includes((c.verdict||"").toUpperCase())).length,
    };
    const COUNT_STYLES = [
      { key: "total", label: "Claims", cls: "text-slate-300" },
      { key: "true",  label: "True",   cls: "text-emerald-400" },
      { key: "false", label: "False",  cls: "text-rose-400" },
      { key: "misleading",   label: "Misleading", cls: "text-amber-400" },
      { key: "unverifiable", label: "Can't tell", cls: "text-slate-400" },
    ];

    return (
      <div className="flex flex-col gap-3">
        {/* Overall trust score */}
        <TrustBadge score={pageTrust} compact />

        {/* Claim counts */}
        <div className="flex gap-1.5 flex-wrap">
          {COUNT_STYLES.map(({ key, label, cls }) => (
            <div key={key} className="flex flex-col items-center px-3 py-2 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-center min-w-[52px]">
              <span className={`text-base font-bold leading-none mb-0.5 ${cls}`}>{counts[key]}</span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">{label}</span>
            </div>
          ))}
        </div>

        {/* Transcript collapsible */}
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

        <button
          onClick={reset}
          className="py-2.5 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
        >
          Start over
        </button>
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

      {/* Hint */}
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
            onClick={handlePause}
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
