const BASE_URL = import.meta.env.VITE_API_URL;
const CACHE_SCHEMA_VERSION = 3;

const BASE_CLAIM_PROPERTIES = {
  claim: { type: "string" },
  verdict: {
    type: "string",
    enum: ["TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE"],
  },
  confidence: { type: "integer", minimum: 0, maximum: 100 },
  explanation: { type: "string" },
  sources: {
    type: "array",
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

function sanitizeSources(sources) {
  if (!Array.isArray(sources)) {
    return [];
  }

  return sources.filter((source) =>
    source &&
    typeof source === "object" &&
    typeof source.name === "string" &&
    source.name.trim() &&
    typeof source.url === "string" &&
    source.url.startsWith("https://")
  );
}

function hasValidClaims(claims) {
  return Array.isArray(claims) && claims.every((claim) =>
    claim &&
    typeof claim === "object" &&
    typeof claim.claim === "string" &&
    typeof claim.explanation === "string"
  );
}

function normalizeClaim(claim, snippets = []) {
  const sources = sanitizeSources(claim.sources);
  const baseConfidence = Number.isFinite(claim.confidence) ? claim.confidence : 70;
  const adjustedConfidence = sources.length === 0
    ? Math.max(0, baseConfidence - 30)
    : baseConfidence;

  const safeClaim = {
    ...claim,
    verdict: (claim.verdict || "UNVERIFIABLE").toUpperCase(),
    confidence: adjustedConfidence,
    sources,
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

async function readJsonResponse(res) {
  const text = await res.text();

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function getCached(videoId) {
  console.log("[cache] Checking Firestore for videoId:", videoId);
  const res = await fetch(`${BASE_URL}/results?videoId=${videoId}`);
  const data = await readJsonResponse(res);
  if (!res.ok || !data) {
    console.log("[cache] Cache endpoint unavailable, skipping cache");
    return null;
  }
  console.log("[cache] Response:", data);
  if (!data.cached) return null;

  const cachedClaims = data.data?.claims;
  const schemaVersion = data.data?.schemaVersion ?? 1;
  if (schemaVersion !== CACHE_SCHEMA_VERSION || !hasValidClaims(cachedClaims)) {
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
  const data = await readJsonResponse(res);
  if (!res.ok || !data) {
    console.log("[save] Cache save endpoint unavailable, skipping save");
    return;
  }
  console.log("[save] Save response:", data);
}

async function callFactCheckBackend(
  transcript,
  sourceLanguageName = null,
  sourceLanguage = null,
  snippets = []
) {
  console.log("[gpt] Calling backend fact-check endpoint...");
  const res = await fetch(`${BASE_URL}/fact-check`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      transcript,
      sourceLanguageName,
      sourceLanguage,
      snippets,
    }),
  });

  const data = await readJsonResponse(res);
  console.log("[fact-check raw claims]", data?.claims);
  if (!res.ok) {
    throw new Error(data?.error || `Fact-check API error ${res.status}`);
  }

  if (!hasValidClaims(data?.claims)) {
    throw new Error("Fact-check API returned invalid claims.");
  }

  return data.claims;
}

export async function checkImageForAI(base64Image, mimeType = "image/jpeg") {
  const res = await fetch(`${BASE_URL}/image-check`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      base64Image,
      mimeType,
    }),
  });

  const data = await readJsonResponse(res);
  if (!res.ok) {
    throw new Error(data?.error || `Image-check API error ${res.status}`);
  }

  return data;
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

  const claims = await callFactCheckBackend(
    transcript,
    options.sourceLanguageName ?? null,
    options.sourceLanguage ?? null,
    snippets
  );
  const normalizedClaims = claims.map((claim) => normalizeClaim(claim, snippets));
  console.log("[fact-check normalized claims]", normalizedClaims);
  console.log("[factCheck] GPT returned", normalizedClaims.length, "claims");

  if (videoId) {
    await saveResults(videoId, normalizedClaims);
  } else {
    console.log("[factCheck] No videoId — skipping save");
  }

  return { claims: normalizedClaims, fromCache: false };
}
