import {bundlePanel,trackRun} from "./vendor/ag-ui-kit/bundle-panel.mjs";
import { Engine, TraceBus } from "./runtime/index.js";
import { OtariConnect } from "./runtime/otari-connect.js";
import { OpenRouterConnect } from "./runtime/openrouter-connect.js";
import { getSelectedByokProfile, loadByokStore, loadTabByokSetup, saveTabByokSetup } from "./runtime/byok.js";
import { EnterKey } from "./runtime/enter-key.js";
import { renderPresentation } from "./runtime/ui.js";
import { LlmClient } from "./runtime/llm.js";
import { App } from "./app.js";
import { COURSES, TRACKS, formatUsd, computePublicQuote } from "./catalog.js";
import {
  AgUiEventBus,
  AgUiThreadView,
  createThreadStore,
  getActiveSelection,
  humanizeStepLabel,
  listReadyOptions,
  loadProviderVault,
  mountBusyComposerBar,
  mountNeuralOrb,
  mountVaultModal,
  renderModelPickerPopover,
  renderSessionUsagePopover,
  renderThreadHistoryPopover,
} from "./vendor/ag-ui-kit/index.mjs";

const MODE_KEY = "sf-agent-mode-v5";
const THREAD_STORE_KEY = "sf-threads-v1";
const RELAY_ORIGIN = "https://arbitermesh-desk.pages.dev";

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripKeyFromUrl() {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  try {
    const params = new URLSearchParams(location.search);
    if (!params.has("key")) return;
    params.delete("key");
    const qs = params.toString();
    history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`);
  } catch {}
}

/**
 * Headless Neuro SAN runtime bridge behind SkillForge Academy's flagship
 * floating AG-UI Copilot Drawer: zero visible runtime console, multi-thread
 * persistence, native `streamTurn()`, turn-epoch Stop control, CRUSE widgets,
 * telemetry popovers, and PKCE + multi-key provider vault.
 */
export class AssistantMount {
  static DIALOGS = {
    reserve_cohort_seat: {
      title: "Reserve this cohort hold?",
      sentence: "Confirming places a cohort seat hold on SkillForge Academy with the details below.",
      confirm: "Reserve cohort hold",
      decline: "Keep browsing",
    },
  };

  static engine = null;
  static defaultReview = null;
  static aguiBus = null;
  static threadView = null;
  static threadStore = null;
  static busyBar = null;
  static drawerOrb = null;
  static vaultModal = null;
  static enterKey = null;
  static renderPresentationFn = null;

  static autonomyMode = "assisted"; // "assisted" | "auto"
  static turnEpoch = 0;
  static activeStream = null;
  static isBusy = false;
  static activeCourseContext = null;
  static pendingVaultOpen = false;

  static attachTransientRetryButton(cardEl, { errorMsg, activeSelection, prompt, coursePreview, options }) {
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
      AssistantMount.syncModelPill();
      void AssistantMount.dispatchPrompt(prompt, coursePreview, options);
    });
    cardEl.appendChild(btn);
  }

  static async start() {
    if (typeof window === "undefined") return null;
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;

    try {
      const savedMode = globalThis.localStorage?.getItem?.(MODE_KEY);
      if (savedMode === "auto" || savedMode === "assisted") {
        AssistantMount.autonomyMode = savedMode;
      }
    } catch {}

    AssistantMount.threadStore = createThreadStore({
      storageKey: THREAD_STORE_KEY,
      defaultTitle: "New chat",
    });

    AssistantMount.populateWelcomeCopy();
    AssistantMount.bindDrawerShell();
    AssistantMount.bindModeToggle();
    mountNeuralOrb(document.querySelector("#sf-hero-orb"), { size: 112, state: "idle" });
    AssistantMount.drawerOrb = mountNeuralOrb(document.querySelector("#sf-drawer-orb"), { size: 24, state: "idle" });

    AssistantMount.aguiBus = new AgUiEventBus({ frontAgent: "skillforge_concierge" });
    AssistantMount.threadView = new AgUiThreadView({
      container: document.querySelector("#sf-agui-thread"),
      eventBus: AssistantMount.aguiBus,
      assistantName: "SkillForge AI",
      onOrbState: (s) => AssistantMount.drawerOrb?.setState(s),
      onWelcomeToggle: (show) => {
        const w = document.querySelector("#sf-drawer-welcome");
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
      container: document.querySelector("#sf-composer-shell") || document.querySelector("#sf-composer-wrap"),
      sendBtn: document.querySelector("#ns-send"),
      onStop: () => AssistantMount.stopActiveTurn(),
    });

    // Wire Ask AI buttons on cards and modal + Hero Ask Copilot button
    if (App.page) {
      App.page.onAskCourse = (course) => {
        AssistantMount.activeCourseContext = course;
        AssistantMount.setDrawerOpen(true);
        const seats = App.page?.seats || 2;
        const prompt = `Tell me about "${course.title}" (${course.group}, ${course.difficulty}, ${course.durationHours}h, ${course.license}) and quote ${seats} seat(s) with the 30-day cloud sandbox.`;
        void AssistantMount.dispatchPrompt(prompt, { title: course.title, image: course.image });
      };
    }


    // Hydrate saved active thread immediately before network/engine boot.
    AssistantMount.hydrateActiveThread();
    AssistantMount.bindThreadControls();
    AssistantMount.bindComposer();
    AssistantMount.syncModelPill();

    try {

      AssistantMount.LlmClientCtor = LlmClient;

      AssistantMount.enterKey = EnterKey;
      AssistantMount.renderPresentationFn = renderPresentation;

      const connect = (await OpenRouterConnect.finish()) || (await OtariConnect.finish());
      stripKeyFromUrl();

      const savedProfile = getSelectedByokProfile();
      const tabSetup = loadTabByokSetup(savedProfile);

      // Mount vault before engine.loadTop() so API Key works immediately on slow networks.
      AssistantMount.vaultModal = mountVaultModal({
        getEngine: () => AssistantMount.engine,
        relayOrigin: RELAY_ORIGIN,
        otariConnect: OtariConnect,
        openrouterConnect: OpenRouterConnect,
        byok: { loadByokStore, getSelectedByokProfile, loadTabByokSetup, saveTabByokSetup },
        siteName: "SkillForge Academy",
        onActivated: () => AssistantMount.setDrawerOpen(true),
        onRuntimeSync: ({ key, router, model, label }) => {
          AssistantMount.syncEngineLlm({ apiKey: key, router, modelId: model });
          if (status) status.textContent = `${label} · ${model.replace(/^models\//, "")}`;
          AssistantMount.syncModelPill();
        },
        onVaultChange: () => AssistantMount.syncModelPill(),
        onNotify: (msg) => App.page?.notify(msg),
      });

      if (connect?.status === "connected") {
        AssistantMount.vaultModal.syncFromByok({ setActive: true });
      }
      AssistantMount.vaultModal.syncSelection();
      AssistantMount.syncModelPill();
      if (AssistantMount.pendingVaultOpen) {
        AssistantMount.pendingVaultOpen = false;
        AssistantMount.vaultModal.open();
      }

      const trace = new TraceBus();
      const engine = new Engine({
        originUrl: siteBase,
        trace,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
        byokKey: tabSetup.key,
        routerOverride: tabSetup.router,
        modelOverride: tabSetup.model,
      });
      engine.modelOverride = tabSetup.model;

      await engine.loadTop();
      AssistantMount.guestRouter = engine.top?.manifest?.llm_router?.publisher_funded ? engine.top.manifest.llm_router.base_url : null;
      if (typeof window !== "undefined") window.__nsweb = { engine, trace };

      AssistantMount.engine = engine;
      AssistantMount.defaultReview = engine.onActionConfirm;
      engine.onActionConfirm = AssistantMount.review;
      engine.onConsent = AssistantMount.consent;
      AssistantMount.aguiBus.attachTraceBus(engine.trace);

      // Restore runtime history from active persisted thread.
      const activeThread = AssistantMount.threadStore?.getActive();
      if (Array.isArray(activeThread?.runtimeHistory) && activeThread.runtimeHistory.length) {
        engine.history = [...activeThread.runtimeHistory];
      }

      AssistantMount.vaultModal.syncSelection();
      AssistantMount.syncModelPill();

      const needsKey = AssistantMount.needsKey(engine);
      if (status) {
        status.textContent = needsKey
          ? "Connect Gemini, Otari, or any key"
          : `SkillForge AI · ${COURSES.length} tracks ready`;
      }
      return engine;
    } catch (err) {
      if (status) status.textContent = "Catalog active · Copilot offline";
      console.error("SkillForge assistant boot failed", err);
      return null;
    }
  }

  static populateWelcomeCopy() {
    if(document.documentElement.classList.contains("procure")){
     document.querySelector("#sf-drawer-welcome h3").textContent="Ask about the offer";
     document.querySelector("#sf-welcome-desc").textContent="Compare published AI service terms. Keep confidential project details out of chat.";
     const input=document.querySelector("#ns-input");if(input)input.placeholder="Ask about AI terms…";
     return;
    }
    const count = COURSES.length;
    const desc = document.querySelector("#sf-welcome-desc");
    if (desc) {
      desc.textContent = `Compare all ${count} courses, calculate team discounts, verify open licenses, or reserve a cohort hold.`;
    }
    const chipsEl = document.querySelector("#sf-welcome-chips");
    if (!chipsEl) return;
    chipsEl.innerHTML = "";
    const prompts = [
      {
        label: `Compare ${count} courses`,
        prompt: `Recommend the top 3 SkillForge Academy courses from your ${count}-course catalog for a multi-agent engineering team.`,
      },
      {
        label: "Quote 4 seats",
        prompt: "Quote 4 seats of the Neuro SAN & Multi-Agent Systems Bootcamp with the 30-day cloud sandbox.",
      },
      {
        label: "Check licenses",
        prompt: "Which courses use MIT or Apache-2.0 attribution licenses?",
      },
    ];
    for (const item of prompts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn";
      btn.textContent = item.label;
      btn.setAttribute("data-prompt", item.prompt);
      btn.addEventListener("click", () => {
        void AssistantMount.dispatchPrompt(item.prompt);
      });
      chipsEl.appendChild(btn);
    }
  }

  static setDrawerOpen(open) {
    const drawer = document.querySelector("#sf-copilot-drawer");
    const backdrop = document.querySelector("#sf-copilot-backdrop");
    const fab = document.querySelector("#sf-copilot-fab");
    if (!drawer) return;
    drawer.hidden = !open;
    drawer.classList?.toggle?.("open", open);
    drawer.setAttribute?.("aria-hidden", String(!open));
    if (backdrop) backdrop.hidden = !open;
    fab?.setAttribute?.("aria-expanded", String(open));
    if (open) document.querySelector("#ns-input")?.focus?.();
  }

  static bindDrawerShell() {
    const drawer = document.querySelector("#sf-copilot-drawer");
    const backdrop = document.querySelector("#sf-copilot-backdrop");
    const fab = document.querySelector("#sf-copilot-fab");
    const headerBtn = document.querySelector("#sf-header-copilot-btn");
    const closeBtn = document.querySelector("#sf-drawer-close");
    const vaultBtn = document.querySelector("#sf-vault-btn");

    fab?.addEventListener("click", () => AssistantMount.setDrawerOpen(true));
    headerBtn?.addEventListener("click", () => AssistantMount.setDrawerOpen(true));
    closeBtn?.addEventListener("click", () => AssistantMount.setDrawerOpen(false));
    backdrop?.addEventListener("click", () => AssistantMount.setDrawerOpen(false));
    vaultBtn?.addEventListener("click", () => {
      if (AssistantMount.vaultModal) {
        AssistantMount.vaultModal.open();
      } else {
        AssistantMount.pendingVaultOpen = true;
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!drawer?.classList?.contains?.("open")) return;
      // Cancel an active inline HITL card via its Decline button before closing drawer.
      const declineBtn = drawer.querySelector?.('.agui-hitl-card button[data-d="decline"]:not(:disabled)');
      if (declineBtn) {
        declineBtn.click();
        return;
      }
      AssistantMount.setDrawerOpen(false);
    });
  }

  static bindModeToggle() {
    const btnAssisted = document.querySelector("#sf-mode-assisted");
    const btnAuto = document.querySelector("#sf-mode-auto");
    const apply = (mode) => {
      AssistantMount.autonomyMode = mode;
      try { globalThis.localStorage?.setItem?.(MODE_KEY, mode); } catch {}
      btnAssisted?.classList?.toggle?.("active", mode === "assisted");
      btnAuto?.classList?.toggle?.("active", mode === "auto");
    };
    apply(AssistantMount.autonomyMode);
    btnAssisted?.addEventListener("click", () => {
      apply("assisted");
      App.page?.notify("Assisted mode: asks before partner requests");
    });
    btnAuto?.addEventListener("click", () => {
      apply("auto");
      App.page?.notify("Auto Scout mode: auto-allows read-only discovery");
    });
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

  static syncThreadTitle() {
    const titleEl = document.querySelector("#sf-thread-title");
    const active = AssistantMount.threadStore?.getActive();
    if (titleEl) titleEl.textContent = active?.title || "New chat";
  }

  static hydrateActiveThread() {
    const active = AssistantMount.threadStore?.getActive();
    AssistantMount.syncThreadTitle();
    if (active) {
      AssistantMount.threadView?.hydrateThread(active);
      if (AssistantMount.engine) {
        AssistantMount.engine.history = AssistantMount.threadStore
          ? AssistantMount.threadStore.buildEngineHistory(Array.isArray(active.runtimeHistory) ? active.runtimeHistory : [])
          : (Array.isArray(active.runtimeHistory) ? [...active.runtimeHistory] : []);
      }
    }
  }

  static startNewChat() {
    if (AssistantMount.isBusy) AssistantMount.stopActiveTurn();
    AssistantMount.activeCourseContext = null;
    AssistantMount.threadStore?.createThread("New chat");
    AssistantMount.engine?.resetHistory?.();
    if (AssistantMount.engine && AssistantMount.threadStore) {
      AssistantMount.engine.history = AssistantMount.threadStore.buildEngineHistory([]);
    }
    AssistantMount.threadView?.clear();
    AssistantMount.syncThreadTitle();
    const pop = document.querySelector("#sf-thread-popover");
    if (pop) pop.hidden = true;
    document.querySelector("#sf-thread-history-btn")?.setAttribute?.("aria-expanded", "false");
    document.querySelector("#ns-input")?.focus?.();
  }

  static bindThreadControls() {
    const histBtn = document.querySelector("#sf-thread-history-btn");
    const popWrap = document.querySelector("#sf-thread-popover");
    const headerNewBtn = document.querySelector("#sf-header-new-chat-btn");

    const closePop = () => {
      if (popWrap) popWrap.hidden = true;
      histBtn?.setAttribute?.("aria-expanded", "false");
    };

    const openPop = () => {
      if (!popWrap || !AssistantMount.threadStore) return;
      const store = AssistantMount.threadStore;
      const render = () => {
        renderThreadHistoryPopover({
          menuEl: popWrap,
          threads: store.list(),
          activeId: store.getActive()?.id || null,
          memoryStats: store.getMemoryStats(),
          ltmFacts: store.getLtmFacts(),
          onClearMemory: () => {
            store.clearLtm();
            if (AssistantMount.engine) {
              AssistantMount.engine.history = store.buildEngineHistory(AssistantMount.engine.history || []);
            }
            render();
            App.page?.notify?.("Cleared saved cross-thread memory");
          },
          onSwitch: (id) => {
            if (AssistantMount.isBusy) AssistantMount.stopActiveTurn();
            store.switchThread(id);
            AssistantMount.hydrateActiveThread();
            closePop();
          },
          onRename: (id, nextTitle) => {
            store.renameThread(id, nextTitle);
            AssistantMount.syncThreadTitle();
            render();
          },
          onDelete: (id) => {
            store.deleteThread(id);
            AssistantMount.hydrateActiveThread();
            render();
          },
          onNew: () => {
            AssistantMount.startNewChat();
          },
        });
      };
      render();
      popWrap.hidden = false;
      histBtn?.setAttribute?.("aria-expanded", "true");
    };

    histBtn?.addEventListener("click", (e) => {
      e.stopPropagation?.();
      if (popWrap?.hidden) openPop();
      else closePop();
    });
    headerNewBtn?.addEventListener("click", () => AssistantMount.startNewChat());

    document.addEventListener("click", (e) => {
      if (popWrap && !popWrap.hidden && !popWrap.contains?.(e.target) && e.target !== histBtn && !histBtn?.contains?.(e.target)) {
        closePop();
      }
    });
  }

  static syncModelPill() {
    const vault = loadProviderVault();
    const active = getActiveSelection(vault);
    const readyCount = listReadyOptions(vault).length;

    const labelEl = document.querySelector("#sf-model-label");
    const dotEl = document.querySelector("#sf-model-dot");
    if (labelEl && dotEl) {
      if (active) {
        const short = active.modelId.replace(/^models\//, "");
        labelEl.textContent = vault.mode === "auto" ? `Auto · ${short}` : `${active.providerLabel} · ${short}`;
        dotEl.className = "agui-dot emerald";
      } else {
        labelEl.textContent = AssistantMount.engine?.publisherFundedLLM ? "Guest · Gemini 3.5 Flash-Lite" : "Connect API Key";
        dotEl.className = "agui-dot amber";
      }
    }

    const vaultDot = document.querySelector("#sf-vault-dot");
    const vaultBtn = document.querySelector("#sf-vault-btn");
    if (vaultDot) vaultDot.className = `agui-dot ${readyCount ? "emerald" : "amber"}`;
    if (vaultBtn) {
      vaultBtn.title = readyCount
        ? `${readyCount} provider key(s) configured — open API Key Settings`
        : "Manage API key and live models";
    }
  }

  static buildFollowUps(finalResult) {
    if(document.documentElement.classList.contains("procure"))return ["Which terms need human review?","Explain the monthly AI service fees."];
    const metaQueries = AssistantMount.engine?.top?.network?.metadata?.()?.sample_queries;
    const chips = [];
    const activeCourse = AssistantMount.activeCourseContext || COURSES.find((c) => c.id === App.page?.selectedTrackId);

    if (activeCourse && !document.documentElement.classList.contains("procure")) {
      chips.push(`Quote 5 seats of ${activeCourse.title} with the 30-day cloud sandbox.`);
    }
    if (Array.isArray(metaQueries)) {
      for (const q of metaQueries) {
        if (chips.length >= 3) break;
        if (typeof q === "string" && !chips.includes(q)) chips.push(q);
      }
    }
    if (!chips.length) {
      chips.push("Which courses use MIT or Apache-2.0 attribution licenses?");
      chips.push("Compare your top 2 multi-agent courses for a team of 4.");
    }
    void finalResult;
    return chips.slice(0, 3);
  }

  static stopActiveTurn() {
    if (!AssistantMount.isBusy) return;
    AssistantMount.turnEpoch += 1;
    AssistantMount.activeStream = null;
    AssistantMount.isBusy = false;
    // Resolve any pending HITL consent/confirmation gate so engine.consentTail never stalls.
    document.querySelectorAll('#sf-agui-thread .agui-hitl-card button[data-d="decline"]:not(:disabled)').forEach((btn) => btn.click());
    AssistantMount.busyBar?.setBusy(false);
    AssistantMount.threadView?.markStopped();

    const latest = AssistantMount.threadView?._getLatestAssistantEntry?.();
    const partial = latest?.raw?.trim?.() || "";
    const activeModel = AssistantMount.currentModelLabel();
    AssistantMount.threadStore?.appendMessage({
      role: "assistant",
      raw: partial,
      model: activeModel,
      stopped: true,
      ts: Date.now(),
    });
    if (AssistantMount.engine?.history) {
      AssistantMount.threadStore?.setRuntimeHistory(AssistantMount.engine.history);
    }
    const status = document.querySelector("#assistant-status");
    if (status) status.textContent = "Generation stopped";
  }

  static currentModelLabel() {
    const vault = loadProviderVault();
    const active = getActiveSelection(vault);
    if(!active?.modelId && AssistantMount.engine?.publisherFundedLLM)return "Gemini 3.5 Flash-Lite";
    if (active?.modelId) return active.modelId.replace(/^models\//, "");
    return "SkillForge AI";
  }

  static calculator(id=App.page.selectedTrackId,seats=App.page.seats,lab=App.page.includeSandboxAddon){
    if(document.documentElement.classList.contains("procure"))return;
    bundlePanel(AssistantMount.threadView,{id,seats,lab,apply:args=>{
      const r=App.page.selectTrack(args);
      if(r.ok){AssistantMount.setDrawerOpen(false);App.page.openCourseModal(args.trackId);}
      return r;
    }});
  }

  static async dispatchPrompt(text, coursePreview = null, options = {}) {
    const prompt = String(text || "").trim();
    if (!prompt) return;

    // Allow mid-turn steering when a stream is already executing.
    if (AssistantMount.isBusy) {
      const steered = AssistantMount.activeStream?.steer?.(prompt);
      if (steered) {
        App.page?.notify("Guidance sent to active turn");
      }
      return;
    }

    const activeSelection = AssistantMount.vaultModal?.syncSelection();
    const engine = AssistantMount.engine;
    const status = document.querySelector("#assistant-status");

    AssistantMount.threadView?.appendUserMessage(prompt, coursePreview);
    AssistantMount.threadStore?.appendMessage({
      role: "user",
      text: prompt,
      course: coursePreview ? { title: coursePreview.title, image: coursePreview.image } : null,
      ts: Date.now(),
    });
    AssistantMount.syncThreadTitle();

    if (!engine) {
      AssistantMount.threadView?.appendAssistantCard({
        title: "Copilot Unavailable",
        tone: "error",
        html: `<p class="small" style="margin:0;">The browser agent engine is still initializing or offline. Course browsing and bundle checkout remain active.</p>`,
      });
      return;
    }

    if (!activeSelection && AssistantMount.needsKey(engine)) {
      const page=App.page;
      if(document.documentElement.classList.contains("procure")){AssistantMount.threadView?.appendAssistantCard({title:"Local guide",html:"<p>Select an offer to review its terms. Check both suppliers in Desk for a policy comparison.</p>"});return;}
      const course=COURSES.find(c=>prompt.toLowerCase().includes(c.title.toLowerCase())) || COURSES.find(c=>c.id===page.selectedTrackId);
      const seats=Number(prompt.match(/\b(\d+)\s*(?:seats?|people|learners?)/i)?.[1] || page.seats);
      const lab=/without|own lab/i.test(prompt)?false:/sandbox|cloud lab/i.test(prompt)||page.includeSandboxAddon;
      const estimate=computePublicQuote(course.id,seats,lab);
      const answer=/recommend|which courses|top 3/i.test(prompt)
        ? COURSES.filter(c=>!/MIT|Apache/i.test(prompt)||/MIT|Apache/.test(c.license)).sort((a,b)=>b.rating-a.rating).slice(0,3).map(c=>c.title+' ('+c.license+', '+formatUsd(c.askCents)+'/seat)').join(' / ')
        : estimate.ok?course.title+' - '+seats+' seat(s) '+(lab?'with lab':'without lab')+' for '+estimate.quote.askDisplay+'. '+course.license+'. Check availability in course details.':estimate.reason;
      AssistantMount.threadStore?.appendMessage({role:"assistant",raw:"Local catalog guide - "+answer,ts:Date.now()});
      const card = AssistantMount.threadView?.appendAssistantCard({
        title: "Local catalog guide",
        tone: "info",
        html: "<p>"+escapeHtml(answer)+"</p><p>Catalog preview only. Connect a model for live chat.</p>",
      });
      if (card) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-primary btn-xs";
        btn.textContent = "Open API Key Settings";
        btn.addEventListener("click", () => AssistantMount.vaultModal?.open());
        card.appendChild(btn);
      }
      AssistantMount.calculator(course.id,seats,lab);
      return;
    }

    if (activeSelection) {
      AssistantMount.syncEngineLlm(activeSelection);
    }

    const myEpoch = ++AssistantMount.turnEpoch;
    const activeModel = AssistantMount.currentModelLabel();
    const flowSteps = new Map();
    let streamedText = "";
    let finalResult = null;
    let turnError = null;
    let sawPrivateEvent = false;

    const tracePrivacyListener = (e) => {
      if (myEpoch !== AssistantMount.turnEpoch) return;
      const k = e.detail?.kind;
      if (k === "sly_data_written" || k === "sly_data_accepted") sawPrivateEvent = true;
    };
    engine.trace?.addEventListener?.("event", tracePrivacyListener);

    AssistantMount.isBusy = true;
    AssistantMount.busyBar?.setBusy(true);
    if (AssistantMount.threadStore) {
      engine.history = AssistantMount.threadStore.buildEngineHistory(engine.history || []);
    }

    AssistantMount.aguiBus?.beginTurn(prompt);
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
    AssistantMount.aguiBus?.setContextBaseline?.({ systemChars: sysChars, toolSchemaChars: schemaApprox, historyChars: histChars });
    AssistantMount.threadView?.beginWorking("Working…");
    if (status) status.textContent = `${activeModel} · working…`;

    try {
      const stream = engine.streamTurn(prompt, {
        interaction: options.interaction,
      });
      AssistantMount.activeStream = stream;

      for await (const ev of stream) {
        if (myEpoch !== AssistantMount.turnEpoch) break;
        AssistantMount.aguiBus?.ingestStreamEvent(ev);

        if (ev.type === "agent.started" || ev.type === "tool.started") {
          const stepInfo = humanizeStepLabel(ev);
          const key = ev.tool?.callId || ev.source?.agent || ev.id;
          flowSteps.set(key, {
            label: stepInfo.label,
            icon: stepInfo.icon,
            status: "running",
            startedAt: Date.now(),
            durationMs: null,
          });
        } else if (ev.type === "agent.completed" || ev.type === "tool.completed" || ev.type === "agent.failed" || ev.type === "tool.failed") {
          const key = ev.tool?.callId || ev.source?.agent || ev.id;
          const prev = flowSteps.get(key);
          const failed = ev.type.endsWith(".failed");
          const stepInfo = humanizeStepLabel(ev);
          flowSteps.set(key, {
            label: prev?.label || stepInfo.label,
            icon: prev?.icon || stepInfo.icon,
            status: failed ? "error" : "done",
            durationMs: prev?.startedAt ? Date.now() - prev.startedAt : 0,
          });
        } else if (ev.type === "agent.output.delta" && ev.visibility === "user") {
          streamedText += ev.delta || "";
        } else if (ev.type === "turn.completed") {
          finalResult = ev.result || null;
        } else if (ev.type === "turn.failed") {
          turnError = ev.error || "Turn failed.";
        }
      }
    } catch (err) {
      if (myEpoch !== AssistantMount.turnEpoch) return;
      turnError = String(err?.message || err);
    } finally {
      engine.trace?.removeEventListener?.("event", tracePrivacyListener);
    }

    if (myEpoch !== AssistantMount.turnEpoch) return;

    AssistantMount.activeStream = null;
    AssistantMount.isBusy = false;
    AssistantMount.busyBar?.setBusy(false);

    if (turnError && !finalResult) {
      const alreadyRendered = AssistantMount.aguiBus?.events?.slice(-6)?.some((e) => e.type === "RUN_ERROR");
      AssistantMount.threadView?.finishTurn(null, []);
      let errCard = null;
      if (!alreadyRendered) {
        errCard = AssistantMount.threadView?.appendAssistantCard({
          title: "Request Failed",
          tone: "error",
          html: `<p class="agui-err-text">${escapeHtml(turnError)}</p>`,
        });
      } else {
        const cards = document.querySelectorAll("#sf-agui-thread .agui-tone-error, #sf-agui-thread .agui-card-error");
        errCard = cards.length ? cards[cards.length - 1] : null;
      }
      AssistantMount.attachTransientRetryButton(errCard, {
        errorMsg: turnError,
        activeSelection,
        prompt,
        coursePreview,
        options,
      });
      if (status) status.textContent = "Ready · check API key or model";
      return;
    }

    const finalText = String(finalResult?.text || streamedText || "").trim();
    const latestEntry = AssistantMount.threadView?._getLatestAssistantEntry?.();
    if (finalText && (!latestEntry || !latestEntry.raw?.trim())) {
      AssistantMount.threadView?.upsertAssistantText(`sf_res_${myEpoch}`, finalText, {
        streaming: false,
        model: activeModel,
      });
    }

    if (finalResult?.presentation && AssistantMount.renderPresentationFn) {
      const slot = document.createElement("div");
      const node = AssistantMount.renderPresentationFn(
        slot,
        finalResult.presentation,
        (label, payload) => AssistantMount.onCruseSubmit(label, payload),
        finalResult.turnId
      );
      if (node) AssistantMount.threadView?.appendPresentation(slot);
    }

    if (Array.isArray(finalResult?.privateData) && finalResult.privateData.length && !sawPrivateEvent) {
      AssistantMount.threadView?.appendAssistantCard({
        title: "Private Context Shield",
        tone: "shield",
        html: `<p class="agui-shield-copy">Private budget and hold references stayed local and off-prompt.</p>`,
      });
    }

    const stats = AssistantMount.aguiBus?.finalizeTurnTelemetry({ model: activeModel }) || null;
    const followUps = AssistantMount.buildFollowUps(finalResult);
    AssistantMount.threadView?.finishTurn(stats, followUps);
    if(finalResult && !finalResult.presentation && /seat|quote|price|cost|bundle|compare|deal/i.test(prompt)) AssistantMount.calculator();

    const savedSteps = [...flowSteps.values()].map((s) => ({
      label: s.label,
      icon: s.icon,
      status: s.status,
      durationMs: s.durationMs ?? 0,
    }));

    AssistantMount.threadStore?.appendMessage({
      id: latestEntry?.id || `sf_res_${myEpoch}`,
      role: "assistant",
      raw: finalText,
      model: activeModel,
      stats,
      ts: Date.now(),
    });
    AssistantMount.threadStore?.setFlowSteps(savedSteps);
    AssistantMount.threadStore?.setFollowUps(followUps);
    if (Array.isArray(engine.history)) {
      AssistantMount.threadStore?.setRuntimeHistory(engine.history);
    }
    if (status) status.textContent = `${activeModel} · ready`;
  }

  static async onCruseSubmit(label, payload) {
    const prompt = String(label || "Submitted selection").trim();
    await AssistantMount.dispatchPrompt(prompt, null, { interaction: payload });
    return true;
  }

  static bindComposer() {
    const input = document.querySelector("#ns-input");
    const sendBtn = document.querySelector("#ns-send");
    const newChatBtn = document.querySelector("#sf-new-chat-btn");
    const pickerBtn = document.querySelector("#sf-model-picker-btn");
    const popover = document.querySelector("#sf-model-popover");
    const usageBtn = document.querySelector("#sf-usage-btn");
    const usagePop = document.querySelector("#sf-usage-popover");

    const submit = () => {
      const value = input?.value || "";
      if (!value.trim()) return;
      if (input) {
        input.value = "";
        input.style.height = "auto";
      }
      void AssistantMount.dispatchPrompt(value);
    };

    sendBtn?.addEventListener("click", submit);
    input?.addEventListener("keydown", (e) => {
      const sends = AssistantMount.enterKey
        ? AssistantMount.enterKey.sendsMessage(e)
        : (e.key === "Enter" && !e.isComposing && e.keyCode !== 229);
      if (sends && !e.shiftKey) {
        e.preventDefault();
        submit();
      }
    });
    input?.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(140, input.scrollHeight)}px`;
    });

    newChatBtn?.addEventListener("click", () => AssistantMount.startNewChat());

    pickerBtn?.addEventListener("click", (e) => {
      e.stopPropagation?.();
      if (!popover) return;
      if (usagePop && !usagePop.hidden) {
        usagePop.hidden = true;
        usageBtn?.setAttribute?.("aria-expanded", "false");
      }
      const opening = popover.hidden;
      if (opening) {
        renderModelPickerPopover({
          menuEl: popover,
          vault: loadProviderVault(),
          onSelect: (sel) => {
            AssistantMount.vaultModal?.setSelection(sel);
            popover.hidden = true;
            pickerBtn.setAttribute?.("aria-expanded", "false");
            AssistantMount.syncModelPill();
          },
          onManageKeys: () => {
            popover.hidden = true;
            pickerBtn.setAttribute?.("aria-expanded", "false");
            AssistantMount.vaultModal?.open();
          },
        });
      }
      popover.hidden = !opening;
      pickerBtn.setAttribute?.("aria-expanded", String(opening));
    });

    usageBtn?.addEventListener("click", (e) => {
      e.stopPropagation?.();
      if (!usagePop) return;
      if (popover && !popover.hidden) {
        popover.hidden = true;
        pickerBtn?.setAttribute?.("aria-expanded", "false");
      }
      const opening = usagePop.hidden;
      if (opening) {
        renderSessionUsagePopover({
          menuEl: usagePop,
          stats: AssistantMount.threadStore?.computeSessionStats?.() || {},
        });
      }
      usagePop.hidden = !opening;
      usageBtn.setAttribute?.("aria-expanded", String(opening));
    });

    document.addEventListener("click", (e) => {
      if (popover && !popover.hidden && !popover.contains?.(e.target) && e.target !== pickerBtn && !pickerBtn?.contains?.(e.target)) {
        popover.hidden = true;
        pickerBtn?.setAttribute?.("aria-expanded", "false");
      }
      if (usagePop && !usagePop.hidden && !usagePop.contains?.(e.target) && e.target !== usageBtn && !usageBtn?.contains?.(e.target)) {
        usagePop.hidden = true;
        usageBtn?.setAttribute?.("aria-expanded", "false");
      }
    });
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static async consent(info) {
    if (AssistantMount.autonomyMode === "auto") return "allow";
    if (AssistantMount.threadView) {
      return AssistantMount.threadView.appendHitlGate({
        title: `Contact ${info?.peerLabel || info?.peerOrigin || "partner site"}?`,
        subtitle: "Cross-origin discovery via SkillForge consent boundary.",
        rows: [
          ["Partner Origin", info?.peerOrigin || "unknown"],
          ["Est. Tokens", String(info?.est?.totalTokens ?? info?.estimatedTokens ?? "~170")],
          ["Est. Cost", String(info?.est?.costText ?? "Free / BYOK")],
          ["Private Context", "Kept local and off-prompt"],
        ],
        confirmLabel: "Allow",
        alwaysLabel: "Always allow",
        declineLabel: "Decline",
        returnStringDecision: true,
      });
    }
    return "decline";
  }

  static dialogContent(item) {
    const copy = AssistantMount.DIALOGS[item.action];
    const args = item.arguments || {};
    const check = App.page ? App.page.checkHold(args) : { ok: false, reason: "Page not initialized." };
    if (!check.ok) return { refusal: check.reason };
    const track = TRACKS.find((t) => t.id === args.trackId);
    return {
      copy,
      action: item.action,
      arguments: args,
      details: [
        ["Track", track ? track.title : args.trackId],
        ["Seats", `${args.seats} (${args.includeSandboxAddon ? "+30d Cloud Sandbox" : "Course only"})`],
        ["Cohort Date", args.cohortDate],
        ["Contact", `${args.contactName} (${args.contactEmail})`],
        ["Quoted Total", formatUsd(check.quote.askCents)],
        ["License", check.quote.attributionText],
      ],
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
      if (AssistantMount.threadView) {
        AssistantMount.setDrawerOpen(true);
        return AssistantMount.threadView.appendHitlGate({
          title: content.copy.title,
          subtitle: content.copy.sentence,
          rows: content.details,
          confirmLabel: content.copy.confirm,
          declineLabel: content.copy.decline,
        });
      }
    }
    return AssistantMount.defaultReview ? AssistantMount.defaultReview(items) : false;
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
        AssistantMount.setDrawerOpen(true);
        field.value="";
        await AssistantMount.dispatchPrompt(prompt);
      } finally {submit.disabled=false;}
    });
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});
  else boot();
}
