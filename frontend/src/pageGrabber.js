// Only available when running as a Chrome extension
export const IS_EXTENSION =
  typeof chrome !== "undefined" && !!chrome?.scripting;

export async function grabTextFromPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab found.");

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const CAP = 30000; // ~7k tokens — enough for long articles

      // Helper: clean up an element's innerText
      function clean(el) {
        if (!el) return "";
        // Remove noise elements in-place on a clone
        const clone = el.cloneNode(true);
        clone.querySelectorAll(
          "script,style,noscript,nav,header,footer,aside,iframe," +
          "form,button,[aria-hidden='true'],[role='navigation']," +
          "[role='banner'],[role='contentinfo'],[role='complementary']," +
          ".ad,.ads,.advertisement,.sidebar,.widget,.newsletter,.cookie-banner"
        ).forEach(n => n.remove());
        return clone.innerText.replace(/\n{3,}/g, "\n\n").trim();
      }

      // 1. User-selected text (highest priority)
      const selected = window.getSelection()?.toString().trim();
      if (selected && selected.length > 50) {
        return `[Selected text from: ${document.title} — ${location.href}]\n\n${selected}`.slice(0, CAP);
      }

      const pageHeader = `[Page: ${document.title} — ${location.href}]\n\n`;

      // 2. Collect ALL article/section content blocks (not just the first)
      const contentSelectors = [
        "article",
        '[role="article"]',
        '[itemprop="articleBody"]',
        '[class*="article-body"]',
        '[class*="article-content"]',
        '[class*="article__body"]',
        '[class*="story-body"]',
        '[class*="story-content"]',
        '[class*="post-body"]',
        '[class*="post-content"]',
        '[class*="entry-content"]',
        '[class*="content-body"]',
        '[class*="article-text"]',
        ".prose",
        '[class*="rich-text"]',
      ];

      const blocks = [];
      const seen = new Set();

      for (const sel of contentSelectors) {
        document.querySelectorAll(sel).forEach(el => {
          if (!seen.has(el)) {
            seen.add(el);
            const text = clean(el);
            if (text.length > 200) blocks.push(text);
          }
        });
        if (blocks.length > 0) break; // stop at first selector that yields results
      }

      if (blocks.length > 0) {
        const joined = blocks.join("\n\n---\n\n");
        return (pageHeader + joined).slice(0, CAP);
      }

      // 3. <main> fallback
      const main = document.querySelector("main,[role='main']");
      if (main) {
        const text = clean(main);
        if (text.length > 200) return (pageHeader + text).slice(0, CAP);
      }

      // 4. Full body fallback — strip all chrome, keep paragraphs
      const body = document.body.cloneNode(true);
      body.querySelectorAll(
        "script,style,noscript,nav,header,footer,aside,iframe," +
        "form,button,[aria-hidden='true'],[role='navigation']," +
        "[role='banner'],[role='contentinfo'],[role='complementary']"
      ).forEach(n => n.remove());

      // Prefer paragraph text over raw innerText for noisy pages
      const paragraphs = Array.from(body.querySelectorAll("p,h1,h2,h3,h4,blockquote,li"))
        .map(p => p.innerText.trim())
        .filter(t => t.length > 40)
        .join("\n\n");

      const fallback = paragraphs.length > 500 ? paragraphs : body.innerText.trim();
      if (!fallback) return null;
      return (pageHeader + fallback).slice(0, CAP);
    },
  });

  const text = results?.[0]?.result?.trim();
  if (!text) throw new Error("Could not extract text from this page.");
  return text;
}
