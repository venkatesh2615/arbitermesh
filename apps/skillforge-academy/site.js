import { App } from "./app.js";
import { TRACKS, formatUsd } from "./catalog.js";

/**
 * Mounts the Neuro SAN browser runtime for SkillForge Academy and enforces
 * human-readable confirmation dialogs before irreversible cohort holds.
 */
export class AssistantMount {
  static GREETING =
    "I can compare SkillForge tracks, quote multi-seat cloud sandbox bundles, update your selection, and reserve a cohort hold.";

  static DIALOGS = {
    reserve_cohort_seat: {
      title: "Reserve this cohort hold?",
      sentence: "We will place a cohort seat hold on SkillForge Academy with the details below.",
      confirm: "Reserve cohort hold",
      decline: "Keep browsing",
    },
  };

  static engine = null;
  static defaultReview = null;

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
      document.querySelector("#agent-app details.ns-settings")?.removeAttribute("open");
      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Connect your Mozilla Otari or BYOK key in AI model settings below."
          : "Assistant connected to SkillForge catalog.";
      }
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (err) {
      if (status) {
        status.textContent = "Assistant unavailable; catalog and seat reservation form remain active.";
      }
      console.error("SkillForge assistant boot failed", err);
      return null;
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
    const check = App.page ? App.page.checkHold(args) : { ok: false, reason: "Page not initialized." };
    if (!check.ok) {
      return { refusal: check.reason };
    }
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
