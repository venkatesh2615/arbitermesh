# 02 — Flagship Chat UX, Telemetry Popovers & Multi-Thread Store

## Visual Anatomy Mapped Directly to Your Reference Screenshots

| Reference Screenshot | Component Built in `packages/ag-ui-kit/` | Behavior |
|---|---|---|
| **SS9 (`3ebbe7c2.jpg`)** Zero-scroll fit | `.deals-layout` `height: calc(100dvh - 58px); overflow: hidden;` | Left course catalog scrolls independently; Right AI panel stays pinned full-height — composer ALWAYS reachable with zero page scroll on `1366×768` & `1440×900` |
| **SS11 (`0dc10d3b.png`)** `Working… ^` tree | `.agui-progress-tree` | Collapsible header with brain icon + `"Working…"` (switches to `"Done in 3.2s"` when complete). Live child rows with distinct icons (`user`, `book`, `globe`, `scale`, `shield`) + spinning ring → emerald check + `ms` |
| **SS10 (`627abd28.png`)** Shimmer skeleton | `.agui-skeleton` | Appears immediately on Send before first token arrives, showing 3 animated shimmer bars alongside the `Working…` tree so users ALWAYS see AI is active |
| **SS12 (`7a5443ff.png`)** `Stop generating` | `.agui-stop-pill` | Centered pill with stop-square icon floating directly above the composer border while busy; Send button disables cleanly; clicking stops stream via turn-epoch cancel + unlocks composer |
| **SS13 (`b068c332.png`)** Follow-up chips | `.agui-followups` | 2–3 stacked rounded pills (`→ ...`) below completed assistant bubbles, generated dynamically from CRUSE `choice`, active course/deal, or contextual rules |
| **SS13 (`b068c332.png`)** Action bar | `.agui-msg-actions` | Below every completed assistant message: **Gauge (`⏱`)**, **Copy Markdown (`⧉`)**, **Thumbs Up / Down (`👍👎`)**, **Read Aloud (`🔊` Web Speech)**, **Timestamp (`10:24 AM`)** |
| **SS13 (`b068c332.png`)** `"THIS CHAT SO FAR"` | `.agui-session-meter` | Popover inside composer toolbar: `Replies`, `Sent`, `Written`, `From cache (X%)` + honest attribution line |
| **SS14 (`4cf6354f.png`)** Per-message telemetry | `.agui-msg-stats-popover` | Triggered by Gauge icon: `First token (TTFT)`, `Total`, `Tok/s`, `Input`, `Output`, `Cache read`, `Cache write`, `Tokens` |

## Multi-Thread Chat Store (`packages/ag-ui-kit/thread-store.mjs`)
- `localStorage` keys: `am-threads-v1` (ArbiterMesh) and `sf-threads-v1` (SkillForge).
- Schema:
```json
{
  "activeId": "thr_abc123",
  "threads": [
    {
      "id": "thr_abc123",
      "title": "Compare Neuro SAN & MCP",
      "createdAt": 1797914636045,
      "updatedAt": 1797914700000,
      "messages": [
        { "id": "u1", "role": "user", "text": "...", "course": null, "ts": 1797914636045 },
        { "id": "a1", "role": "assistant", "raw": "...", "model": "gemini-3.5-flash-lite", "feedback": null, "stats": { "ttftMs": 1180, "totalMs": 4200, "tokPerSec": 62, "inputTokens": 420, "outputTokens": 260, "cacheRead": 0, "cacheWrite": 0, "estimated": true }, "ts": 1797914640245 }
      ],
      "flowSteps": [],
      "followUps": [],
      "runtimeHistory": []
    }
  ]
}
```
- UI controls in chat panel header: **Thread Title** + **`+ New Chat`** button + **History Popover** (search/switch threads, rename, delete, max 30 threads).
- `New chat` **archives** the current thread instead of deleting it!
