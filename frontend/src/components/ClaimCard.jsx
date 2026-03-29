// CSS variable refs — light mode overrides in App.css handle darkening
const VERDICT_CSS_COLOR = {
  TRUE:         "var(--green)",
  FALSE:        "var(--v-false)",
  MISLEADING:   "var(--yellow)",
  UNVERIFIABLE: "var(--gray)",
};

export default function ClaimCard({ claim }) {
  const verdict    = (claim.verdict || "UNVERIFIABLE").toUpperCase();
  const confidence = claim.confidence ?? 70;
  const color      = VERDICT_CSS_COLOR[verdict] || "var(--gray)";

  return (
    <div className="claim-card">
      <div className="claim-top">
        <span className={`verdict-tag vt-${verdict}`}>{verdict}</span>
        <span className="claim-text">{claim.claim}</span>
      </div>

      <div className="claim-explanation">{claim.explanation}</div>

      <div className="claim-footer">
        <div className="conf-row">
          <span className="conf-label">Confidence</span>
          <div className="conf-bar">
            <div className="conf-inner" style={{ width: `${confidence}%`, background: color }} />
          </div>
          <span className="conf-pct">{confidence}%</span>
        </div>

        <div className="sources-row">
          {(claim.sources || []).map((s, i) => (
            <span key={i} className="source-chip">{s}</span>
          ))}
        </div>
      </div>
    </div>
  );
}