# 01 — Neuro SAN Full Capability Integration Plan

## Unused Untouched `runtime/` Capabilities Unlocked in v5

| Capability | Exact File & Line | Why It Matters | v5 Integration |
|---|---|---|---|
| **`Engine.streamTurn()`** | `runtime/engine.js:560-573` | Replaces `#ns-input`/`#ns-send` DOM hack; streams 13 typed events | Both `site.js` files call `engine.streamTurn(prompt, { interaction })` directly |
| **`TurnControl.steer()`** | `runtime/turn-control.js:34-47` | Interrupts top front-man's LLM call cleanly without losing tool work | Wire mid-turn steering + UI Stop-turn epoch cancel wrapper |
| **`execution-stream.js` (13 events)** | `runtime/execution-stream.js:65-205` | Feeds `tool.progress` (MCP SSE!), `agent.started`, `agent.output.delta`, `turn.steering.*` | Merge into `AgUiEventBus` alongside `TraceBus` |
| **`turn-status.js`** | `runtime/turn-status.js:23,47` | Plain-English transient activity labels | Drives live `Working… ^` progress tree header copy |
| **CRUSE `renderPresentation()`** | `runtime/ui.js:1671`, `cruse.js:5` | 9 native declarative widgets (`form`, `choice`, `confirm`, `info`, `report`, `table`, `chart`, `html`, `action`) | Render `result.presentation` directly inside `AgUiThreadView` |
| **`OtariConnect` PKCE OAuth** | `runtime/otari-connect.js:22-479` | One-click Connect with Otari (US/EU) — huge for judge Toto Bille / Mozilla.ai | Add button inside `vault-modal.mjs`, sync into `provider-vault.mjs` |
| **`OpenRouterConnect` PKCE OAuth** | `runtime/openrouter-connect.js:20-441` | One-click Connect with OpenRouter + SHA-256 revoke link | Add button inside `vault-modal.mjs`, sync into `provider-vault.mjs` |
| **`result.privateData`** | `runtime/engine.js:612` | Surfaces upstream-allowed private tokens safely to page UI only | Render compact *"Private budget kept local"* shield badge |
| **`metadata.sample_queries`** | `runtime/kernel.js:245-247` | Network-published sample prompts | Populate welcome chips & fallback follow-ups |
| **`EnterKey.sendsMessage()`** | `runtime/enter-key.js:25` | IME-safe Enter handling for international users | Wire into both composers |

## Critical Runtime Integration Bugs Fixed
1. **Decline-Becomes-Allow Bug (`arbitermesh-desk/site.js:353-380` vs `engine.js:191`):**
   - Previous code returned boolean `false`/`true`. `engine.js:191` executes `return decision || "allow";`, turning Decline (`false`) into **`"allow"`**!
   - Fix: Return exact string literals **`"allow"`**, **`"always"`**, or **`"decline"`**!
   - Add an `"Always allow"` button for human convenience (conformance automatically skips `/\balways\b/i` per `NEVER_PRESS`).
   - Read **`info.est.totalTokens`** and **`info.est.costText`** (fixing always-`"~170"` bug).
   - Map known partner host `skillforge-academy.pages.dev` → **`"SkillForge Academy"`** (replacing hardcoded `"Destination service"` from `runner.js:271, 604`).
2. **`check.winner` Crash (`arbitermesh-desk/site.js:387` vs `desk-engine.js:347`):**
   - `checkCommit()` returns `{ ok: true, offer: target }`, NOT `.winner`. Fix to `check.offer`.
3. **3-Track Enum Bug (`arbitermesh-desk/site-actions.js:74`):**
   - `stage_deal_shortlist` `enum` restricted to 3 tracks. Fix dynamically to `COURSES.map(c => c.id)`.
4. **Honest Telemetry Note (`runtime/llm.js:90-94`):**
   - Because `runtime/` stays untouched and omits `stream_options: { include_usage: true }`, some OpenAI-compatible SSE routers emit `usage: null`. When `ev.usage` is present, show **exact** provider counts (including `prompt_tokens_details.cached_tokens`); when `null`, transparently estimate via `Math.ceil(chars / 4)` and label `"Estimated"` (matching SS13).
