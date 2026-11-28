# anti-autoplay-restriction (firefox)

> **Notice:** This extension circumvents restrictions, which may be against the T&C's of your casino, or illegal depending on your jurisdiction. Do your own research before circumventing restrictions.

A browser extension that repeats a slot's spin button for a fixed number of spins, for jurisdictions where in-game autoplay is disabled.

**Every run has a hard spin limit of 25, 50 or 100.** There is no unlimited mode, and the bet is never touched: it only presses the button you pick.

## Install (Firefox)

1. Download this branch (Code → Download ZIP) or clone it.
2. Go to `about:debugging` → **This Firefox** → **Load Temporary Add-on** and pick `manifest.json`.

Temporary add-ons are removed when Firefox restarts. For a permanent install the extension must be signed through [AMO](https://addons.mozilla.org/developers/), or use Firefox Developer Edition / Nightly with `xpinstall.signatures.required` set to `false`.

Requires Firefox 109+ (Manifest V2).

## Usage

1. Open a game and wait until it is idle.
2. Click the extension icon → **Pick spin button**, then click the game's spin button once.
3. Choose a limit (25 / 50 / 100) and a trigger (**Click** or **Space key**), then press **Start**.

The toolbar badge counts down the spins left.

### It stops when

- the limit is reached
- you press **Esc** or make any real click on the page
- the tab is hidden or the window is resized
- the game doesn't return to idle within 3 minutes (bonus round, popup, error)
- 3 presses in a row fail to start a spin

## How it works

Most slots draw their UI on a canvas, so there is no DOM button to find. When you pick the spin button, the extension screenshots a small patch around it as the "ready" image. The loop then:

1. presses the button (synthetic pointer/mouse events, or Space), routed down through nested cross-origin iframes,
2. waits for the patch to change (a spin started — only then does it count),
3. waits for the patch to match the ready image again,
4. waits a short random delay and repeats.

If it never sees the button as ready, raise **Match tolerance** under Advanced; if it presses mid-spin, lower it. Keep the mouse off the game while it runs, since hover effects change the button's look.

## Provider detection

The popup names the game's studio, looking through platforms that host other studios' games (Evolution, Relax Gaming, Light & Wonder) — e.g. *Hacksaw Gaming (via Relax Gaming)*. It checks frame hostnames, studio names/codes in game URLs, and the servers the game frame loads assets from. Hidden leftover frames and lobby pages are ignored. Detection only affects the label; spinning works on any game.

If a game is misdetected, open **Advanced → Frames on page**, press **Copy frame list**, and open an issue with it.

## Files

| File | Purpose |
|---|---|
| `manifest.json` | Firefox Manifest V2 |
| `background.js` | Screenshots the spin-button patch, sets the badge |
| `content.js` | Runs in every frame: button picking, the spin loop, event delivery through iframes |
| `popup.html` / `popup.js` / `popup.css` | Controls and provider detection |

The code is shared between the `firefox` and `chrome` branches; only `manifest.json` and this README differ.
