# ArbiterMesh

**Can we ship this AI?** Compare model support and inference hosting for a support assistant. Keep the budget local, check pinned license files, reject terms that violate purchasing policy and issue a signed demo review packet. No legal advice or real enrollment.

**Deployment note** — The historical Pages URLs below currently host Rebalance. Use separate projects and update the pinned origins before deploying this release. · [Evidence, sources and test cases](./docs/AI-PROCUREMENT.md)

The AI workflow requires the hosted D1 services, the deployed signing keys and access to Hugging Face. Use the deployed origins for the full demo. Never put secrets or real customer details in chat.

## Separate training workflow

Use the team planner at /?team=1 on your deployment. The default 12-person Neuro SAN group needs at least six managed labs on the same day. SkillForge accepts 1–8 seats using buyer cloud. Orbit accepts 3–10 seats with managed labs. The coordinator uses the in-browser allocation tool to compare live rate sheets and verify signed quotes. With full inventory, six plus six costs $19,618.20. Simulate a $100 price change. The previous split is excluded and five plus seven costs $19,647.90. Both require explicit approval. No charges or enrollment.

Team mode uses hosted suppliers even from the local Desk. Only the single-provider workflow uses local endpoints by default. The optional Microsoft reading check uses public GitHub content with consent. No enrollment or independent commercial adoption is implied. In Records you can run a timed trial or connect your own approved team-v1 provider with an out-of-band public key.

See [agent flows and release checks](./AGENT_FLOWS.md) for the tool boundaries and integration tests.

## Run the demo

Use Node 22.24 or newer and run `node scripts/serve_dual.mjs`. Open http://127.0.0.1:8080/ for the buyer or http://127.0.0.1:8081/ for the academy. Orbit Labs on port 8082 is a local comparison supplier with a separate inventory and mandatory managed lab.

1. Build the default three-seat brief with the $5,200 ceiling. Preview the public request and choose which suppliers to contact.
2. Allow once. The default lab bundle costs $5,557.50 at SkillForge. Ask for the optional lab to be removed. The new total is $5,130.
3. Review and simulate a $100 increase to see approval blocked. Request fresh terms, then confirm the demo hold and verify the signed receipt. Open SkillForge to check the same hold.
4. Try the reverse path from a course on SkillForge using Compare in ArbiterMesh. Only course, date, lab and seat count transfer.

The purchasing form works without AI. Hosted chat defaults to Gemini 3.5 Flash-Lite with a shared quota. Visitors may select a personal provider in chat settings. Local development falls back to the rules guide. Production suppliers sign quote and hold statements with independent P-256 keys. The browser signs the decision separately. No payment or enrollment occurs.

See [production release notes](./docs/RELEASE.md) for deployment, data boundaries and verification commands.

The browser stores optional preferences, activity, pending checks and receipts locally. Treat demo hold links like private links. Local inventory resets when the server restarts. Quotes expire after ten minutes. Demo inventory becomes available again ten minutes after quote expiry. Hold references remain available for verification. Removing a local copy does not release inventory. Use a separate demo database with rate limits and a reset plan before public use.

Built for the **Cognizant Open Agentic Web Challenge** (MVP Profile 0.3, Neuro SAN, Mozilla Otari, Streamable HTTP MCP `2025-06-18`, and AI Commons Provenance).

---

## Project layout and intended endpoints

| Component | Purpose | Location |
| --- | --- | --- |
| **Origin 1 — ArbiterMesh Desk** | 4-agent Neuro SAN negotiation workbench, Paste-First Provider Dock (Otari/OpenAI/Claude/Gemini/OpenRouter + Azure `/api/llm-relay`), live agent breadcrumbs, TraceBus & `sly_data` X-Ray, and ECDSA P-256 receipts | `apps/arbitermesh-desk/` (`https://arbitermesh-desk.pages.dev/`) |
| **Stateless Azure LLM Relay** | Translates OpenAI-compatible browser requests into Azure `api-key` + deployment URLs without storing keys | `apps/arbitermesh-desk/functions/api/llm-relay/[[path]].js` |
| **Origin 3 — Orbit Labs** | Managed lab tenant with separate D1, signing key, MCP and browser network | `apps/orbit-labs/brand.mjs` (historical origin) |
| **Origin 2 — SkillForge Academy** | Independent training/sandbox provider with action bridge, origin-isolated seat-hold window, and Streamable HTTP `/mcp` | `apps/skillforge-academy/` (`https://skillforge-academy.pages.dev/`) |
| **Streamable HTTP MCP Server** | Live CORS-enabled MCP `2025-06-18` JSON-RPC + SSE `notifications/progress` service (`list_skillforge_tracks`, `compute_bundle_quote`, `verify_attribution_policy`) | `apps/skillforge-academy/functions/mcp.js` (`/mcp`) |
| **Reusable Community Kit** | Zero-dependency ESM modules (`nash-arbiter.mjs`, `sly-guard.mjs`, `provenance-receipt.mjs`, `<arbiter-receipt-badge>`) | `packages/arbiter-kit/` |

---

## Architecture Overview

1. **4-Agent Neuro SAN Hierarchy (`arbitermesh_desk.hocon`)**:
   - `deal_coordinator` (`front_man`): Coordinates visitor conversation, CRUSE generative UI (`table`, `chart`, `choice`, `form`, `info`), and consent-gated cross-origin calls to SkillForge Academy (`<140`-char requests).
   - `catalog_scout`: Queries SkillForge Academy's live Streamable HTTP `/mcp` endpoint (`2025-06-18`) and local desk state.
   - `terms_auditor`: Runs `evaluate_nash_arbiter` using sealed `sly_data` (`buyer_budget_ceiling`) via deterministic integer-cent math—never LLM arithmetic.
   - `settlement_clerk`: Permission-isolated specialist (`max_steps: 6`, `temperature: 0.1`) owning irreversible `commit_deal_agreement` behind `expectedVersion` and `expectedTotalCents` locks.

2. **Full `sly_data` Trust Boundary**:
   - `buyer_budget_ceiling` and `cost_center_code` stay strictly inside browser-local `sly_data` (never leaked into LLM prompts or cross-origin partner payloads).
   - `allow.to_upstream` surfaces `settlement_mandate_token` and `provenance_receipt_hash` in the runtime's `"Private to you"` UI indicator.
   - `allow.from_downstream` uses Neuro SAN dictionary key-renaming (`provider_hold_ref` → `verified_partner_hold`), while `allow.to_downstream` remains deny-by-default.

3. **Observability, Red-Team Guards & Evals**:
   - **TraceBus Live Waterfall**: Hooks into `engine.trace` (`runtime/trace.js`) without modifying `runtime/` to display live spans, estimated token usage, outbound `sly_data` leak X-Ray, and 1-click HAR-for-Agents JSON export.
   - **Zero-Key 8-Point Spec & Safety Audit**: Verifies integer-cent Nash determinism, anti-oracle probing limit, BiDi/Unicode-tag quarantine, `<140`-char egress blocking, ECDSA P-256 1-byte tamper detection, version-lock refusal, manifest CORS, and live `/mcp`.

---

## Local Verification (Node.js 22+ & Chrome)

```powershell
# 1. Sync shared kit, compile both .hocon networks, and verify outputs
npm run sync:kit
npm run build
npm run check

# 2. Run all unit & integration tests (arbiter-kit, skillforge-academy, arbitermesh-desk)
npm test

# 3. Serve both origins locally with full CORS + live /mcp on Origin 2
npm run serve:dual
# Origin 1: http://127.0.0.1:8080/
# Origin 2: http://127.0.0.1:8081/  (and http://127.0.0.1:8081/mcp)
```

---

## Deployment prerequisites

Use the staging script below. Configure the production secrets and databases described in [release notes](./docs/RELEASE.md) first. Directly uploading the app folders omits the guest function, Orbit adaptation and supplier pins.

Check that POST /mcp returns JSON-RPC and POST /exchange returns JSON for a valid quote. HTML or a 405 indicates a routing failure. Stage static files and functions separately with Node 22. Set LIMITS_D1_ID, SUPPLIER_D1_ID and ORBIT_D1_ID to the respective production D1 IDs. From the repo root run the following for an authorized production release.

```powershell
foreach ($project in "skillforge-academy", "arbitermesh-orbit", "arbitermesh-desk") {
  $stage = node scripts/stage_pages.mjs $project
  if ($LASTEXITCODE -ne 0) { throw "Staging failed" }
  Push-Location -LiteralPath $stage
  try {
    npx wrangler pages deploy --project-name $project --branch main
    if ($LASTEXITCODE -ne 0) { throw "Deployment failed" }
  } finally { Pop-Location }
}
node scripts/check_production.mjs
node scripts/check_production.mjs --orbit
node scripts/check_guest.mjs arbitermesh-desk skillforge-academy arbitermesh-orbit
```

The production check creates temporary quotes. Add --demo-hold to test allocation and idempotency. Run `node evals/agent_evals.mjs --otari` for live Otari-only agent evaluations. Set CONFORMANCE_OTARI_API_KEY privately in the invoking environment. A missing credential fails this command without falling back to another model.

Verify Stage 1 conformance from the official agentic-web checkout against the live HTTPS deployments:

```powershell
node conformance/check_site.mjs https://skillforge-academy.pages.dev/
node conformance/check_site.mjs https://arbitermesh-desk.pages.dev/
node conformance/check_site.mjs https://arbitermesh-orbit.pages.dev/
node skills/agentify-website/scripts/check_partner.mjs https://arbitermesh-orbit.pages.dev/orbit_labs --origin https://arbitermesh-desk.pages.dev
node skills/agentify-website/scripts/check_partner.mjs https://skillforge-academy.pages.dev/skillforge_academy --origin https://arbitermesh-desk.pages.dev
```

---

## License

Apache-2.0 (see [LICENSE](./LICENSE)).
