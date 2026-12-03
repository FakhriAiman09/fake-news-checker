const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:3001";
const CACHE_SCHEMA_VERSION = 4; // v4 = multi-stage pipeline (Google Fact Check + multinational sources)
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
  // The backend pipeline already scores confidence (fact-checkers, source regions); only penalise old results.
  const adjustedConfidence = claim.breakdown || sources.length > 0
    ? baseConfidence
    : Math.max(0, baseConfidence - 30);

  // Preserve googleSources as-is (already validated server-side)
  const googleSources = Array.isArray(claim.googleSources) ? claim.googleSources : [];

  // Trust score: use server value if present, otherwise derive from confidence
  const trustScore = Number.isFinite(claim.trustScore)
    ? claim.trustScore
    : adjustedConfidence;

  const safeClaim = {
    ...claim,
    verdict: (claim.verdict || "UNVERIFIABLE").toUpperCase(),
    confidence: adjustedConfidence,
    trustScore,
    sources,
    googleSources,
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

function parseSseBlock(block) {
  let event = "message";
  const data = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
  }
  if (!data.length) return null; // keep-alive comment
  try {
    return { event, data: JSON.parse(data.join("\n")) };
  } catch {
    return null;
  }
}

// Streams progress from /fact-check/stream. Returns null when streaming isn't available so the caller can fall back.
async function streamFactCheck(body, onProgress) {
  let res;
  try {
    res = await fetch(`${BASE_URL}/fact-check/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(body),
    });
  } catch {
    return null;
  }
  if (res.status === 404 || res.status === 405 || !res.body) return null;
  if (!res.ok) {
    const data = await readJsonResponse(res);
    throw new Error(data?.error || `Fact-check API error ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let cut;
    while ((cut = buffer.indexOf("\n\n")) !== -1) {
      const message = parseSseBlock(buffer.slice(0, cut));
      buffer = buffer.slice(cut + 2);
      if (!message) continue;
      if (message.event === "progress") onProgress?.(message.data.stage, message.data);
      else if (message.event === "result") return message.data;
      else if (message.event === "error") throw new Error(message.data?.error || "Fact-check failed.");
    }
  }
  throw new Error("The connection to the backend closed before the check finished.");
}

async function callFactCheckBackend(
  transcript,
  sourceLanguageName = null,
  sourceLanguage = null,
  snippets = [],
  onProgress = null
) {
  const body = { transcript, sourceLanguageName, sourceLanguage, snippets };

  let data = onProgress ? await streamFactCheck(body, onProgress) : null;
  if (!data) {
    const res = await fetch(`${BASE_URL}/fact-check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    data = await readJsonResponse(res);
    if (!res.ok) {
      throw new Error(data?.error || `Fact-check API error ${res.status}`);
    }
  }

  if (!hasValidClaims(data?.claims)) {
    throw new Error("Fact-check API returned invalid claims.");
  }

  return { claims: data.claims, pageTrust: data.pageTrust ?? null, pipelineVersion: data.pipelineVersion ?? null };
}

// "This is wrong" reports. Stored by the backend so they can grow the benchmark set.
export async function sendFeedback(report) {
  const res = await fetch(`${BASE_URL}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(report),
  });
  const data = await readJsonResponse(res);
  if (!res.ok) throw new Error(data?.error || `Feedback API error ${res.status}`);
  return data;
}

// Samples a few frames in the browser so Claude can judge a video without any extra service.
async function sampleFrames(file, count = 6) {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.src = url;
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("This video format can't be read in the browser."));
    });
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const scale = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    const frames = [];
    for (let i = 0; i < count; i++) {
      video.currentTime = (duration * (i + 0.5)) / count;
      await new Promise((resolve) => { video.onseeked = resolve; });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL("image/jpeg", 0.8).split(",")[1]);
    }
    return frames;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function checkVideoForAI(videoFile) {
  const frames = await sampleFrames(videoFile);
  const res = await fetch(`${BASE_URL}/video-ai-check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ frames, mimeType: "image/jpeg" }),
  });
  const data = await readJsonResponse(res);
  if (!res.ok) throw new Error(data?.error || `Video-check API error ${res.status}`);
  return data;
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
      console.log("[factCheck] Cache hit — skipping Claude");
      return {
        claims: cached.map((claim) => normalizeClaim(claim, snippets)),
        fromCache: true,
      };
    }
    console.log("[factCheck] No cache — calling Claude");
  } else {
    console.log("[factCheck] No videoId — skipping cache check");
  }

  const { claims, pageTrust } = await callFactCheckBackend(
    transcript,
    options.sourceLanguageName ?? null,
    options.sourceLanguage ?? null,
    snippets,
    options.onProgress ?? null
  );
  const normalizedClaims = claims.map((claim) => normalizeClaim(claim, snippets));
  console.log("[fact-check normalized claims]", normalizedClaims);
  console.log("[factCheck] Claude returned", normalizedClaims.length, "claims, pageTrust:", pageTrust);

  if (videoId) {
    await saveResults(videoId, normalizedClaims);
  } else {
    console.log("[factCheck] No videoId — skipping save");
  }

  return { claims: normalizedClaims, fromCache: false, pageTrust };
}
