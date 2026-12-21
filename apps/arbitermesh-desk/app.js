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
 * Page controller, zero-key interactive workbench, SVG Nash frontier renderer,
 * and TraceBus / 8-point Eval UI for ArbiterMesh Desk (Origin 1).
 */
export class App {
  static page = null;

  constructor() {
    this.engine = new DeskEngine();
    this.traceEvents = [];
    this.egressAudits = [];
    this.traceRef = null;
    this.tamperedPreview = null;
    this.mcpStatusText = "Ready (click Probe Live /mcp or run Eval)";
  }

  /**
   * Read public DOM facts for grounding and bridge answers.
   */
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
    return {
      ok: true,
      version: this.engine.version,
      arbitration: arb,
    };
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
    this.render();
    return res;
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
      if (this.traceEvents.length > 250) {
        this.traceEvents.shift();
      }
      this.renderObservability();
    });
  }

  /**
   * Call SkillForge Academy's live Streamable HTTP /mcp endpoint directly from
   * the zero-key workbench using MCP 2025-06-18 JSON-RPC.
   */
  async probeSkillForgeMcp() {
    const baseOrigin =
      typeof location !== "undefined" && location.hostname === "127.0.0.1"
        ? "http://localhost:8081"
        : SKILLFORGE_PROD_ORIGIN;
    const mcpUrl = `${baseOrigin}/mcp`;
    this.engine.mandate.skillforgeOrigin = baseOrigin;

    try {
      const initRes = await fetch(mcpUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      });
      if (!initRes.ok) throw new Error(`HTTP ${initRes.status}`);
      const sid = initRes.headers.get("Mcp-Session-Id") || "";

      const callRes = await fetch(mcpUrl, {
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
      if (text.trim().startsWith("{")) {
        rpcJson = JSON.parse(text);
      } else {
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
        this.mcpStatusText = `Live MCP verified (${parsed.quote.askDisplay}, digest ${parsed.quoteDigest.slice(0, 10)}…)`;
        this.render();
        return { pass: true, detail: this.mcpStatusText };
      }
      throw new Error(parsed.error || "Unexpected MCP response");
    } catch (err) {
      this.mcpStatusText = `MCP probe offline/blocked (${err.message})`;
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
            detail: `Manifest valid (${m.networks?.[0]?.name}); closed policy with ${m.allowed_peers?.length || 0} peer(s).`,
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
          return { pass: count === 3, detail: `${baseOrigin}/mcp returned ${count} tools.` };
        } catch (err) {
          return { pass: false, detail: `Start dual server or deploy to probe ${baseOrigin}/mcp (${err.message}).` };
        }
      },
    });
    this.renderEvalResults(report);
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
  }

  render() {
    if (typeof document === "undefined") return;

    // Sync controls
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

    const mcpEl = document.querySelector("#mcp-status-line");
    if (mcpEl) mcpEl.textContent = this.mcpStatusText;
    const shieldEl = document.querySelector("#vault-shield-count");
    if (shieldEl) {
      shieldEl.textContent = `sly_data Sealed (${formatUsd(this.engine.privateVault.buyerCeilingCents)} · ${this.engine.privateVault.costCenterCode})`;
    }

    this.renderComparisonMatrix();
    this.renderParetoChart();
    this.renderReceiptCard();
    this.renderObservability();
  }

  renderComparisonMatrix() {
    const tbody = document.querySelector("#comparison-tbody");
    const summaryEl = document.querySelector("#arbiter-summary");
    const arb = this.engine.lastArbitration;
    if (!tbody || !arb) return;

    tbody.innerHTML = "";
    for (const o of arb.evaluated) {
      const isWinner = arb.winner?.offerId === o.offerId;
      const tr = document.createElement("tr");
      if (isWinner) tr.className = "row-winner";
      const statusBadge = isWinner
        ? `<span class="pill pill-read">Nash Winner</span>`
        : o.paretoOptimal
          ? `<span class="pill pill-bridge">Pareto Frontier</span>`
          : o.feasible
            ? `<span class="pill pill-write">Dominated</span>`
            : `<span class="pill pill-danger" title="${o.rejectionReason || ""}">Rejected</span>`;

      tr.innerHTML = `
        <td><strong>${o.vendor}</strong><div class="muted small">${o.title}</div></td>
        <td class="mono">${o.askDisplay}</td>
        <td class="mono"><strong>${o.settledDisplay}</strong></td>
        <td class="mono">${o.feasible ? o.savingsDisplay : "—"}</td>
        <td class="mono">${o.deliveryDays}d</td>
        <td><span class="pill pill-sly">${o.license}</span></td>
        <td class="mono">${o.feasible ? `${(o.compositeUtilityBps / 100).toFixed(1)}%` : "0.0%"}</td>
        <td>${statusBadge}</td>
      `;
      tbody.appendChild(tr);
    }

    if (summaryEl) {
      if (arb.winner) {
        summaryEl.innerHTML = `
          <span>Awarded: <strong>${arb.winner.vendor}</strong> at <strong class="mono">${arb.winner.settledDisplay}</strong> (saved <strong class="mono">${arb.winner.savingsDisplay}</strong> vs ask, SLA ${arb.winner.deliveryDays}d, ${arb.winner.license})</span>
          <span class="mono muted">Desk v${this.engine.version} · ${arb.summary.paretoCount}/${arb.summary.feasibleCount} Pareto-optimal</span>
        `;
      } else {
        summaryEl.innerHTML = `<span class="error-text">No vendor offer satisfies the current SLA, license, and sealed ceiling constraints.</span>`;
      }
    }
  }

  renderParetoChart() {
    const svg = document.querySelector("#pareto-svg");
    const arb = this.engine.lastArbitration;
    if (!svg || !arb) return;

    const w = 520;
    const h = 210;
    const pad = { top: 22, right: 24, bottom: 34, left: 64 };
    const feasible = arb.evaluated.filter((o) => o.feasible && o.settledPriceCents !== null);
    const prices = arb.evaluated.map((o) => o.settledPriceCents ?? o.askCents);
    const ceiling = this.engine.privateVault.buyerCeilingCents;
    const maxPrice = Math.max(ceiling * 1.05, ...prices, 100000);
    const minPrice = Math.min(...prices, ceiling) * 0.85;
    const maxDays = Math.max(this.engine.mandate.maxDeliveryDays + 2, ...arb.evaluated.map((o) => o.deliveryDays), 10);

    const xOf = (days) => pad.left + (days / maxDays) * (w - pad.left - pad.right);
    const yOf = (cents) => h - pad.bottom - ((cents - minPrice) / Math.max(1, maxPrice - minPrice)) * (h - pad.top - pad.bottom);

    const frontierPts = [...arb.paretoFrontier]
      .sort((a, b) => a.deliveryDays - b.deliveryDays)
      .map((o) => `${xOf(o.deliveryDays).toFixed(1)},${yOf(o.settledPriceCents).toFixed(1)}`)
      .join(" ");

    const ceilY = yOf(ceiling).toFixed(1);
    const dots = arb.evaluated
      .map((o) => {
        const price = o.settledPriceCents ?? o.askCents;
        const cx = xOf(o.deliveryDays).toFixed(1);
        const cy = yOf(price).toFixed(1);
        const isWin = arb.winner?.offerId === o.offerId;
        const color = isWin ? "#059669" : o.paretoOptimal ? "#0891B2" : o.feasible ? "#D97706" : "#DC2626";
        const r = isWin ? 7 : 5;
        return `
          <g>
            ${isWin ? `<circle cx="${cx}" cy="${cy}" r="12" fill="rgba(5,150,105,0.16)" />` : ""}
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" stroke="#fff" stroke-width="1.5" />
            <text x="${Number(cx) + 9}" y="${Number(cy) + 4}" font-size="10.5" fill="#0F172A" font-weight="${isWin ? "700" : "500"}">${o.vendor.split(" ")[0]} (${formatUsd(price)})</text>
          </g>
        `;
      })
      .join("");

    svg.innerHTML = `
      <rect x="0" y="0" width="${w}" height="${h}" rx="8" fill="#FFFFFF" />
      <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${h - pad.bottom}" stroke="#CBD5E1" />
      <line x1="${pad.left}" y1="${h - pad.bottom}" x2="${w - pad.right}" y2="${h - pad.bottom}" stroke="#CBD5E1" />
      <line x1="${pad.left}" y1="${ceilY}" x2="${w - pad.right}" y2="${ceilY}" stroke="#7C3AED" stroke-dasharray="5 4" stroke-width="1.5" />
      <text x="${pad.left + 6}" y="${Number(ceilY) - 5}" font-size="10" fill="#7C3AED" font-weight="600">Sealed sly_data Ceiling (${formatUsd(ceiling)} local-only)</text>
      ${feasible.length > 1 && frontierPts ? `<polyline fill="none" stroke="#0891B2" stroke-width="2" stroke-dasharray="3 3" points="${frontierPts}" />` : ""}
      ${dots}
      <text x="${w / 2}" y="${h - 8}" text-anchor="middle" font-size="11" fill="#475569">Delivery SLA (Days — lower is faster)</text>
      <text x="16" y="${h / 2}" text-anchor="middle" font-size="11" fill="#475569" transform="rotate(-90 16 ${h / 2})">Settled Price (USD)</text>
    `;
  }

  renderReceiptCard() {
    const card = document.querySelector("#receipt-body");
    const badge = document.querySelector("#receipt-badge");
    const verifyStatus = document.querySelector("#receipt-verify-status");
    const latest = this.tamperedPreview || this.engine.receipts[0];
    if (!card) return;

    if (badge) badge.receipt = latest || null;

    if (!latest) {
      card.innerHTML = `<p class="muted">No agreement committed yet. Click <strong>Commit Verified Deal</strong> (or ask the assistant) to generate an ECDSA P-256 + SHA-256 AI Commons Provenance Receipt.</p>`;
      if (verifyStatus) verifyStatus.textContent = "";
      return;
    }

    card.innerHTML = `
      <div class="receipt-grid">
        <div><span>Receipt ID</span><strong class="mono">${latest.receiptId}</strong></div>
        <div><span>Settlement</span><strong class="mono">${latest.settlement.vendor} · ${latest.settlement.settledDisplay}</strong></div>
        <div><span>Attribution</span><strong>${latest.sources?.[0]?.license || "N/A"}</strong></div>
        <div><span>SHA-256 Digest</span><code class="mono">${latest.payloadDigest.slice(0, 28)}…</code></div>
        <div><span>Parent Hash</span><code class="mono">${latest.previousHash.slice(0, 28)}…</code></div>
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
      const estTokens = Math.round(totalChars / 4);
      metricsEl.innerHTML = `
        <div class="metric-tile"><span>Trace Events</span><strong class="mono">${this.traceEvents.length}</strong></div>
        <div class="metric-tile"><span>LLM Calls</span><strong class="mono">${modelCalls.length}</strong></div>
        <div class="metric-tile"><span>Peer / MCP Hops</span><strong class="mono">${remoteCalls.length}</strong></div>
        <div class="metric-tile"><span>Est. Tokens</span><strong class="mono">${estTokens.toLocaleString()}</strong></div>
      `;
    }

    if (spansEl) {
      if (!this.traceEvents.length) {
        spansEl.innerHTML = `<p class="muted">Run a chat turn in the Assistant tab to stream live Neuro SAN spans (` +
          "`run -> agent -> model_call -> tool -> mcp_call`" +
          `).</p>`;
      } else {
        const recent = this.traceEvents.slice(-24).reverse();
        spansEl.innerHTML = recent
          .map((ev) => {
            const cls = ev.status === "error" ? "pill-danger" : ev.phase === "start" ? "pill-write" : "pill-read";
            const label = ev.agent || ev.tool || ev.method || ev.kind;
            const dur = typeof ev.durationMs === "number" ? `${ev.durationMs.toFixed(0)}ms` : ev.phase;
            return `<div class="span-row"><span class="pill ${cls}">${ev.kind}</span><strong class="mono">${label}</strong><span class="mono muted">${dur}</span></div>`;
          })
          .join("");
      }
    }

    if (egressEl) {
      if (!this.egressAudits.length) {
        egressEl.innerHTML = `<p class="muted">No cross-origin outbound requests recorded yet. Every consent-gated payload is audited for sealed sly_data leaks before leaving the tab.</p>`;
      } else {
        egressEl.innerHTML = this.egressAudits
          .slice(0, 8)
          .map(
            (a) => `
          <div class="span-row">
            <span class="pill ${a.allowed ? "pill-read" : "pill-danger"}">${a.allowed ? "0 Leaks" : "Blocked"}</span>
            <span class="mono">${a.origin} (${a.length}/140 chars)</span>
            <span class="mono muted">${a.decision}</span>
          </div>`
          )
          .join("");
      }
    }
  }

  renderEvalResults(report) {
    const el = document.querySelector("#eval-results");
    if (!el || !report) return;
    el.innerHTML = `
      <div class="eval-header"><strong>Audit Score: ${report.passed}/${report.total} Passed</strong></div>
      ${report.checks
        .map(
          (c) => `
        <div class="eval-row">
          <span class="pill ${c.pass ? "pill-read" : "pill-danger"}">${c.pass ? "PASS" : "FAIL"}</span>
          <div><strong>${c.label}</strong><div class="muted small">${c.detail}</div></div>
        </div>`
        )
        .join("")}
    `;
  }

  bindDom() {
    if (typeof document === "undefined") return;

    const tabs = [
      { btn: document.querySelector("#tab-btn-assistant"), panel: document.querySelector("#tab-panel-assistant") },
      { btn: document.querySelector("#tab-btn-trace"), panel: document.querySelector("#tab-panel-trace") },
      { btn: document.querySelector("#tab-btn-evals"), panel: document.querySelector("#tab-panel-evals") },
    ];
    for (const item of tabs) {
      item.btn?.addEventListener("click", () => {
        for (const t of tabs) {
          t.btn?.classList.toggle("active", t === item);
          if (t.panel) t.panel.hidden = t !== item;
        }
      });
    }

    document.querySelector("#preset-select")?.addEventListener("change", (e) => this.applyPreset(e.target.value));

    const syncMandate = () => {
      this.engine.mandate.trackId = document.querySelector("#desk-track")?.value || "sf-multiagent-pro";
      this.engine.mandate.seats = Math.max(1, Math.min(25, Number(document.querySelector("#desk-seats")?.value || 1)));
      this.engine.mandate.maxDeliveryDays = Math.max(1, Math.min(60, Number(document.querySelector("#desk-sla")?.value || 10)));
      this.engine.mandate.includeSandboxAddon = Boolean(document.querySelector("#desk-sandbox")?.checked);
      this.engine.mandate.requireOpenLicense = Boolean(document.querySelector("#desk-open-license")?.checked);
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

    document.querySelector("#btn-run-arbiter")?.addEventListener("click", syncMandate);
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
      statusEl.className = res.valid ? "pill pill-read" : "pill pill-danger";
    });

    document.querySelector("#btn-tamper-receipt")?.addEventListener("click", async () => {
      const base = this.engine.receipts[0];
      if (!base) return;
      this.tamperedPreview = structuredClone(base);
      this.tamperedPreview.settlement.settledPriceCents += 100;
      this.renderReceiptCard();
      const statusEl = document.querySelector("#receipt-verify-status");
      const res = await verifyProvenanceReceipt(this.tamperedPreview);
      if (statusEl) {
        statusEl.textContent = `1-Byte Tamper Test: ${res.reason}`;
        statusEl.className = "pill pill-danger";
      }
    });

    document.querySelector("#btn-export-receipt")?.addEventListener("click", () => {
      const latest = this.engine.receipts[0];
      if (!latest) return;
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

    // Progressive WebMCP feature detection (no-op on browsers without navigator.modelContext).
    if (typeof navigator !== "undefined" && typeof navigator.modelContext?.registerTool === "function") {
      try {
        navigator.modelContext.registerTool({
          name: "arbitermesh_get_desk_state",
          description: "Read ArbiterMesh Desk multi-condition arbitration matrix and receipt status.",
          inputSchema: { type: "object", properties: {} },
          execute: async () => this.getPublicState(),
        });
      } catch {
        // Ignore experimental browser WebMCP variations.
      }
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
