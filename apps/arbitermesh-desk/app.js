import {
  DeskEngine,
  PRESET_SCENARIOS,
  SKILLFORGE_PROD_ORIGIN,
  formatUsd,
  verifyProvenanceReceipt,
} from "./desk-engine.js";
import { defineArbiterBadge } from "./vendor/arbiter-kit/arbiter-badge.mjs";
import { scanOutboundPayload } from "./vendor/arbiter-kit/sly-guard.mjs";

defineArbiterBadge();

/**
 * Page controller, multi-agent SVG flow renderer, sortable matrix, interactive
 * Pareto frontier, theme/view shell, command palette, and TraceBus/Eval UI.
 */
export class App {
  static page = null;

  constructor() {
    this.engine = new DeskEngine();
    this.traceEvents = [];
    this.egressAudits = [];
    this.traceRef = null;
    this.tamperedPreview = null;
    this.mcpStatusText = "SkillForge MCP Ready";
    this.activeAgentId = "deal_coordinator";
    this.sortBy = "utility";
    this.sortDir = "desc";
    this.currentView = "studio";
    this.providerModal = null;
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
    this.render();
    return { ok: true, version: this.engine.version, arbitration: arb };
  }

  stageShortlist(args = {}) {
    const res = this.engine.stageShortlist(args);
    this.render();
    return res;
  }

  checkCommit(args) {
    return this.engine.checkCommit(args);
  }

  async commitDeal(args, slyData = {}) {
    const res = await this.engine.commitAgreement(args, slyData);
    this.tamperedPreview = null;
    if (res.ok) this.notify(`Committed & signed ${res.receipt.receiptId}`);
    this.render();
    return res;
  }

  notify(message) {
    if (typeof document === "undefined") return;
    const stack = document.querySelector("#toast-stack");
    if (!stack) return;
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    stack.appendChild(toast);
    setTimeout(() => toast.remove(), 3200);
  }

  setActiveAgent(agentId) {
    this.activeAgentId = agentId || "deal_coordinator";
    this.renderFlowGraph();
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
    trace.addEventListener("event", (event) => {
      const ev = event.detail;
      this.traceEvents.push(ev);
      if (this.traceEvents.length > 250) this.traceEvents.shift();
      if (ev.kind === "agent" && ev.phase === "start" && ev.agent) {
        this.setActiveAgent(ev.agent);
      } else if (ev.kind === "run" && ev.phase === "end") {
        this.setActiveAgent("deal_coordinator");
      }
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
        this.mcpStatusText = `MCP Live · ${parsed.quote.askDisplay} (${parsed.quoteDigest.slice(0, 8)}…)`;
        this.notify("Live SkillForge /mcp quote synced!");
        this.render();
        return { pass: true, detail: this.mcpStatusText };
      }
      throw new Error(parsed.error || "Unexpected MCP response");
    } catch (err) {
      this.mcpStatusText = `MCP offline (${err.message})`;
      this.notify("SkillForge /mcp probe failed");
      this.render();
      return { pass: false, detail: this.mcpStatusText };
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
          return {
            pass: m.deployment?.mode === "static" && Array.isArray(m.allowed_peers),
            detail: `Valid static manifest (${m.networks?.[0]?.name}); ${m.allowed_peers?.length || 0} allowed peer(s).`,
          };
        } catch (err) {
          return { pass: false, detail: err.message };
        }
      },
      liveMcpProbe: async () => {
        try {
          const resp = await fetch(`${baseOrigin}/mcp`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list", params: {} }),
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const json = await resp.json();
          const count = json?.result?.tools?.length || 0;
          return { pass: count === 3, detail: `${baseOrigin}/mcp returned ${count} live tools.` };
        } catch (err) {
          return { pass: false, detail: err.message };
        }
      },
    });
    this.renderEvalResults(report);
    this.notify(`8-Point Audit: ${report.passed}/${report.total} passed`);
    return report;
  }

  applyPreset(presetId) {
    const preset = PRESET_SCENARIOS.find((p) => p.id === presetId);
    if (!preset) return;
    this.engine.mandate.trackId = preset.trackId;
    this.engine.mandate.seats = preset.seats;
    this.engine.mandate.includeSandboxAddon = preset.includeSandboxAddon;
    this.engine.mandate.maxDeliveryDays = preset.maxDeliveryDays;
    this.engine.mandate.requireOpenLicense = preset.requireOpenLicense;
    this.engine.mandate.weightsBps = { ...preset.weightsBps };
    this.engine.mandate.skillforgeLiveQuote = null;
    this.engine.privateVault.buyerCeilingCents = preset.buyerCeilingCents;
    this.engine.privateVault.costCenterCode = preset.costCenterCode;
    this.engine.version += 1;
    this.engine.recompute();
    this.render();
    this.notify(`Loaded preset: ${preset.label}`);
  }

  setView(view) {
    this.currentView = view;
    const shell = document.querySelector("#main-content");
    const studio = document.querySelector("#studio-canvas");
    const audit = document.querySelector("#audit-canvas");
    if (shell) shell.setAttribute("data-view", view);

    if (studio && audit) {
      studio.classList?.toggle("view-hidden", view === "audit");
      audit.classList?.toggle("view-hidden", view !== "audit");
    }
    for (const [id, key] of [["#view-studio", "studio"], ["#view-workspace", "workspace"], ["#view-audit", "audit"]]) {
      const btn = document.querySelector(id);
      if (!btn) continue;
      const active = key === view;
      btn.classList?.toggle("active", active);
      btn.setAttribute?.("aria-pressed", String(active));
    }
  }

  setMobilePane(pane) {
    const shell = document.querySelector("#main-content");
    if (shell) shell.setAttribute("data-mobile-pane", pane);
    if (pane === "audit") this.setView("audit");
    else this.setView("studio");
    for (const [id, key] of [["#mobile-tab-studio", "studio"], ["#mobile-tab-copilot", "copilot"], ["#mobile-tab-audit", "audit"]]) {
      document.querySelector(id)?.classList.toggle("active", key === pane);
    }
  }

  applyTheme(theme, rerender = true) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement?.setAttribute?.("data-theme", next);
    try { localStorage.setItem("am-theme", next); } catch {}
    const btn = document.querySelector("#theme-toggle-btn");
    if (btn) btn.setAttribute("aria-pressed", String(next === "dark"));
    const icon = document.querySelector("#theme-icon");
    if (icon) {
      icon.innerHTML = next === "dark"
        ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`
        : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>`;
    }
    if (rerender) {
      this.renderFlowGraph();
      this.renderParetoChart();
    }
  }

  toggleTheme() {
    const cur = document.documentElement?.getAttribute?.("data-theme") === "dark" ? "dark" : "light";
    this.applyTheme(cur === "dark" ? "light" : "dark", true);
  }

  render() {
    if (typeof document === "undefined") return;
    const setVal = (sel, val) => {
      const el = document.querySelector(sel);
      if (el) el.value = String(val);
    };
    setVal("#desk-track", this.engine.mandate.trackId);
    setVal("#desk-seats", this.engine.mandate.seats);
    setVal("#desk-sla", this.engine.mandate.maxDeliveryDays);
    setVal("#vault-ceiling", Math.round(this.engine.privateVault.buyerCeilingCents / 100));
    setVal("#vault-cost-center", this.engine.privateVault.costCenterCode);
    const addonEl = document.querySelector("#desk-sandbox");
    if (addonEl) addonEl.checked = this.engine.mandate.includeSandboxAddon;
    const licEl = document.querySelector("#desk-open-license");
    if (licEl) licEl.checked = this.engine.mandate.requireOpenLicense;

    const w = this.engine.mandate.weightsBps;
    const total = Math.max(1, w.price + w.sla + w.license);
    const wp = document.querySelector("#w-price-val");
    const ws = document.querySelector("#w-sla-val");
    const wl = document.querySelector("#w-license-val");
    if (wp) wp.textContent = `${Math.round((w.price / total) * 100)}%`;
    if (ws) ws.textContent = `${Math.round((w.sla / total) * 100)}%`;
    if (wl) wl.textContent = `${Math.round((w.license / total) * 100)}%`;

    const mcpEl = document.querySelector("#mcp-status-line");
    if (mcpEl) mcpEl.textContent = this.mcpStatusText;
    const shieldEl = document.querySelector("#vault-shield-count");
    if (shieldEl) shieldEl.textContent = `Cost center ${this.engine.privateVault.costCenterCode} sealed`;

    this.renderKpis();
    this.renderFlowGraph();
    this.renderComparisonMatrix();
    this.renderParetoChart();
    this.renderReceiptCard();
    this.renderObservability();
  }

  renderKpis() {
    const arb = this.engine.lastArbitration;
    const w = arb?.winner;
    const setText = (sel, txt) => {
      const el = document.querySelector(sel);
      if (el) el.textContent = txt;
    };
    if (w) {
      const pct = w.askCents > 0 ? Math.round((w.savingsVsAskCents / w.askCents) * 100) : 0;
      setText("#kpi-price", w.settledDisplay);
      setText("#kpi-vendor", w.vendor);
      setText("#kpi-savings", w.savingsDisplay);
      setText("#kpi-savings-pct", `${pct}% below vendor ask`);
      setText("#kpi-sla", `${w.deliveryDays} days`);
      setText("#kpi-frontier", `${arb.summary.paretoCount}/${arb.summary.feasibleCount} Pareto-optimal`);
    } else {
      setText("#kpi-price", "No deal");
      setText("#kpi-vendor", "Relax SLA, license, or ceiling");
      setText("#kpi-savings", "—");
      setText("#kpi-savings-pct", "No feasible midpoint");
      setText("#kpi-sla", "—");
      setText("#kpi-frontier", "0 feasible");
    }
    setText("#kpi-vault", formatUsd(this.engine.privateVault.buyerCeilingCents));
  }

  renderFlowGraph() {
    const svg = document.querySelector("#flow-svg");
    if (!svg) return;
    const dark = document.documentElement?.getAttribute?.("data-theme") === "dark";
    const bg = dark ? "#141D2E" : "#FFFFFF";
    const border = dark ? "#324260" : "#CBD2DF";
    const text = dark ? "#F1F5F9" : "#0B1220";
    const muted = dark ? "#8FA0BC" : "#5C6880";
    const activeStroke = dark ? "#818CF8" : "#4F46E5";
    const edge = dark ? "#324260" : "#CBD2DF";

    const node = (id, x, y, w, h, title, sub, accentColor) => {
      const isActive = this.activeAgentId === id;
      return `
        <g class="flow-node${isActive ? " active" : ""}">
          <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${bg}" stroke="${isActive ? activeStroke : border}" stroke-width="${isActive ? 2.4 : 1.2}" />
          <rect x="${x}" y="${y}" width="5" height="${h}" rx="2.5" fill="${accentColor}" />
          <text x="${x + 14}" y="${y + 20}" font-size="11.5" font-weight="700" fill="${text}" font-family="Inter, sans-serif">${title}</text>
          <text x="${x + 14}" y="${y + 36}" font-size="10" fill="${muted}" font-family="JetBrains Mono, monospace">${sub}</text>
        </g>
      `;
    };

    svg.innerHTML = `
      <defs>
        <marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
          <path d="M0,0 L7,3.5 L0,7 z" fill="${edge}" />
        </marker>
      </defs>
      <!-- Edges -->
      <path d="M126 95 L178 95" stroke="${edge}" stroke-width="1.6" marker-end="url(#arrow)" />
      <path d="M332 76 L390 42" stroke="${edge}" stroke-width="1.6" marker-end="url(#arrow)" />
      <path d="M332 95 L390 95" stroke="${edge}" stroke-width="1.6" marker-end="url(#arrow)" />
      <path d="M332 114 L390 148" stroke="${edge}" stroke-width="1.6" marker-end="url(#arrow)" />
      <path d="M558 42 L606 42" stroke="#0891B2" stroke-width="1.6" stroke-dasharray="4 3" marker-end="url(#arrow)" />
      <path d="M558 148 L606 148" stroke="#059669" stroke-width="1.6" stroke-dasharray="4 3" marker-end="url(#arrow)" />
      <!-- Nodes -->
      ${node("visitor", 14, 70, 112, 50, "Visitor", "Browser Tab", "#64748B")}
      ${node("deal_coordinator", 180, 66, 152, 58, "deal_coordinator", "front_man · CRUSE", "#4F46E5")}
      ${node("catalog_scout", 392, 16, 166, 52, "catalog_scout", "MCP 2025-06-18", "#0891B2")}
      ${node("terms_auditor", 392, 70, 166, 50, "terms_auditor", "Nash + sly_data", "#7C3AED")}
      ${node("settlement_clerk", 392, 124, 166, 50, "settlement_clerk", "ECDSA P-256 Gate", "#E11D48")}
      ${node("skillforge_mcp", 608, 16, 138, 52, "SkillForge Peer", "Origin 2 · /mcp", "#0891B2")}
      ${node("receipt", 608, 124, 138, 50, "Provenance", "SHA-256 Ledger", "#059669")}
    `;
  }

  getSortedOffers() {
    const list = [...(this.engine.lastArbitration?.evaluated || [])];
    const dir = this.sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      if (this.sortBy === "ask") return (a.askCents - b.askCents) * dir;
      if (this.sortBy === "settled") return ((a.settledPriceCents ?? 9e9) - (b.settledPriceCents ?? 9e9)) * dir;
      if (this.sortBy === "savings") return (a.savingsVsAskCents - b.savingsVsAskCents) * dir;
      if (this.sortBy === "sla") return (a.deliveryDays - b.deliveryDays) * dir;
      return (a.compositeUtilityBps - b.compositeUtilityBps) * dir;
    });
    return list;
  }

  renderComparisonMatrix() {
    const tbody = document.querySelector("#comparison-tbody");
    const summaryEl = document.querySelector("#arbiter-summary");
    const arb = this.engine.lastArbitration;
    if (!tbody || !arb) return;

    tbody.innerHTML = "";
    for (const o of this.getSortedOffers()) {
      const isWinner = arb.winner?.offerId === o.offerId;
      const tr = document.createElement("tr");
      if (isWinner) tr.className = "row-winner";
      const pct = o.feasible ? (o.compositeUtilityBps / 100).toFixed(1) : "0.0";
      const statusBadge = isWinner
        ? `<span class="badge badge-emerald">Winner</span>`
        : o.paretoOptimal
          ? `<span class="badge badge-cyan">Pareto</span>`
          : o.feasible
            ? `<span class="badge badge-amber">Dominated</span>`
            : `<span class="badge badge-rose" title="${o.rejectionReason || ""}">Rejected</span>`;
      tr.innerHTML = `
        <td><strong>${o.vendor}</strong><div class="small muted">${o.title}</div></td>
        <td class="mono tnum">${o.askDisplay}</td>
        <td class="mono tnum"><strong>${o.settledDisplay}</strong></td>
        <td class="mono tnum">${o.feasible ? o.savingsDisplay : "—"}</td>
        <td class="mono tnum">${o.deliveryDays}d</td>
        <td><span class="badge badge-violet">${o.license}</span></td>
        <td>
          <div class="utility-bar">
            <div class="utility-track"><div class="utility-fill" style="width:${pct}%"></div></div>
            <span class="mono small">${pct}%</span>
          </div>
        </td>
        <td>${statusBadge}</td>
      `;
      tbody.appendChild(tr);
    }

    if (summaryEl) {
      summaryEl.innerHTML = arb.winner
        ? `<span>Active shortlist: <strong>${arb.winner.vendor}</strong> · <strong class="mono">${arb.winner.settledDisplay}</strong> (${arb.winner.license}, ${arb.winner.deliveryDays}d SLA)</span><span class="mono">Desk v${this.engine.version}</span>`
        : `<span style="color:var(--rose);font-weight:600;">No offer satisfies all constraints. Relax SLA, license filter, or sealed ceiling.</span>`;
    }
  }

  renderParetoChart() {
    const svg = document.querySelector("#pareto-svg");
    const tooltip = document.querySelector("#pareto-tooltip");
    const arb = this.engine.lastArbitration;
    if (!svg || !arb) return;

    const dark = document.documentElement?.getAttribute?.("data-theme") === "dark";
    const axis = dark ? "#324260" : "#CBD2DF";
    const muted = dark ? "#8FA0BC" : "#5C6880";
    const text = dark ? "#F1F5F9" : "#0B1220";
    const ceilColor = dark ? "#A78BFA" : "#6D28D9";

    const w = 680;
    const h = 250;
    const pad = { top: 24, right: 44, bottom: 48, left: 76 };
    const feasible = arb.evaluated.filter((o) => o.feasible && o.settledPriceCents !== null);
    const prices = arb.evaluated.map((o) => o.settledPriceCents ?? o.askCents);
    const ceiling = this.engine.privateVault.buyerCeilingCents;
    const rawMax = Math.max(ceiling, ...prices, 100000) * 1.06;
    const maxPrice = Math.ceil(rawMax / 50000) * 50000;
    const rawMin = Math.min(...prices, ceiling) * 0.86;
    const minPrice = Math.max(0, Math.floor(rawMin / 50000) * 50000);
    const maxDays = Math.max(this.engine.mandate.maxDeliveryDays + 2, ...arb.evaluated.map((o) => o.deliveryDays), 10);

    const xOf = (days) => pad.left + (days / maxDays) * (w - pad.left - pad.right);
    const yOf = (cents) => h - pad.bottom - ((cents - minPrice) / Math.max(1, maxPrice - minPrice)) * (h - pad.top - pad.bottom);

    const frontierPts = [...arb.paretoFrontier]
      .sort((a, b) => a.deliveryDays - b.deliveryDays)
      .map((o) => `${xOf(o.deliveryDays).toFixed(1)},${yOf(o.settledPriceCents).toFixed(1)}`)
      .join(" ");

    const ceilY = yOf(ceiling).toFixed(1);
    const gridLines = [0, 0.25, 0.5, 0.75, 1]
      .map((ratio) => {
        const y = pad.top + ratio * (h - pad.top - pad.bottom);
        const val = maxPrice - ratio * (maxPrice - minPrice);
        return `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${w - pad.right}" y2="${y.toFixed(1)}" stroke="${axis}" stroke-opacity="0.35" stroke-dasharray="2 4"/><text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="${muted}" font-family="JetBrains Mono, monospace">${formatUsd(val).replace(".00", "")}</text>`;
      })
      .join("");

    const xTicks = [0, 0.25, 0.5, 0.75, 1]
      .map((ratio) => {
        const day = Math.round(ratio * maxDays);
        const x = xOf(day).toFixed(1);
        return `<line x1="${x}" y1="${h - pad.bottom}" x2="${x}" y2="${h - pad.bottom + 5}" stroke="${axis}" stroke-width="1.2"/><text x="${x}" y="${h - pad.bottom + 18}" text-anchor="middle" font-size="10" fill="${muted}" font-family="JetBrains Mono, monospace">${day}d</text>`;
      })
      .join("");

    const dots = arb.evaluated
      .map((o, idx) => {
        const price = o.settledPriceCents ?? o.askCents;
        const cxNum = xOf(o.deliveryDays);
        const cyNum = yOf(price);
        const cx = cxNum.toFixed(1);
        const cy = cyNum.toFixed(1);
        const isWin = arb.winner?.offerId === o.offerId;
        const color = isWin ? "#059669" : o.paretoOptimal ? "#0891B2" : o.feasible ? "#D97706" : "#E11D48";
        const alignEnd = cxNum > w - pad.right - 145;
        const labelX = alignEnd ? cxNum - 11 : cxNum + 11;
        const anchor = alignEnd ? "end" : "start";
        return `
          <g class="chart-dot" data-offer-idx="${idx}" style="cursor:pointer;">
            ${isWin ? `<circle cx="${cx}" cy="${cy}" r="14" fill="rgba(5,150,105,0.18)" />` : ""}
            <circle cx="${cx}" cy="${cy}" r="${isWin ? 7.5 : 5.5}" fill="${color}" stroke="${dark ? "#0F1623" : "#FFFFFF"}" stroke-width="2" />
            <text x="${labelX.toFixed(1)}" y="${(cyNum + 4).toFixed(1)}" text-anchor="${anchor}" font-size="11" fill="${text}" font-weight="${isWin ? "700" : "500"}" font-family="Inter, sans-serif">${o.vendor.split(" ")[0]} · ${formatUsd(price)}</text>
          </g>
        `;
      })
      .join("");

    svg.innerHTML = `
      ${gridLines}
      ${xTicks}
      <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${h - pad.bottom}" stroke="${axis}" stroke-width="1.2" />
      <line x1="${pad.left}" y1="${h - pad.bottom}" x2="${w - pad.right}" y2="${h - pad.bottom}" stroke="${axis}" stroke-width="1.2" />
      <line x1="${pad.left}" y1="${ceilY}" x2="${w - pad.right}" y2="${ceilY}" stroke="${ceilColor}" stroke-dasharray="6 4" stroke-width="1.6" />
      <text x="${pad.left + 8}" y="${Math.max(14, Number(ceilY) - 6)}" font-size="10.5" fill="${ceilColor}" font-weight="600" font-family="Inter, sans-serif">Sealed sly_data Ceiling (${formatUsd(ceiling)} — never sent)</text>
      ${feasible.length > 1 && frontierPts ? `<polyline fill="none" stroke="#0891B2" stroke-width="2.2" stroke-dasharray="4 3" points="${frontierPts}" />` : ""}
      ${dots}
      <text x="${(pad.left + w - pad.right) / 2}" y="${h - 8}" text-anchor="middle" font-size="11" fill="${muted}" font-family="Inter, sans-serif">Delivery SLA (Days — left is faster)</text>
    `;

    if (tooltip && typeof svg.querySelectorAll === "function") {
      try {
        for (const g of svg.querySelectorAll("g")) {
          const idx = Number(g.getAttribute("data-offer-idx"));
          const offer = arb.evaluated[idx];
          if (!offer) continue;
          g.addEventListener("mouseenter", () => {
            tooltip.hidden = false;
            tooltip.innerHTML = `<strong>${offer.vendor}</strong><br/>Settled: ${offer.settledDisplay} · Ask: ${offer.askDisplay}<br/>SLA: ${offer.deliveryDays}d · ${offer.license}`;
            tooltip.style.left = "16px";
            tooltip.style.top = "12px";
          });
          g.addEventListener("mouseleave", () => { tooltip.hidden = true; });
        }
      } catch {
        // Ignore in minimal Node DOM stubs.
      }
    }
  }

  renderReceiptCard() {
    const card = document.querySelector("#receipt-body");
    const badge = document.querySelector("#receipt-badge");
    const latest = this.tamperedPreview || this.engine.receipts[0];
    if (!card) return;
    if (badge) badge.receipt = latest || null;

    if (!latest) {
      card.innerHTML = `<p class="muted small">No agreement committed yet. Click <strong>Commit &amp; Sign Receipt</strong> (or ask the Copilot) to generate a hash-chained ECDSA P-256 AI Commons Provenance Receipt.</p>`;
      return;
    }

    card.innerHTML = `
      <div class="receipt-kv">
        <div><span>Receipt ID</span><strong class="mono">${latest.receiptId}</strong></div>
        <div><span>Settlement</span><strong>${latest.settlement.vendor} · <span class="mono">${latest.settlement.settledDisplay}</span></strong></div>
        <div><span>Attribution License</span><strong>${latest.sources?.[0]?.license || "N/A"}</strong></div>
        <div><span>SHA-256 Digest</span><strong class="mono">${latest.payloadDigest.slice(0, 28)}…</strong></div>
        <div><span>Previous Chain Hash</span><strong class="mono">${latest.previousHash.slice(0, 28)}…</strong></div>
        <div><span>Algorithm</span><strong class="mono">${latest.algorithm || "ECDSA-P256-SHA256"}</strong></div>
      </div>
    `;
  }

  renderObservability() {
    const spansEl = document.querySelector("#trace-spans");
    const metricsEl = document.querySelector("#trace-metrics");
    const egressEl = document.querySelector("#egress-audit-list");

    if (metricsEl) {
      const modelCalls = this.traceEvents.filter((e) => e.phase === "end" && e.kind === "model_call");
      const remoteCalls = this.traceEvents.filter((e) => e.kind === "remote_fetch" || e.kind === "mcp_call");
      const totalChars = modelCalls.reduce((acc, e) => acc + (e.promptChars || 0) + (e.completionChars || 0), 0);
      metricsEl.innerHTML = `
        <div class="metric-box"><span>Trace Events</span><strong>${this.traceEvents.length}</strong></div>
        <div class="metric-box"><span>LLM Calls</span><strong>${modelCalls.length}</strong></div>
        <div class="metric-box"><span>Peer / MCP Hops</span><strong>${remoteCalls.length}</strong></div>
        <div class="metric-box"><span>Est. Tokens</span><strong>${Math.round(totalChars / 4).toLocaleString()}</strong></div>
      `;
    }

    if (spansEl) {
      if (!this.traceEvents.length) {
        spansEl.innerHTML = `<p class="muted small">Send a message in the Copilot dock to stream live Neuro SAN spans here.</p>`;
      } else {
        spansEl.innerHTML = this.traceEvents.slice(-24).reverse().map((ev) => {
          const cls = ev.status === "error" ? "badge-rose" : ev.phase === "start" ? "badge-amber" : "badge-emerald";
          const label = ev.agent || ev.tool || ev.method || ev.kind;
          const dur = typeof ev.durationMs === "number" ? `${ev.durationMs.toFixed(0)}ms` : ev.phase;
          return `<div class="trace-item"><span class="badge ${cls}">${ev.kind}</span><strong class="mono">${label}</strong><span class="mono muted">${dur}</span></div>`;
        }).join("");
      }
    }

    if (egressEl) {
      if (!this.egressAudits.length) {
        egressEl.innerHTML = `<p class="muted small">No outbound peer calls yet. Every request is scanned for sealed sly_data values before leaving the tab.</p>`;
      } else {
        egressEl.innerHTML = this.egressAudits.slice(0, 8).map((a) => `
          <div class="trace-item">
            <span class="badge ${a.allowed ? "badge-emerald" : "badge-rose"}">${a.allowed ? "0 Leaks" : "Blocked"}</span>
            <span class="mono">${a.origin} (${a.length}/140 chars)</span>
            <span class="mono muted">${a.decision}</span>
          </div>`).join("");
      }
    }
  }

  renderEvalResults(report) {
    const el = document.querySelector("#eval-results");
    if (!el || !report) return;
    el.innerHTML = `
      <div class="small" style="font-weight:700;margin-bottom:4px;">Result: ${report.passed}/${report.total} Passed</div>
      ${report.checks.map((c) => `
        <div class="eval-item">
          <span class="badge ${c.pass ? "badge-emerald" : "badge-rose"}">${c.pass ? "PASS" : "FAIL"}</span>
          <div><strong style="font-size:13px;">${c.label}</strong><div class="muted small">${c.detail}</div></div>
        </div>`).join("")}
    `;
  }

  bindCommandPalette() {
    const dlg = document.querySelector("#cmd-dialog");
    const openBtn = document.querySelector("#cmd-open-btn");
    const input = document.querySelector("#cmd-input");
    const list = document.querySelector("#cmd-list");
    if (!dlg || !list) return;

    const commands = [
      { label: "Configure AI Provider & API Key", kbd: "Modal", run: () => this.providerModal?.open() },
      { label: "Recompute Nash Arbitration Winner", kbd: "Math", run: () => { this.engine.recompute(); this.render(); this.notify("Recomputed Nash winner"); } },
      { label: "Probe Live SkillForge /mcp Server", kbd: "MCP", run: () => void this.probeSkillForgeMcp() },
      { label: "Run 8-Point Spec & Security Audit", kbd: "Eval", run: () => { this.setView("audit"); void this.runFullEvalSuite(); } },
      { label: "Switch to Deal Studio View", kbd: "View", run: () => this.setView("studio") },
      { label: "Switch to AI Workspace View", kbd: "View", run: () => this.setView("workspace") },
      { label: "Switch to Audit & Provenance View", kbd: "View", run: () => this.setView("audit") },
      { label: "Toggle Light / Dark Theme", kbd: "Theme", run: () => this.toggleTheme() },
      { label: "Export HAR-for-Agents Trace JSON", kbd: "Export", run: () => document.querySelector("#btn-export-trace")?.click() },
    ];

    const renderList = (query = "") => {
      const q = query.trim().toLowerCase();
      list.innerHTML = "";
      for (const cmd of commands.filter((c) => !q || c.label.toLowerCase().includes(q))) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cmd-item";
        btn.innerHTML = `<span>${cmd.label}</span><span class="kbd">${cmd.kbd}</span>`;
        btn.addEventListener("click", () => {
          dlg.close?.();
          cmd.run();
        });
        list.appendChild(btn);
      }
    };

    const open = () => {
      renderList("");
      if (input) input.value = "";
      dlg.showModal?.();
      input?.focus();
    };

    openBtn?.addEventListener("click", open);
    input?.addEventListener("input", () => renderList(input.value));
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          open();
        }
      });
    }
  }

  bindDom() {
    if (typeof document === "undefined") return;

    // Default to Editorial Daylight (light) unless visitor explicitly saved a choice.
    let initialTheme = "light";
    try {
      const saved = localStorage.getItem("am-theme");
      if (saved === "dark" || saved === "light") initialTheme = saved;
    } catch {}
    this.applyTheme(initialTheme, false);
    this.setView("studio");

    document.querySelector("#view-studio")?.addEventListener("click", () => this.setView("studio"));
    document.querySelector("#view-workspace")?.addEventListener("click", () => this.setView("workspace"));
    document.querySelector("#view-audit")?.addEventListener("click", () => this.setView("audit"));
    document.querySelector("#mobile-tab-studio")?.addEventListener("click", () => this.setMobilePane("studio"));
    document.querySelector("#mobile-tab-copilot")?.addEventListener("click", () => this.setMobilePane("copilot"));
    document.querySelector("#mobile-tab-audit")?.addEventListener("click", () => this.setMobilePane("audit"));
    document.querySelector("#theme-toggle-btn")?.addEventListener("click", () => this.toggleTheme());

    document.querySelector("#preset-select")?.addEventListener("change", (e) => this.applyPreset(e.target.value));

    const syncMandate = () => {
      this.engine.mandate.trackId = document.querySelector("#desk-track")?.value || "sf-multiagent-pro";
      this.engine.mandate.seats = Math.max(1, Math.min(25, Number(document.querySelector("#desk-seats")?.value || 1)));
      this.engine.mandate.maxDeliveryDays = Math.max(1, Math.min(60, Number(document.querySelector("#desk-sla")?.value || 10)));
      this.engine.mandate.includeSandboxAddon = Boolean(document.querySelector("#desk-sandbox")?.checked);
      this.engine.mandate.requireOpenLicense = Boolean(document.querySelector("#desk-open-license")?.checked);
      this.engine.mandate.weightsBps = {
        price: Number(document.querySelector("#w-price")?.value || 50) * 100,
        sla: Number(document.querySelector("#w-sla")?.value || 30) * 100,
        license: Number(document.querySelector("#w-license")?.value || 20) * 100,
      };
      const usd = Math.max(100, Number(document.querySelector("#vault-ceiling")?.value || 1000));
      this.engine.privateVault.buyerCeilingCents = Math.round(usd * 100);
      this.engine.privateVault.costCenterCode = document.querySelector("#vault-cost-center")?.value?.trim() || "CC-AI-LAB-2026";
      this.engine.version += 1;
      this.engine.recompute();
      this.render();
    };

    for (const id of ["#desk-track", "#desk-seats", "#desk-sla", "#desk-sandbox", "#desk-open-license", "#vault-ceiling", "#vault-cost-center"]) {
      document.querySelector(id)?.addEventListener("change", syncMandate);
    }
    for (const id of ["#w-price", "#w-sla", "#w-license"]) {
      document.querySelector(id)?.addEventListener("input", syncMandate);
    }

    for (const [id, col] of [["#sort-ask", "ask"], ["#sort-settled", "settled"], ["#sort-savings", "savings"], ["#sort-sla", "sla"], ["#sort-utility", "utility"]]) {
      document.querySelector(id)?.addEventListener("click", () => {
        if (this.sortBy === col) this.sortDir = this.sortDir === "asc" ? "desc" : "asc";
        else { this.sortBy = col; this.sortDir = col === "utility" || col === "savings" ? "desc" : "asc"; }
        this.renderComparisonMatrix();
      });
    }

    document.querySelector("#btn-run-arbiter")?.addEventListener("click", () => { syncMandate(); this.notify("Recomputed Nash winner"); });
    document.querySelector("#btn-probe-mcp")?.addEventListener("click", () => void this.probeSkillForgeMcp());
    document.querySelector("#btn-run-evals")?.addEventListener("click", () => void this.runFullEvalSuite());

    document.querySelector("#btn-commit-deal")?.addEventListener("click", async () => {
      const winner = this.engine.lastArbitration?.winner;
      if (!winner) return;
      await this.commitDeal({
        offerId: winner.offerId,
        expectedVersion: this.engine.version,
        expectedTotalCents: winner.settledPriceCents,
      });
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
      if (!base) { this.notify("Commit a deal first to test 1-byte tampering"); return; }
      this.tamperedPreview = structuredClone(base);
      this.tamperedPreview.settlement.settledPriceCents += 100;
      this.renderReceiptCard();
      const statusEl = document.querySelector("#receipt-verify-status");
      const res = await verifyProvenanceReceipt(this.tamperedPreview);
      if (statusEl) {
        statusEl.textContent = `Tamper Detected: ${res.reason}`;
        statusEl.className = "badge badge-rose";
      }
    });

    document.querySelector("#btn-export-receipt")?.addEventListener("click", () => {
      const latest = this.engine.receipts[0];
      if (!latest) { this.notify("Commit a deal first to export a receipt"); return; }
      const blob = new Blob([JSON.stringify(latest, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${latest.receiptId}.provenance.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.querySelector("#btn-export-trace")?.addEventListener("click", () => {
      const payload = this.traceRef ? this.traceRef.export() : { version: 1, events: this.traceEvents };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `arbitermesh-trace-${Date.now()}.har.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    this.bindCommandPalette();

    if (typeof navigator !== "undefined" && typeof navigator.modelContext?.registerTool === "function") {
      try {
        navigator.modelContext.registerTool({
          name: "arbitermesh_get_desk_state",
          description: "Read ArbiterMesh Desk multi-condition arbitration matrix and receipt status.",
          inputSchema: { type: "object", properties: {} },
          execute: async () => this.getPublicState(),
        });
      } catch {}
    }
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
