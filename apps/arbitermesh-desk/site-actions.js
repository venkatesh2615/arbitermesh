import { App } from "./app.js";
import { COURSES } from "./desk-engine.js";
import { verifyProvenanceReceipt } from "./vendor/arbiter-kit/provenance-receipt.mjs";

const TRACK_IDS = COURSES.map((c) => c.id);

/**
 * Registers ArbiterMesh Desk page-local actions and private-context read/write rules.
 */
export function registerActions(actions) {
  actions.register({name:"screen_ai_offers",effect:"write",description:"Screen signed model support and hosting offers for an explicit AI procurement request. Browser asks permission first. Does not reserve or clear deployment. Use only the active buyer form.",inputSchema:{type:"object",additionalProperties:false,properties:{}},execute:()=>App.page.purchase.screenAI()});
  actions.register({
    name: "get_desk_state",
    description:
      "Read the current mandate, published estimates with and without a lab, signed quote state, version counter, receipts, and partner link. Pass detail 'research' (default) for the active course dossier, vendor trade-offs, compliance tags, license obligations, and compact 24-course index; pass 'summary' for a lean snapshot. Private budget remains redacted. Call before answering or committing.",
    effect: "read",
    slyData: {
      reads: ["buyer_budget_ceiling", "cost_center_code"],
      writes: [],
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        detail: { type: "string", enum: ["summary", "research"], description: "Payload depth; defaults to research." },
        includeCatalogIndex: { type: "boolean", description: "Include compact 24-course index in research mode." },
      },
    },
    execute: (args = {}, context) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      return safeAnalysis(App.page.getPublicState(context?.slyData || {}, args));
    },
  });

  actions.register({
    name: "evaluate_nash_arbiter",
    description:
      "Simulate illustrative integer-cent bargaining and Pareto evaluation using the visitor's private budget ceiling, plus per-factor utility weights and SLA/license sensitivity scenarios. Never asks for or outputs the private ceiling.",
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
        requireOpenLicense: { type: "boolean", description: "Restrict offers to Apache-2.0, CC-BY-4.0, or MIT." },
        includeSensitivity: { type: "boolean", description: "Include utility breakdown and relaxation scenarios (default true)." },
      },
    },
    execute: (args = {}, context) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      const sly = context?.slyData || {};
      const customVault = sly.buyer_budget_ceiling
        ? { buyerCeilingCents: Number(sly.buyer_budget_ceiling) }
        : null;
      const result = App.page.runArbiterReadOnly(args, customVault);
      return {
        modeledResult:result.arbitration?.winner?.settledDisplay
          ? "Hypothetical only · "+result.arbitration.winner.vendor+" · "+result.arbitration.winner.settledDisplay
          : "No feasible simulated offer",
        ...safeAnalysis(result),
        sly_data: {
          buyer_budget_ceiling: App.page.engine.privateVault.buyerCeilingCents,
        },
      };
    },
  });

  actions.register({
    name: "research_catalog_portfolio",
    description:
      "Fetch rich dossiers across the 24-course catalog (syllabi, outcomes, compliance mappings, license obligations, 1/3/5-seat pricing, vendor trade-offs, and related tracks). Use for cross-course comparisons, learning paths, or deep procurement research.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", maxLength: 120, description: "Optional keyword search." },
        group: { type: "string", maxLength: 40, description: "Optional domain group filter." },
        difficulty: { type: "string", enum: ["Foundations", "Intermediate", "Advanced", "Executive"] },
        license: { type: "string", enum: ["Apache-2.0", "CC-BY-4.0", "MIT"] },
        compareTrackIds: {
          type: "array",
          maxItems: 6,
          items: { type: "string", enum: TRACK_IDS },
          description: "Specific track IDs to expand in full.",
        },
        limit: { type: "integer", minimum: 1, maximum: 8, description: "Max detailed dossiers (default 6)." },
      },
    },
    execute: (args = {}) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      return App.page.researchPortfolio(args);
    },
  });

  actions.register({
    name: "simulate_bundle_scenarios",
    description:
      "Simulate deterministic seat-tier pricing, effective per-seat rates, next-tier discount upgrades, and feasibility flags across multiple seat counts without exposing the private ceiling.",
    effect: "read",
    slyData: {
      reads: ["buyer_budget_ceiling"],
      writes: [],
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        trackId: { type: "string", enum: TRACK_IDS, description: "Target course ID; defaults to active mandate." },
        seatCounts: {
          type: "array",
          minItems: 1,
          maxItems: 8,
          items: { type: "integer", minimum: 1, maximum: 25 },
          description: "Seat counts to simulate, e.g. [2, 3, 5, 8].",
        },
        includeSandboxAddon: { type: "boolean", description: "Include 30-day cloud sandbox." },
      },
    },
    execute: (args = {}, context) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      const sly = context?.slyData || {};
      const customVault = sly.buyer_budget_ceiling
        ? { buyerCeilingCents: Number(sly.buyer_budget_ceiling) }
        : null;
      return App.page.simulateScenarios(args, customVault);
    },
  });

  actions.register({
    name:"plan_team_allocation",
    description:"Open or compare the team brief using provider-specific rules, private constraints and explicit consent. Returns a proposed split for manual approval only. Never executes a hold.",
    effect:"write",inputSchema:{type:"object",properties:{},additionalProperties:false},
    execute:()=>App.page.purchase.planTeam(),
  });
  actions.register({
    name:"request_supplier_quotes",
    effect:"write",
    description:"Request fresh signed terms for the current brief after visitor consent and stage the best eligible quote for review. Never places a hold.",
    inputSchema:{type:"object",additionalProperties:false,properties:{supplier:{type:"string",enum:["SkillForge Academy","Orbit Labs"]}}},
    execute: args=>App.page.purchase.quoteForReview(args),
  });

  actions.register({
    name: "stage_deal_shortlist",
    description:
      "Update mandate constraints or shortlist a feasible offer on the comparison matrix. Call only when the visitor asks to change constraints or shortlist an option.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        trackId: { type: "string", enum: TRACK_IDS, description: "Target training track id." },
        seats: { type: "integer", minimum: 1, maximum: 25, description: "Requested seat count." },
        includeSandboxAddon: { type: "boolean", description: "Include 30-day cloud sandbox." },
        maxDeliveryDays: { type: "integer", minimum: 1, maximum: 60, description: "Maximum SLA delivery days." },
        requireOpenLicense: { type: "boolean", description: "Require open-attribution license." },
        offerId: { type: "string", description: "Specific offerId to shortlist." },
      },
    },
    execute: (args = {}) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      const {arbitration,...draft}=App.page.stageShortlist(args);
      return safeAnalysis(draft);
    },
  });

  actions.register({
    name: "verify_provenance_receipt",
    description:
      "Verify a signed ECDSA P-256 + SHA-256 provenance receipt by receiptId or latest receipt. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        receiptId: { type: "string", description: "Receipt ID to verify; defaults to latest." },
      },
    },
    execute: async (args = {}) => {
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
      "Commit the shortlisted agreement and issue a signed provenance receipt. Read current state in the same turn first to pass expectedVersion and expectedTotalCents. Opens a visitor confirmation dialog.",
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
        offerId: { type: "string", description: "Shortlisted offerId from current state." },
        expectedVersion: { type: "integer", minimum: 1, description: "Current desk version." },
        expectedTotalCents: { type: "integer", minimum: 1, description: "Supplier approval total in cents." },
      },
    },
    execute: async (args, context) => {
      if (!App.page) throw new Error("ArbiterMesh Desk is not initialized.");
      return App.page.commitDeal(args, context?.slyData || {});
    },
  });
}

function safeAnalysis(value) {
  return JSON.parse(JSON.stringify(value,(key,item)=>["sellerSurplusCents","nashProduct","floorCents","floorDisplay"].includes(key)?undefined:item));
}
