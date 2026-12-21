import { App } from "./app.js";
import { TRACKS, computeDeterministicQuote } from "./catalog.js";

const TRACK_IDS = TRACKS.map((t) => t.id);

/**
 * Registers SkillForge Academy's page-local actions with the Neuro SAN browser runtime.
 *
 * :param actions: Runtime ActionRegistry instance.
 */
export function registerActions(actions) {
  actions.register({
    name: "get_catalog_state",
    description:
      "Read SkillForge Academy tracks, today's date, upcoming cohort dates, current selection version, holds, and page policies. Changes nothing. Call before answering catalog or pricing questions.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
    execute: () => {
      if (!App.page) throw new Error("SkillForge page state is not initialized.");
      return App.page.getState();
    },
  });

  actions.register({
    name: "quote_cohort_bundle",
    description:
      "Compute an exact multi-seat / sandbox bundle quote for a track without modifying the page. Call this before answering custom seat counts.",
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
      },
    },
    execute: (args) => computeDeterministicQuote(args.trackId, args.seats, Boolean(args.includeSandboxAddon)),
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
        contactName: { type: "string", minLength: 1, maxLength: 80, description: "Visitor full name." },
        contactEmail: { type: "string", minLength: 3, maxLength: 120, description: "Visitor email address." },
        expectedVersion: { type: "integer", minimum: 1, description: "Current selection version from get_catalog_state." },
        expectedTotalCents: { type: "integer", minimum: 1, description: "Quoted total askCents from quote_cohort_bundle." },
      },
    },
    execute: (args) => {
      if (!App.page) throw new Error("SkillForge page state is not initialized.");
      return App.page.reserveSeat(args);
    },
  });
}
