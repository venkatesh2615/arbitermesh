# 01 — Research & Product Positioning

## Why the Previous Iteration Was Rejected
The v1/v2 iteration failed to meet flagship product standards in five concrete areas:
1. **Visual Identity:** Used generic indigo SaaS colors instead of Cognizant's authoritative **Midnight Navy (`#000048`) + Enterprise Blue (`#2F78C4`) + Digital Cyan (`#26EFE9` / `#0891B2`)** visual language.
2. **Broken Responsive Hierarchy:** KPI numbers (`$4,647.50`, `$5,200.00`) overflowed card borders in split panes; nested scrollbars crushed the chat area (`details.ns-settings` exposed inline under the composer).
3. **Demo-Style Catalog:** Only 3 text-only course cards with no imagery, no course discovery experience, and no toggleable right-side copilot drawer.
4. **Hardcoded Provider UX:** Single-key form with static model dropdowns instead of a **simultaneous multi-key Vault** that dynamically queries provider `/models` endpoints and lets users switch across all configured keys inside a **VS Code Copilot-style composer dropdown**.
5. **Basic Chat UI:** Raw plain-text bubbles instead of an **AG-UI v1.0** event-driven harness with streaming Markdown bubbles, collapsible Reasoning accordions, inline Tool Call cards, HITL approval gates, RFC 6902 shared-state patches, and a **3D iridescent orb**.

## Verified External Research Summary
| Source / Standard | Key Takeaways Applied to ArbiterMesh & SkillForge |
|---|---|
| **Cognizant Visual Identity** | `#000048` Midnight Navy anchor, `#000033` deep surface, `#248D95` Teal, `#82C7DE` Light Blue, `#26EFE9` Digital Cyan accent, crisp neutral whites & slates. *Eligibility note:* Color palette only—zero trademarked Cognizant logos used in project assets. |
| **AG-UI Protocol v1.0 (`docs.ag-ui.com`)** | 31 typed events across lifecycle, text messages, reasoning (including encrypted value), tool calls, state snapshot/delta (RFC 6902 JSON Patch), activity snapshots, subagent runs, and HITL interrupts. |
| **CopilotKit & AG-UI Dojo (`dojo.ag-ui.com`)** | Two-zone layout: Shared Generative Canvas (main stage) + Collapsible Conversational Rail (right drawer toggle). Semantic colors distinguish thinking vs. acting vs. approval vs. completion. |
| **A2UI 1.0 & Generative UI (`a2ui.org`)** | Agents emit structured data cards rendered natively from trusted client components (course cards, quote strips, Pareto plots, provenance badges). |
| **shadcn AI Chat v2 Pattern** | Calm centered welcome canvas with floating **3D iridescent orb**, greeting, unified rounded composer with inline model pill + quick chips, clean left sidebar rail. |
| **VS Code Copilot Chat Harness Switcher** | Bottom-left dropdown inside the composer listing every configured provider/harness and its live fetched models, plus interaction mode selector (`Ask First` / `Interactive`). |
| **Course Storefront Pattern** | Crisp **8 courses per page** grid with unique 16:9 generated hero imagery, duration/license/seat badges, clean titles/excerpts, and a floating right-side **Copilot toggle**. |
| **Open Agentic Web Spec (MVP 0.3)** | Browser-native execution with untouched `runtime/`, public CORS JSON manifests, consent-gated cross-origin calls (`allowed_peers`), Streamable HTTP MCP `2025-06-18`, and `check_site.mjs` Stage 1 conformance. |

## Core Product Contract (No Clutter, No Demo Fluff)
- **Origin 1 — ArbiterMesh (`arbitermesh-desk.pages.dev`):** Flagship Open Agentic Multi-Condition Negotiation, Course Procurement, Multi-Provider AI Workspace & Provenance Studio.
- **Origin 2 — SkillForge Academy (`skillforge-academy.pages.dev`):** Standalone 8-course Enterprise AI & Agentic Web Academy with bespoke imagery, dynamic `/mcp` server (serving all 8 courses + live quotes), Action Bridge, and matching Cognizant-inspired design system + floating Copilot drawer.
- **Reusable Open-Source Kits (`packages/`):**
  - `packages/arbiter-kit/`: Deterministic Nash Arbiter, `sly_data` guard, ECDSA P-256 provenance receipts, theme-aware `<arbiter-receipt-badge>`.
  - `packages/ag-ui-kit/`: Zero-dependency AG-UI v1.0 event bus adapter, optimistic auto-closing streaming Markdown parser, multi-provider dynamic model registry & key vault, and 3D procedural iridescent orb.
