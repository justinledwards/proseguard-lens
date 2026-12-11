"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.AILens = Object.assign(root.AILens || {}, api);
  }
  if (typeof document !== "undefined" && document.getElementById("score-page")) {
    const browser = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local
      ? chrome
      : {
          storage: {
            local: {
              get(_keys, callback) { callback({}); },
              set(_values, callback) { if (typeof callback === "function") callback(); },
            },
          },
        };
    api.bindPopup(document, browser);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const STORAGE_KEYS = [
    "scanMode",
    "autoScan",
    "enabled",
    "pgGenre",
    "pgSensitivity",
    "otelEndpoint",
    "otelHeaders",
  ];

  function pgLists() {
    try {
      if (typeof module === "object" && module.exports) return require("./proseguard.js");
    } catch (error) {}
    if (typeof globalThis !== "undefined" && globalThis.ProseGuardLens) {
      return globalThis.ProseGuardLens;
    }
    return null;
  }

  const FALLBACK_GENRES = [
    { code: 0, label: "General / essays" },
    { code: 1, label: "Academic" },
    { code: 2, label: "News / journalism" },
    { code: 3, label: "Marketing / SEO / social" },
  ];
  const FALLBACK_SENSITIVITIES = [
    { code: 0, label: "Conservative (fewer false alarms)" },
    { code: 1, label: "Balanced" },
    { code: 2, label: "Strict audit (catch light edits)" },
  ];
  const loaded = pgLists();
  const GENRES = (loaded && loaded.GENRES) || FALLBACK_GENRES;
  const SENSITIVITIES = (loaded && loaded.SENSITIVITIES) || FALLBACK_SENSITIVITIES;

  function clampGenre(value) {
    if (loaded && typeof loaded.clampGenre === "function") return loaded.clampGenre(value);
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 && number < GENRES.length ? number : 0;
  }

  function clampSensitivity(value) {
    if (loaded && typeof loaded.clampSensitivity === "function") return loaded.clampSensitivity(value);
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 && number < SENSITIVITIES.length ? number : 1;
  }

  function scoreLabel(percent, confidence, verdict) {
    if (typeof module === "object" && module.exports) return require("./marks.js").scoreLabel(percent, confidence, verdict);
    return globalThis.AILens.scoreLabel(percent, confidence, verdict);
  }

  function formatResult(result) {
    if (result && result.kind === "score") {
      return scoreLabel(Math.round(result.ai * 100), result.confidence, result.verdict);
    }
    if (result && result.kind === "reason") return result.reason;
    return "unavailable";
  }

  function showResult(node, result) {
    node.classList.remove("waiting");
    node.textContent = formatResult(result);
    node.style.color = result && result.kind === "score" ? "" : "#333333";
  }

  function scanModeOf(data) {
    if (data.scanMode === "off" || data.scanMode === "manual" || data.scanMode === "automatic") {
      return data.scanMode;
    }
    if (data.enabled === false) return "off";
    if (data.autoScan === true) return "automatic";
    return "manual";
  }

  function readSettings(stored) {
    const data = stored || {};
    return {
      mode: "proseguard",
      genreCode: clampGenre(data.pgGenre),
      sensitivityCode: clampSensitivity(data.pgSensitivity),
      scanMode: scanModeOf(data),
      otelEndpoint: data.otelEndpoint || "",
      otelHeaders: data.otelHeaders || "",
    };
  }

  function activeFields(settings) {
    return {
      mode: "proseguard",
      genreCode: clampGenre(settings.genreCode),
      sensitivityCode: clampSensitivity(settings.sensitivityCode),
      endpoint: "",
      token: "",
      model: "",
    };
  }

  function autoEnabled(stored) {
    return readSettings(stored).scanMode === "automatic";
  }

  function toStored(settings) {
    return {
      scanMode: settings.scanMode,
      autoScan: settings.scanMode === "automatic",
      enabled: settings.scanMode !== "off",
      pgGenre: clampGenre(settings.genreCode),
      pgSensitivity: clampSensitivity(settings.sensitivityCode),
      otelEndpoint: settings.otelEndpoint || "",
      otelHeaders: settings.otelHeaders || "",
    };
  }

  const PG_HELP =
    "Scored locally with ProseGuard-ML (WASM) inside the extension. No server, no account, and passage text never leaves this browser.";
  const PASSAGE_LIMIT = (function () {
    try {
      if (typeof module === "object" && module.exports) return require("./limit.js").TAB_LIMIT;
    } catch (error) {}
    if (globalThis.AILens && globalThis.AILens.TAB_LIMIT) return globalThis.AILens.TAB_LIMIT;
    return 48;
  })();
  const SCAN_HELP = {
    off: "Pages are left alone. Nothing is scored.",
    manual: "Nothing is scored until you press Score this page. Scoring happens locally in your browser.",
    automatic: "A visible page is scored on its own, locally. This tab scores at most " + PASSAGE_LIMIT + " passages a minute.",
  };
  const TAGLINE = {
    off: "Off. Pages are left alone.",
    manual: "Scores this page when you ask.",
    automatic: "Scores pages you open.",
  };
  const CONTENT_FILES = ["src/extract.js", "src/marks.js", "src/trace.js", "src/content.js"];
  const CONTENT_CSS = ["src/overlay.css"];

  function httpPage(url) {
    return typeof url === "string" && /^https?:\/\//i.test(url);
  }

  function cannotScore() {
    return { kind: "reason", reason: "this page cannot be scored" };
  }

  function frameResult(value) {
    if (Array.isArray(value) && value[0] && Object.hasOwn(value[0], "result")) return value[0].result;
    return value;
  }

  async function ensureContent(chromeApi, tabId) {
    const probed = await chromeApi.scripting.executeScript({
      target: { tabId: tabId },
      func: () => Boolean(globalThis.AILens && globalThis.AILens.scanBound),
    });
    if (frameResult(probed) === true) return;
    await chromeApi.scripting.executeScript({
      target: { tabId: tabId },
      files: CONTENT_FILES,
    });
    await chromeApi.scripting.insertCSS({
      target: { tabId: tabId },
      files: CONTENT_CSS,
    });
  }

  function sendScan(chromeApi, tabId) {
    const result = chromeApi.tabs.sendMessage(tabId, { type: "scan" });
    if (result && typeof result.then === "function") return result;
    return Promise.resolve(result);
  }

  async function scoreThisPage(chromeApi, tab) {
    if (!tab || tab.id == null || (tab.url && !httpPage(tab.url))) return cannotScore();
    try {
      if (chromeApi.scripting) await ensureContent(chromeApi, tab.id);
      const response = await sendScan(chromeApi, tab.id);
      if (!response) return { kind: "reason", reason: "no passages" };
      if (response.reason) return { kind: "reason", reason: response.reason };
      if (response.passages === 0) return { kind: "reason", reason: "no passages" };
      if (response.percent != null) {
        return { kind: "reason", reason: scoreLabel(response.percent, response.confidence, response.verdict) };
      }
      return null;
    } catch (error) {
      return cannotScore();
    }
  }

  function bindPopup(document, chromeApi) {
    const resultNode = document.getElementById("result");
    const genreSelect = document.getElementById("pg-genre");
    const sensitivitySelect = document.getElementById("pg-sensitivity");
    const helpNode = document.getElementById("mode-help");
    const scanHelp = document.getElementById("scan-help");
    const tagline = document.getElementById("tagline");
    const offNote = document.getElementById("off-note");
    const panel = document.getElementById("panel");
    const about = document.getElementById("about");
    const aboutOpen = document.getElementById("about-open");
    const pageButton = document.getElementById("score-page");
    const otelEndpointInput = document.getElementById("otel-endpoint");
    const otelHeadersInput = document.getElementById("otel-headers");
    const advancedPanel = document.getElementById("advanced-panel");
    let settings = readSettings({});

    function showAbout(open) {
      if (panel) panel.hidden = open;
      if (about) about.hidden = !open;
      if (aboutOpen) aboutOpen.hidden = open;
    }

    function paint() {
      const scanMode = settings.scanMode === "off" || settings.scanMode === "automatic" ? settings.scanMode : "manual";
      settings.scanMode = scanMode;
      if (genreSelect) genreSelect.value = String(clampGenre(settings.genreCode));
      if (sensitivitySelect) sensitivitySelect.value = String(clampSensitivity(settings.sensitivityCode));
      if (helpNode) helpNode.textContent = PG_HELP;
      if (scanHelp) scanHelp.textContent = SCAN_HELP[scanMode];
      if (tagline) tagline.textContent = TAGLINE[scanMode];
      if (offNote) offNote.hidden = scanMode !== "off";
      if (pageButton) pageButton.disabled = scanMode === "off";
      if (otelEndpointInput) otelEndpointInput.value = settings.otelEndpoint || "";
      if (otelHeadersInput) otelHeadersInput.value = settings.otelHeaders || "";
      if (advancedPanel && settings.otelEndpoint) advancedPanel.open = true;
      document.body.classList.toggle("is-off", scanMode === "off");
      document.querySelectorAll('input[name="scan"]').forEach((radio) => {
        radio.checked = radio.value === scanMode;
      });
    }

    function capture() {
      if (genreSelect) settings.genreCode = clampGenre(genreSelect.value);
      if (sensitivitySelect) settings.sensitivityCode = clampSensitivity(sensitivitySelect.value);
    }

    function captureTrace() {
      if (otelEndpointInput) settings.otelEndpoint = otelEndpointInput.value.trim();
      if (otelHeadersInput) settings.otelHeaders = otelHeadersInput.value;
    }

    function persist(callback) {
      capture();
      captureTrace();
      chromeApi.storage.local.set(toStored(settings), callback);
    }

    function persistTrace() {
      captureTrace();
      chromeApi.storage.local.set({
        otelEndpoint: settings.otelEndpoint || "",
        otelHeaders: settings.otelHeaders || "",
      });
    }

    chromeApi.storage.local.get(STORAGE_KEYS, (stored) => {
      settings = readSettings(stored);
      paint();
    });

    document.querySelectorAll('input[name="scan"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        capture();
        settings.scanMode = radio.value === "off" || radio.value === "automatic" ? radio.value : "manual";
        paint();
        chromeApi.storage.local.set(toStored(settings));
      });
    });

    if (genreSelect) {
      genreSelect.addEventListener("change", () => {
        settings.genreCode = clampGenre(genreSelect.value);
        paint();
        chromeApi.storage.local.set(toStored(settings));
      });
    }
    if (sensitivitySelect) {
      sensitivitySelect.addEventListener("change", () => {
        settings.sensitivityCode = clampSensitivity(sensitivitySelect.value);
        paint();
        chromeApi.storage.local.set(toStored(settings));
      });
    }
    if (otelEndpointInput) otelEndpointInput.addEventListener("change", persistTrace);
    if (otelHeadersInput) otelHeadersInput.addEventListener("change", persistTrace);

    if (aboutOpen) aboutOpen.addEventListener("click", () => showAbout(true));
    const aboutBack = document.getElementById("about-back");
    if (aboutBack) aboutBack.addEventListener("click", () => showAbout(false));

    if (pageButton && chromeApi.tabs) {
      let scanInFlight = false;
      pageButton.addEventListener("click", () => {
        if (scanInFlight || settings.scanMode === "off") return;
        scanInFlight = true;
        resultNode.classList.add("waiting");
        resultNode.textContent = "Scoring";
        resultNode.style.color = "#333333";
        persist(() => {
          chromeApi.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            const tab = tabs && tabs[0];
            scoreThisPage(chromeApi, tab).then((outcome) => {
              if (outcome) showResult(resultNode, outcome);
              else {
                resultNode.classList.remove("waiting");
                resultNode.textContent = "";
                resultNode.style.color = "";
              }
            }).finally(() => {
              scanInFlight = false;
            });
          });
        });
      });
    }
  }

  return {
    formatResult: formatResult,
    showResult: showResult,
    bindPopup: bindPopup,
    scoreThisPage: scoreThisPage,
    readSettings: readSettings,
    activeFields: activeFields,
    autoEnabled: autoEnabled,
    GENRES: GENRES,
    SENSITIVITIES: SENSITIVITIES,
    PG_HELP: PG_HELP,
    SCAN_HELP: SCAN_HELP,
    TAGLINE: TAGLINE,
  };
});
