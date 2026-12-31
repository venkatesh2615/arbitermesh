/**
 * Shared Multi-Key Provider Vault Modal (`<dialog id="provider-vault-dialog">`).
 *
 * Lets users save API keys for ALL providers at once (Google Gemini, Mozilla Otari
 * US/EU, OpenRouter, Anthropic Claude, OpenAI, Azure OpenAI / Foundry, Custom/Ollama),
 * connect via one-click PKCE OAuth (Otari US/EU & OpenRouter) when runtime hooks are
 * supplied, dynamically fetch + health-probe live models per key, hide retired/404
 * models, surface quota-limited/429 models behind a collapsed disclosure, and feed
 * the unified VS Code Copilot-style composer model picker.
 */

import {
  PROVIDER_CATALOG,
  detectProviderFromKey,
  getActiveSelection,
  getDefaultModelForProvider,
  importOAuthProfile,
  listReadyOptions,
  loadProviderVault,
  refreshProviderModels,
  saveProviderVault,
} from "./provider-vault.mjs";

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function emptyEntry(id) {
  return {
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
    health: null,
    healthMap: null,
    liveModels: null,
    quotaModels: [],
    retiredCount: 0,
    unsupportedCount: 0,
  };
}

export function mountVaultModal({
  getEngine,
  onRuntimeSync,
  onVaultChange,
  onNotify,
  onActivated,
  relayOrigin = "",
  otariConnect = null,
  openrouterConnect = null,
  byok = null,
  siteName = "ArbiterMesh",
} = {}) {
  if (typeof document === "undefined") {
    return {
      open: () => {},
      close: () => {},
      getVault: () => loadProviderVault(),
      setSelection: () => null,
      importOAuthKey: (opts) => importOAuthProfile(opts),
      syncFromByok: () => null,
      syncSelection: () => null,
    };
  }

  let dialog = document.querySelector("#provider-vault-dialog");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "provider-vault-dialog";
    dialog.className = "vault-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "vd-title");
    dialog.innerHTML = `
      <div class="vd-shell">
        <aside class="vd-sidebar" aria-label="Configured AI providers">
          <button type="button" id="vd-guest" class="btn btn-secondary btn-sm" hidden>Use guest AI</button>
          <div class="vd-side-title">Personal providers</div>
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
          <div class="vd-body"><p id="vd-guest-note" hidden class="small muted">Guest uses Gemini 3.5 Flash-Lite with shared limits. Saving a personal key stores it in this browser and switches to your own provider. Returning to guest keeps saved keys until removed.</p>
            <div id="vd-oauth-bar" hidden style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 11px;border-radius:10px;background:var(--bg-elevated);border:1px solid var(--border);">
              <span class="small muted" style="font-weight:600;margin-right:auto;">Sign in</span>
              <button type="button" id="vd-oauth-otari-us" class="btn btn-secondary btn-sm" hidden>Connect with Otari (US)</button>
              <button type="button" id="vd-oauth-otari-eu" class="btn btn-secondary btn-sm" hidden>Connect with Otari (EU)</button>
              <button type="button" id="vd-oauth-openrouter" class="btn btn-secondary btn-sm" hidden>Connect with OpenRouter</button>
            </div>

            <div id="vd-otari-region" class="field" hidden>
              <label>Otari Account Region</label>
              <div class="segmented" role="group" aria-label="Otari region">
                <button type="button" id="vd-otari-us" class="seg-btn active">US (api.otari.ai)</button>
                <button type="button" id="vd-otari-eu" class="seg-btn">EU (eu.api.otari.ai)</button>
              </div>
              <div id="vd-otari-manage-box" hidden class="small" style="margin-top:6px;">
                <a href="https://otari.ai/dashboard#/keys" target="_blank" rel="noopener noreferrer" style="color:var(--brand-accent);font-weight:600;text-decoration:none;">Manage / revoke this key on Otari ↗</a>
              </div>
            </div>

            <div id="vd-openrouter-manage-box" hidden class="small">
              <a id="vd-openrouter-manage-link" href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer" style="color:var(--brand-accent);font-weight:600;text-decoration:none;">Manage / revoke this key on OpenRouter ↗</a>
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
                <label for="ns-key">API key</label>
                <a id="vd-key-link" href="#" target="_blank" rel="noopener noreferrer" class="small" style="color:var(--brand-accent);font-weight:600;text-decoration:none;">Get key ↗</a>
              </div>
              <div style="display:flex;gap:8px;">
                <input id="ns-key" data-agent-check="key" type="password" autocomplete="off" placeholder="Paste API key…" style="flex:1 1 auto;" />
                <button type="button" id="vd-show-key" class="btn btn-secondary btn-sm" aria-pressed="false" style="height:36px;">Show</button>
              </div>
            </div>

            <div class="field-2col">
              <div class="field">
                <label for="vd-model-select">
                  Models
                  <span id="vd-live-badge" class="badge badge-cyan" hidden style="margin-left:6px;padding:1px 7px;font-size:10.5px;"></span>
                  <span id="vd-model-count" class="mono muted"></span>
                </label>
                <select id="vd-model-select"></select>
              </div>
              <div class="field">
                <label for="vd-model-custom">Model ID</label>
                <input id="vd-model-custom" type="text" placeholder="Auto-filled on paste or Fetch Models…" />
              </div>
            </div>

            <div id="vd-health-panel" hidden style="display:grid;gap:8px;">
              <div id="vd-live-chips" style="display:flex;flex-wrap:wrap;gap:6px;"></div>
              <div id="vd-hidden-summary" class="small muted mono" hidden></div>
              <details id="vd-quota-details" hidden style="border:1px solid var(--amber-border);background:var(--amber-bg);border-radius:9px;padding:6px 10px;">
                <summary id="vd-quota-summary" class="small" style="cursor:pointer;font-weight:600;color:var(--amber);">Show quota-limited (0)</summary>
                <div id="vd-quota-list" style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;"></div>
              </details>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <label class="inline-check">
                <input id="vd-show-all-models" type="checkbox" />
                Include non-chat models
              </label>
              <span id="vd-ready-summary" class="small muted mono">0 provider keys ready</span>
            </div>

            <small>Saving keeps this key in this browser. Use a private device and a key with a spending limit.</small>
            <div id="vd-status" class="vd-banner vd-banner-info" hidden role="status" aria-live="polite"></div>
          </div>
          <div class="vd-footer">
            <button type="button" id="vd-remove-btn" class="btn btn-ghost btn-sm">Remove Key</button>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" id="vd-fetch-btn" class="btn btn-secondary">Check models</button>
              <button type="button" id="ns-apply" data-agent-check="key-save" class="btn btn-primary">Save &amp; use</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(dialog);
  } else {
    // Ensure conformance and accessibility attributes exist even on pre-mounted markup.
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.querySelector("#ns-key")?.setAttribute("data-agent-check", "key");
    dialog.querySelector("#ns-apply")?.setAttribute("data-agent-check", "key-save");
  }

  let vault = loadProviderVault();
  let selectedId = vault.activeProviderId || "gemini";
  let prevFocus = null;

  const listEl = dialog.querySelector("#vd-provider-list");
  const titleEl = dialog.querySelector("#vd-title");
  const badgeEl = dialog.querySelector("#vd-badge");
  const noteEl = dialog.querySelector("#vd-note");
  const keyLinkEl = dialog.querySelector("#vd-key-link");
  const oauthBar = dialog.querySelector("#vd-oauth-bar");
  const oauthOtariUs = dialog.querySelector("#vd-oauth-otari-us");
  const oauthOtariEu = dialog.querySelector("#vd-oauth-otari-eu");
  const oauthOpenRouter = dialog.querySelector("#vd-oauth-openrouter");
  const otariBox = dialog.querySelector("#vd-otari-region");
  const otariUs = dialog.querySelector("#vd-otari-us");
  const otariEu = dialog.querySelector("#vd-otari-eu");
  const otariManageBox = dialog.querySelector("#vd-otari-manage-box");
  const openrouterManageBox = dialog.querySelector("#vd-openrouter-manage-box");
  const azureBox = dialog.querySelector("#vd-azure-box");
  const azureEndpoint = dialog.querySelector("#vd-azure-endpoint");
  const azureDeployment = dialog.querySelector("#vd-azure-deployment");
  const azureVersion = dialog.querySelector("#vd-azure-version");
  const customBox = dialog.querySelector("#vd-custom-box");
  const customUrl = dialog.querySelector("#vd-custom-url");
  const keyInput = dialog.querySelector("#ns-key");
  const showKeyBtn = dialog.querySelector("#vd-show-key");
  const modelSelect = dialog.querySelector("#vd-model-select");
  const liveBadge = dialog.querySelector("#vd-live-badge");
  const modelCount = dialog.querySelector("#vd-model-count");
  const modelCustom = dialog.querySelector("#vd-model-custom");
  const healthPanel = dialog.querySelector("#vd-health-panel");
  const liveChipsEl = dialog.querySelector("#vd-live-chips");
  const hiddenSummaryEl = dialog.querySelector("#vd-hidden-summary");
  const quotaDetailsEl = dialog.querySelector("#vd-quota-details");
  const quotaSummaryEl = dialog.querySelector("#vd-quota-summary");
  const quotaListEl = dialog.querySelector("#vd-quota-list");
  const showAllCb = dialog.querySelector("#vd-show-all-models");
  const readySummary = dialog.querySelector("#vd-ready-summary");
  const statusEl = dialog.querySelector("#vd-status");
  const fetchBtn = dialog.querySelector("#vd-fetch-btn");
  const removeBtn = dialog.querySelector("#vd-remove-btn");
  const useBtn = dialog.querySelector("#ns-apply");
  const closeBtn = dialog.querySelector("#vd-close-btn");

  const setBanner = (kind, msg) => {
    if (!statusEl) return;
    statusEl.className = `vd-banner vd-banner-${kind}`;
    statusEl.textContent = msg;
    statusEl.hidden = !msg;
  };

  const reportOAuth = (msg, style = "") => {
    setBanner(style === "warn" ? "error" : "info", msg);
  };

  // Expose one-click PKCE OAuth controls only when the host app wires runtime helpers.
  const hasOtari = Boolean(otariConnect && typeof otariConnect.connect === "function");
  const hasOpenRouter = Boolean(openrouterConnect && typeof openrouterConnect.connect === "function");
  if (oauthBar) {
    oauthBar.hidden = !(hasOtari || hasOpenRouter);
    if (oauthOtariUs) oauthOtariUs.hidden = !hasOtari;
    if (oauthOtariEu) oauthOtariEu.hidden = !hasOtari;
    if (oauthOpenRouter) oauthOpenRouter.hidden = !hasOpenRouter;
  }

  const specOf = (id = selectedId) => PROVIDER_CATALOG.find((p) => p.id === id) || PROVIDER_CATALOG[0];

  const draftEntry = (id = selectedId) => {
    vault.entries[id] = vault.entries[id] || emptyEntry(id);
    return vault.entries[id];
  };

  const refreshKeyManageLinks = () => {
    const val = (keyInput?.value || "").trim();
    if (otariManageBox) {
      if (otariConnect?.refreshKeyLink) {
        otariConnect.refreshKeyLink(keyInput, otariManageBox);
      } else {
        otariManageBox.hidden = !(selectedId === "otari" && val.startsWith("otk_"));
      }
    }
    if (openrouterManageBox) {
      if (openrouterConnect?.refreshKeyLink) {
        void openrouterConnect.refreshKeyLink(keyInput, openrouterManageBox);
      } else {
        openrouterManageBox.hidden = true;
      }
    }
  };

  const ensureDefaultModel = (id, entry) => {
    if (!entry.selectedModel) {
      const def = getDefaultModelForProvider(id, entry);
      if (def) entry.selectedModel = def;
    }
    return entry.selectedModel;
  };

  const renderSidebar = () => {
    if (readySummary) {
      const saved = loadProviderVault().entries[selectedId];
      const draft = vault.entries[selectedId];
      readySummary.textContent = draft?.apiKey && draft.apiKey !== saved?.apiKey ? "Unsaved key. Choose Save & use to activate." : saved?.apiKey ? "Saved on this device" : "No saved key for this provider";
    }
    listEl.innerHTML = "";
    for (const p of PROVIDER_CATALOG) {
      const entry = vault.entries[p.id];
      const isReady = Boolean(entry && (!p.keyRequired || entry.apiKey) && (entry.models?.length || entry.selectedModel || getDefaultModelForProvider(p.id, entry)));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `vd-prov-btn${p.id === selectedId ? " active" : ""}`;
      btn.innerHTML = `
        <span>${escapeHtml(p.label)}</span>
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
    } else if (entry.apiKey || !specOf(selectedId).keyRequired) {
      ensureDefaultModel(selectedId, entry);
    }

  };

  const renderHealthSection = (entry, list) => {
    if (!healthPanel) return;
    const hasProbe = Boolean(entry.health || Array.isArray(entry.liveModels));
    const quotaModels = Array.isArray(entry.quotaModels) ? entry.quotaModels : [];
    const hiddenCount = (entry.retiredCount || 0) + (entry.unsupportedCount || 0);
    const liveModels = hasProbe ? (Array.isArray(entry.liveModels) ? entry.liveModels : list) : [];

    if (liveBadge) {
      if (hasProbe) {
        liveBadge.textContent = `Live (${liveModels.length})`;
        liveBadge.className = `badge ${liveModels.length ? "badge-cyan" : "badge-amber"}`;
        liveBadge.hidden = false;
      } else {
        liveBadge.hidden = true;
      }
    }

    healthPanel.hidden = !(hasProbe || quotaModels.length || hiddenCount > 0);

    if (liveChipsEl) {
      liveChipsEl.innerHTML = "";
      if (liveModels.length) {
        for (const m of liveModels.slice(0, 10)) {
          const chip = document.createElement("button");
          chip.type = "button";
          const isSelected = m.id === (entry.selectedModel || liveModels[0]?.id);
          chip.className = "btn btn-sm";
          chip.style.cssText = isSelected
            ? "height:26px;padding:0 9px;font-size:11.5px;border-radius:999px;border:1px solid var(--emerald);background:var(--emerald-bg);color:var(--emerald);font-weight:700;"
            : "height:26px;padding:0 9px;font-size:11.5px;border-radius:999px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text);font-weight:600;";
          const ms = typeof m.latencyMs === "number" ? ` · ${m.latencyMs}ms` : "";
          chip.textContent = `${m.label}${ms}`;
          chip.title = `Select verified live model ${m.id}`;
          chip.addEventListener("click", () => {
            entry.selectedModel = m.id;
            modelCustom.value = m.id;
            if ([...modelSelect.options].some((opt) => opt.value === m.id)) {
              modelSelect.value = m.id;
            }

            renderHealthSection(entry, list);
          });
          liveChipsEl.appendChild(chip);
        }
      }
    }

    if (hiddenSummaryEl) {
      if (hiddenCount > 0) {
        hiddenSummaryEl.textContent = `${hiddenCount} retired / unavailable hidden`;
        hiddenSummaryEl.hidden = false;
      } else {
        hiddenSummaryEl.hidden = true;
      }
    }

    if (quotaDetailsEl && quotaSummaryEl && quotaListEl) {
      if (quotaModels.length > 0) {
        quotaSummaryEl.textContent = `Show quota-limited (${quotaModels.length})`;
        quotaListEl.innerHTML = quotaModels
          .map((m) => `<span class="mono" style="font-size:11px;padding:2px 7px;border-radius:999px;border:1px solid var(--amber-border);background:var(--bg-surface);color:var(--amber);" title="HTTP 429 quota limited — not auto-selected">${escapeHtml(m.label || m.id)} · 429</span>`)
          .join("");
        quotaDetailsEl.hidden = false;
      } else {
        quotaDetailsEl.open = false;
        quotaDetailsEl.hidden = true;
      }
    }
  };

  const renderDetail = ({ preserveKeyInput = false } = {}) => {
    const p = specOf();
    const entry = draftEntry();
    renderSidebar();

    titleEl.textContent = p.label;
    badgeEl.textContent = p.badge;
    badgeEl.className = `badge ${p.transport === "relay" ? "badge-amber" : "badge-cyan"}`;
    noteEl.textContent = p.note;
    if(oauthBar)oauthBar.hidden=!(p.id==="otari"&&hasOtari||p.id==="openrouter"&&hasOpenRouter);
    if(oauthOtariUs)oauthOtariUs.hidden=p.id!=="otari"||!hasOtari;
    if(oauthOtariEu)oauthOtariEu.hidden=p.id!=="otari"||!hasOtari;
    if(oauthOpenRouter)oauthOpenRouter.hidden=p.id!=="openrouter"||!hasOpenRouter;
    removeBtn.hidden=!loadProviderVault().entries[p.id]?.apiKey;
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

    if (!preserveKeyInput) {
      keyInput.type="password";showKeyBtn.textContent="Show";showKeyBtn.setAttribute("aria-pressed","false");
      keyInput.value = entry.apiKey || "";
    }
    keyInput.placeholder = p.keyPlaceholder;
    refreshKeyManageLinks();

    const list = Array.isArray(entry.liveModels) ? entry.liveModels : (Array.isArray(entry.models) ? entry.models : []);
    modelSelect.innerHTML = "";
    if (!list.length) {
      const opt = document.createElement("option");
      const fallback = getDefaultModelForProvider(p.id, entry);
      opt.value = fallback || "";
      opt.textContent = entry.health
        ? "No live chat models responded — check quota or key"
        : fallback
          ? `Default: ${fallback.replace(/^models\//, "")}`
          : "No models fetched yet — click Check models";
      modelSelect.appendChild(opt);
    } else {
      for (const m of list) {
        const opt = document.createElement("option");
        opt.value = m.id;
        const ms = typeof m.latencyMs === "number" ? ` · ${m.latencyMs}ms` : "";
        opt.textContent = `${m.label}${ms}`;
        modelSelect.appendChild(opt);
      }
      modelSelect.value = entry.selectedModel && list.some((m) => m.id === entry.selectedModel)
        ? entry.selectedModel
        : list[0].id;
    }
    modelCount.textContent = list.length ? `(${list.length})` : "";
    modelCustom.value = entry.selectedModel || list[0]?.id || (entry.apiKey ? getDefaultModelForProvider(p.id, entry) : "");
    renderHealthSection(entry, list);
  };

  const applySelectionToEngine = (selection) => {
    if (!selection) {
      if(getEngine?.()?.top?.manifest?.llm_router?.publisher_funded){
        byok?.saveTabByokSetup?.(null);
        onRuntimeSync?.({key:"",router:"",model:"",label:"Guest Gemini"});
      }
      onVaultChange?.({ vault, active: null });
      return null;
    }
    const resolvedRouter = selection.router.startsWith("/") && typeof location !== "undefined"
      ? `${location.origin}${selection.router}`
      : selection.router;
    const engine = getEngine?.();
    if (engine) {
      engine.byokKey = selection.apiKey;
      engine.routerOverride = resolvedRouter;
      engine.modelOverride = selection.modelId;
    }
    if (byok?.saveTabByokSetup && selection.apiKey) {
      try {
        byok.saveTabByokSetup({ key: selection.apiKey, router: resolvedRouter, model: selection.modelId });
      } catch {}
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
    const origFetchText = fetchBtn.textContent;
    fetchBtn.textContent = "Probing…";
    setBanner("info", `Fetching model catalog from ${p.label}…`);

    const discovered = await refreshProviderModels({
      providerId: p.id,
      apiKey: entry.apiKey,
      region: entry.region || "us",
      customBaseUrl: entry.customBaseUrl,
      azureConfig: { endpoint: entry.azureEndpoint, deployment: entry.azureDeployment, apiVersion: entry.azureApiVersion },
      relayOrigin: relayOrigin || (typeof location !== "undefined" ? location.origin : ""),
      includeNonChat: Boolean(showAllCb.checked),
      probeHealth: true,
      batchSize: 6,
      timeoutMs: 3500,
      onProgress: ({ done, total, liveCount }) => {
        if (!total) return;
        setBanner("info", `Probing ${total} models… (${done}/${total} checked · ${liveCount} live)`);
      },
    });

    fetchBtn.disabled = false;
    fetchBtn.textContent = origFetchText;

    if (!discovered.ok) {
      setBanner("error", `Model listing failed — ${discovered.error} (You can still enter a model ID manually.)`);
      renderSidebar();
      return;
    }

    if (!dialog.open || selectedId !== p.id || keyInput.value.trim()!==entry.apiKey) return;
    // Re-read entry from current vault in case syncFromByok() refreshed `vault` mid-probe.
    const liveEntry = draftEntry(p.id);
    const health = discovered.health;
    liveEntry.apiKey = entry.apiKey;
    liveEntry.health = health;
    liveEntry.healthMap = discovered.healthMap || {};
    liveEntry.liveModels = health.live;
    liveEntry.quotaModels = health.quota;
    liveEntry.retiredCount = health.retired.length;
    liveEntry.unsupportedCount = health.unsupported.length;
    liveEntry.models = health.live;

    if (health.live.length > 0) {
      // Never trap the user on a 429/404 model or keep an inferior Gemma fallback when a native Gemini model is live.
      const preferUpgrade = p.id === "gemini" && /gemma/i.test(liveEntry.selectedModel || "") && !/gemma/i.test(health.live[0].id || "");
      const keepCurrent = !preferUpgrade && liveEntry.selectedModel && health.live.some((m) => m.id === liveEntry.selectedModel);
      liveEntry.selectedModel = keepCurrent ? liveEntry.selectedModel : health.live[0].id;
      liveEntry.verified = true;
      liveEntry.latencyMs = health.live[0].latencyMs ?? discovered.latencyMs;
    } else {
      liveEntry.verified = false;
      liveEntry.latencyMs = null;
      if (liveEntry.selectedModel && liveEntry.healthMap[liveEntry.selectedModel]?.status !== "live") {
        liveEntry.selectedModel = "";
      }
    }

    selectedId = p.id;

    renderDetail();
    const msg = `${p.shortLabel}: ${health.summary.text}${health.live[0]?.latencyMs ? ` · fastest ${health.live[0].latencyMs}ms` : ""}`;
    setBanner(liveEntry.verified ? "ok" : "error", msg);
    onVaultChange?.({ vault, active: getActiveSelection(vault) });
  };

  /**
   * Pull any Otari / OpenRouter PKCE OAuth profile saved by `runtime/byok.js` into the vault.
   */
  const syncFromByok = ({ setActive = true } = {}) => {
    if (!byok?.loadByokStore) return null;
    try {
      const store = byok.loadByokStore();
      const selected = byok.getSelectedByokProfile ? byok.getSelectedByokProfile(store) : null;
      const profiles = Array.isArray(store?.profiles) ? store.profiles : [];
      const candidates = selected ? [selected, ...profiles.filter((p) => p.id !== selected.id)] : profiles;
      let synced = null;
      vault = loadProviderVault();
      for (const prof of candidates) {
        if (!prof?.key) continue;
        const det = detectProviderFromKey(prof.key);
        const isOtari = det?.providerId === "otari" || /otari\.ai/i.test(prof.router || "");
        const isOpenRouter = det?.providerId === "openrouter" || /openrouter\.ai/i.test(prof.router || "");
        if (!isOtari && !isOpenRouter) continue;
        const pid = isOtari ? "otari" : "openrouter";
        const existing = vault.entries?.[pid];
        if (existing?.apiKey === prof.key) continue;
        synced = importOAuthProfile({
          providerId: pid,
          apiKey: prof.key,
          baseUrl: prof.router || "",
          label: prof.name || "",
          selectedModel: prof.model || "",
          setActive: setActive && prof.id === selected?.id,
          vault,
        });
      }
      if (synced) {
        vault = synced.vault;
        onVaultChange?.({ vault, active: synced.active });
      }
      return synced?.active || getActiveSelection(vault);
    } catch {
      return null;
    }
  };

  otariUs.addEventListener("click", () => { draftEntry().region = "us"; renderDetail(); });
  otariEu.addEventListener("click", () => { draftEntry().region = "eu"; renderDetail(); });

  oauthOtariUs?.addEventListener("click", () => {
    void otariConnect?.connect(reportOAuth, "us");
  });
  oauthOtariEu?.addEventListener("click", () => {
    void otariConnect?.connect(reportOAuth, "eu");
  });
  oauthOpenRouter?.addEventListener("click", () => {
    const label = openrouterConnect?.keyLabel ? openrouterConnect.keyLabel(siteName) : siteName;
    void openrouterConnect?.connect(label, reportOAuth);
  });

  keyInput.addEventListener("input", () => {
    const rawKey = keyInput.value.trim();
    const det = detectProviderFromKey(rawKey);
    if (det && det.providerId !== selectedId) {
      selectedId = det.providerId;
      const e = draftEntry(selectedId);
      e.apiKey = rawKey;
      if (selectedId === "otari") e.region = det.region;
      const defaulted = ensureDefaultModel(selectedId, e);

      renderDetail({ preserveKeyInput: true });
      setBanner(
        "info",
        `Auto-detected ${specOf().label}${defaulted ? ` · default ${defaulted.replace(/^models\//, "")}` : ""}. Click Save & use or Check models.`,
      );
      return;
    }
    const e = draftEntry(selectedId);
    e.apiKey = rawKey;
    if (selectedId === "otari" && det?.providerId === "otari") e.region = det.region;
    if (rawKey) {
      const prevModel = e.selectedModel;
      const defaulted = ensureDefaultModel(selectedId, e);
      if (!prevModel && defaulted && !modelCustom.value.trim()) {
        modelCustom.value = defaulted;
      }
    }

    renderSidebar();
    refreshKeyManageLinks();
  });

  azureDeployment.addEventListener("input", () => {
    if (selectedId !== "azure") return;
    const entry = draftEntry("azure");
    entry.azureDeployment = azureDeployment.value.trim();
    if (!modelCustom.value.trim() || !entry.selectedModel) {
      const def = getDefaultModelForProvider("azure", entry);
      if (def) {
        entry.selectedModel = def;
        modelCustom.value = def;
      }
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

    }
  });

  fetchBtn.addEventListener("click", () => void runVerifyAndFetch());

  removeBtn.addEventListener("click", () => {
    vault=loadProviderVault();
    const removed=vault.entries[selectedId]?.apiKey;
    if(removed){
      const setup=byok?.loadTabByokSetup?.();
      if(setup?.key===removed)byok?.saveTabByokSetup?.(null);
      const engine=getEngine?.();
      if(engine?.byokKey===removed){
        engine.byokKey="";
        if(engine.top)engine.top.llm=null;
      }
    }
    delete vault.entries[selectedId];
    if (vault.activeProviderId === selectedId) {
      vault.activeProviderId = listReadyOptions(vault)[0]?.providerId || "gemini";
      vault.activeModelId = "";
    }
    saveProviderVault(vault);
    setBanner("info", `Removed ${specOf().label} from this vault. Revoke linked sign-ins at the provider.`);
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
    // Always fall back to a sensible curated default so 1-click Save succeeds without Fetch.
    if (!entry.selectedModel) {
      entry.selectedModel = getDefaultModelForProvider(p.id, entry);
    }
    if (!entry.selectedModel) {
      setBanner("error", p.id === "azure" ? "Enter at least one Azure Deployment Name first." : "Fetch models or enter a model ID first.");
      return;
    }
    if (!entry.models.some((m) => m.id === entry.selectedModel)) {
      entry.models = [{ id: entry.selectedModel, label: entry.selectedModel.replace(/^models\//, ""), providerId: p.id }, ...entry.models];
    }
    vault=loadProviderVault();
    vault.entries[p.id]=entry;
    vault.mode = "manual";
    vault.activeProviderId = p.id;
    vault.activeModelId = entry.selectedModel;
    saveProviderVault(vault);
    const active = applySelectionToEngine(getActiveSelection(vault));
    onNotify?.(`Active: ${p.shortLabel} · ${entry.selectedModel.replace(/^models\//, "")}`);
    close();
    onActivated?.();
    return active;
  });

  const open = (providerId = "") => {
    vault = loadProviderVault();
    if (providerId && PROVIDER_CATALOG.some((p) => p.id === providerId)) selectedId = providerId;
    prevFocus = document.activeElement;
    setBanner("info", "");
    renderDetail();
    const funded=getEngine?.()?.top?.manifest?.llm_router?.publisher_funded===true;
    for(const id of ["#vd-guest","#vd-guest-note"]){
      const el=dialog.querySelector(id);
      if(el)el.hidden=!funded;
    }
    dialog.showModal?.();
    keyInput.focus();
  };

  const close = () => {
    if (dialog.open) dialog.close?.();
    keyInput.value="";
    vault=loadProviderVault();
    prevFocus?.focus?.();
  };

  dialog.querySelector("#vd-guest")?.addEventListener("click",()=>{
    if(!getEngine?.()?.top?.manifest?.llm_router?.publisher_funded)return;
    vault=loadProviderVault();
    vault.mode="guest";
    saveProviderVault(vault);
    applySelectionToEngine(null);
    close();
    onNotify?.("Guest Gemini active. Shared limits apply.");
  });
  closeBtn.addEventListener("click", close);
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); close(); });

  return {
    open,
    close,
    getVault: () => vault,
    importOAuthKey(opts = {}) {
      const res = importOAuthProfile({ ...opts, vault: loadProviderVault() });
      if (!res) return null;
      vault = res.vault;
      selectedId = res.providerId;
      const active = applySelectionToEngine(res.active);
      renderDetail();
      return active;
    },
    syncFromByok,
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
      if (active) {
        onNotify?.(mode === "auto"
          ? `Auto-Router → ${active.providerLabel} · ${active.modelId.replace(/^models\//, "")}`
          : `Switched to ${active.providerLabel} · ${active.modelId.replace(/^models\//, "")}`);
      }
      return active;
    },
    syncSelection: () => {
      syncFromByok({ setActive: false });
      return applySelectionToEngine(getActiveSelection(loadProviderVault()));
    },
  };
}
