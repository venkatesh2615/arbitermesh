import { saveTabByokSetup, upsertByokProfile, deleteByokProfile, loadByokStore } from "./runtime/byok.js";

/**
 * Complete 7-provider catalog aligned with untouched runtime/ui.js & runtime/llm.js,
 * adding stateless Azure OpenAI / Foundry routing (/api/llm-relay) and Custom/Ollama.
 */
export const PROVIDERS = Object.freeze([
  {
    id: "otari",
    label: "Mozilla Otari",
    shortLabel: "Otari",
    badge: "Default",
    transport: "direct",
    transportNote: "Direct browser-to-provider · key never touches our server",
    keyUrl: "https://otari.ai/settings/keys",
    keyPlaceholder: "Paste otk_... (US) or otk_v1_eu_... (EU)",
    keyRequired: true,
    router: "https://api.otari.ai/api/v1",
    euRouter: "https://eu.api.otari.ai/api/v1",
    model: "alibaba/qwen3.8-flash",
    models: ["alibaba/qwen3.8-flash", "openai/gpt-4o-mini", "anthropic/claude-3.5-sonnet"],
    prefixes: ["otk_v1_eu_", "otk_"],
  },
  {
    id: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    badge: "Direct",
    transport: "direct",
    transportNote: "Direct browser-to-provider via api.openai.com",
    keyUrl: "https://platform.openai.com/api-keys",
    keyPlaceholder: "Paste sk-proj-... or sk-svcacct-...",
    keyRequired: true,
    router: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    models: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o", "gpt-5.5"],
    prefixes: ["sk-proj-", "sk-svcacct-"],
  },
  {
    id: "claude",
    label: "Anthropic Claude",
    shortLabel: "Claude",
    badge: "Direct",
    transport: "direct",
    transportNote: "Direct browser access enabled natively by runtime/",
    keyUrl: "https://console.anthropic.com/settings/keys",
    keyPlaceholder: "Paste sk-ant-api03-...",
    keyRequired: true,
    router: "https://api.anthropic.com/v1",
    model: "claude-sonnet-4-6",
    models: ["claude-sonnet-4-6", "claude-3-7-sonnet-latest", "claude-3-5-haiku-latest"],
    prefixes: ["sk-ant-"],
  },
  {
    id: "gemini",
    label: "Google Gemini",
    shortLabel: "Gemini",
    badge: "Direct",
    transport: "direct",
    transportNote: "Supports AIza and AQ. keys natively via Google AI Studio",
    keyUrl: "https://aistudio.google.com/apikey",
    keyPlaceholder: "Paste AIza... or AQ....",
    keyRequired: true,
    router: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "models/gemini-2.5-flash",
    models: ["models/gemini-2.5-flash", "models/gemini-2.5-pro", "models/gemini-3.8-flash"],
    prefixes: ["AIza", "AQ."],
  },
  {
    id: "azure",
    label: "Azure OpenAI",
    shortLabel: "Azure",
    badge: "Edge Relay",
    transport: "relay",
    transportNote: "Routed via stateless /api/llm-relay (translates api-key & CORS; zero storage)",
    keyUrl: "https://portal.azure.com/",
    keyPlaceholder: "Paste your Azure OpenAI / Foundry API key",
    keyRequired: true,
    router: "",
    model: "gpt-4o",
    models: ["gpt-4o", "gpt-4.1-mini", "gpt-4.1", "o4-mini"],
    prefixes: [],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    badge: "Direct",
    transport: "direct",
    transportNote: "Direct browser-to-provider via openrouter.ai",
    keyUrl: "https://openrouter.ai/settings/keys",
    keyPlaceholder: "Paste sk-or-v1-...",
    keyRequired: true,
    router: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
    models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash", "anthropic/claude-sonnet-4"],
    prefixes: ["sk-or-"],
  },
  {
    id: "custom",
    label: "Custom / Ollama",
    shortLabel: "Custom",
    badge: "Local / BYO",
    transport: "direct",
    transportNote: "Any CORS-enabled OpenAI-compatible server (Ollama, vLLM, LiteLLM)",
    keyUrl: "https://ollama.com/download",
    keyPlaceholder: "Optional API key (leave blank for local Ollama)",
    keyRequired: false,
    router: "http://localhost:11434/v1",
    model: "qwen2.5:14b",
    models: ["qwen2.5:14b", "llama3.1:8b", "mistral:7b"],
    prefixes: [],
  },
]);

/**
 * Infer provider profile from pasted API key prefix.
 *
 * :param apiKey: Raw pasted key string.
 * :return: `{ providerId, router, model, region }` or null if unrecognized.
 */
export function detectProviderFromKey(apiKey) {
  const key = String(apiKey || "").trim();
  if (!key) return null;
  if (key.startsWith("otk_v1_eu_")) {
    const otari = PROVIDERS.find((p) => p.id === "otari");
    return { providerId: "otari", router: otari.euRouter, model: otari.model, region: "eu" };
  }
  let best = null;
  let bestLen = 0;
  for (const p of PROVIDERS) {
    for (const prefix of p.prefixes) {
      if (key.startsWith(prefix) && prefix.length > bestLen) {
        best = { providerId: p.id, router: p.router, model: p.model, region: "us" };
        bestLen = prefix.length;
      }
    }
  }
  return best;
}

/**
 * Build the same-origin /api/llm-relay base URL for an Azure OpenAI endpoint.
 */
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
 * Run a lightweight preflight connectivity & latency check against the target endpoint.
 */
export async function verifyProviderSetup({ router, model, apiKey }) {
  const base = router.startsWith("/") && typeof location !== "undefined"
    ? `${location.origin}${router}`
    : router.replace(/\/$/, "");
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (base.includes("api.anthropic.com")) {
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }

  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const resp = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply ok" }],
        max_tokens: 4,
        stream: false,
      }),
    });
    const latencyMs = Math.round(performance.now() - started);
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return {
        ok: false,
        status: resp.status,
        latencyMs,
        message: `HTTP ${resp.status} (${latencyMs}ms): ${txt.slice(0, 120) || "Rejected by provider. Check key, model, or deployment."}`,
      };
    }
    return {
      ok: true,
      status: resp.status,
      latencyMs,
      message: `Connected · HTTP ${resp.status} · ${latencyMs}ms`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    return {
      ok: false,
      status: 0,
      latencyMs,
      message: err.name === "AbortError"
        ? `Timed out after ${latencyMs}ms. Check endpoint reachability or CORS.`
        : `Connection failed: ${err.message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Mount the flagship clickable Provider & Model Settings Modal (`<dialog id="provider-modal">`).
 */
export function mountProviderModal({ getEngine, onSynced, onNotify }) {
  if (typeof document === "undefined") return { open: () => {}, updateTrigger: () => {} };

  const modal = document.querySelector("#provider-modal");
  const triggerPill = document.querySelector("#header-provider-btn");
  const chatTriggerBtn = document.querySelector("#chat-provider-btn");
  const mobileTriggerBtn = document.querySelector("#mobile-tab-settings");
  const closeBtn = document.querySelector("#pm-close-btn");
  const cancelBtn = document.querySelector("#pm-cancel-btn");
  const providerList = document.querySelector("#pm-provider-list");

  const titleEl = document.querySelector("#pm-detail-title");
  const badgeEl = document.querySelector("#pm-detail-badge");
  const noteEl = document.querySelector("#pm-detail-note");
  const keyLinkEl = document.querySelector("#pm-get-key-link");

  const otariRegionWrap = document.querySelector("#pm-otari-region-wrap");
  const otariUsBtn = document.querySelector("#pm-otari-us");
  const otariEuBtn = document.querySelector("#pm-otari-eu");

  const azureWrap = document.querySelector("#pm-azure-fields");
  const azureEndpoint = document.querySelector("#pm-azure-endpoint");
  const azureDeployment = document.querySelector("#pm-azure-deployment");
  const azureVersion = document.querySelector("#pm-azure-version");

  const customUrlWrap = document.querySelector("#pm-custom-url-wrap");
  const customUrlInput = document.querySelector("#pm-custom-url");

  const keyInput = document.querySelector("#pm-api-key");
  const toggleKeyBtn = document.querySelector("#pm-toggle-key");
  const modelSelect = document.querySelector("#pm-model-select");
  const modelInput = document.querySelector("#pm-model-input");
  const statusEl = document.querySelector("#pm-status-banner");
  const testBtn = document.querySelector("#pm-test-btn");
  const clearBtn = document.querySelector("#pm-clear-btn");
  const saveBtn = document.querySelector("#pm-save-btn");

  if (!modal || !providerList) {
    return { open: () => {}, updateTrigger: () => {} };
  }

  let activeId = "otari";
  let otariRegion = "us";
  let prevFocus = null;

  const setBanner = (kind, text) => {
    if (!statusEl) return;
    statusEl.className = `pm-banner pm-banner-${kind}`;
    statusEl.textContent = text;
    statusEl.hidden = !text;
  };

  const currentProvider = () => PROVIDERS.find((p) => p.id === activeId) || PROVIDERS[0];

  const resolveCurrentConfig = () => {
    const p = currentProvider();
    const model = (modelInput?.value || modelSelect?.value || p.model).trim() || p.model;
    const apiKey = (keyInput?.value || "").trim();
    if (p.id === "otari") {
      return { p, model, apiKey, router: otariRegion === "eu" ? p.euRouter : p.router };
    }
    if (p.id === "azure") {
      const router = buildAzureRelayRouter({
        endpoint: azureEndpoint?.value,
        deployment: azureDeployment?.value || model,
        apiVersion: azureVersion?.value || "2024-10-21",
      });
      return { p, model: (azureDeployment?.value || model).trim(), apiKey, router };
    }
    if (p.id === "custom") {
      const router = (customUrlInput?.value || p.router).trim().replace(/\/$/, "");
      if (!/^https?:\/\//i.test(router)) {
        throw new Error("Custom Base URL must start with http:// or https://");
      }
      return { p, model, apiKey, router };
    }
    return { p, model, apiKey, router: p.router };
  };

  const renderDetail = (preserveKey = true) => {
    const p = currentProvider();
    for (const el of providerList.children) {
      const isSelected = el.getAttribute("data-provider-id") === p.id;
      el.classList.toggle("active", isSelected);
      el.setAttribute("aria-pressed", String(isSelected));
    }
    if (titleEl) titleEl.textContent = p.label;
    if (badgeEl) {
      badgeEl.textContent = p.badge;
      badgeEl.className = `badge ${p.transport === "relay" ? "badge-cyan" : "badge-emerald"}`;
    }
    if (noteEl) noteEl.textContent = p.transportNote;
    if (keyLinkEl) {
      keyLinkEl.href = p.keyUrl;
      keyLinkEl.textContent = p.id === "custom" ? "Ollama docs ↗" : `Get ${p.shortLabel} key ↗`;
    }
    if (keyInput) {
      keyInput.placeholder = p.keyPlaceholder;
      if (!preserveKey) keyInput.value = "";
    }
    if (otariRegionWrap) otariRegionWrap.hidden = p.id !== "otari";
    if (otariUsBtn && otariEuBtn) {
      otariUsBtn.classList.toggle("active", otariRegion === "us");
      otariEuBtn.classList.toggle("active", otariRegion === "eu");
    }
    if (azureWrap) azureWrap.hidden = p.id !== "azure";
    if (customUrlWrap) customUrlWrap.hidden = p.id !== "custom";

    if (modelSelect) {
      modelSelect.innerHTML = "";
      for (const m of p.models) {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m;
        modelSelect.appendChild(opt);
      }
      const optCustom = document.createElement("option");
      optCustom.value = "__custom__";
      optCustom.textContent = "Custom model ID…";
      modelSelect.appendChild(optCustom);
      modelSelect.value = p.model;
    }
    if (modelInput) modelInput.value = p.model;
  };

  providerList.innerHTML = "";
  for (const p of PROVIDERS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pm-provider-item";
    btn.setAttribute("data-provider-id", p.id);
    btn.innerHTML = `
      <span class="pm-item-name">${p.label}</span>
      <span class="pm-item-badge">${p.badge}</span>
    `;
    btn.addEventListener("click", () => {
      activeId = p.id;
      setBanner("info", "");
      renderDetail(true);
    });
    providerList.appendChild(btn);
  }

  otariUsBtn?.addEventListener("click", () => {
    otariRegion = "us";
    renderDetail(true);
  });
  otariEuBtn?.addEventListener("click", () => {
    otariRegion = "eu";
    renderDetail(true);
  });

  modelSelect?.addEventListener("change", () => {
    if (modelSelect.value !== "__custom__" && modelInput) {
      modelInput.value = modelSelect.value;
    } else if (modelInput) {
      modelInput.focus();
    }
  });

  azureDeployment?.addEventListener("input", () => {
    if (activeId === "azure" && modelInput && azureDeployment.value.trim()) {
      modelInput.value = azureDeployment.value.trim();
    }
  });

  keyInput?.addEventListener("input", () => {
    const detected = detectProviderFromKey(keyInput.value);
    if (detected && (detected.providerId !== activeId || (detected.providerId === "otari" && detected.region !== otariRegion))) {
      activeId = detected.providerId;
      if (detected.providerId === "otari") otariRegion = detected.region;
      renderDetail(true);
      if (modelInput) modelInput.value = detected.model;
      setBanner("info", `Auto-detected ${currentProvider().label} from key prefix.`);
    }
  });

  toggleKeyBtn?.addEventListener("click", () => {
    if (!keyInput) return;
    const isPwd = keyInput.type === "password";
    keyInput.type = isPwd ? "text" : "password";
    toggleKeyBtn.textContent = isPwd ? "Hide" : "Show";
    toggleKeyBtn.setAttribute("aria-pressed", String(isPwd));
  });

  const updateTrigger = () => {
    const engine = getEngine?.();
    const hasKey = Boolean(engine?.byokKey && engine.byokKey !== "demo");
    const activeRouter = engine?.routerOverride || "https://api.otari.ai/api/v1";
    const activeModel = engine?.modelOverride || "qwen3.8-flash";
    let label = "Otari";
    if (activeRouter.includes("anthropic")) label = "Claude";
    else if (activeRouter.includes("googleapis")) label = "Gemini";
    else if (activeRouter.includes("openai.com")) label = "OpenAI";
    else if (activeRouter.includes("openrouter")) label = "OpenRouter";
    else if (activeRouter.includes("llm-relay/azure")) label = "Azure";
    else if (!activeRouter.includes("otari.ai")) label = "Custom";
    const shortModel = activeModel.replace(/^models\//, "").replace(/^alibaba\//, "");

    for (const el of [triggerPill, chatTriggerBtn]) {
      if (!el) continue;
      const dot = el.querySelector(".status-dot");
      const txt = el.querySelector(".pill-label");
      if (dot) dot.className = `status-dot ${hasKey ? "online" : "standby"}`;
      if (txt) txt.textContent = `${label} · ${shortModel}`;
    }
  };

  const openModal = () => {
    prevFocus = document.activeElement;
    setBanner("info", "");
    renderDetail(true);
    if (typeof modal.showModal === "function") modal.showModal();
    else modal.setAttribute("open", "");
    keyInput?.focus();
  };

  const closeModal = () => {
    if (typeof modal.close === "function" && modal.open) modal.close();
    else modal.removeAttribute("open");
    if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
  };

  triggerPill?.addEventListener("click", openModal);
  chatTriggerBtn?.addEventListener("click", openModal);
  mobileTriggerBtn?.addEventListener("click", openModal);
  closeBtn?.addEventListener("click", closeModal);
  cancelBtn?.addEventListener("click", closeModal);
  modal.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeModal();
  });

  testBtn?.addEventListener("click", async () => {
    let cfg;
    try {
      cfg = resolveCurrentConfig();
    } catch (err) {
      setBanner("error", err.message);
      return;
    }
    if (cfg.p.keyRequired && !cfg.apiKey) {
      setBanner("error", `Enter your ${cfg.p.label} API key first.`);
      return;
    }
    testBtn.disabled = true;
    setBanner("info", `Testing connection to ${cfg.p.label}…`);
    const res = await verifyProviderSetup({ router: cfg.router, model: cfg.model, apiKey: cfg.apiKey });
    testBtn.disabled = false;
    setBanner(res.ok ? "ok" : "error", res.message);
  });

  clearBtn?.addEventListener("click", () => {
    const store = loadByokStore();
    if (store.selectedId) deleteByokProfile(store.selectedId);
    saveTabByokSetup(null);
    if (keyInput) keyInput.value = "";
    const engine = getEngine?.();
    if (engine) {
      engine.byokKey = "";
      engine.routerOverride = "";
      engine.modelOverride = "";
    }
    updateTrigger();
    setBanner("info", "Cleared saved API key from this browser.");
    onNotify?.("Saved provider key cleared.");
  });

  saveBtn?.addEventListener("click", async () => {
    let cfg;
    try {
      cfg = resolveCurrentConfig();
    } catch (err) {
      setBanner("error", err.message);
      return;
    }
    if (cfg.p.keyRequired && !cfg.apiKey) {
      setBanner("error", `Paste your ${cfg.p.label} API key before saving.`);
      return;
    }
    const resolvedRouter = cfg.router.startsWith("/") ? `${location.origin}${cfg.router}` : cfg.router;
    upsertByokProfile({
      name: cfg.p.label,
      router: resolvedRouter,
      model: cfg.model,
      key: cfg.apiKey,
    });
    saveTabByokSetup({ key: cfg.apiKey, router: resolvedRouter, model: cfg.model });

    const engine = getEngine?.();
    if (engine) {
      engine.byokKey = cfg.apiKey;
      engine.routerOverride = resolvedRouter;
      engine.modelOverride = cfg.model;
    }

    // Keep native runtime settings badge visually synced without modifying runtime/.
    const inUseEl = document.querySelector("#ns-in-use");
    if (inUseEl) {
      inUseEl.textContent = `Active: ${cfg.p.label} · ${cfg.model} (${resolvedRouter})`;
    }
    const nativeBadge = document.querySelector(".ns-llmbadge");
    if (nativeBadge) {
      nativeBadge.textContent = `${cfg.p.shortLabel} active`;
      nativeBadge.className = "ns-llmbadge real";
    }

    updateTrigger();
    onSynced?.({ providerId: cfg.p.id, label: cfg.p.label, router: resolvedRouter, model: cfg.model });
    onNotify?.(`Activated ${cfg.p.label} (${cfg.model})`);
    closeModal();
  });

  renderDetail(true);
  updateTrigger();
  return { open: openModal, close: closeModal, updateTrigger };
}
