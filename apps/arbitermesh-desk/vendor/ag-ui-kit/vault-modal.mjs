/**
 * Shared Multi-Key Provider Vault Modal (`<dialog id="provider-vault-dialog">`).
 *
 * Lets users save API keys for ALL providers at once (Google Gemini, Mozilla Otari
 * US/EU, OpenRouter, Anthropic Claude, OpenAI, Azure OpenAI / Foundry, Custom/Ollama),
 * dynamically fetch live `/models` per key, verify chat completion latency, and
 * feed the unified VS Code Copilot-style composer model picker.
 */

import {
  PROVIDER_CATALOG,
  detectProviderFromKey,
  fetchProviderModels,
  getActiveSelection,
  listReadyOptions,
  loadProviderVault,
  pingChatCompletion,
  resolveEntryRouter,
  saveProviderVault,
} from "./provider-vault.mjs";

export function mountVaultModal({
  getEngine,
  onRuntimeSync,
  onVaultChange,
  onNotify,
  relayOrigin = "",
} = {}) {
  if (typeof document === "undefined") {
    return {
      open: () => {},
      close: () => {},
      getVault: () => loadProviderVault(),
      syncSelection: () => null,
    };
  }

  let dialog = document.querySelector("#provider-vault-dialog");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "provider-vault-dialog";
    dialog.className = "vault-dialog";
    dialog.setAttribute("aria-labelledby", "vd-title");
    dialog.innerHTML = `
      <div class="vd-shell">
        <aside class="vd-sidebar" aria-label="Configured AI providers">
          <div class="vd-side-title">API Key Vault</div>
          <div id="vd-provider-list" style="display:flex;flex-direction:inherit;gap:4px;"></div>
        </aside>
        <div class="vd-main">
          <div class="vd-head">
            <div>
              <h2><span id="vd-title">Google Gemini</span> <span id="vd-badge" class="badge badge-cyan">Direct</span></h2>
              <p id="vd-note" class="small muted" style="margin:3px 0 0;"></p>
            </div>
            <button type="button" id="vd-close-btn" class="icon-btn" aria-label="Close API Key Vault">✕</button>
          </div>
          <div class="vd-body">
            <div id="vd-otari-region" class="field" hidden>
              <label>Otari Account Region</label>
              <div class="segmented" role="group" aria-label="Otari region">
                <button type="button" id="vd-otari-us" class="seg-btn active">US (api.otari.ai)</button>
                <button type="button" id="vd-otari-eu" class="seg-btn">EU (eu.api.otari.ai)</button>
              </div>
            </div>

            <div id="vd-azure-box" class="surface-inset" hidden>
              <div class="field">
                <label for="vd-azure-endpoint">Azure Resource / Foundry Endpoint</label>
                <input id="vd-azure-endpoint" type="text" placeholder="https://my-resource.openai.azure.com" />
              </div>
              <div class="field-2col">
                <div class="field">
                  <label for="vd-azure-deployment">Deployment Name(s) (comma-separated)</label>
                  <input id="vd-azure-deployment" type="text" placeholder="gpt-4o, gpt-4.1-mini" />
                </div>
                <div class="field">
                  <label for="vd-azure-version">API Version</label>
                  <input id="vd-azure-version" type="text" value="2024-10-21" placeholder="2024-10-21" />
                </div>
              </div>
            </div>

            <div id="vd-custom-box" class="field" hidden>
              <label for="vd-custom-url">OpenAI-Compatible Base URL</label>
              <input id="vd-custom-url" type="text" placeholder="http://localhost:11434/v1" />
            </div>

            <div class="field">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <label for="vd-api-key">API Key (auto-detects provider on paste · stored locally only)</label>
                <a id="vd-key-link" href="#" target="_blank" rel="noopener noreferrer" class="small" style="color:var(--brand-accent);font-weight:600;text-decoration:none;">Get key ↗</a>
              </div>
              <div style="display:flex;gap:8px;">
                <input id="vd-api-key" type="password" autocomplete="off" placeholder="Paste API key…" style="flex:1 1 auto;" />
                <button type="button" id="vd-show-key" class="btn btn-secondary btn-sm" aria-pressed="false" style="height:36px;">Show</button>
              </div>
            </div>

            <div class="field-2col">
              <div class="field">
                <label for="vd-model-select">Live Fetched Models <span id="vd-model-count" class="mono muted"></span></label>
                <select id="vd-model-select"></select>
              </div>
              <div class="field">
                <label for="vd-model-custom">Selected / Custom Model ID</label>
                <input id="vd-model-custom" type="text" placeholder="Click Fetch Models or enter ID…" />
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <label class="inline-check">
                <input id="vd-show-all-models" type="checkbox" />
                Include non-chat models
              </label>
              <span id="vd-ready-summary" class="small muted mono">0 provider keys ready</span>
            </div>

            <div id="vd-status" class="vd-banner vd-banner-info" hidden role="status" aria-live="polite"></div>
          </div>
          <div class="vd-footer">
            <button type="button" id="vd-remove-btn" class="btn btn-ghost btn-sm">Remove Key</button>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" id="vd-fetch-btn" class="btn btn-secondary">Verify &amp; Fetch Models</button>
              <button type="button" id="vd-use-btn" class="btn btn-primary">Save &amp; Set Active</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(dialog);
  }

  let vault = loadProviderVault();
  let selectedId = vault.activeProviderId || "gemini";
  let prevFocus = null;

  const listEl = dialog.querySelector("#vd-provider-list");
  const titleEl = dialog.querySelector("#vd-title");
  const badgeEl = dialog.querySelector("#vd-badge");
  const noteEl = dialog.querySelector("#vd-note");
  const keyLinkEl = dialog.querySelector("#vd-key-link");
  const otariBox = dialog.querySelector("#vd-otari-region");
  const otariUs = dialog.querySelector("#vd-otari-us");
  const otariEu = dialog.querySelector("#vd-otari-eu");
  const azureBox = dialog.querySelector("#vd-azure-box");
  const azureEndpoint = dialog.querySelector("#vd-azure-endpoint");
  const azureDeployment = dialog.querySelector("#vd-azure-deployment");
  const azureVersion = dialog.querySelector("#vd-azure-version");
  const customBox = dialog.querySelector("#vd-custom-box");
  const customUrl = dialog.querySelector("#vd-custom-url");
  const keyInput = dialog.querySelector("#vd-api-key");
  const showKeyBtn = dialog.querySelector("#vd-show-key");
  const modelSelect = dialog.querySelector("#vd-model-select");
  const modelCount = dialog.querySelector("#vd-model-count");
  const modelCustom = dialog.querySelector("#vd-model-custom");
  const showAllCb = dialog.querySelector("#vd-show-all-models");
  const readySummary = dialog.querySelector("#vd-ready-summary");
  const statusEl = dialog.querySelector("#vd-status");
  const fetchBtn = dialog.querySelector("#vd-fetch-btn");
  const removeBtn = dialog.querySelector("#vd-remove-btn");
  const useBtn = dialog.querySelector("#vd-use-btn");
  const closeBtn = dialog.querySelector("#vd-close-btn");

  const setBanner = (kind, msg) => {
    if (!statusEl) return;
    statusEl.className = `vd-banner vd-banner-${kind}`;
    statusEl.textContent = msg;
    statusEl.hidden = !msg;
  };

  const specOf = (id = selectedId) => PROVIDER_CATALOG.find((p) => p.id === id) || PROVIDER_CATALOG[0];

  const draftEntry = (id = selectedId) => {
    vault.entries[id] = vault.entries[id] || {
      apiKey: "",
      region: "us",
      customBaseUrl: id === "custom" ? "http://localhost:11434/v1" : "",
      azureEndpoint: "",
      azureDeployment: "",
      azureApiVersion: "2024-10-21",
      models: [],
      selectedModel: "",
      verified: false,
      latencyMs: null,
    };
    return vault.entries[id];
  };

  const renderSidebar = () => {
    const ready = listReadyOptions(vault);
    if (readySummary) {
      const totalModels = ready.reduce((sum, g) => sum + g.models.length, 0);
      readySummary.textContent = `${ready.length} key(s) ready · ${totalModels} live model(s)`;
    }
    listEl.innerHTML = "";
    for (const p of PROVIDER_CATALOG) {
      const entry = vault.entries[p.id];
      const isReady = Boolean(entry && (!p.keyRequired || entry.apiKey) && (entry.models?.length || entry.selectedModel));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `vd-prov-btn${p.id === selectedId ? " active" : ""}`;
      btn.innerHTML = `
        <span>${p.label}</span>
        <span class="vd-prov-status${isReady ? " ready" : ""}" title="${isReady ? "Configured & ready" : "Not configured"}"></span>
      `;
      btn.addEventListener("click", () => {
        saveFormFieldsIntoVault();
        selectedId = p.id;
        setBanner("info", "");
        renderDetail();
      });
      listEl.appendChild(btn);
    }
  };

  const saveFormFieldsIntoVault = () => {
    const entry = draftEntry(selectedId);
    entry.apiKey = (keyInput.value || "").trim();
    if (selectedId === "azure") {
      entry.azureEndpoint = (azureEndpoint.value || "").trim();
      entry.azureDeployment = (azureDeployment.value || "").trim();
      entry.azureApiVersion = (azureVersion.value || "2024-10-21").trim();
    }
    if (selectedId === "custom") {
      entry.customBaseUrl = (customUrl.value || "http://localhost:11434/v1").trim();
    }
    if (modelCustom.value.trim()) {
      entry.selectedModel = modelCustom.value.trim();
    }
    saveProviderVault(vault);
  };

  const renderDetail = () => {
    const p = specOf();
    const entry = draftEntry();
    renderSidebar();

    titleEl.textContent = p.label;
    badgeEl.textContent = p.badge;
    badgeEl.className = `badge ${p.transport === "relay" ? "badge-amber" : "badge-cyan"}`;
    noteEl.textContent = p.note;
    keyLinkEl.href = p.keyUrl;
    keyLinkEl.textContent = p.id === "custom" ? "Docs ↗" : `Get ${p.shortLabel} key ↗`;

    otariBox.hidden = p.id !== "otari";
    otariUs.classList.toggle("active", (entry.region || "us") === "us");
    otariEu.classList.toggle("active", entry.region === "eu");

    azureBox.hidden = p.id !== "azure";
    azureEndpoint.value = entry.azureEndpoint || "";
    azureDeployment.value = entry.azureDeployment || "";
    azureVersion.value = entry.azureApiVersion || "2024-10-21";

    customBox.hidden = p.id !== "custom";
    customUrl.value = entry.customBaseUrl || "http://localhost:11434/v1";

    keyInput.value = entry.apiKey || "";
    keyInput.placeholder = p.keyPlaceholder;

    const list = Array.isArray(entry.models) ? entry.models : [];
    modelSelect.innerHTML = "";
    if (!list.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No models fetched yet — click Verify & Fetch";
      modelSelect.appendChild(opt);
    } else {
      for (const m of list) {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.label;
        modelSelect.appendChild(opt);
      }
      modelSelect.value = entry.selectedModel && list.some((m) => m.id === entry.selectedModel)
        ? entry.selectedModel
        : list[0].id;
    }
    modelCount.textContent = list.length ? `(${list.length})` : "";
    modelCustom.value = entry.selectedModel || list[0]?.id || "";
  };

  const applySelectionToEngine = (selection) => {
    if (!selection) {
      onVaultChange?.({ vault, active: null });
      return null;
    }
    const resolvedRouter = selection.router.startsWith("/")
      ? `${location.origin}${selection.router}`
      : selection.router;
    const engine = getEngine?.();
    if (engine) {
      engine.byokKey = selection.apiKey;
      engine.routerOverride = resolvedRouter;
      engine.modelOverride = selection.modelId;
    }
    onRuntimeSync?.({
      key: selection.apiKey,
      router: resolvedRouter,
      model: selection.modelId,
      label: selection.providerLabel,
    });
    onVaultChange?.({ vault, active: { ...selection, router: resolvedRouter } });
    return selection;
  };

  const runVerifyAndFetch = async () => {
    saveFormFieldsIntoVault();
    const p = specOf();
    const entry = draftEntry();
    if (p.keyRequired && !entry.apiKey) {
      setBanner("error", `Paste your ${p.label} API key first.`);
      return;
    }
    fetchBtn.disabled = true;
    setBanner("info", `Fetching live models from ${p.label}…`);

    const discovered = await fetchProviderModels({
      providerId: p.id,
      apiKey: entry.apiKey,
      region: entry.region || "us",
      customBaseUrl: entry.customBaseUrl,
      azureConfig: { endpoint: entry.azureEndpoint, deployment: entry.azureDeployment, apiVersion: entry.azureApiVersion },
      relayOrigin: relayOrigin || (typeof location !== "undefined" ? location.origin : ""),
      includeNonChat: Boolean(showAllCb.checked),
    });

    if (!discovered.ok) {
      fetchBtn.disabled = false;
      setBanner("error", `Model listing failed — ${discovered.error} (You can still enter a model ID manually.)`);
      renderSidebar();
      return;
    }

    entry.models = discovered.models;
    const chosen = entry.selectedModel && discovered.models.some((m) => m.id === entry.selectedModel)
      ? entry.selectedModel
      : discovered.models[0].id;
    entry.selectedModel = chosen;

    // Verify top ranked model; if provider returns 404 (deprecated model), probe up to 2 next candidates.
    let pingMsg = "";
    try {
      const candidates = [chosen, ...discovered.models.map((m) => m.id).filter((id) => id !== chosen)].slice(0, 3);
      let working = null;
      let lastErr = null;
      for (const candidate of candidates) {
        const router = resolveEntryRouter(p.id, { ...entry, selectedModel: candidate });
        const ping = await pingChatCompletion({ router, model: candidate, apiKey: entry.apiKey });
        if (ping.ok) {
          working = { candidate, ping };
          break;
        }
        lastErr = ping;
        if (ping.status !== 404 && ping.status !== 429) break;
      }
      if (working) {
        entry.selectedModel = working.candidate;
        entry.verified = true;
        entry.latencyMs = working.ping.latencyMs;
        pingMsg = ` · ${working.ping.message}`;
      } else {
        entry.verified = false;
        entry.latencyMs = lastErr?.latencyMs || null;
        pingMsg = lastErr ? ` · Chat ping warning: ${lastErr.message}` : "";
      }
    } catch (err) {
      entry.verified = false;
      pingMsg = ` · ${err.message}`;
    }

    saveProviderVault(vault);
    fetchBtn.disabled = false;
    renderDetail();
    setBanner(entry.verified ? "ok" : "info", `Fetched ${discovered.models.length} live model(s) in ${discovered.latencyMs}ms${pingMsg}`);
    onVaultChange?.({ vault, active: getActiveSelection(vault) });
  };

  otariUs.addEventListener("click", () => { draftEntry().region = "us"; saveProviderVault(vault); renderDetail(); });
  otariEu.addEventListener("click", () => { draftEntry().region = "eu"; saveProviderVault(vault); renderDetail(); });

  keyInput.addEventListener("input", () => {
    const det = detectProviderFromKey(keyInput.value);
    if (det && det.providerId !== selectedId) {
      const rawKey = keyInput.value.trim();
      selectedId = det.providerId;
      const e = draftEntry(selectedId);
      e.apiKey = rawKey;
      if (selectedId === "otari") e.region = det.region;
      saveProviderVault(vault);
      renderDetail();
      setBanner("info", `Auto-detected ${specOf().label} from key prefix. Click Verify & Fetch Models.`);
    }
  });

  showKeyBtn.addEventListener("click", () => {
    const isPwd = keyInput.type === "password";
    keyInput.type = isPwd ? "text" : "password";
    showKeyBtn.textContent = isPwd ? "Hide" : "Show";
    showKeyBtn.setAttribute("aria-pressed", String(isPwd));
  });

  modelSelect.addEventListener("change", () => {
    if (modelSelect.value) {
      modelCustom.value = modelSelect.value;
      draftEntry().selectedModel = modelSelect.value;
      saveProviderVault(vault);
    }
  });

  fetchBtn.addEventListener("click", () => void runVerifyAndFetch());

  removeBtn.addEventListener("click", () => {
    delete vault.entries[selectedId];
    if (vault.activeProviderId === selectedId) {
      vault.activeProviderId = listReadyOptions(vault)[0]?.providerId || "gemini";
      vault.activeModelId = "";
    }
    saveProviderVault(vault);
    setBanner("info", `Removed ${specOf().label} key from this browser.`);
    renderDetail();
    applySelectionToEngine(getActiveSelection(vault));
    onNotify?.(`Removed ${specOf().label} key`);
  });

  useBtn.addEventListener("click", () => {
    saveFormFieldsIntoVault();
    const p = specOf();
    const entry = draftEntry();
    if (p.keyRequired && !entry.apiKey) {
      setBanner("error", `Paste your ${p.label} API key before activating.`);
      return;
    }
    if (!entry.selectedModel) {
      setBanner("error", "Fetch models or enter a model ID first.");
      return;
    }
    if (!entry.models.some((m) => m.id === entry.selectedModel)) {
      entry.models = [{ id: entry.selectedModel, label: entry.selectedModel.replace(/^models\//, ""), providerId: p.id }, ...entry.models];
    }
    vault.mode = "manual";
    vault.activeProviderId = p.id;
    vault.activeModelId = entry.selectedModel;
    saveProviderVault(vault);
    const active = applySelectionToEngine(getActiveSelection(vault));
    onNotify?.(`Active: ${p.shortLabel} · ${entry.selectedModel.replace(/^models\//, "")}`);
    close();
    return active;
  });

  const open = (providerId = "") => {
    vault = loadProviderVault();
    if (providerId && PROVIDER_CATALOG.some((p) => p.id === providerId)) selectedId = providerId;
    prevFocus = document.activeElement;
    setBanner("info", "");
    renderDetail();
    dialog.showModal?.();
    keyInput.focus();
  };

  const close = () => {
    if (dialog.open) dialog.close?.();
    prevFocus?.focus?.();
  };

  closeBtn.addEventListener("click", close);
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); close(); });

  return {
    open,
    close,
    getVault: () => vault,
    setSelection({ mode, providerId, modelId }) {
      vault = loadProviderVault();
      if (mode === "auto") {
        vault.mode = "auto";
      } else {
        vault.mode = "manual";
        if (providerId) vault.activeProviderId = providerId;
        if (modelId) vault.activeModelId = modelId;
      }
      saveProviderVault(vault);
      const active = applySelectionToEngine(getActiveSelection(vault));
      if (active) onNotify?.(mode === "auto" ? `Auto-Router → ${active.providerLabel} · ${active.modelId.replace(/^models\//, "")}` : `Switched to ${active.providerLabel} · ${active.modelId.replace(/^models\//, "")}`);
      return active;
    },
    syncSelection: () => applySelectionToEngine(getActiveSelection(loadProviderVault())),
  };
}
