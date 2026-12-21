import {
  TRACKS,
  computeDeterministicQuote,
  formatUsd,
  getLiveCalendar,
  validateHoldRequest,
} from "./catalog.js";

const PAGE_SIZE = 8;

/**
 * Page state controller for SkillForge Academy (Origin 2).
 * Renders the 8-course enterprise catalog with live category filters, search,
 * pagination, syllabus modal, dynamic bundle quotes, and theme switcher.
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
    this.activeGroup = "All";
    this.searchQuery = "";
    this.currentPage = 1;
  }

  static factsIn(doc = document) {
    const readText = (selector) => doc.querySelector(selector)?.textContent?.trim() || "";
    return {
      attributionPolicy: readText("#attribution-policy"),
      cancellationPolicy: readText("#cancellation-policy"),
      mcpEndpointNote: readText("#mcp-endpoint-note"),
      deskLinkHref: doc.querySelector("#arbitermesh-link")?.getAttribute("href") || "",
    };
  }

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
        group: t.group,
        excerpt: t.excerpt,
        image: t.image,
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

  checkHold(args) {
    return validateHoldRequest(args, { version: this.version, holds: this.holds });
  }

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
      sly_data: { provider_hold_ref: holdCode },
    };
  }

  notify(msg) {
    if (typeof document === "undefined") return;
    const stack = document.querySelector("#sf-toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  applyTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement?.setAttribute?.("data-theme", next);
    try { localStorage.setItem("sf-theme", next); } catch {}
    const btn = document.querySelector("#sf-theme-btn");
    btn?.setAttribute?.("aria-pressed", String(next === "dark"));
    const icon = document.querySelector("#sf-theme-icon");
    if (icon) {
      icon.innerHTML = next === "dark"
        ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`
        : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>`;
    }
  }

  filteredTracks() {
    const q = this.searchQuery.trim().toLowerCase();
    return TRACKS.filter((t) => {
      if (this.activeGroup !== "All" && t.group !== this.activeGroup) return false;
      if (q && !`${t.title} ${t.excerpt || ""} ${t.license} ${t.group} ${t.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  openSyllabus(track) {
    if (typeof document === "undefined") return;
    const dlg = document.querySelector("#sf-syllabus-dialog");
    const body = document.querySelector("#sf-syl-body");
    if (!dlg || !body) return;
    body.innerHTML = `
      <img src="${track.image}" alt="${track.title}" class="course-thumb" style="border-radius:10px;margin-bottom:14px;" />
      <div class="course-badges" style="margin-bottom:8px;">
        <span class="badge badge-cyan">${track.group}</span>
        <span class="badge badge-navy">${track.license}</span>
        <span class="badge badge-neutral">${track.deliveryDays} days · ${track.seatsAvailable} seats left</span>
      </div>
      <h3 id="sf-syl-title" style="margin:0 0 6px;font-size:18px;">${track.title}</h3>
      <p class="small muted" style="margin:0 0 12px;">${track.excerpt}</p>
      <strong class="small" style="display:block;margin-bottom:6px;">Syllabus Highlights</strong>
      <ul style="margin:0 0 12px;padding-left:18px;font-size:13px;display:grid;gap:4px;">
        ${track.syllabusHighlights.map((s) => `<li>${s}</li>`).join("")}
      </ul>
      <strong class="small" style="display:block;margin-bottom:4px;">Prerequisites</strong>
      <p class="small muted" style="margin:0 0 14px;">${track.prerequisites.join(" · ")}</p>
      <div class="review-actions">
        <button type="button" id="sf-syl-close" class="btn btn-secondary">Close</button>
        <button type="button" id="sf-syl-select" class="btn btn-primary">Select · ${formatUsd(track.askCents)}/seat</button>
      </div>
    `;
    body.querySelector("#sf-syl-close")?.addEventListener("click", () => dlg.close?.());
    body.querySelector("#sf-syl-select")?.addEventListener("click", () => {
      this.selectTrack({ trackId: track.id });
      dlg.close?.();
      document.querySelector("#booking-section")?.scrollIntoView?.({ behavior: "smooth" });
      this.notify(`Selected ${track.title}`);
    });
    dlg.showModal?.();
  }

  render() {
    if (typeof document === "undefined") return;
    const catalogEl = document.querySelector("#catalog-grid");
    const quoteEl = document.querySelector("#quote-summary");
    const holdsEl = document.querySelector("#holds-list");
    const errorEl = document.querySelector("#form-error");
    const pageInfo = document.querySelector("#sf-page-info");
    const pageNum = document.querySelector("#sf-page-num");
    const prevBtn = document.querySelector("#sf-prev-page");
    const nextBtn = document.querySelector("#sf-next-page");

    const filtered = this.filteredTracks();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (this.currentPage > totalPages) this.currentPage = totalPages;
    const start = (this.currentPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);

    if (catalogEl) {
      catalogEl.innerHTML = "";
      if (!pageItems.length) {
        catalogEl.innerHTML = `<p class="muted">No courses match your filter. Try clearing the search query.</p>`;
      }
      for (const track of pageItems) {
        const card = document.createElement("article");
        card.className = `course-card${track.id === this.selectedTrackId ? " selected" : ""}`;
        const img = document.createElement("img");
        img.className = "course-thumb";
        img.src = track.image;
        img.width = 640;
        img.height = 360;
        img.loading = "lazy";
        img.decoding = "async";
        img.alt = track.title;

        const bodyDiv = document.createElement("div");
        bodyDiv.className = "course-body";
        bodyDiv.innerHTML = `
          <div class="course-badges">
            <span class="badge badge-cyan">${track.group}</span>
            <span class="badge badge-navy">${track.license}</span>
          </div>
          <h3 class="course-title">${track.title}</h3>
          <p class="course-excerpt">${track.excerpt}</p>
          <div class="course-meta">
            <span class="course-price">${formatUsd(track.askCents)}</span>
            <span class="mono">${track.deliveryDays}d · ${track.seatsAvailable} left</span>
          </div>
        `;
        const actions = document.createElement("div");
        actions.className = "course-actions";
        const sylBtn = document.createElement("button");
        sylBtn.type = "button";
        sylBtn.className = "btn btn-secondary btn-sm";
        sylBtn.textContent = "Syllabus";
        sylBtn.addEventListener("click", () => this.openSyllabus(track));

        const selBtn = document.createElement("button");
        selBtn.type = "button";
        selBtn.className = track.id === this.selectedTrackId ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm";
        selBtn.textContent = track.id === this.selectedTrackId ? "Selected" : "Select";
        selBtn.addEventListener("click", () => {
          this.selectTrack({ trackId: track.id });
          this.notify(`Selected ${track.title}`);
        });

        actions.append(sylBtn, selBtn);
        bodyDiv.appendChild(actions);
        card.append(img, bodyDiv);
        catalogEl.appendChild(card);
      }
    }

    if (pageInfo) {
      pageInfo.textContent = filtered.length
        ? `Showing ${start + 1}–${start + pageItems.length} of ${filtered.length} courses`
        : "Showing 0 courses";
    }
    if (pageNum) pageNum.textContent = `Page ${this.currentPage} / ${totalPages}`;
    if (prevBtn) prevBtn.disabled = this.currentPage <= 1;
    if (nextBtn) nextBtn.disabled = this.currentPage >= totalPages;

    if (quoteEl) {
      const quoted = computeDeterministicQuote(this.selectedTrackId, this.seats, this.includeSandboxAddon);
      if (quoted.ok) {
        const q = quoted.quote;
        quoteEl.innerHTML = `
          <div class="quote-row"><span>Course</span><strong style="text-align:right;max-width:60%;">${q.title}</strong></div>
          <div class="quote-row"><span>Seats &amp; Add-on</span><strong>${q.seats} × ${q.includeSandboxAddon ? "+Sandbox" : "Base"}</strong></div>
          <div class="quote-row"><span>Cohort Date</span><strong>${this.cohortDate}</strong></div>
          <div class="quote-row"><span>Open License</span><strong>${q.license}</strong></div>
          <div class="quote-row"><span>Volume Discount</span><strong>${(q.discountBps / 100).toFixed(0)}%</strong></div>
          <div class="quote-row total"><span>Total Ask (v${this.version})</span><strong>${q.askDisplay}</strong></div>
        `;
      }
    }

    if (holdsEl) {
      if (!this.holds.length) {
        holdsEl.innerHTML = `<p class="small muted">No cohort holds recorded in this session yet.</p>`;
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

    if (trackSelect) {
      const count = trackSelect.options?.length ?? trackSelect.children?.length ?? 0;
      if (!count) {
        for (const t of TRACKS) {
          const opt = document.createElement("option");
          opt.value = t.id;
          opt.textContent = `${t.title} (${formatUsd(t.askCents)})`;
          trackSelect.appendChild(opt);
        }
      }
      trackSelect.value = this.selectedTrackId;
    }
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

    let initialTheme = "light";
    try {
      const saved = localStorage.getItem("sf-theme");
      if (saved === "dark" || saved === "light") initialTheme = saved;
    } catch {}
    this.applyTheme(initialTheme);

    document.querySelector("#sf-theme-btn")?.addEventListener("click", () => {
      const cur = document.documentElement?.getAttribute?.("data-theme") === "dark" ? "dark" : "light";
      this.applyTheme(cur === "dark" ? "light" : "dark");
    });

    const catBar = document.querySelector("#sf-category-pills");
    if (catBar?.children) {
      for (const btn of catBar.children) {
        btn.addEventListener("click", () => {
          this.activeGroup = btn.getAttribute("data-group") || "All";
          this.currentPage = 1;
          for (const other of catBar.children) other.classList?.toggle("active", other === btn);
          this.render();
        });
      }
    }

    document.querySelector("#sf-search-input")?.addEventListener("input", (e) => {
      this.searchQuery = e.target.value || "";
      this.currentPage = 1;
      this.render();
    });

    document.querySelector("#sf-prev-page")?.addEventListener("click", () => {
      if (this.currentPage > 1) { this.currentPage -= 1; this.render(); }
    });
    document.querySelector("#sf-next-page")?.addEventListener("click", () => {
      this.currentPage += 1;
      this.render();
    });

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

    document.querySelector("#sf-negotiate-link")?.addEventListener("click", () => {
      const deskUrl = document.querySelector("#arbitermesh-link")?.getAttribute("href") || "https://arbitermesh-desk.pages.dev/";
      if (typeof window !== "undefined") window.open(`${deskUrl}?track=${encodeURIComponent(this.selectedTrackId)}`, "_blank", "noopener");
    });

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
        this.notify(`Hold confirmed: ${res.hold.holdCode}`);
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
