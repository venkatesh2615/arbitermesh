import {
  TRACKS,
  computeDeterministicQuote,
  formatUsd,
  getLiveCalendar,
  validateHoldRequest,
} from "./catalog.js";

/**
 * Page state controller and DOM renderer for SkillForge Academy (Origin 2).
 * Both UI event handlers and `site-actions.js` invoke the same methods on
 * `App.page` so validation, version locking, and rendering share one path.
 */
export class App {
  static page = null;

  constructor() {
    this.version = 1;
    this.selectedTrackId = TRACKS[0].id;
    this.seats = 2;
    this.includeSandboxAddon = true;
    this.cohortDate = getLiveCalendar().cohorts[1].iso;
    this.holds = [];
    this.lastError = null;
  }

  /**
   * Read public page facts directly from the DOM so HTML and agent answers stay synced.
   *
   * :param doc: Document-like object (live DOM or Node test stand-in).
   * :return: Plain object of page policy notes.
   */
  static factsIn(doc = document) {
    const readText = (selector) => doc.querySelector(selector)?.textContent?.trim() || "";
    return {
      attributionPolicy: readText("#attribution-policy"),
      cancellationPolicy: readText("#cancellation-policy"),
      mcpEndpointNote: readText("#mcp-endpoint-note"),
      deskLinkHref: doc.querySelector("#arbitermesh-link")?.getAttribute("href") || "",
    };
  }

  /**
   * Build a serializable snapshot of the catalog, dates, selection, and holds.
   *
   * :return: Plain JSON-safe snapshot.
   */
  getState() {
    const cal = getLiveCalendar();
    const quoted = computeDeterministicQuote(this.selectedTrackId, this.seats, this.includeSandboxAddon);
    return {
      version: this.version,
      today: cal.today,
      cohorts: cal.cohorts,
      tracks: TRACKS.map((t) => ({
        id: t.id,
        title: t.title,
        category: t.category,
        askCents: t.askCents,
        askDisplay: formatUsd(t.askCents),
        deliveryDays: t.deliveryDays,
        seatsAvailable: t.seatsAvailable,
        license: t.license,
        attributionText: t.attributionText,
        prerequisites: [...t.prerequisites],
      })),
      selection: {
        trackId: this.selectedTrackId,
        seats: this.seats,
        includeSandboxAddon: this.includeSandboxAddon,
        cohortDate: this.cohortDate,
        quote: quoted.ok ? quoted.quote : null,
      },
      holds: this.holds.map((h) => ({ ...h })),
      pageFacts: typeof document !== "undefined" ? App.factsIn(document) : {},
    };
  }

  /**
   * Update the active track, seat count, sandbox add-on, or cohort date on the page.
   *
   * :param args: `{ trackId, seats, includeSandboxAddon, cohortDate }`.
   * :return: `{ ok: true, state }` or `{ ok: false, reason, field }`.
   */
  selectTrack(args = {}) {
    const trackId = args.trackId ?? this.selectedTrackId;
    const seats = args.seats ?? this.seats;
    const includeSandboxAddon = args.includeSandboxAddon ?? this.includeSandboxAddon;
    const cohortDate = args.cohortDate ?? this.cohortDate;

    const quoted = computeDeterministicQuote(trackId, seats, includeSandboxAddon);
    if (!quoted.ok) {
      this.lastError = quoted.reason;
      this.render();
      return quoted;
    }

    const validDates = getLiveCalendar().cohorts.map((c) => c.iso);
    if (!validDates.includes(cohortDate)) {
      const err = {
        ok: false,
        reason: `Cohort date must be one of: ${validDates.join(", ")}.`,
        field: "cohortDate",
      };
      this.lastError = err.reason;
      this.render();
      return err;
    }

    this.selectedTrackId = trackId;
    this.seats = seats;
    this.includeSandboxAddon = Boolean(includeSandboxAddon);
    this.cohortDate = cohortDate;
    this.version += 1;
    this.lastError = null;
    this.render();
    return { ok: true, version: this.version, quote: quoted.quote };
  }

  /**
   * Read-only precheck for seat reservation used both before dialog opening and execution.
   *
   * :param args: Reservation payload.
   * :return: `{ ok: true, quote }` or `{ ok: false, reason, field }`.
   */
  checkHold(args) {
    return validateHoldRequest(args, { version: this.version, holds: this.holds });
  }

  /**
   * Commit a seat hold after passing read-only validation and version/total locks.
   *
   * :param args: `{ trackId, seats, cohortDate, includeSandboxAddon, contactName, contactEmail, expectedVersion, expectedTotalCents }`.
   * :return: `{ ok: true, hold, sly_data }` or `{ ok: false, reason, field }`.
   */
  reserveSeat(args) {
    const check = this.checkHold(args);
    if (!check.ok) {
      this.lastError = check.reason;
      this.render();
      return check;
    }

    const holdCode = `SF-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${this.holds.length + 1}`;
    const hold = {
      holdCode,
      trackId: check.quote.trackId,
      title: check.quote.title,
      seats: check.quote.seats,
      includeSandboxAddon: check.quote.includeSandboxAddon,
      cohortDate: args.cohortDate,
      totalCents: check.quote.askCents,
      totalDisplay: check.quote.askDisplay,
      license: check.quote.license,
      contactName: args.contactName.trim(),
      createdAt: new Date().toISOString(),
    };

    this.holds.unshift(hold);
    this.version += 1;
    this.lastError = null;
    this.render();

    return {
      ok: true,
      hold,
      version: this.version,
      sly_data: {
        provider_hold_ref: holdCode,
      },
    };
  }

  render() {
    if (typeof document === "undefined") return;
    const catalogEl = document.querySelector("#catalog-grid");
    const quoteEl = document.querySelector("#quote-summary");
    const holdsEl = document.querySelector("#holds-list");
    const errorEl = document.querySelector("#form-error");

    if (catalogEl) {
      catalogEl.innerHTML = "";
      for (const track of TRACKS) {
        const card = document.createElement("article");
        card.className = `track-card${track.id === this.selectedTrackId ? " selected" : ""}`;
        card.innerHTML = `
          <div class="track-top">
            <span class="pill pill-info">${track.category}</span>
            <span class="pill pill-license">${track.license}</span>
          </div>
          <h3>${track.title}</h3>
          <p class="track-meta">Ask ${formatUsd(track.askCents)} / seat · SLA ${track.deliveryDays}d · ${track.seatsAvailable} seats left</p>
          <ul class="track-list">${track.syllabusHighlights.map((s) => `<li>${s}</li>`).join("")}</ul>
        `;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn-secondary";
        btn.textContent = track.id === this.selectedTrackId ? "Selected" : "Select Track";
        btn.addEventListener("click", () => {
          this.selectTrack({ trackId: track.id });
        });
        card.appendChild(btn);
        catalogEl.appendChild(card);
      }
    }

    if (quoteEl) {
      const quoted = computeDeterministicQuote(this.selectedTrackId, this.seats, this.includeSandboxAddon);
      if (quoted.ok) {
        const q = quoted.quote;
        quoteEl.innerHTML = `
          <div class="quote-row"><span>Track</span><strong>${q.title}</strong></div>
          <div class="quote-row"><span>Seats &amp; Add-on</span><strong>${q.seats} × ${q.includeSandboxAddon ? "+Sandbox" : "Base"}</strong></div>
          <div class="quote-row"><span>Cohort Date</span><strong>${this.cohortDate}</strong></div>
          <div class="quote-row"><span>Volume Discount</span><strong>${(q.discountBps / 100).toFixed(0)}%</strong></div>
          <div class="quote-row total"><span>Total Ask (v${this.version})</span><strong>${q.askDisplay}</strong></div>
        `;
      }
    }

    if (holdsEl) {
      if (!this.holds.length) {
        holdsEl.innerHTML = `<p class="muted">No cohort holds recorded in this session.</p>`;
      } else {
        holdsEl.innerHTML = this.holds
          .map(
            (h) => `
          <div class="hold-item">
            <div><strong>${h.holdCode}</strong> · ${h.title} (${h.seats} seats, ${h.cohortDate})</div>
            <div class="mono">${h.totalDisplay} · ${h.license}</div>
          </div>`
          )
          .join("");
      }
    }

    if (errorEl) {
      errorEl.textContent = this.lastError || "";
      errorEl.hidden = !this.lastError;
    }

    const trackSelect = document.querySelector("#track-select");
    const seatsInput = document.querySelector("#seats-input");
    const addonInput = document.querySelector("#addon-input");
    const dateSelect = document.querySelector("#cohort-date-select");

    if (trackSelect) trackSelect.value = this.selectedTrackId;
    if (seatsInput && document.activeElement !== seatsInput) seatsInput.value = String(this.seats);
    if (addonInput) addonInput.checked = this.includeSandboxAddon;
    if (dateSelect) {
      const cal = getLiveCalendar();
      const optionCount = dateSelect.options?.length ?? dateSelect.children?.length ?? 0;
      if (!optionCount) {
        for (const c of cal.cohorts) {
          const opt = document.createElement("option");
          opt.value = c.iso;
          opt.textContent = `${c.label} (${c.iso})`;
          dateSelect.appendChild(opt);
        }
      }
      dateSelect.value = this.cohortDate;
    }
  }

  bindDom() {
    if (typeof document === "undefined") return;
    const trackSelect = document.querySelector("#track-select");
    const seatsInput = document.querySelector("#seats-input");
    const addonInput = document.querySelector("#addon-input");
    const dateSelect = document.querySelector("#cohort-date-select");
    const holdForm = document.querySelector("#hold-form");

    const syncSelection = () => {
      this.selectTrack({
        trackId: trackSelect?.value,
        seats: Number(seatsInput?.value || 1),
        includeSandboxAddon: Boolean(addonInput?.checked),
        cohortDate: dateSelect?.value,
      });
    };

    trackSelect?.addEventListener("change", syncSelection);
    seatsInput?.addEventListener("input", () => {
      const n = Number(seatsInput.value);
      if (Number.isInteger(n) && n >= 1 && n <= 25) syncSelection();
    });
    seatsInput?.addEventListener("change", syncSelection);
    addonInput?.addEventListener("change", syncSelection);
    dateSelect?.addEventListener("change", syncSelection);

    holdForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      const quoted = computeDeterministicQuote(this.selectedTrackId, this.seats, this.includeSandboxAddon);
      const res = this.reserveSeat({
        trackId: this.selectedTrackId,
        seats: this.seats,
        includeSandboxAddon: this.includeSandboxAddon,
        cohortDate: this.cohortDate,
        contactName: document.querySelector("#contact-name")?.value || "",
        contactEmail: document.querySelector("#contact-email")?.value || "",
        expectedVersion: this.version,
        expectedTotalCents: quoted.ok ? quoted.quote.askCents : 0,
      });
      if (res.ok) {
        holdForm.reset();
        this.render();
      }
    });
  }
}

export function initPage() {
  const page = new App();
  App.page = page;
  if (typeof document !== "undefined") {
    page.bindDom();
    page.render();
  }
  return page;
}

if (typeof document !== "undefined" && document.readyState !== "loading") {
  initPage();
} else if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", initPage);
}
