import { App } from "./app.js";
import { formatUsd } from "./desk-engine.js";
import {
  AgUiThreadView,
  mountNeuralOrb,
  mountVaultModal,
  renderModelPickerPopover,
  loadProviderVault,
  getActiveSelection,
  listReadyOptions,
} from "./vendor/ag-ui-kit/index.mjs";

/**
 * Mounts the untouched 4-agent Neuro SAN browser runtime behind ArbiterMesh's
 * AG-UI v1.0 Workspace, floating Copilot Drawer, 3D iridescent neural orbs,
 * simultaneous Multi-Key API Vault, and VS Code Copilot-style model picker.
 */
export class AssistantMount {
  static GREETING =
    "I can compare all 8 SkillForge courses, evaluate multi-condition Nash bargaining against your sealed sly_data ceiling, probe live MCP endpoints, and sign ECDSA P-256 provenance receipts.";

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
  static heroOrb = null;
  static drawerOrb = null;
  static wsThread = null;
  static drawerThread = null;
  static vaultModal = null;

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;

    AssistantMount.bindDrawerShell();
    AssistantMount.heroOrb = mountNeuralOrb(document.querySelector("#ws-hero-orb"), { size: 152, state: "idle" });
    AssistantMount.drawerOrb = mountNeuralOrb(document.querySelector("#drawer-orb"), { size: 34, state: "idle" });

    const setOrbs = (s) => {
      AssistantMount.heroOrb?.setState(s);
      AssistantMount.drawerOrb?.setState(s);
    };

    const aguiBus = App.page?.aguiBus;
    AssistantMount.wsThread = new AgUiThreadView({
      container: document.querySelector("#ws-thread"),
      eventBus: aguiBus,
      onOrbState: setOrbs,
      onWelcomeToggle: (show) => {
        const welcome = document.querySelector("#ws-welcome");
        const thread = document.querySelector("#ws-thread");
        if (welcome) welcome.hidden = !show;
        if (thread) thread.hidden = show;
      },
    });
    AssistantMount.drawerThread = new AgUiThreadView({
      container: document.querySelector("#drawer-agui-thread"),
      eventBus: aguiBus,
      onOrbState: setOrbs,
      onWelcomeToggle: (show) => {
        const w = document.querySelector("#drawer-welcome");
        if (w) w.hidden = !show;
      },
    });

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
      document.querySelector("#agent-app details.ns-settings")?.removeAttribute("open");

      if (App.page && booted.engine.trace) {
        App.page.attachTraceBus(booted.engine.trace);
      }

      const vaultModal = mountVaultModal({
        getEngine: () => AssistantMount.engine,
        relayOrigin: typeof location !== "undefined" ? location.origin : "",
        onRuntimeSync: ({ router, model, label }) => {
          const inUse = document.querySelector("#ns-in-use");
          if (inUse) inUse.textContent = `Active: ${label} · ${model} (${router})`;
          if (status) status.textContent = `${label} · ${model.replace(/^models\//, "")}`;
          AssistantMount.syncAllModelPills();
        },
        onVaultChange: () => AssistantMount.syncAllModelPills(),
        onNotify: (msg) => App.page?.notify(msg),
      });
      AssistantMount.vaultModal = vaultModal;
      if (App.page) App.page.vaultModal = vaultModal;

      vaultModal.syncSelection();
      AssistantMount.bindComposerPair("ws");
      AssistantMount.bindComposerPair("dr");
      AssistantMount.bindStarterChips();
      AssistantMount.observeRuntimeReplies();
      AssistantMount.syncAllModelPills();

      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Connect Gemini, Otari, or any key"
          : "AG-UI live · 4-agent Neuro SAN active";
      }
      return booted.engine;
    } catch (err) {
      if (status) status.textContent = "Copilot offline · Studio & Audit active";
      console.error("ArbiterMesh assistant boot failed", err);
      return null;
    }
  }

  static bindDrawerShell() {
    const drawer = document.querySelector("#am-copilot-drawer");
    const backdrop = document.querySelector("#drawer-backdrop");
    const fab = document.querySelector("#am-copilot-fab");
    const topBtn = document.querySelector("#topbar-copilot-btn");
    const closeBtn = document.querySelector("#drawer-close-btn");
    const railVaultBtn = document.querySelector("#rail-vault-btn");
    const topVaultBtn = document.querySelector("#topbar-provider-btn");

    const setOpen = (open) => {
      if (!drawer) return;
      drawer.classList.toggle("open", open);
      drawer.setAttribute("aria-hidden", String(!open));
      if (backdrop) backdrop.hidden = !open;
      fab?.setAttribute("aria-expanded", String(open));
      topBtn?.setAttribute("aria-expanded", String(open));
      if (open) document.querySelector("#dr-composer-input")?.focus();
    };

    fab?.addEventListener("click", () => setOpen(true));
    topBtn?.addEventListener("click", () => setOpen(true));
    closeBtn?.addEventListener("click", () => setOpen(false));
    backdrop?.addEventListener("click", () => setOpen(false));
    railVaultBtn?.addEventListener("click", () => AssistantMount.vaultModal?.open());
    topVaultBtn?.addEventListener("click", () => AssistantMount.vaultModal?.open());

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawer?.classList.contains("open")) setOpen(false);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setOpen(!drawer?.classList.contains("open"));
      }
    });
  }

  static syncAllModelPills() {
    const vault = loadProviderVault();
    const active = getActiveSelection(vault);
    const readyCount = listReadyOptions(vault).length;

    const railLabel = document.querySelector("#rail-vault-label");
    const railDot = document.querySelector("#rail-vault-dot");
    if (railLabel) railLabel.textContent = readyCount ? `${readyCount} Key(s) Ready` : "API Keys Vault";
    if (railDot) railDot.className = `agui-dot ${readyCount ? "emerald" : "amber"}`;

    for (const prefix of ["ws", "dr"]) {
      const labelEl = document.querySelector(`#${prefix}-model-label`);
      const dotEl = document.querySelector(`#${prefix}-model-dot`);
      if (!labelEl || !dotEl) continue;
      if (active) {
        const short = active.modelId.replace(/^models\//, "");
        labelEl.textContent = vault.mode === "auto" ? `Auto · ${short}` : `${active.providerLabel} · ${short}`;
        dotEl.className = "agui-dot emerald";
      } else {
        labelEl.textContent = "Connect API Key";
        dotEl.className = "agui-dot amber";
      }
    }
  }

  static dispatchPrompt(text) {
    const prompt = String(text || "").trim();
    if (!prompt) return;
    AssistantMount.wsThread?.appendUserMessage(prompt);
    AssistantMount.drawerThread?.appendUserMessage(prompt);

    const nsInput = document.querySelector("#ns-input");
    const nsSend = document.querySelector("#ns-send");
    if (nsInput && nsSend) {
      nsInput.value = prompt;
      nsInput.dispatchEvent(new Event("input", { bubbles: true }));
      if (!nsSend.disabled) {
        nsSend.click();
      } else {
        const html = `<p class="small">Click the <strong>model pill</strong> below to add your <strong>Google Gemini</strong>, <strong>Mozilla Otari</strong>, OpenAI, Claude, or Azure key and dynamically list live models.</p>`;
        AssistantMount.wsThread?.appendAssistantCard({ title: "API Key Required", tone: "info", html });
        AssistantMount.drawerThread?.appendAssistantCard({ title: "API Key Required", tone: "info", html });
      }
    }
  }

  static bindComposerPair(prefix) {
    const input = document.querySelector(`#${prefix}-composer-input`);
    const sendBtn = document.querySelector(`#${prefix}-send-btn`);
    const newBtn = document.querySelector(`#${prefix}-new-chat-btn`);
    const pickerBtn = document.querySelector(`#${prefix}-model-picker-btn`);
    const popover = document.querySelector(`#${prefix}-model-popover`);

    const send = () => {
      AssistantMount.dispatchPrompt(input?.value);
      if (input) { input.value = ""; input.style.height = "auto"; }
    };
    sendBtn?.addEventListener("click", send);
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
    });
    input?.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(140, input.scrollHeight)}px`;
    });
    newBtn?.addEventListener("click", () => {
      document.querySelector("#ns-newchat")?.click();
      AssistantMount.wsThread?.clear();
      AssistantMount.drawerThread?.clear();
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
            AssistantMount.syncAllModelPills();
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

  static bindStarterChips() {
    document.querySelectorAll("#ws-welcome .chip-btn, #drawer-welcome .chip-btn").forEach((btn) => {
      btn.addEventListener("click", () => AssistantMount.dispatchPrompt(btn.getAttribute("data-prompt")));
    });
  }

  static observeRuntimeReplies() {
    const nsMsgs = document.querySelector("#ns-msgs");
    if (!nsMsgs || typeof MutationObserver === "undefined") return;
    let seenCount = nsMsgs.querySelectorAll(".ns-msg.bot").length;
    const obs = new MutationObserver(() => {
      const bots = nsMsgs.querySelectorAll(".ns-msg.bot");
      if (bots.length <= seenCount) return;
      for (let i = seenCount; i < bots.length; i++) {
        const text = bots[i].textContent?.trim();
        if (text && !/^To start, connect an AI provider/i.test(text)) {
          AssistantMount.wsThread?.upsertAssistantText(`ns_bot_${i}`, text, { streaming: false, model: "ArbiterMesh Agent" });
          AssistantMount.drawerThread?.upsertAssistantText(`ns_bot_${i}`, text, { streaming: false, model: "ArbiterMesh Agent" });
        }
      }
      seenCount = bots.length;
    });
    obs.observe(nsMsgs, { childList: true, subtree: true, characterData: true });
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static async consent(info) {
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
        ["Private Ceiling", "Protected in sly_data (not shown)"],
        ["Delivery SLA", `${w.deliveryDays} days`],
        ["Attribution License", w.license],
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
      const activeThread = document.querySelector("#am-copilot-drawer")?.classList.contains("open")
        ? AssistantMount.drawerThread
        : AssistantMount.wsThread;
      if (activeThread) {
        return activeThread.appendHitlGate({
          title: content.copy.title,
          subtitle: content.copy.sentence,
          rows: content.details,
          confirmLabel: content.copy.confirm,
          declineLabel: content.copy.decline,
        });
      }
      return new Promise((resolve) => AssistantMount.openDialog(content, resolve));
    }
    return AssistantMount.defaultReview(items);
  }

  static openDialog(content, resolve) {
    const prevFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.innerHTML = `
      <h3 tabindex="-1">${content.copy.title}</h3>
      <p>${content.copy.sentence}</p>
      <dl class="review-grid">
        ${content.details.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}
      </dl>
      <div class="review-actions">
        <button type="button" class="btn btn-secondary" data-choice="no">${content.copy.decline}</button>
        <button type="button" class="btn btn-primary" data-choice="yes">${content.copy.confirm}</button>
      </div>
    `;
    let answered = false;
    const finish = (ok) => {
      if (answered) return;
      answered = true;
      dialog.close();
      dialog.remove();
      prevFocus?.focus?.();
      resolve(ok);
    };
    dialog.querySelector('[data-choice="no"]').addEventListener("click", () => finish(false));
    dialog.querySelector('[data-choice="yes"]').addEventListener("click", () => finish(true));
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
    document.body.appendChild(dialog);
    dialog.showModal();
  }
}

if (typeof document !== "undefined" && document.readyState !== "loading") {
  void AssistantMount.start();
} else if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => void AssistantMount.start());
}
