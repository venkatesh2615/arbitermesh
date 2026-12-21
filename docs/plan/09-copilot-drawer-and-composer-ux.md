# 09 — Copilot Drawer, Composer & VS Code-Style Model Picker UX

## Floating Toggle & Drawer Modes
- **Closed (Default on Course Market & Deal Studio):** Clean floating pill anchored bottom-right (`bottom: 20px; right: 20px`) with subtle Midnight Navy surface, live tiny status dot (Emerald when a real key like Gemini/Otari is ready, Amber when unconfigured), and label `"Ask Copilot"` + keyboard hint (`Ctrl+J`).
- **Open (Drawer Mode):** Slides smoothly in from the right (`width: min(440px, 100vw)`), pinned full-height with crisp shadow, backdrop scrim on mobile/tablet (`< 1080px`), `Escape` to close, focus restoration.
- **Expanded (AI Workspace Full View):** Centers the conversation thread (`max-width: 780px`) with the large **3D Iridescent Neural Orb** (`136px`) floating above `"Good morning — How can ArbiterMesh help today?"` and 4 crisp quick-intent chips (`Negotiate Bundle`, `Compare 8 Courses`, `Audit Provenance`, `Guardrail Test`).

## VS Code Copilot-Style Unified Composer Bar
Single cohesive rounded container (`border-radius: 18px`, subtle focus glow ring in `--cog-blue` / `--cog-cyan`):
- **Top Context Strip (only when chips attached):** Removable `@skillforge`, `@terms_auditor`, or `#sf-multiagent-pro` context pills + `sly_data: Sealed` indicator.
- **Input Area:** Auto-growing `<textarea>` (`min 1 row, max 5 rows`, `Enter` sends, `Shift+Enter` newline, placeholder `"Ask anything, type @agent or #course to add context…"`).
- **Bottom Composer Toolbar (Modeled Directly on VS Code Copilot Chat):**
  - Left side:
    1. **Provider / Model Switcher Pill** (`[G] gemini-2.5-flash ▾`): Opens a crisp upward **popover menu** listing:
       - `Auto (Best Configured)` — dynamically chooses best available verified model across all saved keys.
       - Every configured provider section (`Google Gemini`, `Mozilla Otari`, `OpenAI`, `Anthropic Claude`, `Azure OpenAI`, `OpenRouter`, `Custom / Ollama`) with its **live dynamically fetched models** (no fake lists!).
       - Bottom action item: **`Manage API Keys & Models…`** (opens Multi-Key Vault modal).
    2. **Harness / Mode Pill** (`Ask First` / `Interactive`) showing human-in-the-loop approval state.
  - Right side:
    - **Attach Context (`@`)** button
    - **New Chat (`+`)** button
    - **Send / Stop** circular button (`#000048` in light mode, `#26EFE9` with `#000048` icon in dark mode).

## Zero-Clutter Compatibility Layer for `check_site.mjs`
The untouched `runtime/` (`#agent-app`) mounts silently inside a clean host section with `details.ns-settings` collapsed behind a crisp minimal `"Conformance BYOK"` disclosure so:
- Human visitors see ONLY our flagship AG-UI thread & unified composer.
- `check_site.mjs` can still discover `#ns-key`, `#ns-apply`, `#ns-input`, `#ns-send`, `details.ns-settings`, drive real scripted/live turns, and observe streamed assistant replies mirrored immediately inside `#agui-thread`!
