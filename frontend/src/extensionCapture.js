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
 * Inject a snipping-tool overlay into the active tab.
 * The user drags a rectangle over any area; that region is cropped from a
 * full-page screenshot and returned as base64 PNG.
 * Returns null if the user cancels (Esc or too-small drag).
 */
export async function snipFromPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // Step 1 — inject the drag-to-select overlay and collect the rect
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "ISOLATED",
    func: () =>
      new Promise((resolve) => {
        const style = document.createElement("style");
        style.textContent = `
          .__fc_snip_overlay {
            position: fixed; inset: 0; z-index: 2147483647;
            cursor: crosshair;
            background: rgba(0,0,0,0.35);
            user-select: none;
          }
          .__fc_snip_sel {
            position: fixed;
            border: 2px solid #7c3aed;
            background: rgba(124,58,237,0.12);
            box-shadow: 0 0 0 1px rgba(124,58,237,0.4);
            pointer-events: none;
            display: none;
          }
          .__fc_snip_banner {
            position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
            background: #1e1b4b; color: #e0e7ff;
            padding: 8px 18px; border-radius: 10px;
            font: 600 13px/1.4 ui-sans-serif,system-ui,sans-serif;
            border: 1px solid #6d28d9;
            box-shadow: 0 4px 24px rgba(0,0,0,0.5);
            pointer-events: none;
            white-space: nowrap;
          }
        `;
        document.head.appendChild(style);

        const overlay = document.createElement("div");
        overlay.className = "__fc_snip_overlay";
        const selBox = document.createElement("div");
        selBox.className = "__fc_snip_sel";
        const banner = document.createElement("div");
        banner.className = "__fc_snip_banner";
        banner.textContent = "Drag to select area  ·  Esc to cancel";

        document.documentElement.appendChild(overlay);
        document.documentElement.appendChild(selBox);
        document.documentElement.appendChild(banner);

        let startX = 0, startY = 0, dragging = false;
        const dpr = window.devicePixelRatio || 1;

        function cleanup() {
          style.remove(); overlay.remove(); selBox.remove(); banner.remove();
          document.removeEventListener("keydown", onKey, true);
        }

        overlay.addEventListener("mousedown", (e) => {
          e.preventDefault();
          startX = e.clientX; startY = e.clientY;
          dragging = true;
          selBox.style.display = "block";
          selBox.style.left = startX + "px"; selBox.style.top = startY + "px";
          selBox.style.width = "0"; selBox.style.height = "0";
        });

        overlay.addEventListener("mousemove", (e) => {
          if (!dragging) return;
          const x = Math.min(e.clientX, startX);
          const y = Math.min(e.clientY, startY);
          const w = Math.abs(e.clientX - startX);
          const h = Math.abs(e.clientY - startY);
          selBox.style.left = x + "px"; selBox.style.top = y + "px";
          selBox.style.width = w + "px"; selBox.style.height = h + "px";
        });

        overlay.addEventListener("mouseup", (e) => {
          if (!dragging) return;
          dragging = false;
          const x = Math.min(e.clientX, startX);
          const y = Math.min(e.clientY, startY);
          const w = Math.abs(e.clientX - startX);
          const h = Math.abs(e.clientY - startY);
          cleanup();
          if (w < 5 || h < 5) { resolve(null); return; }
          resolve({ x, y, w, h, dpr });
        });

        function onKey(e) {
          if (e.key === "Escape") { cleanup(); resolve(null); }
        }
        document.addEventListener("keydown", onKey, true);
      }),
  });

  const rect = results?.[0]?.result;
  if (!rect) return null;

  // Step 2 — capture the full visible-tab screenshot
  const [tab2] = await chrome.tabs.query({ active: true, currentWindow: true });
  const fullDataUrl = await new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(tab2.windowId, { format: "png" }, (url) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(url);
    });
  });

  // Step 3 — crop to the selected rect using an off-screen canvas
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = fullDataUrl;
  });

  const canvas = document.createElement("canvas");
  canvas.width  = Math.round(rect.w * rect.dpr);
  canvas.height = Math.round(rect.h * rect.dpr);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(
    img,
    Math.round(rect.x * rect.dpr), Math.round(rect.y * rect.dpr),
    canvas.width, canvas.height,
    0, 0, canvas.width, canvas.height
  );

  const croppedDataUrl = canvas.toDataURL("image/png");
  return {
    dataUrl: croppedDataUrl,
    base64:  croppedDataUrl.split(",")[1],
    mimeType: "image/png",
  };
}
