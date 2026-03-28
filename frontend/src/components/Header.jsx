export default function Header() {
  return (
    <header className="header">
      <div className="logo-mark">✓</div>
      <span className="logo-text">Fact<span className="accent">Check</span></span>
      <span className="pill">GPT-4o mini</span>
      <div className="status">
        <div className="status-dot" />
        OpenAI
      </div>
    </header>
  );
}