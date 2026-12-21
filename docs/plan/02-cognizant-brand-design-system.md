# 02 — Cognizant-Inspired Brand Design System

> **Compliance Note:** This palette draws directly on Cognizant's documented Midnight Navy / Teal / Cyan color heritage while using 100% original **ArbiterMesh** and **SkillForge Academy** names, geometric SVG marks, and bespoke imagery (no unauthorized corporate logos).

## Core Brand Anchors
| Token | Hex | Usage |
|---|---|---|
| `--cog-navy` | `#000048` | Primary brand anchor, top hero headers, user bubbles (light), send CTA, dark-mode logo mark base |
| `--cog-navy-900` | `#000033` | Deep midnight header gradients, dark canvas foundation (`--bg-app` dark) |
| `--cog-navy-800` | `#0A1154` | Dark elevated cards, sidebar rail hover, active nav |
| `--cog-blue` | `#1C5AA6` | Accessible interactive primary link / secondary focus / light-mode buttons |
| `--cog-teal` | `#248D95` | Tool call accents, SkillForge companion anchor, verified protocol states |
| `--cog-cyan` | `#26EFE9` | High-energy dark-mode glow, 3D orb rim light, streaming progress hairline (never body text on white!) |
| `--cog-cyan-ink` | `#0E7490` | Accessible WCAG AA cyan text/border on light surfaces (`>= 5.3:1` contrast on `#FFFFFF`) |
| `--cog-sky` | `#82C7DE` | Subtle tint highlights, chart frontier lines, dark-mode secondary metadata |

## Surface Hierarchy (Light Default & Obsidian Navy Dark)
| Token | Light Mode (`Daylight Navy`) | Dark Mode (`Midnight Studio`) |
|---|---|---|
| `--bg-app` | `#F4F7FB` | `#05081A` |
| `--bg-surface` | `#FFFFFF` | `#0B1130` |
| `--bg-elevated` | `#F8FAFD` | `#101940` |
| `--bg-inset` | `#EDF2F8` | `#162252` |
| `--border` | `#D8E1EE` | `#223062` |
| `--border-strong` | `#B8C7DD` | `#324584` |
| `--text` | `#000048` (Midnight ink — `17:1` on white) | `#F1F5FF` (`16:1` on `#0B1130`) |
| `--text-secondary` | `#2F3E61` (`10:1`) | `#B9C6E4` |
| `--text-muted` | `#526282` (`6.0:1` — WCAG AA safe) | `#8598C2` (`5.4:1`) |

## AG-UI Semantic Event Color Coding
| Event Family | Light Accent / Tint | Dark Accent / Tint | Visual Cue |
|---|---|---|---|
| **Active Run / Streaming** (`RUN_STARTED`, `STEP_STARTED`) | `#1C5AA6` / `#EBF3FC` | `#38BDF8` / `rgba(56,189,248,0.14)` | Pulsing dot + 2px top progress shimmer |
| **Reasoning / Thinking** (`REASONING_*`) | `#475569` / `#F1F5F9` | `#94A3B8` / `rgba(148,163,184,0.10)` | Muted italic monospace accordion (auto-collapses) |
| **Tool Calls & State Deltas** (`TOOL_CALL_*`, `STATE_DELTA`) | `#0E7490` / `#ECFEFF` | `#26EFE9` / `rgba(38,239,233,0.12)` | Cyan badge + 1.2s cyan outline flash on mutated DOM cards |
| **Human-in-the-Loop Gate** (`INTERRUPT`, `consent`) | `#B45309` / `#FFFBEB` | `#FBBF24` / `rgba(245,158,11,0.14)` | Amber border + explicit Approve / Decline buttons |
| **Verified / Completed** (`RUN_FINISHED`, `ECDSA OK`) | `#047857` / `#ECFDF5` | `#34D399` / `rgba(52,211,153,0.14)` | Static emerald check badge |
| **Error / Refusal / Tamper** (`RUN_ERROR`, `4xx`) | `#BE123C` / `#FFF1F2` | `#FB7185` / `rgba(244,63,94,0.14)` | Crimson inline alert with expandable raw payload |
| **Sealed Private Context** (`sly_data`) | `#000048` / `#ECEFF9` | `#26EFE9` / `rgba(38,239,233,0.10)` | Shield icon + vault lock badge |

## Typography, Radii & Elevation
- **Display / UI Sans:** `Inter` (`400, 500, 600, 700, 800`), tight display tracking `-0.025em`.
- **Code / Numeric Mono:** `JetBrains Mono` (`400, 500, 600`), mandatory `font-variant-numeric: tabular-nums` on all prices, latencies, token counts, and KPIs.
- **Responsive KPI Sizing:** `font-size: clamp(1.1rem, 1.8vw, 1.55rem)` with `min-width: 0; overflow-wrap: anywhere` so numbers NEVER clip or spill outside card borders.
- **Radii:** Cards `14px`, Course Images `10px`, Bubbles `16px` (`4px` tail), Composer `18px`, Pills `999px`.
- **Motion:** `150ms cubic-bezier(0.22, 1, 0.36, 1)` micro-transitions; drawer slide `220ms`; all animations disabled under `@media (prefers-reduced-motion: reduce)`.
