# 00 — ArbiterMesh & SkillForge v5 Master Plan (52 Steps · 8 Specialized Agents)

> **Status:** Plan Only (awaiting user approval before editing app code).
> **Grounded In:** 3 parallel codebase/spec research audits + live sweep of all 75 models on your `GEMINI_APIKEY` (in-memory only, never logged/stored) + review of all 14 uploaded screenshots.

---

## Direct Answers to Your Questions

1. **What is the use of "Neuro SAN Runtime & Conformance Console"?**
   - **Zero end-user value.** It was only kept because earlier iterations mounted `runtime/ui.js`'s raw `#ns-key`/`#ns-input` DOM so `check_site.mjs` could drive the page.
   - **Verified finding (`page_driver.mjs:815-827`):** `check_site.mjs` does **NOT** require `#ns-key`/`#ns-input` or any runtime console box! By adding `data-agent-check` marks (`input`, `send`, `key`, `key-save`) + `"API Key Settings"` label directly to our **flagship UI**, we **DELETE the duplicate console box completely** from both apps and still pass Stage 1 `Result: PASS`.
2. **What is the use of "Session Cohort Holds"?**
   - Currently an empty, confusing, non-persisted box occupying homepage space.
   - **v5 replacement:** Convert into a **top-bar Reservations Bag icon + slide-over drawer** (badge count when `> 0`, persisted in `localStorage`) — and move the 3 scraped policy strings (`#attribution-policy`, `#cancellation-policy`, `#mcp-endpoint-note`) into a clean minimal **footer** preserving exact IDs for `App.factsIn` and `bridge/bridge-actions.js`.
3. **Should "Configure Bundle & Reserve Cohort Hold" be on Page 1?**
   - **No.** On a real academy storefront, Page 1 is **pure course discovery**. Clicking any course opens a sleek **Course Detail & Bundle Checkout Modal/Drawer** (ratings, learners, prerequisites, syllabus modules, seats, sandbox toggle, cohort dates, deterministic volume discount, Reserve Hold, or `"Negotiate in ArbiterMesh ↗"`).
4. **Why only 8 courses?**
   - Hardcoding `"8"` across copy, pills, and schemas made the app feel like a demo.
   - **v5 replacement:** Build **`packages/catalog-kit/`** as the single zero-duplication source of truth with **24 rich enterprise courses** across **6 categories** (synced to both apps + `/mcp`), dynamic counts (`All (24)`), working multi-page pagination (`Page 1 / 2 / 3`), and zero hardcoded `"8"`.
5. **Why did your live test show `"Contact Destination service?"` twice & `gemini-3.8-flash` stall?**
   - **Critical Bug 1 (`site.js:353-380` vs `engine.js:191`):** Our `consent()` returned boolean `false` on Decline, which `engine.js:191` converted via `decision || "allow"` into **`"allow"`**, and never returned `"always"` — causing repeated MCP prompts!
   - **Critical Bug 2 (Gemini sweep):** `gemini-3.8-flash` returned **`429` quota-limited**, and `gemini-2.5-*` returned **`404` retired**! Out of 75 models, **only 4 returned fast `HTTP 200` (`1.1–1.5s`)**: `gemini-3.5-flash-lite`, `gemini-3-flash-preview`, `gemini-flash-lite-latest`, `gemini-3.1-flash-lite-preview`.
6. **Additional Bugs Caught by Our Multi-Agent Audit:**
   - `arbitermesh-desk/site.js:387`: `check.winner` crashes because `checkCommit()` returns `check.offer`!
   - `arbitermesh-desk/site-actions.js:74`: `stage_deal_shortlist` enum only allows 3 tracks (the other 5 fail validation!).
   - `ag-ui-renderer.mjs:112,127`: hardcoded `"ArbiterMesh AI"` even on SkillForge Academy.
   - `desk-engine.js:168`: leaks `"SkillForge Academy (Origin 2)"` into comparison tables, receipts, and charts.
   - `reserve-window.js`: missing `.bridge-head`/`.pill` styles and hardcoded `#FFFFFF` background breaking dark mode.
   - `site.js:232-260,310-339` (SkillForge): dead `observeRuntimeReplies()`, `greet()`, `openDialog()`, and static `"Ask First"` pill.

---

## Multi-Agent Execution Team (8 Parallel Specialized Agents)

| Agent ID | Role | Owned Files / Boundaries |
|---|---|---|
| **A1 — Architect** | Contract & Integration Lead | `docs/plan/v5/*`, `scripts/sync_kit.mjs`, `scripts/run_tests.mjs`, final integration |
| **A2 — Catalog Engineer** | Shared 24-Course Catalog & MCP | `packages/catalog-kit/*`, `apps/skillforge-academy/catalog.js`, `apps/skillforge-academy/functions/mcp.js`, `desk-engine.js` data wiring |
| **A3 — Gemini & Vault Engineer** | Live Health-Probed Multi-Key Vault + PKCE | `packages/ag-ui-kit/provider-vault.mjs`, `packages/ag-ui-kit/vault-modal.mjs` (`OtariConnect` & `OpenRouterConnect` PKCE) |
| **A4 — Neuro SAN Engineer** | Native `streamTurn()`, Steering & CRUSE | `packages/ag-ui-kit/ag-ui-adapter.mjs`, `packages/ag-ui-kit/thread-store.mjs`, `apps/*/site.js`, `apps/*/site-actions.js` |
| **A5 — Chat & Telemetry UI Engineer** | Flagship AG-UI Chat Chrome | `packages/ag-ui-kit/ag-ui-renderer.mjs`, `packages/ag-ui-kit/ag-ui.css`, `packages/ag-ui-kit/markdown-stream.mjs` |
| **A6 — Academy FE Engineer** | SkillForge Pure Storefront Redesign | `apps/skillforge-academy/index.html`, `app.js`, `styles.css`, `bridge/reserve-window.js` |
| **A7 — Desk FE Engineer** | ArbiterMesh Viewport-Locked Deal Studio | `apps/arbitermesh-desk/index.html`, `app.js`, `styles.css` |
| **A8 — Conformance & QA Engineer** | Live Gemini E2E, `check_site.mjs`, Visual QA | Unit tests, live `GEMINI_APIKEY` E2E run, `check_site.mjs`, `check_partner.mjs`, desktop/laptop/mobile screenshots |

---

## 52-Step Execution Roadmap

### Phase 1 — Shared Foundation & Data Contract (`A1`, `A2`, `A3`)
1. **[A1]** Create `packages/catalog-kit/` directory and scaffold exports (`index.mjs`, `courses.mjs`, `pricing.mjs`, `query.mjs`, `tests/catalog-kit.test.mjs`).
2. **[A2]** Define normalized 24-course schema (`id`, `slug`, `vendor`, `title`, `category`, `group`, `excerpt`, `image`, `difficulty`, `rating`, `learners`, `askCents`, `floorCents`, `deliveryDays`, `seatsAvailable`, `license`, `attributionText`, `prerequisites`, `syllabusModules`, `cohortSchedule`, `pricingTiers`, `vendorPeers`).
3. **[A2]** Author all **24 distinct enterprise AI & Agentic Web courses** across **6 groups** (`Multi-Agent`, `Protocols & MCP`, `AG-UI & Design`, `Trust & Security`, `Cloud & LLMOps`, `Agentic Commerce`) with realistic varied prices, SLAs, ratings, learners, and modules.
4. **[A2]** Implement `pricing.mjs` (`computeDeterministicQuote`, `getLiveCalendar`, `formatUsd`, `validateHoldRequest`, `buildPeerOffers`) — single math source eliminating `desk-engine.js:160-163` duplication.
5. **[A2]** Implement `query.mjs` (`queryCourses({ group, license, difficulty, query, sort, page, pageSize })`) returning `{ items, total, page, pageSize, totalPages, hasMore, facets }`.
6. **[A2]** Write `packages/catalog-kit/tests/catalog-kit.test.mjs` covering 24-course integrity, pagination boundaries, sorting, filtering, volume discounts, and `buildPeerOffers`.
7. **[A1]** Update `scripts/sync_kit.mjs` to sync `catalog-kit` + updated `ag-ui-kit` into both apps' `vendor/` directories.
8. **[A2]** Replace `apps/skillforge-academy/catalog.js` with a thin re-export wrapper over `./vendor/catalog-kit/index.mjs`.
9. **[A2]** Update `apps/skillforge-academy/functions/mcp.js` to import `queryCourses` + `computeDeterministicQuote`, remove hardcoded `"8"`/`24` caps, add `difficulty` & `sort` filters, and return `totalPages`/`hasMore`.
10. **[A2]** Refactor `apps/arbitermesh-desk/desk-engine.js` to import `COURSES` + `buildPeerOffers` and replace `"SkillForge Academy (Origin 2)"` with clean `"SkillForge Academy"`.
11. **[A4]** Fix `apps/arbitermesh-desk/site-actions.js:74` so `stage_deal_shortlist` `enum` dynamically uses `COURSES.map(c => c.id)`.
12. **[A3]** Upgrade `packages/ag-ui-kit/provider-vault.mjs` with **parallel bounded live model health probing** (`probeModelsHealth`, batch size 6, `3.5s` timeout, `max_tokens: 4`), classifying every model into `live` (`200` + `ms`), `quota` (`429`), `retired` (`404`), or `unsupported` (`400`/non-chat).
13. **[A3]** Remove retired `gemini-2.5-*` and non-chat/live/preview junk from default Gemini suggestions; rank live-verified fast models (`gemini-3.5-flash-lite`, `gemini-3-flash-preview`, `gemini-flash-lite-latest`, `gemini-3.1-flash-lite-preview`) dynamically by measured latency.
14. **[A3]** Add **default fallback `selectedModel`** on provider detection/paste so clicking `"Save & Set Active"` succeeds immediately even before clicking Fetch (required for `check_site.mjs` `saveGeneric()`).
15. **[A3]** Integrate **`OtariConnect.connect()`** (US/EU PKCE OAuth) and **`OpenRouterConnect.connect()`** (PKCE OAuth + key revoke link) inside `vault-modal.mjs`, syncing connected profiles from `runtime/byok.js` into `provider-vault.mjs`.
16. **[A3]** Update `vault-modal.mjs` UI to display **Live (`N`)** badge, **Hidden Retired/Unsupported (`M`)**, and optional collapsed `"Show quota-limited (429)"` toggle — plus **`data-agent-check="key"`** on `#vd-api-key` and **`data-agent-check="key-save"`** on `#vd-use-btn` (zero sign-in-form `email`/`user` inputs inside `<dialog>`).

### Phase 2 — Native Neuro SAN `streamTurn()` & Multi-Thread Store (`A4`, `A5`)
17. **[A4]** Create `packages/ag-ui-kit/thread-store.mjs` (`localStorage` key per app: `am-threads-v1` / `sf-threads-v1`) managing `{ activeId, threads: [{ id, title, updatedAt, messages, flowSteps, telemetrySummary, runtimeHistory }] }`, `createThread()`, `switchThread()`, `renameThread()`, `deleteThread()`, and auto-titling from first prompt.
18. **[A4]** Upgrade `packages/ag-ui-kit/ag-ui-adapter.mjs` to consume **ALL 13 typed events** from `engine.streamTurn()` (`execution-stream.js`) **plus** `TraceBus` telemetry (`model_call` `usage`, `durationMs`, `respModel`, `routeKind`, `verifiedReal`, `sly_data_*`, `consent`, `tool.progress`).
19. **[A4]** Track real per-message telemetry inside the adapter: **TTFT (`firstTokenMs`)**, **total duration (`totalMs`)**, **tokens/sec (`tokPerSec`)**, **input/output/cache-read/cache-write/total tokens** (with transparent `~est.` marker whenever a provider omits `usage` on SSE streams, since untouched `runtime/llm.js` omits `stream_options.include_usage`).
20. **[A4]** Accumulate session-level **"THIS CHAT SO FAR"** metrics per thread: `replies`, `sentTokens`, `writtenTokens`, `cachedTokens`, `cacheHitPct`.
21. **[A4]** Replace `#ns-input`/`#ns-send` DOM hacking in `apps/arbitermesh-desk/site.js` and `apps/skillforge-academy/site.js` with direct **`engine.streamTurn(prompt, { interaction })`** execution (with `EnterKey.sendsMessage(event)` for IME safety).
22. **[A4]** Implement clean **`stopActiveTurn()`** controller: wraps active stream loop with turn-epoch cancellation + `stream.steer()`/ignore guard so clicking **Stop generating** immediately stops UI streaming, unlocks the composer, marks turn `"Stopped"`, and ignores late chunks (never throwing unhandled errors).
23. **[A4]** Fix **`AssistantMount.consent()`** in `arbitermesh-desk/site.js:353-380` to return exact strings **`"allow"` | `"always"` | `"decline"`** (fixing the Decline-becomes-Allow security bug!), add `"Always allow"` button for human users (never clicked by conformance per `NEVER_PRESS`), label MCP peer cleanly (replacing `"Destination service"` when target host matches SkillForge), and read **`info.est.totalTokens`** / **`info.est.costText`**.
24. **[A4]** Fix **`check.winner` → `check.offer`** runtime crash at `arbitermesh-desk/site.js:387`.
25. **[A4]** Surface **`result.presentation`** via native CRUSE **`renderPresentation()`** (`form`, `choice`, `table`, `chart`, `info`, `report`, `action`) inside `AgUiThreadView`, plus **`result.privateData`** status chip (plain English: *"Private budget kept local"*, zero raw `sly_data` jargon in customer copy).
26. **[A4]** Delete dead code in `skillforge-academy/site.js` (`observeRuntimeReplies()`, `greet()`, unused `GREETING`, unreachable `openDialog()`).
27. **[A4]** Pass explicit `assistantName` option into `AgUiThreadView` (`"SkillForge AI"` vs `"ArbiterMesh AI"`) fixing the hardcoded `"ArbiterMesh AI"` bug in `ag-ui-renderer.mjs`.

### Phase 3 — Production Chat UX & Reference Screenshots (`A5`)
28. **[A5]** Build **Live Multi-Step `"Working… ^"` Progress Tree** (matching SS11 `0dc10d3b.png`): collapsible brain-icon header showing icon-coded live parallel/sequential steps (`Reviewing your requirements`, `Searching course catalog`, `Checking SkillForge MCP pricing`, `Running Nash arbitration`, `Preparing recommendation`) with spinners → checkmarks + elapsed `ms`.
29. **[A5]** Build **Animated Skeleton Shimmer Loader** appearing immediately after Send until the first token or tool step renders (never leaving blank space so the user always knows AI started!).
30. **[A5]** Add **Busy Composer State + Centered `"Stop generating"` Pill** (matching SS12 `7a5443ff.png`): disables Send button (`disabled` + spinner/stop state), shows centered pill button with stop-square above the composer border while running, supports mid-turn **Steer** input option.
31. **[A5]** Add **Follow-Up Suggestion Chips** below every completed assistant reply (matching SS13 `b068c332.png`): dynamic contextual `→ ...` pills grounded in the active course/deal/CRUSE `choice` / `metadata.sample_queries` — clicking submits immediately as the next turn!
32. **[A5]** Add **Assistant Message Action Bar** (matching SS13 `b068c332.png`): **Telemetry Gauge (`⏱`)**, **Copy Markdown (`⧉`)**, **Thumbs Up / Down (`👍👎`, saved per message)**, **Read Aloud (`🔊` via Web Speech API with Stop toggle)**, and **local timestamp (`10:24 AM`)**.
33. **[A5]** Add **Per-Message Telemetry Popover** (matching SS14 `4cf6354f.png`): clean floating card showing `First token`, `Total`, `Tok/s`, `Input`, `Output`, `Cache read`, `Cache write`, `Tokens`.
34. **[A5]** Add **`"THIS CHAT SO FAR"` Session Usage Popover** (matching SS13 `b068c332.png`): accessible right inside the composer toolbar showing `Replies`, `Sent`, `Written`, `From cache (%)` + honest `"Estimated when provider omits stream usage"` footer note.
35. **[A5]** Add **Multi-Thread Chat Header Strip** inside both Copilot panels: compact **Current Thread Title**, **`+ New Chat`** button, and **History Popover** listing all saved threads (click to switch, inline rename, delete).
36. **[A5]** Hydrate `AgUiThreadView` + `LiveFlowStrip` cleanly from `thread-store.mjs` on load and thread switch — preserving full streamed Markdown, tool cards, reasoning accordions, HITL verdicts, and telemetry across page reloads.

### Phase 4 — SkillForge Academy Pure Storefront Redesign (`A6`)
37. **[A6]** **Remove** the visible `"Neuro SAN Runtime & Conformance Console"` (`#agent-app`) completely from `skillforge-academy/index.html`.
38. **[A6]** **Remove** inline `"Configure Bundle & Reserve Cohort Hold"` and empty `"Session Cohort Holds"` from Page 1 of `skillforge-academy/index.html`.
39. **[A6]** Update hero, badges, placeholders, and `<title>` to use dynamic catalog counts (zero hardcoded `"8"`, zero `"Origin 2"`), compact hero height (`~165px` desktop) so Row 1 & Row 2 start right above the fold on `1366×768` and `1440×900`.
40. **[A6]** Upgrade catalog grid to display **24 courses** cleanly with **8 per page** (`Page 1 / 3`) or user-selectable `8 / 12` per page, active Prev/Next + numbered page buttons, **6 category pills + Difficulty + License + Sort (`Featured`, `Price`, `Rating`, `Duration`)** filters, and rating/learner metadata on every card.
41. **[A6]** Build **Course Detail & Bundle Checkout Modal/Drawer** (`<dialog>`): hero artwork, rating/learners, syllabus modules accordion, prerequisites, live seats (`1–25`), cohort start dates, 30d Cloud Sandbox toggle, deterministic volume discount breakdown, **Reserve Cohort Hold**, and **Negotiate in ArbiterMesh ↗** (passing clean non-secret `?track=<id>`).
42. **[A6]** Add **Topbar Reservations Bag icon + Slide-Over Drawer** (badge count when holds `> 0`, persisted in `localStorage`) replacing the empty homepage box; move the 3 scraped policy strings (`#attribution-policy`, `#cancellation-policy`, `#mcp-endpoint-note`) into a sleek minimal **Footer** preserving exact IDs.
43. **[A6]** Wire SkillForge's floating Copilot Drawer (`data-agent-check` marks + interactive `Assisted | Auto Scout` mode toggle replacing static `"Ask First"` pill + `API Key Settings` label matching `SETTINGS_WORDS`).
44. **[A6]** Fix `bridge/reserve-window.js` styling (add `.bridge-head`/`.pill`/`.pill-bridge`, base `.btn` classes, dark-mode safe CSS tokens replacing hardcoded `#FFFFFF`).

### Phase 5 — ArbiterMesh Desk Viewport-Locked Redesign (`A7`)
45. **[A7]** **Remove** the visible `"Neuro SAN Browser Runtime Console"` (`#agent-app`) completely from `arbitermesh-desk/index.html`.
46. **[A7]** Fix desktop **`100dvh` viewport-locked split workspace** (`height: calc(100dvh - 58px); overflow: hidden;`): left catalog/deal pane scrolls independently, right **Deal Copilot** stays pinned full-height with **composer ALWAYS visible without scrolling** on `1366×768` AND `1440×900`!
47. **[A7]** Keep `4×2` (or `3`-col below `1180px`) course cards draggable (`Drag → AI`), add **pagination (`Page 1 / 3` across all 24 courses)** + **Sort/Difficulty filters**, wire `?track=<id>` deep-link on load, and add a **floating mobile FAB** when `<=1080px` so users can always reopen the AI drawer easily.
48. **[A7]** Redesign the **Active Deal Card** layout (fix orphaned `Open License` checkbox wrap!), remove all `"Origin 2"` & `"sly_data"` jargon from default customer UI (use plain English: *"Private Budget Shield: Active"*), and label topbar button **`API Key`** / `aria-label="API Key Settings"` (matching `SETTINGS_WORDS`).
49. **[A7]** Upgrade **`Receipts & Audit`** view: restore **Pareto SVG X-axis ticks & SLA label**, add chart legend & hover tooltip, wire **sample live trace quick-action** when `AG-UI Events === 0`, persist receipts & consent logs in `localStorage`, and ensure zero console errors.

### Phase 6 — Conformance, Real Gemini Multi-Agent Testing & Visual QA (`A8`)
50. **[A8]** Add `packages/catalog-kit` & `thread-store` tests to `scripts/run_tests.mjs`, run `sync_kit.mjs`, `build_all.mjs --check`, and verify **all unit tests pass** on Node 22.
51. **[A8]** Run **real live end-to-end multi-agent tests with your `GEMINI_APIKEY`** (in-memory only): verify parallel health probe returns only the 4 live fast models, run `deal_coordinator` → `catalog_scout` (MCP) → `terms_auditor` (Nash), verify `Working… ^` tree, skeleton loader, `Stop generating`, Follow-Up chips, Action Bar telemetry, `"THIS CHAT SO FAR"` meter, and zero secret leakage.
52. **[A8]** Deploy both origins to Cloudflare Pages, verify **`check_site.mjs --scripted-only`** (`Result: PASS` in `"marks"`/`"generic"` mode with **ZERO visible runtime console!**), **`check_partner.mjs`** both directions (`OK`), and **visual QA screenshots** across `1440×900`, `1366×768`, Dark Mode, and `390×844` Mobile.
