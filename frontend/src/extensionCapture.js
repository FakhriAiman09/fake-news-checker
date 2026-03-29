/**
 * Extension-only helpers for capturing images from the active tab.
 * Requires: "tabs" + "scripting" permissions, "<all_urls>" host_permissions.
 */

/** Capture a PNG screenshot of the visible area of the active tab. */
export async function captureScreenshot() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve({
          dataUrl,
          base64: dataUrl.split(",")[1],
          mimeType: "image/png",
        });
      }
    });
  });
}

/**
 * Inject a visual image-picker into the active tab.
 * Shows a semi-transparent overlay with instructions, highlights images on hover.
 * When the user clicks an image, fetches it as base64 and resolves.
 * Returns null if the user cancels (Esc or click outside).
 */
export async function pickImageFromPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "ISOLATED",
    func: () =>
      new Promise((resolve) => {
        // --- Inject styles ---
        const style = document.createElement("style");
        style.id = "__fc_picker_style";
        style.textContent = `
          .__fc_overlay {
            position: fixed; inset: 0; z-index: 2147483646;
            background: rgba(0,0,0,0.45);
            display: flex; align-items: flex-start; justify-content: center;
            padding-top: 18px;
          }
          .__fc_banner {
            background: #1e1b4b; color: #e0e7ff;
            padding: 9px 18px; border-radius: 10px;
            font: 600 13px/1.4 ui-sans-serif,system-ui,sans-serif;
            border: 1px solid #6d28d9; pointer-events: none;
            box-shadow: 0 4px 24px rgba(0,0,0,0.5);
          }
          .__fc_img_hover {
            outline: 3px solid #7c3aed !important;
            cursor: crosshair !important;
          }
        `;
        document.head.appendChild(style);

        // --- Overlay banner ---
        const overlay = document.createElement("div");
        overlay.className = "__fc_overlay";
        overlay.innerHTML = '<div class="__fc_banner">Click any image to fact-check it &nbsp;·&nbsp; Esc to cancel</div>';
        document.documentElement.appendChild(overlay);

        let hovered = null;

        function onMouseOver(e) {
          const img = e.target.closest("img");
          if (img && img !== hovered) {
            if (hovered) hovered.classList.remove("__fc_img_hover");
            hovered = img;
            img.classList.add("__fc_img_hover");
          }
        }

        function cleanup() {
          style.remove();
          overlay.remove();
          if (hovered) hovered.classList.remove("__fc_img_hover");
          document.removeEventListener("mouseover", onMouseOver, true);
          document.removeEventListener("click", onClick, true);
          document.removeEventListener("keydown", onKey, true);
        }

        async function onClick(e) {
          const img = e.target.closest("img");
          if (!img) return; // ignore non-image clicks (including overlay)
          e.preventDefault();
          e.stopPropagation();
          cleanup();

          try {
            const res = await fetch(img.src);
            const blob = await res.blob();
            const dataUrl = await new Promise((res2, rej2) => {
              const reader = new FileReader();
              reader.onload  = () => res2(reader.result);
              reader.onerror = rej2;
              reader.readAsDataURL(blob);
            });
            resolve(dataUrl);
          } catch {
            // CORS fallback — return the src URL so the caller can display something
            resolve(img.src.startsWith("data:") ? img.src : null);
          }
        }

        function onKey(e) {
          if (e.key === "Escape") { cleanup(); resolve(null); }
        }

        // Clicking the dark backdrop (not an image) also cancels
        overlay.addEventListener("click", (e) => {
          if (e.target === overlay) { cleanup(); resolve(null); }
        });

        document.addEventListener("mouseover", onMouseOver, true);
        document.addEventListener("click", onClick, true);
        document.addEventListener("keydown", onKey, true);
      }),
  });

  const dataUrl = results?.[0]?.result;
  if (!dataUrl) return null;
  return {
    dataUrl,
    base64: dataUrl.split(",")[1],
    mimeType: dataUrl.match(/data:([^;]+)/)?.[1] || "image/jpeg",
  };
}
