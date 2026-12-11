"use strict";

// Local scoring client: every passage is analyzed by the bundled
// ProseGuard-ML WASM engine in this worker. Nothing leaves the browser.

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.AILens = Object.assign(root.AILens || {}, api);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function pg() {
    if (typeof module === "object" && module.exports) return require("./proseguard.js");
    return globalThis.ProseGuardLens || globalThis.AILens;
  }

  function childSpan(trace, name, attributes) {
    if (!trace || typeof trace.start !== "function") return null;
    try {
      const span = trace.start(name, attributes);
      if (span) span.kind = 3;
      return span;
    } catch (error) {
      return null;
    }
  }

  function endChild(trace, span, attributes) {
    if (!trace || !span || typeof trace.end !== "function") return;
    try {
      trace.end(span, attributes);
    } catch (error) {}
  }

  async function scoreText(text, options, trace) {
    const span = childSpan(trace, "proseguard.analyze", {
      passage_count: 1,
      mode: "proseguard",
      genre: options && options.genreCode,
      sensitivity: options && options.sensitivityCode,
    });
    let result;
    try {
      result = await pg().scoreText(text, options || {});
    } catch (error) {
      result = { kind: "unavailable", reason: "proseguard unavailable" };
    }
    endChild(trace, span, { result: result && result.kind ? result.kind : "unavailable" });
    return result;
  }

  async function scoreTexts(texts, options, trace) {
    const list = Array.isArray(texts) ? texts : [];
    const results = [];
    for (const text of list) {
      results.push(await scoreText(text, options || {}, trace));
    }
    return results;
  }

  return { scoreText: scoreText, scoreTexts: scoreTexts };
});
