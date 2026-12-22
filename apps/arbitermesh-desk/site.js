import { App } from "./app.js";
import { CATALOG_COURSES, formatUsd } from "./desk-engine.js";
import {
  AgUiThreadView,
  mountLiveFlowStrip,
  mountNeuralOrb,
  mountVaultModal,
  renderModelPickerPopover,
  loadProviderVault,
  getActiveSelection,
  listReadyOptions,
} from "./vendor/ag-ui-kit/index.mjs";

const CHAT_STORE_KEY = "am-chat-session-v4";
const MODE_KEY = "am-agent-mode-v4";

/**
 * Mounts untouched Neuro SAN browser runtime behind ArbiterMesh v4's clean
 * right-side AI Deal Panel: live streaming AG-UI bubbles (single source of truth),
 * dynamic event-driven multi-agent flow strip, course drag-and-drop negotiation,
 * Assisted vs. Auto Scout mode toggle, and persistent Multi-Key API Vault.
 */
export class AssistantMount {
  static DIALOGS = {
    commit_deal_agreement: {
      title: "Commit this verified settlement agreement?",
      sentence: "Confirming issues a hash-chained ECDSA P-256 AI Commons Provenance Receipt for the deal below.",
      confirm: "Commit & sign receipt",
      decline: "Keep reviewing",
    },
  };

  static engine = null;
  static defaultReview = null;
  static defaultConsent = null;
  static orb = null;
  static threadView = null;
  static vaultModal = null;
  static autonomyMode = "assisted"; // "assisted" | "auto"

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;

    try {
      const savedMode = localStorage.getItem(MODE_KEY);
      if (savedMode === "auto" || savedMode === "assisted") AssistantMount.autonomyMode = savedMode;
    } catch {}

    AssistantMount.orb = mountNeuralOrb(document.querySelector("#ai-orb"), { size: 34, state: "idle" });
    AssistantMount.bindPanelShell();
    AssistantMount.bindDragAndDrop();

    const aguiBus = App.page?.aguiBus;
    mountLiveFlowStrip(document.querySelector("#live-flow-strip"), aguiBus);

    AssistantMount.threadView = new AgUiThreadView({
      container: document.querySelector("#agui-thread"),
      eventBus: aguiBus,
      onOrbState: (s) => AssistantMount.orb?.setState(s),
      onWelcomeToggle: (show) => {
        const w = document.querySelector("#ai-welcome");
        if (w) w.hidden = !show;
      },
    });

    if (App.page) {
      App.page.onAskCourse = (course) => {
        AssistantMount.openPanel();
        const seats = App.page.engine.mandate.seats;
        const prompt = `Analyze and negotiate the best deal for "${course.title}" (${seats} seat(s), ${course.days}d SLA, ${course.license}). Compare offers against my sealed ceiling and show a clean markdown table.`;
        AssistantMount.dispatchPrompt(prompt, course);
      };
    }

    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;

      if (App.page && booted.engine.trace) {
        App.page.attachTraceBus(booted.engine.trace);
      }

      const vaultModal = mountVaultModal({
        getEngine: () => AssistantMount.engine,
        relayOrigin: typeof location !== "undefined" ? location.origin : "",
        onRuntimeSync: ({ router, model, label }) => {
          if (status) status.textContent = `${label} · ${model.replace(/^models\//, "")}`;
          AssistantMount.syncModelUi();
          void router;
        },
        onVaultChange: () => AssistantMount.syncModelUi(),
        onNotify: (msg) => App.page?.notify(msg),
      });
      AssistantMount.vaultModal = vaultModal;
      if (App.page) App.page.vaultModal = vaultModal;

      // Persist & restore active API key across all views & reloads automatically.
      const restored = vaultModal.syncSelection();
      AssistantMount.bindComposer();
      AssistantMount.bindModeToggle();
      AssistantMount.syncModelUi();

      if (status) {
        status.textContent = restored
          ? `${restored.providerLabel} · ${restored.modelId.replace(/^models\//, "")}`
          : "Add API key to chat live";
      }

      // Restore light conversation indicator across reloads
      try {
        const savedMsgs = JSON.parse(sessionStorage.getItem(CHAT_STORE_KEY) || "[]");
        if (savedMsgs.length) {
          for (const m of savedMsgs) {
            if (m.role === "user") AssistantMount.threadView?.appendUserMessage(m.text, m.course || null);
          }
        }
      } catch {}

      return booted.engine;
    } catch (err) {
      if (status) status.textContent = "Deal math active · AI offline";
      console.error("ArbiterMesh assistant boot failed", err);
      return null;
    }
  }

  static openPanel() {
    const layout = document.querySelector("#view-deals");
    const panel = document.querySelector("#ai-panel");
    const backdrop = document.querySelector("#ai-backdrop");
    layout?.classList.remove("ai-collapsed");
    panel?.classList.add("mobile-open");
    if (typeof window !== "undefined" && window.innerWidth <= 1080 && backdrop) backdrop.hidden = false;
    document.querySelector("#toggle-ai-btn")?.setAttribute("aria-expanded", "true");
    document.querySelector("#composer-input")?.focus();
  }

  static bindPanelShell() {
    const layout = document.querySelector("#view-deals");
    const panel = document.querySelector("#ai-panel");
    const backdrop = document.querySelector("#ai-backdrop");
    const toggleBtn = document.querySelector("#toggle-ai-btn");
    const closeBtn = document.querySelector("#ai-close-btn");
    const keysBtn = document.querySelector("#topbar-keys-btn");

    const toggle = () => {
      if (typeof window !== "undefined" && window.innerWidth <= 1080) {
        const next = !panel?.classList.contains("mobile-open");
        panel?.classList.toggle("mobile-open", next);
        if (backdrop) backdrop.hidden = !next;
        toggleBtn?.setAttribute("aria-expanded", String(next));
      } else {
        const collapsed = layout?.classList.toggle("ai-collapsed");
        toggleBtn?.setAttribute("aria-expanded", String(!collapsed));
      }
    };

    toggleBtn?.addEventListener("click", toggle);
    closeBtn?.addEventListener("click", toggle);
    backdrop?.addEventListener("click", () => {
      panel?.classList.remove("mobile-open");
      backdrop.hidden = true;
      toggleBtn?.setAttribute("aria-expanded", "false");
    });
    keysBtn?.addEventListener("click", () => AssistantMount.vaultModal?.open());
  }

  static bindModeToggle() {
    const btnAssisted = document.querySelector("#mode-assisted");
    const btnAuto = document.querySelector("#mode-auto");
    const apply = (mode) => {
      AssistantMount.autonomyMode = mode;
      try { localStorage.setItem(MODE_KEY, mode); } catch {}
      btnAssisted?.classList.toggle("active", mode === "assisted");
      btnAuto?.classList.toggle("active", mode === "auto");
    };
    apply(AssistantMount.autonomyMode);
    btnAssisted?.addEventListener("click", () => { apply("assisted"); App.page?.notify("Assisted mode: asks before peer & commit calls"); });
    btnAuto?.addEventListener("click", () => { apply("auto"); App.page?.notify("Auto Scout mode: auto-allows read-only peer discovery"); });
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
      if (courseId && CATALOG_COURSES.some((c) => c.id === courseId)) {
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
    if (topLabel) topLabel.textContent = readyCount ? `API Keys (${readyCount})` : "API Keys";

    const mLabel = document.querySelector("#model-label");
    const mDot = document.querySelector("#model-dot");
    if (mLabel && mDot) {
      if (active) {
        const short = active.modelId.replace(/^models\//, "");
        mLabel.textContent = vault.mode === "auto" ? `Auto · ${short}` : `${active.providerLabel} · ${short}`;
        mDot.className = "agui-dot emerald";
      } else {
        mLabel.textContent = "Connect API Key";
        mDot.className = "agui-dot amber";
      }
    }
  }

  static async dispatchPrompt(text, coursePreview = null) {
    const prompt = String(text || "").trim();
    if (!prompt) return;

    AssistantMount.threadView?.appendUserMessage(prompt, coursePreview);
    try {
      const prev = JSON.parse(sessionStorage.getItem(CHAT_STORE_KEY) || "[]");
      prev.push({ role: "user", text: prompt, course: coursePreview ? { title: coursePreview.title, image: coursePreview.image } : null });
      sessionStorage.setItem(CHAT_STORE_KEY, JSON.stringify(prev.slice(-20)));
    } catch {}

    // Always re-sync the live active key before sending so multi-key switching is instant.
    const active = AssistantMount.vaultModal?.syncSelection();
    if (!active && AssistantMount.engine && AssistantMount.needsKey(AssistantMount.engine)) {
      AssistantMount.threadView?.appendAssistantCard({
        title: "API Key Needed",
        tone: "info",
        html: `<p class="small" style="margin:0;">Click <strong>API Keys</strong> (top bar) to paste your Google Gemini, Mozilla Otari, or any API key and dynamically load live models.</p>`,
      });
      return;
    }

    // Drive untouched runtime/ directly via its mounted DOM handle for 100% conformance.
    const nsInput = document.querySelector("#ns-input");
    const nsSend = document.querySelector("#ns-send");
    if (nsInput && nsSend) {
      if (active && AssistantMount.engine) {
        AssistantMount.engine.byokKey = active.apiKey;
        AssistantMount.engine.routerOverride = active.router;
        AssistantMount.engine.modelOverride = active.modelId;
      }
      nsInput.value = prompt;
      nsInput.dispatchEvent(new Event("input", { bubbles: true }));
      if (!nsSend.disabled) nsSend.click();
    }
  }

  static bindComposer() {
    const input = document.querySelector("#composer-input");
    const sendBtn = document.querySelector("#send-btn");
    const newBtn = document.querySelector("#new-chat-btn");
    const pickerBtn = document.querySelector("#model-picker-btn");
    const popover = document.querySelector("#model-popover");

    const send = () => {
      void AssistantMount.dispatchPrompt(input?.value);
      if (input) { input.value = ""; input.style.height = "auto"; }
    };
    sendBtn?.addEventListener("click", send);
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
    });
    input?.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(130, input.scrollHeight)}px`;
    });
    newBtn?.addEventListener("click", () => {
      document.querySelector("#ns-newchat")?.click();
      try { sessionStorage.removeItem(CHAT_STORE_KEY); } catch {}
      AssistantMount.threadView?.clear();
    });

    document.querySelectorAll("#ai-welcome .chip-btn").forEach((btn) => {
      btn.addEventListener("click", () => void AssistantMount.dispatchPrompt(btn.getAttribute("data-prompt")));
    });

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
      if (popover && !popover.hidden && !popover.contains(e.target) && e.target !== pickerBtn) {
        popover.hidden = true;
        pickerBtn?.setAttribute("aria-expanded", "false");
      }
    });
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static async consent(info) {
    // In Auto Scout mode, automatically approve read-only partner scouting while logging egress audit.
    if (AssistantMount.autonomyMode === "auto") {
      App.page?.recordConsent(info, "allow");
      return true;
    }
    // Only show inline chat HITL card when #view-deals is active; otherwise use native modal dialog
    // so visitors (and conformance checks) on Receipts & Audit always see Allow/Decline clearly.
    const dealsVisible = !document.querySelector("#view-deals")?.classList.contains("view-hidden");
    if (AssistantMount.threadView && dealsVisible) {
      const ok = await AssistantMount.threadView.appendHitlGate({
        title: `Contact ${info?.peerLabel || "partner site"}?`,
        subtitle: "Cross-origin read-only discovery via Open Agentic Web consent boundary.",
        rows: [
          ["Partner Origin", info?.peerOrigin || "unknown"],
          ["Est. Tokens", String(info?.estimatedTokens ?? "~170")],
          ["Private Ceiling", "Protected in sly_data (redacted)"],
        ],
        confirmLabel: "Allow",
        declineLabel: "Decline",
      });
      App.page?.recordConsent(info, ok ? "allow" : "decline");
      return ok;
    }
    const allowed = await AssistantMount.defaultConsent(info);
    App.page?.recordConsent(info, allowed ? "allow" : "decline");
    return allowed;
  }

  static dialogContent(item) {
    const copy = AssistantMount.DIALOGS[item.action];
    const args = item.arguments || {};
    const check = App.page ? App.page.checkCommit(args) : { ok: false, reason: "Page not initialized." };
    if (!check.ok) return { refusal: check.reason };
    const w = check.winner;
    return {
      copy,
      action: item.action,
      arguments: args,
      details: [
        ["Provider", w.vendor],
        ["Bundle", w.title],
        ["Vendor Ask", w.askDisplay],
        ["Nash Settled", formatUsd(w.settledPriceCents)],
        ["Private Ceiling", "Protected in sly_data"],
        ["Delivery SLA", `${w.deliveryDays} days`],
        ["License", w.license],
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
      const dealsVisible = !document.querySelector("#view-deals")?.classList.contains("view-hidden");
      if (AssistantMount.threadView && dealsVisible) {
        return AssistantMount.threadView.appendHitlGate({
          title: content.copy.title,
          subtitle: content.copy.sentence,
          rows: content.details,
          confirmLabel: content.copy.confirm,
          declineLabel: content.copy.decline,
        });
      }
      return AssistantMount.defaultReview(items);
    }
    return AssistantMount.defaultReview(items);
  }
}

if (typeof document !== "undefined" && document.readyState !== "loading") {
  void AssistantMount.start();
} else if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => void AssistantMount.start());
}
