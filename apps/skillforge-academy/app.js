import {askConsent} from "./vendor/ag-ui-kit/consent.mjs";
const activeHold = h => h.releaseAt ? Date.now()<h.releaseAt : Date.now()<Date.parse(h.createdAt)+1200000;
import {issueHold} from "./reservations.js";
import {
  COURSES,
  COURSE_GROUPS,
  DIFFICULTY_LEVELS,
  OPEN_LICENSES,
  TRACKS,
  computePublicQuote,
  formatUsd,
  getLiveCalendar,
  queryCourses,
  validateHoldRequest,
} from "./catalog.js";

const HOLDS_STORAGE_KEY = "sf-holds-v1";
const THEME_STORAGE_KEY = "sf-theme";
const PROD_DESK_URL = "https://arbitermesh-desk.pages.dev/";
const LOCAL_DESK_URL = "http://127.0.0.1:8080/";

const GROUP_BADGE_CLASS = Object.freeze({
  "Multi-Agent": "badge-indigo",
  "Protocols & MCP": "badge-cyan",
  "AG-UI & Design": "badge-violet",
  "Trust & Security": "badge-emerald",
  "Cloud & LLMOps": "badge-blue",
  "Agentic Commerce": "badge-amber",
});

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatLearners(count) {
  const n = Number(count) || 0;
  if (n >= 1000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  return String(n);
}

function resolveDeskUrl() {
  if (typeof location !== "undefined") {
    const h = location.hostname;
    if (h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1") {
      return LOCAL_DESK_URL;
    }
  }
  return PROD_DESK_URL;
}

function loadSavedHolds() {
  try {
    const raw = globalThis.localStorage?.getItem?.(HOLDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((h) => h && typeof h.holdCode === "string") : [];
  } catch {
    return [];
  }
}

function persistHolds(holds) {
  try {
    globalThis.localStorage?.setItem?.(HOLDS_STORAGE_KEY, JSON.stringify(holds));
  } catch {}
}

/**
 * Page state controller for SkillForge Academy.
 * Preserves the `App.page` contract for `site-actions.js` and Node unit tests
 * while powering the 24-course discovery storefront, Course Detail & Bundle
 * Checkout modal, and persistent slide-over Reservations Bag drawer.
 */
export class App {
  static page = null;

  constructor() {
    this.version = 1;
    this.selectedTrackId = TRACKS[0].id;
    this.seats = 2;
    this.includeSandboxAddon = true;
    this.cohortDate = getLiveCalendar().cohorts[1].iso;
    this.holds = loadSavedHolds();
    this.lastError = null;
    this.activeGroup = "All";
    this.activeDifficulty = "all";
    this.activeLicense = "all";
    this.sortBy = "featured";
    this.searchQuery = "";
    this.currentPage = 1;
    this.pageSize = 8;
    this.onAskCourse = null;
  }

  static factsIn(doc = document) {
    const readText = (selector) => doc.querySelector(selector)?.textContent?.trim() || "";
    return {
      attributionPolicy: readText("#attribution-policy"),
      cancellationPolicy: readText("#cancellation-policy"),
      mcpEndpoint: "/mcp",
      deskLinkHref: doc.querySelector("#arbitermesh-link")?.getAttribute("href") || "",
    };
  }

  getState() {
    const cal = getLiveCalendar();
    const quoted = computePublicQuote(this.selectedTrackId, this.seats, this.includeSandboxAddon);
    return {
      version: this.version,
      today: cal.today,
      cohorts: cal.cohorts,
      tracks: TRACKS.map((t) => ({
        id: t.id,
        title: t.title,
        category: t.category,
        group: t.group,
        difficulty: t.difficulty,
        rating: t.rating,
        learners: t.learners,
        durationHours: t.durationHours,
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
      holds: this.holds.filter(activeHold).map(({title,seats,cohortDate,totalDisplay}) => ({title,seats,cohortDate,totalDisplay})),
      pageFacts: typeof document !== "undefined" ? App.factsIn(document) : {},
    };
  }

  selectTrack(args = {}) {
    const trackId = args.trackId ?? this.selectedTrackId;
    const seats = args.seats ?? this.seats;
    const includeSandboxAddon = args.includeSandboxAddon ?? this.includeSandboxAddon;
    const cohortDate = args.cohortDate ?? this.cohortDate;

    const quoted = computePublicQuote(trackId, seats, includeSandboxAddon);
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
    return validateHoldRequest(args, { version: this.version, holds: this.holds.filter(activeHold) });
  }

  async reserveSeat(args) {
    if(this.saving)return {ok:false,reason:"A hold is already in progress."};
    const check = this.checkHold(args);
    if (!check.ok) {
      this.lastError = check.reason;
      this.render();
      return check;
    }

    this.saving=true;
    let holdCode, releaseAt;
    try {
      holdCode=await (this.holdTransport || issueHold)(args,check.quote.askCents,r=>{releaseAt=r.expires+600000});
    } catch(err) {
      this.lastError=err.message;
      this.render();
      this.notify(err.message);
      return {ok:false,reason:err.message};
    } finally {this.saving=false;}
    const hold = {
      releaseAt,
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
    persistHolds(this.holds);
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

  removeHold(holdCode) {
    const next = this.holds.filter((h) => h.holdCode !== holdCode);
    if (next.length === this.holds.length) return;
    this.holds = next;
    persistHolds(this.holds);
    this.renderBag();
    this.notify(`Removed local copy of ${holdCode}`);
  }

  notify(msg) {
    if (typeof document === "undefined") return;
    const stack = document.querySelector("#sf-toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove?.(), 3000);
  }

  applyTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement?.setAttribute?.("data-theme", next);
    try { globalThis.localStorage?.setItem?.(THEME_STORAGE_KEY, next); } catch {}
    const btn = document.querySelector("#sf-theme-btn");
    btn?.setAttribute?.("aria-pressed", String(next === "dark"));
    const icon = document.querySelector("#sf-theme-icon");
    if (icon) {
      icon.innerHTML = next === "dark"
        ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`
        : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>`;
    }
  }

  currentQueryResult() {
    const first = queryCourses({
      group: this.activeGroup,
      difficulty: this.activeDifficulty,
      license: this.activeLicense,
      query: this.searchQuery,
      sort: this.sortBy,
      page: this.currentPage,
      pageSize: this.pageSize,
    });
    const maxPage = Math.max(1, first.totalPages);
    if (this.currentPage > maxPage) {
      this.currentPage = maxPage;
      return queryCourses({
        group: this.activeGroup,
        difficulty: this.activeDifficulty,
        license: this.activeLicense,
        query: this.searchQuery,
        sort: this.sortBy,
        page: this.currentPage,
        pageSize: this.pageSize,
      });
    }
    return first;
  }

  hasActiveFilters() {
    return (
      this.activeGroup !== "All" ||
      this.activeDifficulty !== "all" ||
      this.activeLicense !== "all" ||
      this.sortBy !== "featured" ||
      Boolean(this.searchQuery.trim())
    );
  }

  resetFilters() {
    this.activeGroup = "All";
    this.activeDifficulty = "all";
    this.activeLicense = "all";
    this.sortBy = "featured";
    this.searchQuery = "";
    this.currentPage = 1;
    const searchEl = document.querySelector("#sf-search-input");
    const diffEl = document.querySelector("#sf-difficulty-select");
    const licEl = document.querySelector("#sf-license-select");
    const sortEl = document.querySelector("#sf-sort-select");
    if (searchEl) searchEl.value = "";
    if (diffEl) diffEl.value = "all";
    if (licEl) licEl.value = "all";
    if (sortEl) sortEl.value = "featured";
    this.syncCategoryActive();
    this.render();
  }

  syncCategoryActive() {
    const catBar = document.querySelector("#sf-category-pills");
    if (!catBar?.children) return;
    for (const btn of catBar.children) {
      const grp = btn.getAttribute?.("data-group") || "All";
      btn.classList?.toggle?.("active", grp === this.activeGroup);
      btn.setAttribute?.("aria-selected", String(grp === this.activeGroup));
    }
  }

  populateCourseDialog(trackId) {
    if (typeof document === "undefined") return;
    const track = COURSES.find((c) => c.id === trackId) || COURSES[0];
    const imgEl = document.querySelector("#sf-cd-image");
    const badgesEl = document.querySelector("#sf-cd-badges");
    const titleEl = document.querySelector("#sf-cd-title");
    const excerptEl = document.querySelector("#sf-cd-excerpt");
    const statsEl = document.querySelector("#sf-cd-stats");
    const modulesEl = document.querySelector("#sf-cd-modules");
    const prereqsEl = document.querySelector("#sf-cd-prereqs");
    const attrEl = document.querySelector("#sf-cd-attribution");

    if (imgEl) {
      imgEl.src = track.image;
      imgEl.alt = track.title;
    }
    if (badgesEl) {
      const groupCls = GROUP_BADGE_CLASS[track.group] || "badge-navy";
      badgesEl.innerHTML = `
        <span class="badge ${groupCls}">${escapeHtml(track.group)}</span>
        <span class="badge badge-neutral">${escapeHtml(track.difficulty)}</span>
        <span class="badge badge-navy">${escapeHtml(track.license)}</span>
      `;
    }
    if (titleEl) titleEl.textContent = track.title;
    if (excerptEl) excerptEl.textContent = track.excerpt;
    if (statsEl) {
      statsEl.innerHTML = `
        <span><span class="course-star">★</span> <strong>${escapeHtml(track.rating.toFixed(1))}</strong></span>
        <span>· ${escapeHtml(formatLearners(track.learners))} learners</span>
        <span>· ${escapeHtml(track.durationHours)}h live labs</span>
        <span>· ${escapeHtml(track.deliveryDays)}d SLA</span>
        <span>· ${escapeHtml(track.seatsAvailable)} seats per cohort</span>
      `;
    }
    if (modulesEl) {
      modulesEl.innerHTML = (track.syllabusModules || [])
        .map(
          (m, idx) => `
          <details class="sf-module-item"${idx === 0 ? " open" : ""}>
            <summary>
              <span>${idx + 1}. ${escapeHtml(m.title)}</span>
              <span class="sf-module-hrs">${escapeHtml(m.durationHours)}h</span>
            </summary>
            <p class="sf-module-body">${escapeHtml(m.summary)}</p>
          </details>`
        )
        .join("");
    }
    if (prereqsEl) {
      prereqsEl.innerHTML = (track.prerequisites || [])
        .map((p) => `<span class="badge badge-neutral">${escapeHtml(p)}</span>`)
        .join("");
    }
    if (attrEl) {
      attrEl.textContent = `Attribution: ${track.attributionText} · ${track.category}`;
    }
  }

  openCourseModal(trackId) {
    if (typeof document === "undefined") return;
    if (trackId && trackId !== this.selectedTrackId) {
      this.selectTrack({ trackId });
    }
    this.populateCourseDialog(this.selectedTrackId);
    this.renderCheckoutFields();
    const dlg = document.querySelector("#sf-course-dialog");
    dlg?.showModal?.();
  }

  closeCourseModal() {
    if (typeof document === "undefined") return;
    const dlg = document.querySelector("#sf-course-dialog");
    if (dlg?.open) dlg.close?.();
  }

  setBagOpen(open) {
    if (typeof document === "undefined") return;
    const drawer = document.querySelector("#sf-bag-drawer");
    const backdrop = document.querySelector("#sf-bag-backdrop");
    const btn = document.querySelector("#sf-bag-btn");
    if (!drawer) return;
    drawer.hidden = !open;
    drawer.classList?.toggle?.("open", open);
    drawer.setAttribute?.("aria-hidden", String(!open));
    if (backdrop) backdrop.hidden = !open;
    btn?.setAttribute?.("aria-expanded", String(open));
    if (open) this.renderBag();
  }

  renderDynamicCopy() {
    const total = COURSES.length;
    if (document.title !== undefined) {
      document.title = `SkillForge Academy — ${total} Enterprise AI & Open Agentic Web Courses`;
    }

    const browseCta = document.querySelector("#sf-hero-browse-cta");
    if (browseCta) browseCta.textContent = `Browse ${total} Courses`;
    const searchEl = document.querySelector("#sf-search-input");
    if (searchEl) searchEl.placeholder = `Search ${total} courses, licenses, topics…`;
    const catBar = document.querySelector("#sf-category-pills");
    if (catBar?.children) {
      for (const btn of catBar.children) {
        if ((btn.getAttribute?.("data-group") || "") === "All") {
          btn.textContent = `All (${total})`;
        }
      }
    }
  }

  renderCheckoutFields() {
    const quoteEl = document.querySelector("#quote-summary");
    const errorEl = document.querySelector("#form-error");
    const trackSelect = document.querySelector("#track-select");
    const seatsInput = document.querySelector("#seats-input");
    const addonInput = document.querySelector("#addon-input");
    const dateSelect = document.querySelector("#cohort-date-select");

    if (quoteEl) {
      const quoted = computePublicQuote(this.selectedTrackId, this.seats, this.includeSandboxAddon);
      if (quoted.ok) {
        const q = quoted.quote;
        const track = COURSES.find((c) => c.id === q.trackId);
        const unitCents = track ? track.askCents : 0;
        const addonCents = q.includeSandboxAddon ? 15000 : 0;
        const grossCents = (unitCents + addonCents) * q.seats;
        const discountPct = (q.discountBps / 100).toFixed(0);
        const savingsCents = Math.max(0, grossCents - q.askCents);

        quoteEl.innerHTML = `
          <div class="quote-row"><span>Base (${q.seats} × ${formatUsd(unitCents)})</span><strong>${formatUsd(unitCents * q.seats)}</strong></div>
          <div class="quote-row"><span>Cloud Sandbox (30d)</span><strong>${addonCents ? formatUsd(addonCents * q.seats) : "Not included"}</strong></div>
          <div class="quote-row"><span>Cohort Start</span><strong>${escapeHtml(this.cohortDate)}</strong></div>
          <div class="quote-row${savingsCents > 0 ? " savings" : ""}">
            <span>Volume Discount (${discountPct}%)</span>
            <strong>${savingsCents > 0 ? `-${formatUsd(savingsCents)}` : "$0.00"}</strong>
          </div>
          <div class="quote-row total"><span>Team total</span><strong>${q.askDisplay}</strong></div>
        `;
      }
    }

    if (errorEl) {
      errorEl.textContent = this.lastError || "";
      errorEl.hidden = !this.lastError;
    }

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

    if (seatsInput && document.activeElement !== seatsInput) {
      seatsInput.value = String(this.seats);
    }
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

  renderBag() {
    const countBadge = document.querySelector("#sf-bag-count");
    const summaryEl = document.querySelector("#sf-bag-summary");
    const listEl = document.querySelector("#sf-bag-list");
    const active=this.holds.filter(activeHold);
    const totalCents=active.reduce((sum,h)=>sum+Number(h.totalCents||0),0);
    if(countBadge){ countBadge.textContent=String(active.length); countBadge.hidden=!active.length; }
    if(summaryEl)summaryEl.textContent=active.length+" active · "+formatUsd(totalCents)+" · "+(this.holds.length-active.length)+" archived";
    if (!listEl) return;

    listEl.innerHTML = "";
    if (!this.holds.length) {
      const empty = document.createElement("div");
      empty.className = "sf-bag-empty";
      empty.innerHTML = `
        <strong>No cohort holds yet</strong>
        <p class="small muted" style="margin:0;">Select any course to configure team seats, preview volume discounts, and reserve a hold.</p>
      `;
      listEl.appendChild(empty);
      return;
    }

    for (const h of this.holds) {
      const item = document.createElement("div");
      item.className = "hold-item";
      item.innerHTML = `
        <div class="hold-item-top">
          <div class="hold-item-title">${activeHold(h)?"":"Archived · "}${escapeHtml(h.title)}</div>
          <span class="badge badge-cyan mono">${escapeHtml(h.holdCode)}</span>
        </div>
        <div class="hold-item-meta">
          <span>${escapeHtml(h.seats)} seat${h.seats === 1 ? "" : "s"}${h.includeSandboxAddon ? " + Sandbox" : ""} · ${escapeHtml(h.cohortDate)}</span>
          <strong class="mono">${escapeHtml(h.totalDisplay)}</strong>
        </div>
      `;
      const foot = document.createElement("div");
      foot.className = "hold-item-foot";
      const meta = document.createElement("span");
      meta.className = "small muted";
      meta.textContent = `${h.license}${h.contactName ? ` · ${h.contactName}` : ""}`;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-ghost btn-xs";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => this.removeHold(h.holdCode));
      foot.append(meta, removeBtn);
      item.appendChild(foot);
      listEl.appendChild(item);
    }
  }

  render() {
    if (typeof document === "undefined") return;
    const catalogEl = document.querySelector("#catalog-grid");
    const pageInfo = document.querySelector("#sf-page-info");
    const pageButtons = document.querySelector("#sf-page-buttons");
    const prevBtn = document.querySelector("#sf-prev-page");
    const nextBtn = document.querySelector("#sf-next-page");
    const resetBtn = document.querySelector("#sf-reset-filters");

    const res = this.currentQueryResult();
    const { items, total, page, pageSize, totalPages } = res;
    const startIdx = total ? (page - 1) * pageSize + 1 : 0;
    const endIdx = total ? Math.min(total, startIdx + items.length - 1) : 0;

    if (resetBtn) resetBtn.hidden = !this.hasActiveFilters();

    if (catalogEl) {
      catalogEl.innerHTML = "";
      if (!items.length) {
        const empty = document.createElement("div");
        empty.className = "course-empty";
        empty.innerHTML = `<p class="muted" style="margin:0;">No courses match your current filters.</p>`;
        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "btn btn-secondary btn-sm";
        clearBtn.textContent = "Reset Filters";
        clearBtn.addEventListener("click", () => this.resetFilters());
        empty.appendChild(clearBtn);
        catalogEl.appendChild(empty);
      }

      for (let idx = 0; idx < items.length; idx += 1) {
        const track = items[idx];
        const card = document.createElement("article");
        card.className = `course-card${track.id === this.selectedTrackId ? " selected" : ""}`;
        card.setAttribute?.("tabindex", "0");
        card.setAttribute?.("role", "button");
        card.setAttribute?.("aria-label", `View details for ${track.title}`);

        const media = document.createElement("div");
        media.className = "course-media";
        const img = document.createElement("img");
        img.className = "course-thumb";
        img.src = track.image;
        img.width = 640;
        img.height = 360;
        img.loading = idx < 4 ? "eager" : "lazy";
        img.decoding = "async";
        img.alt = track.title;

        const overlay = document.createElement("div");
        overlay.className = "course-media-overlay";
        overlay.innerHTML = `
          <span class="course-diff-chip">${escapeHtml(track.difficulty)}</span>
          <span class="course-dur-chip">${escapeHtml(track.durationHours)}h</span>
        `;
        media.append(img, overlay);

        const bodyDiv = document.createElement("div");
        bodyDiv.className = "course-body";
        const groupCls = GROUP_BADGE_CLASS[track.group] || "badge-navy";
        bodyDiv.innerHTML = `
          <div class="course-badges">
            <span class="badge ${groupCls}">${escapeHtml(track.group)}</span>
            <span class="badge badge-navy">${escapeHtml(track.license)}</span>
          </div>
          <h3 class="course-title">${escapeHtml(track.title)}</h3>
          <p class="course-excerpt">${escapeHtml(track.excerpt)}</p>
          <div class="course-stats">
            <span class="course-rating"><span class="course-star">★</span> ${escapeHtml(track.rating.toFixed(1))}</span>
            <span>· ${escapeHtml(formatLearners(track.learners))} learners</span>
            <span>· ${escapeHtml(track.deliveryDays)}d SLA · ${escapeHtml(track.seatsAvailable)} per cohort</span>
          </div>
        `;

        const meta = document.createElement("div");
        meta.className = "course-meta";
        const priceWrap = document.createElement("div");
        priceWrap.className = "course-price-wrap";
        priceWrap.innerHTML = `<span class="course-price">${escapeHtml(formatUsd(track.askCents))}</span><span class="course-unit">/seat</span>`;

        const actions = document.createElement("div");
        actions.className = "course-actions";

        const askBtn = document.createElement("button");
        askBtn.type = "button";
        askBtn.className = "btn btn-ghost btn-xs";
        askBtn.textContent = "Ask AI";
        askBtn.title = `Ask SkillForge AI about ${track.title}`;
        askBtn.addEventListener("click", (e) => {
          e.stopPropagation?.();
          this.selectTrack({ trackId: track.id });
          this.onAskCourse?.(track);
        });

        const viewBtn = document.createElement("button");
        viewBtn.type = "button";
        viewBtn.className = "btn btn-secondary btn-xs";
        viewBtn.textContent = "View Details";
        viewBtn.addEventListener("click", (e) => {
          e.stopPropagation?.();
          this.openCourseModal(track.id);
        });

        actions.append(askBtn, viewBtn);
        meta.append(priceWrap, actions);
        bodyDiv.appendChild(meta);
        card.append(media, bodyDiv);

        card.addEventListener("click", () => this.openCourseModal(track.id));
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault?.();
            this.openCourseModal(track.id);
          }
        });

        catalogEl.appendChild(card);
      }
    }

    if (pageInfo) {
      pageInfo.textContent = total
        ? `Showing ${startIdx}–${endIdx} of ${total} courses`
        : "Showing 0 courses";
    }
    if (prevBtn) prevBtn.disabled = page <= 1;
    if (nextBtn) nextBtn.disabled = page >= totalPages;

    if (pageButtons) {
      pageButtons.innerHTML = "";
      const pagesToShow = Math.max(1, totalPages);
      for (let i = 1; i <= pagesToShow; i++) {
        const pBtn = document.createElement("button");
        pBtn.type = "button";
        pBtn.className = `sf-page-btn${i === page ? " active" : ""}`;
        pBtn.textContent = String(i);
        pBtn.setAttribute?.("aria-label", `Page ${i}`);
        if (i === page) pBtn.setAttribute?.("aria-current", "page");
        pBtn.addEventListener("click", () => {
          this.currentPage = i;
          this.render();
          document.querySelector("#catalog-section")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
        });
        pageButtons.appendChild(pBtn);
      }
    }

    this.renderCheckoutFields();
    this.renderBag();
  }

  bindDom() {
    if (typeof document === "undefined") return;

    const deskUrl = resolveDeskUrl();
    const deskLink = document.querySelector("#arbitermesh-link");
    const footerDeskLink = document.querySelector("#sf-footer-desk-link");
    deskLink?.setAttribute?.("href", deskUrl);
    footerDeskLink?.setAttribute?.("href", deskUrl);

    let initialTheme = "light";
    try {
      const saved = globalThis.localStorage?.getItem?.(THEME_STORAGE_KEY);
      if (saved === "dark" || saved === "light") initialTheme = saved;
    } catch {}
    this.applyTheme(initialTheme);
    this.renderDynamicCopy();

    document.querySelector("#sf-theme-btn")?.addEventListener("click", () => {
      const cur = document.documentElement?.getAttribute?.("data-theme") === "dark" ? "dark" : "light";
      this.applyTheme(cur === "dark" ? "light" : "dark");
    });

    const catBar = document.querySelector("#sf-category-pills");
    if (catBar?.children) {
      const existingGroups = new Set(
        Array.from(catBar.children).map((el) => el.getAttribute?.("data-group") || "")
      );
      if (!existingGroups.size) {
        const allBtn = document.createElement("button");
        allBtn.type = "button";
        allBtn.className = "sf-cat-btn active";
        allBtn.setAttribute("data-group", "All");
        allBtn.textContent = `All (${COURSES.length})`;
        catBar.appendChild(allBtn);
        for (const group of COURSE_GROUPS) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "sf-cat-btn";
          btn.setAttribute("data-group", group);
          btn.textContent = group;
          catBar.appendChild(btn);
        }
      }
      for (const btn of catBar.children) {
        btn.addEventListener("click", () => {
          this.activeGroup = btn.getAttribute?.("data-group") || "All";
          this.currentPage = 1;
          this.syncCategoryActive();
          this.render();
        });
      }
    }

    const diffSelect = document.querySelector("#sf-difficulty-select");
    if (diffSelect && !(diffSelect.options?.length > 1 || diffSelect.children?.length > 1)) {
      for (const level of DIFFICULTY_LEVELS) {
        const opt = document.createElement("option");
        opt.value = level;
        opt.textContent = level;
        diffSelect.appendChild(opt);
      }
    }

    const licSelect = document.querySelector("#sf-license-select");
    if (licSelect && !(licSelect.options?.length > 1 || licSelect.children?.length > 1)) {
      for (const lic of OPEN_LICENSES) {
        const opt = document.createElement("option");
        opt.value = lic;
        opt.textContent = lic;
        licSelect.appendChild(opt);
      }
    }

    diffSelect?.addEventListener("change", (e) => {
      this.activeDifficulty = e.target.value || "all";
      this.currentPage = 1;
      this.render();
    });
    licSelect?.addEventListener("change", (e) => {
      this.activeLicense = e.target.value || "all";
      this.currentPage = 1;
      this.render();
    });
    document.querySelector("#sf-sort-select")?.addEventListener("change", (e) => {
      this.sortBy = e.target.value || "featured";
      this.currentPage = 1;
      this.render();
    });
    document.querySelector("#sf-per-page-select")?.addEventListener("change", (e) => {
      const n = Number(e.target.value);
      if (n === 8 || n === 12) {
        this.pageSize = n;
        this.currentPage = 1;
        this.render();
      }
    });
    document.querySelector("#sf-reset-filters")?.addEventListener("click", () => this.resetFilters());

    document.querySelector("#sf-search-input")?.addEventListener("input", (e) => {
      this.searchQuery = e.target.value || "";
      this.currentPage = 1;
      this.render();
    });

    document.querySelector("#sf-prev-page")?.addEventListener("click", () => {
      if (this.currentPage > 1) {
        this.currentPage -= 1;
        this.render();
        document.querySelector("#catalog-section")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      }
    });
    document.querySelector("#sf-next-page")?.addEventListener("click", () => {
      this.currentPage += 1;
      this.render();
      document.querySelector("#catalog-section")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    });

    // Reservations Bag Drawer
    document.querySelector("#sf-bag-btn")?.addEventListener("click", () => this.setBagOpen(true));
    document.querySelector("#sf-bag-close")?.addEventListener("click", () => this.setBagOpen(false));
    document.querySelector("#sf-bag-backdrop")?.addEventListener("click", () => this.setBagOpen(false));
    document.querySelector("#sf-bag-browse-btn")?.addEventListener("click", () => {
      this.setBagOpen(false);
      document.querySelector("#catalog-section")?.scrollIntoView?.({ behavior: "smooth" });
    });

    // Course Detail & Checkout Modal
    const courseDlg = document.querySelector("#sf-course-dialog");
    document.querySelector("#sf-cd-close")?.addEventListener("click", () => this.closeCourseModal());
    courseDlg?.addEventListener("click", (e) => {
      if (e.target === courseDlg) this.closeCourseModal();
    });
    document.querySelector("#sf-cd-ask-btn")?.addEventListener("click", () => {
      const track = COURSES.find((c) => c.id === this.selectedTrackId) || COURSES[0];
      this.closeCourseModal();
      this.onAskCourse?.(track);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const bag = document.querySelector("#sf-bag-drawer");
        if (bag?.classList?.contains?.("open")) this.setBagOpen(false);
      }
    });

    // Checkout form bindings inside modal
    const trackSelect = document.querySelector("#track-select");
    const seatsInput = document.querySelector("#seats-input");
    const addonInput = document.querySelector("#addon-input");
    const dateSelect = document.querySelector("#cohort-date-select");
    const holdForm = document.querySelector("#hold-form");

    const syncSelection = () => {
      const nextTrackId = trackSelect?.value || this.selectedTrackId;
      const result=this.selectTrack({
        trackId: nextTrackId,
        seats: Number(seatsInput?.value || 1),
        includeSandboxAddon: Boolean(addonInput?.checked),
        cohortDate: dateSelect?.value || this.cohortDate,
      });
      seatsInput?.setCustomValidity(result.ok?"":result.reason);
      if(!result.ok){this.notify(result.reason);return;}
      this.populateCourseDialog(this.selectedTrackId);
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
      if(!holdForm.reportValidity())return;
      const targetBase = resolveDeskUrl();
      if (typeof window !== "undefined") {
        const query=new URLSearchParams({track:this.selectedTrackId,seats:this.seats,date:this.cohortDate,lab:this.includeSandboxAddon?"1":"0"});
        window.open(targetBase+"?"+query, "_blank", "noopener,noreferrer");
      }
    });

    holdForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const quoted = computePublicQuote(this.selectedTrackId, this.seats, this.includeSandboxAddon);
      if(!quoted.ok){this.notify(quoted.reason);return;}
      const version=this.version;
      if(!await askConsent("Review demo hold",quoted.quote.title+" · "+this.seats+" seats · "+this.cohortDate+" · "+(this.includeSandboxAddon?"with lab":"without lab")+"\n"+quoted.quote.askDisplay+" total. Temporary hold only. No charge or enrollment.","Confirm demo hold"))return;
      if(version!==this.version){this.notify("Selection changed. Review again.");return;}
      const res = await this.reserveSeat({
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
        holdForm.reset?.();
        this.closeCourseModal();
        this.setBagOpen(true);
        this.notify(`Hold confirmed: ${res.hold.holdCode}`);
      }
    });
  }
}

export function initPage() {
  const page = new App();
  App.page = page;
  if (typeof document !== "undefined") {
    page.bindDom();
    if(typeof window!=="undefined" && window.setInterval)window.setInterval(()=>page.renderBag(),30000);
    page.render();
  }
  return page;
}

if (typeof document !== "undefined" && document.readyState !== "loading") {
  initPage();
} else if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", initPage);
}
