# 07 — SkillForge Academy Pages (Origin 2 — 8 Courses Per Page)

## Role in the Open Agentic Web
SkillForge Academy (`https://skillforge-academy.pages.dev/`) is the standalone **Independent Course Provider** peer origin. It hosts an **8-course enterprise AI catalog**, a live Streamable HTTP `/mcp` server (`2025-06-18`), a CORS Action Bridge for cross-origin partner reservations, and a matching **AG-UI floating Copilot Drawer**.

## Page Architecture (Clean, Storefront-Grade)
1. **Top Navigation Bar (Sticky on desktop, static compact on mobile):**
   - Left: Custom geometric **SkillForge** SVG mark + wordmark.
   - Center: Live search bar (`Search courses, skills, licenses…`) + Category pills (`All 8`, `Multi-Agent`, `Protocols & MCP`, `UI & AG-UI`, `Trust & Security`).
   - Right: Live protocol status pill (`MCP Live`), **ArbiterMesh Desk ↗** link, Theme toggle, and **Ask Copilot** drawer trigger button (`[Orb dot] Copilot`).
2. **Compact Hero Banner (Midnight Navy `#000048` → Teal `#1C5AA6` gradient with subtle 3D Neural Orb accent):**
   - Crisp heading: *"Enterprise AI & Agentic Web Academy"*
   - Single-line subtitle explaining open-attribution licensing (`Apache-2.0`, `CC-BY-4.0`, `MIT`) and deterministic volume quotes.
   - Zero clutter, zero redundant dev paragraphs.
3. **8-Course Grid (Strictly 8 courses per page, responsive):**
   - Desktop (`>= 1280px`): **4 columns × 2 rows** (clean visual balance).
   - Laptop (`960px–1279px`): **3 columns** (paginates cleanly or balanced wrap).
   - Tablet (`640px–959px`): **2 columns × 4 rows**.
   - Mobile (`< 640px`): **1 column**.
   - **Each Course Card contains ONLY high-signal elements:**
     1. Crisp `16:9` bespoke hero image (`assets/courses/01-*.png`..`08-*.png`).
     2. Compact top badge row (Category + Open License pill).
     3. Title (max 2 lines) & crisp 2-line excerpt.
     4. Metadata strip: Duration (`5 days`), Seats left (`14 left`), Ask price (`$1,800`).
     5. Action row: **View Syllabus** (opens clean `<dialog>`) + **Select** (adds to bundle configurator).
   - **Pagination Bar** (`Showing 1–8 of 8 courses · Page 1 of 1`, wired dynamically for `PAGE_SIZE = 8` so filtering or adding Page 2+ tracks works seamlessly with zero hardcoded markup!).
4. **Slide-Out Bundle & Seat Reservation Drawer / Section:**
   - Displays selected track, live seat count (`1–25` updating on `input`!), optional 30-day Cloud Sandbox add-on, dynamic cohort start dates relative to today's clock, deterministic volume discount (`5%` at 3+ seats, `10%` at 5+ seats), and validated seat-hold submission with optimistic version locking.
   - Keeps `sly_data` private hold reference (`provider_hold_ref`) isolated to upstream callers only.
5. **Right-Side Floating Toggle Copilot Drawer:**
   - Closed state: sleek floating bottom-right Midnight Navy pill button (`✦ Ask SkillForge Copilot` with pulsing cyan dot).
   - Open state: crisp `440px` slide-in right drawer hosting the **AG-UI v1.0 chat** (3D orb mini header, streaming Markdown bubbles, reasoning accordions, tool cards, VS Code Copilot-style multi-key model picker, unified composer).
   - Zero cramped inline settings box inside chat!

## 8-Course Dynamic Catalog (Served Identically by UI, Site Actions, Bridge & `/mcp`)
1. `sf-multiagent-pro` — **Neuro SAN & Multi-Agent Systems Bootcamp** (`Multi-Agent`, Apache-2.0, `$1,800`, 5d, 14 seats)
2. `sf-mcp-protocol-lab` — **Streamable HTTP MCP & WebMCP Production Lab** (`Protocols & MCP`, CC-BY-4.0, `$1,450`, 3d, 22 seats)
3. `sf-trust-provenance-kit` — **AI Commons Provenance & Cryptographic Receipts** (`Trust & Security`, MIT, `$1,150`, 2d, 30 seats)
4. `sf-gemini-agent-studio` — **Google Gemini Multimodal Tool & Agent Studio** (`Multi-Agent`, Apache-2.0, `$1,350`, 3d, 18 seats)
5. `sf-agui-design-systems` — **AG-UI, A2UI & Generative Interface Engineering** (`UI & AG-UI`, MIT, `$1,550`, 4d, 16 seats)
6. `sf-ai-evals-observability` — **Agent Observability, TraceBus & Eval Harnesses** (`Trust & Security`, Apache-2.0, `$1,250`, 2d, 25 seats)
7. `sf-enterprise-security` — **Prompt-Injection Defense & Zero-Leak sly_data** (`Trust & Security`, CC-BY-4.0, `$1,600`, 4d, 12 seats)
8. `sf-agentic-commerce` — **Deterministic Arbitration & Agentic Deal Markets** (`Protocols & MCP`, MIT, `$1,700`, 5d, 15 seats)
