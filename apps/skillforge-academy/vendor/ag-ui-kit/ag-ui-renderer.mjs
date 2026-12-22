/**
 * AG-UI v1.0 Visual Harness Renderer, Live Multi-Step Progress Tree,
 * Telemetry Popovers, Thread History UI, and Model Picker Popover.
 */

import { AG_UI_EVENTS } from "./ag-ui-adapter.mjs";
import { escapeHtml, renderStreamingMarkdown, splitReasoningContent } from "./markdown-stream.mjs";
import { getActiveSelection, listReadyOptions } from "./provider-vault.mjs";

const ICON_PATHS = Object.freeze({
  brain: `<path d="M9.5 3a3.5 3.5 0 0 0-3.42 2.75A3 3 0 0 0 4 8.6a3 3 0 0 0 .85 2.1A3.2 3.2 0 0 0 4 12.8a3.2 3.2 0 0 0 2.5 3.12A3.5 3.5 0 0 0 12 18.5V4.8A2.8 2.8 0 0 0 9.5 3Z" /><path d="M14.5 3a3.5 3.5 0 0 1 3.42 2.75A3 3 0 0 1 20 8.6a3 3 0 0 1-.85 2.1A3.2 3.2 0 0 1 20 12.8a3.2 3.2 0 0 1-2.5 3.12A3.5 3.5 0 0 1 12 18.5" />`,
  user: `<circle cx="12" cy="8" r="4" /><path d="M5 20a7 7 0 0 1 14 0" />`,
  book: `<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5Z" /><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20" />`,
  globe: `<circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3a13.5 13.5 0 0 1 0 18a13.5 13.5 0 0 1 0-18Z" />`,
  scale: `<path d="M12 3v17" /><path d="M5 7h14" /><path d="M8 20h8" /><path d="m5 7-2.5 6a3.2 3.2 0 0 0 5 0L5 7Z" /><path d="m19 7-2.5 6a3.2 3.2 0 0 0 5 0L19 7Z" />`,
  shield: `<path d="M12 3 5 6v5.5c0 4.6 3 8.1 7 9.5 4-1.4 7-4.9 7-9.5V6l-7-3Z" /><path d="m9.5 12 1.8 1.8 3.5-3.6" />`,
  tool: `<path d="M14.7 6.3a4.5 4.5 0 0 0-5.9 5.9L4 17l3 3 4.8-4.8a4.5 4.5 0 0 0 5.9-5.9l-2.6 2.6-2-2 2.6-2.6Z" />`,
  check: `<path d="m5 12.5 4.5 4.5L19 7.5" />`,
  cross: `<path d="m6.5 6.5 11 11" /><path d="m17.5 6.5-11 11" />`,
  chevron: `<path d="m6 15 6-6 6 6" />`,
  stop: `<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />`,
  gauge: `<circle cx="12" cy="13" r="8" /><path d="M12 13l3.5-3.5" /><path d="M9.5 2.5h5" />`,
  copy: `<rect x="9" y="9" width="10" height="11" rx="2" /><path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" />`,
  thumbUp: `<path d="M7 11v9H4v-9h3Zm0 0 4.2-6.6a1.6 1.6 0 0 1 2.9.9L13.5 10H19a2 2 0 0 1 2 2.3l-1.1 6.1A2 2 0 0 1 17.9 20H7" />`,
  thumbDown: `<path d="M17 13V4h3v9h-3Zm0 0-4.2 6.6a1.6 1.6 0 0 1-2.9-.9L10.5 14H5a2 2 0 0 1-2-2.3l1.1-6.1A2 2 0 0 1 6.1 4H17" />`,
  speaker: `<path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" />`,
  pencil: `<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4L16.5 3.5Z" />`,
  trash: `<path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="m6 7 1 13h10l1-13" />`,
  plus: `<path d="M12 5v14" /><path d="M5 12h14" />`,
  arrowRight: `<path d="M5 12h14" /><path d="m13 6 6 6-6 6" />`,
});

function svgIcon(name, cls = "agui-svg", size = 14) {
  const path = ICON_PATHS[name] || ICON_PATHS.brain;
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

function pickStepIcon(label = "", hint = "") {
  if (hint && ICON_PATHS[hint]) return hint;
  const s = `${hint} ${label}`.toLowerCase();
  if (/(shield|sly_data|private|privacy|guard|safety|vault|secret|redact|hitl|consent|approve|verify)/.test(s)) return "shield";
  if (/(scale|arbit|compare|negotiat|deal|quote|price|rank|score|evaluat|audit|judge|policy|balance)/.test(s)) return "scale";
  if (/(globe|web|search|website|remote|http|peer|browser|fetch|api|discover|scout|network|url)/.test(s)) return "globe";
  if (/(book|catalog|course|skill|doc|syllabus|curriculum|knowledge|guide|lesson|rubric|read)/.test(s)) return "book";
  if (/(user|coordinator|profile|auth|buyer|learner|student|account|session|router)/.test(s)) return "user";
  if (/(tool|mcp|rest|sql|query|exec|calc|function|call|lookup)/.test(s)) return "tool";
  return "brain";
}

function formatDurationSec(ms) {
  const val = Number(ms);
  if (!Number.isFinite(val) || val < 0) return "0.0s";
  const sec = val / 1000;
  if (sec < 10) return `${sec.toFixed(1)}s`;
  return `${Math.round(sec)}s`;
}

function formatPreciseSec(ms) {
  const val = Number(ms);
  if (!Number.isFinite(val) || val < 0) return "—";
  if (val < 1000) return `${Math.round(val)}ms`;
  return `${(val / 1000).toFixed(2)}s`;
}

function formatInt(n) {
  const val = Number(n);
  if (!Number.isFinite(val)) return "0";
  return Math.round(val).toLocaleString();
}

function formatClockTime(ts) {
  const d = ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function formatShortRelativeTime(ts) {
  const val = Number(ts);
  if (!Number.isFinite(val) || val <= 0) return "";
  const diffSec = Math.floor((Date.now() - val) / 1000);
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  try {
    return new Date(val).toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function stripMarkdownForSpeech(raw) {
  return String(raw || "")
    .replace(/```[\s\S]*?```/g, " Code block omitted. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<(think|reasoning)>[\s\S]*?<\/(think|reasoning)>/gi, "")
    .replace(/[#*_~>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const FRIENDLY_STEP_INFO = Object.freeze({
  deal_coordinator: { title: "Deal Assistant", detail: "Planning the best way to answer your question" },
  catalog_scout: { title: "Course Researcher", detail: "Checking courses, syllabi, and licensing terms" },
  terms_auditor: { title: "Pricing & Terms Analyst", detail: "Comparing prices, delivery times, and discounts" },
  settlement_clerk: { title: "Agreement Specialist", detail: "Preparing your confirmation and receipt" },
  skillforge_concierge: { title: "Course Advisor", detail: "Reviewing courses, dates, and team pricing" },
  seat_registrar: { title: "Seat Reservation Helper", detail: "Checking seat availability and hold details" },
  get_desk_state: { title: "Reviewing your current request", detail: "Loading your active bundle and saved options" },
  research_catalog_portfolio: { title: "Researching courses & options", detail: "Comparing syllabi, outcomes, and vendor fit" },
  evaluate_nash_arbiter: { title: "Finding the fairest price", detail: "Checking discounts, delivery times, and license fit" },
  simulate_bundle_scenarios: { title: "Checking team size discounts", detail: "Comparing effective per-seat costs across tiers" },
  stage_deal_shortlist: { title: "Updating your shortlist", detail: "Refreshing the recommended deal on your screen" },
  verify_provenance_receipt: { title: "Verifying receipt authenticity", detail: "Checking the signature and record integrity" },
  commit_deal_agreement: { title: "Preparing agreement approval", detail: "Getting details ready for your confirmation" },
  get_catalog_state: { title: "Checking course catalog & dates", detail: "Loading available tracks and upcoming cohorts" },
  quote_cohort_bundle: { title: "Calculating your team price", detail: "Applying volume discounts and add-ons" },
  select_cohort_track: { title: "Updating your selected course", detail: "Applying your chosen options on the page" },
  hold_partner_cohort: { title: "Checking partner hold options", detail: "Confirming availability with SkillForge Academy" },
  reserve_cohort_seat: { title: "Preparing seat reservation", detail: "Getting details ready for your confirmation" },
  list_skillforge_tracks: { title: "Browsing SkillForge Academy", detail: "Fetching live courses and schedules" },
  compute_bundle_quote: { title: "Getting a live price quote", detail: "Checking current partner bundle pricing" },
  verify_attribution_policy: { title: "Checking licensing terms", detail: "Confirming open-source reuse requirements" },
});

function lookupFriendlyStep(rawName) {
  const norm = String(rawName || "")
    .replace(/^mcp_/, "")
    .replace(/^website_/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return FRIENDLY_STEP_INFO[norm] || null;
}

function formatFriendlyToolArgs(raw) {
  if (!raw) return "";
  let obj = raw;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw); } catch { return raw.replace(/\s+/g, " ").trim().slice(0, 88); }
  }
  if (!obj || typeof obj !== "object") return "";
  if (typeof obj.request === "string" && obj.request.trim()) {
    const clean = obj.request.replace(/\s+/g, " ").trim();
    return clean.length > 88 ? `${clean.slice(0, 85)}…` : clean;
  }
  const parts = [];
  if (obj.query) parts.push(`Looking for "${String(obj.query).slice(0, 28)}"`);
  if (obj.group) parts.push(String(obj.group));
  if (obj.seats) parts.push(`${obj.seats} seat${Number(obj.seats) === 1 ? "" : "s"}`);
  if (Array.isArray(obj.seatCounts) && obj.seatCounts.length) parts.push(`Team sizes: ${obj.seatCounts.join(", ")}`);
  if (obj.includeSandboxAddon === true) parts.push("with cloud sandbox");
  if (obj.maxDeliveryDays) parts.push(`up to ${obj.maxDeliveryDays}d delivery`);
  if (obj.requireOpenLicense === true) parts.push("open license only");
  return parts.join(" · ");
}

function humanizeStepName(name) {
  const friendly = lookupFriendlyStep(name);
  if (friendly) return friendly.title;
  return String(name || "Step")
    .replace(/^website_/, "")
    .replace(/^mcp_/, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export class AgUiThreadView {
  constructor({
    container,
    eventBus,
    assistantName = "AI Assistant",
    onOrbState,
    onWelcomeToggle,
    onFollowUpClick,
    onFeedback,
    onStatsChange,
    onStopRequested,
  } = {}) {
    this.container = container;
    this.eventBus = eventBus;
    this.assistantName = assistantName;
    this.onOrbState = onOrbState || (() => {});
    this.onWelcomeToggle = onWelcomeToggle || (() => {});
    this.onFollowUpClick = onFollowUpClick || null;
    this.onFeedback = onFeedback || null;
    this.onStatsChange = onStatsChange || null;
    this.onStopRequested = onStopRequested || null;

    this.messages = new Map();
    this.tools = new Map();
    this.rafPending = false;
    this._dirtyEls = new Set();
    this._runSawStreamedText = false;
    this._runStopped = false;
    this._runErrored = false;
    this._runStartedAt = null;
    this._activeMessageId = null;
    this._activeTree = null;
    this._activeSkeleton = null;
    this._liveTimerId = null;
    this._activeFollowUpsEl = null;
    this._activePopoverCleanup = null;
    this._speakingBtn = null;
    this._lastStats = null;

    if (eventBus?.addEventListener) {
      eventBus.addEventListener("agui", (e) => this.handleEvent(e.detail));
    }
    if (container?.addEventListener) {
      container.addEventListener("click", (e) => {
        const copyBtn = e.target?.closest?.(".md-copy-btn");
        if (copyBtn) {
          const code = copyBtn.getAttribute("data-copy-code") || "";
          this._copyText(code);
          copyBtn.textContent = "Copied";
          setTimeout(() => { copyBtn.textContent = "Copy"; }, 1400);
          return;
        }
        const expandBtn = e.target?.closest?.(".md-table-expand-btn");
        if (expandBtn) {
          const tbl = expandBtn.closest(".md-table-block")?.querySelector("table");
          if (tbl) this._openTableModal(tbl);
        }
      });
    }
  }

  _openTableModal(tableEl) {
    if (typeof document === "undefined" || !tableEl) return;
    document.querySelector(".md-table-dialog")?.remove();
    const dlg = document.createElement("dialog");
    dlg.className = "md-table-dialog";
    dlg.setAttribute("aria-label", "Expanded comparison table");
    dlg.innerHTML = `
      <div class="md-table-dlg-head">
        <strong>Comparison Table</strong>
        <button type="button" class="md-table-expand-btn" data-close-table="1" aria-label="Close table view">Close ✕</button>
      </div>
      <div class="md-table-dlg-body"></div>
    `;
    dlg.querySelector(".md-table-dlg-body")?.appendChild(tableEl.cloneNode(true));
    const close = () => {
      try { dlg.close?.(); } catch {}
      dlg.remove();
    };
    dlg.querySelector("[data-close-table]")?.addEventListener("click", close);
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) close(); });
    dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); close(); });
    document.body.appendChild(dlg);
    dlg.showModal?.();
  }

  _copyText(text) {
    if (globalThis.navigator?.clipboard?.writeText) {
      return globalThis.navigator.clipboard.writeText(text).catch(() => {});
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand?.("copy");
      ta.remove();
    } catch {}
    return Promise.resolve();
  }

  _closeActivePopover() {
    if (this._activePopoverCleanup) {
      const cleanup = this._activePopoverCleanup;
      this._activePopoverCleanup = null;
      cleanup();
    }
  }

  _stopSpeech() {
    try { globalThis.speechSynthesis?.cancel?.(); } catch {}
    if (this._speakingBtn) {
      this._speakingBtn.classList.remove("active");
      this._speakingBtn.setAttribute("aria-pressed", "false");
      this._speakingBtn.setAttribute("aria-label", "Read aloud");
      this._speakingBtn.setAttribute("title", "Read aloud");
      this._speakingBtn.innerHTML = svgIcon("speaker", "agui-svg", 14);
      this._speakingBtn = null;
    }
  }

  _removeSkeleton() {
    if (this._activeSkeleton) {
      this._activeSkeleton.remove();
      this._activeSkeleton = null;
    }
  }

  _mountSkeleton() {
    if (!this.container) return null;
    this._removeSkeleton();
    const skel = document.createElement("div");
    skel.className = "agui-skeleton";
    skel.setAttribute("role", "status");
    skel.setAttribute("aria-label", "Generating response");
    skel.innerHTML = `
      <span class="agui-skel-bar agui-skel-1"></span>
      <span class="agui-skel-bar agui-skel-2"></span>
      <span class="agui-skel-bar agui-skel-3"></span>
    `;
    if (this._activeTree?.el?.parentNode === this.container) {
      this._activeTree.el.insertAdjacentElement("afterend", skel);
    } else {
      this.container.appendChild(skel);
    }
    this._activeSkeleton = skel;
    this._scrollBottom();
    return skel;
  }

  beginWorking(label = "Working…") {
    if (!this.container) return null;
    this.onWelcomeToggle(false);
    this._closeActivePopover();

    // Reuse active running tree if caller invoked beginWorking() just before RUN_STARTED.
    if (this._activeTree && this._activeTree.state === "running") {
      if (label && label !== "Working…") this._setTreeLabel(label);
      if (!this._activeSkeleton && !this._runSawStreamedText) this._mountSkeleton();
      return this._activeTree.el;
    }

    // Clear stale follow-up chips once the user begins a new turn.
    if (this._activeFollowUpsEl) {
      this._activeFollowUpsEl.remove();
      this._activeFollowUpsEl = null;
    }

    this._runSawStreamedText = false;
    this._runStopped = false;
    this._runErrored = false;
    this._runStartedAt = Date.now();
    this._activeMessageId = null;

    const details = document.createElement("details");
    details.className = "agui-progress-tree running";
    details.setAttribute("open", "");
    details.innerHTML = `
      <summary class="agui-pt-summary">
        <span class="agui-pt-brain">${svgIcon("brain", "agui-svg", 14)}</span>
        <span class="agui-pt-label">${escapeHtml(label)}</span>
        <span class="agui-pt-elapsed mono tnum">0.0s</span>
        <span class="agui-pt-count mono" hidden></span>
        ${typeof this.onStopRequested === "function"
          ? `<button type="button" class="agui-pt-stop-btn" aria-label="Stop generating" title="Stop generating">${svgIcon("stop", "agui-svg", 10)}</button>`
          : ""}
        <span class="agui-pt-chevron">${svgIcon("chevron", "agui-svg", 13)}</span>
      </summary>
      <div class="agui-pt-steps" role="list"></div>
    `;

    const stopBtn = details.querySelector(".agui-pt-stop-btn");
    if (stopBtn) {
      stopBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onStopRequested?.();
      });
    }

    this.container.appendChild(details);
    this._activeTree = {
      el: details,
      labelEl: details.querySelector(".agui-pt-label"),
      elapsedEl: details.querySelector(".agui-pt-elapsed"),
      countEl: details.querySelector(".agui-pt-count"),
      stopBtn,
      stepsEl: details.querySelector(".agui-pt-steps"),
      rows: new Map(),
      startedAt: this._runStartedAt,
      state: "running",
      finalized: false,
    };

    this._startLiveTimer();
    this._mountSkeleton();
    this.onOrbState("thinking");
    this._scrollBottom();
    return details;
  }

  _startLiveTimer() {
    this._stopLiveTimer();
    this._liveTimerId = setInterval(() => {
      const tree = this._activeTree;
      if (!tree || tree.state !== "running") {
        this._stopLiveTimer();
        return;
      }
      const elapsedMs = Date.now() - tree.startedAt;
      if (tree.elapsedEl) tree.elapsedEl.textContent = `${(elapsedMs / 1000).toFixed(1)}s`;
      for (const row of tree.rows.values()) {
        if (row.status === "running" && row.msEl && row.startedAt) {
          row.msEl.textContent = `${((Date.now() - row.startedAt) / 1000).toFixed(1)}s`;
        }
      }
      if (tree.rows.size <= 1 && !this._runSawStreamedText && tree.labelEl) {
        if (elapsedMs > 9000) tree.labelEl.textContent = "Still thinking — preparing response…";
        else if (elapsedMs > 4000) tree.labelEl.textContent = "Choosing the best checks to run…";
        else tree.labelEl.textContent = "Thinking through your request…";
      }
    }, 250);
  }

  _stopLiveTimer() {
    if (this._liveTimerId) {
      clearInterval(this._liveTimerId);
      this._liveTimerId = null;
    }
    if (this._activeTree?.elapsedEl) {
      this._activeTree.elapsedEl.hidden = true;
    }
  }

  _setTreeLabel(text) {
    if (this._activeTree?.labelEl) this._activeTree.labelEl.textContent = text;
  }

  _updateTreeCount() {
    if (!this._activeTree?.countEl) return;
    const n = this._activeTree.rows.size;
    if (n > 0) {
      this._activeTree.countEl.hidden = false;
      this._activeTree.countEl.textContent = `${n}`;
    } else {
      this._activeTree.countEl.hidden = true;
    }
  }

  _renderRowStateIcon(status) {
    if (status === "running") return `<span class="agui-pt-spinner" aria-hidden="true"></span>`;
    if (status === "error") return `<span class="agui-pt-err-ic">${svgIcon("cross", "agui-svg", 11)}</span>`;
    if (status === "stopped") return `<span class="agui-pt-stop-dot" aria-hidden="true"></span>`;
    return `<span class="agui-pt-ok-ic">${svgIcon("check", "agui-svg", 11)}</span>`;
  }

  _upsertProgressRow(key, { label, icon, status = "running", durationMs = null, detail = "" } = {}) {
    if (!this._activeTree) {
      this.beginWorking();
    }
    const tree = this._activeTree;
    if (!tree?.stepsEl) return;

    const cleanLabel = label || humanizeStepName(key);
    const iconName = pickStepIcon(cleanLabel, icon);
    let row = tree.rows.get(key);

    if (!row) {
      const el = document.createElement("div");
      el.className = `agui-pt-row ${status}`;
      el.setAttribute("role", "listitem");
      el.innerHTML = `
        <span class="agui-pt-icon">${svgIcon(iconName, "agui-svg", 13)}</span>
        <span class="agui-pt-text">
          <span class="agui-pt-title">${escapeHtml(cleanLabel)}</span>
          <span class="agui-pt-detail"${detail ? "" : " hidden"}>${escapeHtml(detail)}</span>
        </span>
        <span class="agui-pt-ms mono"></span>
        <span class="agui-pt-state">${this._renderRowStateIcon(status)}</span>
      `;
      tree.stepsEl.appendChild(el);
      row = {
        el,
        startedAt: Date.now(),
        status,
        titleEl: el.querySelector(".agui-pt-title"),
        detailEl: el.querySelector(".agui-pt-detail"),
        msEl: el.querySelector(".agui-pt-ms"),
        stateEl: el.querySelector(".agui-pt-state"),
      };
      tree.rows.set(key, row);
      this._updateTreeCount();
    } else {
      row.status = status;
      row.el.className = `agui-pt-row ${status}`;
      if (label && row.titleEl) row.titleEl.textContent = cleanLabel;
      if (detail && row.detailEl) {
        row.detailEl.textContent = detail;
        row.detailEl.hidden = false;
      }
      if (row.stateEl) row.stateEl.innerHTML = this._renderRowStateIcon(status);
    }

    const ms = durationMs !== null && durationMs !== undefined
      ? Math.max(0, Math.round(Number(durationMs)))
      : status === "running"
        ? null
        : Math.max(0, Date.now() - row.startedAt);
    if (row.msEl) {
      row.msEl.textContent = ms !== null && Number.isFinite(ms) ? `${ms}ms` : "";
    }
    this._scrollBottom();
  }

  _finalizeRunningRows(finalStatus, stopElapsed = true) {
    if (!this._activeTree) return;
    for (const row of this._activeTree.rows.values()) {
      if (row.status === "running") {
        row.status = finalStatus;
        row.el.className = `agui-pt-row ${finalStatus}`;
        if (row.stateEl) row.stateEl.innerHTML = this._renderRowStateIcon(finalStatus);
        if (stopElapsed && row.msEl && !row.msEl.textContent) {
          row.msEl.textContent = `${Math.max(0, Date.now() - row.startedAt)}ms`;
        }
      }
    }
    if (this._activeTree.stopBtn) this._activeTree.stopBtn.hidden = true;
  }

  _getLatestAssistantEntry() {
    if (this._activeMessageId && this.messages.has(this._activeMessageId)) {
      return this.messages.get(this._activeMessageId);
    }
    let last = null;
    for (const entry of this.messages.values()) last = entry;
    return last;
  }

  clear() {
    this._closeActivePopover();
    this._stopSpeech();
    this.messages.clear();
    this.tools.clear();
    this._dirtyEls.clear();
    this._runSawStreamedText = false;
    this._runStopped = false;
    this._runErrored = false;
    this._runStartedAt = null;
    this._activeMessageId = null;
    this._activeTree = null;
    this._activeSkeleton = null;
    this._liveTimerId = null;
    this._activeFollowUpsEl = null;
    if (this.container) this.container.innerHTML = "";
    this.onWelcomeToggle(true);
    this.onOrbState("idle");
  }

  appendUserMessage(text, coursePreview = null) {
    if (!this.container || !text) return;
    this.onWelcomeToggle(false);
    const el = document.createElement("div");
    el.className = "agui-msg agui-user";
    const chip = coursePreview
      ? `<div class="agui-course-chip"><img src="${escapeHtml(coursePreview.image)}" alt="" /><span>${escapeHtml(coursePreview.title)}</span></div>`
      : "";
    el.innerHTML = `${chip}<div class="agui-bubble agui-bubble-user">${escapeHtml(text)}</div>`;
    this.container.appendChild(el);
    this._scrollBottom();
  }

  appendAssistantCard({ title, html, tone = "info" }) {
    if (!this.container) return null;
    this.onWelcomeToggle(false);
    const card = document.createElement("div");
    card.className = `agui-a2ui-card agui-tone-${tone}`;
    card.innerHTML = `${title ? `<div class="agui-a2ui-title">${escapeHtml(title)}</div>` : ""}${html}`;
    this.container.appendChild(card);
    this._scrollBottom();
    return card;
  }

  /**
   * Append a CRUSE declarative presentation node produced by untouched `runtime/ui.js`.
   */
  appendPresentation(domNode) {
    if (!this.container || !domNode) return null;
    this.onWelcomeToggle(false);
    const slot = document.createElement("div");
    slot.className = "agui-cruse-slot";
    slot.appendChild(domNode);
    this.container.appendChild(slot);
    this._scrollBottom();
    return slot;
  }

  appendHitlGate({
    title,
    subtitle,
    rows = [],
    confirmLabel = "Approve",
    declineLabel = "Decline",
    alwaysLabel = "",
    returnStringDecision = false,
  }) {
    const useString = Boolean(returnStringDecision || alwaysLabel);
    if (!this.container) return Promise.resolve(useString ? "decline" : false);
    this.onWelcomeToggle(false);
    this.onOrbState("approval");
    return new Promise((resolve) => {
      const card = document.createElement("div");
      card.className = "agui-hitl-card";
      card.setAttribute("role", "alertdialog");
      const alwaysBtnHtml = alwaysLabel
        ? `<button type="button" class="agui-btn agui-always-btn" data-hitl="always" aria-label="${escapeHtml(alwaysLabel)}">${escapeHtml(alwaysLabel)}</button>`
        : "";
      card.innerHTML = `
        <div class="agui-hitl-head"><span class="agui-dot amber"></span><strong>${escapeHtml(title)}</strong></div>
        ${subtitle ? `<p class="agui-hitl-sub">${escapeHtml(subtitle)}</p>` : ""}
        <dl class="agui-hitl-grid">
          ${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join("")}
        </dl>
        <div class="agui-hitl-actions">
          <button type="button" class="agui-btn agui-btn-ghost" data-hitl="no" data-d="decline" aria-label="${escapeHtml(declineLabel)}">${escapeHtml(declineLabel)}</button>
          ${alwaysBtnHtml}
          <button type="button" class="agui-btn agui-btn-approve" data-hitl="yes" aria-label="${escapeHtml(confirmLabel)}">${escapeHtml(confirmLabel)}</button>
        </div>
      `;
      const done = (decision) => {
        card.querySelectorAll("button").forEach((b) => { b.disabled = true; });
        const actions = card.querySelector(".agui-hitl-actions");
        const isAllow = decision === "allow" || decision === true;
        const isAlways = decision === "always";
        if (actions) {
          const verdictCls = isAlways ? "always" : isAllow ? "ok" : "no";
          const verdictText = isAlways ? "Always allowed" : isAllow ? "Approved" : "Declined";
          actions.innerHTML = `<span class="agui-hitl-verdict ${verdictCls}">${verdictText}</span>`;
        }
        this.onOrbState(isAllow || isAlways ? "tool" : "idle");
        resolve(useString ? decision : Boolean(isAllow || isAlways));
      };
      card.querySelector('[data-hitl="yes"]')?.addEventListener("click", () => done("allow"));
      card.querySelector('[data-hitl="always"]')?.addEventListener("click", () => done("always"));
      card.querySelector('[data-hitl="no"]')?.addEventListener("click", () => done("decline"));
      this.container.appendChild(card);
      this._scrollBottom();
    });
  }

  _ensureAssistantEntry(messageId, model = "") {
    let entry = this.messages.get(messageId);
    if (entry) return entry;
    const displayName = (model || this.assistantName).replace(/^models\//, "");
    const wrap = document.createElement("div");
    wrap.className = "agui-msg agui-assistant";
    wrap.dataset.messageId = String(messageId);
    wrap.innerHTML = `
      <div class="agui-meta">
        <span class="agui-agent-dot"></span>
        <span class="agui-agent-name">${escapeHtml(displayName)}</span>
        <span class="agui-stream-tag" hidden>Streaming</span>
      </div>
      <details class="agui-reasoning" hidden>
        <summary><span class="agui-r-label">Thinking…</span></summary>
        <div class="agui-reasoning-body"></div>
      </details>
      <div class="agui-bubble agui-bubble-assistant md-body"></div>
    `;
    this.container.appendChild(wrap);
    entry = {
      id: String(messageId),
      wrap,
      raw: "",
      startedAt: Date.now(),
      ts: Date.now(),
      streaming: false,
      model: displayName,
      feedback: null,
      stats: null,
      actionsEl: null,
      reasoningEl: wrap.querySelector(".agui-reasoning"),
      reasoningLabel: wrap.querySelector(".agui-r-label"),
      reasoningBody: wrap.querySelector(".agui-reasoning-body"),
      bodyEl: wrap.querySelector(".agui-bubble-assistant"),
      streamTag: wrap.querySelector(".agui-stream-tag"),
      nameEl: wrap.querySelector(".agui-agent-name"),
    };
    this.messages.set(messageId, entry);
    return entry;
  }

  upsertAssistantText(messageId, rawText, { streaming = false, model = "" } = {}) {
    if (!this.container) return;
    if (!rawText && !streaming) return;
    this.onWelcomeToggle(false);
    this._removeSkeleton();
    const entry = this._ensureAssistantEntry(messageId, model);
    if (model && entry.nameEl) {
      entry.model = model.replace(/^models\//, "");
      entry.nameEl.textContent = entry.model;
    }
    this._activeMessageId = messageId;
    entry.raw = rawText;
    entry.streaming = streaming;
    this._scheduleRender(entry);
  }

  _renderEntryNow(item) {
    if (!item) return;
    const { reasoning, answer, thinkingOpen } = splitReasoningContent(item.raw);
    const secs = Math.max(0.1, (Date.now() - item.startedAt) / 1000).toFixed(1);
    if (reasoning && item.reasoningEl && item.reasoningBody && item.reasoningLabel) {
      item.reasoningEl.hidden = false;
      item.reasoningBody.textContent = reasoning;
      item.reasoningLabel.textContent = thinkingOpen && item.streaming ? `Thinking… (${secs}s)` : `Thought for ${secs}s`;
      if (thinkingOpen && item.streaming) item.reasoningEl.setAttribute("open", "");
      else if (!thinkingOpen) item.reasoningEl.removeAttribute("open");
    }
    if (item.bodyEl) {
      const clean = answer.trim();
      if (!clean && !item.streaming) {
        item.wrap.remove();
        this.messages.delete(item.id);
        return false;
      }
      const rendered = renderStreamingMarkdown(clean, { streaming: item.streaming });
      item.bodyEl.innerHTML = `${rendered}${item.streaming ? '<span class="agui-caret" aria-hidden="true"></span>' : ""}`;
    }
    if (item.streamTag) item.streamTag.hidden = !item.streaming;
    return true;
  }

  _scheduleRender(entry) {
    this._dirtyEls.add(entry);
    if (this.rafPending) return;
    this.rafPending = true;
    const flush = () => {
      this.rafPending = false;
      for (const item of this._dirtyEls) this._renderEntryNow(item);
      this._dirtyEls.clear();
      this._scrollBottom();
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(flush);
    else flush();
  }

  _buildStatsPopoverHtml(stats) {
    if (!stats || typeof stats !== "object") {
      return `
        <div class="agui-sp-head"><span>Reply Telemetry</span></div>
        <p class="agui-sp-empty">No telemetry recorded for this reply.</p>
      `;
    }
    const inputTokens = Number(stats.inputTokens ?? stats.promptTokens ?? 0);
    const outputTokens = Number(stats.outputTokens ?? stats.completionTokens ?? 0);
    const cacheRead = Number(stats.cacheRead ?? 0);
    const cacheWrite = Number(stats.cacheWrite ?? 0);
    const totalTokens = Number(stats.totalTokens ?? (inputTokens + outputTokens));
    const tokPerSec = stats.tokPerSec !== undefined && stats.tokPerSec !== null && Number.isFinite(Number(stats.tokPerSec))
      ? `${Math.round(Number(stats.tokPerSec))}`
      : "—";
    const rows = [
      ["First token", stats.ttftMs != null ? formatPreciseSec(stats.ttftMs) : "—"],
      ["Total", stats.totalMs != null ? formatDurationSec(stats.totalMs) : "—"],
      ["Tok/s", tokPerSec],
      ["Input", formatInt(inputTokens)],
      ["Output", formatInt(outputTokens)],
      ["Cache read", formatInt(cacheRead)],
      ["Cache write", formatInt(cacheWrite)],
      ["Total tokens", formatInt(totalTokens)],
    ];
    if (stats.breakdown && typeof stats.breakdown === "object") {
      rows.push(["System & tools", `${formatInt(stats.breakdown.systemTokens)} × ${stats.breakdown.modelHops || 1}`]);
      rows.push(["Tool context", formatInt(stats.breakdown.toolContextTokens)]);
      rows.push(["History", formatInt(stats.breakdown.historyTokens)]);
    }
    const badgeLabel = stats.sourceLabel || (stats.estimated ? "Estimated" : "Provider");
    return `
      <div class="agui-sp-head">
        <span>Reply Telemetry</span>
        <span class="agui-sp-est">${escapeHtml(badgeLabel)}</span>
      </div>
      <dl class="agui-sp-grid">
        ${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd class="mono tnum">${escapeHtml(v)}</dd>`).join("")}
      </dl>
    `;
  }

  _attachActionBar(entry) {
    if (!entry?.wrap?.isConnected && !this.container?.contains?.(entry?.wrap)) return;
    if (entry.actionsEl) {
      entry.actionsEl.remove();
      entry.actionsEl = null;
    }

    const bar = document.createElement("div");
    bar.className = "agui-msg-actions";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Assistant message actions");

    const speechSupported = Boolean(globalThis.speechSynthesis?.speak);
    const timeLabel = formatClockTime(entry.ts);
    const upActive = entry.feedback === "up";
    const downActive = entry.feedback === "down";

    bar.innerHTML = `
      <span class="agui-stats-anchor">
        <button type="button" class="agui-act-btn agui-act-stats" title="Response telemetry" aria-label="Response telemetry" aria-expanded="false">
          ${svgIcon("gauge", "agui-svg", 14)}
        </button>
      </span>
      <button type="button" class="agui-act-btn agui-act-copy" title="Copy markdown" aria-label="Copy markdown">
        ${svgIcon("copy", "agui-svg", 14)}
      </button>
      <button type="button" class="agui-act-btn agui-act-up${upActive ? " active" : ""}" title="Helpful" aria-label="Helpful" aria-pressed="${upActive ? "true" : "false"}">
        ${svgIcon("thumbUp", "agui-svg", 14)}
      </button>
      <button type="button" class="agui-act-btn agui-act-down${downActive ? " active" : ""}" title="Not helpful" aria-label="Not helpful" aria-pressed="${downActive ? "true" : "false"}">
        ${svgIcon("thumbDown", "agui-svg", 14)}
      </button>
      <button type="button" class="agui-act-btn agui-act-speak" title="${speechSupported ? "Read aloud" : "Read aloud unavailable"}" aria-label="Read aloud" aria-pressed="false"${speechSupported ? "" : " disabled"}>
        ${svgIcon("speaker", "agui-svg", 14)}
      </button>
      ${timeLabel ? `<span class="agui-msg-time mono tnum">${escapeHtml(timeLabel)}</span>` : ""}
    `;

    // Telemetry popover toggle (outside-click & Escape dismiss).
    const statsAnchor = bar.querySelector(".agui-stats-anchor");
    const statsBtn = bar.querySelector(".agui-act-stats");
    statsBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const existing = statsAnchor.querySelector(".agui-msg-stats-popover");
      if (existing) {
        this._closeActivePopover();
        return;
      }
      this._closeActivePopover();
      const pop = document.createElement("div");
      pop.className = "agui-msg-stats-popover";
      pop.setAttribute("role", "dialog");
      pop.setAttribute("aria-label", "Message telemetry");
      pop.innerHTML = this._buildStatsPopoverHtml(entry.stats);
      statsAnchor.appendChild(pop);
      statsBtn.setAttribute("aria-expanded", "true");
      statsBtn.classList.add("active");

      const onOutside = (ev) => {
        if (!statsAnchor.contains(ev.target)) this._closeActivePopover();
      };
      const onKey = (ev) => {
        if (ev.key === "Escape") this._closeActivePopover();
      };
      document.addEventListener("pointerdown", onOutside);
      document.addEventListener("keydown", onKey);
      this._activePopoverCleanup = () => {
        pop.remove();
        statsBtn.setAttribute("aria-expanded", "false");
        statsBtn.classList.remove("active");
        document.removeEventListener("pointerdown", onOutside);
        document.removeEventListener("keydown", onKey);
      };
    });

    // Copy raw Markdown.
    const copyBtn = bar.querySelector(".agui-act-copy");
    copyBtn?.addEventListener("click", () => {
      this._copyText(entry.raw || "");
      copyBtn.classList.add("copied");
      copyBtn.innerHTML = `${svgIcon("check", "agui-svg", 13)}<span>Copied</span>`;
      setTimeout(() => {
        copyBtn.classList.remove("copied");
        copyBtn.innerHTML = svgIcon("copy", "agui-svg", 14);
      }, 1500);
    });

    // Thumbs up / down feedback toggle.
    const upBtn = bar.querySelector(".agui-act-up");
    const downBtn = bar.querySelector(".agui-act-down");
    const setFeedback = (choice) => {
      const next = entry.feedback === choice ? null : choice;
      entry.feedback = next;
      upBtn.classList.toggle("active", next === "up");
      upBtn.setAttribute("aria-pressed", next === "up" ? "true" : "false");
      downBtn.classList.toggle("active", next === "down");
      downBtn.setAttribute("aria-pressed", next === "down" ? "true" : "false");
      this.onFeedback?.(entry.id, next);
    };
    upBtn?.addEventListener("click", () => setFeedback("up"));
    downBtn?.addEventListener("click", () => setFeedback("down"));

    // Read aloud via Web Speech API with Stop toggle.
    const speakBtn = bar.querySelector(".agui-act-speak");
    speakBtn?.addEventListener("click", () => {
      if (!speechSupported) return;
      if (this._speakingBtn === speakBtn) {
        this._stopSpeech();
        return;
      }
      this._stopSpeech();
      const plain = stripMarkdownForSpeech(entry.raw);
      if (!plain || typeof SpeechSynthesisUtterance !== "function") return;
      const utt = new SpeechSynthesisUtterance(plain);
      const reset = () => {
        if (this._speakingBtn === speakBtn) this._stopSpeech();
      };
      utt.onend = reset;
      utt.onerror = reset;
      this._speakingBtn = speakBtn;
      speakBtn.classList.add("active");
      speakBtn.setAttribute("aria-pressed", "true");
      speakBtn.setAttribute("aria-label", "Stop reading");
      speakBtn.setAttribute("title", "Stop reading");
      speakBtn.innerHTML = svgIcon("stop", "agui-svg", 11);
      try { globalThis.speechSynthesis.speak(utt); } catch { reset(); }
    });

    entry.wrap.appendChild(bar);
    entry.actionsEl = bar;
  }

  _appendStoppedIndicator(entry) {
    if (entry && entry.raw && entry.raw.trim()) {
      if (!entry.wrap.querySelector(".agui-stopped-badge")) {
        const badge = document.createElement("span");
        badge.className = "agui-stopped-badge";
        badge.innerHTML = `${svgIcon("stop", "agui-svg", 9)}<span>Generation stopped</span>`;
        entry.wrap.appendChild(badge);
      }
      return;
    }
    if (!this.container) return;
    const pill = document.createElement("div");
    pill.className = "agui-stopped-pill";
    pill.innerHTML = `${svgIcon("stop", "agui-svg", 10)}<span>Generation stopped</span>`;
    this.container.appendChild(pill);
  }

  markStopped() {
    this._runStopped = true;
    this._stopLiveTimer();
    this._removeSkeleton();

    if (this._activeTree && this._activeTree.state === "running") {
      this._activeTree.state = "stopped";
      this._activeTree.finalized = true;
      this._activeTree.el.className = "agui-progress-tree stopped";
      this._setTreeLabel("Stopped");
      this._finalizeRunningRows("stopped", true);
    }

    const entry = this._getLatestAssistantEntry();
    let hasPartial = false;
    if (entry && (entry.streaming || (this._activeMessageId && entry.id === this._activeMessageId))) {
      entry.streaming = false;
      this._dirtyEls.delete(entry);
      const kept = this._renderEntryNow(entry);
      hasPartial = Boolean(kept && entry.raw?.trim());
      if (hasPartial) this._attachActionBar(entry);
    }

    this._appendStoppedIndicator(hasPartial ? entry : null);
    this._activeTree = null;
    this._activeMessageId = null;
    this._runStartedAt = null;
    this.onOrbState("idle");
    this._scrollBottom();
  }

  finishTurn(stats = null, followUps = null) {
    this._stopLiveTimer();
    this._removeSkeleton();

    const entry = this._getLatestAssistantEntry();
    let renderedAnswer = false;
    if (entry) {
      entry.streaming = false;
      this._dirtyEls.delete(entry);
      renderedAnswer = Boolean(this._renderEntryNow(entry));
      if (renderedAnswer) {
        if (stats && typeof stats === "object") entry.stats = stats;
        entry.ts = entry.ts || Date.now();
        this._attachActionBar(entry);
      }
    }

    const durationMs = stats?.totalMs ?? (this._runStartedAt ? Date.now() - this._runStartedAt : 0);
    if (this._activeTree && !this._runStopped && !this._runErrored) {
      this._activeTree.state = "done";
      this._activeTree.finalized = true;
      this._activeTree.el.className = "agui-progress-tree done";
      this._setTreeLabel(`Done in ${formatDurationSec(durationMs)}`);
      this._finalizeRunningRows("done", true);
      if (renderedAnswer) {
        this._activeTree.el.open = false;
      }
    }

    if (Array.isArray(followUps)) {
      this.setFollowUps(followUps);
    }

    if (stats && typeof stats === "object") {
      this._lastStats = stats;
      this.onStatsChange?.(stats);
    }

    this._activeTree = null;
    this._activeMessageId = null;
    this._runStartedAt = null;
    this._runStopped = false;
    this._runErrored = false;
    this._scrollBottom();
  }

  setFollowUps(chips = []) {
    if (this._activeFollowUpsEl) {
      this._activeFollowUpsEl.remove();
      this._activeFollowUpsEl = null;
    }
    if (!this.container || !Array.isArray(chips) || !chips.length) return null;

    const list = chips.slice(0, 3).filter(Boolean);
    if (!list.length) return null;

    const wrap = document.createElement("div");
    wrap.className = "agui-followups";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Suggested follow-ups");

    for (const chip of list) {
      const label = typeof chip === "string" ? chip : String(chip.label || chip.prompt || "");
      if (!label) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "agui-followup-chip";
      btn.innerHTML = `<span class="agui-fu-arrow">${svgIcon("arrowRight", "agui-svg", 12)}</span><span>${escapeHtml(label)}</span>`;
      btn.addEventListener("click", () => this.onFollowUpClick?.(chip));
      wrap.appendChild(btn);
    }

    if (!wrap.children.length) return null;
    this.container.appendChild(wrap);
    this._activeFollowUpsEl = wrap;
    this._scrollBottom();
    return wrap;
  }

  /**
   * Re-render a saved thread from `thread-store.mjs` without emitting live events.
   */
  hydrateThread(thread) {
    this.clear();
    if (!thread || !Array.isArray(thread.messages) || !thread.messages.length) {
      return;
    }

    this.onWelcomeToggle(false);

    if (Array.isArray(thread.flowSteps) && thread.flowSteps.length) {
      const details = document.createElement("details");
      details.className = "agui-progress-tree done";
      const totalMs = thread.flowSteps.reduce((acc, s) => acc + (Number(s.durationMs) || 0), 0);
      details.innerHTML = `
        <summary class="agui-pt-summary">
          <span class="agui-pt-brain">${svgIcon("brain", "agui-svg", 14)}</span>
          <span class="agui-pt-label">${escapeHtml(totalMs ? `Done in ${formatDurationSec(totalMs)}` : "Previous steps")}</span>
          <span class="agui-pt-count mono">${thread.flowSteps.length}</span>
          <span class="agui-pt-chevron">${svgIcon("chevron", "agui-svg", 13)}</span>
        </summary>
        <div class="agui-pt-steps" role="list"></div>
      `;
      const stepsEl = details.querySelector(".agui-pt-steps");
      for (const s of thread.flowSteps) {
        const label = s.label || s.name || s.stepName || "Step";
        const st = s.status === "error" ? "error" : s.status === "stopped" ? "stopped" : "done";
        const row = document.createElement("div");
        row.className = `agui-pt-row ${st}`;
        row.setAttribute("role", "listitem");
        row.innerHTML = `
          <span class="agui-pt-icon">${svgIcon(pickStepIcon(label, s.icon), "agui-svg", 13)}</span>
          <span class="agui-pt-text"><span class="agui-pt-title">${escapeHtml(label)}</span></span>
          <span class="agui-pt-ms mono">${Number.isFinite(Number(s.durationMs)) ? `${Math.round(Number(s.durationMs))}ms` : ""}</span>
          <span class="agui-pt-state">${this._renderRowStateIcon(st)}</span>
        `;
        stepsEl.appendChild(row);
      }
      this.container.appendChild(details);
    }

    thread.messages.forEach((msg, idx) => {
      if (!msg) return;
      if (msg.role === "user") {
        this.appendUserMessage(msg.text || msg.content || "", msg.course || null);
        return;
      }
      if (msg.role === "assistant") {
        const raw = msg.raw ?? msg.text ?? msg.content ?? "";
        const id = msg.id || `hist_${idx}`;
        if (!raw && msg.stopped) {
          this._appendStoppedIndicator(null);
          return;
        }
        if (!raw) return;
        const entry = this._ensureAssistantEntry(id, msg.model || "");
        entry.raw = String(raw);
        entry.streaming = false;
        entry.feedback = msg.feedback || null;
        entry.stats = msg.stats || null;
        entry.ts = msg.ts || null;
        const kept = this._renderEntryNow(entry);
        if (kept) {
          if (msg.stopped) this._appendStoppedIndicator(entry);
          this._attachActionBar(entry);
        }
      }
    });

    if (Array.isArray(thread.followUps) && thread.followUps.length) {
      this.setFollowUps(thread.followUps);
    }

    this.onOrbState("idle");
    this._scrollBottom();
  }

  handleEvent(ev) {
    if (!ev || !this.container) return;

    if (ev.type === AG_UI_EVENTS.RUN_STARTED) {
      this.beginWorking("Working…");
      return;
    }

    if (ev.type === AG_UI_EVENTS.STEP_STARTED) {
      const friendly = lookupFriendlyStep(ev.stepName);
      const label = ev.metadata?.label || friendly?.title || humanizeStepName(ev.stepName || "Step");
      this._upsertProgressRow(`step:${ev.stepName || "step"}`, {
        label,
        detail: ev.metadata?.detail || friendly?.detail || "",
        icon: ev.metadata?.icon || "",
        status: "running",
      });
      return;
    }

    if (ev.type === AG_UI_EVENTS.STEP_FINISHED) {
      const status = ev.metadata?.status === "error" ? "error" : "done";
      this._upsertProgressRow(`step:${ev.stepName || "step"}`, {
        label: ev.metadata?.label || humanizeStepName(ev.stepName || "Step"),
        icon: ev.metadata?.icon || "",
        status,
        durationMs: ev.metadata?.durationMs ?? null,
      });
      return;
    }

    if (ev.type === AG_UI_EVENTS.SUBAGENT_STARTED) {
      const friendly = lookupFriendlyStep(ev.stepName);
      const label = ev.metadata?.role || friendly?.title || humanizeStepName(ev.stepName || "Subagent");
      const normKey = `agent:${String(ev.stepName || label).toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
      this._upsertProgressRow(normKey, {
        label,
        detail: ev.metadata?.detail || friendly?.detail || "",
        icon: ev.metadata?.icon || "",
        status: "running",
      });
      return;
    }

    if (ev.type === AG_UI_EVENTS.SUBAGENT_FINISHED) {
      const label = ev.metadata?.role || humanizeStepName(ev.stepName || "Subagent");
      const normKey = `agent:${String(ev.stepName || label).toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
      this._upsertProgressRow(normKey, {
        label,
        icon: ev.metadata?.icon || "",
        status: ev.metadata?.status === "error" ? "error" : "done",
        durationMs: ev.metadata?.durationMs ?? null,
      });
      return;
    }

    if (ev.type === AG_UI_EVENTS.RUN_FINISHED) {
      this._stopLiveTimer();
      this._removeSkeleton();
      const durationMs = ev.metadata?.durationMs ?? (this._runStartedAt ? Date.now() - this._runStartedAt : 0);
      if (this._activeTree && !this._runStopped && !this._runErrored && !this._activeTree.finalized) {
        this._activeTree.state = "done";
        this._activeTree.finalized = true;
        this._activeTree.el.className = "agui-progress-tree done";
        this._setTreeLabel(`Done in ${formatDurationSec(durationMs)}`);
        this._finalizeRunningRows("done", true);
        const latest = this._getLatestAssistantEntry();
        if (latest?.raw?.trim()) this._activeTree.el.open = false;
      }
      const latest = this._getLatestAssistantEntry();
      if (latest && !latest.streaming && latest.raw?.trim() && !latest.actionsEl && !this._runStopped) {
        this._attachActionBar(latest);
      }
      this.onOrbState("done");
      setTimeout(() => this.onOrbState("idle"), 1400);
      return;
    }

    if (ev.type === AG_UI_EVENTS.RUN_ERROR || ev.type === AG_UI_EVENTS.SUBAGENT_ERROR) {
      this._stopLiveTimer();
      this._removeSkeleton();
      if (ev.type === AG_UI_EVENTS.SUBAGENT_ERROR) {
        const label = ev.metadata?.role || humanizeStepName(ev.stepName || "Subagent");
        const normKey = `agent:${String(ev.stepName || label).toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
        this._upsertProgressRow(normKey, {
          label,
          icon: ev.metadata?.icon || "",
          status: "error",
          durationMs: ev.metadata?.durationMs ?? null,
        });
      }
      if (ev.type === AG_UI_EVENTS.RUN_ERROR) {
        this._runErrored = true;
        if (this._activeTree) {
          this._activeTree.state = "error";
          this._activeTree.finalized = true;
          this._activeTree.el.className = "agui-progress-tree error";
          const ms = this._runStartedAt ? Date.now() - this._runStartedAt : 0;
          this._setTreeLabel(`Failed in ${formatDurationSec(ms)}`);
          this._finalizeRunningRows("error", true);
        }
      }
      this.onOrbState("error");
      this.appendAssistantCard({
        title: "Agent Error",
        tone: "error",
        html: `<p class="agui-err-text">${escapeHtml(ev.message || "Execution failed.")}</p>`,
      });
      return;
    }

    if (ev.type === AG_UI_EVENTS.REASONING_ENCRYPTED_VALUE) {
      const keys = ev.metadata?.keys || [];
      if (keys.length) {
        this._upsertProgressRow("shield:local-context", {
          label: "Private Context Shield",
          icon: "shield",
          status: "done",
          detail: "Local only",
          durationMs: 0,
        });
        const pills = keys.map((k) => `<span class="agui-shield-pill mono">${escapeHtml(k)}</span>`).join("");
        this.appendAssistantCard({
          title: "Private Context Shield",
          tone: "shield",
          html: `<p class="agui-shield-copy">Sensitive values stayed local and off-prompt</p><div class="agui-shield-pills">${pills}</div>`,
        });
      }
      return;
    }

    if (ev.type === AG_UI_EVENTS.CUSTOM && ev.name === "agui.progress") {
      const v = ev.value || {};
      const key = v.id || v.key || v.step || v.label || v.title || `prog_${Date.now()}`;
      if (v.heading || v.summary) this._setTreeLabel(String(v.heading || v.summary));
      this._upsertProgressRow(`custom:${key}`, {
        label: v.label || v.title || humanizeStepName(key),
        icon: v.icon || "",
        status: v.status === "error" ? "error" : v.status === "done" ? "done" : v.status === "stopped" ? "stopped" : "running",
        durationMs: v.durationMs ?? null,
        detail: v.detail || "",
      });
      return;
    }

    if (ev.type === AG_UI_EVENTS.CUSTOM && ev.name === "agui.status") {
      const v = ev.value;
      const text = typeof v === "string" ? v : (v?.label || v?.text || v?.status || "");
      if (text) {
        if (!this._activeTree) this.beginWorking(text);
        else this._setTreeLabel(text);
      }
      if (v && typeof v === "object" && (v.step || v.asStep)) {
        this._upsertProgressRow(`status:${v.id || v.step || text}`, {
          label: v.stepLabel || v.step || text,
          icon: v.icon || "",
          status: v.state === "error" ? "error" : v.state === "done" ? "done" : "running",
          durationMs: v.durationMs ?? null,
          detail: v.detail || "",
        });
      }
      return;
    }

    if (ev.type === AG_UI_EVENTS.CUSTOM && ev.name === "agui.agent_result") {
      // Fallback only when a model/mock didn't stream deltas directly.
      if (!this._runSawStreamedText && ev.value?.text) {
        this.upsertAssistantText(`res_${ev.id}`, ev.value.text, {
          streaming: false,
          model: ev.value.agent || this.assistantName,
        });
      }
      return;
    }

    if (ev.type === AG_UI_EVENTS.TOOL_CALL_START) {
      this._removeSkeleton();
      this.onWelcomeToggle(false);
      this.onOrbState("tool");
      const tName = String(ev.toolCallName || "tool");
      const normName = tName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
      if (normName === "render_cruse") return;
      const isAgentDelegation = this._activeTree?.rows?.has(`agent:${normName}`)
        || /^(catalog_scout|terms_auditor|settlement_clerk|seat_registrar|skillforge_academy|arbitermesh_desk)$/.test(normName);
      if (!isAgentDelegation) {
        const friendly = lookupFriendlyStep(tName);
        this._upsertProgressRow(`tool:${ev.toolCallId || tName}`, {
          label: friendly?.title || humanizeStepName(tName),
          detail: friendly?.detail || "",
          icon: ev.metadata?.icon || "",
          status: "running",
        });
      }
      const card = document.createElement("details");
      card.className = "agui-tool-card running";
      const friendlyCard = lookupFriendlyStep(tName);
      card.innerHTML = `
        <summary>
          <span class="agui-tool-spin" aria-hidden="true"></span>
          <span class="agui-tool-name">${escapeHtml(friendlyCard?.title || humanizeStepName(tName))}</span>
          <span class="agui-tool-status">Running…</span>
        </summary>
        <div class="agui-tool-body">
          <div class="agui-tool-sec"><span>Arguments</span><pre class="agui-tool-args">{}</pre></div>
          <div class="agui-tool-sec"><span>Result</span><pre class="agui-tool-res">Executing…</pre></div>
        </div>
      `;
      this.container.appendChild(card);
      this.tools.set(ev.toolCallId, { card, args: "", name: tName, isAgentDelegation });
      this._scrollBottom();
      return;
    }

    if (ev.type === AG_UI_EVENTS.TOOL_CALL_ARGS) {
      const t = this.tools.get(ev.toolCallId);
      if (t) {
        t.args += ev.delta || "";
        const el = t.card.querySelector(".agui-tool-args");
        if (el) el.textContent = t.args;
        const friendlyDetail = formatFriendlyToolArgs(t.args);
        if (friendlyDetail && !t.isAgentDelegation) {
          const row = this._activeTree?.rows?.get(`tool:${ev.toolCallId || t.name}`);
          if (row?.detailEl) {
            row.detailEl.textContent = friendlyDetail;
            row.detailEl.hidden = false;
          }
        }
      }
      return;
    }

    if (ev.type === AG_UI_EVENTS.TOOL_CALL_RESULT) {
      const tName = String(ev.toolCallName || this.tools.get(ev.toolCallId)?.name || "").toLowerCase();
      if (tName === "render_cruse") return;
      const isErr = ev.status === "error";
      const t = this.tools.get(ev.toolCallId);
      if (t) {
        t.card.className = `agui-tool-card ${isErr ? "error" : "done"}`;
        const st = t.card.querySelector(".agui-tool-status");
        const ms = ev.metadata?.durationMs ? `${ev.metadata.durationMs}ms` : "";
        if (st) st.textContent = isErr ? `Error ${ms}`.trim() : `Done ${ms}`.trim();
        const resEl = t.card.querySelector(".agui-tool-res");
        if (resEl) resEl.textContent = String(ev.content || "ok");
      }
      if (!t?.isAgentDelegation) {
        this._upsertProgressRow(`tool:${ev.toolCallId || ev.toolCallName || t?.name}`, {
          label: humanizeStepName(ev.toolCallName || t?.name || "tool"),
          status: isErr ? "error" : "done",
          durationMs: ev.metadata?.durationMs ?? null,
        });
      }
      this.onOrbState("thinking");
      return;
    }

    // Lazily create assistant bubble on the FIRST actual streamed token.
    if (ev.type === AG_UI_EVENTS.TEXT_MESSAGE_CONTENT) {
      this._runSawStreamedText = true;
      this._removeSkeleton();
      const prev = this.messages.get(ev.messageId)?.raw || "";
      this.upsertAssistantText(ev.messageId, prev + (ev.delta || ""), {
        streaming: true,
        model: this.messages.get(ev.messageId)?.model || ev.metadata?.model || "",
      });
      return;
    }

    if (ev.type === AG_UI_EVENTS.REASONING_MESSAGE_CONTENT) {
      this._removeSkeleton();
      const prev = this.messages.get(ev.messageId)?.raw || "";
      this.upsertAssistantText(ev.messageId, prev + (ev.delta || ""), { streaming: true });
      return;
    }

    if (ev.type === AG_UI_EVENTS.TEXT_MESSAGE_END) {
      const entry = this.messages.get(ev.messageId);
      if (entry) {
        entry.streaming = false;
        this._scheduleRender(entry);
      }
    }
  }

  _scrollBottom() {
    if (!this.container) return;
    this.container.scrollTop = this.container.scrollHeight;
  }
}

/**
 * Inline Stop button + flowing border glow on the composer while busy.
 * Replaces the old floating pill so running status cards are never obscured.
 */
export function mountBusyComposerBar({ container, sendBtn, onStop } = {}) {
  const originalHtml = sendBtn ? sendBtn.innerHTML : "";
  const originalLabel = sendBtn ? sendBtn.getAttribute("aria-label") || "Send message" : "Send message";
  const originalTitle = sendBtn ? sendBtn.getAttribute("title") || "" : "";
  let busyState = false;

  // Remove any legacy floating pill left in the DOM from an earlier mount.
  container?.querySelector?.(".agui-stop-pill")?.remove?.();

  if (sendBtn && !sendBtn.dataset.stopWired) {
    sendBtn.dataset.stopWired = "1";
    sendBtn.addEventListener("click", (e) => {
      if (!busyState) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onStop?.();
    }, true);
  }

  return {
    setBusy(busy) {
      const isBusy = Boolean(busy);
      busyState = isBusy;
      if (container) {
        if (isBusy) container.setAttribute("data-busy", "true");
        else container.removeAttribute("data-busy");
      }
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.classList.toggle("is-stop", isBusy);
        if (isBusy) {
          sendBtn.setAttribute("aria-busy", "true");
          sendBtn.setAttribute("aria-label", "Stop generating");
          sendBtn.setAttribute("title", "Stop generating");
          sendBtn.innerHTML = svgIcon("stop", "agui-svg", 13);
        } else {
          sendBtn.removeAttribute("aria-busy");
          sendBtn.setAttribute("aria-label", originalLabel);
          if (originalTitle) sendBtn.setAttribute("title", originalTitle);
          else sendBtn.removeAttribute("title");
          sendBtn.innerHTML = originalHtml;
        }
      }
    },
  };
}

/**
 * Session token & cache usage summary popover ("THIS CHAT SO FAR").
 */
export function renderSessionUsagePopover({ menuEl, stats } = {}) {
  if (!menuEl) return;
  const s = stats && typeof stats === "object" ? stats : {};
  const replies = Number(s.replies ?? 0);
  const sent = Number(s.inputTokens ?? s.sentTokens ?? s.sent ?? 0);
  const written = Number(s.outputTokens ?? s.writtenTokens ?? s.written ?? 0);
  const cacheRead = Number(s.cacheRead ?? 0);
  const denom = sent + cacheRead;
  const cachePct = s.cachePct !== undefined && s.cachePct !== null
    ? Math.round(Number(s.cachePct))
    : denom > 0
      ? Math.round((cacheRead / denom) * 100)
      : 0;
  const showEstimated = Boolean(s.estimatedAny || s.estimated);

  menuEl.innerHTML = `
    <div class="agui-session-meter">
      <div class="agui-sm-head">THIS CHAT SO FAR</div>
      <dl class="agui-sm-grid">
        <dt>Replies</dt><dd class="mono tnum">${escapeHtml(formatInt(replies))}</dd>
        <dt>Sent</dt><dd class="mono tnum">${escapeHtml(formatInt(sent))}</dd>
        <dt>Written</dt><dd class="mono tnum">${escapeHtml(formatInt(written))}</dd>
        <dt>From cache</dt><dd class="mono tnum">${escapeHtml(`${formatInt(cacheRead)} (${cachePct}%)`)}</dd>
      </dl>
      ${replies === 0 ? `<p class="agui-sm-note">Send a message to start tracking usage.</p>` : ""}
      ${showEstimated ? `<p class="agui-sm-note">Estimated when provider omits stream usage</p>` : ""}
    </div>
  `;
}

/**
 * Searchable multi-thread history popover with inline rename, delete, and "+ New Chat".
 */
export function renderThreadHistoryPopover({
  menuEl,
  threads = [],
  activeId = null,
  memoryStats = null,
  ltmFacts = [],
  onClearMemory,
  onSwitch,
  onRename,
  onDelete,
  onNew,
} = {}) {
  if (!menuEl) return;
  const safeThreads = Array.isArray(threads) ? threads : [];
  const safeFacts = Array.isArray(ltmFacts) ? ltmFacts : [];
  const summarizedCount = Number(memoryStats?.summarizedCount || 0);
  const memBadgeParts = [];
  if (safeFacts.length) memBadgeParts.push(`${safeFacts.length} LTM fact${safeFacts.length === 1 ? "" : "s"}`);
  if (summarizedCount > 0) memBadgeParts.push(`${summarizedCount} msgs summarized`);
  let query = "";
  let editingId = null;

  menuEl.innerHTML = `
    <div class="agui-thread-popover">
      <div class="agui-thread-header">
        <span class="agui-thread-heading">Chat history</span>
        <button type="button" class="agui-thread-new-btn">${svgIcon("plus", "agui-svg", 12)}<span>New Chat</span></button>
      </div>
      <input type="search" class="agui-thread-search" placeholder="Search chats…" aria-label="Search chats" />
      <div class="agui-thread-list" role="list"></div>
      ${memBadgeParts.length ? `
        <div class="agui-memory-bar" title="${escapeHtml(safeFacts.join(" · "))}">
          <span class="agui-memory-info">${escapeHtml(`Memory: ${memBadgeParts.join(" · ")}`)}</span>
          <button type="button" class="agui-memory-clear-btn">Clear LTM</button>
        </div>
      ` : ""}
    </div>
  `;

  const searchInput = menuEl.querySelector(".agui-thread-search");
  const listEl = menuEl.querySelector(".agui-thread-list");
  menuEl.querySelector(".agui-thread-new-btn")?.addEventListener("click", () => onNew?.());
  menuEl.querySelector(".agui-memory-clear-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    onClearMemory?.();
  });

  const renderList = () => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? safeThreads.filter((t) => String(t.title || "").toLowerCase().includes(q))
      : safeThreads;

    if (!filtered.length) {
      listEl.innerHTML = `<div class="agui-thread-empty">${q ? "No matching chats" : "No saved chats yet"}</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((t) => {
      const id = String(t.id || "");
      const isActive = id === activeId;
      const title = String(t.title || "Untitled chat");
      const count = Array.isArray(t.messages) ? t.messages.length : (t.messageCount ?? 0);
      const when = formatShortRelativeTime(t.updatedAt || t.createdAt);
      const meta = [count ? `${count} msg${count === 1 ? "" : "s"}` : "Empty", when].filter(Boolean).join(" · ");

      if (editingId === id) {
        return `
          <div class="agui-thread-item${isActive ? " active" : ""}" role="listitem" data-thread-id="${escapeHtml(id)}">
            <input type="text" class="agui-thread-rename-input" value="${escapeHtml(title)}" aria-label="Rename chat title" />
            <button type="button" class="agui-thread-save-btn">Save</button>
          </div>
        `;
      }

      return `
        <div class="agui-thread-item${isActive ? " active" : ""}" role="listitem" data-thread-id="${escapeHtml(id)}">
          <button type="button" class="agui-thread-main" data-t-switch="${escapeHtml(id)}">
            <span class="agui-thread-title">${escapeHtml(title)}</span>
            <span class="agui-thread-meta mono">${escapeHtml(meta)}</span>
          </button>
          <div class="agui-thread-item-actions">
            <button type="button" class="agui-thread-icon-btn" data-t-rename="${escapeHtml(id)}" title="Rename chat" aria-label="Rename chat">${svgIcon("pencil", "agui-svg", 13)}</button>
            <button type="button" class="agui-thread-icon-btn danger" data-t-delete="${escapeHtml(id)}" title="Delete chat" aria-label="Delete chat">${svgIcon("trash", "agui-svg", 13)}</button>
          </div>
        </div>
      `;
    }).join("");

    if (editingId) {
      const targetId = editingId;
      const row = [...listEl.querySelectorAll("[data-thread-id]")].find((el) => el.getAttribute("data-thread-id") === targetId);
      const input = row?.querySelector(".agui-thread-rename-input");
      const saveBtn = row?.querySelector(".agui-thread-save-btn");
      const commit = () => {
        const nextTitle = (input?.value || "").trim();
        editingId = null;
        if (nextTitle) onRename?.(targetId, nextTitle);
        else renderList();
      };
      input?.focus();
      input?.select?.();
      input?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); commit(); }
        if (e.key === "Escape") { e.preventDefault(); editingId = null; renderList(); }
      });
      saveBtn?.addEventListener("click", commit);
      return;
    }

    listEl.querySelectorAll("[data-t-switch]").forEach((btn) => {
      btn.addEventListener("click", () => onSwitch?.(btn.getAttribute("data-t-switch")));
    });
    listEl.querySelectorAll("[data-t-rename]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        editingId = btn.getAttribute("data-t-rename");
        renderList();
      });
    });
    listEl.querySelectorAll("[data-t-delete]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        onDelete?.(btn.getAttribute("data-t-delete"));
      });
    });
  };

  searchInput?.addEventListener("input", () => {
    query = searchInput.value || "";
    renderList();
  });

  renderList();
}

/**
 * Live streaming multi-agent execution flow strip driven purely by real AG-UI events.
 */
export function mountLiveFlowStrip(container, eventBus) {
  if (!container || !eventBus?.addEventListener) return;
  const steps = new Map();

  const renderIdle = () => {
    container.innerHTML = "";
    container.hidden = true;
  };

  const renderSteps = () => {
    if (!steps.size) { renderIdle(); return; }
    container.hidden = false;
    const nodes = [...steps.values()].map((s) => {
      const tools = s.tools.length ? `<div class="lf-tools">${s.tools.map((t) => `<span>${escapeHtml(t)}</span>`).join("")}</div>` : "";
      const dur = s.durationMs !== null ? `${s.durationMs}ms` : s.status === "running" ? "Live…" : "";
      return `
        <div class="lf-node ${s.status}">
          <div class="lf-head">
            <span class="lf-dot"></span>
            <strong class="mono">${escapeHtml(s.name)}</strong>
            <span class="lf-dur mono">${escapeHtml(dur)}</span>
          </div>
          ${tools}
        </div>
      `;
    });
    container.innerHTML = `<div class="lf-track">${nodes.join('<span class="lf-arrow" aria-hidden="true">→</span>')}</div>`;
  };

  renderIdle();

  eventBus.addEventListener("agui", (e) => {
    const ev = e.detail;
    if (!ev) return;
    if (ev.type === AG_UI_EVENTS.RUN_STARTED) {
      steps.clear();
      renderSteps();
    } else if (ev.type === AG_UI_EVENTS.STEP_STARTED || ev.type === AG_UI_EVENTS.SUBAGENT_STARTED) {
      const key = ev.stepName || "agent";
      steps.set(key, { name: key, status: "running", durationMs: null, tools: [] });
      renderSteps();
    } else if (ev.type === AG_UI_EVENTS.STEP_FINISHED || ev.type === AG_UI_EVENTS.SUBAGENT_FINISHED || ev.type === AG_UI_EVENTS.SUBAGENT_ERROR) {
      const key = ev.stepName || "agent";
      const s = steps.get(key) || { name: key, status: "done", durationMs: null, tools: [] };
      s.status = ev.type === AG_UI_EVENTS.SUBAGENT_ERROR ? "error" : "done";
      s.durationMs = ev.metadata?.durationMs ?? 0;
      steps.set(key, s);
      renderSteps();
    } else if (ev.type === AG_UI_EVENTS.TOOL_CALL_START) {
      const active = [...steps.values()].reverse().find((s) => s.status === "running");
      const rawName = String(ev.toolCallName || "").replace(/^website_/, "");
      const isSubagentCall = /^(catalog_scout|terms_auditor|settlement_clerk|seat_registrar|skillforge_academy|arbitermesh_desk)$/.test(rawName) || steps.has(rawName);
      if (active && rawName && !isSubagentCall && !active.tools.includes(rawName)) {
        active.tools.push(rawName);
        renderSteps();
      }
    }
  });
}

export function renderModelPickerPopover({ menuEl, vault, onSelect, onManageKeys }) {
  if (!menuEl) return;
  const groups = listReadyOptions(vault);
  const active = getActiveSelection(vault);

  const items = [
    `<button type="button" class="mp-item${vault.mode === "auto" ? " active" : ""}" data-mp-mode="auto">
      <span><strong>Auto</strong> <span class="mp-sub">Best configured model</span></span>
      ${vault.mode === "auto" ? '<span class="mp-check">✓</span>' : ""}
    </button>`,
  ];

  if (!groups.length) {
    items.push(`<div class="mp-empty">No API keys configured yet. Add Google Gemini, Otari, OpenRouter, or Azure keys to list live models.</div>`);
  } else {
    for (const g of groups) {
      const isLiveGroup = Boolean(g.verified || g.latencyMs);
      const groupLatency = typeof g.latencyMs === "number" && g.latencyMs >= 0
        ? `<span class="mp-latency mono tnum">${Math.round(g.latencyMs)}ms</span>`
        : "";
      const liveBadge = isLiveGroup
        ? `<span class="mp-live"><span class="mp-live-dot" aria-hidden="true"></span>Live</span>`
        : "";
      items.push(
        `<div class="mp-group-label">
          <span class="mp-group-title">${escapeHtml(g.label)} <span class="mp-count">${g.models.length}</span></span>
          <span class="mp-group-badges">${liveBadge}${groupLatency}</span>
        </div>`
      );
      for (const m of g.models.slice(0, 28)) {
        const isSelected = vault.mode !== "auto" && active?.providerId === g.providerId && active?.modelId === m.id;
        const modelLatency = typeof m.latencyMs === "number" && m.latencyMs >= 0
          ? `<span class="mp-latency mono tnum">${Math.round(m.latencyMs)}ms</span>`
          : "";
        const modelLiveDot = m.live ? `<span class="mp-live-dot" title="Live" aria-hidden="true"></span>` : "";
        items.push(
          `<button type="button" class="mp-item${isSelected ? " active" : ""}" data-mp-provider="${escapeHtml(g.providerId)}" data-mp-model="${escapeHtml(m.id)}">
            <span class="mp-model-name">${modelLiveDot}${escapeHtml(m.label)}</span>
            <span class="mp-item-right">${modelLatency}${isSelected ? '<span class="mp-check">✓</span>' : ""}</span>
          </button>`
        );
      }
    }
  }

  items.push(`<div class="mp-divider"></div>`);
  items.push(`<button type="button" class="mp-item mp-manage" data-mp-manage="1"><span>⚙ Manage API Keys &amp; Refresh Models…</span></button>`);

  menuEl.innerHTML = items.join("");
  menuEl.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.getAttribute("data-mp-manage")) onManageKeys?.();
      else if (btn.getAttribute("data-mp-mode") === "auto") onSelect?.({ mode: "auto" });
      else onSelect?.({ mode: "manual", providerId: btn.getAttribute("data-mp-provider"), modelId: btn.getAttribute("data-mp-model") });
    });
  });
}
