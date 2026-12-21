# 08 — ArbiterMesh Desk Pages (Origin 1 — Flagship Uncluttered Workspace)

## Layout Architecture (Inspired by shadcn AI Chat v2 + AG-UI Dojo)
Replace the cluttered triple-stack layout with a crisp, purposeful **3-Zone App Shell**:
1. **Compact Left Navigation Rail (`232px` on desktop, collapsible drawer on mobile):**
   - Original **ArbiterMesh** Midnight Navy geometric mark + wordmark.
   - **+ New Deal Session** primary CTA button.
   - Primary Views (clean, only what is needed!):
     - **Course Market (8)** — Visual 4×2 grid of all 8 courses synced dynamically from SkillForge `/mcp` (with bespoke imagery!) where clicking `"Negotiate"` loads the course straight into the Deal Studio.
     - **Deal Studio** — Clean KPI strip (fixed `clamp()` sizing, zero overflow!), Mandate & Sealed `sly_data` Vault, Multi-Condition Comparison Matrix, and Interactive Pareto Frontier SVG.
     - **AI Workspace** — Full centered **shadcn AI Chat v2** canvas with our **3D Iridescent Neural Orb**, greeting, unified composer + model picker, and starter action chips!
     - **Provenance & Audit** — ECDSA P-256 Receipt Ledger + `<arbiter-receipt-badge>`, **AG-UI 31-Event Live Stream Inspector**, TraceBus metrics, and 8-Point Spec/Security Audit.
   - Recent local deal sessions list (persisted cleanly in `localStorage`).
   - Bottom pinned actions: **API Keys & Models Vault** (opens multi-key modal showing live connection count, e.g., `2 keys ready`) + **SkillForge ↗** + Theme toggle.
2. **Main Fluid Canvas (`flex: 1; min-width: 0`):**
   - Top slim bar (`56px`): View title + breadcrumb, Search / `Ctrl+K` pill, subtle **Copilot Drawer Toggle** button (`Ask Copilot` — opens right rail from ANY page!).
   - Zero cramped side-by-side squeezing! When Copilot Drawer opens on desktop (`>=1280px`), it overlays cleanly or splits gracefully while keeping KPI cards in `grid-template-columns: repeat(auto-fit, minmax(190px, 1fr))` so numbers NEVER clip!
3. **Toggleable Right AG-UI Copilot Drawer (`440px` slide-in / floating bottom-right pill when closed):**
   - Shares the exact same `ag-ui-renderer` thread & session as the **AI Workspace** view (one live source of truth — switching between Market, Deal Studio, and AI Workspace keeps your conversation intact!).

## What We Removed (Eliminating Clutter & Demo Noise)
- Removed permanent right-side crushed box squeezing Deal Studio & AI Workspace.
- Removed redundant double headers inside the chat panel.
- Removed exposed inline `▼ ⚙ AI model settings` scrollbar wall under the composer (kept tucked as a clean single-line `Runtime BYOK` conformance control inside the Settings modal / collapsed footer).
- Removed repetitive technical jargon paragraphs from default customer cards.
- Kept ALL required Open Agentic Web capabilities: 4-agent `.hocon` (`deal_coordinator`, `catalog_scout`, `terms_auditor`, `settlement_clerk`), `sly_data` vault, deterministic Nash bargaining, live `/mcp` probe, consent gates, ECDSA P-256 provenance receipts, and untouched `runtime/`.
