import { useState, useRef } from "react";
import { checkImageForAI } from "../Api";

const VERDICT_LABEL = {
  LIKELY_AI:   "Likely AI-Generated",
  POSSIBLY_AI: "Possibly AI-Generated",
  LIKELY_REAL: "Likely Real",
  UNCERTAIN:   "Uncertain",
};

const VERDICT_COLOR = {
  LIKELY_AI:   "#ff5555",
  POSSIBLY_AI: "#ffd60a",
  LIKELY_REAL: "#00e5a0",
  UNCERTAIN:   "#888898",
};

export default function ImageCheck() {
  const [image,    setImage]   = useState(null);
  const [dragging, setDragging] = useState(false);
  const [loading,  setLoading] = useState(false);
  const [result,   setResult]  = useState(null);
  const [error,    setError]   = useState("");
  const inputRef = useRef();

  function handleFile(file) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target.result;
      setImage({ dataUrl, base64: dataUrl.split(",")[1], mimeType: file.type });
      setResult(null);
      setError("");
    };
    reader.readAsDataURL(file);
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    handleFile(e.dataTransfer.files[0]);
  }

  async function analyze() {
    if (!image) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = await checkImageForAI(image.base64, image.mimeType);
      setResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function clear() {
    setImage(null);
    setResult(null);
    setError("");
  }

  const color = result ? (VERDICT_COLOR[result.verdict] || "#888898") : null;

  return (
    <div className="image-check">

      {/* Drop zone */}
      <div
        className={`image-drop-zone${image ? " image-drop-zone--filled" : ""}${dragging ? " image-drop-zone--drag" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        {image ? (
          <>
            <img src={image.dataUrl} className="image-preview" alt="Uploaded" />
            <button className="image-clear-btn" onClick={clear} title="Remove image">✕</button>
          </>
        ) : (
          <div className="image-drop-placeholder">
            <svg className="image-upload-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M4 16l4-4 4 4 4-6 4 6" strokeLinecap="round" strokeLinejoin="round"/>
              <rect x="3" y="3" width="18" height="18" rx="3"/>
              <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" stroke="none"/>
            </svg>
            <span className="image-drop-text">
              {dragging ? "Drop it!" : "Drag & drop an image"}
            </span>
            <span className="image-drop-sub">PNG · JPG · WEBP</span>
            <button
              className="btn-secondary image-browse-btn"
              onClick={() => inputRef.current.click()}
            >
              Browse files
            </button>
          </div>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => handleFile(e.target.files[0])}
      />

      {/* Action button */}
      <div className="btn-row">
        <button
          className="btn-primary"
          onClick={analyze}
          disabled={!image || loading}
        >
          {loading ? "Analyzing…" : "🔍 Check for AI"}
        </button>
        {image && (
          <button className="btn-secondary" onClick={() => inputRef.current.click()}>
            Change image
          </button>
        )}
      </div>

      {error && <div className="error-card">{error}</div>}

      {loading && (
        <div className="loading-card">
          <div className="loading-row">
            <div className="spinner" />
            <span className="loading-label">Analyzing image with GPT-4.1…</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: "65%" }} />
          </div>
        </div>
      )}

      {result && (
        <div className="image-result-card">
          <div className="image-result-top">
            <span
              className="verdict-tag"
              style={{
                color,
                background: `${color}18`,
                border: `1px solid ${color}40`,
              }}
            >
              {VERDICT_LABEL[result.verdict] || result.verdict}
            </span>
            <div className="conf-row">
              <span className="conf-label">Confidence</span>
              <div className="conf-bar">
                <div className="conf-inner" style={{ width: `${result.confidence}%`, background: color }} />
              </div>
              <span className="conf-pct">{result.confidence}%</span>
            </div>
          </div>

          <div className="claim-explanation">{result.explanation}</div>

          {result.signals?.length > 0 && (
            <div className="sources-row">
              {result.signals.map((s, i) => (
                <span key={i} className="signal-chip">{s}</span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
