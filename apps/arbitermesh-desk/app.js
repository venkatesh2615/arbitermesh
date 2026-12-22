import {
  DeskEngine,
  SKILLFORGE_PROD_ORIGIN,
  verifyProvenanceReceipt,
} from "./desk-engine.js";
import {
  COURSES,
  COURSE_GROUPS,
  DIFFICULTY_LEVELS,
  OPEN_LICENSES,
  queryCourses,
  formatUsd,
} from "./vendor/catalog-kit/index.mjs";
import { defineArbiterBadge } from "./vendor/arbiter-kit/arbiter-badge.mjs";
import { scanOutboundPayload } from "./vendor/arbiter-kit/sly-guard.mjs";
import { AG_UI_EVENTS, AgUiEventBus } from "./vendor/ag-ui-kit/ag-ui-adapter.mjs";

defineArbiterBadge();

const RECEIPTS_STORE_KEY = "am-receipts-v1";
const CONSENT_STORE_KEY = "am-consent-v1";

const GROUP_ACCENT_CLASS = Object.freeze({
  "Multi-Agent": "cat-accent-multi",
  "Protocols & MCP": "cat-accent-mcp",
  "AG-UI & Design": "cat-accent-agui",
  "Trust & Security": "cat-accent-trust",
  "Cloud & LLMOps": "cat-accent-cloud",
  "Agentic Commerce": "cat-accent-commerce",
});

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatLearners(n) {
  const num = Number(n || 0);
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(num);
}

function getSkillForgeOrigin() {
  if (typeof location !== "undefined") {
    const h = location.hostname;
    if (h === "127.0.0.1" || h === "localhost") return "http://127.0.0.1:8081";
  }
  return SKILLFORGE_PROD_ORIGIN;
}

function readJsonStorage(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {}
}

/**
 * Controller for ArbiterMesh v5 Viewport-Locked Deal Studio + Receipts & Audit.
 * Keeps `App.page` and `App.factsIn(doc)` compatible with Node StubDocument tests.
 */
export class App {
  static page = null;

  constructor() {
    this.engine = new DeskEngine();
    this.aguiBus = new AgUiEventBus({ frontAgent: "deal_coordinator" });
    this.traceEvents = [];
    this.egressAudits = [];
    this.traceRef = null;
    this.tamperedPreview = null;
    this.mcpStatusText = "MCP Ready";
    this.activeGroup = "All";
    this.activeDifficulty = "All";
    this.activeSort = "featured";
    this.searchQuery = "";
    this.currentPage = 1;
    this.pageSize = 8;
    this.aguiFamily = "all";
    this.currentView = "deals";
    this.vaultModal = null;
    this.onAskCourse = null;
    this.onJumpCopilot = null;

    // Restore persisted provenance receipts & partner consent log across reloads.
    const savedReceipts = readJsonStorage(RECEIPTS_STORE_KEY, []);
    if (Array.isArray(savedReceipts) && savedReceipts.length) {
      this.engine.receipts = savedReceipts.slice(0, 25);
    }
    const savedConsent = readJsonStorage(CONSENT_STORE_KEY, []);
    if (Array.isArray(savedConsent) && savedConsent.length) {
      this.engine.consentLog = savedConsent.slice(-50);
    }
  }

  static factsIn(doc = document) {
    const readText = (sel) => doc.querySelector(sel)?.textContent?.trim() || "";
    return {
      governancePolicy: readText("#governance-policy"),
      provenancePolicy: readText("#provenance-policy"),
      skillforgeHref: doc.querySelector("#skillforge-link")?.getAttribute("href") || "",
    };
  }

  getPublicState(_slyData = {}, args = {}) {
    const facts = typeof document !== "undefined" ? App.factsIn(document) : {};
    return this.engine.publicSnapshot(facts, {
      detail: args?.detail === "summary" ? "summary" : "research",
      includeCatalogIndex: args?.includeCatalogIndex !== false,
    });
  }

  runArbiterReadOnly(args = {}, customVault = null) {
    if (args.maxDeliveryDays !== undefined) this.engine.mandate.maxDeliveryDays = args.maxDeliveryDays;
    if (args.requireOpenLicense !== undefined) this.engine.mandate.requireOpenLicense = Boolean(args.requireOpenLicense);
    if (args.weightsBps && typeof args.weightsBps === "object") {
      this.engine.mandate.weightsBps = { ...this.engine.mandate.weightsBps, ...args.weightsBps };
    }
    const arb = this.engine.recompute(customVault);
    const includeSensitivity = args.includeSensitivity !== false;
    const sensitivity = includeSensitivity ? this.engine.analyzeSensitivity(args, customVault) : null;
    this.aguiBus.emitStateDelta({ version: this.engine.version, winner: arb.winner?.offerId || null });
    this.render();
    return {
      ok: true,
      version: this.engine.version,
      arbitration: arb,
      ...(sensitivity ? { sensitivity } : {}),
    };
  }

  researchPortfolio(args = {}) {
    return this.engine.researchPortfolio(args);
  }

  simulateScenarios(args = {}, customVault = null) {
    return this.engine.simulateBundleScenarios(args, customVault);
  }

  stageShortlist(args = {}) {
    const res = this.engine.stageShortlist(args);
    this.aguiBus.emitStateDelta({ version: this.engine.version, shortlist: res.shortlist || null });
    this.render();
    return res;
  }

  checkCommit(args) {
    return this.engine.checkCommit(args);
  }

  async commitDeal(args, slyData = {}) {
    const res = await this.engine.commitAgreement(args, slyData);
    this.tamperedPreview = null;
    if (res.ok) {
      writeJsonStorage(RECEIPTS_STORE_KEY, this.engine.receipts.slice(0, 25));
      this.aguiBus.emitStateDelta({ version: this.engine.version, lastReceiptId: res.receipt.receiptId });
      this.notify(`Signed receipt ${res.receipt.receiptId}`);
    }
    this.render();
    return res;
  }

  selectCourse(courseId, askAi = false) {
    const course = COURSES.find((c) => c.id === courseId);
    if (!course) return;
    this.engine.mandate.trackId = course.id;
    this.engine.mandate.skillforgeLiveQuote = null;
    this.engine.privateVault.buyerCeilingCents = Math.max(
      this.engine.privateVault.buyerCeilingCents,
      course.askCents * this.engine.mandate.seats
    );
    this.engine.version += 1;
    this.engine.recompute();
    this.render();
    if (askAi && this.onAskCourse) {
      this.onAskCourse(course);
    } else {
      this.notify(`Selected ${course.title}`);
    }
  }

  notify(message) {
    if (typeof document === "undefined") return;
    const stack = document.querySelector("#toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  recordConsent(info, decision) {
    const secrets = [this.engine.privateVault.buyerCeilingCents, this.engine.privateVault.costCenterCode];
    const scan = scanOutboundPayload(info?.requestText || "", secrets);
    const normalizedDecision = decision === "always" ? "always" : decision === "decline" ? "decline" : "allow";
    this.engine.consentLog.push({
      origin: info?.peerOrigin || "",
      label: info?.peerLabel || "",
      decision: normalizedDecision,
      timestamp: new Date().toISOString(),
    });
    if (this.engine.consentLog.length > 50) {
      this.engine.consentLog = this.engine.consentLog.slice(-50);
    }
    writeJsonStorage(CONSENT_STORE_KEY, this.engine.consentLog);
    this.egressAudits.unshift({
      time: new Date().toLocaleTimeString(),
      origin: info?.peerOrigin || "unknown",
      length: scan.length,
      allowed: scan.allowed,
      decision: normalizedDecision,
      violations: scan.violations,
    });
    this.renderReceiptCard();
    this.renderObservability();
  }

  attachTraceBus(trace) {
    this.traceRef = trace;
    this.aguiBus.attachTraceBus(trace);
    trace.addEventListener("event", (event) => {
      this.traceEvents.push(event.detail);
      if (this.traceEvents.length > 250) this.traceEvents.shift();
      this.renderObservability();
    });
  }

  runSampleDealTrace() {
    const active = COURSES.find((c) => c.id === this.engine.mandate.trackId) || COURSES[0];
    this.aguiBus.beginTurn(`Sample deal evaluation for ${active.title}`);
    this.aguiBus.emit(AG_UI_EVENTS.RUN_STARTED, { input: `Sample Nash evaluation · ${active.title}` });
    this.aguiBus.emit(AG_UI_EVENTS.STEP_STARTED, { stepName: "deal_coordinator" });
    this.aguiBus.emit(AG_UI_EVENTS.TOOL_CALL_START, {
      toolCallId: `sample_tc_${Date.now()}`,
      toolCallName: "website_evaluate_nash_arbiter",
      metadata: { kind: "tool" },
    });
    const res = this.runArbiterReadOnly({});
    const w = res.arbitration?.winner;
    this.aguiBus.emit(AG_UI_EVENTS.TOOL_CALL_RESULT, {
      toolCallId: `sample_tc_${Date.now()}`,
      toolCallName: "website_evaluate_nash_arbiter",
      status: "ok",
      content: w ? `Best deal: ${w.vendor} at ${w.settledDisplay} (${w.savingsDisplay} saved)` : "No feasible offer under current ceiling",
      metadata: { durationMs: 4 },
    });
    this.aguiBus.emit(AG_UI_EVENTS.STEP_FINISHED, { stepName: "deal_coordinator", metadata: { status: "ok", durationMs: 6 } });
    this.aguiBus.emit(AG_UI_EVENTS.RUN_FINISHED, { metadata: { durationMs: 8 } });
    this.renderObservability();
    this.notify("Sample AG-UI deal trace recorded");
  }

  async probeSkillForgeMcp() {
    const baseOrigin = getSkillForgeOrigin();
    this.engine.mandate.skillforgeOrigin = baseOrigin;
    try {
      const initRes = await fetch(`${baseOrigin}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      });
      if (!initRes.ok) throw new Error(`HTTP ${initRes.status}`);
      const sid = initRes.headers.get("Mcp-Session-Id") || "";
      const callRes = await fetch(`${baseOrigin}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2025-06-18",
          ...(sid ? { "Mcp-Session-Id": sid } : {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "compute_bundle_quote",
            arguments: {
              trackId: this.engine.mandate.trackId,
              seats: this.engine.mandate.seats,
              includeSandboxAddon: this.engine.mandate.includeSandboxAddon,
            },
          },
        }),
      });
      const text = await callRes.text();
      let rpcJson = null;
      if (text.trim().startsWith("{")) rpcJson = JSON.parse(text);
      else {
        for (const line of text.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const candidate = JSON.parse(line.slice(5).trim());
          if (candidate.result) rpcJson = candidate;
        }
      }
      const parsed = JSON.parse(rpcJson?.result?.content?.[0]?.text || "{}");
      if (parsed.ok && parsed.quote) {
        this.engine.mandate.skillforgeLiveQuote = parsed.quote;
        this.engine.recompute();
        this.mcpStatusText = `MCP Live · ${parsed.quote.askDisplay}`;
        this.notify("Live SkillForge /mcp quote synced!");
        this.render();
        return { pass: true, detail: this.mcpStatusText };
      }
      throw new Error(parsed.error || "Unexpected MCP response");
    } catch (err) {
      this.mcpStatusText = "MCP offline";
      this.notify(`SkillForge /mcp error: ${err.message}`);
      this.render();
      return { pass: false, detail: err.message };
    }
  }

  async runFullEvalSuite() {
    const baseOrigin = getSkillForgeOrigin();
    const report = await this.engine.runSelfAudit({
      liveManifestProbe: async () => {
        try {
          const resp = await fetch("./agent-manifest.json", { cache: "no-store" });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const m = await resp.json();
          return { pass: m.deployment?.mode === "static", detail: `Static manifest (${m.networks?.[0]?.name}), ${m.allowed_peers?.length || 0} peer(s).` };
        } catch (err) { return { pass: false, detail: err.message }; }
      },
      liveMcpProbe: async () => {
        try {
          const resp = await fetch(`${baseOrigin}/mcp`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list", params: {} }),
          });
          const json = await resp.json();
          const count = json?.result?.tools?.length || 0;
          return { pass: count === 3, detail: `${baseOrigin}/mcp returned ${count} tools.` };
        } catch (err) { return { pass: false, detail: err.message }; }
      },
    });
    this.renderEvalResults(report);
    this.notify(`8-Point Audit: ${report.passed}/${report.total} passed`);
    return report;
  }

  setView(view) {
    this.currentView = view === "audit" ? "audit" : "deals";
    document.querySelector("#view-deals")?.classList?.toggle("view-hidden", this.currentView !== "deals");
    document.querySelector("#view-audit")?.classList?.toggle("view-hidden", this.currentView !== "audit");
    for (const [id, key] of [["#tab-deals", "deals"], ["#tab-audit", "audit"]]) {
      const btn = document.querySelector(id);
      btn?.classList?.toggle("active", key === this.currentView);
      btn?.setAttribute?.("aria-pressed", String(key === this.currentView));
    }
    if (this.currentView === "audit") this.renderParetoChart();
  }

  applyTheme(theme, rerender = true) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement?.setAttribute?.("data-theme", next);
    try { localStorage.setItem("am-theme", next); } catch {}
    document.querySelector("#theme-toggle-btn")?.setAttribute?.("aria-pressed", String(next === "dark"));
    const icon = document.querySelector("#theme-icon");
    if (icon) {
      icon.innerHTML = next === "dark"
        ? `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`
        : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>`;
    }
    if (rerender) this.renderParetoChart();
  }

  render() {
    if (typeof document === "undefined") return;
    this.syncDynamicCatalogMeta();
    this.renderCourses();
    this.renderActiveDeal();
    this.renderComparisonMatrix();
    this.renderParetoChart();
    this.renderReceiptCard();
    this.renderObservability();
  }

  syncDynamicCatalogMeta() {
    const searchEl = document.querySelector("#course-search");
    if (searchEl) searchEl.placeholder = `Search ${COURSES.length} courses…`;

    const catBar = document.querySelector("#cat-pills");
    if (catBar?.children) {
      for (const btn of catBar.children) {
        const g = btn.getAttribute("data-group");
        if (g === "All") btn.textContent = `All (${COURSES.length})`;
      }
    }

    const sfLink = document.querySelector("#skillforge-link");
    if (sfLink) {
      const origin = getSkillForgeOrigin();
      sfLink.setAttribute("href", `${origin}/`);
    }
  }

  renderCourses() {
    const grid = document.querySelector("#course-grid");
    if (!grid) return;

    const result = queryCourses({
      group: this.activeGroup === "All" ? "" : this.activeGroup,
      difficulty: this.activeDifficulty === "All" ? "" : this.activeDifficulty,
      query: this.searchQuery,
      sort: this.activeSort,
      page: this.currentPage,
      pageSize: this.pageSize,
    });
    this.currentPage = result.page;

    grid.innerHTML = "";
    if (!result.items.length) {
      const empty = document.createElement("div");
      empty.className = "course-empty-state";
      const msg = document.createElement("span");
      msg.textContent = "No courses match those filters. ";
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "btn btn-secondary btn-sm";
      resetBtn.textContent = "Reset filters";
      resetBtn.addEventListener("click", () => {
        this.activeGroup = "All";
        this.activeDifficulty = "All";
        this.activeSort = "featured";
        this.searchQuery = "";
        this.currentPage = 1;
        const s = document.querySelector("#course-search");
        if (s) s.value = "";
        const d = document.querySelector("#course-difficulty");
        if (d) d.value = "All";
        const sr = document.querySelector("#course-sort");
        if (sr) sr.value = "featured";
        const catBar = document.querySelector("#cat-pills");
        if (catBar?.children) {
          for (const btn of catBar.children) btn.classList?.toggle("active", btn.getAttribute("data-group") === "All");
        }
        this.renderCourses();
      });
      empty.append(msg, resetBtn);
      grid.appendChild(empty);
      this.renderPagination(result);
      return;
    }

    for (const c of result.items) {
      const accentCls = GROUP_ACCENT_CLASS[c.group] || "badge-cyan";
      const isSelected = this.engine.mandate.trackId === c.id;
      const card = document.createElement("article");
      card.className = `course-card${isSelected ? " selected" : ""}`;
      card.draggable = true;
      card.setAttribute("data-course-id", c.id);
      card.addEventListener?.("dragstart", (e) => {
        e.dataTransfer?.setData?.("text/plain", c.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
      });

      const thumbWrap = document.createElement("div");
      thumbWrap.className = "course-thumb-wrap";
      const img = document.createElement("img");
      img.className = "course-thumb";
      img.src = c.image;
      img.width = 640;
      img.height = 360;
      img.loading = result.items.indexOf(c) < 4 ? "eager" : "lazy";
      img.decoding = "async";
      img.alt = c.title;
      const dragBadge = document.createElement("span");
      dragBadge.className = "drag-pill";
      dragBadge.textContent = "Drag → AI";
      thumbWrap.append(img, dragBadge);

      const body = document.createElement("div");
      body.className = "course-body";
      body.innerHTML = `
        <div class="course-chips">
          <span class="badge ${accentCls}">${escapeHtml(c.group)}</span>
          <span class="badge badge-neutral">${escapeHtml(c.difficulty)}</span>
        </div>
        <h3 class="course-title">${escapeHtml(c.title)}</h3>
        <div class="course-rating-row">
          <span class="course-star">★ ${Number(c.rating).toFixed(1)}</span>
          <span>·</span>
          <span>${formatLearners(c.learners)} learners</span>
          <span>·</span>
          <span>${escapeHtml(c.license)}</span>
        </div>
        <p class="course-excerpt">${escapeHtml(c.excerpt)}</p>
        <div class="course-meta">
          <span class="course-price">${formatUsd(c.askCents)}</span>
          <span class="mono muted">${c.deliveryDays}d SLA · ${c.seatsAvailable} left</span>
        </div>
      `;

      const row = document.createElement("div");
      row.className = "course-card-actions";
      const selBtn = document.createElement("button");
      selBtn.type = "button";
      selBtn.className = "btn btn-secondary btn-sm";
      selBtn.textContent = isSelected ? "Selected" : "Select";
      selBtn.addEventListener("click", () => this.selectCourse(c.id, false));

      const aiBtn = document.createElement("button");
      aiBtn.type = "button";
      aiBtn.className = "btn btn-primary btn-sm";
      aiBtn.textContent = "Get AI Deal";
      aiBtn.addEventListener("click", () => this.selectCourse(c.id, true));

      row.append(selBtn, aiBtn);
      body.appendChild(row);
      card.append(thumbWrap, body);
      grid.appendChild(card);
    }

    this.renderPagination(result);
  }

  renderPagination(result) {
    const nav = document.querySelector("#course-pagination");
    if (!nav) return;
    nav.innerHTML = "";
    const total = result.total;
    const totalPages = Math.max(1, result.totalPages);
    const start = total ? (result.page - 1) * result.pageSize + 1 : 0;
    const end = total ? Math.min(total, start + result.items.length - 1) : 0;

    const summary = document.createElement("span");
    summary.className = "page-summary";
    summary.textContent = total
      ? `Showing ${start}–${end} of ${total} courses`
      : "0 courses";
    nav.appendChild(summary);

    if (totalPages <= 1) return;

    const group = document.createElement("div");
    group.className = "page-buttons";

    const makeBtn = (label, targetPage, disabled, active = false) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `page-btn${active ? " active" : ""}`;
      btn.textContent = label;
      btn.disabled = disabled;
      if (active) btn.setAttribute("aria-current", "page");
      btn.addEventListener("click", () => {
        if (targetPage === this.currentPage || targetPage < 1 || targetPage > totalPages) return;
        this.currentPage = targetPage;
        this.renderCourses();
        document.querySelector("#course-grid")?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
      });
      return btn;
    };

    group.appendChild(makeBtn("← Prev", result.page - 1, result.page <= 1));
    for (let p = 1; p <= totalPages; p += 1) {
      group.appendChild(makeBtn(String(p), p, false, p === result.page));
    }
    group.appendChild(makeBtn("Next →", result.page + 1, result.page >= totalPages));
    nav.appendChild(group);
  }

  renderActiveDeal() {
    const arb = this.engine.lastArbitration;
    const w = arb?.winner;
    const course = COURSES.find((c) => c.id === this.engine.mandate.trackId) || COURSES[0];
    const setText = (sel, val) => { const el = document.querySelector(sel); if (el) el.textContent = val; };

    setText("#deal-course-title", course.title);
    setText("#deal-course-meta", `${this.engine.mandate.seats} seat(s) · ${course.deliveryDays}d SLA · ${course.license} · ${course.difficulty}${this.engine.mandate.includeSandboxAddon ? " · +30d Sandbox" : ""}`);
    setText("#mcp-status-badge", this.mcpStatusText);
    setText("#hero-sealed", formatUsd(this.engine.privateVault.buyerCeilingCents));

    if (w) {
      setText("#hero-best-price", w.settledDisplay);
      setText("#hero-best-save", w.savingsDisplay);
      setText("#dv-ask", w.askDisplay);
      setText("#dv-settled", w.settledDisplay);
      setText("#dv-savings", w.savingsDisplay);
      setText("#dv-vendor", w.vendor);
    } else {
      setText("#hero-best-price", "No deal");
      setText("#hero-best-save", "—");
      setText("#dv-ask", "—");
      setText("#dv-settled", "Raise budget");
      setText("#dv-savings", "—");
      setText("#dv-vendor", "No feasible match");
    }

    const seatsEl = document.querySelector("#desk-seats");
    const ceilEl = document.querySelector("#vault-ceiling");
    const slaEl = document.querySelector("#desk-sla");
    const sbEl = document.querySelector("#desk-sandbox");
    const licEl = document.querySelector("#desk-open-license");
    if (seatsEl && document.activeElement !== seatsEl) seatsEl.value = String(this.engine.mandate.seats);
    if (ceilEl && document.activeElement !== ceilEl) ceilEl.value = String(Math.round(this.engine.privateVault.buyerCeilingCents / 100));
    if (slaEl && document.activeElement !== slaEl) slaEl.value = String(this.engine.mandate.maxDeliveryDays);
    if (sbEl) sbEl.checked = this.engine.mandate.includeSandboxAddon;
    if (licEl) licEl.checked = this.engine.mandate.requireOpenLicense;
  }

  renderComparisonMatrix() {
    const tbody = document.querySelector("#comparison-tbody");
    const arb = this.engine.lastArbitration;
    if (!tbody || !arb) return;
    tbody.innerHTML = "";
    for (const o of arb.evaluated) {
      const isWin = arb.winner?.offerId === o.offerId;
      const tr = document.createElement("tr");
      if (isWin) tr.className = "row-winner";
      tr.innerHTML = `
        <td><strong>${escapeHtml(o.vendor)}</strong><div class="small muted">${escapeHtml(o.title)}</div></td>
        <td class="mono">${escapeHtml(o.askDisplay)}</td>
        <td class="mono"><strong>${escapeHtml(o.settledDisplay)}</strong></td>
        <td class="mono">${o.feasible ? escapeHtml(o.savingsDisplay) : "—"}</td>
        <td class="mono">${o.deliveryDays}d</td>
        <td><span class="badge badge-navy">${escapeHtml(o.license)}</span></td>
        <td><span class="badge ${isWin ? "badge-emerald" : o.paretoOptimal ? "badge-cyan" : o.feasible ? "badge-amber" : "badge-rose"}">${isWin ? "Best Deal" : o.paretoOptimal ? "Pareto" : o.feasible ? "Feasible" : "Excluded"}</span></td>
      `;
      tbody.appendChild(tr);
    }
  }

  renderParetoChart() {
    const svg = document.querySelector("#pareto-svg");
    const arb = this.engine.lastArbitration;
    if (!svg || !arb) return;
    const dark = document.documentElement?.getAttribute?.("data-theme") === "dark";
    const axis = dark ? "#324584" : "#B8C7DD";
    const muted = dark ? "#8598C2" : "#526282";
    const text = dark ? "#F1F5FF" : "#000048";
    const ceilColor = dark ? "#26EFE9" : "#1C5AA6";
    const winColor = dark ? "#34D399" : "#047857";
    const feasColor = dark ? "#26EFE9" : "#0E7490";
    const exclColor = dark ? "#FB7185" : "#BE123C";

    const w = 700, h = 280;
    const pad = { top: 30, right: 34, bottom: 54, left: 78 };
    const innerW = w - pad.left - pad.right;
    const innerH = h - pad.top - pad.bottom;

    const prices = arb.evaluated.map((o) => o.settledPriceCents ?? o.askCents);
    const ceiling = this.engine.privateVault.buyerCeilingCents;
    const maxPrice = Math.ceil((Math.max(ceiling, ...prices, 100000) * 1.1) / 50000) * 50000;
    const minPrice = Math.max(0, Math.floor((Math.min(...prices, ceiling) * 0.84) / 50000) * 50000);
    const maxDays = Math.max(this.engine.mandate.maxDeliveryDays + 2, ...arb.evaluated.map((o) => o.deliveryDays), 10);
    const niceMaxDays = Math.ceil(maxDays / 2) * 2;

    const xOf = (d) => pad.left + (d / Math.max(1, niceMaxDays)) * innerW;
    const yOf = (c) => pad.top + innerH - ((c - minPrice) / Math.max(1, maxPrice - minPrice)) * innerH;
    const ceilY = Math.max(pad.top, Math.min(pad.top + innerH, yOf(ceiling)));

    // Y-axis ticks & horizontal gridlines
    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => {
      const y = pad.top + r * innerH;
      const val = maxPrice - r * (maxPrice - minPrice);
      const lbl = formatUsd(val).replace(/\.00$/, "");
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${w - pad.right}" y2="${y.toFixed(1)}" stroke="${axis}" stroke-opacity="0.32" stroke-dasharray="2 4" />
        <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${muted}" font-family="JetBrains Mono, monospace">${lbl}</text>
      `;
    }).join("");

    // X-axis ticks & vertical gridlines
    const xStep = Math.max(1, Math.round(niceMaxDays / 5));
    const xTickDays = [];
    for (let d = 0; d <= niceMaxDays; d += xStep) xTickDays.push(d);
    if (xTickDays[xTickDays.length - 1] !== niceMaxDays) xTickDays.push(niceMaxDays);

    const xTicks = xTickDays.map((d) => {
      const x = xOf(d);
      return `
        <line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${pad.top + innerH}" stroke="${axis}" stroke-opacity="0.2" />
        <line x1="${x.toFixed(1)}" y1="${pad.top + innerH}" x2="${x.toFixed(1)}" y2="${pad.top + innerH + 5}" stroke="${axis}" />
        <text x="${x.toFixed(1)}" y="${(pad.top + innerH + 18).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="${muted}" font-family="JetBrains Mono, monospace">${d}d</text>
      `;
    }).join("");

    // Plot dots with smart vertical label de-confliction & native <title> tooltips
    const placedLabels = [];
    const dots = arb.evaluated
      .slice()
      .sort((a, b) => a.deliveryDays - b.deliveryDays)
      .map((o) => {
        const p = o.settledPriceCents ?? o.askCents;
        const cx = xOf(o.deliveryDays);
        const cy = Math.max(pad.top + 6, Math.min(pad.top + innerH - 6, yOf(p)));
        const isWin = arb.winner?.offerId === o.offerId;
        const verdict = isWin ? "Best Deal" : o.paretoOptimal ? "Pareto" : o.feasible ? "Feasible" : "Over Ceiling / Excluded";
        const col = isWin ? winColor : o.feasible ? feasColor : exclColor;
        const alignEnd = cx > w - pad.right - 148;
        let ly = Math.abs(cy - ceilY) < 15 ? cy + 16 : cy + 4;
        for (const prev of placedLabels) {
          if (Math.abs(prev.x - cx) < 120 && Math.abs(prev.y - ly) < 15) {
            ly = prev.y + (ly >= prev.y ? 16 : -16);
          }
        }
        ly = Math.max(pad.top + 12, Math.min(pad.top + innerH - 8, ly));
        placedLabels.push({ x: cx, y: ly });

        const tip = `${o.vendor} — ${o.title}\nAsk: ${o.askDisplay} | Settled: ${o.settledDisplay}\nSLA: ${o.deliveryDays} days | License: ${o.license}\nVerdict: ${verdict}${o.rejectionReason ? ` (${o.rejectionReason})` : ""}`;
        const shortName = `${o.vendor.split(" ")[0]} · ${formatUsd(p).replace(/\.00$/, "")}`;
        return `
          <g class="pareto-point" style="cursor:pointer;">
            <title>${escapeHtml(tip)}</title>
            ${isWin ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="11" fill="${winColor}" fill-opacity="0.18" />` : ""}
            <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isWin ? 7 : 5.5}" fill="${col}" stroke="${dark ? "#0B1130" : "#FFFFFF"}" stroke-width="1.5" />
            <text x="${(alignEnd ? cx - 10 : cx + 10).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${alignEnd ? "end" : "start"}" font-size="11" font-weight="${isWin ? "700" : "500"}" fill="${text}" font-family="Inter, sans-serif">${escapeHtml(shortName)}</text>
          </g>
        `;
      })
      .join("");

    const ceilLabelY = ceilY < pad.top + 22 ? ceilY + 15 : ceilY - 8;
    const leftDotNearCeil = arb.evaluated.some((o) => {
      const p = o.settledPriceCents ?? o.askCents;
      return xOf(o.deliveryDays) < pad.left + 210 && Math.abs(yOf(p) - ceilLabelY) < 22;
    });
    const ceilTextX = leftDotNearCeil ? w - pad.right - 8 : pad.left + 8;
    const ceilAnchor = leftDotNearCeil ? "end" : "start";

    svg.innerHTML = `
      ${yTicks}
      ${xTicks}
      <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + innerH}" stroke="${axis}" stroke-width="1.2" />
      <line x1="${pad.left}" y1="${pad.top + innerH}" x2="${w - pad.right}" y2="${pad.top + innerH}" stroke="${axis}" stroke-width="1.2" />
      <line x1="${pad.left}" y1="${ceilY.toFixed(1)}" x2="${w - pad.right}" y2="${ceilY.toFixed(1)}" stroke="${ceilColor}" stroke-dasharray="6 4" stroke-width="1.6" />
      <text x="${ceilTextX}" y="${ceilLabelY.toFixed(1)}" text-anchor="${ceilAnchor}" font-size="10.5" font-weight="600" fill="${ceilColor}" font-family="Inter, sans-serif">Sealed Ceiling (${escapeHtml(formatUsd(ceiling))})</text>
      <text x="${(pad.left + innerW / 2).toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${text}" font-family="Inter, sans-serif">Delivery SLA (Days)</text>
      <text transform="translate(18, ${(pad.top + innerH / 2).toFixed(1)}) rotate(-90)" text-anchor="middle" font-size="11" font-weight="600" fill="${muted}" font-family="Inter, sans-serif">Price (USD)</text>
      ${dots}
    `;
  }

  renderReceiptCard() {
    const card = document.querySelector("#receipt-body");
    const badge = document.querySelector("#receipt-badge");
    const latest = this.tamperedPreview || this.engine.receipts[0];
    if (card) {
      if (badge) badge.receipt = latest || null;
      if (!latest) {
        card.innerHTML = `<p class="small muted">No receipt committed yet. Pick a course and click <strong>Commit &amp; Sign Receipt</strong>.</p>`;
      } else {
        card.innerHTML = `<div class="receipt-kv"><div><span>Receipt ID</span><strong class="mono">${escapeHtml(latest.receiptId)}</strong></div><div><span>Settlement</span><strong>${escapeHtml(latest.settlement.vendor)} · <span class="mono">${escapeHtml(latest.settlement.settledDisplay)}</span></strong></div><div><span>License</span><strong>${escapeHtml(latest.sources?.[0]?.license || "N/A")}</strong></div><div><span>SHA-256 Digest</span><strong class="mono">${escapeHtml(latest.payloadDigest.slice(0, 28))}…</strong></div></div>`;
      }
    }

    const consentEl = document.querySelector("#consent-log-body");
    if (consentEl) {
      const log = this.engine.consentLog || [];
      if (!log.length) {
        consentEl.innerHTML = "";
      } else {
        consentEl.innerHTML =
          `<div class="small muted" style="font-weight:700;text-transform:uppercase;letter-spacing:0.04em;margin-top:4px;">Persisted Partner Consent Log (${log.length})</div>` +
          log.slice(-6).reverse().map((c) => {
            const cls = c.decision === "decline" ? "badge-rose" : c.decision === "always" ? "badge-cyan" : "badge-emerald";
            return `<div class="consent-log-row"><span class="badge ${cls}">${escapeHtml(c.decision)}</span><span><strong>${escapeHtml(c.label || c.origin)}</strong> <span class="mono muted small">${escapeHtml(c.origin)}</span></span><span class="mono muted small">${c.timestamp ? escapeHtml(new Date(c.timestamp).toLocaleTimeString()) : ""}</span></div>`;
          }).join("");
      }
    }
  }

  renderObservability() {
    const spansEl = document.querySelector("#trace-spans");
    const metricsEl = document.querySelector("#trace-metrics");
    if (metricsEl) {
      const evs = this.aguiBus.events;
      metricsEl.innerHTML = `
        <div class="kpi-card"><div class="kpi-label">AG-UI Events</div><div class="kpi-value">${evs.length}</div></div>
        <div class="kpi-card"><div class="kpi-label">Tool Events</div><div class="kpi-value cyan">${evs.filter((e) => e.family === "tools").length}</div></div>
        <div class="kpi-card"><div class="kpi-label">Egress Checks</div><div class="kpi-value emerald">${this.egressAudits.length}</div></div>
      `;
    }
    if (spansEl) {
      const list = this.aguiBus.events.filter((e) => this.aguiFamily === "all" || e.family === this.aguiFamily);
      if (list.length) {
        spansEl.innerHTML = list.slice(-30).reverse().map((ev) => `<div class="trace-item"><span class="badge badge-cyan">${escapeHtml(ev.type)}</span><span class="mono">${escapeHtml(ev.toolCallName || ev.stepName || ev.messageId || ev.family)}</span><span class="mono muted">${new Date(ev.timestamp).toLocaleTimeString()}</span></div>`).join("");
      } else {
        spansEl.innerHTML = "";
        const box = document.createElement("div");
        box.className = "trace-empty";
        const note = document.createElement("p");
        note.className = "small muted";
        note.style.margin = "0";
        note.textContent = "No AG-UI events recorded yet. Run an AI deal negotiation or trigger a quick deterministic sample trace.";
        const actions = document.createElement("div");
        actions.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
        const sampleBtn = document.createElement("button");
        sampleBtn.type = "button";
        sampleBtn.id = "btn-sample-trace";
        sampleBtn.className = "btn btn-primary btn-sm";
        sampleBtn.textContent = "Run Sample Deal Trace";
        sampleBtn.addEventListener("click", () => this.runSampleDealTrace());
        const jumpBtn = document.createElement("button");
        jumpBtn.type = "button";
        jumpBtn.id = "btn-jump-copilot";
        jumpBtn.className = "btn btn-secondary btn-sm";
        jumpBtn.textContent = "Jump to Deal Copilot";
        jumpBtn.addEventListener("click", () => {
          this.setView("deals");
          this.onJumpCopilot?.();
        });
        actions.append(sampleBtn, jumpBtn);
        box.append(note, actions);
        spansEl.appendChild(box);
      }
    }
  }

  renderEvalResults(report) {
    const el = document.querySelector("#eval-results");
    if (!el || !report) return;
    el.innerHTML = `<div class="small" style="font-weight:700;margin-bottom:4px;">Result: ${report.passed}/${report.total} Passed</div>` +
      report.checks.map((c) => `<div class="eval-item"><span class="badge ${c.pass ? "badge-emerald" : "badge-rose"}">${c.pass ? "PASS" : "FAIL"}</span><div><strong style="font-size:13px;">${escapeHtml(c.label)}</strong><div class="muted small">${escapeHtml(c.detail)}</div></div></div>`).join("");
  }

  applyDeepLinkTrack() {
    if (typeof location === "undefined") return;
    try {
      const trackId = new URLSearchParams(location.search).get("track");
      if (!trackId) return;
      const idx = COURSES.findIndex((c) => c.id === trackId);
      if (idx === -1) return;
      const course = COURSES[idx];
      this.engine.mandate.trackId = course.id;
      this.engine.privateVault.buyerCeilingCents = Math.max(
        this.engine.privateVault.buyerCeilingCents,
        course.askCents * this.engine.mandate.seats
      );
      this.currentPage = Math.floor(idx / this.pageSize) + 1;
      this.engine.version += 1;
      this.engine.recompute();
    } catch {}
  }

  bindDom() {
    if (typeof document === "undefined") return;
    let initialTheme = "light";
    try { const s = localStorage.getItem("am-theme"); if (s === "dark" || s === "light") initialTheme = s; } catch {}
    this.applyTheme(initialTheme, false);
    this.applyDeepLinkTrack();
    this.setView("deals");

    // Ensure difficulty dropdown mirrors catalog-kit DIFFICULTY_LEVELS dynamically if empty.
    const diffSelect = document.querySelector("#course-difficulty");
    if (diffSelect && Array.isArray(diffSelect.options) && !diffSelect.options.length) {
      for (const lvl of ["All", ...DIFFICULTY_LEVELS]) {
        const opt = document.createElement("option");
        opt.value = lvl;
        opt.textContent = lvl === "All" ? "All Levels" : lvl;
        diffSelect.appendChild(opt);
      }
    }

    document.querySelector("#tab-deals")?.addEventListener("click", () => this.setView("deals"));
    document.querySelector("#tab-audit")?.addEventListener("click", () => this.setView("audit"));
    document.querySelector("#theme-toggle-btn")?.addEventListener("click", () => {
      const cur = document.documentElement?.getAttribute?.("data-theme") === "dark" ? "dark" : "light";
      this.applyTheme(cur === "dark" ? "light" : "dark", true);
    });

    const catBar = document.querySelector("#cat-pills");
    if (catBar?.children) {
      for (const btn of catBar.children) {
        btn.addEventListener("click", () => {
          this.activeGroup = btn.getAttribute("data-group") || "All";
          this.currentPage = 1;
          for (const o of catBar.children) o.classList?.toggle("active", o === btn);
          this.renderCourses();
        });
      }
    }
    document.querySelector("#course-search")?.addEventListener("input", (e) => {
      this.searchQuery = e.target.value || "";
      this.currentPage = 1;
      this.renderCourses();
    });
    document.querySelector("#course-difficulty")?.addEventListener("change", (e) => {
      this.activeDifficulty = e.target.value || "All";
      this.currentPage = 1;
      this.renderCourses();
    });
    document.querySelector("#course-sort")?.addEventListener("change", (e) => {
      this.activeSort = e.target.value || "featured";
      this.currentPage = 1;
      this.renderCourses();
    });

    const aguiBar = document.querySelector("#agui-filter-bar");
    if (aguiBar?.children) {
      for (const btn of aguiBar.children) {
        btn.addEventListener("click", () => {
          this.aguiFamily = btn.getAttribute("data-family") || "all";
          for (const o of aguiBar.children) o.classList?.toggle("active", o === btn);
          this.renderObservability();
        });
      }
    }

    const syncMandate = () => {
      this.engine.mandate.seats = Math.max(1, Math.min(25, Number(document.querySelector("#desk-seats")?.value || 1)));
      this.engine.mandate.maxDeliveryDays = Math.max(1, Math.min(60, Number(document.querySelector("#desk-sla")?.value || 10)));
      this.engine.mandate.includeSandboxAddon = Boolean(document.querySelector("#desk-sandbox")?.checked);
      this.engine.mandate.requireOpenLicense = Boolean(document.querySelector("#desk-open-license")?.checked);
      const usd = Math.max(100, Number(document.querySelector("#vault-ceiling")?.value || 1000));
      this.engine.privateVault.buyerCeilingCents = Math.round(usd * 100);
      this.engine.version += 1;
      this.engine.recompute();
      this.render();
    };
    for (const id of ["#desk-seats", "#vault-ceiling", "#desk-sla", "#desk-sandbox", "#desk-open-license"]) {
      document.querySelector(id)?.addEventListener("change", syncMandate);
      document.querySelector(id)?.addEventListener("input", syncMandate);
    }

    document.querySelector("#btn-ask-ai-deal")?.addEventListener("click", () => this.selectCourse(this.engine.mandate.trackId, true));
    document.querySelector("#btn-probe-mcp")?.addEventListener("click", () => void this.probeSkillForgeMcp());
    document.querySelector("#btn-run-evals")?.addEventListener("click", () => void this.runFullEvalSuite());
    document.querySelector("#btn-commit-deal")?.addEventListener("click", async () => {
      const winner = this.engine.lastArbitration?.winner;
      if (!winner) return;
      await this.commitDeal({ offerId: winner.offerId, expectedVersion: this.engine.version, expectedTotalCents: winner.settledPriceCents });
    });
    document.querySelector("#btn-verify-receipt")?.addEventListener("click", async () => {
      const target = this.tamperedPreview || this.engine.receipts[0];
      const statusEl = document.querySelector("#receipt-verify-status");
      if (!target || !statusEl) return;
      const res = await verifyProvenanceReceipt(target);
      statusEl.textContent = res.reason;
      statusEl.className = res.valid ? "badge badge-emerald" : "badge badge-rose";
    });
    document.querySelector("#btn-tamper-receipt")?.addEventListener("click", async () => {
      const base = this.engine.receipts[0];
      if (!base) { this.notify("Commit a deal first"); return; }
      this.tamperedPreview = structuredClone(base);
      this.tamperedPreview.settlement.settledPriceCents += 100;
      this.renderReceiptCard();
      const res = await verifyProvenanceReceipt(this.tamperedPreview);
      const statusEl = document.querySelector("#receipt-verify-status");
      if (statusEl) { statusEl.textContent = `Tamper Detected: ${res.reason}`; statusEl.className = "badge badge-rose"; }
    });
    document.querySelector("#btn-export-receipt")?.addEventListener("click", () => {
      const latest = this.engine.receipts[0];
      if (!latest) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(latest, null, 2)], { type: "application/json" }));
      a.download = `${latest.receiptId}.provenance.json`;
      a.click();
    });
    document.querySelector("#btn-export-trace")?.addEventListener("click", () => {
      const payload = { agui: this.aguiBus.exportJson(), trace: this.traceRef ? this.traceRef.export() : { events: this.traceEvents } };
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
      a.download = `arbitermesh-agui-${Date.now()}.json`;
      a.click();
    });
  }
}

export { COURSES, COURSE_GROUPS, DIFFICULTY_LEVELS, OPEN_LICENSES };

export function initPage() {
  const page = new App();
  App.page = page;
  if (typeof document !== "undefined") { page.bindDom(); page.render(); }
  return page;
}

if (typeof document !== "undefined" && document.readyState !== "loading") initPage();
else if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", initPage);
