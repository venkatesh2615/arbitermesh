import {
  CATALOG_COURSES,
  DeskEngine,
  SKILLFORGE_PROD_ORIGIN,
  formatUsd,
  verifyProvenanceReceipt,
} from "./desk-engine.js";
import { defineArbiterBadge } from "./vendor/arbiter-kit/arbiter-badge.mjs";
import { scanOutboundPayload } from "./vendor/arbiter-kit/sly-guard.mjs";
import { AgUiEventBus } from "./vendor/ag-ui-kit/ag-ui-adapter.mjs";

defineArbiterBadge();

/**
 * Simplified 2-view controller for ArbiterMesh v4 ("Get the Best Course Deal with AI").
 * Default view combines 8 draggable course cards, a live compact Deal Bar, and the
 * streaming AG-UI Deal Copilot. Secondary view houses Receipts, Pareto Chart & Audits.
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
    this.searchQuery = "";
    this.aguiFamily = "all";
    this.currentView = "deals";
    this.vaultModal = null;
    this.onAskCourse = null;
  }

  static factsIn(doc = document) {
    const readText = (sel) => doc.querySelector(sel)?.textContent?.trim() || "";
    return {
      governancePolicy: readText("#governance-policy"),
      provenancePolicy: readText("#provenance-policy"),
      skillforgeHref: doc.querySelector("#skillforge-link")?.getAttribute("href") || "",
    };
  }

  getPublicState(_slyData = {}) {
    const facts = typeof document !== "undefined" ? App.factsIn(document) : {};
    return this.engine.publicSnapshot(facts);
  }

  runArbiterReadOnly(args = {}, customVault = null) {
    if (args.maxDeliveryDays !== undefined) this.engine.mandate.maxDeliveryDays = args.maxDeliveryDays;
    if (args.requireOpenLicense !== undefined) this.engine.mandate.requireOpenLicense = Boolean(args.requireOpenLicense);
    const arb = this.engine.recompute(customVault);
    this.aguiBus.emitStateDelta({ version: this.engine.version, winner: arb.winner?.offerId || null });
    this.render();
    return { ok: true, version: this.engine.version, arbitration: arb };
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
      this.aguiBus.emitStateDelta({ version: this.engine.version, lastReceiptId: res.receipt.receiptId });
      this.notify(`Signed receipt ${res.receipt.receiptId}`);
    }
    this.render();
    return res;
  }

  selectCourse(courseId, askAi = false) {
    const course = CATALOG_COURSES.find((c) => c.id === courseId);
    if (!course) return;
    this.engine.mandate.trackId = course.id;
    this.engine.mandate.skillforgeLiveQuote = null;
    this.engine.privateVault.buyerCeilingCents = Math.max(
      this.engine.privateVault.buyerCeilingCents,
      course.ask * this.engine.mandate.seats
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
    setTimeout(() => el.remove(), 3000);
  }

  recordConsent(info, decision) {
    const secrets = [this.engine.privateVault.buyerCeilingCents, this.engine.privateVault.costCenterCode];
    const scan = scanOutboundPayload(info?.requestText || "", secrets);
    this.engine.consentLog.push({
      origin: info?.peerOrigin || "",
      label: info?.peerLabel || "",
      decision: decision || "allow",
      timestamp: new Date().toISOString(),
    });
    this.egressAudits.unshift({
      time: new Date().toLocaleTimeString(),
      origin: info?.peerOrigin || "unknown",
      length: scan.length,
      allowed: scan.allowed,
      decision: decision || "allow",
      violations: scan.violations,
    });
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

  async probeSkillForgeMcp() {
    const baseOrigin =
      typeof location !== "undefined" && location.hostname === "127.0.0.1"
        ? "http://localhost:8081"
        : SKILLFORGE_PROD_ORIGIN;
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
    const baseOrigin =
      typeof location !== "undefined" && location.hostname === "127.0.0.1"
        ? "http://localhost:8081"
        : SKILLFORGE_PROD_ORIGIN;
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
    this.renderCourses();
    this.renderActiveDeal();
    this.renderComparisonMatrix();
    this.renderParetoChart();
    this.renderReceiptCard();
    this.renderObservability();
  }

  renderCourses() {
    const grid = document.querySelector("#course-grid");
    if (!grid) return;
    const q = this.searchQuery.trim().toLowerCase();
    const list = CATALOG_COURSES.filter((c) => {
      if (this.activeGroup !== "All" && c.group !== this.activeGroup) return false;
      if (q && !`${c.title} ${c.excerpt} ${c.license} ${c.group}`.toLowerCase().includes(q)) return false;
      return true;
    });
    grid.innerHTML = "";
    for (const c of list) {
      const card = document.createElement("article");
      card.className = `course-card${this.engine.mandate.trackId === c.id ? " selected" : ""}`;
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
      img.loading = "lazy";
      img.decoding = "async";
      img.alt = c.title;
      const dragBadge = document.createElement("span");
      dragBadge.className = "drag-pill";
      dragBadge.textContent = "Drag → AI";
      thumbWrap.append(img, dragBadge);

      const body = document.createElement("div");
      body.className = "course-body";
      body.innerHTML = `
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <span class="badge badge-cyan">${c.group}</span>
          <span class="badge badge-navy">${c.license}</span>
        </div>
        <h3 class="course-title">${c.title}</h3>
        <p class="course-excerpt">${c.excerpt}</p>
        <div class="course-meta">
          <span class="course-price">${formatUsd(c.ask)}</span>
          <span class="mono muted">${c.days}d · ${c.seatsAvailable} left</span>
        </div>
      `;

      const row = document.createElement("div");
      row.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px;";
      const selBtn = document.createElement("button");
      selBtn.type = "button";
      selBtn.className = "btn btn-secondary btn-sm";
      selBtn.textContent = this.engine.mandate.trackId === c.id ? "Selected" : "Select";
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
  }

  renderActiveDeal() {
    const arb = this.engine.lastArbitration;
    const w = arb?.winner;
    const course = CATALOG_COURSES.find((c) => c.id === this.engine.mandate.trackId) || CATALOG_COURSES[0];
    const setText = (sel, val) => { const el = document.querySelector(sel); if (el) el.textContent = val; };

    setText("#deal-course-title", course.title);
    setText("#deal-course-meta", `${this.engine.mandate.seats} seat(s) · ${course.days}d SLA · ${course.license}${this.engine.mandate.includeSandboxAddon ? " · +30d Sandbox" : ""}`);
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
      setText("#dv-settled", "Raise ceiling");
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
        <td><strong>${o.vendor}</strong><div class="small muted">${o.title}</div></td>
        <td class="mono">${o.askDisplay}</td>
        <td class="mono"><strong>${o.settledDisplay}</strong></td>
        <td class="mono">${o.feasible ? o.savingsDisplay : "—"}</td>
        <td class="mono">${o.deliveryDays}d</td>
        <td><span class="badge badge-navy">${o.license}</span></td>
        <td><span class="badge ${isWin ? "badge-emerald" : o.paretoOptimal ? "badge-cyan" : o.feasible ? "badge-amber" : "badge-rose"}">${isWin ? "Winner" : o.paretoOptimal ? "Pareto" : o.feasible ? "Dominated" : "Rejected"}</span></td>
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
    const w = 680, h = 245, pad = { top: 26, right: 44, bottom: 44, left: 74 };
    const prices = arb.evaluated.map((o) => o.settledPriceCents ?? o.askCents);
    const ceiling = this.engine.privateVault.buyerCeilingCents;
    const maxPrice = Math.ceil((Math.max(ceiling, ...prices, 100000) * 1.08) / 50000) * 50000;
    const minPrice = Math.max(0, Math.floor((Math.min(...prices, ceiling) * 0.85) / 50000) * 50000);
    const maxDays = Math.max(this.engine.mandate.maxDeliveryDays + 2, ...arb.evaluated.map((o) => o.deliveryDays), 10);
    const xOf = (d) => pad.left + (d / maxDays) * (w - pad.left - pad.right);
    const yOf = (c) => h - pad.bottom - ((c - minPrice) / Math.max(1, maxPrice - minPrice)) * (h - pad.top - pad.bottom);
    const ceilY = yOf(ceiling);
    const dots = arb.evaluated.map((o) => {
      const p = o.settledPriceCents ?? o.askCents;
      const cx = xOf(o.deliveryDays), cy = yOf(p);
      const isWin = arb.winner?.offerId === o.offerId;
      const col = isWin ? "#047857" : o.paretoOptimal ? "#248D95" : "#BE123C";
      const end = cx > w - pad.right - 140;
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isWin ? 7 : 5}" fill="${col}" /><text x="${(end ? cx - 10 : cx + 10).toFixed(1)}" y="${(Math.abs(cy - ceilY) < 12 ? cy - 11 : cy + 4).toFixed(1)}" text-anchor="${end ? "end" : "start"}" font-size="11" fill="${text}" font-family="Inter, sans-serif">${o.vendor.split(" ")[0]} · ${formatUsd(p)}</text>`;
    }).join("");
    const grid = [0, 0.5, 1].map((r) => {
      const y = pad.top + r * (h - pad.top - pad.bottom);
      return `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${w - pad.right}" y2="${y.toFixed(1)}" stroke="${axis}" stroke-opacity="0.35" stroke-dasharray="2 4"/><text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="${muted}" font-family="JetBrains Mono, monospace">${formatUsd(maxPrice - r * (maxPrice - minPrice)).replace(".00", "")}</text>`;
    }).join("");
    svg.innerHTML = `${grid}<line x1="${pad.left}" y1="${ceilY.toFixed(1)}" x2="${w - pad.right}" y2="${ceilY.toFixed(1)}" stroke="${ceilColor}" stroke-dasharray="6 4" stroke-width="1.5"/><text x="${pad.left + 8}" y="${Math.max(15, ceilY - 6).toFixed(1)}" font-size="10" fill="${ceilColor}" font-family="Inter, sans-serif">Sealed Ceiling (${formatUsd(ceiling)})</text>${dots}`;
  }

  renderReceiptCard() {
    const card = document.querySelector("#receipt-body");
    const badge = document.querySelector("#receipt-badge");
    const latest = this.tamperedPreview || this.engine.receipts[0];
    if (!card) return;
    if (badge) badge.receipt = latest || null;
    if (!latest) {
      card.innerHTML = `<p class="small muted">No receipt committed yet. Pick a course and click <strong>Commit &amp; Sign Receipt</strong>.</p>`;
      return;
    }
    card.innerHTML = `<div class="receipt-kv"><div><span>Receipt ID</span><strong class="mono">${latest.receiptId}</strong></div><div><span>Settlement</span><strong>${latest.settlement.vendor} · <span class="mono">${latest.settlement.settledDisplay}</span></strong></div><div><span>License</span><strong>${latest.sources?.[0]?.license || "N/A"}</strong></div><div><span>SHA-256 Digest</span><strong class="mono">${latest.payloadDigest.slice(0, 28)}…</strong></div></div>`;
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
      spansEl.innerHTML = list.length
        ? list.slice(-30).reverse().map((ev) => `<div class="trace-item"><span class="badge badge-cyan">${ev.type}</span><span class="mono">${ev.toolCallName || ev.stepName || ev.messageId || ev.family}</span><span class="mono muted">${new Date(ev.timestamp).toLocaleTimeString()}</span></div>`).join("")
        : `<p class="small muted">Run an AI deal negotiation to stream typed AG-UI v1.0 events here.</p>`;
    }
  }

  renderEvalResults(report) {
    const el = document.querySelector("#eval-results");
    if (!el || !report) return;
    el.innerHTML = `<div class="small" style="font-weight:700;margin-bottom:4px;">Result: ${report.passed}/${report.total} Passed</div>` +
      report.checks.map((c) => `<div class="eval-item"><span class="badge ${c.pass ? "badge-emerald" : "badge-rose"}">${c.pass ? "PASS" : "FAIL"}</span><div><strong style="font-size:13px;">${c.label}</strong><div class="muted small">${c.detail}</div></div></div>`).join("");
  }

  bindDom() {
    if (typeof document === "undefined") return;
    let initialTheme = "light";
    try { const s = localStorage.getItem("am-theme"); if (s === "dark" || s === "light") initialTheme = s; } catch {}
    this.applyTheme(initialTheme, false);
    this.setView("deals");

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
          for (const o of catBar.children) o.classList?.toggle("active", o === btn);
          this.renderCourses();
        });
      }
    }
    document.querySelector("#course-search")?.addEventListener("input", (e) => {
      this.searchQuery = e.target.value || "";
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

export function initPage() {
  const page = new App();
  App.page = page;
  if (typeof document !== "undefined") { page.bindDom(); page.render(); }
  return page;
}

if (typeof document !== "undefined" && document.readyState !== "loading") initPage();
else if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", initPage);
