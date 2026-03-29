const API_KEY  = import.meta.env.VITE_OPENAI_KEY;
const BASE_URL = import.meta.env.VITE_API_URL;

const SYSTEM_PROMPT = `You are a professional fact-checker. Given a social media video transcript:
1. Extract every specific, checkable factual claim (skip opinions and feelings)
2. For each claim, assess whether it is TRUE, FALSE, MISLEADING, or UNVERIFIABLE based on your knowledge
3. Return ONLY a valid JSON array — no markdown, no backticks, no extra text
4. The transcript may be in any language. Analyze the claims in the original language, but write the output in English.
5. Keep the JSON keys exactly as specified below, in English.
6. Keep "verdict" exactly one of: "TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE"

Each object must have:
- "claim": the claim exactly as stated
- "verdict": "TRUE" | "FALSE" | "MISLEADING" | "UNVERIFIABLE"
- "confidence": integer 0-100
- "explanation": 1-2 concise sentences explaining your verdict
- "sources": array of 1-3 credible source names you would cite (e.g. "CDC.gov", "Reuters", "NASA.gov")`;

async function getCached(videoId) {
  console.log("[cache] Checking Firestore for videoId:", videoId);
  const res = await fetch(`${BASE_URL}/results?videoId=${videoId}`);
  const data = await res.json();
  console.log("[cache] Response:", data);
  if (data.cached) return data.data.claims;
  return null;
}

async function saveResults(videoId, claims) {
  console.log("[save] Saving to Firestore — videoId:", videoId, "claims:", claims);
  const res = await fetch(`${BASE_URL}/results`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoId, claims }),
  });
  const data = await res.json();
  console.log("[save] Save response:", data);
}

async function callGPT(transcript, sourceLanguageName = null, sourceLanguage = null) {
  console.log("[gpt] Calling GPT-4o mini...");
  if (!API_KEY) throw new Error("No API key found. Check your .env file.");

  const languageContext = sourceLanguageName || sourceLanguage
    ? `Source transcript language: ${sourceLanguageName || "Unknown"}${sourceLanguage ? ` (${sourceLanguage})` : ""}\n\n`
    : "";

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
        { role: "user",   content: `Fact-check this transcript.\n\n${languageContext}${transcript}` },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `OpenAI API error ${res.status}`);
  }

  const data = await res.json();
  let raw = data.choices?.[0]?.message?.content || "";
  console.log("[gpt] Raw response:", raw);
  raw = raw.replace(/```json|```/g, "").trim();

  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\[[\s\S]*\]/);
    if (match) return JSON.parse(match[0]);
    throw new Error("Could not parse response — try a shorter transcript.");
  }
}

export async function checkImageForAI(base64Image, mimeType = "image/jpeg") {
  const res = await fetch(`${BASE_URL}/check-image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: base64Image, mimeType }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Backend error ${res.status}`);
  return data;
}

export async function checkImageForAI(base64Image, mimeType = "image/jpeg") {
  const res = await fetch(`${BASE_URL}/check-image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: base64Image, mimeType }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Backend error ${res.status}`);
  return data;
}

export async function factCheck(transcript, videoId = null, options = {}) {
  console.log("[factCheck] Called with videoId:", videoId);

  if (videoId) {
    const cached = await getCached(videoId);
    if (cached) {
      console.log("[factCheck] Cache hit — skipping GPT");
      return { claims: cached, fromCache: true };
    }
    console.log("[factCheck] No cache — calling GPT");
  } else {
    console.log("[factCheck] No videoId — skipping cache check");
  }

  const claims = await callGPT(
    transcript,
    options.sourceLanguageName ?? null,
    options.sourceLanguage ?? null
  );
  console.log("[factCheck] GPT returned", claims.length, "claims");

  if (videoId) {
    await saveResults(videoId, claims);
  } else {
    console.log("[factCheck] No videoId — skipping save");
  }

  return { claims, fromCache: false };
}
