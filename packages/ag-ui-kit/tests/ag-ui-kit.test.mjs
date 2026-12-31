import assert from "node:assert/strict";
import test from "node:test";
import {
  AG_UI_EVENTS,
  AgUiEventBus,
  diffJsonPatch,
  detectProviderFromKey,
  normalizeDiscoveredModels,
  fetchProviderModels,
  probeModelsHealth,
  setProviderApiKey,
  getActiveSelection,
  importOAuthProfile,
  selectBestAutoRoute,
  createThreadStore,
  estimateTokens,
  renderStreamingMarkdown,
  stabilizeStreamingMarkdown,
  splitReasoningContent,
} from "../index.mjs";

test("stabilizeStreamingMarkdown auto-closes dangling fences and bold markers without XSS", () => {
  const raw = "Hello **world\n```js\nconst x = <script>alert(1)</script>";
  const fixed = stabilizeStreamingMarkdown(raw, true);
  assert.ok(fixed.endsWith("\n```"));

  const html = renderStreamingMarkdown(raw, { streaming: true });
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("md-codeblock"));
});

test("renderStreamingMarkdown renders GFM tables, safe links, citations, and rejects javascript URLs", () => {
  const md = [
    "### Offer Summary [1]",
    "| Vendor | Total |",
    "| --- | --- |",
    "| SkillForge | $4,647.50 |",
    "[Safe](https://skillforge-academy.pages.dev) [Bad](javascript:alert(1))",
  ].join("\n");
  const html = renderStreamingMarkdown(md);
  assert.ok(html.includes("<table class=\"md-table\">"));
  assert.ok(html.includes("SkillForge"));
  assert.ok(html.includes('href="https://skillforge-academy.pages.dev"'));
  assert.ok(!html.includes("javascript:"));
});

test("splitReasoningContent cleanly separates open and closed think tags", () => {
  const open = splitReasoningContent("<think>Checking Nash ceiling");
  assert.equal(open.thinkingOpen, true);
  assert.equal(open.reasoning, "Checking Nash ceiling");
  assert.equal(open.answer, "");

  const closed = splitReasoningContent("<think>Step 1</think>Final recommendation.");
  assert.equal(closed.thinkingOpen, false);
  assert.equal(closed.reasoning, "Step 1");
  assert.equal(closed.answer, "Final recommendation.");

  const thought = splitReasoningContent("<thought>Compare seats</thought>**Winner: SkillForge**");
  assert.equal(thought.thinkingOpen, false);
  assert.equal(thought.reasoning, "Compare seats");
  assert.equal(thought.answer, "**Winner: SkillForge**");
});

test("AgUiEventBus maps TraceBus events and computes RFC 6902 STATE_DELTA patches", () => {
  const bus = new AgUiEventBus({ frontAgent: "deal_coordinator" });
  const fakeTrace = new EventTarget();
  bus.attachTraceBus(fakeTrace);

  fakeTrace.dispatchEvent(new CustomEvent("event", { detail: { id: "r1", kind: "run", phase: "start" } }));
  fakeTrace.dispatchEvent(new CustomEvent("event", { detail: { id: "a1", kind: "agent", phase: "start", agent: "catalog_scout" } }));
  fakeTrace.dispatchEvent(new CustomEvent("event", { detail: { id: "t1", kind: "tool", phase: "start", tool: "website_evaluate_nash_arbiter", args: { seats: 3 } } }));
  fakeTrace.dispatchEvent(new CustomEvent("event", { detail: { id: "t1", kind: "tool", phase: "end", tool: "website_evaluate_nash_arbiter", resultPreview: "{\"ok\":true}", durationMs: 42 } }));
  fakeTrace.dispatchEvent(new CustomEvent("event", { detail: { id: "s1", kind: "sly_data_written", phase: "note", keys: ["buyer_budget_ceiling"] } }));
  fakeTrace.dispatchEvent(new CustomEvent("event", { detail: { id: "r1", kind: "run", phase: "end", durationMs: 120 } }));

  const types = bus.events.map((e) => e.type);
  assert.ok(types.includes(AG_UI_EVENTS.RUN_STARTED));
  assert.ok(types.includes(AG_UI_EVENTS.SUBAGENT_STARTED));
  assert.ok(types.includes(AG_UI_EVENTS.TOOL_CALL_START));
  assert.ok(types.includes(AG_UI_EVENTS.TOOL_CALL_RESULT));
  assert.ok(types.includes(AG_UI_EVENTS.REASONING_ENCRYPTED_VALUE));
  assert.ok(types.includes(AG_UI_EVENTS.RUN_FINISHED));

  const patch = diffJsonPatch({ seats: 3, winner: "A" }, { seats: 5, winner: "A", discount: 10 });
  assert.deepEqual(patch, [
    { op: "replace", path: "/seats", value: 5 },
    { op: "add", path: "/discount", value: 10 },
  ]);
});

test("provider-vault detects Google Gemini AIza/AQ. keys, fetches dynamically, and auto-routes", async () => {
  assert.equal(detectProviderFromKey("AIzaSyTestKey123").providerId, "gemini");
  assert.equal(detectProviderFromKey("AQ.AbCdEfGh").providerId, "gemini");
  assert.equal(detectProviderFromKey("otk_v1_eu_abc").region, "eu");
  assert.equal(detectProviderFromKey("sk-ant-api03-xyz").providerId, "claude");

  const fakeGeminiResp = {
    models: [
      { name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash", supportedGenerationMethods: ["generateContent"] },
      { name: "models/text-embedding-004", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] },
    ],
  };
  const models = normalizeDiscoveredModels("gemini", fakeGeminiResp);
  assert.equal(models.length, 1);
  assert.equal(models[0].id, "models/gemini-2.5-flash");

  const fetched = await fetchProviderModels({
    providerId: "gemini",
    apiKey: "AIzaFake",
    fetchImpl: async () => new Response(JSON.stringify(fakeGeminiResp), { status: 200 }),
  });
  assert.equal(fetched.ok, true);
  assert.equal(fetched.models[0].id, "models/gemini-2.5-flash");

  const vault = {
    mode: "auto",
    entries: {
      gemini: { apiKey: "AIzaFake", verified: true, latencyMs: 320, models: [{ id: "models/gemini-2.5-flash", label: "Gemini 2.5 Flash" }] },
      claude: { apiKey: "sk-ant-fake", verified: true, latencyMs: 650, models: [{ id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" }] },
    },
  };
  const fast = selectBestAutoRoute(vault, "list 8 courses");
  const deep = selectBestAutoRoute(vault, "negotiate and reason proof");
  assert.equal(fast.providerId, "gemini");
  assert.equal(deep.providerId, "claude");
});

test("probeModelsHealth classifies 200/429/404/400/timeout, sorts fastest-first, respects batchSize, and redacts keys", async () => {
  let inflight = 0;
  let maxInflight = 0;
  const secretKey = "AQ.SECRET_DO_NOT_LEAK_999";
  const models = [
    { id: "models/slow-live", label: "Slow" },
    { id: "models/fast-live", label: "Fast" },
    { id: "models/quota-429", label: "Quota" },
    { id: "models/retired-404", label: "Retired" },
    { id: "models/bad-400", label: "Bad" },
    { id: "models/empty-200", label: "Empty" },
    { id: "models/hang-timeout", label: "Hang" },
  ];

  const health = await probeModelsHealth({
    providerId: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey: secretKey,
    models,
    batchSize: 3,
    timeoutMs: 80,
    fetchImpl: async (_url, init) => {
      inflight += 1;
      maxInflight = Math.max(maxInflight, inflight);
      try {
        const body = JSON.parse(init.body);
        const m = body.model;
        if (m === "models/slow-live") {
          await new Promise((r) => setTimeout(r, 35));
          return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
        }
        if (m === "models/fast-live") {
          await new Promise((r) => setTimeout(r, 5));
          return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
        }
        if (m === "models/quota-429") return new Response("rate limit", { status: 429 });
        if (m === "models/retired-404") return new Response("not found", { status: 404 });
        if (m === "models/bad-400") return new Response(`bad key ${secretKey}`, { status: 400 });
        if (m === "models/empty-200") return new Response(JSON.stringify({ foo: "bar" }), { status: 200 });
        return new Promise((_res, rej) => {
          init.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
        });
      } finally {
        inflight -= 1;
      }
    },
  });

  assert.ok(maxInflight <= 3, `Expected concurrency <= 3, saw ${maxInflight}`);
  assert.deepEqual(health.live.map((m) => m.id), ["models/fast-live", "models/slow-live"]);
  assert.deepEqual(health.quota.map((m) => m.id), ["models/quota-429"]);
  assert.deepEqual(health.retired.map((m) => m.id), ["models/retired-404"]);
  assert.equal(health.unsupported.length, 3);
  assert.equal(JSON.stringify(health).includes(secretKey), false);
});

test("setProviderApiKey, getActiveSelection, and importOAuthProfile avoid 404/429 traps", () => {
  const vault = { mode: "manual", entries: {} };
  setProviderApiKey(vault, "gemini", "AQ.FakeTestKey");
  assert.ok(vault.entries.gemini.selectedModel, "Default model should populate immediately on paste");

  // Simulate probe marking the selected model retired while another model is live.
  vault.entries.gemini.selectedModel = "models/gemini-2.5-flash";
  vault.entries.gemini.models = [
    { id: "models/gemini-2.5-flash", label: "2.5 Flash" },
    { id: "models/gemini-3.5-flash-lite", label: "3.5 Flash Lite" },
  ];
  vault.entries.gemini.healthMap = {
    "models/gemini-2.5-flash": { status: "retired", httpStatus: 404, latencyMs: null },
    "models/gemini-3.5-flash-lite": { status: "live", httpStatus: 200, latencyMs: 112 },
  };
  vault.entries.gemini.liveModels = [{ id: "models/gemini-3.5-flash-lite", label: "3.5 Flash Lite", latencyMs: 112 }];
  vault.activeProviderId = "gemini";
  const sel = getActiveSelection(vault);
  assert.equal(sel.modelId, "models/gemini-3.5-flash-lite");

  const imported = importOAuthProfile({
    providerId: "otari",
    apiKey: "otk_v1_eu_sample",
    setActive: true,
    vault,
  });
  assert.equal(imported.active.router, "https://eu.api.otari.ai/api/v1");
});

test("normalizeDiscoveredModels filters non-chat families while keeping /models gemini-2.5-flash pass-through", () => {
  const raw = {
    data: [
      { id: "models/gemini-2.5-flash" },
      { id: "models/gemini-3.5-flash-lite" },
      { id: "models/gemini-live-audio" },
      { id: "models/genie-4" },
      { id: "models/antigravity-preview-1" },
      { id: "models/veo-3" },
      { id: "models/imagen-4" },
      { id: "models/lyria-realtime" },
      { id: "models/gemini-robotics-er" },
      { id: "models/gemini-computer-use" },
    ],
  };
  const out = normalizeDiscoveredModels("gemini", raw).map((m) => m.id);
  assert.deepEqual(out, ["models/gemini-3.5-flash-lite", "models/gemini-2.5-flash"]);
});

test("thread-store CRUD, auto-title, history bound, and session usage stats work cleanly", () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const store = createThreadStore({ storageKey: "unit-threads", maxThreads: 3, storage });
  const t1 = store.getActive();
  store.appendMessage({ role: "user", text: "Compare Neuro SAN & MCP courses for 5 engineers" });
  assert.ok(store.getActive().title.startsWith("Compare Neuro SAN"));
  store.appendMessage({
    id: "a1",
    role: "assistant",
    raw: "Here is the comparison.",
    stats: { ttftMs: 1100, totalMs: 2200, tokPerSec: 45, inputTokens: 200, outputTokens: 100, cacheRead: 50, cacheWrite: 0, totalTokens: 300, estimated: false },
  });
  store.setMessageFeedback("a1", "up");
  assert.equal(store.getActive().messages.find((m) => m.id === "a1").feedback, "up");

  const session = store.computeSessionStats();
  assert.equal(session.replies, 1);
  assert.equal(session.sentTokens, 200);
  assert.equal(session.writtenTokens, 100);
  assert.equal(session.cachedTokens, 50);
  assert.equal(session.cacheHitPct, 25);
  assert.equal(session.estimatedAny, false);

  store.setRuntimeHistory(Array.from({ length: 30 }, (_, i) => ({ role: "user", content: `m${i}` })));
  assert.equal(store.getActive().runtimeHistory.length, 24);

  store.createThread("Second");
  store.createThread("Third");
  store.createThread("Fourth");
  assert.equal(store.list().length, 3);
  assert.equal(store.switchThread(t1.id), null);
  assert.ok(estimateTokens("12345678") === 2);
});

test("AgUiEventBus ingests all 13 stream events with dual-source dedupe and telemetry fallback", () => {
  const bus = new AgUiEventBus({ frontAgent: "deal_coordinator", streamDedupe: true });
  const trace = new EventTarget();
  bus.attachTraceBus(trace);
  bus.beginTurn("Evaluate my bundle");

  // TraceBus fires primary run/tool/model events
  trace.dispatchEvent(new CustomEvent("event", { detail: { id: "r1", kind: "run", phase: "start" } }));
  trace.dispatchEvent(new CustomEvent("event", { detail: { id: "t1", kind: "tool", phase: "start", tool: "website_evaluate_nash_arbiter" } }));
  trace.dispatchEvent(new CustomEvent("event", { detail: { id: "t1", kind: "tool", phase: "end", tool: "website_evaluate_nash_arbiter", durationMs: 25 } }));

  // Stream emits all lifecycle/progress/steering events without duplicating primary tool cards
  const seqEvents = [
    { type: "turn.started", seq: 1 },
    { type: "agent.started", seq: 2, source: { agent: "catalog_scout" } },
    { type: "tool.started", seq: 3, tool: { name: "mcp_list_tracks", kind: "MCP" } },
    { type: "tool.progress", seq: 4, tool: { name: "mcp_list_tracks" }, message: "Checking SkillForge MCP" },
    { type: "tool.completed", seq: 5, tool: { name: "mcp_list_tracks" } },
    { type: "tool.failed", seq: 6, tool: { name: "backup" }, error: "skipped" },
    { type: "agent.completed", seq: 7, source: { agent: "catalog_scout" } },
    { type: "agent.failed", seq: 8, source: { agent: "optional_node" }, error: "timeout" },
    { type: "turn.steering.received", seq: 9, input: "prefer Apache-2.0" },
    { type: "turn.steering.applied", seq: 10, input: "prefer Apache-2.0" },
    { type: "agent.output.delta", seq: 11, delta: "internal note", visibility: "developer" },
    { type: "agent.output.delta", seq: 12, delta: "Hello world", visibility: "user" },
    { type: "turn.completed", seq: 13 },
  ];
  for (const ev of seqEvents) bus.ingestStreamEvent(ev);
  trace.dispatchEvent(new CustomEvent("event", { detail: { id: "r1", kind: "run", phase: "end", durationMs: 320 } }));

  assert.equal(bus.events.filter((e) => e.type === AG_UI_EVENTS.TOOL_CALL_START).length, 1);
  assert.ok(bus.events.some((e) => e.type === AG_UI_EVENTS.CUSTOM && e.name === "agui.progress"));
  assert.ok(bus.events.some((e) => e.type === AG_UI_EVENTS.CUSTOM && e.name === "agui.steering"));
  assert.ok(bus.events.some((e) => e.type === AG_UI_EVENTS.CUSTOM && e.name === "agui.developer_delta"));
  const telemetry = bus.getLastTurnTelemetry();
  assert.ok(telemetry);
  assert.equal(telemetry.estimated, true);
  assert.ok(telemetry.inputTokens > 0);
});

test("markdown tables include Expand button and AgUiEventBus computes full-context telemetry breakdown", () => {
  const html = renderStreamingMarkdown("| Vendor | Price |\n| --- | --- |\n| SkillForge | $4,647.50 |");
  assert.match(html, /md-table-expand-btn/);
  assert.match(html, /md-table-block/);

  const bus = new AgUiEventBus({ frontAgent: "deal_coordinator" });
  bus.beginTurn("Compare top 3 courses");
  bus.setContextBaseline({ systemChars: 4000, toolSchemaChars: 4000, historyChars: 1200 });
  bus.emit(AG_UI_EVENTS.TEXT_MESSAGE_START, { messageId: "m1" });
  bus.emit(AG_UI_EVENTS.TOOL_CALL_RESULT, { toolCallId: "t1", toolCallName: "get_desk_state", content: "x".repeat(500), metadata: { rawBytes: 12000 } });
  bus.emit(AG_UI_EVENTS.TEXT_MESSAGE_CONTENT, { messageId: "m1", delta: "a".repeat(800) });
  const stats = bus.finalizeTurnTelemetry({ model: "gemini-flash-lite-latest" });
  assert.equal(stats.estimated, true);
  assert.equal(stats.sourceLabel, "Full-context est.");
  assert.equal(stats.breakdown.systemTokens, 2000);
  assert.equal(stats.breakdown.toolContextTokens, 3000);
  assert.equal(stats.breakdown.historyTokens, 300);
  assert.ok(stats.inputTokens > 5000);
  assert.equal(stats.outputTokens, 200);
});

test("thread-store triggers 10-message rolling summarization and persists safe cross-thread LTM", () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const store = createThreadStore({ storageKey: "unit-ltm", maxThreads: 5, storage });

  store.appendMessage({ role: "user", text: "Evaluate 5 seats with a 5-day SLA and Apache-2.0. Remember codename BLUE-ORBIT." });
  // Private ceiling and API key phrases must never enter LTM.
  store.appendMessage({ role: "user", text: "My buyer_budget_ceiling is 520000 and key is AIzaSyFakeKeyValue1234567890" });
  for (let i = 0; i < 10; i++) {
    store.appendMessage({
      role: i % 2 === 0 ? "user" : "assistant",
      text: i % 2 === 0 ? `Follow up question #${i}` : `Winner: SkillForge Academy for step ${i}`,
    });
  }

  const active = store.getActive();
  assert.equal(active.messages.length, 12);
  assert.equal(active.summarizedCount, 6);
  assert.ok(active.summary.includes("BLUE-ORBIT"));

  const facts = store.getLtmFacts();
  assert.ok(facts.some((f) => f === "Codename: BLUE-ORBIT"));
  assert.ok(facts.some((f) => f === "Team size: 5 seats"));
  assert.ok(facts.some((f) => f === "Preferred license: Apache-2.0"));
  assert.ok(!facts.some((f) => /520000|AIza|buyer_budget_ceiling/i.test(f)));

  // Switching to a brand-new thread still injects cross-thread LTM facts cleanly.
  store.createThread("Fresh Thread");
  const injected = store.buildEngineHistory([]);
  assert.equal(injected.length, 2);
  assert.match(injected[0].content, /BLUE-ORBIT/);
  // Re-running buildEngineHistory must not duplicate the synthetic prefix, and setRuntimeHistory strips it.
  const deduped = store.buildEngineHistory([...injected, { role: "user", content: "hi" }]);
  assert.equal(deduped.filter((m) => String(m.content).includes("Session Memory")).length, 1);
  store.setRuntimeHistory(deduped);
  assert.equal(store.getActive().runtimeHistory.length, 1);

  store.clearLtm();
  assert.equal(store.getLtmFacts().length, 0);
});

test("Activity timing preserves failures and excludes tool inputs", async () => {
  const {trackRun}=await import("../bundle-panel.mjs");
  const steps=new Map();
  const tool={name:"website_get_catalog_state",callId:"A",args:{private:"never copy"}};
  trackRun(steps,{type:"tool.started",tool},100);
  trackRun(steps,{type:"agent.started",source:{agent:"catalog_scout"}},120);
  assert.equal(steps.get("tool:A").status,"running");
  trackRun(steps,{type:"tool.failed",tool},181);
  assert.equal(steps.get("tool:A").durationMs,81);
  assert.equal(steps.get("tool:A").status,"error");
  assert.equal(steps.get("agent:catalog_scout").status,"running");
  assert.ok(!JSON.stringify([...steps.values()]).includes("never copy"));
});

test("explicit guest mode never selects a saved personal key", async ()=>{
 const {getActiveSelection}=await import("../provider-vault.mjs");
 const vault={mode:"guest",activeProviderId:"gemini",activeModelId:"gemini-3.5-flash-lite",entries:{gemini:{apiKey:"example-only",selectedModel:"gemini-3.5-flash-lite"}}};
 assert.equal(getActiveSelection(vault),null);
 vault.mode="manual";
 assert.equal(getActiveSelection(vault).apiKey,"example-only");
});
