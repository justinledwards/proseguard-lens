# ProseGuard Lens

**ProseGuard Lens** is a Firefox extension that scores the passages on the page you have open, locally in your browser with the bundled [ProseGuard-ML](https://huggingface.co/ElderRyan/proseguard) WebAssembly engine. It is a fork of [AI Lens](https://github.com/ajragusa/ai-lense) (by Andrew Ragusa), reworked to drop the network scorer: there is no server, no endpoint to configure, and passage text never leaves your browser.

A result is a score from human to machine-written, or unmarked. A passage that cannot be scored stays unmarked — it is never shown as a human score of 0.

## Install (Firefox)

1. Download the zip from the GitHub release (or build one, below), unzip it.
2. Open `about:debugging`, choose **This Firefox**, then **Load Temporary Add-on…** and pick `manifest.json` in the unzipped folder.
3. Open the toolbar popup, leave **When to score** on **Manual** (the default), and press **Score this page** on an http or https tab.

Temporary add-ons are removed when Firefox restarts. For a permanent install, sign the zip at [addons.mozilla.org](https://addons.mozilla.org/developers/) (`web-ext sign` can do this) and install the signed `.xpi`.

Requires Firefox 128 or newer (Manifest V3 background service worker).

## What you see

Each scored passage is highlighted and gets a side chip:

- At 50% and under the chip is green and reads as the human share, so 25% AI is **75% Human**.
- Above 50% and under 70% it is yellow and reads **AI Assisted**.
- At 70% and above it is red and reads that share, for example **70% AI**.

A confident score also names the lean and the confidence: **Human Written 92% confidence**, **AI Assisted 90% confidence**, or **AI Generated 99% confidence**. The corner badge and toolbar badge use the same words for the length-weighted average of the scored text, and only when that is at least half of the collected text. When every passage is too short to score, the badge reads **not enough to score**.

Neighboring passages are joined until a block is about 160 words (stopping around 280), so a page of short paragraphs is scored in a few blocks. An article yields `p`, `blockquote`, `li`, and `div` text of at least 40 characters, and skips nav, code, tables, and reference lists. A page with `data-testid="tweetText"` yields those tweets only.

## Privacy

Scoring runs entirely in the extension's background worker using the vendored ProseGuard-ML WASM module (679 KiB, SHA-256-verified by its loader before instantiation). Nothing is uploaded: no endpoint, no token, no account. The extension declares no host permissions for scoring.

- **Manual** (default): nothing is scored until you press **Score this page**.
- **Automatic**: a visible page is scored on its own, including passages that show up later. The same passage is not scored twice. A tab scores at most 48 passages a minute, and the extension at most 120 a minute across every tab; past that, extra passages stay unmarked and the page reads rate limit.
- **Off**: marks are cleared and nothing is scored.

**Advanced → Trace collector** sits empty by default and exports nothing. If you set an OpenTelemetry collector URL, timing spans (no passage text) may be POSTed there.

## Genre and sensitivity

Two local calibration presets, in the popup:

- **Genre** — domain prior: General/essays (default), Academic, News/journalism, Marketing/SEO/social.
- **Sensitivity** — Balanced (default), Conservative (fewer false alarms), or Strict audit (tuned to catch lightly edited AI drafts).

Very short passages (under 30 words) are left unmarked rather than guessed.

## Limitations

ProseGuard-ML (Tier 1) is a sub-megabyte statistical engine, and it shows it: on our own held-out samples it was excellent at *not* flagging human text (every genuine excerpt scored low), but it missed some AI-written passages that larger detectors catch. Its vendor-reported OOD numbers are ROC-AUC 0.864 with 39.3% true-positive rate at 1% false-positive rate on modern generators — below the TMR classifier on that split, and well below Pangram-class models. Treat it as a fast, private first pass and a false-positive screen, not ground truth. Scores near the bands (50–70%) are the least certain.

## Develop

```bash
npm install
npm test
```

`npm test` runs `node --test`. The suite stubs the engine (`globalThis.ProseGuardWasm`); it does not download a model. To pack a release zip:

```bash
zip -r proseguard-lens.zip manifest.json src
```

GitHub Actions (`ci.yml`) runs `npm test` on pushes and pull requests. A `v*` tag publishes a zip of `manifest.json` + `src/` on the GitHub release.

## Credits and licenses

- **AI Lens** (original extension, scoring UX, extraction/marks pipeline): Andrew Ragusa, MIT License. Copyright Andrew Ragusa 2027.
- **ProseGuard-ML** (bundled WASM engine + loader in `src/proseguard-wasm-loader.js`): Ryan Kung / Ryan Institute of Science and Technology (RIST), MIT License — see `proseguard-ML-LICENSE.txt`. Engine paper: *AIDetect: Sub-Megabyte Client-Side AI Text Detection via Hashed Statistical Models, Calibrated Gradient Boosted Trees, and Exact TreeSHAP in WebAssembly* (RIST-CS-AI-2026-03).
- This fork's own changes: MIT License. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
