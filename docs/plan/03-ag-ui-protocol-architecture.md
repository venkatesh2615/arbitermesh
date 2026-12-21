# 03 — AG-UI Protocol v1.0 Architecture (Zero-Server Adapter)

## Design Principle
We keep `apps/*/runtime/` **100% untouched** (mandatory for Stage 1 `check_site.mjs`) and layer a zero-dependency **AG-UI v1.0 Event Adapter** (`packages/ag-ui-kit/ag-ui-adapter.mjs`) directly on top of `runtime/trace.js` (`TraceBus`), `Engine.onActionConfirm`, `Engine.onConsent`, and app state mutations.

## Mapping `TraceBus` & App Hooks → 31 Typed AG-UI Events
| AG-UI Family | Exact Event Types Supported | Source in ArbiterMesh / SkillForge |
|---|---|---|
| **Lifecycle** | `RUN_STARTED`, `RUN_FINISHED`, `RUN_ERROR`, `STEP_STARTED`, `STEP_FINISHED` | `TraceBus` `kind: "run"` & `kind: "agent"` (front_man) |
| **Subagent Hierarchy** | `SUBAGENT_STARTED`, `SUBAGENT_FINISHED`, `SUBAGENT_ERROR` | `catalog_scout`, `terms_auditor`, `settlement_clerk`, `seat_registrar`, `skillforge_academy` |
| **Text Messages** | `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`, `TEXT_MESSAGE_END`, `TEXT_MESSAGE_CHUNK` | `TraceBus` `model_call` `streamChunk` updates + final message sync |
| **Reasoning** | `REASONING_START`, `REASONING_MESSAGE_START`, `REASONING_MESSAGE_CONTENT`, `REASONING_MESSAGE_END`, `REASONING_END`, `REASONING_ENCRYPTED_VALUE` | Live `<think>...</think>` / `<reasoning>...</reasoning>` tag splitter on streamed model deltas + encrypted placeholder for sealed `sly_data` steps |
| **Tool Calls** | `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`, `TOOL_CALL_RESULT`, `TOOL_CALL_CHUNK` | `TraceBus` `tool_call`, `website_*`, `mcp_call`, `remote_fetch` spans |
| **State Management** | `STATE_SNAPSHOT`, `STATE_DELTA` (RFC 6902 JSON Patch ops), `MESSAGES_SNAPSHOT`, `ACTIVITY_SNAPSHOT`, `ACTIVITY_DELTA` | `DeskEngine` mandate/winner/receipt updates & `SkillForge` cart/hold mutations |
| **HITL / Interrupts** | `CUSTOM` (`agui.interrupt.approval`, `agui.interrupt.consent`), `RAW` | `Engine.onActionConfirm` & `Engine.onConsent` rendered as interactive amber inline cards |
| **Generative UI** | `CUSTOM` (`agui.a2ui.card`) | Course quote cards, Nash settlement card, ECDSA receipt card rendered inside the conversation stream |

## Base Event Schema
```js
/**
 * @typedef {Object} AgUiEvent
 * @property {string} type
 * @property {number} timestamp
 * @property {string} [runId]
 * @property {string} [subagentRunId]
 * @property {string} [messageId]
 * @property {string} [toolCallId]
 * @property {Record<string, any>} [metadata]
 */
```

## Live Event Inspector
Every emitted AG-UI event is pushed to a bounded ring buffer (`max 300 events`) rendered inside the **Provenance & Audit → AG-UI Event Stream** tab (filterable by family: Lifecycle, Messages, Reasoning, Tools, State, HITL), plus downloadable as JSON.

## Chronological Turn Preservation
When a turn interleaves reasoning → text → tool call → tool result → generative card → final markdown, the adapter maintains an ordered `turn.blocks[]` array so every block renders inline in exact execution order—matching ChatGPT, Claude, and CopilotKit Dojo.
