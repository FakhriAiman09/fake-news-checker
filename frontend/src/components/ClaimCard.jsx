const VERDICT_COLOR = {
  TRUE:         "#00e5a0",
  FALSE:        "#ff5555",
  MISLEADING:   "#ffd60a",
  UNVERIFIABLE: "#888898",
};

function formatTimestamp(seconds) {
  if (typeof seconds !== "number" || Number.isNaN(seconds) || seconds < 0) {
    return null;
  }

  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
  }

  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

export default function ClaimCard({ claim, videoId = null }) {
  const verdict    = (claim.verdict || "UNVERIFIABLE").toUpperCase();
  const confidence = claim.confidence ?? 70;
  const color      = VERDICT_COLOR[verdict] || "#888898";
  const hasTimestamp = videoId && typeof claim.timestampStart === "number";
  const timestampLabel = hasTimestamp ? formatTimestamp(claim.timestampStart) : null;
  const timestampUrl = hasTimestamp
    ? `https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(claim.timestampStart)}s`
    : null;

  return (
    <div className="claim-card">
      <div className="claim-top">
        <span className={`verdict-tag vt-${verdict}`}>{verdict}</span>
        <span className="claim-text">{claim.claim}</span>
      </div>

      <div className="claim-explanation">{claim.explanation}</div>

      {claim.primarySnippetText && (
        <div className="claim-snippet">From transcript: "{claim.primarySnippetText}"</div>
      )}

      <div className="claim-footer">
        <div className="conf-row">
          <span className="conf-label">Confidence</span>
          <div className="conf-bar">
            <div className="conf-inner" style={{ width: `${confidence}%`, background: color }} />
          </div>
          <span className="conf-pct">{confidence}%</span>
        </div>

        {timestampUrl && timestampLabel && (
          <a
            className="timestamp-link"
            href={timestampUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            At {timestampLabel}
          </a>
        )}

        <div className="sources-row">
          {(claim.sources || []).map((source, i) => {
            if (source && typeof source === "object" && source.url) {
              return (
                <a
                  key={i}
                  className="source-chip"
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {source.name || source.url}
                </a>
              );
            }

            return (
              <span key={i} className="source-chip">
                {typeof source === "string" ? source : "Source"}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
