# ArbiterMesh

**Open Agentic Multi-Condition Negotiation, Deterministic Nash Arbitration & AI Commons Provenance Exchange**

Built for the **Cognizant Open Agentic Web Challenge** (MVP Profile 0.3, Neuro SAN, Mozilla Otari, Streamable HTTP MCP `2025-06-18`, and AI Commons Provenance).

---

## Live Endpoints & Community Package

| Component | Purpose | Location |
| --- | --- | --- |
| **Origin 1 — ArbiterMesh Desk** | 4-agent Neuro SAN negotiation workbench, Paste-First Provider Dock (Otari/OpenAI/Claude/Gemini/OpenRouter + Azure `/api/llm-relay`), live agent breadcrumbs, TraceBus & `sly_data` X-Ray, and ECDSA P-256 receipts | `apps/arbitermesh-desk/` (`https://arbitermesh-desk.pages.dev/`) |
| **Stateless Azure LLM Relay** | Translates OpenAI-compatible browser requests into Azure `api-key` + deployment URLs without storing keys | `apps/arbitermesh-desk/functions/api/llm-relay/[[path]].js` |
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
# Origin 2: http://localhost:8081/  (and http://localhost:8081/mcp)
```

---

## Free Deployment (Cloudflare Pages + Pages Functions)

Both origins deploy from this single repository on Cloudflare Pages Free Tier (`$0/month`, native `_headers` CORS, and `/mcp` served automatically via `apps/skillforge-academy/functions/mcp.js`):

```powershell
npx wrangler pages deploy apps/skillforge-academy --project-name skillforge-academy
npx wrangler pages deploy apps/arbitermesh-desk --project-name arbitermesh-desk
```

Verify Stage 1 conformance against the live HTTPS deployments:

```powershell
node conformance/check_site.mjs https://skillforge-academy.pages.dev/
node conformance/check_site.mjs https://arbitermesh-desk.pages.dev/
node skills/agentify-website/scripts/check_partner.mjs https://skillforge-academy.pages.dev/skillforge_academy --origin https://arbitermesh-desk.pages.dev
```

---

## License

Apache-2.0 (see [LICENSE](./LICENSE)).
