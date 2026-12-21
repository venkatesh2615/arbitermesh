# 10 — Backend, Streamable HTTP MCP, Edge Relay & Conformance

## Mandatory Browser-Execution Invariant (Spec §1–§4)
- **Zero server-side agent execution.** The entire `.network.json` executes inside the visitor's browser via the untouched `apps/*/runtime/` directory.
- `build_network.mjs --check` verifies byte-for-byte sync between `.hocon`, `.network.json`, `agent-mcp.json`, `.well-known/`, and `bridge/`.

## Origin 2 Backend: `apps/skillforge-academy/functions/mcp.js`
Cloudflare Pages Function implementing **Streamable HTTP MCP (`2025-06-18`)** with `Access-Control-Allow-Origin: *`:
- Imports the **exact same `catalog.js`** as the UI and bridge (single source of truth for all **8 courses**!).
- Supported JSON-RPC methods:
  - `initialize` (issues `Mcp-Session-Id` header)
  - `notifications/initialized`
  - `tools/list` (`list_skillforge_tracks`, `compute_bundle_quote`, `verify_attribution_policy`)
  - `tools/call` (supports both `application/json` and SSE `text/event-stream` with `notifications/progress` frames).
- `list_skillforge_tracks` supports optional `category`, `query`, and `page` / `pageSize` (default `8`) parameters so agents browse the exact 8-course catalog dynamically!

## Origin 1 Backend: `apps/arbitermesh-desk/functions/api/llm-relay/[[path]].js`
Stateless Cloudflare Pages Edge adapter (zero logging, zero persistence, zero stored keys):
- **Primary Route:** `/api/llm-relay/azure/<host>/<deployment>/<apiVersion>/chat/completions`
  - Translates `Authorization: Bearer` → Azure `api-key` header + `/openai/deployments/<dep>/chat/completions?api-version=<ver>`.
  - Strict SSRF host allowlist: ONLY `*.openai.azure.com` and `*.services.ai.azure.com`.
- **Optional CORS Model-List Helper Route:** `/api/llm-relay/openai/models` (forwards caller's `Authorization` header strictly to `https://api.openai.com/v1/models`, GET only, zero caching/logging, only invoked if direct browser CORS fetch fails during model listing).
- Strict `400` / `405` rejection on any disallowed host or path traversal.

## Cross-Origin Links & Headers
- `_headers` (Cloudflare Pages) & `vercel.json` (Vercel mirror) serve `Access-Control-Allow-Origin: *` for `/agent-manifest.json`, `/*.network.json`, `/links.json`, `/agent-mcp.json`, `/.well-known/*`, `/bridge/*`, `/vendor/*`, and `/mcp`.
- `assets/courses/*` served locally from each origin with immutable cache friendliness.

## Conformance Checks Guaranteed
1. `check_site.mjs https://arbitermesh-desk.pages.dev/ --scripted-only` → `Result: PASS`
2. `check_site.mjs https://skillforge-academy.pages.dev/ --scripted-only` → `Result: PASS`
3. `check_partner.mjs` in BOTH directions → `OK`
4. Live `POST /mcp` (`tools/list`, `tools/call`) → `200`, all 8 tracks returned.
5. Live SSRF guard on `/api/llm-relay/azure/evil.example.com/...` → `400`.
