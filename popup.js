if (typeof globalThis.browser === "undefined") globalThis.browser = chrome;
const IS_CHROME = !browser.runtime.getBrowserInfo; // Firefox-only API
const $ = (id) => document.getElementById(id);
let tabId = null;
let st = null;

// Runs in every frame of the page to spot known game providers.
async function detectFrame() {
  // name, hostname keywords, aliases that may appear in game paths / asset URLs.
  // Aliases shorter than 7 chars must match a whole URL token (avoids random hits);
  // longer ones match anywhere once - _ . are stripped.
  const P = [
    ["Pragmatic Play", ["pragmaticplay", "ppgames", "demogamesfree"], ["pragmaticplay", "pragmatic", "gs2c", "mgckey", "html5gamedo"]],
    ["Hacksaw Gaming", ["hacksaw"], ["hacksaw", "hacksawgaming"]],
    ["Evolution", ["evo-games", "evolution", "evolutiongaming"], []],
    ["Big Time Gaming", ["bigtimegaming"], ["btg", "bigtimegaming"]],
    ["Nolimit City", ["nolimitcity", "nolimitcdn"], ["nolimit", "nolimitcity"]],
    ["NetEnt", ["netent", "casinomodule"], ["netent"]],
    ["Red Tiger", ["redtiger"], ["redtiger", "rtg"]],
    ["Relax Gaming", ["relax-gaming", "relaxg"], []],
    ["Light & Wonder", ["lightandwonder", "lnw", "sgdigital", "scientificgames", "nyxop", "nyxgaming", "opengaming", "barcrest"],
      ["lightandwonder", "lnw", "sgdigital", "scientificgames", "barcrest", "nyx", "opengaming"]],
    ["Push Gaming", ["pushgaming"], ["pushgaming"]],
    ["Blueprint Gaming", ["blueprintgaming"], ["blueprint", "blueprintgaming"]],
    ["Play'n GO", ["playngo"], ["playngo"]],
    ["Thunderkick", ["thunderkick"], ["thunderkick"]],
    ["ELK Studios", ["elk-studios", "elkstudios", "contentmedia.eu"], ["elk", "elkstudios", "elkstudio"]],
    ["Lightning Box", ["lightningbox"], ["lightningbox", "lbx"]],
    ["Yggdrasil", ["yggdrasil"], ["yggdrasil", "ygg"]],
    ["Quickspin", ["quickspin"], ["quickspin"]],
    ["Backseat Gaming", ["backseat"], ["backseat", "backseatgaming"]],
    ["BGaming", ["bgaming"], ["bgaming"]],
    ["AvatarUX", ["avatarux"], ["avatarux", "avatar"]],
    ["Booming Games", ["booming"], ["booming", "boominggames"]],
    ["Inspired", ["inspired"], ["inspired", "inspiredgaming", "inspiredentertainment"]],
    ["Gaming Corps", ["gamingcorps"], ["gamingcorps", "gcorps"]],
    ["Boomerang Studios", ["boomerang"], ["boomerang", "boomerangstudios"]],
    ["ReelPlay", ["reelplay"], ["reelplay"]],
    ["Curious Games", ["curiousgames"], ["curious", "curiousgames"]],
    ["Peter & Sons", ["peterandsons"], ["peterandsons"]],
    ["4ThePlayer", ["4theplayer"], ["4theplayer"]],
    ["Print Studios", ["printstudios"], ["printstudios"]],
    ["Fantasma Games", ["fantasma"], ["fantasma", "fantasmagames"]],
    ["Kalamba Games", ["kalamba"], ["kalamba", "kalambagames"]],
    ["Games Global", ["gamesglobal"], ["gamesglobal"]],
  ];
  const h = location.hostname.toLowerCase();
  const tokenize = (u) => u.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const compact = (u) => u.toLowerCase().replace(/[^a-z0-9]/g, "");
  const matches = (u, aliases) => {
    const toks = tokenize(u), c = compact(u);
    return aliases.some((a) => a.length < 7 ? toks.includes(a) : c.includes(a));
  };
  const strip = (u) => { try { const x = new URL(u); return x.pathname + x.search + x.hash; } catch { return u; } };
  let path = location.pathname + location.search + location.hash;
  try { path = decodeURIComponent(path); } catch {}

  // Find canvases, including ones inside open shadow roots.
  const canvases = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      if (el.tagName === "CANVAS") canvases.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  const bigCanvases = canvases.filter((c) => c.clientWidth > 300 && c.clientHeight > 200);
  const big = bigCanvases.length > 0;
  const hostHit = P.find(([, hosts]) => hosts.some((k) => h.includes(k)));
  const hostProvider = hostHit ? hostHit[0] : null;
  const scores = {};
  for (const [name, , aliases] of P) {
    if (name === hostProvider || !aliases.length) continue;
    let sc = matches(path, aliases) ? 5 : 0;
    // Assets the game frame has loaded often name the studio even when the page URL doesn't.
    let res = 0;
    // Only frames drawing a game: lobby pages load thumbnails for every studio.
    if (big) for (const e of performance.getEntriesByType("resource").slice(0, 400)) {
      // Match the asset's *server*, not its file path: paths contain UI words
      // like "quickspin" (turbo mode) or "inspired" that aren't studio names.
      let host = "";
      try { host = new URL(e.name).hostname.toLowerCase(); } catch {}
      if (host && host !== h && P.find(p => p[0] === name)[1].some(k => host.includes(k))) res++;
    }
    sc += Math.min(res, 5);
    if (sc) scores[name] = sc;
  }
  // Is this frame actually on screen? Launchers often keep the previous game's
  // iframe alive but hidden. In an iframe, the implicit IntersectionObserver
  // root is the top-level viewport, so hidden/off-screen frames report false.
  // Game pages often have a zero-height <html> with a fixed-position canvas,
  // so observe the canvases and <body> as well, and count any that's on screen.
  const isTop = window === window.top;
  const visible = isTop || (innerWidth > 50 && innerHeight > 50 && await new Promise((resolve) => {
    const targets = [...bigCanvases, document.body, document.documentElement].filter(Boolean);
    const seen = new Set();
    let hit = false;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        seen.add(e.target);
        if (e.isIntersecting && e.intersectionRect.width > 50 && e.intersectionRect.height > 50) hit = true;
      }
      if (hit || seen.size >= targets.length) { io.disconnect(); resolve(hit); }
    });
    targets.forEach((t) => io.observe(t));
    setTimeout(() => { io.disconnect(); resolve(hit); }, 600);
  }));
  // A big, visible non-top frame from a known studio/platform is treated as the
  // game even if its canvas can't be seen from here (closed shadow DOM etc.).
  const providerFrame = !isTop && (hostProvider || Object.keys(scores).length) && innerWidth > 300 && innerHeight > 200;
  return {
    host: h, path: path.slice(0, 300), hostProvider, scores,
    canvas: (big || !!providerFrame) && visible, visible, size: `${innerWidth}x${innerHeight}`,
  };
}

async function runDetectInAllFrames() {
  if (IS_CHROME) {
    const out = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: detectFrame });
    return out.map((o) => o.result);
  }
  return browser.tabs.executeScript(tabId, { code: `(${detectFrame.toString()})()`, allFrames: true });
}

async function send(msg) {
  return browser.tabs.sendMessage(tabId, msg, { frameId: 0 });
}

async function detect() {
  try {
    let res = (await runDetectInAllFrames()).filter(Boolean);
    const all = res.slice();
    res = res.filter((r) => r.visible); // drop leftover hidden game frames
    // Score each frame: the frame actually drawing the game (big canvas) wins,
    // and a studio name in the URL path beats the hosting/aggregator domain.
    // Evolution and Relax mostly host other studios' games, so they only win
    // when no actual studio shows up in any frame.
    const PLATFORMS = new Set(["Evolution", "Relax Gaming", "Light & Wonder"]);
    const total = {};
    const platforms = new Set();
    for (const r of res) {
      const cands = Object.entries(r.scores);
      // The frame's own server outweighs anything else found in that frame.
      if (r.hostProvider) cands.push([r.hostProvider, 8]);
      for (const [p, s] of cands) {
        if (PLATFORMS.has(p)) platforms.add(p);
        total[p] = Math.max(total[p] || 0, s + (r.canvas ? 4 : 0));
      }
    }
    const rank = ([p, s]) => (PLATFORMS.has(p) ? 0 : 100) + s;
    const sorted = Object.entries(total).sort((a, b) => rank(b) - rank(a));
    // No large canvas anywhere = lobby / home page, not a running game.
    const best = sorted.length && res.some((r) => r.canvas) ? sorted[0][0] : null;
    $("frames").textContent = all.map((r) => `${r.host}${r.path}  [${r.size}]${r.canvas ? "  [game]" : ""}${r.visible ? "" : "  [hidden]"}`).join("\n\n") || "–";
    const el = $("game");
    if (best) {
      platforms.delete(best);
      const via = [...platforms];
      el.textContent = `Detected: ${best}` + (via.length ? ` (via ${via.join(", ")})` : "");
      el.className = "game found";
    } else if (res.some((r) => r.canvas)) {
      el.textContent = "Canvas game found (unknown provider)";
      el.className = "game found";
    } else {
      el.textContent = "No slot detected on this page";
      el.className = "game";
    }
  } catch {
    $("game").textContent = "Can't run on this page";
  }
}

function render() {
  if (!st) return;
  document.querySelectorAll("#limits button").forEach((b) => {
    b.classList.toggle("active", +b.dataset.limit === st.limit);
    b.disabled = st.running;
  });
  document.querySelectorAll("#modes button").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === st.mode);
    b.disabled = st.running;
  });
  $("pick").disabled = st.running;
  $("pick").textContent = st.calibrated ? "Re-pick spin button" : "Pick spin button";
  const t = $("toggle");
  t.textContent = st.running ? "Stop" : "Start";
  t.classList.toggle("stop", st.running);
  t.disabled = !st.running && !st.calibrated;
  $("bar").style.width = `${Math.min(100, (st.done / st.limit) * 100)}%`;
  $("msg").textContent = st.message;
  $("th").value = st.threshold;
  $("th").disabled = st.running;
  $("thVal").textContent = st.threshold.toFixed(2);
  $("diff").textContent = st.lastDiff == null ? "–" : st.lastDiff.toFixed(3);
}

async function refresh() {
  try {
    st = await send({ type: "status" });
    render();
  } catch {
    $("msg").textContent = "Reload the casino page (extension wasn't loaded in it yet).";
    $("toggle").disabled = $("pick").disabled = true;
  }
}

async function init() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  tabId = tab.id;
  detect();
  await refresh();
  setInterval(refresh, 400);

  $("limits").addEventListener("click", async (e) => {
    const l = +e.target.dataset.limit;
    if (l) { st = await send({ type: "settings", limit: l }); render(); }
  });
  $("modes").addEventListener("click", async (e) => {
    const m = e.target.dataset.mode;
    if (m) { st = await send({ type: "settings", mode: m }); render(); }
  });
  $("th").addEventListener("change", async (e) => {
    st = await send({ type: "settings", threshold: +e.target.value });
    render();
  });
  $("copyFrames").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("frames").textContent);
    $("copyFrames").textContent = "Copied";
  });
  $("pick").addEventListener("click", async () => {
    await send({ type: "calibrate" });
    window.close(); // popup must close so you can click the page
  });
  $("toggle").addEventListener("click", async () => {
    st = await send(st.running ? { type: "stop" } : { type: "start", limit: st.limit });
    render();
  });
}

init();
