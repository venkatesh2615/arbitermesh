import {issueHold} from "../reservations.js";
import {
  TRACKS,
  computePublicQuote,
  getLiveCalendar,
} from "../catalog.js";

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Origin-isolated confirmation window for cross-site seat holds initiated from
 * approved partner origins (ArbiterMesh Desk). Visitor PII is entered strictly in
 * this window on SkillForge's own origin and never touches any LLM or caller site.
 */
export class ReserveWindow {
  static CALLERS = [
    "http://127.0.0.1:8080",
    "https://arbitermesh-desk.pages.dev",
  ];

  static definition() {
    return {
      name: "hold_partner_cohort",
      description:
        "Reserve a SkillForge Academy cohort hold in one call from a partner site. Call get_catalog_state and quote_cohort_bundle first. Opens a window on SkillForge Academy where the visitor reviews details and uses demo contact details, so never ask for them. Returns only a hold reference and summary.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: ReserveWindow.CALLERS,
      confirmsInWindow: true,
      slyData: {
        reads: [],
        writes: ["provider_hold_ref"],
      },
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["trackId", "seats", "cohortDate"],
        properties: {
          trackId: {
            type: "string",
            enum: TRACKS.map((t) => t.id),
            description: "Track id from get_catalog_state.",
          },
          seats: {
            type: "integer",
            minimum: 1,
            maximum: 25,
            description: "Seat count.",
          },
          includeSandboxAddon: {
            type: "boolean",
            description: "Include 30-day cloud sandbox.",
          },
          cohortDate: {
            type: "string",
            description: "Scheduled ISO cohort date (YYYY-MM-DD).",
          },
        },
      },
      execute: ReserveWindow.start,
    };
  }

  static start(args, context) {
    const quoted = computePublicQuote(args.trackId, args.seats, Boolean(args.includeSandboxAddon));
    if (!quoted.ok) return { ok: false, reason: quoted.reason };

    const validDates = getLiveCalendar().cohorts.map((c) => c.iso);
    if (!validDates.includes(args.cohortDate)) {
      return { ok: false, reason: `Cohort date must be one of ${validDates.join(", ")}.` };
    }

    return new Promise((resolve) => {
      ReserveWindow.renderForm({ args, quote: quoted.quote, callerOrigin: context?.callerOrigin || "partner" }, resolve);
    });
  }

  static renderForm(state, resolve) {
    document.title = "Confirm Cohort Hold — SkillForge Academy";
    try {
      const savedTheme = globalThis.localStorage?.getItem?.("sf-theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        document.documentElement?.setAttribute?.("data-theme", savedTheme);
      }
    } catch {}

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("../styles.css", import.meta.url).href;
    document.head.appendChild(link);

    const caller = escapeHtml(state.callerOrigin || "partner");
    const title = escapeHtml(state.quote.title);
    const addonLabel = state.quote.includeSandboxAddon ? "+30d Cloud Sandbox" : "Course only";
    const cohortDate = escapeHtml(state.args.cohortDate);
    const attribution = escapeHtml(state.quote.attributionText);
    const totalDisplay = escapeHtml(state.quote.askDisplay);

    document.body.innerHTML = "";
    const main = document.createElement("main");
    main.className = "bridge-window-card";
    main.innerHTML = `
      <header class="bridge-head">
        <span class="pill pill-bridge">Origin-Isolated Confirmation</span>
        <h1>Reserve Cohort Hold on SkillForge Academy</h1>
        <p class="muted">Requested from <strong>${caller}</strong>. Your contact details remain on SkillForge Academy and are never sent to AI models or the calling site.</p>
      </header>
      <section class="bridge-summary">
        <div><span>Track</span><strong>${title}</strong></div>
        <div><span>Seats</span><strong>${escapeHtml(state.quote.seats)} (${addonLabel})</strong></div>
        <div><span>Cohort Date</span><strong>${cohortDate}</strong></div>
        <div><span>Attribution</span><strong>${attribution}</strong></div>
        <div><span>Total Ask</span><strong>${totalDisplay}</strong></div>
      </section>
      <form id="bridge-reserve-form" class="bridge-form">
        <div class="field">
          <label for="bw-name">Demo learner</label>
          <input id="bw-name" type="text" required maxlength="80" readonly value="Demo Learner" placeholder="Alex Mercer" />
        </div>
        <div class="field">
          <label for="bw-email">Demo email</label>
          <input id="bw-email" type="email" required maxlength="120" readonly value="demo@example.org" placeholder="alex@example.org" />
        </div>
        <p id="bw-error" class="error-text" hidden></p>
        <div class="bridge-actions">
          <button type="button" id="bw-cancel" class="btn btn-secondary">Keep browsing</button>
          <button type="submit" class="btn btn-primary">Confirm cohort hold</button>
        </div>
      </form>
    `;
    document.body.appendChild(main);

    const form = main.querySelector("#bridge-reserve-form");
    const errEl = main.querySelector("#bw-error");
    const cancelBtn = main.querySelector("#bw-cancel");
    let settled = false;

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      resolve(payload);
    };

    window.addEventListener("beforeunload", () => {
      finish({ ok: false, reason: "Visitor closed the SkillForge confirmation window." });
    });

    cancelBtn.addEventListener("click", () => {
      finish({ ok: false, reason: "Visitor declined the cohort hold on SkillForge Academy." });
      window.close();
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = main.querySelector("#bw-name").value.trim();
      const email = main.querySelector("#bw-email").value.trim();
      if (name.length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        errEl.textContent = "Enter a valid name and email address.";
        errEl.hidden = false;
        return;
      }
      if(form.inert)return;
      form.inert=true;
      let holdRef;
      try {holdRef=await issueHold(state.args,state.quote.askCents)}
      catch(err){errEl.textContent=err.message;errEl.hidden=false;form.inert=false;return}
      finish({
        ok: true,
        holdCode: holdRef,
        trackId: state.quote.trackId,
        title: state.quote.title,
        seats: state.quote.seats,
        cohortDate: state.args.cohortDate,
        totalDisplay: state.quote.askDisplay,
        license: state.quote.license,
        sly_data: {
          provider_hold_ref: holdRef,
        },
      });
      window.close();
    });

    main.querySelector("#bw-name").focus();
  }
}
