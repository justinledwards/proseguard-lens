"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const pg = require("../src/proseguard.js");
const client = require("../src/client.js");

const LONG =
  "The council met on Tuesday to discuss the budget. " +
  "Several residents spoke about road repairs and the library hours. " +
  "After a long debate the council voted to postpone the decision until next week. " +
  "The mayor said the town would publish the revised proposal on Friday morning. " +
  "Everyone agreed the meeting had covered more ground than expected.";

function stubEngine(aiPct) {
  return {
    async initWasmEngine() {},
    analyzeArticle() {
      return { aiPct: aiPct, confidencePct: 88, verdict: aiPct > 50 ? "ai_generated" : "human_written" };
    },
  };
}

test("a long passage scores through the engine and keeps its confidence", async () => {
  const previous = globalThis.ProseGuardWasm;
  globalThis.ProseGuardWasm = stubEngine(91);
  try {
    const result = await pg.scoreText(LONG, { genreCode: 0, sensitivityCode: 1 });
    assert.equal(result.kind, "score");
    assert.equal(result.ai, 0.91);
    assert.equal(result.confidence, 0.88);
    assert.equal(result.verdict, "ai_generated");
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});

test("a short passage is a reason, never a score of 0", async () => {
  const previous = globalThis.ProseGuardWasm;
  globalThis.ProseGuardWasm = stubEngine(0);
  try {
    assert.deepEqual(await pg.scoreText("Too short.", {}), {
      kind: "reason",
      reason: "not enough to score",
    });
    const results = await pg.scoreTexts(["Tiny."], {});
    assert.equal(results[0].kind, "reason");
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});

test("a missing engine is unavailable, not human", async () => {
  const previous = globalThis.ProseGuardWasm;
  globalThis.ProseGuardWasm = undefined;
  try {
    const result = await pg.scoreText(LONG, {});
    assert.equal(result.kind, "unavailable");
    assert.equal(Object.hasOwn(result, "ai"), false);
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});

test("an engine failure is unavailable, not human", async () => {
  const previous = globalThis.ProseGuardWasm;
  globalThis.ProseGuardWasm = {
    async initWasmEngine() {},
    analyzeArticle() { throw new Error("wasm trap"); },
  };
  try {
    const result = await pg.scoreText(LONG, {});
    assert.equal(result.kind, "unavailable");
    assert.equal(Object.hasOwn(result, "ai"), false);
    const viaClient = await client.scoreText(LONG, { genreCode: 0, sensitivityCode: 1 });
    assert.equal(viaClient.kind, "unavailable");
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});

test("genre and sensitivity options reach the engine clamped", async () => {
  const previous = globalThis.ProseGuardWasm;
  const seen = [];
  globalThis.ProseGuardWasm = {
    async initWasmEngine() {},
    analyzeArticle(_text, options) {
      seen.push(options);
      return { aiPct: 10, confidencePct: 90, verdict: "human_written" };
    },
  };
  try {
    await pg.scoreText(LONG, { genreCode: 2, sensitivityCode: 0 });
    await pg.scoreText(LONG, { genreCode: 99, sensitivityCode: -3 });
    assert.deepEqual(seen[0], { genreCode: 2, sensitivityCode: 0 });
    assert.deepEqual(seen[1], { genreCode: 0, sensitivityCode: 1 });
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});

test("scoreTexts keeps order and mixes scores with reasons", async () => {
  const previous = globalThis.ProseGuardWasm;
  globalThis.ProseGuardWasm = stubEngine(33);
  try {
    const results = await pg.scoreTexts([LONG, "Tiny.", LONG], {});
    assert.equal(results[0].ai, 0.33);
    assert.equal(results[1].kind, "reason");
    assert.equal(results[2].ai, 0.33);
    assert.deepEqual(await pg.scoreTexts([], {}), []);
    assert.deepEqual(await pg.scoreTexts(null, {}), []);
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});

test("the Firefox scripts fallback loads background.js itself, last", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "manifest.json"), "utf8")
  );
  assert.equal(manifest.background.service_worker, "src/background.js");
  const scripts = manifest.background.scripts;
  assert.equal(scripts[scripts.length - 1], "src/background.js");
  assert.ok(scripts.indexOf("src/proseguard.js") < scripts.length - 1);
  assert.ok(scripts.indexOf("src/client.js") < scripts.length - 1);
});

test("the worker registers its listener in scripts mode (no importScripts)", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const listeners = [];
  const context = {
    console,
    fetch: async () => { throw new Error("no network in test"); },
    chrome: {
      runtime: {
        onMessage: {
          addListener(fn) { listeners.push(fn); },
        },
      },
      storage: { local: { get(_k, cb) { cb({}); }, set(_v, cb) { if (cb) cb(); } } },
    },
    AILens: {
      createPassageLimit() { return { take: () => ({ allowed: 1, limited: 0 }) }; },
    },
  };
  vm.createContext(context);
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "background.js"), "utf8");
  vm.runInContext(code, context);
  assert.equal(listeners.length, 1);
  assert.equal(typeof listeners[0], "function");
});
