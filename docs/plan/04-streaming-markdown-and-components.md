# 04 — Streaming Markdown & AG-UI Component Renderer

## 1. Optimistic Auto-Closing Streaming Markdown Parser (`markdown-stream.mjs`)
Built with zero external dependencies and strict **XSS safety** (all raw HTML escaped first; URLs restricted to `https:`, `http:`, `mailto:`, and safe relative `./`/`/` paths):
- **Buffer by `messageId`:** Progressive `TEXT_MESSAGE_CONTENT` chunks append to a message buffer; DOM patches run on `requestAnimationFrame` coalescing to stay 60fps with zero layout thrash.
- **Auto-Closing Mid-Stream Stabilizer:** While `streaming === true`:
  - Odd count of ```` ``` ```` fences → appends closing `\n```` before parsing so code blocks never break downstream layout.
  - Unclosed inline backtick `` ` `` → closes cleanly.
  - Unclosed `**bold**` or `*italic*` → balances markers cleanly.
  - Partial GFM table row → pads trailing delimiter cleanly so columns align immediately.
- **Supported Markdown Elements:** Headings (`h1–h4`), paragraphs, bold/italic/strikethrough, inline `code`, fenced code blocks with language badge + **one-click Copy button** (lightweight token highlighter for JS/JSON/HOCON/Python/Bash), GFM tables in scrollable wrapper, ordered/unordered/task lists, blockquotes, horizontal rules, links (`rel="noopener noreferrer"`), and inline numeric citation chips `[1]`.

## 2. Reasoning / Thinking Accordion
- Rendered pinned above the assistant Markdown bubble when `REASONING_START` arrives.
- While streaming: subtle animated pulse `"Thinking… (2.3s)"` with muted slate monospace lines.
- On `TEXT_MESSAGE_START` (or `REASONING_END`): auto-collapses to `"Thought for 2.3s ▾"` so final answers stay prominent. Clicking expands/collapses cleanly with `aria-expanded`.
- Also shows **sealed `sly_data` reasoning privacy pill** (`REASONING_ENCRYPTED_VALUE` indicator) when the deterministic arbiter evaluates the hidden ceiling.

## 3. Inline Tool Call Cards
- **Running:** Cyan border tint, animated ring spinner, tool icon, friendly title (e.g., `Querying SkillForge /mcp · compute_bundle_quote`), live formatted JSON args.
- **Completed:** Transitions smoothly to emerald check icon, latency pill (`142ms`), collapsible `<details>` showing Request Args & Response JSON.
- **Error:** Crimson tint with concise plain-English error + expandable raw detail.

## 4. Human-in-the-Loop (HITL) Approval & Consent Cards
- Rendered inline inside the conversation stream (and mirrored in a crisp `<dialog>` if triggered from an action button).
- Amber border (`--amber-border`), clear action summary, key-value breakdown (`Provider`, `Settled Total`, `SLA`, `License`, `Private Ceiling: Sealed in sly_data`), plus explicit **Approve** and **Decline** buttons.

## 5. Inline Generative A2UI Mini-Cards
- Whenever a tool returns a course quote, Nash winner, or ECDSA receipt, `ag-ui-renderer.mjs` renders a native structured card directly below the tool result:
  - **Course Card Mini:** Thumbnail + title + seat ask + `"Stage Deal"` button.
  - **Nash Verdict Card:** Ask → Settled midpoint + savings badge + SLA + License.
  - **ECDSA Receipt Card:** Short hash + `<arbiter-receipt-badge>` + `"Verify"` / `"Export JSON"`.

## 6. Shared-State Delta Flash
- When `STATE_DELTA` emits an RFC 6902 patch targeting `/mandate`, `/winner`, or `/cart`, the corresponding canvas element receives a `data-delta-flash="true"` attribute for `1100ms` (soft cyan glow ring matching AG-UI Dojo's predictive state feedback).
