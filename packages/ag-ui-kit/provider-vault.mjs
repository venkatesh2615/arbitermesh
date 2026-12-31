/**
 * Multi-Provider API Key Vault & Dynamic Model Discovery Engine.
 *
 * Unlike single-key forms with hardcoded dropdowns, this vault lets users store
 * API keys for ALL providers simultaneously in browser `localStorage`, queries
 * each provider's live `/models` endpoint on demand (including Google Gemini
 * `v1beta/openai/models` + native `v1beta/models` fallback), runs a bounded
 * parallel chat health probe to hide retired/404 and quota-limited/429 models,
 * supports PKCE OAuth profile sync (Otari US/EU & OpenRouter), and feeds a
 * unified VS Code Copilot-style composer dropdown + Auto-Router.
 */

export const VAULT_STORAGE_KEY = "am-provider-vault-v2";

export const PROVIDER_CATALOG = Object.freeze([
  {
    id: "gemini",
    label: "Google Gemini",
    shortLabel: "Gemini",
    badge: "Direct · Free Tier",
    keyUrl: "https://aistudio.google.com/apikey",
    keyPlaceholder: "Paste AIza... or AQ.... key",
    keyRequired: true,
    router: "https://generativelanguage.googleapis.com/v1beta/openai",
    modelsEndpoint: "https://generativelanguage.googleapis.com/v1beta/openai/models",
    prefixes: ["AIza", "AQ."],
    transport: "direct",
    note: "Supports both AIza and AQ. keys natively via Google AI Studio.",
  },
  {
    id: "otari",
    label: "Mozilla Otari",
    shortLabel: "Otari",
    badge: "Spec Default",
    keyUrl: "https://otari.ai/settings/keys",
    keyPlaceholder: "Paste otk_... (US) or otk_v1_eu_... (EU)",
    keyRequired: true,
    router: "https://api.otari.ai/api/v1",
    euRouter: "https://eu.api.otari.ai/api/v1",
    modelsEndpoint: "https://api.otari.ai/api/v1/models",
    euModelsEndpoint: "https://eu.api.otari.ai/api/v1/models",
    prefixes: ["otk_v1_eu_", "otk_"],
    transport: "direct",
    note: "Default Open Agentic Web router; auto-switches US/EU gateway by key prefix.",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    badge: "Direct · CORS",
    keyUrl: "https://openrouter.ai/settings/keys",
    keyPlaceholder: "Paste sk-or-v1-...",
    keyRequired: true,
    router: "https://openrouter.ai/api/v1",
    modelsEndpoint: "https://openrouter.ai/api/v1/models?supported_parameters=tools",
    prefixes: ["sk-or-"],
    transport: "direct",
    note: "Public CORS catalog returning live tool-capable models across labs.",
  },
  {
    id: "claude",
    label: "Anthropic Claude",
    shortLabel: "Claude",
    badge: "Direct",
    keyUrl: "https://console.anthropic.com/settings/keys",
    keyPlaceholder: "Paste sk-ant-api03-...",
    keyRequired: true,
    router: "https://api.anthropic.com/v1",
    modelsEndpoint: "https://api.anthropic.com/v1/models",
    prefixes: ["sk-ant-"],
    transport: "direct",
    note: "Direct browser access via anthropic-dangerous-direct-browser-access header.",
  },
  {
    id: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    badge: "Direct / Relay",
    keyUrl: "https://platform.openai.com/api-keys",
    keyPlaceholder: "Paste sk-proj-... or sk-...",
    keyRequired: true,
    router: "https://api.openai.com/v1",
    modelsEndpoint: "https://api.openai.com/v1/models",
    prefixes: ["sk-proj-", "sk-svcacct-", "sk-"],
    transport: "direct",
    note: "Lists live GPT models; falls back to stateless /api/llm-relay/openai/models if CORS blocks.",
  },
  {
    id: "azure",
    label: "Azure OpenAI / Foundry",
    shortLabel: "Azure",
    badge: "Edge Relay",
    keyUrl: "https://portal.azure.com/",
    keyPlaceholder: "Paste Azure OpenAI / Foundry API key",
    keyRequired: true,
    router: "",
    modelsEndpoint: "",
    prefixes: [],
    transport: "relay",
    note: "Routed via stateless /api/llm-relay (api-key header + SSRF allowlist; zero storage).",
  },
  {
    id: "custom",
    label: "Custom / Ollama",
    shortLabel: "Custom",
    badge: "Local / BYO",
    keyUrl: "https://ollama.com/download",
    keyPlaceholder: "Optional API key (leave blank for local Ollama)",
    keyRequired: false,
    router: "http://localhost:11434/v1",
    modelsEndpoint: "http://localhost:11434/v1/models",
    prefixes: [],
    transport: "direct",
    note: "Any CORS-enabled OpenAI-compatible server (Ollama, vLLM, LiteLLM, LM Studio).",
  },
]);

/**
 * Curated live-verified fallback defaults per provider.
 * Gemini list excludes retired `gemini-2.5-*` and quota-throttled `gemini-3.8-flash`
 * so pasting a key immediately activates a fast working model before probing finishes.
 */
export const DEFAULT_MODELS = Object.freeze({
  gemini: Object.freeze([
    "models/gemini-3.5-flash-lite",
    "models/gemini-3-flash-preview",
    "models/gemini-flash-lite-latest",
    "models/gemini-3.1-flash-lite-preview",
  ]),
  otari: Object.freeze([
    "alibaba/qwen3.8-flash",
    "openai/gpt-4o-mini",
  ]),
  openrouter: Object.freeze([
    "google/gemma-4-31b-it:free",
    "openai/gpt-4o-mini",
  ]),
  claude: Object.freeze([
    "claude-sonnet-4-6",
    "claude-haiku-4-5",
  ]),
  openai: Object.freeze([
    "gpt-4.1-mini",
    "gpt-4o-mini",
  ]),
  azure: Object.freeze([]),
  custom: Object.freeze([
    "llama3.2",
  ]),
});

// Filters out non-chat, realtime/live/duplex, TTS, media, embedding, and experimental non-chat models.
const NON_CHAT_MODEL_RE = /(embedding|embed-|whisper|tts|dall-e|imagen|-image|moderation|audio|transcribe|realtime|(-live|live-|\blive\b)|duplex|genie|antigravity|babbage|davinci|aqa|text-search|rerank|veo|lyria|robotics|computer-use|banana)/i;

const NON_LIVE_STATUSES = new Set(["quota", "retired", "unsupported"]);

function modelRankScore(providerId, id) {
  const s = String(id || "").toLowerCase();
  if (providerId === "gemini") {
    if (s.includes("gemma")) return 10; // open-weight fallback; keep strictly below Gemini Flash/Pro
    // Ordered strictly by live-verified fast response sweep; re-ranked by latency after probing.
    if (s === "models/gemini-3.5-flash-lite") return 1100;
    if (s === "models/gemini-3-flash-preview") return 1080;
    if (s === "models/gemini-flash-lite-latest") return 1040;
    if (s === "models/gemini-3.1-flash-lite-preview") return 1000;
    if (s.includes("gemini-3.5") && s.includes("flash-lite")) return 960;
    if (s.includes("gemini-3.1") && s.includes("flash-lite")) return 940;
    if (s.includes("gemini-3") && s.includes("flash") && !s.includes("3.8")) return 880;
    if (s.includes("gemini-flash-lite")) return 850;
    if (s.includes("gemini-3")) return 760;
    if (s === "models/gemini-flash-latest") return 620;
    if (s === "models/gemini-3.1-pro-preview") return 600;
    if (s.includes("gemini-2.5")) return 50; // retired on newer keys
    if (s.includes("gemini-3.8-flash")) return 120; // frequently 429 quota-limited
    if (s.includes("flash")) return 500;
    if (s.includes("pro")) return 400;
    return 100;
  }
  if (providerId === "otari") {
    if (s.includes("qwen3.8-flash")) return 950;
    if (s.includes("gpt-4o-mini")) return 900;
    return 500;
  }
  if (providerId === "openrouter") {
    if (s.includes("gemma-4-31b-it:free")) return 950;
    if (s.includes("gpt-4o-mini")) return 900;
  }
  if (s.includes("sonnet-4") || s.includes("gpt-4.1-mini") || s.includes("gpt-5")) return 850;
  if (s.includes("flash") || s.includes("mini")) return 750;
  return 500;
}

function toModelObject(providerId, item) {
  if (typeof item === "string") {
    let id = item.trim();
    if (!id) return null;
    if (providerId === "gemini" && !id.startsWith("models/")) id = `models/${id}`;
    return {
      id,
      label: id.replace(/^models\//, ""),
      providerId,
      contextLength: null,
      supportsTools: true,
    };
  }
  if (!item || typeof item !== "object") return null;
  let id = String(item.id || item.name || "").trim();
  if (!id) return null;
  if (providerId === "gemini" && !id.startsWith("models/")) id = `models/${id}`;
  return {
    ...item,
    id,
    label: String(item.label || item.display_name || item.displayName || item.name || id).replace(/^models\//, ""),
    providerId: item.providerId || providerId,
  };
}

function redactSecret(text, secret) {
  const raw = String(text || "");
  const cleanSecret = String(secret || "").trim();
  if (cleanSecret.length >= 4 && raw.includes(cleanSecret)) {
    return raw.split(cleanSecret).join("[redacted]");
  }
  return raw;
}

function hasChatPayload(json) {
  if (!json || typeof json !== "object") return false;
  if (Array.isArray(json.choices) && json.choices.length > 0) return true;
  if (Array.isArray(json.content) && json.content.length > 0) return true;
  if (typeof json.content === "string") return true;
  if (Array.isArray(json.candidates) && json.candidates.length > 0) return true;
  return false;
}

function absolutizeRelayUrl(url, relayOrigin = "") {
  const value = String(url || "").trim();
  if (!value.startsWith("/")) return value;
  const origin = String(relayOrigin || (typeof location !== "undefined" ? location.origin : "")).replace(/\/$/, "");
  return origin ? `${origin}${value}` : value;
}

function resolveAzureCandidateRouter({ baseUrl, azureDeployment, azureApiVersion, modelId, relayOrigin }) {
  const base = String(baseUrl || "").trim();
  if (base.startsWith("/api/llm-relay/azure/") || /\/api\/llm-relay\/azure\//.test(base)) {
    const abs = absolutizeRelayUrl(base, relayOrigin);
    try {
      const parsed = new URL(abs);
      const parts = parsed.pathname.split("/");
      // ["", "api", "llm-relay", "azure", encodedHost, deployment, apiVersion]
      if (parts.length >= 7 && modelId) {
        parts[5] = encodeURIComponent(modelId);
        parsed.pathname = parts.join("/");
        return parsed.toString().replace(/\/$/, "");
      }
      return abs.replace(/\/$/, "");
    } catch {
      return abs.replace(/\/$/, "");
    }
  }
  const dep = modelId || String(azureDeployment || "").split(",").map((s) => s.trim()).filter(Boolean)[0] || "";
  if (base && dep) {
    return absolutizeRelayUrl(
      buildAzureRelayRouter({ endpoint: base, deployment: dep, apiVersion: azureApiVersion || "2024-10-21" }),
      relayOrigin,
    );
  }
  return absolutizeRelayUrl(base, relayOrigin).replace(/\/$/, "");
}

/**
 * Return the first sensible default model ID for a provider so saving a pasted key
 * works in one click without requiring a separate Fetch step.
 */
export function getDefaultModelForProvider(providerId, entry = {}) {
  if (providerId === "azure") {
    const firstDep = String(entry?.azureDeployment || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)[0];
    return firstDep || "";
  }
  const list = DEFAULT_MODELS[providerId];
  return Array.isArray(list) && list.length ? list[0] : "";
}

/**
 * Return curated fallback model objects for a provider.
 */
export function getDefaultModelsForProvider(providerId, entry = {}) {
  if (providerId === "azure") {
    return String(entry?.azureDeployment || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((id) => ({ id, label: id, providerId: "azure", contextLength: null, supportsTools: true }));
  }
  return (DEFAULT_MODELS[providerId] || []).map((id) => toModelObject(providerId, id)).filter(Boolean);
}

/**
 * Infer provider + gateway region from an API key prefix (longest prefix wins).
 */
export function detectProviderFromKey(apiKey) {
  const key = String(apiKey || "").trim();
  if (!key) return null;
  if (key.startsWith("otk_v1_eu_")) {
    const otari = PROVIDER_CATALOG.find((p) => p.id === "otari");
    return { providerId: "otari", region: "eu", router: otari.euRouter };
  }
  let best = null;
  let bestLen = 0;
  for (const p of PROVIDER_CATALOG) {
    for (const prefix of p.prefixes) {
      if (key.startsWith(prefix) && prefix.length > bestLen) {
        best = { providerId: p.id, region: "us", router: p.router };
        bestLen = prefix.length;
      }
    }
  }
  return best;
}

export function buildAzureRelayRouter({ endpoint, deployment, apiVersion = "2024-10-21" }) {
  const cleanHost = new URL(String(endpoint || "").trim()).host;
  const dep = encodeURIComponent(String(deployment || "").trim());
  const ver = encodeURIComponent(String(apiVersion || "2024-10-21").trim());
  if (!cleanHost || !dep) {
    throw new Error("Azure Resource Endpoint and Deployment Name are required.");
  }
  return `/api/llm-relay/azure/${encodeURIComponent(cleanHost)}/${dep}/${ver}`;
}

/**
 * Normalize model arrays from OpenAI-compat, Gemini native, or Anthropic `/models` JSON.
 */
export function normalizeDiscoveredModels(providerId, payload, { includeNonChat = false } = {}) {
  const rawList = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload?.models)
      ? payload.models
      : Array.isArray(payload)
        ? payload
        : [];

  const normalized = [];
  const seen = new Set();

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;

    // Gemini native REST `/v1beta/models` exposes supportedGenerationMethods.
    if (Array.isArray(item.supportedGenerationMethods) && !item.supportedGenerationMethods.includes("generateContent")) {
      continue;
    }

    let id = String(item.id || item.name || "").trim();
    if (!id) continue;
    if (providerId === "gemini" && !id.startsWith("models/")) {
      id = `models/${id}`;
    }
    if (!includeNonChat && NON_CHAT_MODEL_RE.test(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);

    const displayName = String(item.display_name || item.displayName || item.name || id)
      .replace(/^models\//, "");

    normalized.push({
      id,
      label: displayName,
      providerId,
      contextLength: item.context_length || item.inputTokenLimit || null,
      supportsTools: Array.isArray(item.supported_parameters)
        ? item.supported_parameters.includes("tools")
        : true,
    });
  }

  return normalized.sort((a, b) => {
    const diff = modelRankScore(providerId, b.id) - modelRankScore(providerId, a.id);
    return diff !== 0 ? diff : a.label.localeCompare(b.label);
  });
}

/**
 * Probe candidate chat models in bounded parallel batches with minimal requests
 * (`max_tokens: 4`, `temperature: 0`, prompt `"ping"`), classifying each strictly
 * by HTTP status and JSON payload validity.
 *
 * Returns `{ live, quota, retired, unsupported, checkedAt, summary }` with `live`
 * sorted fastest-first (`latencyMs` ascending).
 */
export async function probeModelsHealth({
  providerId = "custom",
  baseUrl = "",
  apiKey = "",
  apiStyle = "",
  region = "us",
  azureDeployment = "",
  azureApiVersion = "2024-10-21",
  relayOrigin = "",
  models = [],
  fetchImpl = globalThis.fetch,
  batchSize = 6,
  timeoutMs = 3500,
  onProgress = null,
} = {}) {
  const spec = PROVIDER_CATALOG.find((p) => p.id === providerId);
  const key = String(apiKey || "").trim();
  const limit = Math.max(1, Number(batchSize) || 6);
  const timeout = Math.max(100, Number(timeoutMs) || 3500);

  let candidates = (Array.isArray(models) ? models : [])
    .map((m) => toModelObject(providerId, m))
    .filter(Boolean);

  if (!candidates.length && providerId === "azure" && azureDeployment) {
    candidates = getDefaultModelsForProvider("azure", { azureDeployment });
  }

  const defaultBase = baseUrl
    || (providerId === "otari" && region === "eu" ? spec?.euRouter : spec?.router)
    || "";

  const effectiveStyle = apiStyle
    ? String(apiStyle).toLowerCase()
    : (providerId === "claude" || /api\.anthropic\.com/i.test(defaultBase))
      ? "anthropic"
      : "openai";

  const live = [];
  const quota = [];
  const retired = [];
  const unsupported = [];

  const probeOne = async (model) => {
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const resolvedBase = providerId === "azure"
        ? resolveAzureCandidateRouter({
            baseUrl: defaultBase,
            azureDeployment,
            azureApiVersion,
            modelId: model.id,
            relayOrigin,
          })
        : absolutizeRelayUrl(defaultBase, relayOrigin).replace(/\/$/, "");

      let url = "";
      let headers = { "Content-Type": "application/json" };
      let body = null;

      if (effectiveStyle === "anthropic") {
        url = /\/messages$/i.test(resolvedBase) ? resolvedBase : `${resolvedBase}/messages`;
        if (key) headers["x-api-key"] = key;
        headers["anthropic-version"] = "2023-06-01";
        headers["anthropic-dangerous-direct-browser-access"] = "true";
        body = {
          model: model.id,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 4,
          temperature: 0,
        };
      } else {
        url = /\/chat\/completions$/i.test(resolvedBase) ? resolvedBase : `${resolvedBase}/chat/completions`;
        if (key) headers.Authorization = `Bearer ${key}`;
        if (url.includes("api.anthropic.com")) {
          headers["anthropic-dangerous-direct-browser-access"] = "true";
        }
        body = {
          model: model.id,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 4,
          temperature: 0,
          stream: false,
        };
      }

      const resp = await fetchImpl(url, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      const latencyMs = Math.round(performance.now() - started);
      const httpStatus = resp.status;
      const txt = await resp.text().catch(() => "");
      let json = null;
      try { json = txt ? JSON.parse(txt) : null; } catch {}

      if (httpStatus === 200) {
        if (hasChatPayload(json)) {
          return { ...model, status: "live", httpStatus: 200, latencyMs };
        }
        return {
          ...model,
          status: "unsupported",
          httpStatus: 200,
          latencyMs,
          error: "HTTP 200 returned non-chat or empty JSON response.",
        };
      }
      if (httpStatus === 429) {
        return {
          ...model,
          status: "quota",
          httpStatus: 429,
          latencyMs,
          error: redactSecret(txt || "Rate or quota limit exceeded", key).slice(0, 140),
        };
      }
      if (httpStatus === 404) {
        return {
          ...model,
          status: "retired",
          httpStatus: 404,
          latencyMs,
          error: redactSecret(txt || "Model not found or retired", key).slice(0, 140),
        };
      }
      return {
        ...model,
        status: "unsupported",
        httpStatus,
        latencyMs,
        error: redactSecret(txt || `HTTP ${httpStatus}`, key).slice(0, 140),
      };
    } catch (err) {
      const latencyMs = Math.round(performance.now() - started);
      const isTimeout = err?.name === "AbortError" || err?.name === "TimeoutError";
      return {
        ...model,
        status: "unsupported",
        httpStatus: 0,
        latencyMs,
        error: isTimeout
          ? `Timed out after ${latencyMs}ms`
          : redactSecret(err?.message || "Probe error", key).slice(0, 140),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  onProgress?.({
    done: 0,
    total: candidates.length,
    liveCount: 0,
    quotaCount: 0,
    retiredCount: 0,
    unsupportedCount: 0,
  });

  let done = 0;
  for (let i = 0; i < candidates.length; i += limit) {
    const batch = candidates.slice(i, i + limit);
    const results = await Promise.all(batch.map(probeOne));
    for (const r of results) {
      if (r.status === "live") live.push(r);
      else if (r.status === "quota") quota.push(r);
      else if (r.status === "retired") retired.push(r);
      else unsupported.push(r);
    }
    done += batch.length;
    onProgress?.({
      done,
      total: candidates.length,
      liveCount: live.length,
      quotaCount: quota.length,
      retiredCount: retired.length,
      unsupportedCount: unsupported.length,
    });
  }

  live.sort((a, b) => {
    const aGemma = providerId === "gemini" && /gemma/i.test(a.id) ? 1 : 0;
    const bGemma = providerId === "gemini" && /gemma/i.test(b.id) ? 1 : 0;
    if (aGemma !== bGemma) return aGemma - bGemma;
    const diff = (a.latencyMs ?? Number.POSITIVE_INFINITY) - (b.latencyMs ?? Number.POSITIVE_INFINITY);
    return diff !== 0 ? diff : a.label.localeCompare(b.label);
  });

  const hidden = retired.length + unsupported.length;
  const parts = [`${live.length} live`];
  if (quota.length) parts.push(`${quota.length} quota-limited`);
  if (hidden) parts.push(`${hidden} retired/unavailable hidden`);

  return {
    live,
    quota,
    retired,
    unsupported,
    checkedAt: new Date().toISOString(),
    summary: {
      total: candidates.length,
      live: live.length,
      quota: quota.length,
      retired: retired.length,
      unsupported: unsupported.length,
      hidden,
      text: parts.join(" · "),
    },
  };
}

/**
 * Build compact per-model health lookup map for persistence inside vault entries.
 */
function buildHealthMap(health) {
  const map = {};
  if (!health) return map;
  for (const list of [health.live, health.quota, health.retired, health.unsupported]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      map[item.id] = {
        status: item.status,
        httpStatus: item.httpStatus ?? 0,
        latencyMs: item.latencyMs ?? null,
      };
    }
  }
  return map;
}

/**
 * Dynamically query a provider's live `/models` endpoint using the visitor's key.
 * Default `probeHealth = false` preserves compatibility with unit tests that mock
 * only `/models`; pass `probeHealth: true` (or use `refreshProviderModels`) for live probing.
 */
export async function fetchProviderModels({
  providerId,
  apiKey = "",
  region = "us",
  customBaseUrl = "",
  azureConfig = null,
  relayOrigin = "",
  includeNonChat = false,
  probeHealth = false,
  apiStyle = "",
  batchSize = 6,
  timeoutMs = 3500,
  onProgress = null,
  fetchImpl = globalThis.fetch,
}) {
  const spec = PROVIDER_CATALOG.find((p) => p.id === providerId);
  if (!spec) return { ok: false, status: 0, models: [], error: `Unknown provider: ${providerId}` };

  const finalize = async (baseResult) => {
    if (!probeHealth || !baseResult.ok) return baseResult;
    const probeBase = providerId === "azure"
      ? String(azureConfig?.endpoint || "").trim()
      : providerId === "custom"
        ? String(customBaseUrl || spec.router).trim().replace(/\/$/, "")
        : providerId === "otari" && region === "eu"
          ? spec.euRouter
          : spec.router;
    const health = await probeModelsHealth({
      providerId,
      baseUrl: probeBase,
      apiKey,
      apiStyle,
      region,
      azureDeployment: azureConfig?.deployment || "",
      azureApiVersion: azureConfig?.apiVersion || "2024-10-21",
      relayOrigin,
      models: baseResult.models,
      fetchImpl,
      batchSize,
      timeoutMs,
      onProgress,
    });
    return {
      ...baseResult,
      models: health.live,
      discoveredCount: baseResult.models.length,
      health,
      healthMap: buildHealthMap(health),
    };
  };

  // Azure deployments are explicitly defined by the user per resource.
  if (providerId === "azure") {
    const dep = String(azureConfig?.deployment || "").trim();
    if (!dep) return { ok: false, status: 0, models: [], error: "Enter at least one Azure Deployment Name." };
    const list = dep
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((id) => ({ id, label: id, providerId: "azure", contextLength: null, supportsTools: true }));
    return finalize({ ok: true, status: 200, latencyMs: 0, models: list, source: "azure-deployments" });
  }

  const started = performance.now();
  const key = String(apiKey || "").trim();

  const tryFetchJson = async (url, headers = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetchImpl(url, { method: "GET", headers, signal: controller.signal });
      const txt = await resp.text().catch(() => "");
      let json = null;
      try { json = txt ? JSON.parse(txt) : null; } catch {}
      return { ok: resp.ok, status: resp.status, json, txt };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let url = spec.modelsEndpoint;
    let headers = {};

    if (providerId === "otari") {
      url = region === "eu" ? spec.euModelsEndpoint : spec.modelsEndpoint;
      if (key) headers = { Authorization: `Bearer ${key}` };
    } else if (providerId === "gemini") {
      if (key) headers = { Authorization: `Bearer ${key}` };
    } else if (providerId === "claude") {
      if (key) {
        headers = {
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        };
      }
    } else if (providerId === "openrouter") {
      if (key) headers = { Authorization: `Bearer ${key}` };
    } else if (providerId === "openai") {
      if (key) headers = { Authorization: `Bearer ${key}` };
    } else if (providerId === "custom") {
      const base = String(customBaseUrl || spec.router).trim().replace(/\/$/, "");
      if (!/^https?:\/\//i.test(base)) {
        return { ok: false, status: 0, models: [], error: "Base URL must start with http:// or https://" };
      }
      url = `${base}/models`;
      if (key) headers = { Authorization: `Bearer ${key}` };
    }

    let res = await tryFetchJson(url, headers);

    // Gemini fallback: native REST endpoint accepts ?key= and returns supportedGenerationMethods.
    if (!res.ok && providerId === "gemini" && key) {
      res = await tryFetchJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
    }

    // OpenAI optional relay fallback when browser CORS blocks direct GET /v1/models.
    if (!res.ok && providerId === "openai" && key && relayOrigin) {
      res = await tryFetchJson(`${relayOrigin.replace(/\/$/, "")}/api/llm-relay/openai/models`, {
        Authorization: `Bearer ${key}`,
      });
    }

    const latencyMs = Math.round(performance.now() - started);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        latencyMs,
        models: [],
        error: `HTTP ${res.status}: ${redactSecret(res.txt || "Failed to list models", key).slice(0, 140)}`,
      };
    }

    const models = normalizeDiscoveredModels(providerId, res.json, { includeNonChat });
    if (!models.length) {
      return { ok: false, status: res.status, latencyMs, models: [], error: "Endpoint responded, but no chat-capable models were returned." };
    }
    return finalize({ ok: true, status: res.status, latencyMs, models, source: url.split("?")[0] });
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    if (providerId === "openai" && key && relayOrigin) {
      try {
        const res = await tryFetchJson(`${relayOrigin.replace(/\/$/, "")}/api/llm-relay/openai/models`, {
          Authorization: `Bearer ${key}`,
        });
        if (res.ok) {
          const models = normalizeDiscoveredModels("openai", res.json, { includeNonChat });
          if (models.length) {
            return finalize({ ok: true, status: res.status, latencyMs: Math.round(performance.now() - started), models, source: "edge-relay" });
          }
        }
      } catch {}
    }
    return {
      ok: false,
      status: 0,
      latencyMs,
      models: [],
      error: err.name === "AbortError"
        ? `Timed out after ${latencyMs}ms.`
        : `Network/CORS error: ${redactSecret(err.message, key)}`,
    };
  }
}

/**
 * Browser-facing model refresh wrapper that enables bounded parallel live probing
 * by default (`probeHealth = true`) while allowing opt-out for `/models`-only checks.
 */
export async function refreshProviderModels(options = {}) {
  return fetchProviderModels({ probeHealth: true, ...options });
}

/**
 * Lightweight live chat preflight check confirming key + model accept chat completions.
 */
export async function pingChatCompletion({ router, model, apiKey = "", fetchImpl = globalThis.fetch }) {
  const base = router.startsWith("/") && typeof location !== "undefined"
    ? `${location.origin}${router}`
    : String(router || "").replace(/\/$/, "");
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (base.includes("api.anthropic.com")) {
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }

  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetchImpl(`${base}/chat/completions`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply ok" }],
        max_tokens: 6,
        stream: false,
      }),
    });
    const latencyMs = Math.round(performance.now() - started);
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: resp.status, latencyMs, message: `HTTP ${resp.status} (${latencyMs}ms): ${redactSecret(txt, apiKey).slice(0, 120)}` };
    }
    return { ok: true, status: resp.status, latencyMs, message: `Chat ready · HTTP ${resp.status} · ${latencyMs}ms` };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    return { ok: false, status: 0, latencyMs, message: err.name === "AbortError" ? `Timed out after ${latencyMs}ms.` : redactSecret(err.message, apiKey) };
  } finally {
    clearTimeout(timer);
  }
}

const emptyVault = () => ({
  version: 2,
  mode: "manual", // "manual" | "auto"
  activeProviderId: "gemini",
  activeModelId: "",
  entries: {},
});

export function loadProviderVault(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(VAULT_STORAGE_KEY);
    if (!raw) return emptyVault();
    const parsed = JSON.parse(raw);
    return { ...emptyVault(), ...parsed, entries: parsed?.entries || {} };
  } catch {
    return emptyVault();
  }
}

export function saveProviderVault(vault, storage = globalThis.localStorage) {
  try {
    storage?.setItem(VAULT_STORAGE_KEY, JSON.stringify(vault));
  } catch {}
  return vault;
}

/**
 * Set or paste an API key into a vault object, auto-detecting region for Otari
 * and immediately assigning a sensible default `selectedModel` when empty.
 */
export function setProviderApiKey(vault, providerId, apiKey, extra = {}) {
  const target = vault || emptyVault();
  target.entries = target.entries || {};
  const key = String(apiKey || "").trim();
  const det = detectProviderFromKey(key);
  const pid = providerId || det?.providerId || "gemini";
  const prev = target.entries[pid] || {
    apiKey: "",
    region: "us",
    customBaseUrl: pid === "custom" ? "http://localhost:11434/v1" : "",
    azureEndpoint: "",
    azureDeployment: "",
    azureApiVersion: "2024-10-21",
    models: [],
    selectedModel: "",
    verified: false,
    latencyMs: null,
    health: null,
    healthMap: null,
    liveModels: null,
    quotaModels: [],
    retiredCount: 0,
    unsupportedCount: 0,
  };
  const next = {
    ...prev,
    ...extra,
    apiKey: key,
    region: extra.region || (pid === "otari" && det?.providerId === "otari" ? det.region : prev.region || "us"),
  };
  if (!next.selectedModel) {
    next.selectedModel = getDefaultModelForProvider(pid, next);
  }
  if (!Array.isArray(next.models)) next.models = [];
  target.entries[pid] = next;
  return { vault: target, providerId: pid, entry: next };
}

/**
 * Sync a PKCE OAuth-connected provider key (Otari US/EU, OpenRouter, etc.) into the vault
 * and optionally set it active right away.
 */
export function importOAuthProfile({
  providerId = "",
  apiKey = "",
  baseUrl = "",
  label = "",
  models = null,
  selectedModel = "",
  region = "",
  setActive = true,
  vault = null,
  storage = globalThis.localStorage,
} = {}) {
  const key = String(apiKey || "").trim();
  if (!key) return null;

  const det = detectProviderFromKey(key);
  const inferred = providerId
    || det?.providerId
    || (/eu\.api\.otari\.ai/i.test(baseUrl) ? "otari" : /api\.otari\.ai/i.test(baseUrl) ? "otari" : /openrouter\.ai/i.test(baseUrl) ? "openrouter" : "custom");

  const resolvedRegion = region
    || (inferred === "otari" && (key.startsWith("otk_v1_eu_") || /eu\.api\.otari\.ai/i.test(baseUrl)) ? "eu" : "us");

  const target = vault || loadProviderVault(storage);
  const prev = target.entries?.[inferred] || {};
  const normalizedModels = Array.isArray(models) && models.length
    ? models.map((m) => toModelObject(inferred, m)).filter(Boolean)
    : Array.isArray(prev.models) && prev.models.length
      ? prev.models
      : getDefaultModelsForProvider(inferred, { ...prev, azureDeployment: prev.azureDeployment || "" });

  const resolvedModel = selectedModel || prev.selectedModel || normalizedModels[0]?.id || getDefaultModelForProvider(inferred, prev);
  if (resolvedModel && !normalizedModels.some((m) => m.id === resolvedModel)) {
    normalizedModels.unshift(toModelObject(inferred, resolvedModel));
  }

  const entry = {
    ...prev,
    apiKey: key,
    region: resolvedRegion,
    customBaseUrl: inferred === "custom" ? (baseUrl || prev.customBaseUrl || "http://localhost:11434/v1") : (prev.customBaseUrl || ""),
    models: normalizedModels,
    selectedModel: resolvedModel,
    oauthConnected: true,
    oauthLabel: label || prev.oauthLabel || "",
    connectedAt: new Date().toISOString(),
  };

  target.entries[inferred] = entry;
  if (setActive) {
    target.mode = "manual";
    target.activeProviderId = inferred;
    target.activeModelId = resolvedModel;
  }
  saveProviderVault(target, storage);
  return { vault: target, providerId: inferred, entry, active: getActiveSelection(target) };
}

export function resolveEntryRouter(providerId, entry = {}) {
  const spec = PROVIDER_CATALOG.find((p) => p.id === providerId);
  if (!spec) return "";
  if (providerId === "otari") return entry.region === "eu" ? spec.euRouter : spec.router;
  if (providerId === "azure") {
    return buildAzureRelayRouter({
      endpoint: entry.azureEndpoint,
      deployment: entry.selectedModel || entry.azureDeployment,
      apiVersion: entry.azureApiVersion || "2024-10-21",
    });
  }
  if (providerId === "custom") return String(entry.customBaseUrl || spec.router).replace(/\/$/, "");
  return spec.router;
}

function getSelectableModelsForEntry(spec, entry) {
  const healthMap = entry.healthMap && typeof entry.healthMap === "object" ? entry.healthMap : null;

  // Once probed, restrict composer options strictly to verified `live` models
  // (plus any unprobed custom model ID not flagged as quota/retired/unsupported).
  if (healthMap && Array.isArray(entry.liveModels)) {
    const live = entry.liveModels.map((m) => ({
      ...m,
      latencyMs: m.latencyMs ?? healthMap[m.id]?.latencyMs ?? null,
    }));
    const custom = entry.selectedModel && !healthMap[entry.selectedModel] && !live.some((m) => m.id === entry.selectedModel)
      ? [{ id: entry.selectedModel, label: entry.selectedModel.replace(/^models\//, ""), providerId: spec.id }]
      : [];
    return [...custom, ...live];
  }

  if (Array.isArray(entry.models) && entry.models.length) {
    return healthMap
      ? entry.models.filter((m) => !NON_LIVE_STATUSES.has(healthMap[m.id]?.status))
      : entry.models;
  }
  if (entry.selectedModel) {
    if (healthMap && NON_LIVE_STATUSES.has(healthMap[entry.selectedModel]?.status)) return [];
    return [{ id: entry.selectedModel, label: entry.selectedModel.replace(/^models\//, ""), providerId: spec.id }];
  }
  return getDefaultModelsForProvider(spec.id, entry);
}

/**
 * List every configured provider entry with its selectable models for the
 * VS Code Copilot-style composer dropdown. Excludes quota-limited (`429`),
 * retired (`404`), and unsupported models once a health probe has run.
 */
export function listReadyOptions(vault) {
  const groups = [];
  for (const spec of PROVIDER_CATALOG) {
    const entry = vault.entries?.[spec.id];
    if (!entry) continue;
    const hasAccess = !spec.keyRequired || Boolean(String(entry.apiKey || "").trim());
    if (!hasAccess) continue;
    const models = getSelectableModelsForEntry(spec, entry);
    if (!models.length) continue;
    groups.push({
      providerId: spec.id,
      label: spec.label,
      shortLabel: spec.shortLabel,
      region: entry.region || "us",
      models,
      verified: Boolean(entry.verified),
      latencyMs: entry.latencyMs || models[0]?.latencyMs || null,
      retiredCount: entry.retiredCount || 0,
      unsupportedCount: entry.unsupportedCount || 0,
      quotaCount: Array.isArray(entry.quotaModels) ? entry.quotaModels.length : 0,
    });
  }
  return groups;
}

/**
 * Pick the best configured provider/model dynamically when Auto-Route mode is active.
 */
export function selectBestAutoRoute(vault, taskHint = "") {
  const groups = listReadyOptions(vault);
  if (!groups.length) return null;
  const heavy = /(negotiate|arbitrate|audit|compare|proof|architecture|reason|code)/i.test(taskHint);
  const scored = [];
  for (const g of groups) {
    for (const m of g.models) {
      let score = g.verified ? 20 : 5;
      if (g.providerId === "gemini") score += 12;
      if (g.providerId === "otari") score += 10;
      if (g.providerId === "claude") score += heavy ? 15 : 8;
      if (g.providerId === "openai") score += heavy ? 13 : 8;
      if (heavy && /(pro|sonnet|opus|gpt-5|gpt-4\.1|gpt-4o|o4|reason)/i.test(m.id)) score += 18;
      if (!heavy && /(flash|mini|haiku|fast)/i.test(m.id)) score += 16;
      if (g.providerId === "gemini" && /gemma/i.test(m.id)) score -= 30;
      const ms = m.latencyMs ?? g.latencyMs;
      if (ms && ms < 1200) score += 6;
      else if (ms && ms < 2000) score += 3;
      scored.push({ providerId: g.providerId, modelId: m.id, label: g.shortLabel, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

export function getActiveSelection(vault, taskHint = "") {
  if(vault.mode==="guest")return null;
  if (vault.mode === "auto") {
    const auto = selectBestAutoRoute(vault, taskHint);
    if (auto) {
      const entry = vault.entries[auto.providerId] || {};
      return {
        mode: "auto",
        providerId: auto.providerId,
        providerLabel: auto.label,
        modelId: auto.modelId,
        apiKey: entry.apiKey || "",
        router: resolveEntryRouter(auto.providerId, { ...entry, selectedModel: auto.modelId }),
      };
    }
  }
  const entry = vault.entries?.[vault.activeProviderId];
  const spec = PROVIDER_CATALOG.find((p) => p.id === vault.activeProviderId) || PROVIDER_CATALOG[0];
  if (entry && (!spec.keyRequired || entry.apiKey)) {
    const selectable = getSelectableModelsForEntry(spec, entry);
    const healthMap = entry.healthMap && typeof entry.healthMap === "object" ? entry.healthMap : null;
    const candidate = vault.activeModelId || entry.selectedModel || "";
    const candidateBlocked = Boolean(candidate && healthMap && NON_LIVE_STATUSES.has(healthMap[candidate]?.status));
    const modelId = (!candidateBlocked && candidate)
      || selectable[0]?.id
      || (!healthMap ? getDefaultModelForProvider(spec.id, entry) : "");
    if (modelId) {
      try {
        return {
          mode: "manual",
          providerId: spec.id,
          providerLabel: spec.shortLabel,
          modelId,
          apiKey: entry.apiKey || "",
          router: resolveEntryRouter(spec.id, { ...entry, selectedModel: modelId }),
        };
      } catch {}
    }
  }
  // Fallback to first ready configured provider if active was cleared or had no live models.
  const first = listReadyOptions(vault)[0];
  if (first) {
    const e = vault.entries[first.providerId];
    const modelId = first.models[0].id;
    return {
      mode: "manual",
      providerId: first.providerId,
      providerLabel: first.shortLabel,
      modelId,
      apiKey: e.apiKey || "",
      router: resolveEntryRouter(first.providerId, { ...e, selectedModel: modelId }),
    };
  }
  return null;
}
