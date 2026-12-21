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
  const winner = stateRes.result.arbitration.winner;
  assert.ok(winner);

  // Stale expectedVersion must be refused
  const stale = await dispatchToolCall(ctx, clerkTools.get("website_commit_deal_agreement"), {
    offerId: winner.offerId,
    expectedVersion: stateRes.result.version + 42,
    expectedTotalCents: winner.settledPriceCents,
  });
  assert.equal(stale.status, "succeeded");
  assert.equal(stale.result.ok, false);

  const committed = await dispatchToolCall(ctx, clerkTools.get("website_commit_deal_agreement"), {
    offerId: winner.offerId,
    expectedVersion: stateRes.result.version,
    expectedTotalCents: winner.settledPriceCents,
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
