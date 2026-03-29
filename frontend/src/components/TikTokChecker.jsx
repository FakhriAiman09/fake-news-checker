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

const Icon = ({ d, size = 18, color = "currentColor", fill = "none" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const UploadIcon = () => <Icon d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />;
const KeyIcon    = () => <Icon d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 11-7.778 7.778 5.5 5.5 0 017.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />;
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

const STEPS = ["Upload video", "Extract audio", "Whisper STT", "GPT-4o check"];

function Steps({ active }) {
  return (
    <div className="tt-steps">
      {STEPS.map((s, i) => {
        const done    = i < active;
        const current = i === active;
        return (
          <div key={i} className="tt-step-wrapper">
            <div className="tt-step-col">
              <div className={"tt-step-circle" + (done ? " done" : current ? " current" : "")}>
                {done ? "✓" : i + 1}
              </div>
              <span className={"tt-step-label" + (current ? " active" : "")}>{s}</span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={"tt-step-line" + (i < active ? " done" : "")} />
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
  return (
    <div className="tt-point-card">
      <div className="tt-point-header" onClick={() => setOpen(!open)}>
        <span className="tt-point-bullet">•</span>
        {v.icon}
        <span className="tt-point-text">{point.point}</span>
        <span className={"tt-verdict-badge verdict-" + (point.verdict || "uncertain")}>{v.label}</span>
        <span className="tt-chevron">{open ? "▲" : "▼"}</span>
      </div>
      {open && (
        <div className="tt-point-body">
          {point.quote && (
            <blockquote className="tt-quote">&ldquo;{point.quote}&rdquo;</blockquote>
          )}
          <p className="tt-explanation">{point.explanation}</p>
          {point.sources?.length > 0 && (
            <div className="tt-sources">
              <p className="tt-sources-label">Sources</p>
              {point.sources.map((s, i) => (
                <p key={i} className="tt-source-item">{s}</p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Spinner() {
  return <div className="spinner" />;
}

export default function TikTokChecker() {
  const [openaiKey,        setOpenaiKey]        = useState("");
  const [keyVisible,       setKeyVisible]       = useState(false);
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
    setProgress("Sending audio to Whisper...");
    setProgressPct(65);

    const formData = new FormData();
    formData.append("file", audioBlob, "audio.mp3");
    formData.append("model", "whisper-1");
    formData.append("response_format", "verbose_json");
    formData.append("timestamp_granularities[]", "segment");
    formData.append("timestamp_granularities[]", "word");

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: "Bearer " + openaiKey.trim() },
      body: formData,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || "Whisper API error " + res.status);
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
    setProgress("GPT-4o is reading the full video narrative...");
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
        Authorization: "Bearer " + openaiKey.trim(),
      },
      body: JSON.stringify({
        model: "gpt-4o",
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
      throw new Error(err?.error?.message || "GPT-4o API error " + res.status);
    }

    const data = await res.json();
    setProgressPct(100);
    return JSON.parse(data.choices[0].message.content);
  };

  const handleAnalyze = async () => {
    if (!videoFile) return;
    if (!openaiKey.trim()) { setError("Please enter your OpenAI API key."); return; }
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
    <div className="tt-checker">

      <Steps active={stageIndex} />

      {/* API key */}
      <div className="tt-field">
        <label className="tt-field-label">
          <KeyIcon /> OpenAI API Key
        </label>
        <div className="tt-key-row">
          <input
            type={keyVisible ? "text" : "password"}
            value={openaiKey}
            onChange={e => setOpenaiKey(e.target.value)}
            placeholder="sk-..."
            className="api-input"
          />
          <button className="btn-secondary" onClick={() => setKeyVisible(!keyVisible)}>
            {keyVisible ? "Hide" : "Show"}
          </button>
        </div>
        <p className="tt-field-hint">Used only in your browser. Never stored or sent anywhere else.</p>
      </div>

      {/* Upload */}
      <div
        className={"tt-upload-zone" + (videoFile ? " has-file" : "")}
        onDrop={e => { e.preventDefault(); handleFile(e.dataTransfer.files[0]); }}
        onDragOver={e => e.preventDefault()}
        onClick={() => !videoFile && fileInputRef.current?.click()}
      >
        <input ref={fileInputRef} type="file" accept="video/*" style={{ display: "none" }}
          onChange={e => handleFile(e.target.files[0])} />
        {videoFile ? (
          <div className="tt-file-info">
            <span className="tt-file-icon">🎬</span>
            <div>
              <div className="tt-file-name">{videoFile.name}</div>
              <div className="tt-file-size">{(videoFile.size / 1024 / 1024).toFixed(1)} MB</div>
            </div>
            <button className="btn-secondary" style={{ fontSize: 11 }}
              onClick={e => { e.stopPropagation(); reset(); setTimeout(() => fileInputRef.current?.click(), 0); }}>
              Change
            </button>
          </div>
        ) : (
          <>
            <div className="tt-upload-icon"><UploadIcon /></div>
            <div className="tt-upload-text">Drop TikTok video here or click to upload</div>
            <div className="tt-upload-hint">MP4, MOV, WEBM · audio extracted in-browser via ffmpeg.wasm</div>
          </>
        )}
      </div>

      {videoUrl && (
        <video src={videoUrl} controls className="tt-video-preview" />
      )}

      {videoFile && !busy && stage !== STAGE.DONE && (
        <button className="btn-primary" onClick={handleAnalyze}>
          🚀 Extract Audio &amp; Fact-Check
        </button>
      )}

      {/* Progress */}
      {busy && (
        <div className="loading-card">
          <div className="loading-row">
            <Spinner />
            <span className="loading-label">{progress}</span>
            <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 600 }}>{progressPct}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: progressPct + "%" }} />
          </div>
        </div>
      )}

      {/* Error */}
      {error && <div className="error-card">⚠️ {error}</div>}

      {/* Results */}
      {stage === STAGE.DONE && (
        <div className="tt-results">

          <details className="tt-transcript-details">
            <summary>📄 Transcript · {statements.length} segments · {speechInfo.wpm} wpm</summary>
            <div className="tt-statements-list">
              {statements.map((s, i) => (
                <div key={i} className="tt-statement-row">
                  <span className="tt-statement-ts">{s.start.toFixed(1)}s</span>
                  <span className="tt-statement-text">{s.text}</span>
                </div>
              ))}
            </div>
          </details>

          {(openingQuote || framing) && (
            <div className="tt-intent-box">
              <div className="tt-intent-header">
                <span>💬</span>
                <span className="tt-intent-title">Creator opens with</span>
                {framing && <span className="tt-intent-tag">{framing}</span>}
              </div>
              {openingQuote && (
                <blockquote className="tt-opening-quote">&ldquo;{openingQuote}&rdquo;</blockquote>
              )}
            </div>
          )}

          <div className="tt-argument-card">

            {overallArgument && (
              <div className="tt-narrative">
                <span className="tt-narrative-label">🎬 Full narrative</span>
                <p className="tt-narrative-text">{overallArgument}</p>
              </div>
            )}

            {mainClaim && (
              <div className="tt-main-claim">
                <span className="tt-main-claim-label">Main claim</span>
                <p className="tt-main-claim-text">{mainClaim}</p>
              </div>
            )}

            {supportingPoints.length > 0 && (
              <div className="tt-supporting">
                <div className="tt-supporting-header">
                  <span className="tt-supporting-label">Supporting points</span>
                  <div className="tt-count-row">
                    {counts.true      > 0 && <span className="tt-count true">✓ {counts.true}</span>}
                    {counts.false     > 0 && <span className="tt-count false">✗ {counts.false}</span>}
                    {counts.mixed     > 0 && <span className="tt-count mixed">~ {counts.mixed}</span>}
                    {counts.uncertain > 0 && <span className="tt-count uncertain">? {counts.uncertain}</span>}
                  </div>
                </div>
                {supportingPoints.map((p, i) => <PointCard key={i} point={p} />)}
              </div>
            )}

            {argVerdict && (
              <div className={"tt-verdict-block verdict-bg-" + argVerdict}>
                <div className="tt-verdict-header">
                  <span>{argV.icon}</span>
                  <span className="tt-verdict-label">Overall argument verdict</span>
                  <span className={"tt-verdict-badge verdict-" + argVerdict}>{argV.label}</span>
                </div>
                {argVerdictExp && <p className="tt-verdict-exp">{argVerdictExp}</p>}
              </div>
            )}

          </div>

          <button className="btn-secondary" style={{ width: "100%", padding: 12, marginTop: 6 }} onClick={reset}>
            ↩ Check another video
          </button>
        </div>
      )}
    </div>
  );
}
