import { App } from "./app.js";
import { TRACKS, formatUsd } from "./catalog.js";
import {
  AgUiEventBus,
  AgUiThreadView,
  mountNeuralOrb,
  mountVaultModal,
  renderModelPickerPopover,
  loadProviderVault,
  getActiveSelection,
} from "./vendor/ag-ui-kit/index.mjs";

/**
 * Mounts the untouched Neuro SAN browser runtime behind SkillForge Academy's
 * AG-UI v1.0 floating Copilot Drawer, 3D neural orb, multi-key API Vault,
 * and VS Code Copilot-style composer model picker.
 */
export class AssistantMount {
  static GREETING =
    "I can compare all 8 SkillForge tracks, quote multi-seat cloud sandbox bundles, check open-attribution licenses, and reserve a cohort hold.";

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
  static drawerOrb = null;
  static vaultModal = null;

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;

    AssistantMount.bindDrawerShell();
    mountNeuralOrb(document.querySelector("#sf-hero-orb"), { size: 170, state: "idle" });
    AssistantMount.drawerOrb = mountNeuralOrb(document.querySelector("#sf-drawer-orb"), { size: 36, state: "idle" });

    AssistantMount.aguiBus = new AgUiEventBus({ frontAgent: "skillforge_concierge" });
    AssistantMount.threadView = new AgUiThreadView({
      container: document.querySelector("#sf-agui-thread"),
      eventBus: AssistantMount.aguiBus,
      onOrbState: (s) => AssistantMount.drawerOrb?.setState(s),
      onWelcomeToggle: (show) => {
        const w = document.querySelector("#sf-drawer-welcome");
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
      document.querySelector("#agent-app details.ns-settings")?.removeAttribute("open");

      if (booted.engine.trace) {
        AssistantMount.aguiBus.attachTraceBus(booted.engine.trace);
      }

      AssistantMount.vaultModal = mountVaultModal({
        getEngine: () => AssistantMount.engine,
        relayOrigin: "https://arbitermesh-desk.pages.dev",
        onRuntimeSync: ({ key, router, model, label }) => {
          const inUse = document.querySelector("#ns-in-use");
          if (inUse) inUse.textContent = `Active: ${label} · ${model} (${router})`;
          if (status) status.textContent = `${label} · ${model.replace(/^models\//, "")}`;
          AssistantMount.syncModelPill();
          void key;
        },
        onVaultChange: () => AssistantMount.syncModelPill(),
        onNotify: (msg) => App.page?.notify(msg),
      });

      AssistantMount.vaultModal.syncSelection();
      AssistantMount.bindComposer();
      AssistantMount.observeRuntimeReplies();
      AssistantMount.syncModelPill();

      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Connect Gemini, Otari, or any key"
          : "AG-UI live · 8-course catalog connected";
      }
      return booted.engine;
    } catch (err) {
      if (status) status.textContent = "Catalog active · Copilot offline";
      console.error("SkillForge assistant boot failed", err);
      return null;
    }
  }

  static bindDrawerShell() {
    const drawer = document.querySelector("#sf-copilot-drawer");
    const backdrop = document.querySelector("#sf-copilot-backdrop");
    const fab = document.querySelector("#sf-copilot-fab");
    const headerBtn = document.querySelector("#sf-header-copilot-btn");
    const closeBtn = document.querySelector("#sf-drawer-close");
    const vaultBtn = document.querySelector("#sf-vault-btn");

    const setOpen = (open) => {
      if (!drawer) return;
      drawer.classList.toggle("open", open);
      drawer.setAttribute("aria-hidden", String(!open));
      if (backdrop) backdrop.hidden = !open;
      fab?.setAttribute("aria-expanded", String(open));
      if (open) document.querySelector("#sf-composer-input")?.focus();
    };

    fab?.addEventListener("click", () => setOpen(true));
    headerBtn?.addEventListener("click", () => setOpen(true));
    closeBtn?.addEventListener("click", () => setOpen(false));
    backdrop?.addEventListener("click", () => setOpen(false));
    vaultBtn?.addEventListener("click", () => AssistantMount.vaultModal?.open());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawer?.classList.contains("open")) setOpen(false);
    });
  }

  static syncModelPill() {
    const vault = loadProviderVault();
    const active = getActiveSelection(vault);
    const labelEl = document.querySelector("#sf-model-label");
    const dotEl = document.querySelector("#sf-model-dot");
    if (!labelEl || !dotEl) return;
    if (active) {
      const short = active.modelId.replace(/^models\//, "");
      labelEl.textContent = vault.mode === "auto" ? `Auto · ${short}` : `${active.providerLabel} · ${short}`;
      dotEl.className = "agui-dot emerald";
    } else {
      labelEl.textContent = "Connect API Key";
      dotEl.className = "agui-dot amber";
    }
  }

  static bindComposer() {
    const input = document.querySelector("#sf-composer-input");
    const sendBtn = document.querySelector("#sf-send-btn");
    const newChatBtn = document.querySelector("#sf-new-chat-btn");
    const pickerBtn = document.querySelector("#sf-model-picker-btn");
    const popover = document.querySelector("#sf-model-popover");

    const dispatchPrompt = (text) => {
      const prompt = String(text || "").trim();
      if (!prompt) return;
      AssistantMount.threadView?.appendUserMessage(prompt);
      const nsInput = document.querySelector("#ns-input");
      const nsSend = document.querySelector("#ns-send");
      if (nsInput && nsSend) {
        nsInput.value = prompt;
        nsInput.dispatchEvent(new Event("input", { bubbles: true }));
        if (!nsSend.disabled) nsSend.click();
        else {
          AssistantMount.threadView?.appendAssistantCard({
            title: "API Key Needed",
            tone: "info",
            html: `<p class="small">Open the model pill below to paste your <strong>Google Gemini</strong>, <strong>Mozilla Otari</strong>, or any API key and dynamically fetch live models.</p>`,
          });
        }
      }
      if (input) {
        input.value = "";
        input.style.height = "auto";
      }
    };

    sendBtn?.addEventListener("click", () => dispatchPrompt(input?.value));
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        dispatchPrompt(input.value);
      }
    });
    input?.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(140, input.scrollHeight)}px`;
    });

    newChatBtn?.addEventListener("click", () => {
      document.querySelector("#ns-newchat")?.click();
      AssistantMount.threadView?.clear();
    });

    document.querySelectorAll("#sf-drawer-welcome .chip-btn").forEach((btn) => {
      btn.addEventListener("click", () => dispatchPrompt(btn.getAttribute("data-prompt")));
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
            AssistantMount.syncModelPill();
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
          AssistantMount.threadView?.upsertAssistantText(`ns_bot_${i}`, text, {
            streaming: false,
            model: "SkillForge Agent",
          });
        }
      }
      seenCount = bots.length;
    });
    obs.observe(nsMsgs, { childList: true, subtree: true, characterData: true });
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = AssistantMount.GREETING;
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
        return AssistantMount.threadView.appendHitlGate({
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
