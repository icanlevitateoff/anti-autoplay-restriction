// Background: screenshots a small patch around the spin button, and sets the badge.
// Works as a Firefox MV2 background page and a Chromium MV3 service worker.
if (typeof globalThis.browser === "undefined") globalThis.browser = chrome;
const IS_CHROME = !browser.runtime.getBrowserInfo;
const action = browser.action || browser.browserAction;
const PATCH = 24; // patch is normalised to 24x24 px for comparison

// Chromium allows only 2 captureVisibleTab calls per second, so space them out.
let nextCaptureAt = 0;
async function throttle() {
  if (!IS_CHROME) return;
  const wait = nextCaptureAt - Date.now();
  nextCaptureAt = Math.max(Date.now(), nextCaptureAt) + 520;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

async function toBitmap(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  return createImageBitmap(blob);
}

async function capturePatch(tab, { x, y, size, scrollX, scrollY, vw }) {
  if (!tab || !tab.active) throw new Error("Tab is not visible");
  await throttle();
  const half = size / 2;
  let bmp, sx, sy, sw, sh;
  if (IS_CHROME) {
    // Chromium has no rect/scale options: capture the viewport and crop.
    bmp = await toBitmap(await browser.tabs.captureVisibleTab(tab.windowId, { format: "png" }));
    const k = bmp.width / vw; // device pixels per CSS px
    sx = (x - half) * k; sy = (y - half) * k; sw = sh = size * k;
  } else {
    bmp = await toBitmap(await browser.tabs.captureVisibleTab(tab.windowId, {
      format: "png",
      scale: 1,
      rect: { x: scrollX + x - half, y: scrollY + y - half, width: size, height: size },
    }));
    sx = sy = 0; sw = bmp.width; sh = bmp.height;
  }
  const c = new OffscreenCanvas(PATCH, PATCH);
  const ctx = c.getContext("2d");
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, PATCH, PATCH);
  bmp.close();
  return Array.from(ctx.getImageData(0, 0, PATCH, PATCH).data);
}

browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "capture") {
    capturePatch(sender.tab, msg).then(
      (data) => sendResponse({ ok: true, data }),
      (err) => sendResponse({ ok: false, error: String(err && err.message || err) })
    );
    return true; // async response
  }
  if (msg.type === "badge" && sender.tab) {
    action.setBadgeText({ tabId: sender.tab.id, text: msg.text || "" });
    action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: msg.color || "#7a3cc8" });
  }
});
