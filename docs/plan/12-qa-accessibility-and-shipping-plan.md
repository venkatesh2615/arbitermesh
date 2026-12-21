# 12 — QA, Google Gemini Live Verification, Accessibility & Shipping Plan

## 1. Automated Unit, Build & Conformance Gates
- `node scripts/sync_kit.mjs` — sync `packages/arbiter-kit/` + `packages/ag-ui-kit/` into both apps' `vendor/` directories.
- `node scripts/build_all.mjs --check` — 0 errors / 0 warnings on both `.hocon` → `.network.json` builds.
- `node scripts/run_tests.mjs` — All unit tests passing (`arbiter-kit`, `ag-ui-kit` including streaming markdown auto-closer & AG-UI event adapter & Gemini dynamic model normalizer, `skillforge-academy` 8-course + MCP tests, `arbitermesh-desk` 4-agent + relay tests).
- `check_site.mjs --scripted-only` on both live `*.pages.dev` URLs → `Result: PASS`.
- `check_partner.mjs` both directions → `OK`.

## 2. Dynamic Google Gemini API Key Testing Checklist (Live User Run)
1. Open **API Keys & Models Vault** (sidebar button or composer model pill → `Manage API Keys…`).
2. Paste a real Google AI Studio key (`AIza...` or `AQ....`).
3. Verify auto-detection highlights **Google Gemini**, clicks **Verify & Fetch Models**, and populates the **live model list** returned by `generativelanguage.googleapis.com/v1beta/openai/models` (or native `v1beta/models` fallback) with HTTP status + `ms` latency.
4. Close modal and open the **VS Code Copilot-style composer model picker** → verify Google Gemini models appear dynamically under their provider group!
5. Send `"Compare the 8 courses on SkillForge and recommend the best bundle under my ceiling"` → confirm:
   - 3D orb transitions `idle → thinking → tool → done`.
   - Collapsible Reasoning accordion appears & auto-collapses when final Markdown streams.
   - Streaming Markdown renders tables, lists, bold, and code blocks smoothly with zero flicker.
   - Inline Tool Call card executes and transitions spinner → emerald checkmark.
   - AG-UI Event Stream tab in **Provenance & Audit** logs typed events (`RUN_STARTED`, `TEXT_MESSAGE_CONTENT`, `TOOL_CALL_*`, `STATE_DELTA`, `RUN_FINISHED`).
6. Add a **second** key (e.g., Mozilla Otari or OpenRouter) → confirm composer dropdown lists **both providers' live models simultaneously** and switching works live without reload!

## 3. Visual, Responsive & Accessibility Matrix
- **Viewports Verified via Browser QA:** `1440×900` (Light & Dark), `1280×720`, `768×1024` (Tablet), `390×844` (Mobile).
- **Zero-Tolerance Visual Checks:**
  - Zero horizontal overflow (`scrollWidth <= clientWidth`).
  - Zero KPI number clipping or box spill (`$4,647.50`, `$5,200.00`, `$17,550.00`).
  - All **8 bespoke course images** load (`naturalWidth > 0`, `aspect-ratio: 16/9`, crisp framing).
  - Floating **Copilot Toggle** works smoothly on both apps without overlapping key CTAs.
  - Zero nested cramped scrollbars inside Copilot Drawer.
  - WCAG 2.2 AA contrast (`>= 4.5:1` text, `>= 3:1` UI borders/icons), keyboard navigation (`Ctrl+K`, `Ctrl+J`, `Escape`, Tab focus trap in modals), `aria-expanded`, `aria-live="polite"`, `prefers-reduced-motion`.
  - Zero console errors and zero 4xx/5xx asset failures.

## 4. Shipping & Devpost Checklist (Before Jan 11, 2027, 9:30 PM IST)
- Push clean commits to `https://github.com/venkatesh2615/arbitermesh` (`main`).
- Verify GitHub Actions CI passes on Node 22.
- Deploy both origins to Cloudflare Pages (`skillforge-academy`, `arbitermesh-desk`).
- Run `check_site.mjs` with `CONFORMANCE_OTARI_API_KEY` for live `P2` pass.
- Open PR on `cognizant-ai-labs/agentic-web` (`docs/agentic_websites.md`).
- Record `<2 min` English-narrated demo video and submit on Devpost (personal account, Employee Prize category, with honest Otari feedback).
