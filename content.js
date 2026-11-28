(() => {
  if (typeof globalThis.browser === "undefined") globalThis.browser = chrome;
  if (window.__slotAutoSpinLoaded) return;
  window.__slotAutoSpinLoaded = true;

  const IS_TOP = window === window.top;
  const TAG = "__slotAutoSpin";

  // ---------------------------------------------------------------- all frames
  // Deliver a press down through nested iframes to whatever sits at (x, y).
  function pressAt(x, y, mode) {
    const el = document.elementFromPoint(x, y);
    if (!el) return;
    if (el.tagName === "IFRAME" || el.tagName === "FRAME") {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const lx = x - r.left - el.clientLeft - parseFloat(cs.paddingLeft || 0);
      const ly = y - r.top - el.clientTop - parseFloat(cs.paddingTop || 0);
      el.contentWindow.postMessage({ [TAG]: "press", x: lx, y: ly, mode }, "*");
      return;
    }
    if (mode === "space") pressSpace(el);
    else pressClick(el, x, y);
  }

  function ptr(type, el, x, y, buttons) {
    const init = {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: x, clientY: y, screenX: x, screenY: y,
      button: 0, buttons, pointerId: 1, pointerType: "mouse", isPrimary: true,
    };
    const Ctor = type.startsWith("pointer") ? PointerEvent : MouseEvent;
    el.dispatchEvent(new Ctor(type, init));
  }

  function pressClick(el, x, y) {
    ptr("pointerover", el, x, y, 0);
    ptr("pointerenter", el, x, y, 0);
    ptr("mouseover", el, x, y, 0);
    ptr("pointermove", el, x, y, 0);
    ptr("mousemove", el, x, y, 0);
    ptr("pointerdown", el, x, y, 1);
    ptr("mousedown", el, x, y, 1);
    ptr("pointerup", el, x, y, 0);
    ptr("mouseup", el, x, y, 0);
    ptr("click", el, x, y, 0);
    // Move the fake pointer off the button so its hover look doesn't stick
    // (otherwise it never matches the idle reference image again).
    setTimeout(() => {
      const r = el.getBoundingClientRect();
      const ox = r.left + 1, oy = r.top + 1;
      ptr("pointermove", el, ox, oy, 0);
      ptr("mousemove", el, ox, oy, 0);
      ptr("pointerout", el, ox, oy, 0);
      ptr("pointerleave", el, ox, oy, 0);
      ptr("mouseout", el, ox, oy, 0);
    }, 60);
  }

  function pressSpace(el) {
    const targets = [el, document.activeElement, document, window].filter(Boolean);
    const init = { key: " ", code: "Space", keyCode: 32, which: 32, bubbles: true, cancelable: true };
    for (const type of ["keydown", "keypress", "keyup"]) {
      for (const t of new Set(targets)) t.dispatchEvent(new KeyboardEvent(type, init));
    }
  }

  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    if (d[TAG] === "press") pressAt(d.x, d.y, d.mode);
  });

  // A real click or Esc anywhere (any frame) stops a running session.
  const stopSignal = (reason) => window.top.postMessage({ [TAG]: "userstop", reason }, "*");
  window.addEventListener("keydown", (e) => {
    if (e.isTrusted && e.key === "Escape") stopSignal("Stopped (Esc).");
  }, true);
  window.addEventListener("pointerdown", (e) => {
    if (e.isTrusted) stopSignal("Stopped — you clicked the page.");
  }, true);

  if (!IS_TOP) return;

  // ---------------------------------------------------------------- top frame
  const LIMITS = [25, 50, 100];
  const PATCH_CSS = 36; // css px around the spin point that we compare

  const S = {
    running: false,
    limit: 50,
    mode: "click",
    threshold: 0.08,
    point: null,       // {x, y} in top-frame viewport coords
    ref: null,         // reference patch (idle spin button)
    viewport: null,
    done: 0,
    lastDiff: null,
    message: "Pick the spin button to begin.",
    calibrating: false,
  };

  browser.storage.local.get(["limit", "mode", "threshold"]).then((v) => {
    if (LIMITS.includes(v.limit)) S.limit = v.limit;
    if (v.mode === "space" || v.mode === "click") S.mode = v.mode;
    if (typeof v.threshold === "number") S.threshold = v.threshold;
  });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jitter = (a, b) => a + Math.random() * (b - a);

  function badge() {
    const text = S.running ? String(S.limit - S.done) : "";
    browser.runtime.sendMessage({ type: "badge", text }).catch(() => {});
  }

  async function capture() {
    const r = await browser.runtime.sendMessage({
      type: "capture",
      x: S.point.x, y: S.point.y, size: PATCH_CSS,
      scrollX: window.scrollX, scrollY: window.scrollY, vw: window.innerWidth,
    });
    if (!r || !r.ok) throw new Error((r && r.error) || "capture failed");
    return r.data;
  }

  function diff(a, b) {
    let sum = 0, n = 0;
    for (let i = 0; i < a.length; i += 4) {
      sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      n += 3;
    }
    return sum / n / 255;
  }

  async function isReady() {
    const p = await capture();
    S.lastDiff = diff(p, S.ref);
    return S.lastDiff < S.threshold;
  }

  async function waitReady(timeout) {
    const end = Date.now() + timeout;
    let streak = 0;
    while (S.running && Date.now() < end) {
      if (document.hidden) throw new Error("Tab hidden");
      streak = (await isReady()) ? streak + 1 : 0;
      if (streak >= 2) return true;
      await sleep(250);
    }
    return false;
  }

  async function waitBusy(timeout) {
    const end = Date.now() + timeout;
    while (S.running && Date.now() < end) {
      if (document.hidden) throw new Error("Tab hidden");
      if (!(await isReady())) return true;
      await sleep(120);
    }
    return false;
  }

  function stop(msg) {
    const wasRunning = S.running;
    S.running = false;
    if (msg) S.message = msg;
    else if (wasRunning) S.message = `Stopped after ${S.done} spin${S.done === 1 ? "" : "s"}.`;
    badge();
  }

  async function run() {
    if (S.running) return;
    if (!S.point || !S.ref) { S.message = "Pick the spin button first."; return; }
    S.running = true;
    S.done = 0;
    S.message = "Running…";
    badge();
    let misses = 0;
    try {
      if (!(await waitReady(15000))) {
        return stop(S.running ? "Spin button doesn't look idle. Re-pick it while the game is idle." : null);
      }
      while (S.running && S.done < S.limit) {
        await sleep(jitter(250, 550));
        if (!S.running) break;
        pressAt(S.point.x, S.point.y, S.mode);
        const started = await waitBusy(4000);
        if (!S.running) break;
        if (!started) {
          if (++misses >= 3) return stop("Presses aren't starting spins. Try the other trigger mode or re-pick.");
          continue;
        }
        misses = 0;
        S.done++;
        S.message = `Spin ${S.done} / ${S.limit}`;
        badge();
        if (S.done >= S.limit) break;
        if (!(await waitReady(180000))) {
          return stop(S.running ? `Paused at ${S.done}: game didn't return to idle (bonus, popup or error?).` : null);
        }
      }
      if (S.running) stop(`Done — limit of ${S.limit} spins reached.`);
    } catch (e) {
      stop(e.message === "Tab hidden" ? `Stopped at ${S.done}: tab was hidden.` : `Stopped: ${e.message}`);
    }
  }

  function calibrate() {
    if (S.running || S.calibrating) return;
    S.calibrating = true;
    const overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,0);";
    const banner = document.createElement("div");
    banner.textContent = "Slot AutoSpin: click the SPIN button (game must be idle). Esc to cancel.";
    banner.style.cssText =
      "position:fixed;left:50%;top:8px;transform:translateX(-50%);padding:8px 14px;" +
      "background:#2a1446;color:#fff;font:600 13px system-ui,sans-serif;border-radius:8px;" +
      "box-shadow:0 4px 16px rgba(0,0,0,.4);pointer-events:none;";
    overlay.appendChild(banner);

    const cleanup = () => {
      overlay.remove();
      window.removeEventListener("keydown", onKey, true);
      S.calibrating = false;
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); cleanup(); S.message = "Pick cancelled."; }
    };
    overlay.addEventListener("pointerdown", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      S.point = { x: e.clientX, y: e.clientY };
      banner.style.visibility = "hidden";
      await sleep(120); // let the banner disappear before the screenshot
      try {
        // Overlay is still up, so the game never sees hover: reference = true idle look.
        S.ref = await capture();
        S.viewport = { w: innerWidth, h: innerHeight };
        S.message = "Spin button set. Choose a limit and press Start.";
      } catch (err) {
        S.point = S.ref = null;
        S.message = "Couldn't capture the button: " + err.message;
      }
      cleanup();
    }, true);
    window.addEventListener("keydown", onKey, true);
    document.documentElement.appendChild(overlay);
  }

  window.addEventListener("resize", () => {
    if (!S.viewport) return;
    if (innerWidth !== S.viewport.w || innerHeight !== S.viewport.h) {
      S.point = S.ref = S.viewport = null;
      stop("Window resized — pick the spin button again.");
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && S.running) stop(`Stopped at ${S.done}: tab was hidden.`);
  });
  window.addEventListener("message", (e) => {
    if (e.data && e.data[TAG] === "userstop" && S.running) stop(e.data.reason);
  });

  browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg.type) {
      case "status":
        break;
      case "calibrate":
        calibrate();
        break;
      case "start":
        if (LIMITS.includes(msg.limit)) S.limit = msg.limit;
        run();
        break;
      case "stop":
        stop();
        break;
      case "settings":
        if (!S.running) {
          if (LIMITS.includes(msg.limit)) S.limit = msg.limit;
          if (msg.mode === "click" || msg.mode === "space") S.mode = msg.mode;
          if (typeof msg.threshold === "number") S.threshold = msg.threshold;
          browser.storage.local.set({ limit: S.limit, mode: S.mode, threshold: S.threshold });
        }
        break;
      default:
        return;
    }
    // sendResponse works in both Firefox and Chrome (Chrome ignores returned promises).
    sendResponse({
      running: S.running, limit: S.limit, mode: S.mode, threshold: S.threshold,
      calibrated: !!S.ref, done: S.done, lastDiff: S.lastDiff, message: S.message,
    });
  });
})();
