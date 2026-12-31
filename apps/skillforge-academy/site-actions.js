import {catalog as aiRates} from "./vendor/arbiter-kit/licensing.mjs";
import { App } from "./app.js";
import {
  ENTERPRISE_TERMS,
  LICENSE_OBLIGATIONS,
  TRACKS,
  buildCompactCatalogIndex,
  buildCourseDossier,
  computePublicQuote,
} from "./catalog.js";

const TRACK_IDS = TRACKS.map((t) => t.id);

/**
 * Registers SkillForge Academy's page-local actions with the browser agent runtime.
 */
export function registerActions(actions) {
  actions.register({name:"read_ai_terms",effect:"read",description:"Published AI service terms, monthly USD cents and evidence references. Fictional services. No legal advice.",inputSchema:{type:"object",properties:{},additionalProperties:false},execute:()=>({demo:true,items:aiRates(typeof document!=="undefined"&&document.documentElement.hasAttribute("data-managed")?1:0).map(({commercial,dpa,...item})=>({...item,...(dpa===undefined?{rights:commercial?"Apache-2.0 terms apply. Support fees grant no additional rights.":"Only research or evaluation under the public grant. Request separate commercial permission."}:{processorTerms:dpa?"Offered for review only. No agreement has been executed.":"Unavailable."})}))})});
  actions.register({
    name: "get_catalog_state",
    description:
      "Read SkillForge Academy's live catalog, today's date, upcoming cohort dates, selection version, saved holds, and page policies. Pass detail 'research' (default) to include the selected track dossier, licensing obligations, enterprise terms, and compact 24-course index; pass 'summary' for a lightweight snapshot. Changes nothing. Call before answering catalog or pricing questions.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        detail: { type: "string", enum: ["summary", "research"], description: "Payload depth; defaults to research." },
        trackId: { type: "string", enum: TRACK_IDS, description: "Optional track ID to expand into a full syllabus dossier." },
      },
    },
    execute: (args = {}) => {
      if (!App.page) throw new Error("SkillForge page state is not initialized.");
      const base = App.page.getState();
      if (args.detail === "summary") return base;
      const targetId = args.trackId || base.selection.trackId;
      return {
        ...base,
        activeTrackDossier: buildCourseDossier(targetId, {
          seats: base.selection.seats,
          includeSandboxAddon: base.selection.includeSandboxAddon,
        }),
        licenseObligations: LICENSE_OBLIGATIONS,
        enterpriseTerms: ENTERPRISE_TERMS,
        catalogIndex: buildCompactCatalogIndex(),
      };
    },
  });

  actions.register({
    name: "quote_cohort_bundle",
    description:
      "Compute an exact public multi-seat and sandbox bundle quote (plus next volume-tier upgrade savings) without modifying the page. Call before answering custom seat counts or tier comparisons.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["trackId", "seats"],
      properties: {
        trackId: { type: "string", enum: TRACK_IDS, description: "Track id from get_catalog_state." },
        seats: { type: "integer", minimum: 1, maximum: 25, description: "Number of seats requested." },
        includeSandboxAddon: {
          type: "boolean",
          description: "Whether to include 30-day cloud sandbox access.",
        },
        compareTierUpgrade: {
          type: "boolean",
          description: "Include savings projection for the next volume discount tier.",
        },
      },
    },
    execute: (args) =>
      computePublicQuote(args.trackId, args.seats, Boolean(args.includeSandboxAddon), {
        compareTierUpgrade: args.compareTierUpgrade !== false,
      }),
  });

  actions.register({
    name: "select_cohort_track",
    description:
      "Update the selected track, seat count, sandbox option, or cohort date on the page. Call only when the visitor asks to configure or change their selection.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["trackId", "seats", "cohortDate"],
      properties: {
        trackId: { type: "string", enum: TRACK_IDS, description: "Track id from get_catalog_state." },
        seats: { type: "integer", minimum: 1, maximum: 25, description: "Requested seat count." },
        includeSandboxAddon: { type: "boolean", description: "Include 30-day cloud sandbox." },
        cohortDate: { type: "string", description: "Scheduled ISO cohort date (YYYY-MM-DD) from get_catalog_state." },
      },
    },
    execute: (args) => {
      if (!App.page) throw new Error("SkillForge page state is not initialized.");
      return App.page.selectTrack(args);
    },
  });

  actions.register({
    name: "reserve_cohort_seat",
    description:
      "Reserve a cohort seat hold on SkillForge Academy. Always call get_catalog_state and quote_cohort_bundle in the same turn first to pass current expectedVersion and expectedTotalCents. Opens a confirmation dialog.",
    effect: "irreversible",
    slyData: {
      reads: [],
      writes: ["provider_hold_ref"],
    },
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: [
        "trackId",
        "seats",
        "cohortDate",
        "contactName",
        "contactEmail",
        "expectedVersion",
        "expectedTotalCents",
      ],
      properties: {
        trackId: { type: "string", enum: TRACK_IDS, description: "Track id." },
        seats: { type: "integer", minimum: 1, maximum: 25, description: "Seat count." },
        includeSandboxAddon: { type: "boolean", description: "Include 30-day cloud sandbox." },
        cohortDate: { type: "string", description: "ISO cohort date (YYYY-MM-DD)." },
        contactName: { type: "string", minLength: 1, maxLength: 80, description: "Use Demo Learner." },
        contactEmail: { type: "string", minLength: 3, maxLength: 120, description: "Use demo@example.org." },
        expectedVersion: { type: "integer", minimum: 1, description: "Current selection version from get_catalog_state." },
        expectedTotalCents: { type: "integer", minimum: 1, description: "Quoted total askCents from quote_cohort_bundle." },
      },
    },
    execute: (args) => {
      if (!App.page) throw new Error("SkillForge page state is not initialized.");
      return App.page.reserveSeat({...args,contactName:"Demo Learner",contactEmail:"demo@example.org"});
    },
  });
}
