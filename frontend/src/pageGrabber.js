// Only available when running as a Chrome extension
export const IS_EXTENSION =
  typeof chrome !== "undefined" && !!chrome?.scripting;

export async function grabTextFromPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab found.");

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      // 1. Highlighted text
      const selected = window.getSelection()?.toString().trim();
      if (selected && selected.length > 50) return selected;

      // 2. <article> tag — most news sites use this
      const article = document.querySelector("article");
      if (article) return article.innerText.trim();

      // 3. <main> tag
      const main = document.querySelector("main");
      if (main) return main.innerText.trim();

      // 4. Common CMS content selectors
      const selectors = [
        '[itemprop="articleBody"]',
        '[class*="article-body"]',
        '[class*="article-content"]',
        '[class*="story-body"]',
        '[class*="post-content"]',
        '[class*="entry-content"]',
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) return el.innerText.trim();
      }

      // 5. Fallback: strip chrome, return body text
      const body = document.body.cloneNode(true);
      body
        .querySelectorAll("script,style,nav,header,footer,aside,iframe")
        .forEach((el) => el.remove());
      return body.innerText.trim();
    },
  });

  const text = results?.[0]?.result?.trim();
  if (!text) throw new Error("Could not extract text from this page.");
  return text.slice(0, 12000); // cap at ~3k tokens for GPT
}
