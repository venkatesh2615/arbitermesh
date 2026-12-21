import { App } from "./app.js";
import { formatUsd } from "./desk-engine.js";
import { mountProviderModal } from "./provider-config.js";

/**
 * Mounts the untouched Neuro SAN browser runtime inside ArbiterMesh's AG-UI dock,
 * connects the clickable 7-provider settings modal, wires live TraceBus updates,
 * and enforces human confirmation dialogs before irreversible settlements.
 */
export class AssistantMount {
  static GREETING =
    "I can evaluate multi-condition deals against your sealed sly_data budget ceiling, query SkillForge Academy over CORS or Streamable HTTP MCP, and issue signed ECDSA P-256 provenance receipts.";

  static DIALOGS = {
    commit_deal_agreement: {
      title: "Commit this verified settlement agreement?",
      sentence:
        "Confirming issues a hash-chained ECDSA P-256 AI Commons Provenance Receipt for the deal below.",
      confirm: "Commit & sign receipt",
      decline: "Keep reviewing",
    },
  };

  static engine = null;
  static defaultReview = null;
  static defaultConsent = null;

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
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
        AssistantMount.bindBreadcrumbs(booted.engine.trace);
      }

      const providerModal = mountProviderModal({
        getEngine: () => AssistantMount.engine,
        onSynced: ({ label, model }) => {
          if (status) status.textContent = `Connected: ${label} (${model})`;
          AssistantMount.greet();
        },
        onNotify: (msg) => App.page?.notify(msg),
      });
      if (App.page) App.page.providerModal = providerModal;

      AssistantMount.bindStarterChips();

      // Keep inline runtime settings collapsed by default since #provider-modal handles config.
      document.querySelector("#agent-app details.ns-settings")?.removeAttribute("open");

      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Click the provider pill above to connect Otari, OpenAI, Claude, Gemini, or Azure."
          : "4-agent Neuro SAN runtime active.";
      }
      if (!needsKey) AssistantMount.greet();
      return booted.engine;
    } catch (err) {
      if (status) status.textContent = "Copilot offline; zero-key Studio & Audit remain active.";
      console.error("ArbiterMesh assistant boot failed", err);
      return null;
    }
  }

  static bindBreadcrumbs(trace) {
    const bar = document.querySelector("#agent-breadcrumbs");
    if (!bar) return;
    const crumbs = [
      { id: "deal_coordinator", el: bar.children[0] },
      { id: "catalog_scout", el: bar.children[2] },
      { id: "terms_auditor", el: bar.children[4] },
      { id: "settlement_clerk", el: bar.children[6] },
    ];
    trace.addEventListener("event", (event) => {
      const ev = event.detail;
      if (ev.kind === "agent" && ev.phase === "start" && ev.agent) {
        for (const c of crumbs) c.el?.classList.toggle("active", c.id === ev.agent);
      } else if (ev.kind === "run" && ev.phase === "end") {
        for (const c of crumbs) c.el?.classList.toggle("active", c.id === "deal_coordinator");
      }
    });
  }

  static bindStarterChips() {
    for (const id of ["chip-deal", "chip-provenance", "chip-refusal"]) {
      const btn = document.querySelector(`#${id}`);
      btn?.addEventListener("click", () => {
        const prompt = btn.getAttribute("data-prompt") || "";
        const input = document.querySelector("#ns-input");
        const send = document.querySelector("#ns-send");
        if (!input || !prompt) return;
        input.value = prompt;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        if (send && !send.disabled) send.click();
        else input.focus();
      });
    }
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
    const check = App.page ? App.page.checkCommit(args) : { ok: false, reason: "Desk not initialized." };
    if (!check.ok) return { refusal: check.reason };
    const offer = check.offer;
    return {
      copy,
      action: item.action,
      arguments: args,
      details: [
        ["Vendor", offer.vendor],
        ["Bundle", offer.title],
        ["Settled Price", formatUsd(offer.settledPriceCents)],
        ["Savings vs Ask", offer.savingsDisplay],
        ["Private Ceiling", "Protected in sly_data (never sent)"],
        ["Delivery SLA", `${offer.deliveryDays} days`],
        ["Attribution", offer.license],
      ],
    };
  }

  static async review(items) {
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(
            `Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" requires its own single confirmation.`
          );
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    let confirmed = false;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) throw new Error(content.refusal);
      confirmed = await new Promise((resolve) => AssistantMount.openDialog(content, resolve));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    document.querySelector("#ns-input")?.focus();
    return confirmed;
  }

  static async consent(info) {
    const answerPromise = AssistantMount.defaultConsent(info);
    const card = document.querySelector("#ns-msgs .ns-consent");
    const typingInForm =
      document.activeElement &&
      document.activeElement.closest("#mandate-panel") !== null;
    if (card && !typingInForm) {
      const heading = card.querySelector("strong, h4, .ns-consent-title") || card;
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      heading.focus();
    }
    const answer = await answerPromise;
    if (App.page) App.page.recordConsent(info, answer);
    if (!typingInForm) document.querySelector("#ns-input")?.focus();
    return answer;
  }

  static openDialog(content, resolve) {
    const prevFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.innerHTML = `
      <h3 tabindex="-1">${content.copy.title}</h3>
      <p class="muted small" style="margin:0;">${content.copy.sentence}</p>
      <dl class="review-grid">
        ${content.details.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}
      </dl>
      <details class="small muted">
        <summary style="cursor:pointer;">Technical details</summary>
        <pre class="mono" style="margin-top:6px;padding:8px;background:var(--bg-inset);border-radius:6px;overflow:auto;">${JSON.stringify({ action: content.action, arguments: content.arguments }, null, 2)}</pre>
      </details>
      <div class="review-actions">
        <button type="button" data-choice="decline" class="btn btn-secondary">${content.copy.decline}</button>
        <button type="button" data-choice="confirm" class="btn btn-danger">${content.copy.confirm}</button>
      </div>
    `;
    document.body.appendChild(dialog);
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.remove();
      if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
      resolve(val);
    };
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(false);
    });
    dialog.querySelector("[data-choice='decline']").addEventListener("click", () => finish(false));
    dialog.querySelector("[data-choice='confirm']").addEventListener("click", () => finish(true));
    dialog.showModal();
    dialog.querySelector("h3").focus();
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  void AssistantMount.start();
}
