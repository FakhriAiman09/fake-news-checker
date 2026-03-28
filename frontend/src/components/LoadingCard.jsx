export default function LoadingCard({ progress, label }) {
  return (
    <div className="loading-card">
      <div className="loading-row">
        <div className="spinner" />
        <span className="loading-label">{label}</span>
      </div>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${progress}%` }} />
      </div>
      <p style={{ marginTop: 14, fontSize: 15, color: 'var(--muted)' }}>
        Please wait — this usually takes less than 10 seconds.
      </p>
    </div>
  );
}