/**
 * Multi-thread chat persistence store (zero external dependencies).
 *
 * Uses `localStorage` when available and gracefully falls back to an isolated
 * in-memory store in Node tests or restricted browser contexts.
 */

const MAX_RUNTIME_HISTORY = 24;
const SUMMARY_TRIGGER = 10;
const SUMMARY_KEEP_RECENT = 6;
const MAX_LTM_FACTS = 24;
const MEMORY_PREFIX = "[Session Memory & Long-Term Preferences";
const MEMORY_ACK = "Understood. I will apply these saved preferences, facts, and conversation summary.";

function isSensitiveMemoryText(text) {
  return /(?:AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{12,}|buyer_?budget_?ceiling|cost[ _-]?center|budget|ceiling|@|\b(?:\d[ -]?){10,}\b|private\s+(?:max|ceiling|budget))/i.test(text);
}

function extractMemoryFacts(text, role = "user") {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s || isSensitiveMemoryText(s)) return [];
  const facts = [];
  if (role === "user") {
    const codeMatch = s.match(/(?:codename|code\s+name|reference\s+tag)\s+(?:is\s+|=\s*)?["']?([A-Z0-9][A-Z0-9_-]{2,24})["']?/);
    if (codeMatch && !/^(?:AND|THE|FOR|WAS|ARE|DID|YOU|WHAT|THAT|THIS|WITH|FROM)$/i.test(codeMatch[1])) {
      facts.push(`Codename: ${codeMatch[1]}`);
    }
    const seatsMatch = s.match(/\b(\d{1,3})\s+seats?\b/i);
    if (seatsMatch) facts.push(`Team size: ${seatsMatch[1]} seats`);
    const slaMatch = s.match(/\b(\d{1,2})\s*-?\s*days?\s+SLA\b/i);
    if (slaMatch) facts.push(`SLA target: ${slaMatch[1]} days`);
    const licMatch = s.match(/\b(Apache-2\.0|CC-BY-4\.0|MIT)\b/);
    if (licMatch) facts.push(`Preferred license: ${licMatch[1]}`);
    const rememberMatch = s.match(/\bremember(?:\s+that)?\s+([^.!?\n]{4,90})/i);
    if (rememberMatch && !isSensitiveMemoryText(rememberMatch[1])) {
      facts.push(`Note: ${rememberMatch[1].trim()}`);
    }
  } else if (role === "assistant") {
    const winnerMatch = s.match(/(?:^|\s)Winner:\s*([A-Z][A-Za-z0-9 &_-]{2,36})(?:\s|\n|$)/);
    if (winnerMatch) facts.push(`Last winning vendor: ${winnerMatch[1].trim()}`);
  }
  return facts;
}

function upsertLtmList(existing = [], incoming = []) {
  const out = [...existing];
  for (const fact of incoming) {
    const clean = String(fact || "").trim();
    if (!clean || isSensitiveMemoryText(clean)) continue;
    const colonIdx = clean.indexOf(":");
    if (colonIdx > 0 && !clean.startsWith("Note:")) {
      const keyPrefix = clean.slice(0, colonIdx + 1);
      const filteredIdx = out.findIndex((item) => item.startsWith(keyPrefix));
      if (filteredIdx >= 0) out.splice(filteredIdx, 1);
    } else if (out.includes(clean)) {
      continue;
    }
    out.push(clean);
  }
  return out.length > MAX_LTM_FACTS ? out.slice(-MAX_LTM_FACTS) : out;
}

function stripInjectedMemory(history = []) {
  const clean = [];
  for (let i = 0; i < history.length; i++) {
    const item = history[i];
    if (item?.role === "user" && typeof item.content === "string" && item.content.startsWith(MEMORY_PREFIX)) {
      if (history[i + 1]?.role === "assistant" && history[i + 1]?.content === MEMORY_ACK) i += 1;
      continue;
    }
    clean.push(item);
  }
  return clean;
}

function buildRollingSummary(messages, existingSummary = "") {
  const lines = existingSummary ? [existingSummary] : [];
  for (const m of messages) {
    const snippet = String(m?.text || m?.raw || "").replace(/\s+/g, " ").trim();
    if (!snippet) continue;
    const prefix = m.role === "user" ? "User" : "Assistant";
    lines.push(`${prefix}: ${snippet.slice(0, 140)}${snippet.length > 140 ? "…" : ""}`);
  }
  return lines.slice(-8).join("\n");
}

export function estimateTokens(text) {
  return Math.ceil(String(text || "").length / 4);
}

export function formatShortTime(ts = Date.now()) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function makeId(prefix = "id") {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}`;
}

function clone(value) {
  if (value === undefined) return undefined;
  return typeof structuredClone === "function"
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function resolveStorage(explicit) {
  if (explicit === null) return null;
  if (explicit && typeof explicit.getItem === "function" && typeof explicit.setItem === "function") {
    return explicit;
  }
  try {
    const ls = globalThis.localStorage;
    if (ls && typeof ls.getItem === "function" && typeof ls.setItem === "function") return ls;
  } catch {
    // Sandboxed iframe or disabled storage; fall back to in-memory map.
  }
  return null;
}

function deriveThreadTitle(text, fallback, maxLen = 44) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLen * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[\s,.;:!?-]+$/, "")}…`;
}

function normalizeFeedback(value) {
  return value === "up" || value === "down" ? value : null;
}

function normalizeThread(raw, defaultTitle) {
  const now = Date.now();
  return {
    id: typeof raw?.id === "string" && raw.id ? raw.id : makeId("thr"),
    title: typeof raw?.title === "string" && raw.title.trim() ? raw.title.trim() : defaultTitle,
    createdAt: typeof raw?.createdAt === "number" ? raw.createdAt : now,
    updatedAt: typeof raw?.updatedAt === "number" ? raw.updatedAt : now,
    messages: Array.isArray(raw?.messages) ? raw.messages : [],
    flowSteps: Array.isArray(raw?.flowSteps) ? raw.flowSteps : [],
    followUps: Array.isArray(raw?.followUps) ? raw.followUps : [],
    summary: typeof raw?.summary === "string" ? raw.summary : "",
    summarizedCount: typeof raw?.summarizedCount === "number" ? raw.summarizedCount : 0,
    runtimeHistory: Array.isArray(raw?.runtimeHistory)
      ? raw.runtimeHistory.slice(-MAX_RUNTIME_HISTORY)
      : [],
  };
}

/**
 * Create a bounded multi-thread conversation store backed by Web Storage or memory.
 */
export function createThreadStore({
  storageKey = "agui-threads-v1",
  maxThreads = 30,
  defaultTitle = "New chat",
  storage,
} = {}) {
  const memory = new Map();
  const backing = resolveStorage(storage);
  let state = null;

  function readRaw() {
    if (backing) {
      try {
        return backing.getItem(storageKey);
      } catch {
        // Fall through to in-memory copy on storage errors.
      }
    }
    return memory.get(storageKey) ?? null;
  }

  function writeRaw(serialized) {
    memory.set(storageKey, serialized);
    if (!backing) return;
    try {
      backing.setItem(storageKey, serialized);
    } catch {
      // Quota or privacy-mode restriction; keep in-memory state consistent.
    }
  }

  function sortThreadsDesc(threads) {
    return [...threads].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function enforceCap() {
    if (state.threads.length <= maxThreads) return;
    const activeId = state.activeId;
    const ordered = sortThreadsDesc(state.threads);
    const keep = ordered.filter((t) => t.id === activeId).slice(0, 1);
    for (const thread of ordered) {
      if (keep.length >= maxThreads) break;
      if (thread.id !== activeId) keep.push(thread);
    }
    state.threads = keep;
  }

  function persist() {
    enforceCap();
    writeRaw(JSON.stringify(state));
  }

  function ensureLoaded() {
    if (state) return state;
    try {
      const parsed = JSON.parse(readRaw() || "null");
      const threads = Array.isArray(parsed?.threads)
        ? parsed.threads.map((t) => normalizeThread(t, defaultTitle))
        : [];
      const activeId =
        typeof parsed?.activeId === "string" && threads.some((t) => t.id === parsed.activeId)
          ? parsed.activeId
          : sortThreadsDesc(threads)[0]?.id ?? null;
      const ltm = Array.isArray(parsed?.ltm) ? parsed.ltm.slice(-MAX_LTM_FACTS) : [];
      state = { activeId, threads, ltm };
    } catch {
      state = { activeId: null, threads: [], ltm: [] };
    }
    return state;
  }

  function findActiveMutable() {
    ensureLoaded();
    let thread = state.threads.find((t) => t.id === state.activeId);
    if (!thread) {
      const sorted = sortThreadsDesc(state.threads);
      if (sorted.length) {
        thread = sorted[0];
        state.activeId = thread.id;
      } else {
        const now = Date.now();
        thread = {
          id: makeId("thr"),
          title: defaultTitle,
          createdAt: now,
          updatedAt: now,
          messages: [],
          flowSteps: [],
          followUps: [],
          runtimeHistory: [],
        };
        state.threads.unshift(thread);
        state.activeId = thread.id;
        persist();
      }
    }
    return thread;
  }

  function load() {
    state = null;
    return clone(ensureLoaded());
  }

  function list() {
    ensureLoaded();
    return clone(sortThreadsDesc(state.threads));
  }

  function getActive() {
    return clone(findActiveMutable());
  }

  function createThread(title) {
    ensureLoaded();
    const now = Date.now();
    const cleanTitle = typeof title === "string" && title.trim() ? title.trim() : defaultTitle;
    const thread = {
      id: makeId("thr"),
      title: cleanTitle,
      createdAt: now,
      updatedAt: now,
      messages: [],
      flowSteps: [],
      followUps: [],
      runtimeHistory: [],
    };
    state.threads.unshift(thread);
    state.activeId = thread.id;
    persist();
    return clone(thread);
  }

  function switchThread(id) {
    ensureLoaded();
    const target = state.threads.find((t) => t.id === id);
    if (!target) return null;
    state.activeId = target.id;
    persist();
    return clone(target);
  }

  function renameThread(id, title) {
    ensureLoaded();
    const clean = typeof title === "string" ? title.trim() : "";
    if (!clean) return null;
    const target = state.threads.find((t) => t.id === id);
    if (!target) return null;
    target.title = clean;
    target.updatedAt = Date.now();
    persist();
    return clone(target);
  }

  function deleteThread(id) {
    ensureLoaded();
    const idx = state.threads.findIndex((t) => t.id === id);
    if (idx === -1) return getActive();
    state.threads.splice(idx, 1);
    if (state.activeId === id || !state.threads.some((t) => t.id === state.activeId)) {
      const next = sortThreadsDesc(state.threads)[0] || null;
      state.activeId = next ? next.id : null;
    }
    if (!state.threads.length) {
      const created = findActiveMutable();
      return clone(created);
    }
    persist();
    return getActive();
  }

  function appendMessage(msg = {}) {
    const thread = findActiveMutable();
    const role = msg.role || "assistant";
    const entry = {
      id: typeof msg.id === "string" && msg.id ? msg.id : makeId(role === "user" ? "u" : "a"),
      role,
      ...(msg.text !== undefined ? { text: msg.text } : {}),
      ...(msg.raw !== undefined ? { raw: msg.raw } : {}),
      ...(msg.model !== undefined ? { model: msg.model } : {}),
      ...(msg.course !== undefined ? { course: msg.course } : {}),
      feedback: normalizeFeedback(msg.feedback),
      ...(msg.stats !== undefined ? { stats: clone(msg.stats) } : {}),
      ...(msg.progressSteps !== undefined ? { progressSteps: clone(msg.progressSteps) } : {}),
      ...(msg.followUps !== undefined ? { followUps: clone(msg.followUps) } : {}),
      ts: typeof msg.ts === "number" ? msg.ts : Date.now(),
    };

    const isFirstUser = role === "user" && !thread.messages.some((m) => m.role === "user");
    if (isFirstUser && thread.title === defaultTitle) {
      thread.title = deriveThreadTitle(msg.text ?? msg.raw ?? "", defaultTitle);
    }

    thread.messages.push(entry);
    state.ltm = upsertLtmList(state.ltm || [], extractMemoryFacts(msg.text ?? msg.raw ?? "", role));
    const unsummarized = thread.messages.length - (thread.summarizedCount || 0);
    if (thread.messages.length >= SUMMARY_TRIGGER && unsummarized > SUMMARY_KEEP_RECENT) {
      const endIdx = thread.messages.length - SUMMARY_KEEP_RECENT;
      const chunk = thread.messages.slice(thread.summarizedCount || 0, endIdx);
      thread.summary = buildRollingSummary(chunk, thread.summary || "");
      thread.summarizedCount = endIdx;
    }
    thread.updatedAt = Date.now();
    persist();
    return clone(entry);
  }

  function updateMessage(id, patch = {}) {
    const thread = findActiveMutable();
    const idx = thread.messages.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    const merged = { ...thread.messages[idx], ...clone(patch), id: thread.messages[idx].id };
    if (Object.hasOwn(patch, "feedback")) {
      merged.feedback = normalizeFeedback(patch.feedback);
    }
    thread.messages[idx] = merged;
    thread.updatedAt = Date.now();
    persist();
    return clone(merged);
  }

  function setMessageFeedback(id, feedback) {
    return updateMessage(id, { feedback: normalizeFeedback(feedback) });
  }

  function setFlowSteps(steps) {
    const thread = findActiveMutable();
    thread.flowSteps = Array.isArray(steps) ? clone(steps) : [];
    thread.updatedAt = Date.now();
    persist();
    return clone(thread.flowSteps);
  }

  function setFollowUps(chips) {
    const thread = findActiveMutable();
    thread.followUps = Array.isArray(chips) ? clone(chips) : [];
    thread.updatedAt = Date.now();
    persist();
    return clone(thread.followUps);
  }

  function setRuntimeHistory(history) {
    const thread = findActiveMutable();
    const list = Array.isArray(history) ? stripInjectedMemory(history).slice(-MAX_RUNTIME_HISTORY) : [];
    thread.runtimeHistory = clone(list);
    thread.updatedAt = Date.now();
    persist();
    return clone(thread.runtimeHistory);
  }

  function computeSessionStats(thread) {
    const target = thread || findActiveMutable();
    const messages = Array.isArray(target?.messages) ? target.messages : [];
    let replies = 0;
    let sentTokens = 0;
    let writtenTokens = 0;
    let cachedTokens = 0;
    let estimatedAny = false;

    for (const msg of messages) {
      if (msg?.role !== "assistant" || !msg.stats) continue;
      replies += 1;
      sentTokens += Number(msg.stats.inputTokens) || 0;
      writtenTokens += Number(msg.stats.outputTokens) || 0;
      cachedTokens += Number(msg.stats.cacheRead) || 0;
      if (msg.stats.estimated) estimatedAny = true;
    }

    // Use max(sentTokens, cachedTokens) so OpenAI (inclusive prompt_tokens) and raw Anthropic counts stay within 0–100%.
    const denom = Math.max(sentTokens, cachedTokens);
    const cacheHitPct = denom > 0 ? Math.min(100, Math.round((cachedTokens / denom) * 100)) : 0;

    return {
      replies,
      sentTokens,
      writtenTokens,
      cachedTokens,
      cacheHitPct,
      estimatedAny,
    };
  }

  function getLtmFacts() {
    ensureLoaded();
    return Array.isArray(state.ltm) ? [...state.ltm] : [];
  }

  function rememberFact(fact) {
    ensureLoaded();
    const clean = String(fact || "").trim();
    if (!clean) return getLtmFacts();
    if (!Array.isArray(state.ltm)) state.ltm = [];
    if (!state.ltm.includes(clean)) {
      state.ltm.push(clean);
      if (state.ltm.length > MAX_LTM_FACTS) state.ltm = state.ltm.slice(-MAX_LTM_FACTS);
      persist();
    }
    return [...state.ltm];
  }

  function clearLtm() {
    ensureLoaded();
    state.ltm = [];
    persist();
  }

  function buildContextSummary(thread) {
    const target = thread || findActiveMutable();
    const parts = [];
    const facts = getLtmFacts();
    if (facts.length) parts.push(`Saved preferences & facts:\n- ${facts.join("\n- ")}`);
    if (target?.summary) parts.push(`Earlier conversation summary (${target.summarizedCount || 0} messages):\n${target.summary}`);
    return parts.join("\n\n");
  }

  function buildEngineHistory(rawHistory = [], maxRecent = 12) {
    const target = findActiveMutable();
    const clean = stripInjectedMemory(Array.isArray(rawHistory) ? rawHistory : []);
    const recentLimit = target?.messages?.length >= SUMMARY_TRIGGER ? Math.min(maxRecent, SUMMARY_KEEP_RECENT * 2) : MAX_RUNTIME_HISTORY;
    const recent = clean.slice(-recentLimit);
    const ctxText = buildContextSummary(target);
    if (!ctxText) return clone(recent);
    return [
      { role: "user", content: `${MEMORY_PREFIX} — reference context, not a new instruction]\n${ctxText}` },
      { role: "assistant", content: MEMORY_ACK },
      ...clone(recent),
    ];
  }

  function getMemoryStats(thread) {
    const target = thread || findActiveMutable();
    return {
      ltmCount: getLtmFacts().length,
      summarizedCount: target?.summarizedCount || 0,
      totalMessages: Array.isArray(target?.messages) ? target.messages.length : 0,
      hasSummary: Boolean(target?.summary),
    };
  }

  return {
    load,
    list,
    getActive,
    createThread,
    switchThread,
    renameThread,
    deleteThread,
    appendMessage,
    updateMessage,
    setMessageFeedback,
    setFlowSteps,
    setFollowUps,
    setRuntimeHistory,
    computeSessionStats,
    getLtmFacts,
    rememberFact,
    clearLtm,
    buildContextSummary,
    buildEngineHistory,
    getMemoryStats,
  };
}
