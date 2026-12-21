import { DeskEngine } from "../desk-engine.js";
import { trustedHtml } from "../runtime/trusted-types.js";
import { verifyProvenanceReceipt } from "../vendor/arbiter-kit/provenance-receipt.mjs";

const PAGE_URL = new URL("../index.html", import.meta.url).href;

async function readPublicFacts() {
  if (typeof DOMParser === "undefined") {
    throw new Error("DOMParser is required to read ArbiterMesh Desk facts.");
  }
  const resp = await fetch(PAGE_URL, { cache: "no-store", credentials: "omit" });
  if (!resp.ok) throw new Error(`Unable to fetch ArbiterMesh page (${resp.status}).`);
  const html = await resp.text();
  const doc = new DOMParser().parseFromString(trustedHtml(html), "text/html");
  return {
    skillforgeHref: doc.querySelector("#skillforge-link")?.getAttribute("href") || "",
    governanceNote: doc.querySelector("#governance-policy")?.textContent?.trim() || "",
  };
}

/**
 * Exposes public read-only arbitration capabilities and receipt verification
 * to any Open Agentic Website over the cross-origin action bridge.
 *
 * :param actions: Bridge ActionRegistry facade.
 */
export function registerActions(actions) {
  actions.register({
    name: "get_desk_state",
    description:
      "Read ArbiterMesh Desk public benchmark offers, Nash arbitration capabilities, and partner links. Never reveals private buyer budgets. Changes nothing.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
    execute: async () => {
      const engine = new DeskEngine();
      const pageFacts = await readPublicFacts();
      const snap = engine.publicSnapshot(pageFacts);
      // Bridge runs in a fresh origin frame with no visitor vault; strip preset ceiling indicator.
      return { ...snap, vaultConfigured: false };
    },
  });

  actions.register({
    name: "verify_provenance_receipt",
    description:
      "Verify the SHA-256 digest and ECDSA P-256 signature of any ArbiterMesh AI Commons Provenance Receipt payload JSON. Changes nothing.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        receiptJson: {
          type: "string",
          description: "Optional serialized ai-commons-provenance/v1 receipt JSON to verify.",
        },
      },
    },
    execute: async (args) => {
      if (!args?.receiptJson) {
        return {
          ok: true,
          verifierReady: true,
          schema: "ai-commons-provenance/v1",
          algorithm: "ECDSA-P256-SHA256",
        };
      }
      let parsed;
      try {
        parsed = JSON.parse(args.receiptJson);
      } catch {
        return { ok: false, valid: false, reason: "Invalid JSON receipt payload." };
      }
      const res = await verifyProvenanceReceipt(parsed);
      return { ok: res.valid, ...res };
    },
  });
}
