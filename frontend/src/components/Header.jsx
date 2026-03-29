export default function Header({ theme, onToggleTheme }) {
  return (
    <header className="header">
      <div className="logo-mark">✓</div>
      <span className="logo-text">Fact<span className="accent">Check</span></span>
      <span className="pill">GPT-4o mini</span>
      <div className="status">
        <div className="status-dot" />
        OpenAI
      </div>
      <button
        className="theme-toggle"
        onClick={onToggleTheme}
        title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      >
        {theme === "dark" ? "☀️" : "🌙"}
      </button>
    </header>
  );
}
