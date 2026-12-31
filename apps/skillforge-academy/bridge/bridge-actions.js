import {catalog as aiRates} from "../vendor/arbiter-kit/licensing.mjs";
import {
  TRACKS,
  computePublicQuote,
  formatUsd,
  getLiveCalendar,
} from "../catalog.js";
import { trustedHtml } from "../runtime/trusted-types.js";
import { ReserveWindow } from "./reserve-window.js";

const PAGE_URL = new URL("../index.html", import.meta.url).href;

async function readPageFacts() {
  if (typeof DOMParser === "undefined") {
    throw new Error("DOMParser is required to read SkillForge page facts.");
  }
  const resp = await fetch(PAGE_URL, { cache: "no-store", credentials: "omit" });
  if (!resp.ok) throw new Error(`Unable to fetch SkillForge page (${resp.status}).`);
  const html = await resp.text();
  const doc = new DOMParser().parseFromString(trustedHtml(html), "text/html");
  const text = (sel) => doc.querySelector(sel)?.textContent?.trim() || "";
  return {
    attributionPolicy: text("#attribution-policy"),
    cancellationPolicy: text("#cancellation-policy"),
    mcpEndpointNote: text("#mcp-endpoint-note"),
    deskLinkHref: doc.querySelector("#arbitermesh-link")?.getAttribute("href") || "",
  };
}

/**
 * Registers public catalog reads (`callerOrigins: ["*"]`) and origin-restricted
 * cohort hold writes on SkillForge Academy's action bridge.
 *
 * :param actions: Bridge ActionRegistry facade.
 */
export function registerActions(actions) {
  actions.register({name:"read_ai_terms",availability:"bridge",callerOrigins:["*"],effect:"read",description:"Published AI service terms including support or hosting prices in USD cents. No legal clearance.",inputSchema:{type:"object",properties:{},additionalProperties:false},execute:()=>({demo:true,items:aiRates(0)})});
  actions.register({
    name: "get_catalog_state",
    description:
      "Read SkillForge Academy public tracks, public prices, SLA delivery days, licenses, upcoming cohort dates, and page policies. Changes nothing.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
    execute: async () => {
      const cal = getLiveCalendar();
      const pageFacts = await readPageFacts();
      return {
        version: 1,
        today: cal.today,
        cohorts: cal.cohorts,
        tracks: TRACKS.map((t) => ({
          id: t.id,
          title: t.title,
          category: t.category,
          askCents: t.askCents,
          askDisplay: formatUsd(t.askCents),
          deliveryDays: t.deliveryDays,
          seatsAvailable: t.seatsAvailable,
          license: t.license,
          attributionText: t.attributionText,
          prerequisites: [...t.prerequisites],
        })),
        pageFacts,
      };
    },
  });

  actions.register({
    name: "quote_cohort_bundle",
    description:
      "Compute an exact multi-seat / sandbox bundle quote with volume discounts. Changes nothing.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["trackId", "seats"],
      properties: {
        trackId: { type: "string", enum: TRACKS.map((t) => t.id), description: "Track id." },
        seats: { type: "integer", minimum: 1, maximum: 25, description: "Seat count." },
        includeSandboxAddon: { type: "boolean", description: "Include 30-day cloud sandbox." },
      },
    },
    execute: (args) => computePublicQuote(args.trackId, args.seats, Boolean(args.includeSandboxAddon)),
  });

  actions.register(ReserveWindow.definition());
}
