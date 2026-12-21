# 06 — 3D Visual Hero Orb & Bespoke Course Image Plan

## 1. Procedural 3D Iridescent Neural Orb (`packages/ag-ui-kit/neural-orb.mjs`)
Inspired by the calm glass orb in modern AI chat canvases, custom-built with **zero external CDN dependencies** using high-DPI HTML5 `<canvas>` 2D/3D spherical shading + animated Fresnel iridescence:
- **Color Palette (Cognizant-Aligned):** Deep Midnight Navy core (`#000048`), soft Enterprise Blue mid-refraction (`#1C5AA6`), glowing Electric Cyan (`#26EFE9`) & Teal (`#248D95`) caustics, and delicate prism rim highlight (`#A5F3FC` / `#818CF8`).
- **AG-UI State Reactivity:**
  - `idle`: Gentle slow breathing rotation (`~0.18 rad/s`).
  - `thinking` (`REASONING_START`): Accelerated inner harmonic waves, pulsing cyan-violet ring.
  - `tool` (`TOOL_CALL_START`): Orbital telemetry nodes tracing around the sphere surface.
  - `approval` (`HITL interrupt`): Warm amber rim halo signaling human review required.
  - `done` (`RUN_FINISHED`): Smooth emerald shimmer settle back to calm idle.
  - `error`: Brief crimson pulse fading to idle.
- **Performance & Accessibility:** `devicePixelRatio` capped at `2`, pauses when hidden via `IntersectionObserver` / `document.visibilitychange`, renders static crisp glass orb under `prefers-reduced-motion: reduce`, `aria-hidden="true"`.

## 2. Eight Bespoke Generated Course Hero Images (`16:9`, Local Assets)
Stored under `apps/skillforge-academy/assets/courses/` and copied/served identically by `apps/arbitermesh-desk/assets/courses/` (or served cross-origin from SkillForge? Local copy keeps both origins 100% self-contained with zero broken images!). Zero stock watermarks, cohesive **Midnight Navy + Electric Cyan + Enterprise Blue + warm clean studio highlights** aesthetic:

| # | Course ID | Filename | Visual Art Direction |
|---|---|---|---|
| 1 | `sf-multiagent-pro` | `01-multiagent-systems.png` | Architectural 3D glass nodes connected by glowing cyan light bridges above a midnight navy pedestal |
| 2 | `sf-mcp-protocol-lab` | `02-mcp-protocol-lab.png` | Clean isometric fiber-optic data hub with luminous teal API conduits and minimalist workstation |
| 3 | `sf-trust-provenance-kit` | `03-trust-provenance.png` | Translucent cryptographic crystal shield interlocking SHA-256 glass blocks in deep navy & cyan |
| 4 | `sf-gemini-agent-studio` | `04-gemini-agent-studio.png` | Modern sleek laptop displaying crisp multi-modal AI node canvas, soft blue-cyan studio rim lighting |
| 5 | `sf-agui-design-systems` | `05-agui-design-systems.png` | Floating layered translucent UI glass panels, markdown cards, and crisp chart layers in daylight blue |
| 6 | `sf-ai-evals-observability` | `06-ai-evals-observability.png` | Precision glass telemetry dashboard prisms showing rising emerald & cyan signal waves |
| 7 | `sf-enterprise-security` | `07-enterprise-security.png` | Minimalist deep-navy firewall vault gate with luminous teal biometric laser lines and clean glass geometry |
| 8 | `sf-agentic-commerce` | `08-agentic-commerce.png` | Balanced translucent equilibrium scales hovering over glowing cyan Pareto curves in clean studio light |

## Image Optimization Rules
- Intrinsic `width="640" height="360"` + CSS `aspect-ratio: 16 / 9; object-fit: cover;` (zero Cumulative Layout Shift!).
- `loading="lazy"` on below-the-fold cards; `decoding="async"`.
- Descriptive `alt` text on every course card thumbnail.
