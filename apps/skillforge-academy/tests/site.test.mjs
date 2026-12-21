import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { buildToolTable, dispatchToolCall } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { agentPresentationContext } from "../runtime/cruse.js";
import { handleMcpRequest } from "../functions/mcp.js";
import { StubDocument } from "./stub_document.mjs";
import { StubOption } from "./stub_option.mjs";
import { ScriptedModel } from "./scripted_model.mjs";

const NETWORK_NAME = "skillforge_academy";
const BASE = "http://localhost:8081";
const CALL_BUDGET = 16000;

globalThis.document = StubDocument.fromHtml(
  await readFile(new URL("../index.html", import.meta.url), "utf8"),
  `${BASE}/`
);
globalThis.Option = StubOption;

const { App, initPage } = await import("../app.js");
const { registerActions } = await import("../site-actions.js");
const { registerActions: registerBridgeActions } = await import("../bridge/bridge-actions.js");
const { AssistantMount } = await import("../site.js");

if (!App.page) initPage();

async function loadNetwork() {
  const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  return { config, manifest, network: new AgentNetwork(config, NETWORK_NAME) };
}

test("SkillForge Academy network validates and stays within CALL_BUDGET", async () => {
  const { manifest, network } = await loadNetwork();
  const validation = validateNetwork(network);
  assert.deepEqual(validation.errors, []);

  const registry = new ActionRegistry();
  const scope = { base: BASE, network: NETWORK_NAME };
  await registerActions({ register: registry.register.bind(registry, scope) });

  const ctx = {
    network,
    manifest,
    actions: registry,
    baseOrigin: BASE,
    displayOrigin: new URL(BASE).host,
    trace: new TraceBus(),
    isTop: true,
    frontMan: network.findFrontMan(),
    history: [],
    llm: new ScriptedModel([]),
    confirmWebsiteActions: async () => true,
  };

  const frontSpec = network.getAgentSpec(ctx.frontMan);
  const { toolSchemas } = await buildToolTable(ctx, frontSpec);
  const promptChars = (frontSpec.instructions || "").length + agentPresentationContext(ctx, ctx.frontMan).length;
  const toolChars = JSON.stringify(toolSchemas).length;
  assert.ok(promptChars + toolChars <= CALL_BUDGET, `Budget exceeded: ${promptChars + toolChars}`);
});

test("SkillForge site-actions enforce version lock and isolate provider_hold_ref into sly_data", async () => {
  const { manifest, network } = await loadNetwork();
  const registry = new ActionRegistry();
  const scope = { base: BASE, network: NETWORK_NAME };
  await registerActions({ register: registry.register.bind(registry, scope) });

  const ctx = {
    network,
    manifest,
    actions: registry,
    baseOrigin: BASE,
    displayOrigin: new URL(BASE).host,
    trace: new TraceBus(),
    isTop: true,
    frontMan: network.findFrontMan(),
    history: [],
    llm: new ScriptedModel([]),
    confirmWebsiteActions: async () => true,
    slyData: {},
  };

  const frontTools = (await buildToolTable(ctx, network.getAgentSpec(ctx.frontMan))).toolByName;
  const registrarTools = (await buildToolTable(ctx, network.getAgentSpec("seat_registrar"))).toolByName;

  const stateRes = await dispatchToolCall(ctx, frontTools.get("website_get_catalog_state"), {});
  assert.equal(stateRes.status, "succeeded");
  const firstCohort = stateRes.result.cohorts[0].iso;
  const quoteRes = await dispatchToolCall(ctx, frontTools.get("website_quote_cohort_bundle"), {
    trackId: "sf-mcp-protocol-lab",
    seats: 3,
    includeSandboxAddon: false,
  });
  assert.equal(quoteRes.result.ok, true);

  // Stale expectedVersion must be refused cleanly without mutating holds
  const stale = await dispatchToolCall(ctx, registrarTools.get("website_reserve_cohort_seat"), {
    trackId: "sf-mcp-protocol-lab",
    seats: 3,
    includeSandboxAddon: false,
    cohortDate: firstCohort,
    contactName: "Ada Lovelace",
    contactEmail: "ada@example.org",
    expectedVersion: stateRes.result.version + 99,
    expectedTotalCents: quoteRes.result.quote.askCents,
  });
  assert.equal(stale.status, "succeeded");
  assert.equal(stale.result.ok, false);

  const okHold = await dispatchToolCall(ctx, registrarTools.get("website_reserve_cohort_seat"), {
    trackId: "sf-mcp-protocol-lab",
    seats: 3,
    includeSandboxAddon: false,
    cohortDate: firstCohort,
    contactName: "Ada Lovelace",
    contactEmail: "ada@example.org",
    expectedVersion: stateRes.result.version,
    expectedTotalCents: quoteRes.result.quote.askCents,
  });
  assert.equal(okHold.status, "succeeded");
  assert.equal(okHold.result.ok, true);
  assert.equal(okHold.result.sly_data, undefined);
  assert.ok(ctx.slyData.provider_hold_ref?.startsWith("SF-"));
  assert.ok(AssistantMount.DIALOGS.reserve_cohort_seat);
});

test("SkillForge bridge shares reads publicly and restricts hold_partner_cohort to exact origins", async () => {
  const registry = new ActionRegistry();
  const scope = { base: BASE, network: NETWORK_NAME };
  await registerBridgeActions({ register: registry.register.bind(registry, scope) });
  const entries = [...registry.entries.values()];
  const reads = entries.filter((a) => a.effect === "read");
  const writes = entries.filter((a) => a.effect !== "read");
  assert.equal(reads.length, 2);
  assert.ok(reads.every((a) => a.callerOrigins.includes("*")));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, "hold_partner_cohort");
  assert.equal(writes[0].callerOrigins.includes("*"), false);
});

test("SkillForge Streamable HTTP /mcp handles initialize, tools/list, and SSE tools/call", async () => {
  const initResp = await handleMcpRequest(
    new Request("http://localhost:8081/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    })
  );
  assert.equal(initResp.status, 200);
  const sid = initResp.headers.get("Mcp-Session-Id");
  assert.ok(sid);

  const listResp = await handleMcpRequest(
    new Request("http://localhost:8081/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Mcp-Session-Id": sid },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    })
  );
  const listJson = await listResp.json();
  assert.equal(listJson.result.tools.length, 3);

  const sseResp = await handleMcpRequest(
    new Request("http://localhost:8081/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Mcp-Session-Id": sid,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "compute_bundle_quote", arguments: { trackId: "sf-multiagent-pro", seats: 5, includeSandboxAddon: true } },
      }),
    })
  );
  const sseText = await sseResp.text();
  assert.match(sseText, /notifications\/progress/);
  assert.match(sseText, /quoteDigest/);
});
