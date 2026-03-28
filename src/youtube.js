export function getVideoId(url) {
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be")         return u.pathname.slice(1);
    if (u.pathname.startsWith("/shorts/")) return u.pathname.split("/shorts/")[1];
    return u.searchParams.get("v");
  } catch {
    return null;
  }
}

export async function getTranscript(videoUrl) {
  if (!getVideoId(videoUrl)) {
    throw new Error("Invalid YouTube URL. Paste a link like youtube.com/watch?v=...");
  }

  const res = await fetch(
    `http://localhost:3001/transcript?url=${encodeURIComponent(videoUrl)}`
  );

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Backend error.");
  }

  return data.transcript;
}