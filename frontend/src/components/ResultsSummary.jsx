const FILTERS = ["ALL", "TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE"];

export default function ResultsSummary({ counts, activeFilter, onFilter }) {
  return (
    <div className="results-header">
      <div className="summary-strip">
        <div className="stat-cell">
          <span className="stat-num" style={{ color: "#e8e8f0" }}>{counts.total}</span>
          <span className="stat-lbl">Claims</span>
        </div>
        <div className="stat-cell">
          <span className="stat-num" style={{ color: "#00e5a0" }}>{counts.true}</span>
          <span className="stat-lbl">True</span>
        </div>
        <div className="stat-cell">
          <span className="stat-num" style={{ color: "#ff5555" }}>{counts.false}</span>
          <span className="stat-lbl">False</span>
        </div>
        <div className="stat-cell">
          <span className="stat-num" style={{ color: "#ffd60a" }}>{counts.other}</span>
          <span className="stat-lbl">Misleading / unclear</span>
        </div>
      </div>

      <div className="filter-row">
        {FILTERS.map((f) => (
          <button
            key={f}
            className={`filter-btn ${activeFilter === f ? "filter-btn--active" : ""} filter-btn--${f}`}
            onClick={() => onFilter(f)}
          >
            {f}
          </button>
        ))}
      </div>
    </div>
  );
}