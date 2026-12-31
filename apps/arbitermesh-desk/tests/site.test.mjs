import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, allowedFromDownstreamSly, filterSlyData, validateNetwork } from "../runtime/kernel.js";
import { buildToolTable, dispatchToolCall } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { agentPresentationContext } from "../runtime/cruse.js";
import { StubDocument } from "./stub_document.mjs";
import { StubOption } from "./stub_option.mjs";
import { ScriptedModel } from "./scripted_model.mjs";
import { detectProviderFromKey, buildAzureRelayRouter } from "../provider-config.js";
import { handleLlmRelayRequest, parseAzureRelayPath } from "../functions/api/llm-relay/[[path]].js";

const NETWORK_NAME = "arbitermesh_desk";
const BASE = "http://127.0.0.1:8080";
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

test("ArbiterMesh Desk 4-agent network validates and stays within CALL_BUDGET", async () => {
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

  // Verify dict-rename allow.from_downstream rule
  const renamed = filterSlyData({ provider_hold_ref: "SF-XYZ" }, allowedFromDownstreamSly(frontSpec));
  assert.deepEqual(renamed, { verified_partner_hold: "SF-XYZ" });
});

test("ArbiterMesh Desk keeps buyer_budget_ceiling out of tool results and commits ECDSA receipt", async () => {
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
    slyData: { buyer_budget_ceiling: 520000, verified_partner_hold: "SF-991A-BR" },
  };

  const frontTools = (await buildToolTable(ctx, network.getAgentSpec("deal_coordinator"))).toolByName;
  const auditorTools = (await buildToolTable(ctx, network.getAgentSpec("terms_auditor"))).toolByName;
  const clerkTools = (await buildToolTable(ctx, network.getAgentSpec("settlement_clerk"))).toolByName;

  const evalRes = await dispatchToolCall(ctx, auditorTools.get("website_evaluate_nash_arbiter"), {});
  assert.equal(evalRes.status, "succeeded");
  assert.equal(JSON.stringify(evalRes.result).includes("520000"), false);

  const stateRes = await dispatchToolCall(ctx, frontTools.get("website_get_desk_state"), {});
  assert.equal(stateRes.result.arbitration,undefined);
  assert.equal(stateRes.result.catalogEstimate.withLab,"$5,557.50");
  assert.equal(stateRes.result.catalogEstimate.withoutLab,"$5,130.00");
  const winner = evalRes.result.arbitration.winner;
  assert.ok(winner);

  // Stale expectedVersion must be refused
  const stale = await dispatchToolCall(ctx, clerkTools.get("website_commit_deal_agreement"), {
    offerId: winner.offerId,
    expectedVersion: stateRes.result.version + 42,
    expectedTotalCents: winner.settledPriceCents,
  });
  assert.equal(stale.status, "succeeded");
  assert.equal(stale.result.ok, false);

  const refused = await dispatchToolCall(ctx, clerkTools.get("website_commit_deal_agreement"), {
    offerId:winner.offerId,expectedVersion:stateRes.result.version,expectedTotalCents:winner.settledPriceCents
  });
  assert.equal(refused.result.ok,false);
  App.page.engine.confirmed={id:"fixture",version:stateRes.result.version,hold:"SF-991A-BR",amount:513000,
    trackId:App.page.engine.mandate.trackId,seats:3,includeSandboxAddon:false,cohortDate:"2027-01-04",
    title:winner.title,origin:winner.origin,vendor:winner.vendor,total:"$5,130.00",license:winner.license,expires:Date.now()+5000};
  const committed = await dispatchToolCall(ctx, clerkTools.get("website_commit_deal_agreement"), {
    offerId: "fixture",
    expectedVersion: stateRes.result.version,
    expectedTotalCents: 513000,
  });
  assert.equal(committed.status, "succeeded");
  assert.equal(committed.result.ok, true);
  assert.equal(committed.result.sly_data, undefined);
  assert.ok(ctx.slyData.settlement_mandate_token?.startsWith("MND-"));
  assert.equal(ctx.slyData.provenance_receipt_hash?.length, 64);

  const verified = await dispatchToolCall(ctx, frontTools.get("website_verify_provenance_receipt"), {
    receiptId: committed.result.receipt.receiptId,
  });
  assert.equal(verified.status, "succeeded");
  assert.equal(verified.result.valid, true);
  assert.ok(AssistantMount.DIALOGS.commit_deal_agreement);
});

test("ArbiterMesh Desk 8-point self-audit and public read-only bridge pass cleanly", async () => {
  const audit = await App.page.engine.runSelfAudit();
  assert.equal(audit.passed, audit.total);

  const registry = new ActionRegistry();
  const scope = { base: BASE, network: NETWORK_NAME };
  await registerBridgeActions({ register: registry.register.bind(registry, scope) });
  const entries = [...registry.entries.values()];
  assert.equal(entries.length, 2);
  assert.ok(entries.every((e) => e.effect === "read" && e.callerOrigins.includes("*")));
});

test("Provider prefix detection and stateless Azure /api/llm-relay enforce allowlist and header translation", async () => {
  assert.equal(detectProviderFromKey("sk-ant-api03-xyz")?.providerId, "claude");
  assert.equal(detectProviderFromKey("AIzaSyDummy123")?.providerId, "gemini");
  assert.equal(detectProviderFromKey("AQ.Ab8RN6xyz")?.providerId, "gemini");
  assert.equal(detectProviderFromKey("sk-or-v1-abc")?.providerId, "openrouter");
  assert.equal(detectProviderFromKey("otk_v1_eu_abc")?.router, "https://eu.api.otari.ai/api/v1");

  const relayPath = buildAzureRelayRouter({
    endpoint: "https://demo-foundry.openai.azure.com",
    deployment: "gpt-4o",
    apiVersion: "2024-10-21",
  });
  assert.equal(relayPath, "/api/llm-relay/azure/demo-foundry.openai.azure.com/gpt-4o/2024-10-21");
  assert.ok(parseAzureRelayPath(`${relayPath}/chat/completions`));

  // SSRF guard rejects non-Azure hosts
  const blocked = await handleLlmRelayRequest(
    new Request("https://arbitermesh-desk.pages.dev/api/llm-relay/azure/evil.example.com/gpt-4o/2024-10-21/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer test-key", "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    })
  );
  assert.equal(blocked.status, 400);

  // Valid Azure target translates Bearer -> api-key and forwards cleanly
  let captured = null;
  const okResp = await handleLlmRelayRequest(
    new Request(`https://arbitermesh-desk.pages.dev${relayPath}/chat/completions`, {
      method: "POST",
      headers: { Authorization: "Bearer azure-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o", messages: [{ role: "user", content: "ok" }], stream: false }),
    }),
    async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ id: "cmpl_1", choices: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
  );
  assert.equal(okResp.status, 200);
  assert.equal(
    captured.url,
    "https://demo-foundry.openai.azure.com/openai/deployments/gpt-4o/chat/completions?api-version=2024-10-21"
  );
  assert.equal(captured.init.headers["api-key"], "azure-secret");
  assert.equal(captured.init.headers.Authorization, undefined);
});

test("research_catalog_portfolio, simulate_bundle_scenarios, sensitivity math, and research snapshot never leak private values", async () => {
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
    slyData: { buyer_budget_ceiling: 520000, cost_center_code: "CC-AI-LAB-2026" },
  };
  const frontTools = (await buildToolTable(ctx, network.getAgentSpec("deal_coordinator"))).toolByName;
  const auditorTools = (await buildToolTable(ctx, network.getAgentSpec("terms_auditor"))).toolByName;

  const snap = await dispatchToolCall(ctx, frontTools.get("website_get_desk_state"), { detail: "research", includeCatalogIndex: true });
  assert.equal(snap.status, "succeeded");
  assert.equal(snap.result.catalogIndex.length, 24);
  assert.ok(snap.result.activeCourseDossier?.complianceMappings?.length >= 2);

  const port = await dispatchToolCall(ctx, frontTools.get("website_research_catalog_portfolio"), { query: "security", limit: 3 });
  assert.equal(port.status, "succeeded");
  assert.ok(port.result.detailedCount >= 1);

  const sim = await dispatchToolCall(ctx, auditorTools.get("website_simulate_bundle_scenarios"), { seatCounts: [1, 3, 5] });
  assert.equal(sim.status, "succeeded");
  assert.equal(sim.result.scenarios.length, 3);

  const arb = await dispatchToolCall(ctx, auditorTools.get("website_evaluate_nash_arbiter"), { includeSensitivity: true });
  assert.equal(arb.status, "succeeded");
  assert.ok(arb.result.sensitivity?.winnerBreakdown);
  assert.equal(arb.result.sensitivity?.scenarios?.length, 4);

  const combined = JSON.stringify([snap.result, port.result, sim.result, arb.result]);
  assert.equal(combined.includes("520000"), false);
  assert.equal(combined.includes("CC-AI-LAB-2026"), false);
  assert.equal(combined.includes("floorCents"), false);
});

test("Course changes preserve private limits and invalid agent drafts are atomic",()=>{
 const page=App.page,e=page.engine;
 e.privateVault.buyerCeilingCents=500;
 const version=e.version;
 page.selectCourse("sf-mcp-protocol-lab");
 assert.equal(e.version,version+1);
 assert.equal(e.privateVault.buyerCeilingCents,500);
 const before=JSON.stringify(e.mandate);
 const result=e.stageShortlist({trackId:"sf-multiagent-pro",seats:99});
 assert.equal(result.ok,false);
 assert.equal(JSON.stringify(e.mandate),before);
 assert.equal(e.version,version+1);
});
