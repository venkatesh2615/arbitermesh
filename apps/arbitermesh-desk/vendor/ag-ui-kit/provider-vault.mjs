/**
 * Multi-Provider API Key Vault & Dynamic Model Discovery Engine.
 *
 * Unlike single-key forms with hardcoded dropdowns, this vault lets users store
 * API keys for ALL providers simultaneously in browser `localStorage`, queries
 * each provider's live `/models` endpoint on demand (including Google Gemini
 * `v1beta/openai/models` + native `v1beta/models` fallback), and feeds a unified
 * VS Code Copilot-style composer dropdown + Auto-Router across all ready keys.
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
    keyPlaceholder: "Paste sk-proj-... or sk-svcacct-...",
    keyRequired: true,
    router: "https://api.openai.com/v1",
    modelsEndpoint: "https://api.openai.com/v1/models",
    prefixes: ["sk-proj-", "sk-svcacct-"],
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

const NON_CHAT_MODEL_RE = /(embedding|embed-|whisper|tts|dall-e|imagen|-image|moderation|audio|transcribe|realtime|babbage|davinci|aqa|text-search|rerank|veo|lyria|robotics|computer-use|banana)/i;

function modelRankScore(providerId, id) {
  const s = id.toLowerCase();
  if (providerId === "gemini") {
    if (s === "models/gemini-3-flash-preview") return 1050;
    if (s === "models/gemini-3.5-flash-lite") return 1000;
    if (s === "models/gemini-flash-lite-latest") return 960;
    if (s === "models/gemini-flash-latest") return 920;
    if (s === "models/gemini-3.1-pro-preview") return 780;
    if (s === "models/gemini-2.5-pro") return 720;
    if (s === "models/gemini-2.5-flash") return 200; // deprecated for newer AQ. keys
    if (s.includes("gemini-3") && s.includes("flash")) return 880;
    if (s.includes("gemini-3")) return 840;
    if (s.includes("flash")) return 650;
    if (s.includes("pro")) return 600;
    return 100;
  }
  if (providerId === "otari") {
    if (s.includes("qwen3.8-flash")) return 950;
    if (s.includes("gpt-4o-mini")) return 900;
    return 500;
  }
  if (s.includes("sonnet-4") || s.includes("gpt-4.1-mini") || s.includes("gpt-5")) return 850;
  if (s.includes("flash") || s.includes("mini")) return 750;
  return 500;
}

/**
 * Infer provider + gateway region from an API key prefix.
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
 * Dynamically query a provider's live `/models` endpoint using the visitor's key.
 * Zero hardcoded pretend lists — if listing fails, returns exact error + HTTP status.
 */
export async function fetchProviderModels({
  providerId,
  apiKey = "",
  region = "us",
  customBaseUrl = "",
  azureConfig = null,
  relayOrigin = "",
  includeNonChat = false,
  fetchImpl = globalThis.fetch,
}) {
  const spec = PROVIDER_CATALOG.find((p) => p.id === providerId);
  if (!spec) return { ok: false, status: 0, models: [], error: `Unknown provider: ${providerId}` };

  // Azure deployments are explicitly defined by the user per resource.
  if (providerId === "azure") {
    const dep = String(azureConfig?.deployment || "").trim();
    if (!dep) return { ok: false, status: 0, models: [], error: "Enter at least one Azure Deployment Name." };
    const list = dep
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((id) => ({ id, label: id, providerId: "azure", contextLength: null, supportsTools: true }));
    return { ok: true, status: 200, latencyMs: 0, models: list, source: "azure-deployments" };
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
        error: `HTTP ${res.status}: ${(res.txt || "Failed to list models").slice(0, 140)}`,
      };
    }

    const models = normalizeDiscoveredModels(providerId, res.json, { includeNonChat });
    if (!models.length) {
      return { ok: false, status: res.status, latencyMs, models: [], error: "Endpoint responded, but no chat-capable models were returned." };
    }
    return { ok: true, status: res.status, latencyMs, models, source: url.split("?")[0] };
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
            return { ok: true, status: res.status, latencyMs: Math.round(performance.now() - started), models, source: "edge-relay" };
          }
        }
      } catch {}
    }
    return {
      ok: false,
      status: 0,
      latencyMs,
      models: [],
      error: err.name === "AbortError" ? `Timed out after ${latencyMs}ms.` : `Network/CORS error: ${err.message}`,
    };
  }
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
      return { ok: false, status: resp.status, latencyMs, message: `HTTP ${resp.status} (${latencyMs}ms): ${txt.slice(0, 120)}` };
    }
    return { ok: true, status: resp.status, latencyMs, message: `Chat ready · HTTP ${resp.status} · ${latencyMs}ms` };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    return { ok: false, status: 0, latencyMs, message: err.name === "AbortError" ? `Timed out after ${latencyMs}ms.` : err.message };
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

/**
 * List every configured provider entry with its live fetched models for the
 * VS Code Copilot-style composer dropdown.
 */
export function listReadyOptions(vault) {
  const groups = [];
  for (const spec of PROVIDER_CATALOG) {
    const entry = vault.entries?.[spec.id];
    if (!entry) continue;
    const hasAccess = !spec.keyRequired || Boolean(String(entry.apiKey || "").trim());
    if (!hasAccess) continue;
    const models = Array.isArray(entry.models) && entry.models.length
      ? entry.models
      : entry.selectedModel
        ? [{ id: entry.selectedModel, label: entry.selectedModel.replace(/^models\//, ""), providerId: spec.id }]
        : [];
    if (!models.length) continue;
    groups.push({
      providerId: spec.id,
      label: spec.label,
      shortLabel: spec.shortLabel,
      region: entry.region || "us",
      models,
      verified: Boolean(entry.verified),
      latencyMs: entry.latencyMs || null,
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
      if (g.latencyMs && g.latencyMs < 1200) score += 6;
      scored.push({ providerId: g.providerId, modelId: m.id, label: g.shortLabel, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

export function getActiveSelection(vault, taskHint = "") {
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
    const modelId = vault.activeModelId || entry.selectedModel || entry.models?.[0]?.id || "";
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
  // Fallback to first ready configured provider if active was cleared.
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
