import { useState, useRef } from "react";
import { createFFmpeg, fetchFile } from "@ffmpeg/ffmpeg";

const STAGE = {
  IDLE:         "idle",
  EXTRACTING:   "extracting",
  TRANSCRIBING: "transcribing",
  CHECKING:     "checking",
  DONE:         "done",
  ERROR:        "error",
};

const OPENAI_KEY = import.meta.env.VITE_OPENAI_KEY;

const Icon = ({ d, size = 18, color = "currentColor", fill = "none" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const UploadIcon = () => <Icon d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />;
const CheckIcon  = () => <Icon d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" fill="#22c55e" color="#22c55e" />;
const CrossIcon  = () => <Icon d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" fill="#ef4444" color="#ef4444" />;
const WarnIcon   = () => <Icon d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" fill="#f59e0b" color="#f59e0b" />;
const GrayIcon   = () => <Icon d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" fill="#9ca3af" color="#9ca3af" />;

const verdictMeta = {
  true:      { label: "True",       icon: <CheckIcon /> },
  false:     { label: "False",      icon: <CrossIcon /> },
  mixed:     { label: "Mixed",      icon: <WarnIcon /> },
  uncertain: { label: "Unverified", icon: <GrayIcon /> },
};

const verdictTagClass = {
  true:      "bg-emerald-500/10 text-emerald-400 border-emerald-500/25",
  false:     "bg-rose-500/10 text-rose-400 border-rose-500/25",
  mixed:     "bg-amber-400/10 text-amber-400 border-amber-400/25",
  uncertain: "bg-slate-500/10 text-slate-400 border-slate-500/25",
};

const verdictBlockClass = {
  true:      "bg-emerald-500/5 border-emerald-500/20",
  false:     "bg-rose-500/5 border-rose-500/20",
  mixed:     "bg-amber-400/5 border-amber-400/20",
  uncertain: "bg-slate-500/5 border-slate-500/20",
};

const SYSTEM_PROMPT = [
  "You are an expert fact-checker and media analyst.",
  "",
  "You will receive a TikTok video transcript as a numbered, timestamped script.",
  "Your job has TWO phases - you MUST complete both in order:",
  "",
  "PHASE 1 - READ THE WHOLE VIDEO AS ONE NARRATIVE:",
  "Read every single line from start to finish before drawing any conclusions.",
  "Answer these questions about the video as a whole:",
  "  - What is the ONE main claim or thesis the creator is arguing?",
  "  - What emotion or frustration are they expressing?",
  "  - What is the arc: how do they open, build their case, and conclude?",
  "  - Are they venting, informing, persuading, or mocking?",
  "",
  "PHASE 2 - EXTRACT SUPPORTING POINTS AND FACT-CHECK EACH ONE:",
  "Identify the specific points/reasons the creator gives to SUPPORT their main claim.",
  "These are the building blocks of their argument - each bullet point they make.",
  "Fact-check each supporting point in the context of the full argument.",
  "A point that is technically true can still be misleading.",
  "A point that sounds alarming may be fair when you understand the full context.",
  "",
  "CRITICAL QUOTING RULE:",
  "All quote fields must be copied VERBATIM word-for-word from the numbered transcript.",
  "Always include the [Xs] timestamp. Never paraphrase or rewrite.",
  "",
  "Return ONLY valid JSON - no markdown, no backticks:",
  "{",
  "  \"opening_quote\": \"Line 1 of the transcript verbatim with [Xs] timestamp\",",
  "  \"framing\": \"1 sentence: tone - alarmist, educational, opinionated, satirical, promotional, etc.\",",
  "  \"overall_argument\": \"2-3 sentences: the creator's full narrative arc from open to conclusion\",",
  "  \"main_claim\": \"The creator's single core thesis in one clear sentence\",",
  "  \"supporting_points\": [",
  "    {",
  "      \"point\": \"One specific reason or piece of evidence the creator gives to support their main claim\",",
  "      \"quote\": \"Exact verbatim line(s) with [Xs] timestamp where the creator makes this point\",",
  "      \"verdict\": \"true|false|mixed|uncertain\",",
  "      \"explanation\": \"Why this verdict in 1-2 sentences, in context of the full argument\",",
  "      \"sources\": [\"Brief source or reasoning note\"]",
  "    }",
  "  ],",
  "  \"argument_verdict\": \"true|false|mixed|uncertain\",",
  "  \"argument_verdict_explanation\": \"1-2 sentences: does the overall argument hold up even if some individual points are true?\"",
  "}",
  "",
  "Rules:",
  "- Read the FULL transcript before writing a single word of output.",
  "- main_claim must be ONE sentence summarising the creator's thesis.",
  "- supporting_points are the bullet-point reasons they give - extract 3-6 of them.",
  "- quote fields must be verbatim with [Xs] timestamp.",
  "- argument_verdict judges the whole argument, not just individual points.",
].join("\n");

const STEPS = ["Upload video", "Extract audio", "Transcribe speech", "Fact-check"];

function Steps({ active }) {
  return (
    <div className="flex items-center mb-6">
      {STEPS.map((s, i) => {
        const done    = i < active;
        const current = i === active;
        return (
          <div key={i} className="flex items-center flex-1 min-w-0">
            <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-300 ${
                done    ? "bg-violet-600 text-white" :
                current ? "bg-violet-500/20 text-violet-400 ring-2 ring-violet-500" :
                          "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500"
              }`}>
                {done ? (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : (i + 1)}
              </div>
              <span className={`text-[10px] font-medium text-center leading-tight max-w-[60px] ${
                current ? "text-violet-400" : done ? "text-slate-500 dark:text-slate-400" : "text-slate-400 dark:text-slate-600"
              }`}>
                {s}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={`flex-1 h-px mx-2 mb-5 transition-all duration-300 ${i < active ? "bg-violet-600" : "bg-slate-200 dark:bg-slate-800"}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function PointCard({ point }) {
  const [open, setOpen] = useState(false);
  const v = verdictMeta[point.verdict] || verdictMeta.uncertain;
  const tagClass = verdictTagClass[point.verdict] || verdictTagClass.uncertain;

  return (
    <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/50 rounded-xl overflow-hidden mb-2">
      <div
        className="flex items-center gap-2.5 px-4 py-3 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 select-none"
        onClick={() => setOpen(!open)}
      >
        <span className="text-slate-400 text-xs flex-shrink-0">•</span>
        <span className="flex-shrink-0">{v.icon}</span>
        <span className="flex-1 text-sm text-slate-700 dark:text-slate-300 leading-snug">{point.point}</span>
        <span className={`text-[11px] px-2 py-0.5 rounded-full border font-semibold flex-shrink-0 ${tagClass}`}>
          {v.label}
        </span>
        <svg
          className={`w-3.5 h-3.5 text-slate-400 flex-shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>
      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-slate-200 dark:border-slate-700/50">
          {point.quote && (
            <blockquote className="border-l-2 border-violet-500/50 pl-3 my-2.5 text-sm text-slate-500 dark:text-slate-400 italic leading-relaxed">
              &ldquo;{point.quote}&rdquo;
            </blockquote>
          )}
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{point.explanation}</p>
          {point.sources?.length > 0 && (
            <div className="mt-3">
              <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5">Sources</p>
              {point.sources.map((s, i) => (
                <p key={i} className="text-xs text-slate-400 dark:text-slate-500">{s}</p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function TikTokChecker() {
  const [stage,            setStage]            = useState(STAGE.IDLE);
  const [videoFile,        setVideoFile]        = useState(null);
  const [videoUrl,         setVideoUrl]         = useState(null);
  const [transcript,       setTranscript]       = useState("");
  const [statements,       setStatements]       = useState([]);
  const [mainClaim,        setMainClaim]        = useState("");
  const [supportingPoints, setSupportingPoints] = useState([]);
  const [overallArgument,  setOverallArgument]  = useState("");
  const [argVerdict,       setArgVerdict]       = useState("");
  const [argVerdictExp,    setArgVerdictExp]    = useState("");
  const [openingQuote,     setOpeningQuote]     = useState("");
  const [framing,          setFraming]          = useState("");
  const [speechInfo,       setSpeechInfo]       = useState({ wpm: 0 });
  const [error,            setError]            = useState("");
  const [progress,         setProgress]         = useState("");
  const [progressPct,      setProgressPct]      = useState(0);
  const fileInputRef = useRef(null);

  const stageIndex = {
    [STAGE.IDLE]:         0,
    [STAGE.EXTRACTING]:   1,
    [STAGE.TRANSCRIBING]: 2,
    [STAGE.CHECKING]:     3,
    [STAGE.DONE]:         4,
    [STAGE.ERROR]:        0,
  }[stage] ?? 0;

  const handleFile = (file) => {
    if (!file?.type.startsWith("video/")) {
      setError("Please upload a video file (mp4, mov, webm).");
      return;
    }
    setVideoFile(file);
    setVideoUrl(URL.createObjectURL(file));
    setStage(STAGE.IDLE);
    setSupportingPoints([]); setMainClaim(""); setOverallArgument("");
    setArgVerdict(""); setArgVerdictExp("");
    setTranscript(""); setStatements([]);
    setOpeningQuote(""); setFraming("");
    setError("");
  };

  const extractAudio = async (file) => {
    setStage(STAGE.EXTRACTING);
    setProgress("Loading ffmpeg.wasm...");
    setProgressPct(5);

    const ffmpeg = createFFmpeg({
      log: false,
      progress: ({ ratio }) => {
        setProgressPct(Math.round(5 + ratio * 55));
        setProgress("Extracting audio... " + Math.round(ratio * 100) + "%");
      },
    });

    await ffmpeg.load();
    setProgress("Writing video to memory...");
    ffmpeg.FS("writeFile", "input.mp4", await fetchFile(file));

    setProgress("Extracting audio track (MP3)...");
    await ffmpeg.run(
      "-i",      "input.mp4",
      "-vn",
      "-acodec", "libmp3lame",
      "-ac",     "1",
      "-ar",     "16000",
      "-ab",     "64k",
      "output.mp3"
    );

    setProgress("Reading extracted audio...");
    const audioData = ffmpeg.FS("readFile", "output.mp3");
    const audioBlob = new Blob([audioData.buffer], { type: "audio/mp3" });
    setProgressPct(60);
    return audioBlob;
  };

  const transcribeWithWhisper = async (audioBlob) => {
    setStage(STAGE.TRANSCRIBING);
    setProgress("Transcribing with faster-whisper...");
    setProgressPct(65);

    const formData = new FormData();
    formData.append("file", audioBlob, "audio.mp3");

    const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3001";
    const res = await fetch(`${apiUrl}/transcribe`, {
      method: "POST",
      body: formData,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || "Transcription error " + res.status);
    }

    const data = await res.json();
    setProgressPct(80);

    const segs = (data.segments || []).map(s => ({
      start: s.start,
      end:   s.end,
      text:  s.text.trim(),
    }));

    const words = data.words || [];
    const totalDuration = words.length > 1
      ? words[words.length - 1].end - words[0].start
      : 1;
    const wpm = Math.round((words.length / totalDuration) * 60);

    const fullText = segs.map(s => s.text).join(" ");
    return { fullText, statements: segs, wpm };
  };

  const runFactCheck = async ({ fullText, statements }) => {
    setStage(STAGE.CHECKING);
    setProgress("GPT-4.1 is reading the full video narrative...");
    setProgressPct(85);

    const fmt = (s) => "[" + s.start.toFixed(1) + "s] " + s.text;
    const script = statements.map((s, i) => (i + 1) + ". " + fmt(s)).join("\n");

    const userMsg = "Read this TikTok video transcript as a complete narrative from start to finish.\n\n"
      + "STEP 1: Read every line before doing anything else. Understand the full arc of what the creator is saying.\n"
      + "STEP 2: Only after reading everything, identify their argument and fact-check the claims they use to support it.\n\n"
      + "Each line is a Whisper segment (grammatically complete sentence) with its real timestamp.\n\n"
      + script;

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + OPENAI_KEY,
      },
      body: JSON.stringify({
        model: "gpt-4.1",
        max_tokens: 2000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user",   content: userMsg },
        ],
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || "GPT-4.1 API error " + res.status);
    }

    const data = await res.json();
    setProgressPct(100);
    return JSON.parse(data.choices[0].message.content);
  };

  const handleAnalyze = async () => {
    if (!videoFile) return;
    if (!OPENAI_KEY) { setError("OpenAI API key not configured. Add VITE_OPENAI_KEY to your .env file."); return; }
    setError(""); setProgressPct(0);

    try {
      const audioBlob = await extractAudio(videoFile);
      const { fullText, statements: segs, wpm } = await transcribeWithWhisper(audioBlob);
      setSpeechInfo({ wpm });
      setTranscript(fullText);
      setStatements(segs);
      const result = await runFactCheck({ fullText, statements: segs });
      setOpeningQuote(result.opening_quote || "");
      setFraming(result.framing || "");
      setOverallArgument(result.overall_argument || "");
      setMainClaim(result.main_claim || "");
      setSupportingPoints(result.supporting_points || []);
      setArgVerdict(result.argument_verdict || "");
      setArgVerdictExp(result.argument_verdict_explanation || "");
      setStage(STAGE.DONE);
      setProgress("");
    } catch (err) {
      setError(err.message);
      setStage(STAGE.ERROR);
    }
  };

  const reset = () => {
    setStage(STAGE.IDLE);
    setOpeningQuote(""); setFraming(""); setOverallArgument("");
    setMainClaim(""); setSupportingPoints([]); setArgVerdict(""); setArgVerdictExp("");
    setVideoFile(null); setVideoUrl(null); setError(""); setProgress(""); setProgressPct(0);
    setStatements([]); setSpeechInfo({ wpm: 0 }); setTranscript("");
  };

  const counts = {
    true:      supportingPoints.filter(p => p.verdict === "true").length,
    false:     supportingPoints.filter(p => p.verdict === "false").length,
    mixed:     supportingPoints.filter(p => p.verdict === "mixed").length,
    uncertain: supportingPoints.filter(p => p.verdict === "uncertain").length,
  };
  const argV = verdictMeta[argVerdict] || verdictMeta.uncertain;
  const busy = [STAGE.EXTRACTING, STAGE.TRANSCRIBING, STAGE.CHECKING].includes(stage);

  return (
    <div className="flex flex-col gap-4">

      <Steps active={stageIndex} />

      {/* Upload zone */}
      <div
        className={`border-2 border-dashed rounded-xl transition-all duration-200 ${
          videoFile
            ? "border-slate-200 dark:border-slate-700 bg-transparent cursor-default"
            : "border-slate-200 dark:border-slate-700 hover:border-violet-500/60 hover:bg-violet-500/5 bg-slate-50 dark:bg-slate-900/30 cursor-pointer"
        }`}
        onDrop={e => { e.preventDefault(); handleFile(e.dataTransfer.files[0]); }}
        onDragOver={e => e.preventDefault()}
        onClick={() => !videoFile && fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={e => handleFile(e.target.files[0])}
        />
        {videoFile ? (
          <div className="flex items-center gap-3 px-4 py-3.5">
            <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center flex-shrink-0">
              <svg className="w-5 h-5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="23 7 16 12 23 17 23 7" />
                <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
              </svg>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">{videoFile.name}</div>
              <div className="text-xs text-slate-400 dark:text-slate-500">{(videoFile.size / 1024 / 1024).toFixed(1)} MB</div>
            </div>
            <button
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
              onClick={e => { e.stopPropagation(); reset(); setTimeout(() => fileInputRef.current?.click(), 0); }}
            >
              Change
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2.5 py-10 px-6 text-center">
            <div className="text-slate-400 dark:text-slate-600">
              <UploadIcon />
            </div>
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Drop TikTok video here or click to upload
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-600">
              MP4, MOV, WEBM · audio extracted in-browser via ffmpeg.wasm
            </span>
          </div>
        )}
      </div>

      {videoUrl && (
        <video src={videoUrl} controls className="w-full rounded-xl max-h-64 bg-black" />
      )}

      {videoFile && !busy && stage !== STAGE.DONE && (
        <button
          className="px-6 py-2.5 rounded-xl text-sm font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-900/20 active:scale-95 transition-all duration-150 w-full"
          onClick={handleAnalyze}
        >
          Extract Audio &amp; Fact-Check
        </button>
      )}

      {/* Progress */}
      {busy && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="spinner" />
            <span className="text-sm text-slate-600 dark:text-slate-300 flex-1">{progress}</span>
            <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">{progressPct}%</span>
          </div>
          <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-violet-600 to-violet-400 rounded-full transition-all duration-500" style={{ width: progressPct + "%" }} />
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-xl p-4 text-sm">
          {error}
        </div>
      )}

      {/* Results */}
      {stage === STAGE.DONE && (
        <div className="flex flex-col gap-4">

          {/* Transcript collapsible */}
          <details className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <summary className="flex items-center gap-2 px-4 py-3 cursor-pointer text-sm text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors duration-150 select-none">
              <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              Transcript · {statements.length} segments · {speechInfo.wpm} wpm
            </summary>
            <div className="border-t border-slate-100 dark:border-slate-800 max-h-48 overflow-y-auto px-4 py-3 space-y-1.5">
              {statements.map((s, i) => (
                <div key={i} className="flex gap-3 text-xs">
                  <span className="text-violet-400/70 font-mono flex-shrink-0 w-12">{s.start.toFixed(1)}s</span>
                  <span className="text-slate-500 dark:text-slate-400">{s.text}</span>
                </div>
              ))}
            </div>
          </details>

          {/* Intent / opening quote */}
          {(openingQuote || framing) && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-center gap-2 mb-2">
                <svg className="w-4 h-4 text-violet-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
                </svg>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">Creator opens with</span>
                {framing && (
                  <span className="ml-auto text-[11px] px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20 font-medium">
                    {framing}
                  </span>
                )}
              </div>
              {openingQuote && (
                <blockquote className="border-l-2 border-violet-500/40 pl-3 text-sm text-slate-600 dark:text-slate-400 italic leading-relaxed">
                  &ldquo;{openingQuote}&rdquo;
                </blockquote>
              )}
            </div>
          )}

          {/* Argument card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">

            {overallArgument && (
              <div>
                <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-1.5">
                  Full narrative
                </span>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{overallArgument}</p>
              </div>
            )}

            {mainClaim && (
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg px-3.5 py-3">
                <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-1">
                  Main claim
                </span>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200 leading-snug">{mainClaim}</p>
              </div>
            )}

            {supportingPoints.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                    Supporting points
                  </span>
                  <div className="flex gap-1.5 flex-wrap">
                    {counts.true      > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/25">{counts.true} true</span>}
                    {counts.false     > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/25">{counts.false} false</span>}
                    {counts.mixed     > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-400/10 text-amber-400 border border-amber-400/25">{counts.mixed} mixed</span>}
                    {counts.uncertain > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-500/10 text-slate-400 border border-slate-500/25">{counts.uncertain} uncertain</span>}
                  </div>
                </div>
                {supportingPoints.map((p, i) => <PointCard key={i} point={p} />)}
              </div>
            )}

            {argVerdict && (
              <div className={`border rounded-xl p-4 ${verdictBlockClass[argVerdict] || verdictBlockClass.uncertain}`}>
                <div className="flex items-center gap-2.5 mb-1.5">
                  <span className="flex-shrink-0">{argV.icon}</span>
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Overall argument verdict</span>
                  <span className={`ml-auto text-[11px] px-2.5 py-0.5 rounded-full border font-semibold ${verdictTagClass[argVerdict] || verdictTagClass.uncertain}`}>
                    {argV.label}
                  </span>
                </div>
                {argVerdictExp && (
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{argVerdictExp}</p>
                )}
              </div>
            )}
          </div>

          <button
            className="w-full py-2.5 rounded-xl text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all duration-150"
            onClick={reset}
          >
            Check another video
          </button>
        </div>
      )}
    </div>
  );
}
