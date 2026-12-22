# 03 — Shared 24-Course `catalog-kit` & SkillForge Academy Redesign

## Zero-Duplication Single Source of Truth (`packages/catalog-kit/`)
Synced automatically into BOTH `apps/skillforge-academy/vendor/catalog-kit/` and `apps/arbitermesh-desk/vendor/catalog-kit/` by `scripts/sync_kit.mjs`.

### Files
- `courses.mjs`: **24 distinct enterprise AI & Open Agentic Web courses** across **6 balanced categories (4 courses each)**:
  1. **Multi-Agent** (`Neuro SAN Bootcamp`, `Gemini Multimodal Studio`, `Hierarchical Agent Patterns`, `Swarm Consensus & Planning`)
  2. **Protocols & MCP** (`Streamable HTTP MCP Lab`, `WebMCP Browser Tools`, `Cross-Origin Action Bridges`, `Agent Discovery & NandaIndex`)
  3. **AG-UI & Design** (`AG-UI & Generative Interfaces`, `Streaming Markdown Systems`, `A2UI Declarative Catalogs`, `WCAG 2.2 AI UX Patterns`)
  4. **Trust & Security** (`AI Commons Provenance Kit`, `Prompt-Injection Defense`, `Zero-Leak Private Context`, `SSRF & Edge Relay Hardening`)
  5. **Cloud & LLMOps** (`Agent Observability & TraceBus`, `Deterministic Eval Harnesses`, `Mozilla Otari Routing & Budgets`, `Multi-Provider Fallback Ops`)
  6. **Agentic Commerce** (`Nash Bargaining & Markets`, `Multi-Condition SLA Scoring`, `Signed Mandate Workflows`, `Anti-Oracle Pricing Defenses`)
- `pricing.mjs`: `computeDeterministicQuote()`, `getLiveCalendar()`, `formatUsd()`, `validateHoldRequest()`, `buildPeerOffers(course, seats, addon, liveQuote)`.
- `query.mjs`: `queryCourses({ group, license, difficulty, query, sort, page, pageSize })` returning `{ items, total, page, pageSize, totalPages, hasMore, facets }`.
- Zero hardcoded `"8"` anywhere in titles, heroes, filter pills, search placeholders, `/mcp`, or `site-actions.js`!

### Visual Imagery Strategy (24 Cards)
- Each course maps cleanly to one of our 8 high-resolution bespoke Midnight Navy + Electric Cyan 3D studio hero images (`01-*.jpg`–`08-*.jpg`) matched by domain theme — **with distinct category color accent badges, difficulty tag, rating (`★ 4.9`), and learner count (`1.4k learners`)** so no two cards on a page look identical! (Optionally generate additional unique covers in a follow-up media batch.)

## SkillForge Academy Storefront Redesign (Page 1 = Pure Discovery)
- **Removed from Page 1:**
  - `Neuro SAN Runtime & Conformance Console` (deleted completely!)
  - Inline `Configure Bundle & Reserve Cohort Hold` (moved to **Course Detail & Bundle Checkout Modal/Drawer**!)
  - Empty `Session Cohort Holds` homepage box (moved to **Topbar Reservations Bag icon + Slide-Over Drawer**, persisted in `localStorage`!)
- **Page 1 Layout:**
  1. Sticky slim topbar: Brand | **Reservations Bag (`0`)** | **API Key** | **ArbiterMesh ↗** | Theme | **Ask Copilot**.
  2. Compact Midnight Navy hero (`~165px` height desktop) — dynamic count `"24 production-grade tracks…"`, subtle 3D orb, zero `"Origin 2"` jargon!
  3. Filter & Sort toolbar: `All (24)` + 6 category pills + Difficulty/License filter + Sort (`Featured`, `Price Low→High`, `Top Rated`, `Fastest SLA`) + Search.
  4. Responsive Grid (**8 per page** → `Page 1 / 3` active pagination with Prev / `1 2 3` / Next!).
  5. Clicking **any course** opens the **Course Detail & Bundle Checkout Modal/Drawer** (overview, rating/learners, syllabus modules, prerequisites, seats `1–25` live discount, sandbox toggle, cohort date picker, **Reserve Cohort Hold**, and **Negotiate in ArbiterMesh ↗** via `?track=<id>`).
  6. Clean minimal **Footer** preserving `#attribution-policy`, `#cancellation-policy`, and `#mcp-endpoint-note` IDs for `App.factsIn` & `bridge/bridge-actions.js`.
- **`bridge/reserve-window.js`:** Add missing `.bridge-head`/`.pill`/`.pill-bridge` styles, base `.btn`, and dark-mode safe tokens (replacing hardcoded `#FFFFFF`).
