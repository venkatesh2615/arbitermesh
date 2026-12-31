import {bundlePanel,trackRun} from "./vendor/ag-ui-kit/bundle-panel.mjs";
import { Engine, TraceBus } from "./runtime/index.js";
import { OtariConnect } from "./runtime/otari-connect.js";
import { OpenRouterConnect } from "./runtime/openrouter-connect.js";
import { getSelectedByokProfile, loadTabByokSetup, loadByokStore, saveTabByokSetup } from "./runtime/byok.js";
import { EnterKey } from "./runtime/enter-key.js";
import { renderPresentation } from "./runtime/ui.js";
import { LlmClient } from "./runtime/llm.js";
import { App } from "./app.js";
import { COURSES, formatUsd } from "./vendor/catalog-kit/index.mjs";
import {
  AgUiThreadView,
  createThreadStore,
  mountBusyComposerBar,
  mountLiveFlowStrip,
  mountNeuralOrb,
  mountVaultModal,
  renderModelPickerPopover,
  renderSessionUsagePopover,
  renderThreadHistoryPopover,
  loadProviderVault,
  getActiveSelection,
  listReadyOptions,
} from "./vendor/ag-ui-kit/index.mjs";

const THREAD_STORE_KEY = "am-threads-v1";

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatPeerLabel(info) {
  const rawHost = String(info?.peerOrigin || "").toLowerCase();
  const rawLabel = String(info?.peerLabel || "").trim();
  if (
    rawHost.includes("skillforge-academy.pages.dev") ||
    rawHost.includes("127.0.0.1:8081") ||
    rawHost.includes("localhost:8081")
  ) {
    return "SkillForge Academy";
  }
  if (rawLabel && rawLabel !== "Destination service") return rawLabel;
  return info?.peerOrigin || "partner service";
}

function formatConsentEstimate(info) {
  const tok = info?.est?.totalTokens;
  const cost = info?.est?.costText;
  if (tok !== undefined && tok !== null) {
    return `~${tok} tokens${cost ? ` (${cost})` : ""}`;
  }
  if (info?.estimatedTokens !== undefined && info?.estimatedTokens !== null) {
    return String(info.estimatedTokens);
  }
  return "Unknown";
}

function extractFollowUps(result, activeCourse, sampleQueries = []) {
  const out = [];
  const components = result?.presentation?.components;
  if (Array.isArray(components)) {
    for (const c of components) {
      if (c?.kind === "choice" && Array.isArray(c.options)) {
        for (const opt of c.options) {
          const lbl = String(opt?.title || opt?.value || "").trim();
          if (lbl && !out.includes(lbl)) out.push(lbl);
          if (out.length >= 3) return out;
        }
      }
    }
  }

  const courseName = activeCourse?.title || "the top course";
  const contextual = [
    `Compare ${courseName} against peer vendors in a table`,
    "Sync a live SkillForge Academy quote for my team seats",
    "Verify the latest receipt or stage the best deal",
  ];
  for (const item of [...contextual, ...sampleQueries]) {
    const clean = String(item || "").trim();
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * Headless Neuro SAN runtime mount behind ArbiterMesh v5's flagship Deal Copilot.
 * Zero `#agent-app` / `#ns-*` console elements anywhere in the DOM.
 */
export class AssistantMount {
  static DIALOGS = {
    commit_deal_agreement: {
      title: "Confirm this demo hold?",
      sentence: "The supplier will hold these seats temporarily. A signed decision record stays in this browser. No payment or enrollment.",
      confirm: "Confirm demo hold",
      decline: "Keep reviewing",
    },
  };

  static engine = null;
  static trace = null;
  static orb = null;
  static threadView = null;
  static threadStore = null;
  static busyBar = null;
  static vaultModal = null;
  static enterKey = null;
  static renderPresentationFn = null;
  static sampleQueries = [];
  static activeStream = null;
  static activeBusy = false;
  static turnEpoch = 0;
  static pendingVaultOpen = false;
  static _chromeBound = false;

  static bindChromeOnce() {
    if (AssistantMount._chromeBound) return;
    AssistantMount._chromeBound = true;
    AssistantMount.bindComposer();
    AssistantMount.bindThreadChrome();

  }

  static attachTransientRetryButton(cardEl, { errorMsg, activeSelection, prompt, coursePreview, interaction }) {
    if (!cardEl || !/503|429|high demand|quota|rate limit|overloaded|unavailable/i.test(String(errorMsg || ""))) {
      return;
    }
    const groups = listReadyOptions(loadProviderVault());
    const candidates = [];
    for (const g of groups) {
      for (const m of g.models) {
        if (activeSelection && g.providerId === activeSelection.providerId && m.id === activeSelection.modelId) {
          continue;
        }
        candidates.push({ providerId: g.providerId, modelId: m.id, label: m.label || m.id.replace(/^models\//, "") });
      }
    }
    const alt = candidates[0];
    if (!alt) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-secondary btn-xs";
    btn.style.marginTop = "8px";
    btn.textContent = `Switch to ${alt.label} & Retry`;
    btn.addEventListener("click", () => {
      btn.disabled = true;
      AssistantMount.vaultModal?.setSelection({ mode: "manual", providerId: alt.providerId, modelId: alt.modelId });
      AssistantMount.syncModelUi();
      void AssistantMount.dispatchPrompt(prompt, coursePreview, interaction);
    });
    cardEl.appendChild(btn);
  }

  static isPanelVisible() {
    const panel = document.querySelector("#ai-panel");
    if (!panel) return false;
    if (document.body?.classList?.contains?.("ai-collapsed")) return false;
    return typeof window === "undefined" || window.innerWidth > 1080 || Boolean(panel.classList?.contains?.("mobile-open"));
  }

  static async start() {
    if (typeof window === "undefined" || !globalThis.location?.origin) return null;

    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;



    AssistantMount.threadStore = createThreadStore({
      storageKey: THREAD_STORE_KEY,
      defaultTitle: "New deal chat",
    });

    AssistantMount.orb = mountNeuralOrb(document.querySelector("#ai-orb"), { size: 24, state: "idle" });
    AssistantMount.bindPanelShell();
    AssistantMount.bindDragAndDrop();

    const aguiBus = App.page?.aguiBus;
    mountLiveFlowStrip(document.querySelector("#live-flow-strip"), aguiBus);

    AssistantMount.threadView = new AgUiThreadView({
      container: document.querySelector("#agui-thread"),
      eventBus: aguiBus,
      assistantName: "ArbiterMesh AI",
      onOrbState: (s) => AssistantMount.orb?.setState(s),
      onWelcomeToggle: (show) => {
        const w = document.querySelector("#ai-welcome");
        if (w) w.hidden = !show;
      },
      onFollowUpClick: (chip) => {
        const prompt = typeof chip === "string" ? chip : String(chip?.prompt || chip?.label || "");
        if (prompt) void AssistantMount.dispatchPrompt(prompt);
      },
      onFeedback: (msgId, fb) => {
        AssistantMount.threadStore?.setMessageFeedback(msgId, fb);
      },
      onStopRequested: () => AssistantMount.stopActiveTurn(),
    });

    AssistantMount.busyBar = mountBusyComposerBar({
      container: document.querySelector("#composer-shell"),
      sendBtn: document.querySelector("#ns-send"),
      onStop: () => AssistantMount.stopActiveTurn(),
    });

    if (App.page) {
      App.page.onAskCourse = (course) => {
        AssistantMount.openPanel();
        const seats = App.page.engine.mandate.seats;
        const prompt = `Analyze and negotiate the best deal for "${course.title}" (${seats} seat(s), ${course.deliveryDays}d SLA, ${course.license}). Compare offers against my private budget and show a clean markdown table.`;
        void AssistantMount.dispatchPrompt(prompt, { title: course.title, image: course.image });
      };
      App.page.onJumpCopilot = () => AssistantMount.openPanel();
    }

    try {

      AssistantMount.LlmClientCtor = LlmClient;

      AssistantMount.enterKey = EnterKey;
      AssistantMount.renderPresentationFn = renderPresentation;

      // Finish any OAuth PKCE redirect before reading saved BYOK state.
      const connect = (await OpenRouterConnect.finish()) || (await OtariConnect.finish());

      // Strip `?key=` from address bar without disturbing `?track=`.
      const params = new URLSearchParams(location.search);
      if (params.has("key")) {
        params.delete("key");
        const qs = params.toString();
        try {
          history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : "") + location.hash);
        } catch {}
      }

      const savedProfile = getSelectedByokProfile();
      const tabSetup = loadTabByokSetup(savedProfile);

      // Mount vault before engine.loadTop() so API Key opens instantly without waiting on network JSON.
      const vaultModal = mountVaultModal({
        getEngine: () => AssistantMount.engine,
        relayOrigin: location.origin,
        otariConnect: OtariConnect,
        openrouterConnect: OpenRouterConnect,
        byok: { loadByokStore, getSelectedByokProfile, loadTabByokSetup, saveTabByokSetup },
        siteName: "ArbiterMesh Desk",
        onActivated: () => AssistantMount.openPanel(),
        onRuntimeSync: ({ key, router, model, label }) => {
          AssistantMount.syncEngineLlm({ apiKey: key, router, modelId: model });
          if (status && !AssistantMount.activeBusy) {
            status.textContent = `${label} · ${model.replace(/^models\//, "")}`;
          }
          AssistantMount.syncModelUi();
        },
        onVaultChange: () => AssistantMount.syncModelUi(),
        onNotify: (msg) => App.page?.notify(msg),
      });
      AssistantMount.vaultModal = vaultModal;
      if (App.page) App.page.vaultModal = vaultModal;

      if (connect?.status === "connected") {
        vaultModal.syncFromByok({ setActive: true });
      }
      const restored = vaultModal.syncSelection();
      AssistantMount.bindChromeOnce();
      AssistantMount.syncModelUi();
      AssistantMount.hydrateActiveThread();
      if (AssistantMount.pendingVaultOpen) {
        AssistantMount.pendingVaultOpen = false;
        vaultModal.open();
      }

      const trace = new TraceBus();
      const engine = new Engine({
        originUrl: siteBase,
        trace,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
        byokKey: tabSetup.key,
        routerOverride: tabSetup.router,
      });
      engine.modelOverride = tabSetup.model;

      await engine.loadTop();
      AssistantMount.guestRouter = engine.top?.manifest?.llm_router?.publisher_funded ? engine.top.manifest.llm_router.base_url : null;
      engine.onActionConfirm = AssistantMount.review;
      engine.onConsent = AssistantMount.consent;

      AssistantMount.engine = engine;
      AssistantMount.trace = trace;
      window.__nsweb = { engine, trace };

      AssistantMount.sampleQueries = engine.top?.manifest?.networks?.[0]?.sample_queries || [];

      if (App.page) {
        App.page.attachTraceBus(trace);
      }

      const finalActive = vaultModal.syncSelection() || restored;
      AssistantMount.hydrateActiveThread();
      AssistantMount.syncModelUi();

      if (status) {
        status.textContent = finalActive
          ? `${finalActive.providerLabel} · ${finalActive.modelId.replace(/^models\//, "")}`
          : engine.publisherFundedLLM ? "Guest Gemini · shared quota" : "Add API key to chat live";
      }

      return engine;
    } catch (err) {
      if (status) status.textContent = "Deal math active · AI offline";
      console.error("ArbiterMesh headless assistant boot failed", err);
      AssistantMount.bindChromeOnce();
      AssistantMount.hydrateActiveThread();
      return null;
    }
  }

  static hydrateActiveThread() {
    const store = AssistantMount.threadStore;
    if (!store) return;
    const thread = store.getActive();
    AssistantMount.syncThreadTitle(thread?.title);
    AssistantMount.threadView?.hydrateThread(thread);
    if (AssistantMount.engine) {
      AssistantMount.engine.history = store.buildEngineHistory(
        Array.isArray(thread?.runtimeHistory) ? thread.runtimeHistory : []
      );
    }
  }

  static syncThreadTitle(title) {
    const el = document.querySelector("#active-thread-title");
    if (el) el.textContent = title || "New deal chat";
  }

  static startNewChat() {
    AssistantMount.stopActiveTurn({ silent: true });
    const store = AssistantMount.threadStore;
    if (store) {
      const next = store.createThread("New deal chat");
      AssistantMount.syncThreadTitle(next.title);
    }
    if (AssistantMount.engine) {
      AssistantMount.engine.resetHistory?.();
      if (store) AssistantMount.engine.history = store.buildEngineHistory([]);
    }
    AssistantMount.threadView?.clear();
    const status = document.querySelector("#assistant-status");
    const active = getActiveSelection(loadProviderVault());
    if (status) {
      status.textContent = active
        ? `${active.providerLabel} · ${active.modelId.replace(/^models\//, "")}`
        : "Ready";
    }
  }

  static LlmClientCtor = null;

  static syncEngineLlm(active) {
    const engine = AssistantMount.engine;
    if (!engine) return;
    if (!active?.apiKey) {
      if (AssistantMount.guestRouter && !engine.publisherFundedLLM) {
        const baseUrl=AssistantMount.guestRouter;
        engine.byokKey=""; engine.routerOverride=""; engine.modelOverride="";
        engine.userRouter={baseUrl,mock:false,publisherFunded:true};
        engine.publisherFundedLLM=true;
        engine.top.llm=new AssistantMount.LlmClientCtor({...engine.userRouter,apiKey:"",trace:engine.trace});
      }
      return;
    }
    const rawRouter = String(active.router || "");
    const resolvedRouter = rawRouter.startsWith("/") && typeof location !== "undefined"
      ? `${location.origin}${rawRouter}`
      : rawRouter;
    engine.byokKey = active.apiKey;
    engine.routerOverride = resolvedRouter;
    engine.modelOverride = active.modelId;
    engine.userRouter = { baseUrl: resolvedRouter, mock: false, publisherFunded: false };
    engine.mockLLM = false;
    engine.publisherFundedLLM = false;
    if (engine.top && AssistantMount.LlmClientCtor) {
      engine.top.llm = new AssistantMount.LlmClientCtor({
        baseUrl: resolvedRouter,
        apiKey: active.apiKey,
        trace: engine.trace,
        mock: false,
        publisherFunded: false,
      });
    }
  }

  static stopActiveTurn({ silent = false } = {}) {
    if (!AssistantMount.activeBusy && !AssistantMount.activeStream) return;
    const activeMsgId = AssistantMount.threadView?._activeMessageId || null;
    const activeEntry = activeMsgId ? AssistantMount.threadView?.messages?.get?.(activeMsgId) : null;
    AssistantMount.turnEpoch += 1;
    AssistantMount.activeBusy = false;
    AssistantMount.activeStream = null;
    // Resolve any pending HITL consent/confirmation gate so engine.consentTail never stalls.
    document.querySelectorAll('#agui-thread .agui-hitl-card button[data-d="decline"]:not(:disabled)').forEach((btn) => btn.click());
    AssistantMount.busyBar?.setBusy(false);
    AssistantMount.threadView?.markStopped();
    const status = document.querySelector("#assistant-status");
    if (status) status.textContent = silent ? "Ready" : "Stopped";
    if (!silent) {
      AssistantMount.threadStore?.appendMessage({
        ...(activeEntry?.id ? { id: activeEntry.id } : {}),
        role: "assistant",
        raw: activeEntry?.raw || "",
        stopped: true,
        model: activeEntry?.model || "ArbiterMesh AI",
      });
    }
    document.querySelector("#ns-input")?.focus?.();
  }

  static openPanel() {
    const layout = document.querySelector("#view-deals");
    const panel = document.querySelector("#ai-panel");
    const backdrop = document.querySelector("#ai-backdrop");
    layout?.classList.remove("ai-collapsed");
    document.body?.classList?.remove("ai-collapsed");
    panel?.classList.add("mobile-open");
    if (typeof window !== "undefined" && window.innerWidth <= 1080 && backdrop) backdrop.hidden = false;
    document.querySelector("#toggle-ai-btn")?.setAttribute("aria-expanded", "true");
    document.querySelector("#am-mobile-fab")?.setAttribute("aria-expanded", "true");
    document.querySelector("#ns-input")?.focus?.();
  }

  static bindPanelShell() {
    const layout = document.querySelector("#view-deals");
    const panel = document.querySelector("#ai-panel");
    const backdrop = document.querySelector("#ai-backdrop");
    const toggleBtn = document.querySelector("#toggle-ai-btn");
    const closeBtn = document.querySelector("#ai-close-btn");
    const fabBtn = document.querySelector("#am-mobile-fab");
    const keysBtn = document.querySelector("#topbar-keys-btn");

    const toggle = () => {
      if (typeof window !== "undefined" && window.innerWidth <= 1080) {
        const next = !panel?.classList.contains("mobile-open");
        document.body.classList.toggle("ai-collapsed", !next);
        panel?.classList.toggle("mobile-open", next);
        if (backdrop) backdrop.hidden = !next;
        toggleBtn?.setAttribute("aria-expanded", String(next));
        fabBtn?.setAttribute("aria-expanded", String(next));
      } else {
        const collapsed = document.body?.classList?.toggle("ai-collapsed");
        layout?.classList.toggle("ai-collapsed", Boolean(collapsed));
        toggleBtn?.setAttribute("aria-expanded", String(!collapsed));
      }
    };

    toggleBtn?.addEventListener("click", toggle);
    closeBtn?.addEventListener("click", toggle);
    fabBtn?.addEventListener("click", () => AssistantMount.openPanel());
    backdrop?.addEventListener("click", () => {
      panel?.classList.remove("mobile-open");
      document.body.classList.add("ai-collapsed");
      backdrop.hidden = true;
      toggleBtn?.setAttribute("aria-expanded", "false");
      fabBtn?.setAttribute("aria-expanded", "false");
    });
    keysBtn?.addEventListener("click", () => {
      if (AssistantMount.vaultModal) {
        AssistantMount.vaultModal.open();
      } else {
        AssistantMount.pendingVaultOpen = true;
      }
    });
  }

  static bindDragAndDrop() {
    const panel = document.querySelector("#ai-panel");
    const overlay = document.querySelector("#drop-overlay");
    if (!panel) return;
    let depth = 0;

    panel.addEventListener("dragenter", (e) => {
      e.preventDefault();
      depth += 1;
      panel.classList.add("drop-target-active");
      if (overlay) overlay.hidden = false;
    });
    panel.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });
    panel.addEventListener("dragleave", () => {
      depth = Math.max(0, depth - 1);
      if (!depth) {
        panel.classList.remove("drop-target-active");
        if (overlay) overlay.hidden = true;
      }
    });
    panel.addEventListener("drop", (e) => {
      e.preventDefault();
      depth = 0;
      panel.classList.remove("drop-target-active");
      if (overlay) overlay.hidden = true;
      const courseId = e.dataTransfer?.getData("text/plain");
      if (courseId && COURSES.some((c) => c.id === courseId)) {
        App.page?.selectCourse(courseId, true);
      }
    });
  }

  static syncModelUi() {
    const vault = loadProviderVault();
    const active = getActiveSelection(vault);
    const readyCount = listReadyOptions(vault).length;

    const topDot = document.querySelector("#top-keys-dot");
    const topLabel = document.querySelector("#top-keys-label");
    if (topDot) topDot.className = `agui-dot ${readyCount ? "emerald" : "amber"}`;
    // Keep exact whole-word "API Key" label for conformance SETTINGS_WORDS.
    if (topLabel) topLabel.textContent = "API Key";

    const mLabel = document.querySelector("#model-label");
    const mDot = document.querySelector("#model-dot");
    if (mLabel && mDot) {
      if (active) {
        const short = active.modelId.replace(/^models\//, "");
        mLabel.textContent = vault.mode === "auto" ? `Auto · ${short}` : `${active.providerLabel} · ${short}`;
        mDot.className = "agui-dot emerald";
      } else {
        mLabel.textContent = AssistantMount.engine?.publisherFundedLLM ? "Guest · Gemini 3.5 Flash-Lite" : "Connect API Key";
        mDot.className = "agui-dot amber";
      }
    }
  }

  static bindThreadChrome() {
    const histBtn = document.querySelector("#thread-history-btn");
    const histPop = document.querySelector("#thread-history-popover");
    const newHeadBtn = document.querySelector("#new-chat-header-btn");
    const usageBtn = document.querySelector("#usage-meter-btn");
    const usagePop = document.querySelector("#usage-popover");

    const closeHistory = () => {
      if (histPop) histPop.hidden = true;
      histBtn?.setAttribute("aria-expanded", "false");
    };
    const closeUsage = () => {
      if (usagePop) usagePop.hidden = true;
      usageBtn?.setAttribute("aria-expanded", "false");
    };

    const drawHistory = () => {
      if (!histPop || !AssistantMount.threadStore) return;
      renderThreadHistoryPopover({
        menuEl: histPop,
        threads: AssistantMount.threadStore.list(),
        activeId: AssistantMount.threadStore.getActive()?.id,
        memoryStats: AssistantMount.threadStore.getMemoryStats(),
        ltmFacts: AssistantMount.threadStore.getLtmFacts(),
        onClearMemory: () => {
          AssistantMount.threadStore.clearLtm();
          if (AssistantMount.engine) {
            AssistantMount.engine.history = AssistantMount.threadStore.buildEngineHistory(AssistantMount.engine.history || []);
          }
          drawHistory();
          App.page?.notify?.("Cleared saved cross-thread memory");
        },
        onSwitch: (id) => {
          AssistantMount.stopActiveTurn({ silent: true });
          AssistantMount.threadStore.switchThread(id);
          AssistantMount.hydrateActiveThread();
          closeHistory();
        },
        onRename: (id, nextTitle) => {
          const updated = AssistantMount.threadStore.renameThread(id, nextTitle);
          if (updated && updated.id === AssistantMount.threadStore.getActive()?.id) {
            AssistantMount.syncThreadTitle(updated.title);
          }
          drawHistory();
        },
        onDelete: (id) => {
          AssistantMount.stopActiveTurn({ silent: true });
          AssistantMount.threadStore.deleteThread(id);
          AssistantMount.hydrateActiveThread();
          drawHistory();
        },
        onNew: () => {
          AssistantMount.startNewChat();
          closeHistory();
        },
      });
    };

    histBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      closeUsage();
      if (!histPop) return;
      const opening = histPop.hidden;
      if (opening) drawHistory();
      histPop.hidden = !opening;
      histBtn.setAttribute("aria-expanded", String(opening));
    });

    newHeadBtn?.addEventListener("click", () => {
      closeHistory();
      closeUsage();
      AssistantMount.startNewChat();
    });

    usageBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      closeHistory();
      if (!usagePop) return;
      const opening = usagePop.hidden;
      if (opening) {
        const stats = AssistantMount.threadStore?.computeSessionStats() || {};
        renderSessionUsagePopover({ menuEl: usagePop, stats });
      }
      usagePop.hidden = !opening;
      usageBtn.setAttribute("aria-expanded", String(opening));
    });

    document.addEventListener("click", (e) => {
      if (histPop && !histPop.hidden && !histPop.contains(e.target) && e.target !== histBtn && !histBtn?.contains?.(e.target)) {
        closeHistory();
      }
      if (usagePop && !usagePop.hidden && !usagePop.contains(e.target) && e.target !== usageBtn && !usageBtn?.contains?.(e.target)) {
        closeUsage();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeHistory();
        closeUsage();
      }
    });
  }

  static calculator(){
    if(App.page?.purchase?.snapshot()?.mode==="AI procurement"||App.page?.vendorTurn?.licensing)return;
    const page=App.page,m=page.engine.mandate;
    bundlePanel(AssistantMount.threadView,{buyer:true,id:m.trackId,seats:m.seats,lab:m.includeSandboxAddon,
      check:async args=>{
        page.recordConsent({peerOrigin:location.hostname==="127.0.0.1"||location.hostname==="localhost"?"http://127.0.0.1:8081":"https://skillforge-academy.pages.dev",peerLabel:"SkillForge MCP",requestText:JSON.stringify(args)},"allow");
        const started=performance.now();
        const r=await page.probeSkillForgeMcp(args);
        page.aguiBus.emitStateDelta({tool:"compute_bundle_quote",status:r.pass?"confirmed":"failed",durationMs:Math.round(performance.now()-started)});
        if(!r.pass)throw Error(r.detail);
        return r.detail;
      },
      apply:args=>{
        const r=page.stageShortlist(args);
        return r;
      }});
  }

  static async dispatchPrompt(text, coursePreview = null, interaction = undefined) {
    const prompt = String(text || "").trim();
    if (!prompt || AssistantMount.activeBusy) return;
    if (App.page?.blocked?.(prompt)) {
      App.page.notify("Keep private amounts and cost centers in the brief. Remove them from chat.");
      return;
    }

    AssistantMount.threadView?.appendUserMessage(prompt, coursePreview);
    const savedUser = AssistantMount.threadStore?.appendMessage({
      role: "user",
      text: prompt,
      course: coursePreview ? { title: coursePreview.title, image: coursePreview.image } : null,
    });
    if (savedUser) {
      AssistantMount.syncThreadTitle(AssistantMount.threadStore?.getActive()?.title);
    }

    const active = AssistantMount.vaultModal?.syncSelection();
    const engine = AssistantMount.engine;
    if (!engine) {
      AssistantMount.threadView?.appendAssistantCard({
        title: "Assistant Offline",
        tone: "info",
        html: `<p class="small" style="margin:0;">Deterministic deal math is active on the left. Reload when online to chat with the AI runtime.</p>`,
      });
      return;
    }

    if (!active && AssistantMount.needsKey(engine)) {
      const answer=/licens|hosting|qwen|gdpr/i.test(prompt)?"Open Check AI offers to compare signed terms without a model key.":App.page?.purchase?.localGuide(prompt)||"Connect a key to use chat.";
      AssistantMount.threadStore?.appendMessage({role:"assistant",raw:"Local guide - "+answer,ts:Date.now()});
      AssistantMount.threadView?.appendAssistantCard({
        title: "Local guide · no model",
        tone: "info",
        html: "<p>"+escapeHtml(answer)+"</p>",
      });
      AssistantMount.calculator();
      return;
    }

    if (active) {
      AssistantMount.syncEngineLlm(active);
    }

    const aguiBus = App.page?.aguiBus;
    const status = document.querySelector("#assistant-status");
    AssistantMount.partnerDeclined=false;
    // A generic question cannot authorize an agent to start a vendor workflow.
    App.page.vendorTurn={declined:false,licensing:/\b(ai|licens\w*|hosting|retention|gdpr|qwen|deploy\w*|procurement)\b/i.test(prompt),team:/\b(?:team|split|allocat\w*|across|managed labs?|both providers)\b/i.test(prompt),
      quote:/\b(?:quote\w*|supplier\w*|offer\w*|compare|providers?|live price\w*)\b/i.test(prompt)};
    const myEpoch = ++AssistantMount.turnEpoch;
    AssistantMount.activeBusy = true;
    AssistantMount.busyBar?.setBusy(true);
    if (status) status.textContent = "Working…";

    if (AssistantMount.threadStore) {
      engine.history = AssistantMount.threadStore.buildEngineHistory(engine.history || []);
    }

    aguiBus?.beginTurn(prompt);
    const frontSpec = engine.top?.network?.getAgentSpec?.(engine.top?.network?.findFrontMan?.());
    const sysChars = ((frontSpec?.instructions || "").length + (frontSpec?.command || "").length + 1612);
    const schemaApprox = (() => {
      try {
        return JSON.stringify([...(engine.actions?.entries?.values?.() || [])].map((a) => ({
          name: a.name, description: a.description, parameters: a.inputSchema,
        }))).length;
      } catch { return 0; }
    })();
    const histChars = (() => {
      try { return JSON.stringify(engine.history || []).length; } catch { return 0; }
    })();
    aguiBus?.setContextBaseline?.({ systemChars: sysChars, toolSchemaChars: schemaApprox, historyChars: histChars });
    AssistantMount.threadView?.beginWorking("Reviewing your deal request…");

    const flowSteps = new Map();
    let finalResult = null;
    let failedErr = null;

    try {
      const stream = engine.streamTurn(prompt, interaction ? { interaction } : {});
      AssistantMount.activeStream = stream;
      for await (const ev of stream) {
        if (myEpoch !== AssistantMount.turnEpoch) break;
        aguiBus?.ingestStreamEvent(ev);
        trackRun(flowSteps,ev);
        if (ev.type === "turn.completed") {
          finalResult = ev.result || null;
        } else if (ev.type === "turn.failed") {
          failedErr = new Error(ev.error || "Turn failed");
        }
      }
    } catch (err) {
      if (myEpoch === AssistantMount.turnEpoch) failedErr = err;
    }

    // Ignore stale completions after user clicked Stop generating or switched threads.
    if (myEpoch !== AssistantMount.turnEpoch) return;

    AssistantMount.activeBusy = false;
    AssistantMount.activeStream = null;
    AssistantMount.busyBar?.setBusy(false);

    if (failedErr) {
      const msg = String(failedErr.message || failedErr);
      const alreadyRendered = aguiBus?.events?.slice(-6)?.some((e) => e.type === "RUN_ERROR");
      let errCard = null;
      if (!alreadyRendered) {
        errCard = AssistantMount.threadView?.appendAssistantCard({
          title: "Turn Failed",
          tone: "error",
          html: `<p class="agui-err-text">${escapeHtml(msg)}</p>`,
        });
      } else {
        const cards = document.querySelectorAll("#agui-thread .agui-tone-error, #agui-thread .agui-card-error");
        errCard = cards.length ? cards[cards.length - 1] : null;
      }
      AssistantMount.attachTransientRetryButton(errCard, {
        errorMsg: msg,
        activeSelection: active,
        prompt,
        coursePreview,
        interaction,
      });
      if (status) status.textContent = "Error — try again";
      return;
    }

    const activeCourse = COURSES.find((c) => c.id === App.page?.engine?.mandate?.trackId) || COURSES[0];
    const activeModel = active?.modelId || engine.modelOverride || (engine.publisherFundedLLM?"Gemini 3.5 Flash-Lite":"ArbiterMesh AI");

    // Ensure non-streaming or mocked final text is rendered if not streamed via deltas.
    if (finalResult?.text) {
      const latest = AssistantMount.threadView?._getLatestAssistantEntry?.();
      if (!latest || latest.raw.trim().length === 0) {
        AssistantMount.threadView?.upsertAssistantText(
          `res_${finalResult.turnId || Date.now()}`,
          finalResult.text,
          { streaming: false, model: activeModel }
        );
      }
    }

    // Render CRUSE declarative presentation widgets (form, choice, table, chart, info, report, action).
    if (finalResult?.presentation && AssistantMount.renderPresentationFn) {
      try {
        const tempHost = document.createElement("div");
        const onCruseSubmit = async (submitText, data) => {
          if (data?.executeActions && engine.submitActions) {
            const receipts = await engine.submitActions({
              turnId: data.turnId,
              componentId: data.componentId,
              values: data.values || {},
            });
            if (!receipts) return false;
            AssistantMount.threadView?.appendAssistantCard({
              title: "Action Executed",
              tone: "success",
              html: `<p class="small" style="margin:0;">${escapeHtml(receipts.map((r) => `${r.action.split("#").pop()}: ${r.status}`).join(" · "))}</p>`,
            });
            return true;
          }
          void AssistantMount.dispatchPrompt(submitText, null, data);
          return true;
        };
        const surface = AssistantMount.renderPresentationFn(
          tempHost,
          finalResult.presentation,
          onCruseSubmit,
          finalResult.turnId
        );
        if (surface) AssistantMount.threadView?.appendPresentation(surface);
      } catch (err) {
        console.warn("CRUSE presentation render skipped", err);
      }
    }

    // Plain-English shield chip if upstream returned private context tokens (deduped against live bus card).
    const pd = finalResult?.privateData;
    const privateKeys = Array.isArray(pd)
      ? pd.map((item) => (typeof item === "string" ? item : (item?.key || item?.name || ""))).filter(Boolean)
      : (pd && typeof pd === "object" ? Object.keys(pd) : []);
    const shieldAlreadyShown = aguiBus?.events?.slice(-14)?.some((e) => e.type === "REASONING_ENCRYPTED_VALUE");
    if (privateKeys.length && !shieldAlreadyShown) {
      AssistantMount.threadView?.appendAssistantCard({
        title: "Private Budget Shield",
        tone: "shield",
        html: `<p class="agui-shield-copy">Your private budget and mandate tokens stayed local in this browser.</p><div class="agui-shield-pills">${privateKeys.map((k) => `<span class="agui-shield-pill mono">${escapeHtml(k)}</span>`).join("")}</div>`,
      });
    }

    const stats = aguiBus?.getLastTurnTelemetry?.() || aguiBus?.finalizeTurnTelemetry?.({ model: activeModel }) || null;
    const followUps = App.page.vendorTurn?.licensing?["Explain the licensing checks","What needs human review before deployment?"]:extractFollowUps(finalResult, activeCourse, AssistantMount.sampleQueries);
    AssistantMount.threadView?.finishTurn(stats, followUps);
    if(finalResult && !finalResult.presentation && /seat|quote|price|cost|bundle|compare|deal/i.test(prompt)) AssistantMount.calculator();

    const latestEntry = AssistantMount.threadView?._getLatestAssistantEntry?.();
    if (AssistantMount.threadStore) {
      AssistantMount.threadStore.appendMessage({
        id: latestEntry?.id,
        role: "assistant",
        raw: latestEntry?.raw || finalResult?.text || "",
        model: String(activeModel).replace(/^models\//, ""),
        stats,
        followUps,
      });
      if (flowSteps.size) AssistantMount.threadStore.setFlowSteps([...flowSteps.values()]);
      AssistantMount.threadStore.setFollowUps(followUps);
      AssistantMount.threadStore.setRuntimeHistory(engine.history || []);
    }

    if (status) {
      status.textContent = active
        ? `${active.providerLabel} · ${active.modelId.replace(/^models\//, "")}`
        : "Ready";
    }
  }

  static bindComposer() {
    const input = document.querySelector("#ns-input");
    const sendBtn = document.querySelector("#ns-send");
    const newBtn = document.querySelector("#new-chat-btn");
    const pickerBtn = document.querySelector("#model-picker-btn");
    const popover = document.querySelector("#model-popover");

    const send = () => {
      if (AssistantMount.activeBusy) return;
      const val = input?.value || "";
      if (!val.trim()) return;
      void AssistantMount.dispatchPrompt(val);
      if (input) { input.value = ""; input.style.height = "auto"; }
    };
    sendBtn?.addEventListener("click", send);
    input?.addEventListener("keydown", (e) => {
      const sends = AssistantMount.enterKey
        ? AssistantMount.enterKey.sendsMessage(e)
        : (e.key === "Enter" && !e.isComposing && e.keyCode !== 229);
      if (sends && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    });
    input?.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(130, input.scrollHeight)}px`;
    });
    newBtn?.addEventListener("click", () => AssistantMount.startNewChat());

    const welcome = document.querySelector("#ai-welcome");
    if (welcome && typeof welcome.querySelectorAll === "function") {
      welcome.querySelectorAll(".chip-btn").forEach((btn) => {
        btn.addEventListener("click", () => void AssistantMount.dispatchPrompt(btn.getAttribute("data-prompt")));
      });
    }

    pickerBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!popover) return;
      const opening = popover.hidden;
      if (opening) {
        renderModelPickerPopover({
          menuEl: popover,
          vault: loadProviderVault(),
          onSelect: (sel) => {
            AssistantMount.vaultModal?.setSelection(sel);
            popover.hidden = true;
            pickerBtn.setAttribute("aria-expanded", "false");
            AssistantMount.syncModelUi();
          },
          onManageKeys: () => {
            popover.hidden = true;
            pickerBtn.setAttribute("aria-expanded", "false");
            AssistantMount.vaultModal?.open();
          },
        });
      }
      popover.hidden = !opening;
      pickerBtn.setAttribute("aria-expanded", String(opening));
    });

    document.addEventListener("click", (e) => {
      if (popover && !popover.hidden && !popover.contains(e.target) && e.target !== pickerBtn && !pickerBtn?.contains?.(e.target)) {
        popover.hidden = true;
        pickerBtn?.setAttribute("aria-expanded", "false");
      }
    });
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static openNativeConsentDialog({ peerLabel, info, estDisplay }) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "assistant-review";
      dialog.setAttribute("role", "alertdialog");
      dialog.setAttribute("aria-modal", "true");
      const reqPreview = String(info?.requestText || "").slice(0, 260);
      dialog.innerHTML = `
        <h3>Contact ${escapeHtml(peerLabel)}?</h3>
        <p>Cross-origin read-only discovery via Open Agentic Web consent boundary.</p>
        <dl class="review-grid">
          <dt>Partner Origin</dt><dd>${escapeHtml(info?.peerOrigin || "unknown")}</dd>
          <dt>Est. Usage</dt><dd>${escapeHtml(estDisplay)}</dd>
          <dt>Private Budget</dt><dd>Kept local (redacted)</dd>
          ${reqPreview ? `<dt>Request Preview</dt><dd class="mono">${escapeHtml(reqPreview)}</dd>` : ""}
        </dl>
        <div class="review-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-d="decline">Decline</button>
          <button type="button" class="btn btn-primary btn-sm" data-d="allow">Allow</button>
        </div>
      `;
      let settled = false;
      const done = (decision) => {
        if (settled) return;
        settled = true;
        try { dialog.close?.(); } catch {}
        dialog.remove?.();
        resolve(decision);
      };
      dialog.querySelector('[data-d="decline"]')?.addEventListener("click", () => done("decline"));
      dialog.querySelector('[data-d="always"]')?.addEventListener("click", () => done("always"));
      dialog.querySelector('[data-d="allow"]')?.addEventListener("click", () => done("allow"));
      dialog.addEventListener("cancel", (e) => { e.preventDefault(); done("decline"); });
      document.body.appendChild(dialog);
      dialog.showModal?.();
    });
  }

  static openNativeReviewDialog({ title, sentence, details = [], confirmLabel = "Confirm", declineLabel = "Decline" }) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "assistant-review";
      dialog.setAttribute("role", "alertdialog");
      dialog.setAttribute("aria-modal", "true");
      dialog.innerHTML = `
        <h3>${escapeHtml(title)}</h3>
        ${sentence ? `<p>${escapeHtml(sentence)}</p>` : ""}
        <dl class="review-grid">
          ${details.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join("")}
        </dl>
        <div class="review-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-d="decline">${escapeHtml(declineLabel)}</button>
          <button type="button" class="btn btn-primary btn-sm" data-d="allow">${escapeHtml(confirmLabel)}</button>
        </div>
      `;
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        try { dialog.close?.(); } catch {}
        dialog.remove?.();
        resolve(ok);
      };
      dialog.querySelector('[data-d="decline"]')?.addEventListener("click", () => done(false));
      dialog.querySelector('[data-d="allow"]')?.addEventListener("click", () => done(true));
      dialog.addEventListener("cancel", (e) => { e.preventDefault(); done(false); });
      document.body.appendChild(dialog);
      dialog.showModal?.();
    });
  }

  /**
   * Cross-origin peer/MCP consent gate.
   * MUST ALWAYS return exact string literals: "allow" | "always" | "decline".
   */
  static async consent(info) {
    if(AssistantMount.partnerDeclined||App.page?.vendorTurn?.declined)return "decline";
    if (App.page?.blocked?.(info?.requestText || "",true)) return "decline";
    const peerLabel = formatPeerLabel(info);
    const estDisplay = formatConsentEstimate(info);
    const enrichedInfo = { ...info, peerLabel };



    const reqPreview = String(info?.requestText || "").slice(0, 220);
    if (AssistantMount.threadView && AssistantMount.isPanelVisible()) {
      const rows = [
        ["Partner Origin", info?.peerOrigin || "unknown"],
        ["Est. Usage", estDisplay],
        ["Private Budget", "Kept local (redacted)"],
      ];
      if (reqPreview) rows.push(["Request Preview", reqPreview]);
      const decision = await AssistantMount.threadView.appendHitlGate({
        title: `Contact ${peerLabel}?`,
        subtitle: "Cross-origin read-only discovery via Open Agentic Web consent boundary.",
        rows,
        confirmLabel: "Allow",

        declineLabel: "Decline",
        returnStringDecision: true,
      });
      const safeDecision = decision === "always" ? "always" : decision === "allow" ? "allow" : "decline";
      AssistantMount.recordPartnerDecision(enrichedInfo, safeDecision);
      return safeDecision;
    }

    const decision = await AssistantMount.openNativeConsentDialog({ peerLabel, info: enrichedInfo, estDisplay });
    const safeDecision = decision === "always" ? "always" : decision === "allow" ? "allow" : "decline";
    AssistantMount.recordPartnerDecision(enrichedInfo, safeDecision);
    return safeDecision;
  }

  static recordPartnerDecision(info,decision) {
    App.page?.recordConsent(info,decision);
    if(decision!=="decline") return;
    AssistantMount.partnerDeclined=true;
    if(App.page?.vendorTurn)App.page.vendorTurn.declined=true;
    const message="You declined the partner request. The requested details were not sent.";
    AssistantMount.threadView?.appendAssistantCard({title:"Request declined",tone:"info",html:"<p>"+message+"</p>"});
    AssistantMount.threadStore?.appendMessage({role:"assistant",raw:message,ts:Date.now()});
  }

  static dialogContent(item) {
    const copy = AssistantMount.DIALOGS[item.action];
    const args = item.arguments || {};
    const check = App.page ? App.page.checkCommit(args) : { ok: false, reason: "Page not initialized." };
    if (!check.ok) return { refusal: check.reason };
    const offer = check.offer;
    const details = [
      ["Provider", offer.vendor],
      ["Bundle", offer.title],

      ["Cohort",offer.cohortDate||"See brief"],["Seats",String(App.page.engine.mandate.seats)],["Lab",offer.includeSandboxAddon?"Included":"Excluded"],
      ["Vendor Ask", offer.askDisplay],
      ["Supplier total", formatUsd(offer.settledPriceCents)],
      ["Private Budget", "Kept local (redacted)"],
      ["Delivery SLA", `${offer.deliveryDays} days`],
      ["License", offer.license],
    ];
    if (args.expectedVersion !== undefined) details.push(["Version Lock", String(args.expectedVersion)]);
    return {
      copy,
      action: item.action,
      arguments: args,
      details,
    };
  }

  static async review(items) {
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" requires its own single confirmation.`);
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) throw new Error(content.refusal);
      if (AssistantMount.threadView && AssistantMount.isPanelVisible()) {
        return AssistantMount.threadView.appendHitlGate({
          title: content.copy.title,
          subtitle: content.copy.sentence,
          rows: content.details,
          confirmLabel: content.copy.confirm,
          declineLabel: content.copy.decline,
          returnStringDecision: false,
        });
      }
      return AssistantMount.openNativeReviewDialog({
        title: content.copy.title,
        sentence: content.copy.sentence,
        details: content.details,
        confirmLabel: content.copy.confirm,
        declineLabel: content.copy.decline,
      });
    }

    const details = items.flatMap((it, i) => [
      [`Action ${i + 1}`, `${it.action} (${it.origin || pageOrigin})`],
      ["Details", JSON.stringify(it.arguments || {})],
    ]);
    return AssistantMount.openNativeReviewDialog({
      title: `Confirm ${items.length} website action(s)?`,
      sentence: "Review the action details carefully before continuing.",
      details,
      confirmLabel: "Confirm",
      declineLabel: "Decline",
    });
  }
}

if(typeof document!=="undefined"){
  const boot=()=>{
    const ready=AssistantMount.start();
    document.addEventListener("submit",async event=>{
      const form=event.target;
      if(!form.matches?.(".quick-ask"))return;
      event.preventDefault();
      const field=form.querySelector("input"), prompt=field.value.trim();
      if(!prompt || AssistantMount.activeBusy)return;
      const submit=form.querySelector("button");submit.disabled=true;
      try {
        await ready;
        AssistantMount.openPanel();
        field.value="";
        await AssistantMount.dispatchPrompt(prompt);
      } finally {submit.disabled=false;}
    });
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});
  else boot();
}
