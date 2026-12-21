import { App } from "./app.js";
import { formatUsd } from "./desk-engine.js";
import { mountProviderDock } from "./provider-config.js";

/**
 * Mounts the Neuro SAN browser runtime on ArbiterMesh Desk, attaches live TraceBus
 * observability, enforces custom confirmation modals for irreversible deal commits,
 * and audits cross-origin consent payloads via sly-guard.
 */
export class AssistantMount {
  static GREETING =
    "I can evaluate vendor offers against your sealed budget ceiling via deterministic Nash bargaining, query SkillForge Academy across origins or via MCP, and commit verified provenance agreements.";

  static DIALOGS = {
    commit_deal_agreement: {
      title: "Commit this verified settlement agreement?",
      sentence:
        "We will finalize this multi-condition agreement and issue a signed ECDSA P-256 AI Commons Provenance Receipt.",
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

      mountProviderDock({
        getEngine: () => AssistantMount.engine,
        onSynced: ({ providerId, model }) => {
          if (status) {
            status.textContent = `Connected to ${providerId} (${model}).`;
          }
          AssistantMount.greet();
        },
      });
      AssistantMount.bindStarterChips();

      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Connect Mozilla Otari or BYOK in AI model settings below (zero-key workbench is active on the left)."
          : "4-agent Neuro SAN runtime connected.";
      }
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (err) {
      if (status) {
        status.textContent = "Assistant unavailable; interactive zero-key workbench and eval suite remain active.";
      }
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
        for (const c of crumbs) {
          c.el?.classList.toggle("active", c.id === ev.agent);
        }
      } else if (ev.kind === "run" && ev.phase === "end") {
        for (const c of crumbs) {
          c.el?.classList.toggle("active", c.id === "deal_coordinator");
        }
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
        if (send && !send.disabled) {
          send.click();
        } else {
          input.focus();
        }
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
    if (!check.ok) {
      return { refusal: check.reason };
    }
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
        ["Private Ceiling", "Protected in sly_data (never sent to LLM or peer)"],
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
    if (App.page) {
      App.page.recordConsent(info, answer);
    }
    if (!typingInForm) {
      document.querySelector("#ns-input")?.focus();
    }
    return answer;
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
      <details class="review-tech">
        <summary>Technical details</summary>
        <pre>${JSON.stringify({ action: content.action, arguments: content.arguments }, null, 2)}</pre>
      </details>
      <div class="review-actions">
        <button type="button" data-choice="decline" class="btn-secondary">${content.copy.decline}</button>
        <button type="button" data-choice="confirm" class="btn-danger">${content.copy.confirm}</button>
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
