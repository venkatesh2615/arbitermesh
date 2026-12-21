import { saveTabByokSetup, upsertByokProfile } from "./runtime/byok.js";

/**
 * Provider profiles aligned with untouched runtime/ui.js + runtime/llm.js,
 * extended with stateless Azure OpenAI / Foundry routing via /api/llm-relay.
 */
export const PROVIDERS = Object.freeze([
  {
    id: "otari",
    label: "Otari (Default)",
    router: "https://api.otari.ai/api/v1",
    euRouter: "https://eu.api.otari.ai/api/v1",
    model: "alibaba/qwen3.8-flash",
    prefixes: ["otk_v1_eu_", "otk_"],
  },
  {
    id: "openai",
    label: "OpenAI",
    router: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    prefixes: ["sk-proj-", "sk-svcacct-"],
  },
  {
    id: "claude",
    label: "Claude",
    router: "https://api.anthropic.com/v1",
    model: "claude-sonnet-4-6",
    prefixes: ["sk-ant-"],
  },
  {
    id: "gemini",
    label: "Gemini",
    router: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "models/gemini-2.5-flash",
    prefixes: ["AIza", "AQ."],
  },
  {
    id: "azure",
    label: "Azure OpenAI",
    router: "",
    model: "gpt-4o",
    prefixes: [],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    router: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
    prefixes: ["sk-or-"],
  },
]);

/**
 * Infer provider profile from pasted API key prefix.
 *
 * :param apiKey: Raw pasted key string.
 * :return: `{ providerId, router, model }` or null if unrecognized.
 */
export function detectProviderFromKey(apiKey) {
  const key = String(apiKey || "").trim();
  if (!key) return null;
  if (key.startsWith("otk_v1_eu_")) {
    const otari = PROVIDERS.find((p) => p.id === "otari");
    return { providerId: "otari", router: otari.euRouter, model: otari.model };
  }
  let best = null;
  let bestLen = 0;
  for (const p of PROVIDERS) {
    for (const prefix of p.prefixes) {
      if (key.startsWith(prefix) && prefix.length > bestLen) {
        best = { providerId: p.id, router: p.router, model: p.model };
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
 * Run a lightweight 1-second preflight ping before closing the provider dock.
 */
export async function verifyProviderSetup({ router, model, apiKey }) {
  const base = router.startsWith("/") && typeof location !== "undefined"
    ? `${location.origin}${router}`
    : router.replace(/\/$/, "");
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (base.includes("api.anthropic.com")) {
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with ok." }],
        max_tokens: 4,
        stream: false,
      }),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, message: `Fix Needed (HTTP ${resp.status}): ${txt.slice(0, 120) || "Key or deployment rejected."}` };
    }
    return { ok: true, message: `Ready (${model})` };
  } catch (err) {
    return { ok: false, message: `Fix Needed: ${err.name === "AbortError" ? "Request timed out" : err.message}` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Mount the Paste-First Provider Sync Dock and bind it to the running Neuro SAN Engine.
 */
export function mountProviderDock({ getEngine, onSynced }) {
  if (typeof document === "undefined") return;
  const pillRow = document.querySelector("#provider-pills");
  const keyInput = document.querySelector("#pm-api-key");
  const azureFields = document.querySelector("#pm-azure-fields");
  const azureEndpoint = document.querySelector("#pm-azure-endpoint");
  const azureDeployment = document.querySelector("#pm-azure-deployment");
  const azureVersion = document.querySelector("#pm-azure-version");
  const verifyBtn = document.querySelector("#pm-verify-btn");
  const statusEl = document.querySelector("#pm-status");
  if (!pillRow || !keyInput || !verifyBtn) return;

  let activeId = "otari";
  let activeRouter = PROVIDERS[0].router;
  let activeModel = PROVIDERS[0].model;

  const setActiveProvider = (id, overrideRouter = null) => {
    const spec = PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
    activeId = spec.id;
    activeRouter = overrideRouter || spec.router;
    activeModel = spec.model;
    for (const btn of pillRow.children) {
      btn.classList.toggle("active", btn.getAttribute("data-provider-id") === activeId);
    }
    if (azureFields) azureFields.hidden = activeId !== "azure";
  };

  pillRow.innerHTML = "";
  for (const p of PROVIDERS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `provider-pill${p.id === activeId ? " active" : ""}`;
    btn.textContent = p.label;
    btn.setAttribute("data-provider-id", p.id);
    btn.addEventListener("click", () => setActiveProvider(p.id));
    pillRow.appendChild(btn);
  }

  keyInput.addEventListener("input", () => {
    const detected = detectProviderFromKey(keyInput.value);
    if (detected) {
      setActiveProvider(detected.providerId, detected.router);
      if (statusEl) {
        statusEl.textContent = `Detected ${PROVIDERS.find((p) => p.id === detected.providerId)?.label}`;
        statusEl.className = "pill pill-bridge";
      }
    }
  });

  verifyBtn.addEventListener("click", async () => {
    const apiKey = keyInput.value.trim();
    if (!apiKey) {
      if (statusEl) {
        statusEl.textContent = "Paste an API key first";
        statusEl.className = "pill pill-danger";
      }
      return;
    }

    let router = activeRouter;
    let model = activeModel;
    if (activeId === "azure") {
      try {
        router = buildAzureRelayRouter({
          endpoint: azureEndpoint?.value,
          deployment: azureDeployment?.value,
          apiVersion: azureVersion?.value || "2024-10-21",
        });
        model = azureDeployment?.value.trim() || "gpt-4o";
      } catch (err) {
        if (statusEl) {
          statusEl.textContent = err.message;
          statusEl.className = "pill pill-danger";
        }
        return;
      }
    }

    verifyBtn.disabled = true;
    if (statusEl) {
      statusEl.textContent = "Verifying…";
      statusEl.className = "pill pill-write";
    }

    const check = await verifyProviderSetup({ router, model, apiKey });
    verifyBtn.disabled = false;

    if (!check.ok) {
      if (statusEl) {
        statusEl.textContent = check.message;
        statusEl.className = "pill pill-danger";
      }
      return;
    }

    const resolvedRouter = router.startsWith("/") ? `${location.origin}${router}` : router;
    upsertByokProfile({ name: PROVIDERS.find((p) => p.id === activeId)?.label || activeId, router: resolvedRouter, model, key: apiKey });
    saveTabByokSetup({ key: apiKey, router: resolvedRouter, model });

    const engine = getEngine?.();
    if (engine) {
      engine.byokKey = apiKey;
      engine.routerOverride = resolvedRouter;
      engine.modelOverride = model;
    }
    if (statusEl) {
      statusEl.textContent = `✓ ${check.message}`;
      statusEl.className = "pill pill-read";
    }
    onSynced?.({ providerId: activeId, router: resolvedRouter, model });
  });
}
