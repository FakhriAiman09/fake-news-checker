import { useState } from "react";
import { grabTextFromPage } from "../pageGrabber";
import { factCheck } from "../Api";
import ClaimCard from "./ClaimCard";

const VERDICT_META = {
  TRUE:         { label: "Mostly Accurate",     color: "#00e5a0", cssColor: "var(--green)",  icon: "✓" },
  FALSE:        { label: "Likely False",         color: "#ff5555", cssColor: "var(--v-false)", icon: "✗" },
  MISLEADING:   { label: "Possibly Misleading",  color: "#ffd60a", cssColor: "var(--yellow)", icon: "⚠" },
  UNVERIFIABLE: { label: "Cannot Be Verified",   color: "#888898", cssColor: "var(--gray)",   icon: "?" },
};

function computeSummary(claims) {
  const counts = { TRUE: 0, FALSE: 0, MISLEADING: 0, UNVERIFIABLE: 0 };
  let totalConf = 0;

  claims.forEach((c) => {
    const v = (c.verdict || "UNVERIFIABLE").toUpperCase();
    if (v in counts) counts[v]++;
    totalConf += c.confidence ?? 70;
  });

  const avgConf = Math.round(totalConf / claims.length);

  // Priority: worst-case first
  const priority = ["FALSE", "MISLEADING", "UNVERIFIABLE", "TRUE"];
  const dominant = priority.find((v) => counts[v] > 0) || "UNVERIFIABLE";

  return { counts, avgConf, dominant };
}

function getFindings(counts) {
  const chips = [];
  if (counts.FALSE > 0)
    chips.push({ text: `${counts.FALSE} false claim${counts.FALSE > 1 ? "s" : ""}`, color: "#ff5555", cssColor: "var(--v-false)" });
  if (counts.MISLEADING > 0)
    chips.push({ text: `${counts.MISLEADING} misleading statement${counts.MISLEADING > 1 ? "s" : ""}`, color: "#ffd60a", cssColor: "var(--yellow)" });
  if (counts.UNVERIFIABLE > 0)
    chips.push({ text: `${counts.UNVERIFIABLE} unverifiable`, color: "#888898", cssColor: "var(--gray)" });
  if (counts.TRUE > 0)
    chips.push({ text: `${counts.TRUE} accurate`, color: "#00e5a0", cssColor: "var(--green)" });
  return chips;
}

export default function ExtensionPanel() {
  const [phase, setPhase]       = useState("idle"); // idle | loading | results | error
  const [claims, setClaims]     = useState(null);
  const [error, setError]       = useState("");
  const [loadLabel, setLoadLabel] = useState("");

  async function handleAnalyze() {
    setPhase("loading");
    setError("");
    setClaims(null);

    try {
      setLoadLabel("Extracting page text…");
      const text = await grabTextFromPage();

      setLoadLabel("Analyzing claims…");
      const { claims: result } = await factCheck(text);

      setClaims(result);
      setPhase("results");
    } catch (err) {
      setError(err.message);
      setPhase("error");
    }
  }

  function handleReset() {
    setPhase("idle");
    setClaims(null);
    setError("");
  }

  /* ── Idle ─────────────────────────────────────────── */
  if (phase === "idle") {
    return (
      <div className="ext-panel">
        <div className="ext-idle">
          <div className="ext-idle-icon">🔍</div>
          <p className="ext-idle-title">Fact-check this page</p>
          <p className="ext-idle-sub">
            Extracts visible text and checks for false, misleading, or unverifiable claims.
          </p>
          <button className="ext-analyze-btn" onClick={handleAnalyze}>
            Analyze Page
          </button>
        </div>
      </div>
    );
  }

  /* ── Loading ──────────────────────────────────────── */
  if (phase === "loading") {
    return (
      <div className="ext-panel">
        <div className="ext-loading">
          <div className="spinner" />
          <span className="ext-load-label">{loadLabel}</span>
        </div>
      </div>
    );
  }

  /* ── Error ────────────────────────────────────────── */
  if (phase === "error") {
    return (
      <div className="ext-panel">
        <div className="error-card">{error}</div>
        <button className="ext-reset-btn" onClick={handleReset}>Try Again</button>
      </div>
    );
  }

  /* ── Results ──────────────────────────────────────── */
  const summary  = computeSummary(claims);
  const meta     = VERDICT_META[summary.dominant];
  const findings = getFindings(summary.counts);

  return (
    <div className="ext-panel ext-panel--results">
      {/* Verdict banner */}
      <div
        className="ext-verdict-banner"
        style={{
          borderColor: `${meta.color}40`,
          background:  `${meta.color}10`,
        }}
      >
        <div className="ext-verdict-top">
          <span className="ext-verdict-icon" style={{ color: meta.cssColor }}>
            {meta.icon}
          </span>
          <span className="ext-verdict-label" style={{ color: meta.cssColor }}>
            {meta.label}
          </span>
          <span className="ext-verdict-conf" style={{ color: meta.cssColor }}>
            {summary.avgConf}%
          </span>
        </div>

        {findings.length > 0 && (
          <div className="ext-findings">
            {findings.map((f, i) => (
              <span
                key={i}
                className="ext-finding-chip"
                style={{
                  color:       f.cssColor,
                  borderColor: `${f.color}40`,
                  background:  `${f.color}12`,
                }}
              >
                {f.text}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Claim cards */}
      <div className="claims-list">
        {claims.map((c, i) => (
          <ClaimCard key={i} claim={c} />
        ))}
      </div>

      <button className="ext-reset-btn" onClick={handleReset}>
        ← Analyze Another Page
      </button>
    </div>
  );
}
