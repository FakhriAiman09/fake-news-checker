// One place for how verdicts are worded in the UI. The backend keeps the short codes (TRUE, FALSE, ...).
// Wording is deliberately hedged: this is an AI-assisted estimate, not a human fact-check.

export const VERDICT_LABEL = {
  TRUE: "Likely true",
  FALSE: "Likely false",
  MISLEADING: "Misleading",
  UNVERIFIABLE: "Can't verify",
};

export function verdictLabel(verdict) {
  return VERDICT_LABEL[(verdict || "UNVERIFIABLE").toUpperCase()] || VERDICT_LABEL.UNVERIFIABLE;
}

// "Based on 3 sources and 2 fact-checkers" / "No sources found"
export function evidenceLine(claim) {
  const sources = (claim.sources || []).length;
  const checkers = (claim.googleSources || []).length;
  if (!sources && !checkers) return "No sources found";
  const parts = [];
  if (sources) parts.push(`${sources} source${sources === 1 ? "" : "s"}`);
  if (checkers) parts.push(`${checkers} fact-checker${checkers === 1 ? "" : "s"}`);
  return `Based on ${parts.join(" and ")}`;
}

// Stages streamed by /fact-check/stream, in order.
export const STAGES = [
  { id: "extracting", label: "Pulling out the claims", pct: 20 },
  { id: "factchecking", label: "Looking up published fact-checks", pct: 40 },
  { id: "verifying", label: "Checking news from several regions", pct: 65 },
  { id: "scoring", label: "Calculating confidence", pct: 90 },
];

export function stageInfo(id) {
  return STAGES.find((s) => s.id === id) || null;
}
