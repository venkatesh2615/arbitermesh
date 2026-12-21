/**
 * AG-UI v1.0 Protocol Event Bus & TraceBus Adapter (zero external dependencies).
 *
 * Adapts untouched `runtime/trace.js` spans, streaming chunks, HITL approval
 * interrupts, and RFC 6902 state deltas into the 31 typed AG-UI event taxonomy
 * defined at https://docs.ag-ui.com/introduction.
 */

export const AG_UI_EVENTS = Object.freeze({
  // Lifecycle (5)
  RUN_STARTED: "RUN_STARTED",
  RUN_FINISHED: "RUN_FINISHED",
  RUN_ERROR: "RUN_ERROR",
  STEP_STARTED: "STEP_STARTED",
  STEP_FINISHED: "STEP_FINISHED",
  // Text Messages (4)
  TEXT_MESSAGE_START: "TEXT_MESSAGE_START",
  TEXT_MESSAGE_CONTENT: "TEXT_MESSAGE_CONTENT",
  TEXT_MESSAGE_END: "TEXT_MESSAGE_END",
  TEXT_MESSAGE_CHUNK: "TEXT_MESSAGE_CHUNK",
  // Tool Calls (5)
  TOOL_CALL_START: "TOOL_CALL_START",
  TOOL_CALL_ARGS: "TOOL_CALL_ARGS",
  TOOL_CALL_END: "TOOL_CALL_END",
  TOOL_CALL_RESULT: "TOOL_CALL_RESULT",
  TOOL_CALL_CHUNK: "TOOL_CALL_CHUNK",
  // State Management (5)
  STATE_SNAPSHOT: "STATE_SNAPSHOT",
  STATE_DELTA: "STATE_DELTA",
  MESSAGES_SNAPSHOT: "MESSAGES_SNAPSHOT",
  ACTIVITY_SNAPSHOT: "ACTIVITY_SNAPSHOT",
  ACTIVITY_DELTA: "ACTIVITY_DELTA",
  // Reasoning (7)
  REASONING_START: "REASONING_START",
  REASONING_MESSAGE_START: "REASONING_MESSAGE_START",
  REASONING_MESSAGE_CONTENT: "REASONING_MESSAGE_CONTENT",
  REASONING_MESSAGE_END: "REASONING_MESSAGE_END",
  REASONING_MESSAGE_CHUNK: "REASONING_MESSAGE_CHUNK",
  REASONING_END: "REASONING_END",
  REASONING_ENCRYPTED_VALUE: "REASONING_ENCRYPTED_VALUE",
  // Subagent & Extensions (5)
  SUBAGENT_STARTED: "SUBAGENT_STARTED",
  SUBAGENT_FINISHED: "SUBAGENT_FINISHED",
  SUBAGENT_ERROR: "SUBAGENT_ERROR",
  RAW: "RAW",
  CUSTOM: "CUSTOM",
});

export function eventFamilyOf(type) {
  if (type.startsWith("TEXT_MESSAGE")) return "messages";
  if (type.startsWith("REASONING")) return "reasoning";
  if (type.startsWith("TOOL_CALL")) return "tools";
  if (type.startsWith("STATE_") || type.startsWith("ACTIVITY_") || type === "MESSAGES_SNAPSHOT") return "state";
  if (type.startsWith("SUBAGENT_") || type.startsWith("RUN_") || type.startsWith("STEP_")) return "lifecycle";
  return "custom";
}

/**
 * Compute shallow RFC 6902 JSON Patch operations between two plain objects.
 *
 * :param prev: Previous state object.
 * :param next: Next state object.
 * :param prefix: JSON Pointer prefix (internal recursion).
 * :return: Array of `{ op, path, value? }` RFC 6902 operations.
 */
export function diffJsonPatch(prev, next, prefix = "") {
  const ops = [];
  const a = prev && typeof prev === "object" ? prev : {};
  const b = next && typeof next === "object" ? next : {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const path = `${prefix}/${String(key).replace(/~/g, "~0").replace(/\//g, "~1")}`;
    const inA = Object.hasOwn(a, key);
    const inB = Object.hasOwn(b, key);
    if (!inA && inB) {
      ops.push({ op: "add", path, value: b[key] });
    } else if (inA && !inB) {
      ops.push({ op: "remove", path });
    } else if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) {
      ops.push({ op: "replace", path, value: b[key] });
    }
  }
  return ops;
}

/**
 * Bounded AG-UI v1.0 event stream bus. Supports live UI subscribers, family
 * filtering, JSON export, and zero-modification bridging from `runtime/trace.js`.
 */
export class AgUiEventBus extends EventTarget {
  constructor({ maxEvents = 300, frontAgent = "deal_coordinator" } = {}) {
    super();
    this.maxEvents = maxEvents;
    this.frontAgent = frontAgent;
    this.events = [];
    this.activeRunId = null;
    this.lastState = null;
    this._seq = 0;
  }

  emit(type, payload = {}) {
    const ev = {
      id: `agui_${++this._seq}`,
      type,
      family: eventFamilyOf(type),
      timestamp: Date.now(),
      ...(this.activeRunId ? { runId: this.activeRunId } : {}),
      ...payload,
    };
    this.events.push(ev);
    if (this.events.length > this.maxEvents) this.events.shift();
    this.dispatchEvent(new CustomEvent("agui", { detail: ev }));
    return ev;
  }

  emitStateSnapshot(state) {
    this.lastState = structuredClone ? structuredClone(state) : JSON.parse(JSON.stringify(state));
    return this.emit(AG_UI_EVENTS.STATE_SNAPSHOT, { snapshot: this.lastState });
  }

  emitStateDelta(nextState) {
    if (!this.lastState) return this.emitStateSnapshot(nextState);
    const delta = diffJsonPatch(this.lastState, nextState);
    if (!delta.length) return null;
    this.lastState = structuredClone ? structuredClone(nextState) : JSON.parse(JSON.stringify(nextState));
    return this.emit(AG_UI_EVENTS.STATE_DELTA, { delta });
  }

  attachTraceBus(traceBus) {
    if (!traceBus?.addEventListener) return;
    const msgBuffers = new Map();
    const openReasoning = new Set();

    traceBus.addEventListener("event", (event) => {
      const ev = event.detail;
      if (!ev) return;

      if (ev.kind === "run") {
        if (ev.phase === "start") {
          this.activeRunId = ev.id || `run_${Date.now()}`;
          this.emit(AG_UI_EVENTS.RUN_STARTED, { metadata: { origin: ev.origin || "" } });
        } else if (ev.phase === "end") {
          if (ev.status === "error") {
            this.emit(AG_UI_EVENTS.RUN_ERROR, { message: ev.error || "Run failed" });
          } else {
            this.emit(AG_UI_EVENTS.RUN_FINISHED, { metadata: { durationMs: Math.round(ev.durationMs || 0) } });
          }
          this.activeRunId = null;
        }
        return;
      }

    if (ev.kind === "agent") {
        const isSub = ev.agent && ev.agent !== this.frontAgent;
        if (ev.phase === "start") {
          this.emit(isSub ? AG_UI_EVENTS.SUBAGENT_STARTED : AG_UI_EVENTS.STEP_STARTED, {
            stepName: ev.agent || "agent",
            subagentRunId: isSub ? ev.id : undefined,
            metadata: { role: ev.role || "", origin: ev.origin || "" },
          });
        } else if (ev.phase === "end") {
          const type =
            ev.status === "error" && isSub
              ? AG_UI_EVENTS.SUBAGENT_ERROR
              : isSub
                ? AG_UI_EVENTS.SUBAGENT_FINISHED
                : AG_UI_EVENTS.STEP_FINISHED;
          this.emit(type, {
            stepName: ev.agent || "agent",
            subagentRunId: isSub ? ev.id : undefined,
            metadata: { durationMs: Math.round(ev.durationMs || 0), status: ev.status },
          });
        }
        return;
      }

      if (ev.kind === "sly_data_written" || ev.kind === "sly_data_accepted") {
        this.emit(AG_UI_EVENTS.REASONING_ENCRYPTED_VALUE, {
          metadata: {
            kind: ev.kind,
            keys: ev.keys || [],
            peerOrigin: ev.peerOrigin || ev.origin || "",
          },
        });
        return;
      }

      if (ev.kind === "consent") {
        this.emit(AG_UI_EVENTS.CUSTOM, {
          name: "agui.consent",
          value: { peerOrigin: ev.peerOrigin || "", decision: ev.decision || "", phase: ev.phase || "" },
        });
        return;
      }

      if (ev.kind === "agent_result" && ev.text) {
        this.emit(AG_UI_EVENTS.CUSTOM, {
          name: "agui.agent_result",
          value: { agent: ev.agent || "", text: String(ev.text), presentation: ev.presentation || null },
        });
        return;
      }

      if (ev.kind === "model_call") {
        const msgId = `msg_${ev.id}`;
        if (ev.phase === "start") {
          msgBuffers.set(msgId, "");
          this.emit(AG_UI_EVENTS.TEXT_MESSAGE_START, {
            messageId: msgId,
            role: "assistant",
            metadata: { model: ev.model || "", routerHost: ev.routerHost || "" },
          });
        } else if (ev.phase === "update" && typeof ev.streamChunk === "string") {
          const prev = msgBuffers.get(msgId) || "";
          msgBuffers.set(msgId, prev + ev.streamChunk);
          const chunk = ev.streamChunk;
          if (/<think>|<reasoning>/i.test(chunk) && !openReasoning.has(msgId)) {
            openReasoning.add(msgId);
            this.emit(AG_UI_EVENTS.REASONING_START, { messageId: msgId });
          }
          if (openReasoning.has(msgId)) {
            this.emit(AG_UI_EVENTS.REASONING_MESSAGE_CONTENT, { messageId: msgId, delta: chunk });
            if (/<\/think>|<\/reasoning>/i.test(chunk)) {
              openReasoning.delete(msgId);
              this.emit(AG_UI_EVENTS.REASONING_END, { messageId: msgId });
            }
          } else {
            this.emit(AG_UI_EVENTS.TEXT_MESSAGE_CONTENT, { messageId: msgId, delta: chunk });
          }
        } else if (ev.phase === "end") {
          if (openReasoning.has(msgId)) {
            openReasoning.delete(msgId);
            this.emit(AG_UI_EVENTS.REASONING_END, { messageId: msgId });
          }
          this.emit(AG_UI_EVENTS.TEXT_MESSAGE_END, {
            messageId: msgId,
            metadata: {
              durationMs: Math.round(ev.durationMs || 0),
              model: ev.respModel || ev.model || "",
              usage: ev.usage || null,
            },
          });
        }
        return;
      }

      if (ev.kind === "tool" || ev.kind === "remote_call" || ev.kind === "rest_call" || ev.kind === "tool_call" || ev.kind === "mcp_call" || ev.kind === "remote_fetch") {
        const toolCallId = `tc_${ev.id}`;
        const toolName = ev.tool || ev.name || ev.method || ev.peer || ev.url || ev.kind;
        if (ev.phase === "start") {
          this.emit(AG_UI_EVENTS.TOOL_CALL_START, {
            toolCallId,
            toolCallName: String(toolName),
            metadata: { kind: ev.kind, origin: ev.origin || ev.peerOrigin || "" },
          });
          const payloadArgs = ev.args ?? ev.arguments ?? ev.request ?? ev.input;
          if (payloadArgs !== undefined) {
            this.emit(AG_UI_EVENTS.TOOL_CALL_ARGS, {
              toolCallId,
              delta: typeof payloadArgs === "string" ? payloadArgs : JSON.stringify(payloadArgs),
            });
          }
        } else if (ev.phase === "end") {
          this.emit(AG_UI_EVENTS.TOOL_CALL_END, { toolCallId });
          const rawRes = ev.error || ev.resultPreview || ev.responsePreview || ev.preview || (ev.result !== undefined ? JSON.stringify(ev.result) : "ok");
          this.emit(AG_UI_EVENTS.TOOL_CALL_RESULT, {
            toolCallId,
            toolCallName: String(toolName),
            status: ev.status || "ok",
            content: String(rawRes).slice(0, 1200),
            metadata: { durationMs: Math.round(ev.durationMs || 0) },
          });
        }
      }
    });
  }

  exportJson() {
    return {
      protocol: "AG-UI",
      version: "1.0",
      generatedAt: new Date().toISOString(),
      count: this.events.length,
      events: this.events,
    };
  }
}
