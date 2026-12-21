import assert from "node:assert/strict";
import test from "node:test";
import {
  AG_UI_EVENTS,
  AgUiEventBus,
  diffJsonPatch,
  detectProviderFromKey,
  normalizeDiscoveredModels,
  fetchProviderModels,
  selectBestAutoRoute,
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
