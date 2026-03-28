const VERDICT_COLOR = {
  TRUE:         "#00e5a0",
  FALSE:        "#ff5555",
  MISLEADING:   "#ffd60a",
  UNVERIFIABLE: "#888898",
};

export default function ClaimCard({ claim }) {
  const verdict    = (claim.verdict || "UNVERIFIABLE").toUpperCase();
  const confidence = claim.confidence ?? 70;
  const color      = VERDICT_COLOR[verdict] || "#888898";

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