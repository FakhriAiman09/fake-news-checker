const API_KEY = import.meta.env.VITE_OPENAI_KEY;
const BASE_URL = import.meta.env.VITE_API_URL;
const CACHE_SCHEMA_VERSION = 2;

const BASE_CLAIM_PROPERTIES = {
  claim: { type: "string" },
  verdict: {
    type: "string",
    enum: ["TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE"],
  },
  confidence: { type: "integer" },
  explanation: { type: "string" },
  sources: {
    type: "array",
    minItems: 1,
    maxItems: 3,
    items: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: { type: "string" },
        url: { type: "string" },
      },
      required: ["name", "url"],
    },
  },
};

const BASE_CLAIM_REQUIRED = ["claim", "verdict", "confidence", "explanation", "sources"];

const FACT_CHECK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    claims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: BASE_CLAIM_PROPERTIES,
        required: BASE_CLAIM_REQUIRED,
      },
    },
  },
  required: ["claims"],
};

const SNIPPET_FACT_CHECK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    claims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          ...BASE_CLAIM_PROPERTIES,
          primarySnippetIndex: { type: "integer" },
          snippetIndexes: {
            type: "array",
            minItems: 1,
            maxItems: 5,
            items: { type: "integer" },
          },
        },
        required: [...BASE_CLAIM_REQUIRED, "primarySnippetIndex", "snippetIndexes"],
      },
    },
  },
  required: ["claims"],
};

const BASE_SYSTEM_PROMPT = `You are a professional fact-checker.
Given a social media video transcript:
1. Extract every specific, checkable factual claim and skip opinions, predictions, instructions, and feelings.
2. Use web search to verify each claim before assigning a verdict.
3. The transcript may be in any language. Analyze claims in the original language, but write explanations in English.
4. Return only schema-valid JSON.
5. Keep "verdict" exactly one of: "TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE".
6. Each source must be a credible web result with a real HTTPS URL.
7. Prefer primary sources and high-quality reporting.
8. Do not put markdown links, bare URLs, citation parentheses, or source names inside "claim" or "explanation".
9. Put all citations only inside the "sources" array.`;

const SNIPPET_SYSTEM_PROMPT = `${BASE_SYSTEM_PROMPT}
For each claim also include:
- "primarySnippetIndex": the single best supporting transcript snippet index
- "snippetIndexes": 1-5 snippet indexes that support the claim

Rules for snippet references:
- Use only indexes that appear in the provided transcript.
- "primarySnippetIndex" must also appear inside "snippetIndexes".
- Do not invent timestamps.
- If a claim cannot be tied to a provided snippet, omit that claim.`;

function buildSnippetTranscript(snippets) {
  return snippets
    .map(({ index, text }) => `[${index}] ${String(text || "").trim()}`)
    .join("\n");
}

function hasGroundedSources(claims) {
  return Array.isArray(claims) && claims.every((claim) =>
    Array.isArray(claim.sources) &&
    claim.sources.length > 0 &&
    claim.sources.every((source) =>
      source &&
      typeof source === "object" &&
      typeof source.name === "string" &&
      typeof source.url === "string" &&
      source.url.startsWith("https://")
    )
  );
}

function normalizeClaim(claim, snippets = []) {
  const safeClaim = {
    ...claim,
    verdict: (claim.verdict || "UNVERIFIABLE").toUpperCase(),
  };

  if (!snippets.length) {
    return safeClaim;
  }

  const validIndexes = Array.isArray(claim.snippetIndexes)
    ? claim.snippetIndexes.filter((value) =>
        Number.isInteger(value) && value >= 0 && value < snippets.length
      )
    : [];

  const primarySnippetIndex = Number.isInteger(claim.primarySnippetIndex)
    && claim.primarySnippetIndex >= 0
    && claim.primarySnippetIndex < snippets.length
    ? claim.primarySnippetIndex
    : validIndexes[0];

  const normalizedIndexes = primarySnippetIndex == null
    ? validIndexes
    : Array.from(new Set([primarySnippetIndex, ...validIndexes]));

  const primarySnippet = primarySnippetIndex == null ? null : snippets[primarySnippetIndex];

  return {
    ...safeClaim,
    primarySnippetIndex: primarySnippetIndex ?? null,
    snippetIndexes: normalizedIndexes,
    primarySnippetText: primarySnippet?.text || null,
    timestampStart: typeof primarySnippet?.start === "number" ? primarySnippet.start : null,
  };
}

function extractRefusal(data) {
  const output = Array.isArray(data.output) ? data.output : [];
  for (const item of output) {
    const content = Array.isArray(item.content) ? item.content : [];
    for (const part of content) {
      if (part.type === "refusal" && part.refusal) {
        return part.refusal;
      }
    }
  }
  return null;
}

function extractOutputText(data) {
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text;
  }

  const output = Array.isArray(data.output) ? data.output : [];
  for (const item of output) {
    const content = Array.isArray(item.content) ? item.content : [];
    for (const part of content) {
      if (typeof part?.text === "string" && part.text.trim()) {
        return part.text;
      }
      if (typeof part?.output_text === "string" && part.output_text.trim()) {
        return part.output_text;
      }
    }
  }

  return "";
}

function explainEmptyResponse(data) {
  if (data?.error?.message) {
    return data.error.message;
  }

  if (data?.status === "incomplete") {
    const reason = data?.incomplete_details?.reason || "unknown";
    return `OpenAI returned an incomplete response (${reason}).`;
  }

  const refusal = extractRefusal(data);
  if (refusal) {
    return refusal;
  }

  const outputTypes = Array.isArray(data?.output)
    ? data.output.map((item) => item?.type).filter(Boolean)
    : [];
  if (outputTypes.length) {
    return `OpenAI returned no final text output. Output items: ${outputTypes.join(", ")}.`;
  }

  return "OpenAI returned an empty response.";
}

function parseStructuredResponse(raw) {
  const trimmed = raw.trim();

  try {
    return JSON.parse(trimmed);
  } catch {}

  const withoutFences = trimmed.replace(/```json|```/gi, "").trim();
  try {
    return JSON.parse(withoutFences);
  } catch {}

  const firstObject = withoutFences.indexOf("{");
  const lastObject = withoutFences.lastIndexOf("}");
  if (firstObject !== -1 && lastObject !== -1 && lastObject > firstObject) {
    const candidate = withoutFences.slice(firstObject, lastObject + 1);
    try {
      return JSON.parse(candidate);
    } catch {}
  }

  throw new Error(
    `Could not parse grounded fact-check response. Raw response starts with: ${withoutFences.slice(0, 400)} ... ends with: ${withoutFences.slice(-200)}`
  );
}

async function getCached(videoId) {
  console.log("[cache] Checking Firestore for videoId:", videoId);
  const res = await fetch(`${BASE_URL}/results?videoId=${videoId}`);
  const data = await res.json();
  console.log("[cache] Response:", data);
  if (!data.cached) return null;

  const cachedClaims = data.data?.claims;
  const schemaVersion = data.data?.schemaVersion ?? 1;
  if (schemaVersion !== CACHE_SCHEMA_VERSION || !hasGroundedSources(cachedClaims)) {
    console.log("[cache] Ignoring stale cache entry");
    return null;
  }

  return cachedClaims;
}

async function saveResults(videoId, claims) {
  console.log("[save] Saving to Firestore — videoId:", videoId, "claims:", claims);
  const res = await fetch(`${BASE_URL}/results`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoId, claims, schemaVersion: CACHE_SCHEMA_VERSION }),
  });
  const data = await res.json();
  console.log("[save] Save response:", data);
}

async function callGPT(
  transcript,
  sourceLanguageName = null,
  sourceLanguage = null,
  snippets = []
) {
  console.log("[gpt] Calling Responses API with web search...");
  if (!API_KEY) throw new Error("No API key found. Check your .env file.");

  const languageContext = sourceLanguageName || sourceLanguage
    ? `Source transcript language: ${sourceLanguageName || "Unknown"}${sourceLanguage ? ` (${sourceLanguage})` : ""}\n\n`
    : "";
  const hasSnippets = Array.isArray(snippets) && snippets.length > 0;
  const userContent = hasSnippets
    ? `Fact-check this transcript. The transcript is split into indexed snippets. Use the snippet indexes in your output.\n\n${languageContext}${buildSnippetTranscript(snippets)}`
    : `Fact-check this transcript.\n\n${languageContext}${transcript}`;

  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: "gpt-4.1",
      max_output_tokens: 5000,
      tools: [{ type: "web_search" }],
      input: [
        { role: "system", content: hasSnippets ? SNIPPET_SYSTEM_PROMPT : BASE_SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
      text: {
        format: {
          type: "json_schema",
          name: hasSnippets ? "snippet_fact_check_result" : "fact_check_result",
          strict: true,
          schema: hasSnippets ? SNIPPET_FACT_CHECK_SCHEMA : FACT_CHECK_SCHEMA,
        },
      },
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `OpenAI API error ${res.status}`);
  }

  const data = await res.json();
  const refusal = extractRefusal(data);
  if (refusal) {
    throw new Error(refusal);
  }

  const raw = extractOutputText(data);
  console.log("[gpt] Response status:", data.status, "incomplete:", data.incomplete_details);
  console.log("[gpt] Raw response:", raw);
  if (!raw.trim()) {
    throw new Error(explainEmptyResponse(data));
  }

  const parsed = parseStructuredResponse(raw);

  if (!Array.isArray(parsed.claims) || !hasGroundedSources(parsed.claims)) {
    throw new Error("OpenAI returned invalid grounded sources.");
  }

  return parsed.claims;
}

const IMAGE_CHECK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    verdict:     { type: "string", enum: ["LIKELY_AI", "POSSIBLY_AI", "LIKELY_REAL", "UNCERTAIN"] },
    confidence:  { type: "integer" },
    explanation: { type: "string" },
    signals:     { type: "array", items: { type: "string" } },
  },
  required: ["verdict", "confidence", "explanation", "signals"],
};

const IMAGE_SYSTEM_PROMPT = `You are an expert at detecting AI-generated images.
Analyze the image and determine whether it was generated by AI or is a real photograph.
Look for telltale signs such as: unnatural textures, lighting inconsistencies, distorted hands/fingers/teeth,
watermarks or artifacts from diffusion models, overly smooth skin, background anomalies, and impossible geometry.
Return a JSON object with:
- verdict: LIKELY_AI, POSSIBLY_AI, LIKELY_REAL, or UNCERTAIN
- confidence: integer 0-100
- explanation: 1-3 sentences explaining your assessment
- signals: array of specific visual signals you observed (up to 5)`;

export async function checkImageForAI(base64Image, mimeType = "image/jpeg") {
  if (!API_KEY) throw new Error("No API key found. Check your .env file.");

  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${API_KEY}`,
    },
    body: JSON.stringify({
      model: "gpt-4.1",
      max_output_tokens: 500,
      input: [
        { role: "system", content: IMAGE_SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "input_image", image_url: `data:${mimeType};base64,${base64Image}` },
            { type: "input_text",  text: "Analyze this image for signs of AI generation." },
          ],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "image_check_result",
          strict: true,
          schema: IMAGE_CHECK_SCHEMA,
        },
      },
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `OpenAI API error ${res.status}`);
  }

  const data = await res.json();
  const raw = extractOutputText(data);
  if (!raw.trim()) throw new Error(explainEmptyResponse(data));
  return parseStructuredResponse(raw);
}

export async function factCheck(transcript, videoId = null, options = {}) {
  console.log("[factCheck] Called with videoId:", videoId);
  const snippets = options.snippets ?? [];

  if (videoId) {
    const cached = await getCached(videoId);
    if (cached) {
      console.log("[factCheck] Cache hit — skipping GPT");
      return {
        claims: cached.map((claim) => normalizeClaim(claim, snippets)),
        fromCache: true,
      };
    }
    console.log("[factCheck] No cache — calling GPT");
  } else {
    console.log("[factCheck] No videoId — skipping cache check");
  }

  const claims = await callGPT(
    transcript,
    options.sourceLanguageName ?? null,
    options.sourceLanguage ?? null,
    snippets
  );
  const normalizedClaims = claims.map((claim) => normalizeClaim(claim, snippets));
  console.log("[factCheck] GPT returned", normalizedClaims.length, "claims");

  if (videoId) {
    await saveResults(videoId, normalizedClaims);
  } else {
    console.log("[factCheck] No videoId — skipping save");
  }

  return { claims: normalizedClaims, fromCache: false };
}
