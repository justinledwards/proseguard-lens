"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { JSDOM } = require("jsdom");
const vm = require("node:vm");
const {
  formatResult,
  showResult,
  bindPopup,
  scoreThisPage,
  readSettings,
  activeFields,
  autoEnabled,
  PG_HELP,
  SCAN_HELP,
} = require("../src/popup.js");
const { handleScoreText, handleScoreTexts, listen: listenWorker } = require("../src/background.js");
const listenForScore = listenWorker;

const PASSAGE = "The council met on Tuesday.";

test("legacy endpoint settings are ignored in favour of ProseGuard defaults", () => {
  const settings = readSettings({
    endpoint: "http://127.0.0.1:8080/v1/chat/completions",
    token: "old-token",
    model: "local",
    mode: "llm",
  });
  assert.equal(settings.mode, "proseguard");
  assert.equal(settings.genreCode, 0);
  assert.equal(settings.sensitivityCode, 1);
  assert.equal(Object.hasOwn(settings, "llmEndpoint"), false);
  assert.equal(Object.hasOwn(settings, "scorerEndpoint"), false);
  assert.match(PG_HELP, /locally/);
});

test("genre and sensitivity codes are clamped to their valid ranges", () => {
  assert.equal(readSettings({ pgGenre: 3 }).genreCode, 3);
  assert.equal(readSettings({ pgGenre: 4 }).genreCode, 0);
  assert.equal(readSettings({ pgGenre: -1 }).genreCode, 0);
  assert.equal(readSettings({ pgGenre: "2" }).genreCode, 2);
  assert.equal(readSettings({ pgSensitivity: 0 }).sensitivityCode, 0);
  assert.equal(readSettings({ pgSensitivity: 2 }).sensitivityCode, 2);
  assert.equal(readSettings({ pgSensitivity: 3 }).sensitivityCode, 1);
  assert.equal(readSettings({ pgSensitivity: "x" }).sensitivityCode, 1);
  assert.deepEqual(activeFields(readSettings({ pgGenre: 1, pgSensitivity: 2 })), {
    mode: "proseguard",
    genreCode: 1,
    sensitivityCode: 2,
    endpoint: "",
    token: "",
    model: "",
  });
});

test("manual is the default, and a saved automatic choice stays automatic", () => {
  assert.equal(readSettings({}).scanMode, "manual");
  assert.equal(readSettings({ enabled: false }).scanMode, "off");
  assert.equal(readSettings({ autoScan: true }).scanMode, "automatic");
  assert.equal(readSettings({ scanMode: "manual", autoScan: true }).scanMode, "manual");
  assert.equal(autoEnabled({}), false);
  assert.equal(autoEnabled({ autoScan: true }), true);
  assert.equal(autoEnabled({ scanMode: "automatic" }), true);
  assert.equal(autoEnabled({ scanMode: "manual" }), false);
  assert.equal(autoEnabled({ scanMode: "off", autoScan: true }), false);
  assert.match(SCAN_HELP.manual, /Score this page/);
  assert.match(SCAN_HELP.automatic, /48 passages/);
  assert.match(SCAN_HELP.off, /Nothing is scored/);
});

function chooseScan(document, window, mode) {
  const radio = document.querySelector('input[name="scan"][value="' + mode + '"]');
  radio.checked = true;
  radio.dispatchEvent(new window.Event("change", { bubbles: true }));
}

test("the scan control stores off, manual, and automatic", () => {
  const stored = {};
  const dom = popupDom();
  const document = dom.window.document;
  bindPopup(document, memoryChrome(stored));
  assert.equal(document.querySelector('input[name="scan"][value="manual"]').checked, true);
  assert.equal(document.getElementById("scan-help").textContent, SCAN_HELP.manual);
  chooseScan(document, dom.window, "automatic");
  assert.equal(stored.scanMode, "automatic");
  assert.equal(stored.autoScan, true);
  assert.equal(stored.enabled, true);
  assert.equal(document.getElementById("tagline").textContent, "Scores pages you open.");
  chooseScan(document, dom.window, "off");
  assert.equal(stored.scanMode, "off");
  assert.equal(stored.autoScan, false);
  assert.equal(stored.enabled, false);
  assert.equal(document.body.classList.contains("is-off"), true);
  assert.equal(document.getElementById("score-page").disabled, true);
  chooseScan(document, dom.window, "manual");
  assert.equal(stored.scanMode, "manual");
  assert.equal(stored.autoScan, false);
  assert.equal(stored.enabled, true);
  assert.equal(document.getElementById("score-page").disabled, false);
  assert.equal(stored.pgGenre, 0);
  assert.equal(stored.pgSensitivity, 1);
});

test("a page share sets the toolbar badge for that tab", () => {
  let listener;
  const badges = [];
  const chromeApi = {
    runtime: { onMessage: { addListener(fn) { listener = fn; } } },
    action: {
      setBadgeText(details) { badges.push({ kind: "text", ...details }); },
      setBadgeBackgroundColor(details) { badges.push({ kind: "color", ...details }); },
      setTitle(details) { badges.push({ kind: "title", ...details }); },
    },
  };
  listenWorker(chromeApi, fetch);
  listener({ type: "page-badge", percent: 67 }, { tab: { id: 4 } }, () => {});
  assert.equal(badges[0].text, "AI");
  assert.equal(badges[0].tabId, 4);
  assert.equal(badges[1].color, "#8a6a00");
  assert.equal(badges[2].title, "ProseGuard Lens AI Assisted");
  listener({ type: "page-badge", percent: null }, { tab: { id: 4 } }, () => {});
  assert.equal(badges[3].text, "");
  assert.equal(badges[5].title, "ProseGuard Lens");
  listener({ type: "page-badge", percent: null, reason: "not enough to score" }, { tab: { id: 4 } }, () => {});
  assert.equal(badges[6].text, "");
  assert.equal(badges[8].title, "ProseGuard Lens not enough to score");
  listener({ type: "page-badge", percent: null, reason: "rate limit" }, { tab: { id: 4 } }, () => {});
  assert.equal(badges[9].text, "");
  assert.equal(badges[11].title, "ProseGuard Lens rate limit");
  listener({ type: "page-badge", percent: 0, confidence: 0.92 }, { tab: { id: 4 } }, () => {});
  assert.equal(badges[12].text, "92%");
  assert.equal(badges[13].color, "#1e7a3a");
  assert.equal(badges[14].title, "ProseGuard Lens Human Written 92% confidence");
  listener({ type: "page-badge", percent: 100, confidence: 0.986 }, { tab: { id: 4 } }, () => {});
  assert.equal(badges[15].text, "99%");
  assert.equal(badges[17].title, "ProseGuard Lens AI Generated 99% confidence");
});

test("the worker tells open pages when the scan mode changes", async () => {
  const stored = { scanMode: "automatic" };
  const sent = [];
  let onMessage;
  let onChanged;
  const chromeApi = memoryChrome(stored);
  chromeApi.runtime = {
    onMessage: { addListener(fn) { onMessage = fn; } },
  };
  chromeApi.storage.onChanged = { addListener(fn) { onChanged = fn; } };
  chromeApi.tabs = {
    query(query, callback) {
      assert.deepEqual(query.url, ["http://*/*", "https://*/*"]);
      callback([{ id: 4 }, { id: 9 }]);
    },
    sendMessage(id, message, callback) {
      sent.push({ id, message });
      if (callback) callback();
    },
  };
  listenWorker(chromeApi, fetch);
  const state = await new Promise((resolve) => {
    const pending = onMessage({ type: "auto-scan-state" }, {}, resolve);
    assert.equal(pending, true);
  });
  assert.deepEqual(state, { enabled: true, extension: true });
  stored.scanMode = "manual";
  onChanged({ scanMode: { newValue: "manual" } }, "local");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent, [
    { id: 4, message: { type: "auto-scan", enabled: false, extension: true } },
    { id: 9, message: { type: "auto-scan", enabled: false, extension: true } },
  ]);
  sent.length = 0;
  stored.scanMode = "off";
  onChanged({ scanMode: { newValue: "off" } }, "local");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent, [
    { id: 4, message: { type: "auto-scan", enabled: false, extension: false } },
    { id: 9, message: { type: "auto-scan", enabled: false, extension: false } },
  ]);
  sent.length = 0;
  onChanged({ unrelated: { newValue: 1 } }, "local");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(sent.length, 0);
});

test("formatResult never prints a failed call as score 0", () => {
  assert.equal(formatResult({ kind: "score", ai: 0.91 }), "91% AI");
  assert.equal(formatResult({ kind: "score", ai: 0.25 }), "75% Human");
  assert.equal(formatResult({ kind: "score", ai: 0 }), "100% Human");
  assert.equal(formatResult({ kind: "score", ai: 0, verdict: "Human" }), "Human Written");
  assert.equal(formatResult({ kind: "score", ai: 0, confidence: 0.92, verdict: "Human" }), "Human Written 92% confidence");
  assert.equal(formatResult({ kind: "score", ai: 0, confidence: 0.937, verdict: "Human" }), "Human Written 94% confidence");
  assert.equal(formatResult({ kind: "score", ai: 1, confidence: 0.986, verdict: "AI" }), "AI Generated 99% confidence");
  assert.equal(formatResult({ kind: "unavailable", reason: "http 500" }), "unavailable");
  assert.equal(formatResult({ kind: "reason", reason: "not enough to score" }), "not enough to score");
});

test("the popup prints a short passage in grey", () => {
  const dom = new JSDOM("<p id=\"result\"></p>");
  const node = dom.window.document.getElementById("result");
  showResult(node, { kind: "reason", reason: "not enough to score" });
  assert.equal(node.textContent, "not enough to score");
  assert.equal(node.style.color, "rgb(51, 51, 51)");
  showResult(node, { kind: "unavailable", reason: "http 500" });
  assert.equal(node.textContent, "unavailable");
  assert.equal(node.style.color, "rgb(51, 51, 51)");
  assert.equal(node.textContent.includes("0"), false);
});

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

test("the popup explains itself and has no passage box", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "src", "popup.html"), "utf8");
  assert.equal(html.includes('id="passage"'), false);
  assert.equal(html.includes("score-passage"), false);
  const dom = popupDom();
  const document = dom.window.document;
  bindPopup(document, memoryChrome({}));
  const about = document.getElementById("about");
  assert.equal(about.hidden, true);
  assert.match(about.textContent, /75% Human/);
  assert.match(about.textContent, /Human Written 92% confidence/);
  assert.match(about.textContent, /AI Generated 99% confidence/);
  assert.match(about.textContent, /Advanced/);
  assert.match(about.textContent, /not enough to score/);
  assert.match(about.textContent, /Manual is the default/);
  assert.match(about.textContent, /48 passages a minute/);
  assert.match(about.textContent, /ProseGuard/);
  assert.equal(html.includes('id="endpoint"'), false);
  assert.equal(html.includes('id="pg-genre"'), true);
  assert.match(about.textContent, /Andrew Ragusa/);
  document.getElementById("about-open").click();
  assert.equal(document.getElementById("panel").hidden, true);
  assert.equal(about.hidden, false);
  assert.equal(document.getElementById("about-open").hidden, true);
  document.getElementById("about-back").click();
  assert.equal(document.getElementById("panel").hidden, false);
  assert.equal(about.hidden, true);
});

test("turning ProseGuard Lens off stores the mode and does not scan", async () => {
  const stored = { scanMode: "manual" };
  const chromeApi = memoryChrome(stored);
  const sent = [];
  chromeApi.tabs = {
    query(_query, callback) { callback([{ id: 4, url: "https://example.com/" }]); },
    sendMessage(tabId, message) {
      sent.push({ tabId, message });
      return Promise.resolve({ passages: 1, percent: 20 });
    },
  };
  chromeApi.scripting = {
    executeScript(details) {
      if (details.func) return Promise.resolve([{ result: true }]);
      return Promise.resolve([]);
    },
    insertCSS() { return Promise.resolve(); },
  };
  const dom = popupDom();
  const document = dom.window.document;
  bindPopup(document, chromeApi);
  assert.equal(document.querySelector('input[name="scan"][value="manual"]').checked, true);
  assert.equal(document.getElementById("score-page").disabled, false);
  assert.equal(document.getElementById("off-note").hidden, true);
  chooseScan(document, dom.window, "off");
  assert.equal(stored.scanMode, "off");
  assert.equal(stored.enabled, false);
  assert.equal(document.getElementById("tagline").textContent, "Off. Pages are left alone.");
  assert.equal(document.body.classList.contains("is-off"), true);
  assert.equal(document.getElementById("off-note").hidden, false);
  assert.equal(document.getElementById("score-page").disabled, true);
  document.getElementById("score-page").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 0);
});

function popupDom() {
  const html = fs.readFileSync(path.join(__dirname, "..", "src", "popup.html"), "utf8");
  return new JSDOM(html);
}

function memoryChrome(stored) {
  return {
    storage: {
      local: {
        get(_keys, callback) { callback({ ...stored }); },
        set(values, callback) {
          Object.assign(stored, values);
          if (callback) callback();
        },
      },
    },
  };
}


test("genre and sensitivity selections persist", () => {
  const stored = {};
  const dom = popupDom();
  const document = dom.window.document;
  bindPopup(document, memoryChrome(stored));
  assert.equal(document.getElementById("mode-help").textContent, PG_HELP);
  const genre = document.getElementById("pg-genre");
  genre.value = "3";
  genre.dispatchEvent(new dom.window.Event("change"));
  const sensitivity = document.getElementById("pg-sensitivity");
  sensitivity.value = "2";
  sensitivity.dispatchEvent(new dom.window.Event("change"));
  assert.equal(stored.pgGenre, 3);
  assert.equal(stored.pgSensitivity, 2);

  const dom2 = popupDom();
  const document2 = dom2.window.document;
  bindPopup(document2, memoryChrome(stored));
  assert.equal(document2.getElementById("pg-genre").value, "3");
  assert.equal(document2.getElementById("pg-sensitivity").value, "2");
});

function pageChrome(ready) {
  const calls = [];
  return {
    calls,
    chromeApi: {
      scripting: {
        executeScript(details) {
          calls.push(details);
          if (details.func) return Promise.resolve([{ result: ready }]);
          return Promise.resolve([]);
        },
        insertCSS(details) {
          calls.push(details);
          return Promise.resolve();
        },
      },
      tabs: {
        sendMessage(tabId, message) {
          calls.push({ tabId, message });
          return Promise.resolve({ passages: 2 });
        },
      },
    },
  };
}

test("score this page injects the content script when the tab has none", async () => {
  const { calls, chromeApi } = pageChrome(false);
  const outcome = await scoreThisPage(chromeApi, { id: 7, url: "https://example.com/story" });
  assert.equal(outcome, null);
  assert.equal(typeof calls[0].func, "function");
  assert.equal(calls[0].func(), false);
  assert.deepEqual(calls[1].files, ["src/extract.js", "src/marks.js", "src/trace.js", "src/content.js"]);
  assert.equal(calls[1].target.tabId, 7);
  assert.deepEqual(calls[2].files, ["src/overlay.css"]);
  assert.equal(calls[2].target.tabId, 7);
  assert.deepEqual(calls[3], { tabId: 7, message: { type: "scan" } });
});

test("score this page leaves an already injected tab alone", async () => {
  const { calls, chromeApi } = pageChrome(true);
  const outcome = await scoreThisPage(chromeApi, { id: 7, url: "http://127.0.0.1:8000/article.html" });
  assert.equal(outcome, null);
  assert.equal(calls.length, 2);
  assert.equal(typeof calls[0].func, "function");
  assert.equal(Object.hasOwn(calls[1], "message"), true);
});

test("score this page reports an empty article and a page it cannot script", async () => {
  const { chromeApi } = pageChrome(true);
  chromeApi.tabs.sendMessage = () => Promise.resolve({ passages: 0 });
  const empty = await scoreThisPage(chromeApi, { id: 7, url: "https://example.com/" });
  assert.equal(empty.reason, "no passages");

  let sent = false;
  const blocked = await scoreThisPage({
    tabs: {
      sendMessage() { sent = true; return Promise.resolve({ passages: 1 }); },
    },
  }, { id: 1, url: "chrome://newtab/" });
  assert.equal(blocked.reason, "this page cannot be scored");
  assert.equal(sent, false);

  const missing = await scoreThisPage({
    scripting: {
      executeScript(details) {
        if (details.func) return Promise.resolve([{ result: false }]);
        return Promise.resolve([]);
      },
      insertCSS() { return Promise.resolve(); },
    },
    tabs: {
      sendMessage() {
        return Promise.reject(new Error("Could not establish connection. Receiving end does not exist."));
      },
    },
  }, { id: 7, url: "https://example.com/" });
  assert.equal(missing.reason, "this page cannot be scored");
});

test("Score this page scans the active tab and shows a page it cannot score", async () => {
  const stored = {};
  const chromeApi = memoryChrome(stored);
  const sent = [];
  let releaseScan;
  const scanGate = new Promise((resolve) => { releaseScan = resolve; });
  let tab = { id: 4, url: "https://example.com/" };
  chromeApi.tabs = {
    query(_query, callback) { callback([tab]); },
    sendMessage(tabId, message) {
      sent.push({ tabId, message });
      return scanGate.then(() => ({ passages: 3, percent: 25 }));
    },
  };
  chromeApi.scripting = {
    executeScript(details) {
      if (details.func) return Promise.resolve([{ result: true }]);
      return Promise.resolve([]);
    },
    insertCSS() { return Promise.resolve(); },
  };
  const dom = popupDom();
  const document = dom.window.document;
  bindPopup(document, chromeApi);
  const button = document.getElementById("score-page");
  button.click();
  button.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, [{ tabId: 4, message: { type: "scan" } }]);
  const pending = document.getElementById("result");
  assert.equal(pending.classList.contains("waiting"), true);
  assert.equal(pending.textContent, "Scoring");
  releaseScan();
  await scanGate;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(document.getElementById("result").classList.contains("waiting"), false);
  assert.equal(document.getElementById("result").textContent, "75% Human");

  tab = { id: 5, url: "chrome://extensions/" };
  button.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(document.getElementById("result").textContent, "this page cannot be scored");
  assert.equal(sent.length, 1);
});

test("a short page keeps the corner badge", async () => {
  const listeners = [];
  const messages = [];
  const marks = require("../src/marks.js");
  const { collect } = require("../src/extract.js");
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "content.js"), "utf8");
  const dom = new JSDOM("<!doctype html><body><article><p>Hi there, this line is long enough to collect as a passage.</p></article></body>");
  const document = dom.window.document;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  const context = {
    chrome: {
      runtime: {
        onMessage: { addListener(fn) { listeners.push(fn); } },
        sendMessage(message) {
          messages.push(message);
          if (message.type === "auto-scan-state") return Promise.resolve({ enabled: true, extension: true });
          if (message.type === "score-passages") {
            return Promise.resolve(message.texts.map(() => ({ kind: "reason", reason: "not enough to score" })));
          }
          return Promise.resolve();
        },
      },
    },
    document: document,
    AILens: {
      collect: collect,
      paintLikely: marks.paintLikely,
      paintBadge: marks.paintBadge,
      paintSpinner: marks.paintSpinner,
      clearMarks: marks.clearMarks,
      pageShare: marks.pageShare,
      scoreGroups: marks.scoreGroups,
      expandScores: marks.expandScores,
      freshPassages: marks.freshPassages,
      pruneMarks: marks.pruneMarks,
    },
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  const badge = document.getElementById("ai-lens-badge");
  assert.equal(badge.textContent, "not enough to score");
  assert.equal(badge.classList.contains("grey"), true);
  assert.equal(document.querySelector("article").contains(badge), false);
  const published = messages.find((message) => message.type === "page-badge" && message.reason);
  assert.equal(published.percent, null);
  assert.equal(published.reason, "not enough to score");
  assert.equal(listeners.length, 1);
});

test("content script registers one scan listener", async () => {
  const listeners = [];
  const painted = [];
  const messages = [];
  const order = [];
  const { pageShare } = require("../src/marks.js");
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "content.js"), "utf8");
  const context = {
    chrome: {
      runtime: {
        onMessage: { addListener(fn) { listeners.push(fn); } },
        sendMessage(message) {
          messages.push(message);
          order.push(message.type);
          return Promise.resolve([{ kind: "score", ai: 0.2 }]);
        },
      },
    },
    document: {},
    AILens: {
      collect() { return [{ id: "block-0", text: "Hello from the article body.", node: {} }]; },
      paintMarks(_document, passages, results) { painted.push({ passages, results }); },
      pageShare: pageShare,
    },
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  vm.runInContext(code, context);
  assert.equal(listeners.length, 1);
  assert.equal(context.AILens.scanBound, true);
  let replied = null;
  const keep = listeners[0]({ type: "scan" }, {}, (response) => {
    replied = response;
    order.push("response");
  });
  assert.equal(keep, true);
  await new Promise((resolve) => setImmediate(resolve));
  const scored = messages.find((message) => message.type === "score-passages");
  const badge = messages.find((message) => message.type === "page-badge");
  assert.equal(scored.texts[0], "Hello from the article body.");
  assert.equal(badge.percent, 20);
  assert.ok(order.indexOf("response") < order.indexOf("page-badge"));
  assert.equal(replied.passages, 1);
  assert.equal(painted[0].results[0].ai, 0.2);

  context.chrome.runtime.sendMessage = () => Promise.reject(new Error("Could not establish connection. Receiving end does not exist."));
  let failedReply = null;
  listeners[0]({ type: "scan" }, {}, (response) => { failedReply = response; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(failedReply.passages, 1);
  assert.equal(painted[1].results[0].kind, "unavailable");
  assert.equal(Object.hasOwn(painted[1].results[0], "ai"), false);
});

test("a scan is ignored while AI Lens is off", () => {
  const listeners = [];
  const messages = [];
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "content.js"), "utf8");
  const context = {
    chrome: {
      runtime: {
        onMessage: { addListener(fn) { listeners.push(fn); } },
        sendMessage(message) {
          messages.push(message);
          return Promise.resolve();
        },
      },
    },
    document: {
      visibilityState: "visible",
      removeEventListener() {},
    },
    AILens: {
      collect() { return [{ id: "block-0", text: "Hello from the article body.", node: {} }]; },
    },
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  listeners[0]({ type: "auto-scan", enabled: false, extension: false }, {}, () => {});
  let replied = null;
  const keep = listeners[0]({ type: "scan" }, {}, (response) => { replied = response; });
  assert.equal(keep, undefined);
  assert.equal(replied.reason, "ProseGuard Lens is off");
  assert.equal(replied.passages, 0);
  assert.equal(messages.some((message) => message.type === "score-passages"), false);
});

test("a tab stops sending after its passage budget is spent", async () => {
  const pad = " This sentence pads the passage so it is long enough to score locally.";
  const texts = Array.from({ length: 49 }, (_value, index) => "Passage " + index + pad.repeat(3));
  let calls = 0;
  const previous = globalThis.ProseGuardWasm;
  globalThis.ProseGuardWasm = {
    async initWasmEngine() {},
    analyzeArticle() {
      calls += 1;
      return { aiPct: 20, confidencePct: 80, verdict: "human_written" };
    },
  };
  let listener;
  const chromeApi = {
    storage: {
      local: {
        get(_keys, callback) { callback({ scanMode: "manual" }); },
      },
    },
    runtime: { onMessage: { addListener(fn) { listener = fn; } } },
  };
  try {
    listenForScore(chromeApi, async () => { throw new Error("network must not be used"); });
    const first = await new Promise((resolve) => {
      listener({ type: "score-passages", texts: texts }, { tab: { id: 4 } }, resolve);
    });
    assert.equal(first.length, 49);
    assert.equal(first[47].kind, "score");
    assert.equal(first[47].ai, 0.2);
    assert.equal(first[48].reason, "rate limit");
    assert.equal(calls, 48);
    const second = await new Promise((resolve) => {
      listener({ type: "score-passages", texts: ["one more passage that should wait" + pad.repeat(3)] }, { tab: { id: 4 } }, resolve);
    });
    assert.equal(second[0].reason, "rate limit");
    assert.equal(calls, 48);
    const other = await new Promise((resolve) => {
      listener({ type: "score-passages", texts: ["a different tab still has room" + pad.repeat(3)] }, { tab: { id: 9 } }, resolve);
    });
    assert.equal(other[0].kind, "score");
    assert.equal(calls, 49);
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});

test("a capped page keeps its score and names the rate limit", async () => {
  const listeners = [];
  const marks = require("../src/marks.js");
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "content.js"), "utf8");
  const nodeA = { isConnected: true };
  const nodeB = { isConnected: true };
  const context = {
    chrome: {
      runtime: {
        onMessage: { addListener(fn) { listeners.push(fn); } },
        sendMessage(message) {
          if (message.type === "score-passages") {
            return Promise.resolve([
              { kind: "score", ai: 0.25 },
              { kind: "reason", reason: "rate limit" },
            ]);
          }
          return Promise.resolve();
        },
      },
    },
    document: { visibilityState: "visible", addEventListener() {}, removeEventListener() {} },
    AILens: {
      collect() {
        return [
          { id: "a", text: "Alpha passage is long enough to score on its own today.", node: nodeA },
          { id: "b", text: "Beta passage is long enough to score on its own today.", node: nodeB },
        ];
      },
      paintLikely() {},
      pageShare: marks.pageShare,
      scoreLabel: marks.scoreLabel,
    },
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  let replied = null;
  listeners[0]({ type: "scan" }, {}, (response) => { replied = response; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(replied.percent, 25);
  assert.equal(replied.reason, "75% Human, rate limit");
});

test("automatic scanning retries a capped passage after the pause", async () => {
  const listeners = [];
  const messages = [];
  const marks = require("../src/marks.js");
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "content.js"), "utf8");
  let now = 1_000_000;
  const pending = [];
  const node = { isConnected: true };
  const document = {
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
    defaultView: {
      setTimeout(fn, ms) {
        pending.push({ fn: fn, at: now + ms });
        return pending.length;
      },
      clearTimeout(id) {
        if (pending[id - 1]) pending[id - 1].fn = null;
      },
    },
  };
  const context = {
    Date: { now() { return now; } },
    chrome: {
      runtime: {
        onMessage: { addListener(fn) { listeners.push(fn); } },
        sendMessage(message) {
          messages.push(message);
          if (message.type === "auto-scan-state") return Promise.resolve({ enabled: true, extension: true });
          if (message.type === "score-passages") {
            return Promise.resolve(message.texts.map(() => ({ kind: "reason", reason: "rate limit" })));
          }
          return Promise.resolve();
        },
      },
    },
    document: document,
    AILens: {
      collect() { return [{ id: "block-0", text: "Hello from the article body.", node: node }]; },
      freshPassages: marks.freshPassages,
      paintLikely() {},
      pageShare() { return { percent: null }; },
    },
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  const sent = () => messages.filter((message) => message.type === "score-passages").length;
  assert.equal(sent(), 1);
  assert.equal(pending.length, 1);
  now += 15000;
  const due = pending.filter((item) => item.fn && item.at <= now);
  due.forEach((item) => item.fn());
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent(), 2);
});

test("automatic scanning pauses after a rate limit", async () => {
  const listeners = [];
  const messages = [];
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "content.js"), "utf8");
  const document = {
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
  };
  const context = {
    chrome: {
      runtime: {
        onMessage: { addListener(fn) { listeners.push(fn); } },
        sendMessage(message) {
          messages.push(message);
          if (message.type === "auto-scan-state") return Promise.resolve({ enabled: true, extension: true });
          if (message.type === "score-passages") {
            return Promise.resolve(message.texts.map(() => ({ kind: "reason", reason: "rate limit" })));
          }
          return Promise.resolve();
        },
      },
    },
    document: document,
    AILens: {
      collect() { return [{ id: "block-0", text: "Hello from the article body.", node: {} }]; },
    },
  };
  vm.createContext(context);
  vm.runInContext(code, context);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  const sent = () => messages.filter((message) => message.type === "score-passages").length;
  assert.equal(sent(), 1);
  listeners[0]({ type: "auto-scan", enabled: true, extension: true }, {}, () => {});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent(), 1);
});

test("a handler rejection still answers the page", async () => {
  let listener;
  const chromeApi = {
    storage: {
      local: {
        get() { throw new Error("storage down"); },
      },
    },
    runtime: {
      onMessage: { addListener(fn) { listener = fn; } },
    },
  };
  listenForScore(chromeApi, fetch);
  let replied = null;
  const keep = listener({ type: "score-passages", texts: ["alpha passage"] }, {}, (results) => {
    replied = results;
  });
  assert.equal(keep, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(replied.length, 1);
  assert.equal(replied[0].kind, "unavailable");
  assert.equal(Object.hasOwn(replied[0], "ai"), false);
});

test("a rejected local score still answers the popup", async () => {
  const previous = globalThis.ProseGuardWasm;
  globalThis.ProseGuardWasm = {
    async initWasmEngine() {},
    analyzeArticle() { throw new Error("engine down"); },
  };
  let listener;
  const chromeApi = {
    storage: {
      local: {
        get(_keys, callback) { callback({ scanMode: "manual" }); },
      },
    },
    runtime: {
      onMessage: { addListener(fn) { listener = fn; } },
    },
  };
  try {
    listenForScore(chromeApi, async () => { throw new Error("network must not be used"); });
    const pad = " This sentence pads the passage so it is long enough to score locally.";
    let replied = null;
    const keep = listener(
      { type: "score-passages", texts: ["alpha passage" + pad.repeat(3), "beta passage" + pad.repeat(3)] },
      {},
      (results) => { replied = results; }
    );
    assert.equal(keep, true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(replied.length, 2);
    assert.equal(replied[0].kind, "unavailable");
    assert.equal(replied[1].kind, "unavailable");
    assert.equal(Object.hasOwn(replied[0], "ai"), false);
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});

test("the local engine scores a page with no network at all", async () => {
  const previous = globalThis.ProseGuardWasm;
  let fetchCalls = 0;
  globalThis.ProseGuardWasm = {
    async initWasmEngine() {},
    analyzeArticle(text) {
      const aiPct = String(text).includes("Second") ? 81 : 20;
      return { aiPct: aiPct, confidencePct: 88, verdict: aiPct > 50 ? "ai_generated" : "human_written" };
    },
  };
  const neverFetch = async () => {
    fetchCalls += 1;
    throw new Error("network must not be used");
  };
  try {
    const pad = " This sentence pads the passage so it is long enough to score locally.";
    const scored = await handleScoreTexts(
      ["First passage here." + pad.repeat(3), "Second passage here." + pad.repeat(3)],
      memoryChrome({}),
      neverFetch
    );
    assert.equal(fetchCalls, 0);
    assert.equal(scored.results[0].ai, 0.2);
    assert.equal(scored.results[1].ai, 0.81);
    assert.equal(scored.results[0].kind, "score");
    assert.equal(scored.results[1].confidence, 0.88);
  } finally {
    globalThis.ProseGuardWasm = previous;
  }
});
