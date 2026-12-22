/**
 * AG-UI v1.0 Protocol Event Bus, TraceBus & execution-stream Adapter (zero external deps).
 *
 * Adapts untouched `runtime/trace.js` spans, `runtime/execution-stream.js` 13 typed
 * lifecycle events, HITL approval interrupts, and RFC 6902 state deltas into the
 * 31 typed AG-UI event taxonomy defined at https://docs.ag-ui.com/introduction.
 *
 * Dual-source deduplication: when both `attachTraceBus()` and `ingestStreamEvent()`
 * are active for the same turn, `TraceBus` owns primary span events (`RUN_*`,
 * `STEP_*`, `SUBAGENT_*`, `TEXT_MESSAGE_*`, `TOOL_CALL_*`) while `ingestStreamEvent()`
 * contributes UI-safe `CUSTOM("agui.status")`, `CUSTOM("agui.progress")`,
 * `CUSTOM("agui.steering")`, and non-user `CUSTOM("agui.developer_delta")` records
 * without double-firing tool cards or text deltas.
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

const PRIVATE_DATA_LABEL = "Private budget kept local";

export function eventFamilyOf(type) {
  if (type.startsWith("TEXT_MESSAGE")) return "messages";
  if (type.startsWith("REASONING")) return "reasoning";
  if (type.startsWith("TOOL_CALL")) return "tools";
  if (type.startsWith("STATE_") || type.startsWith("ACTIVITY_") || type === "MESSAGES_SNAPSHOT") return "state";
  if (type.startsWith("SUBAGENT_") || type.startsWith("RUN_") || type.startsWith("STEP_")) return "lifecycle";
  return "custom";
}

function humanizeToken(value, fallback) {
  const text = String(value || "")
    .replace(/^mcp_/, "")
    .replace(/^website_/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return fallback;
  return text.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function conciseText(value, limit = 120) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function agentIcon(name) {
  const key = String(name || "").toLowerCase();
  if (/catalog|scout|course/.test(key)) return "book";
  if (/nash|arbit|term|negotiat/.test(key)) return "scale";
  if (/privacy|shield|consent|security|sly_data|audit/.test(key)) return "shield";
  if (/skillforge|partner|remote|mcp/.test(key)) return "globe";
  return "brain";
}

function toolIcon(name, kind) {
  const key = String(name || "").toLowerCase();
  if (/nash|arbit|counter|evaluate/.test(key)) return "scale";
  if (/catalog|course|search_courses|list_courses|browse/.test(key)) return "book";
  if (/sly_data|consent|privacy|shield|budget|policy/.test(key)) return "shield";
  if (kind === "MCP" || kind === "remote network" || kind === "linked network" || /mcp|skillforge|pricing|quote/.test(key)) {
    return "globe";
  }
  if (kind === "agent") return "brain";
  return "tool";
}

/**
 * Project a TraceBus or execution-stream event into a friendly UI label and icon key.
 * Mirrors `runtime/turn-status.js` without altering untouched runtime files.
 *
 * :param event: Stream event (`turn.*`, `agent.*`, `tool.*`) or TraceBus-shaped event.
 * :return: `{ label: string, icon: "user"|"book"|"globe"|"scale"|"shield"|"tool"|"brain" }`.
 */
export function humanizeStepLabel(event) {
  if (!event || typeof event !== "object") return { label: "Working…", icon: "brain" };

  const type = event.type || "";
  const agentRaw = event.source?.agent || event.agent || "";
  const toolRaw = event.tool?.name || (typeof event.tool === "string" ? event.tool : event.name) || "";
  const toolKind = event.tool?.kind || event.toolKind || "";
  const agent = humanizeToken(agentRaw, "Assistant");
  const tool = humanizeToken(toolRaw, "Service");
  const lowerTool = String(toolRaw).toLowerCase();
  const lowerAgent = String(agentRaw).toLowerCase();

  switch (type) {
    case "turn.started":
      return { label: "Reviewing your requirements", icon: "user" };
    case "turn.steering.received":
      return { label: "Update received — adjusting the plan", icon: "user" };
    case "turn.steering.applied":
      return { label: "Applying your latest guidance", icon: "user" };
    case "turn.completed":
      return { label: "Response ready", icon: "brain" };
    case "turn.failed":
      return { label: "Turn could not complete", icon: "shield" };
    case "agent.started": {
      if (/catalog|scout/.test(lowerAgent)) return { label: "Searching course catalog", icon: "book" };
      if (/nash|arbit|term/.test(lowerAgent)) return { label: "Reviewing negotiation terms", icon: "scale" };
      if (/coord|front|planner/.test(lowerAgent)) return { label: "Coordinating your request", icon: "brain" };
      return { label: `${agent} is working`, icon: agentIcon(lowerAgent) };
    }
    case "agent.output.delta":
      return { label: "Writing response", icon: "brain" };
    case "agent.completed": {
      if (/catalog|scout/.test(lowerAgent)) return { label: "Course catalog ready", icon: "book" };
      if (/nash|arbit|term/.test(lowerAgent)) return { label: "Negotiation terms verified", icon: "scale" };
      return { label: `${agent} finished`, icon: agentIcon(lowerAgent) };
    }
    case "agent.failed":
      return { label: `${agent} could not complete`, icon: agentIcon(lowerAgent) };
    case "tool.started": {
      const icon = toolIcon(lowerTool, toolKind);
      if (/nash|arbit/.test(lowerTool)) return { label: "Running Nash arbitration", icon };
      if (/pricing|quote/.test(lowerTool) && (toolKind === "MCP" || /skillforge|mcp/.test(lowerTool))) {
        return { label: "Checking SkillForge MCP pricing", icon };
      }
      if (/catalog|course|search_courses|list_courses/.test(lowerTool)) {
        return { label: "Searching course catalog", icon };
      }
      if (/sly_data|consent|privacy|budget/.test(lowerTool)) {
        return { label: "Verifying private budget guardrails", icon };
      }
      if (toolKind === "MCP") return { label: `Checking ${tool} via MCP`, icon };
      if (toolKind === "remote network" || toolKind === "linked network") return { label: `Contacting ${tool}`, icon };
      if (toolKind === "agent") return { label: `Asking ${tool}`, icon };
      return { label: `Running ${tool}`, icon };
    }
    case "tool.progress": {
      const msg = conciseText(event.message || event.progress?.message);
      return { label: msg || `${tool} is still working`, icon: toolIcon(lowerTool, toolKind) };
    }
    case "tool.completed": {
      const icon = toolIcon(lowerTool, toolKind);
      if (/nash|arbit/.test(lowerTool)) return { label: "Nash arbitration finished", icon };
      if (/pricing|quote/.test(lowerTool)) return { label: "Pricing received", icon };
      return { label: `${tool} finished`, icon };
    }
    case "tool.failed":
      return { label: `${tool} could not complete`, icon: toolIcon(lowerTool, toolKind) };
    default:
      break;
  }

  if (event.kind === "sly_data_written" || event.kind === "sly_data_accepted") {
    return { label: PRIVATE_DATA_LABEL, icon: "shield" };
  }
  if (event.kind === "consent") {
    return { label: "Checking permission to contact partner", icon: "shield" };
  }
  if (event.kind === "tool_progress") {
    const msg = conciseText(event.message || event.progress?.message);
    return { label: msg || `${tool} is still working`, icon: toolIcon(lowerTool, toolKind) };
  }
  if (event.kind === "agent") {
    return { label: event.phase === "end" ? `${agent} finished` : `${agent} is working`, icon: agentIcon(lowerAgent) };
  }
  return { label: "Working…", icon: "brain" };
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

function rememberKey(set, key, max = 500) {
  if (!key) return;
  if (set.has(key)) return;
  set.add(key);
  if (set.size > max) {
    const first = set.values().next().value;
    if (first !== undefined) set.delete(first);
  }
}

function progressDedupKey(ev) {
  if (ev.seq !== undefined && ev.seq !== null) return `seq:${ev.seq}`;
  return `${ev.callId || ev.tool?.callId || ev.tool?.name || ev.tool || ev.id || ""}:${JSON.stringify(ev.progress ?? "")}:${ev.message || ""}`;
}

function steeringDedupKey(ev) {
  if (ev.seq !== undefined && ev.seq !== null) return `seq:${ev.seq}`;
  const state = ev.state || (ev.type === "turn.steering.applied" ? "applied" : "received");
  return `${state}:${ev.input || ""}:${ev.count || 1}`;
}

function parseProviderUsage(raw) {
  if (!raw || typeof raw !== "object") return null;
  const hasAny =
    raw.prompt_tokens !== undefined ||
    raw.completion_tokens !== undefined ||
    raw.total_tokens !== undefined ||
    raw.input_tokens !== undefined ||
    raw.output_tokens !== undefined;
  if (!hasAny) return null;

  const isAnthropicShape = raw.prompt_tokens === undefined && raw.input_tokens !== undefined;
  const rawIn = Number(raw.prompt_tokens ?? raw.input_tokens ?? 0) || 0;
  const rawOut = Number(raw.completion_tokens ?? raw.output_tokens ?? 0) || 0;
  const cacheRead = Number(raw.prompt_tokens_details?.cached_tokens ?? raw.cache_read_input_tokens ?? 0) || 0;
  const cacheWrite = Number(raw.cache_creation_input_tokens ?? 0) || 0;
  // OpenAI's `prompt_tokens` includes cached tokens; Anthropic's `input_tokens` excludes cache fields.
  const inputTokens = isAnthropicShape ? rawIn + cacheRead + cacheWrite : rawIn;
  const outputTokens = rawOut;
  const totalTokens = Number(raw.total_tokens ?? 0) || inputTokens + outputTokens;

  return { inputTokens, outputTokens, cacheRead, cacheWrite, totalTokens };
}

/**
 * Bounded AG-UI v1.0 event stream bus. Supports live UI subscribers, family
 * filtering, JSON export, per-turn telemetry tracking, zero-modification
 * bridging from `runtime/trace.js`, and all 13 `execution-stream.js` events.
 */
export class AgUiEventBus extends EventTarget {
  constructor({ maxEvents = 300, frontAgent = "deal_coordinator", streamDedupe = true } = {}) {
    super();
    this.maxEvents = maxEvents;
    this.frontAgent = frontAgent;
    this.streamDedupe = streamDedupe;
    this.events = [];
    this.activeRunId = null;
    this.lastState = null;
    this._seq = 0;
    this._hasTraceBus = false;
    this._turn = this._newTurnTracker("");
    this._turnArmed = false;
    this._telemetryEmitted = false;
    this._lastTurnTelemetry = null;
    this._seenProgressKeys = new Set();
    this._seenSteeringKeys = new Set();
    this._streamMsgStarted = new Set();
    this._streamOpenReasoning = new Set();
    this._streamMsgBuffers = new Map();
  }

  _newTurnTracker(promptText = "") {
    return {
      startedAt: Date.now(),
      firstTokenAt: null,
      outputChars: 0,
      inputChars: String(promptText || "").length,
      systemChars: 0,
      toolSchemaChars: 0,
      historyChars: 0,
      toolArgsChars: 0,
      toolResultChars: 0,
      modelHops: 0,
      model: "",
      usage: null,
      toolCount: 0,
      finalized: null,
    };
  }

  /**
   * Register static system prompt, tool schema, and prior conversation lengths for the
   * active turn so fallback telemetry accurately reflects full context when a provider
   * omits `usage` on streamed SSE chunks.
   */
  setContextBaseline({ systemChars = 0, toolSchemaChars = 0, historyChars = 0 } = {}) {
    if (!this._turn) this._turn = this._newTurnTracker("");
    this._turn.systemChars = Math.max(0, Math.trunc(Number(systemChars) || 0));
    this._turn.toolSchemaChars = Math.max(0, Math.trunc(Number(toolSchemaChars) || 0));
    this._turn.historyChars = Math.max(0, Math.trunc(Number(historyChars) || 0));
  }

  /**
   * Record raw tool JSON bytes observed outside truncated TraceBus previews.
   */
  recordToolPayloadChars(chars = 0) {
    if (!this._turn) return;
    this._turn.toolResultChars += Math.max(0, Math.trunc(Number(chars) || 0));
  }

  _accumulateUsage(raw) {
    const parsed = parseProviderUsage(raw);
    if (!parsed) return;
    if (!this._turn.usage) {
      this._turn.usage = { ...parsed };
      return;
    }
    this._turn.usage.inputTokens += parsed.inputTokens;
    this._turn.usage.outputTokens += parsed.outputTokens;
    this._turn.usage.cacheRead += parsed.cacheRead;
    this._turn.usage.cacheWrite += parsed.cacheWrite;
    this._turn.usage.totalTokens += parsed.totalTokens;
  }

  _resetTurn(promptText = "") {
    if (this._turnArmed) {
      if (this._turn.inputChars === 0 && promptText) {
        this._turn.inputChars = String(promptText).length;
      }
      this._turnArmed = false;
    } else {
      this._turn = this._newTurnTracker(promptText);
    }
    this._telemetryEmitted = false;
    this._streamMsgStarted.clear();
    this._streamOpenReasoning.clear();
    this._streamMsgBuffers.clear();
  }

  beginTurn(promptText = "") {
    this._turn = this._newTurnTracker(promptText);
    this._turnArmed = true;
    this._telemetryEmitted = false;
    this._seenProgressKeys.clear();
    this._seenSteeringKeys.clear();
    this._streamMsgStarted.clear();
    this._streamOpenReasoning.clear();
    this._streamMsgBuffers.clear();
    return { ...this._turn };
  }

  finalizeTurnTelemetry(extra = {}) {
    const now = Date.now();
    const t = this._turn || this._newTurnTracker("");
    const totalMs = Math.max(0, Math.round(extra.totalMs ?? (now - t.startedAt)));
    const ttftMs = t.firstTokenAt !== null ? Math.max(0, Math.round(t.firstTokenAt - t.startedAt)) : null;
    const estimated = !t.usage;
    const hops = Math.max(1, t.modelHops || 1);
    const systemTokens = Math.ceil((t.systemChars + t.toolSchemaChars) / 4);
    const historyTokens = Math.ceil(t.historyChars / 4);
    const toolContextTokens = Math.ceil((t.toolArgsChars + t.toolResultChars) / 4);
    const userTokens = Math.ceil(t.inputChars / 4);
    const estInputTokens = (systemTokens * hops) + historyTokens + toolContextTokens + userTokens;
    const inputTokens = estimated ? estInputTokens : t.usage.inputTokens;
    const outputTokens = estimated ? Math.ceil(t.outputChars / 4) : t.usage.outputTokens;
    const cacheRead = estimated ? 0 : t.usage.cacheRead;
    const cacheWrite = estimated ? 0 : t.usage.cacheWrite;
    const totalTokens = estimated ? inputTokens + outputTokens : (t.usage.totalTokens || inputTokens + outputTokens);
    const streamMs = t.firstTokenAt !== null ? now - t.firstTokenAt : 0;
    const effMs = streamMs >= 50 ? streamMs : totalMs;
    const tokPerSec = outputTokens > 0 && effMs > 0 ? Math.round(outputTokens / (effMs / 1000)) : 0;
    const stats = {
      ttftMs,
      totalMs,
      tokPerSec,
      inputTokens,
      outputTokens,
      cacheRead,
      cacheWrite,
      totalTokens,
      estimated,
      sourceLabel: estimated ? "Full-context est." : "Provider-reported",
      breakdown: {
        systemTokens,
        historyTokens,
        toolContextTokens,
        userTokens,
        modelHops: hops,
      },
      model: extra.model || t.model || "",
    };
    t.finalized = stats;
    this._lastTurnTelemetry = stats;
    return { ...stats };
  }

  getLastTurnTelemetry() {
    return this._lastTurnTelemetry ? { ...this._lastTurnTelemetry } : null;
  }

  _emitTelemetryOnce(extra = {}) {
    if (this._telemetryEmitted) return this.getLastTurnTelemetry();
    this._telemetryEmitted = true;
    const stats = this.finalizeTurnTelemetry(extra);
    this.emit(AG_UI_EVENTS.CUSTOM, {
      name: "agui.telemetry",
      value: stats,
    });
    return stats;
  }

  emit(type, payload = {}) {
    if (type === AG_UI_EVENTS.RUN_STARTED) {
      const promptText = payload.input || payload.metadata?.promptText || payload.metadata?.input || "";
      this._resetTurn(promptText);
    } else if (type === AG_UI_EVENTS.TEXT_MESSAGE_CONTENT) {
      if (typeof payload.delta === "string" && payload.delta.length) {
        if (this._turn.firstTokenAt === null) this._turn.firstTokenAt = Date.now();
        this._turn.outputChars += payload.delta.length;
      }
      if (payload.metadata?.model) this._turn.model = payload.metadata.model;
    } else if (type === AG_UI_EVENTS.TEXT_MESSAGE_START) {
      this._turn.modelHops += 1;
      if (payload.metadata?.model) this._turn.model = payload.metadata.model;
    } else if (type === AG_UI_EVENTS.TEXT_MESSAGE_END) {
      if (payload.metadata?.model) this._turn.model = payload.metadata.model;
      if (payload.metadata?.usage) this._accumulateUsage(payload.metadata.usage);
    } else if (type === AG_UI_EVENTS.TOOL_CALL_START) {
      this._turn.toolCount += 1;
    } else if (type === AG_UI_EVENTS.TOOL_CALL_ARGS && typeof payload.delta === "string") {
      this._turn.toolArgsChars += payload.delta.length;
    } else if (type === AG_UI_EVENTS.TOOL_CALL_RESULT) {
      const fullLen = Number(payload.metadata?.rawBytes);
      if (Number.isFinite(fullLen) && fullLen > 0) this._turn.toolResultChars += fullLen;
      else if (typeof payload.content === "string") this._turn.toolResultChars += payload.content.length;
    }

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

    if (type === AG_UI_EVENTS.RUN_FINISHED && !this._telemetryEmitted) {
      const dur = typeof payload.metadata?.durationMs === "number" && payload.metadata.durationMs > 0
        ? payload.metadata.durationMs
        : undefined;
      this._emitTelemetryOnce(dur !== undefined ? { totalMs: dur } : {});
    }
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

  _emitChunkWithReasoning(msgId, chunk, meta = {}) {
    const prev = this._streamMsgBuffers.get(msgId) || "";
    this._streamMsgBuffers.set(msgId, prev + chunk);
    if (/<(think|thought|reasoning)>/i.test(chunk) && !this._streamOpenReasoning.has(msgId)) {
      this._streamOpenReasoning.add(msgId);
      this.emit(AG_UI_EVENTS.REASONING_START, { messageId: msgId });
    }
    if (this._streamOpenReasoning.has(msgId)) {
      this.emit(AG_UI_EVENTS.REASONING_MESSAGE_CONTENT, { messageId: msgId, delta: chunk });
      if (/<\/(think|thought|reasoning)>/i.test(chunk)) {
        this._streamOpenReasoning.delete(msgId);
        this.emit(AG_UI_EVENTS.REASONING_END, { messageId: msgId });
      }
    } else {
      this.emit(AG_UI_EVENTS.TEXT_MESSAGE_CONTENT, {
        messageId: msgId,
        delta: chunk,
        ...(Object.keys(meta).length ? { metadata: meta } : {}),
      });
    }
  }

  _closeOpenStreamMessages() {
    for (const msgId of this._streamOpenReasoning) {
      this.emit(AG_UI_EVENTS.REASONING_END, { messageId: msgId });
    }
    this._streamOpenReasoning.clear();
    for (const msgId of this._streamMsgStarted) {
      this.emit(AG_UI_EVENTS.TEXT_MESSAGE_END, { messageId: msgId });
    }
    this._streamMsgStarted.clear();
  }

  /**
   * Ingest one of the 13 typed lifecycle events from `runtime/execution-stream.js`.
   * When `attachTraceBus()` is already attached (and `streamDedupe` is true),
   * primary span events are skipped so tool cards and text deltas never double-fire.
   */
  ingestStreamEvent(ev, options = {}) {
    if (!ev || !ev.type) return null;
    const emitPrimary = options.emitPrimary ?? !(this._hasTraceBus && this.streamDedupe);
    const status = humanizeStepLabel(ev);
    const agent = ev.source?.agent || "";
    const toolName = ev.tool?.name || "";
    if (String(toolName).toLowerCase() === "render_cruse") return null;
    const emitStatus = () =>
      this.emit(AG_UI_EVENTS.CUSTOM, {
        name: "agui.status",
        value: {
          type: ev.type,
          label: status.label,
          icon: status.icon,
          id: ev.id || "",
          agent,
          tool: toolName,
        },
      });

    switch (ev.type) {
      case "turn.started": {
        if (emitPrimary) {
          this.activeRunId = ev.turnId || ev.id || `run_${Date.now()}`;
          this.emit(AG_UI_EVENTS.RUN_STARTED, {
            input: ev.input || "",
            metadata: { origin: ev.source?.origin || "", input: ev.input || "" },
          });
        }
        return emitStatus();
      }
      case "agent.started": {
        if (emitPrimary) {
          const isSub = agent && agent !== this.frontAgent;
          this.emit(isSub ? AG_UI_EVENTS.SUBAGENT_STARTED : AG_UI_EVENTS.STEP_STARTED, {
            stepName: agent || "agent",
            subagentRunId: isSub ? ev.id : undefined,
            metadata: { origin: ev.source?.origin || "", network: ev.source?.network || "" },
          });
        }
        return emitStatus();
      }
      case "agent.output.delta": {
        const delta = typeof ev.delta === "string" ? ev.delta : "";
        if (ev.visibility === "user") {
          if (emitPrimary && delta) {
            const msgId = `msg_${ev.id || "stream"}`;
            if (!this._streamMsgStarted.has(msgId)) {
              this._streamMsgStarted.add(msgId);
              this.emit(AG_UI_EVENTS.TEXT_MESSAGE_START, {
                messageId: msgId,
                role: "assistant",
                metadata: { agent },
              });
            }
            this._emitChunkWithReasoning(msgId, delta);
          }
          return null;
        }
        return this.emit(AG_UI_EVENTS.CUSTOM, {
          name: "agui.developer_delta",
          value: { id: ev.id || "", agent, delta, visibility: ev.visibility || "developer" },
        });
      }
      case "tool.started": {
        if (emitPrimary) {
          const toolCallId = `tc_${ev.tool?.callId || ev.id}`;
          this.emit(AG_UI_EVENTS.TOOL_CALL_START, {
            toolCallId,
            toolCallName: String(toolName || "tool"),
            metadata: { kind: ev.tool?.kind || "", origin: ev.source?.origin || "" },
          });
        }
        return emitStatus();
      }
      case "tool.progress": {
        const key = progressDedupKey(ev);
        if (!this._seenProgressKeys.has(key)) {
          rememberKey(this._seenProgressKeys, key);
          this.emit(AG_UI_EVENTS.CUSTOM, {
            name: "agui.progress",
            value: {
              tool: toolName,
              callId: ev.tool?.callId || "",
              toolKind: ev.tool?.kind || "",
              progress: ev.progress ?? null,
              message: ev.message || "",
              label: status.label,
              icon: status.icon,
            },
          });
        }
        return emitStatus();
      }
      case "tool.completed":
      case "tool.failed": {
        const failed = ev.type === "tool.failed";
        if (emitPrimary) {
          const toolCallId = `tc_${ev.tool?.callId || ev.id}`;
          this.emit(AG_UI_EVENTS.TOOL_CALL_END, { toolCallId });
          this.emit(AG_UI_EVENTS.TOOL_CALL_RESULT, {
            toolCallId,
            toolCallName: String(toolName || "tool"),
            status: failed ? "error" : "ok",
            content: String(failed ? (ev.error || ev.resultPreview || "Tool failed") : (ev.resultPreview || "ok")).slice(0, 1200),
            metadata: { kind: ev.tool?.kind || "" },
          });
        }
        return emitStatus();
      }
      case "agent.completed": {
        if (emitPrimary) {
          const isSub = agent && agent !== this.frontAgent;
          this.emit(isSub ? AG_UI_EVENTS.SUBAGENT_FINISHED : AG_UI_EVENTS.STEP_FINISHED, {
            stepName: agent || "agent",
            subagentRunId: isSub ? ev.id : undefined,
            metadata: { status: "ok", resultPreview: ev.resultPreview || "" },
          });
        }
        return emitStatus();
      }
      case "agent.failed": {
        if (emitPrimary) {
          const isSub = agent && agent !== this.frontAgent;
          this.emit(isSub ? AG_UI_EVENTS.SUBAGENT_ERROR : AG_UI_EVENTS.STEP_FINISHED, {
            stepName: agent || "agent",
            subagentRunId: isSub ? ev.id : undefined,
            message: ev.error || "Agent failed",
            metadata: { status: "error" },
          });
        }
        return emitStatus();
      }
      case "turn.steering.received":
      case "turn.steering.applied": {
        const key = steeringDedupKey(ev);
        if (!this._seenSteeringKeys.has(key)) {
          rememberKey(this._seenSteeringKeys, key);
          this.emit(AG_UI_EVENTS.CUSTOM, {
            name: "agui.steering",
            value: {
              state: ev.type === "turn.steering.applied" ? "applied" : "received",
              input: ev.input || "",
              count: ev.count || 1,
              label: status.label,
            },
          });
        }
        return emitStatus();
      }
      case "turn.completed": {
        const out = emitStatus();
        if (emitPrimary) {
          this._closeOpenStreamMessages();
          this.emit(AG_UI_EVENTS.RUN_FINISHED, {
            metadata: { turnId: ev.turnId || this.activeRunId || "" },
          });
          this.activeRunId = null;
        }
        return out;
      }
      case "turn.failed": {
        const out = emitStatus();
        if (emitPrimary) {
          this._closeOpenStreamMessages();
          this.emit(AG_UI_EVENTS.RUN_ERROR, {
            message: ev.error || "Turn failed",
          });
          this.activeRunId = null;
        }
        return out;
      }
      default:
        return null;
    }
  }

  attachTraceBus(traceBus) {
    if (!traceBus?.addEventListener) return;
    this._hasTraceBus = true;
    const msgBuffers = new Map();
    const openReasoning = new Set();

    traceBus.addEventListener("event", (event) => {
      const ev = event.detail;
      if (!ev) return;

      if (ev.kind === "run") {
        if (ev.phase === "start") {
          this.activeRunId = ev.id || `run_${Date.now()}`;
          this.emit(AG_UI_EVENTS.RUN_STARTED, {
            input: ev.input || "",
            metadata: { origin: ev.origin || "", input: ev.input || "" },
          });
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
          label: PRIVATE_DATA_LABEL,
          metadata: {
            kind: ev.kind,
            keys: ev.keys || [],
            peerOrigin: ev.peerOrigin || ev.origin || "",
            label: PRIVATE_DATA_LABEL,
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

      if (ev.kind === "tool_progress") {
        const key = progressDedupKey(ev);
        if (!this._seenProgressKeys.has(key)) {
          rememberKey(this._seenProgressKeys, key);
          const status = humanizeStepLabel({
            type: "tool.progress",
            tool: { name: ev.tool, callId: ev.callId, kind: ev.toolKind },
            progress: ev.progress,
            message: ev.message,
          });
          this.emit(AG_UI_EVENTS.CUSTOM, {
            name: "agui.progress",
            value: {
              tool: ev.tool || "",
              callId: ev.callId || "",
              toolKind: ev.toolKind || "",
              progress: ev.progress ?? null,
              message: ev.message || "",
              label: status.label,
              icon: status.icon,
            },
          });
        }
        return;
      }

      if (ev.kind === "steering") {
        const key = steeringDedupKey(ev);
        if (!this._seenSteeringKeys.has(key)) {
          rememberKey(this._seenSteeringKeys, key);
          const type = ev.state === "applied" ? "turn.steering.applied" : "turn.steering.received";
          const status = humanizeStepLabel({ type, input: ev.input, count: ev.count });
          this.emit(AG_UI_EVENTS.CUSTOM, {
            name: "agui.steering",
            value: {
              state: ev.state === "applied" ? "applied" : "received",
              input: ev.input || "",
              count: ev.count || 1,
              label: status.label,
            },
          });
        }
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
          if (/<(think|thought|reasoning)>/i.test(chunk) && !openReasoning.has(msgId)) {
            openReasoning.add(msgId);
            this.emit(AG_UI_EVENTS.REASONING_START, { messageId: msgId });
          }
          if (openReasoning.has(msgId)) {
            this.emit(AG_UI_EVENTS.REASONING_MESSAGE_CONTENT, { messageId: msgId, delta: chunk });
            if (/<\/(think|thought|reasoning)>/i.test(chunk)) {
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
        if (String(toolName).toLowerCase() === "render_cruse") return;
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
          const rawStr = String(rawRes);
          this.emit(AG_UI_EVENTS.TOOL_CALL_RESULT, {
            toolCallId,
            toolCallName: String(toolName),
            status: ev.status || "ok",
            content: rawStr.slice(0, 1200),
            metadata: { durationMs: Math.round(ev.durationMs || 0), rawBytes: rawStr.length },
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
