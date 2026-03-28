const API_KEY = import.meta.env.VITE_OPENAI_KEY;

const SYSTEM_PROMPT = `You are a professional fact-checker. Given a social media video transcript:
1. Extract every specific, checkable factual claim (skip opinions and feelings)
2. For each claim, assess whether it is TRUE, FALSE, MISLEADING, or UNVERIFIABLE based on your knowledge
3. Return ONLY a valid JSON array — no markdown, no backticks, no extra text

Each object must have:
- "claim": the claim exactly as stated
- "verdict": "TRUE" | "FALSE" | "MISLEADING" | "UNVERIFIABLE"
- "confidence": integer 0-100
- "explanation": 1-2 concise sentences explaining your verdict
- "sources": array of 1-3 credible source names you would cite (e.g. "CDC.gov", "Reuters", "NASA.gov")`;

export async function factCheck(transcript) {
  if (!API_KEY) throw new Error("No API key found. Check your .env file.");

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.2,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user",   content: `Fact-check this transcript:\n\n${transcript}` },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `OpenAI API error ${res.status}`);
  }

  const data = await res.json();
  let raw = data.choices?.[0]?.message?.content || "";
  raw = raw.replace(/```json|```/g, "").trim();

  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\[[\s\S]*\]/);
    if (match) return JSON.parse(match[0]);
    throw new Error("Could not parse response — try a shorter transcript.");
  }
}