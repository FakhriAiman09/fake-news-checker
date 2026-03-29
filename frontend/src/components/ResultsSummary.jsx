const STATS = [
  { filter: "ALL",          label: "Claims",    color: "#e8e8f0" },
  { filter: "TRUE",         label: "True",      color: "#00e5a0" },
  { filter: "FALSE",        label: "False",     color: "#ff5555" },
  { filter: "MISLEADING",   label: "Misleading",color: "#ffd60a" },
  { filter: "UNVERIFIABLE", label: "Can't tell",color: "#888898" },
];

export default function ResultsSummary({ counts, activeFilter, onFilter }) {
  const values = {
    ALL:          counts.total,
    TRUE:         counts.true,
    FALSE:        counts.false,
    MISLEADING:   counts.other,
    UNVERIFIABLE: counts.total - counts.true - counts.false - counts.other,
  };

  return (
    <div className="results-header">
      <div className="summary-strip">
        {STATS.map(({ filter, label, color }) => (
          <button
            key={filter}
            className={`stat-cell ${activeFilter === filter ? "stat-cell--active" : ""} stat-cell--${filter}`}
            onClick={() => onFilter(filter)}
          >
            <span className="stat-num" style={{ color }}>{values[filter]}</span>
            <span className="stat-lbl">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}