import { App } from "./app.js";
import { verifyProvenanceReceipt } from "./vendor/arbiter-kit/provenance-receipt.mjs";

/**
 * Registers ArbiterMesh Desk's local website_* tools and sly_data read/write policies.
 *
 * :param actions: Runtime ActionRegistry instance.
 */
export function registerActions(actions) {
  actions.register({
    name: "get_desk_state",
    description:
      "Read the current procurement mandate, evaluated multi-vendor comparison matrix, Pareto frontier, version counter, receipt count, and partner page link. Does not expose private budget ceiling. Call before answering or committing.",
    effect: "read",
    slyData: {
      reads: ["buyer_budget_ceiling", "cost_center_code"],
      writes: [],
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
    execute: (_args, context) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      return App.page.getPublicState(context?.slyData || {});
    },
  });

  actions.register({
    name: "evaluate_nash_arbiter",
    description:
      "Run the deterministic coded Nash bargaining and Pareto frontier arbiter using the visitor's sealed sly_data budget ceiling. Never asks the visitor for their private ceiling and never outputs the raw ceiling.",
    effect: "read",
    slyData: {
      reads: ["buyer_budget_ceiling", "cost_center_code"],
      writes: ["buyer_budget_ceiling"],
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        maxDeliveryDays: { type: "integer", minimum: 1, maximum: 60, description: "Optional SLA ceiling in days." },
        requireOpenLicense: { type: "boolean", description: "Whether only Apache-2.0, CC-BY-4.0, or MIT offers qualify." },
      },
    },
    execute: (args, context) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      const sly = context?.slyData || {};
      const customVault = sly.buyer_budget_ceiling
        ? { buyerCeilingCents: Number(sly.buyer_budget_ceiling) }
        : null;
      const result = App.page.runArbiterReadOnly(args, customVault);
      return {
        ...result,
        sly_data: {
          buyer_budget_ceiling: App.page.engine.privateVault.buyerCeilingCents,
        },
      };
    },
  });

  actions.register({
    name: "stage_deal_shortlist",
    description:
      "Update the mandate constraints or shortlist an offer on the ArbiterMesh comparison matrix. Call only when the visitor asks to update constraints or pick a shortlist candidate.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        trackId: {
          type: "string",
          enum: ["sf-multiagent-pro", "sf-mcp-protocol-lab", "sf-trust-provenance-kit"],
          description: "Target training/sandbox track id.",
        },
        seats: { type: "integer", minimum: 1, maximum: 25, description: "Requested seat count." },
        includeSandboxAddon: { type: "boolean", description: "Include 30-day cloud sandbox." },
        maxDeliveryDays: { type: "integer", minimum: 1, maximum: 60, description: "Maximum SLA delivery days." },
        requireOpenLicense: { type: "boolean", description: "Require open-attribution license." },
        offerId: { type: "string", description: "Specific offerId to shortlist." },
      },
    },
    execute: (args) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      return App.page.stageShortlist(args);
    },
  });

  actions.register({
    name: "verify_provenance_receipt",
    description:
      "Verify a signed ECDSA P-256 + SHA-256 AI Commons Provenance Receipt by receiptId or latest receipt on the desk. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        receiptId: { type: "string", description: "Receipt ID to verify; defaults to latest." },
      },
    },
    execute: async (args) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      const list = App.page.engine.receipts;
      const target = args?.receiptId ? list.find((r) => r.receiptId === args.receiptId) : list[0];
      if (!target) return { ok: false, reason: "No provenance receipt found on desk." };
      const verification = await verifyProvenanceReceipt(target);
      return { ok: true, receiptId: target.receiptId, ...verification };
    },
  });

  actions.register({
    name: "commit_deal_agreement",
    description:
      "Commit the shortlisted settlement agreement and issue a signed ECDSA P-256 AI Commons Provenance Receipt. Always call get_desk_state in the same turn first to pass current expectedVersion and expectedTotalCents. Opens a confirmation dialog.",
    effect: "irreversible",
    slyData: {
      reads: ["buyer_budget_ceiling", "verified_partner_hold"],
      writes: ["settlement_mandate_token", "provenance_receipt_hash"],
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["offerId", "expectedVersion", "expectedTotalCents"],
      properties: {
        offerId: { type: "string", description: "Shortlisted offerId from get_desk_state." },
        expectedVersion: { type: "integer", minimum: 1, description: "Current desk version from get_desk_state." },
        expectedTotalCents: { type: "integer", minimum: 1, description: "Settled price in cents from get_desk_state." },
      },
    },
    execute: async (args, context) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      return App.page.commitDeal(args, context?.slyData || {});
    },
  });
}
