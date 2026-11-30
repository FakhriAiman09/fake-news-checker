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

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:3001";

export async function getTranscript(videoUrl) {
  if (!getVideoId(videoUrl)) {
    throw new Error("Invalid YouTube URL. Paste a link like youtube.com/watch?v=...");
  }

  let res;
  try {
    res = await fetch(`${BASE_URL}/transcript?url=${encodeURIComponent(videoUrl)}`);
  } catch {
    throw new Error(
      "Cannot reach the backend. Make sure the Python server is running: cd backend && python server.py"
    );
  }

  const text = await res.text();

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      "Backend returned an unexpected response. Make sure the Python server is running on port 3001: cd backend && python server.py"
    );
  }

  if (!res.ok) {
    throw new Error(data.error || "Backend error.");
  }

  return data;
}
