/**
 * AG-UI v1.0 Visual Harness Renderer & VS Code Copilot-Style Model Picker.
 *
 * Projects live AG-UI events (streaming markdown, reasoning accordions, inline
 * tool-call cards, HITL approval cards, A2UI mini-cards) into a clean DOM container
 * without duplicating business logic or touching `runtime/`.
 */

import { AG_UI_EVENTS } from "./ag-ui-adapter.mjs";
import { escapeHtml, renderStreamingMarkdown, splitReasoningContent } from "./markdown-stream.mjs";
import { getActiveSelection, listReadyOptions } from "./provider-vault.mjs";

export class AgUiThreadView {
  constructor({ container, eventBus, onOrbState, onWelcomeToggle }) {
    this.container = container;
    this.eventBus = eventBus;
    this.onOrbState = onOrbState || (() => {});
    this.onWelcomeToggle = onWelcomeToggle || (() => {});
    this.messages = new Map();
    this.tools = new Map();
    this.rafPending = false;
    this._dirtyEls = new Set();

    if (eventBus?.addEventListener) {
      eventBus.addEventListener("agui", (e) => this.handleEvent(e.detail));
    }
    if (container?.addEventListener) {
      container.addEventListener("click", (e) => {
        const copyBtn = e.target?.closest?.(".md-copy-btn");
        if (copyBtn) {
          const code = copyBtn.getAttribute("data-copy-code") || "";
          navigator.clipboard?.writeText?.(code).catch(() => {});
          copyBtn.textContent = "Copied";
          setTimeout(() => { copyBtn.textContent = "Copy"; }, 1400);
        }
      });
    }
  }

  clear() {
    this.messages.clear();
    this.tools.clear();
    if (this.container) this.container.innerHTML = "";
    this.onWelcomeToggle(true);
    this.onOrbState("idle");
  }

  appendUserMessage(text) {
    if (!this.container || !text) return;
    this.onWelcomeToggle(false);
    const el = document.createElement("div");
    el.className = "agui-msg agui-user";
    el.innerHTML = `<div class="agui-bubble agui-bubble-user">${escapeHtml(text)}</div>`;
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

  appendHitlGate({ title, subtitle, rows = [], confirmLabel = "Approve", declineLabel = "Decline" }) {
    if (!this.container) return Promise.resolve(false);
    this.onWelcomeToggle(false);
    this.onOrbState("approval");
    return new Promise((resolve) => {
      const card = document.createElement("div");
      card.className = "agui-hitl-card";
      card.setAttribute("role", "alertdialog");
      card.innerHTML = `
        <div class="agui-hitl-head"><span class="agui-dot amber"></span><strong>${escapeHtml(title)}</strong></div>
        ${subtitle ? `<p class="agui-hitl-sub">${escapeHtml(subtitle)}</p>` : ""}
        <dl class="agui-hitl-grid">
          ${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join("")}
        </dl>
        <div class="agui-hitl-actions">
          <button type="button" class="agui-btn agui-btn-ghost" data-hitl="no">${escapeHtml(declineLabel)}</button>
          <button type="button" class="agui-btn agui-btn-approve" data-hitl="yes">${escapeHtml(confirmLabel)}</button>
        </div>
      `;
      const done = (ok) => {
        card.querySelectorAll("button").forEach((b) => { b.disabled = true; });
        const actions = card.querySelector(".agui-hitl-actions");
        if (actions) actions.innerHTML = `<span class="agui-hitl-verdict ${ok ? "ok" : "no"}">${ok ? "Approved" : "Declined"}</span>`;
        this.onOrbState(ok ? "tool" : "idle");
        resolve(ok);
      };
      card.querySelector('[data-hitl="yes"]')?.addEventListener("click", () => done(true));
      card.querySelector('[data-hitl="no"]')?.addEventListener("click", () => done(false));
      this.container.appendChild(card);
      this._scrollBottom();
    });
  }

  upsertAssistantText(messageId, rawText, { streaming = false, model = "" } = {}) {
    if (!this.container) return;
    this.onWelcomeToggle(false);
    let entry = this.messages.get(messageId);
    if (!entry) {
      const wrap = document.createElement("div");
      wrap.className = "agui-msg agui-assistant";
      wrap.innerHTML = `
        <div class="agui-meta">
          <span class="agui-agent-dot"></span>
          <span class="agui-agent-name">${escapeHtml(model || "ArbiterMesh Agent")}</span>
          <span class="agui-stream-tag" hidden>Streaming…</span>
        </div>
        <details class="agui-reasoning" hidden>
          <summary><span class="agui-r-label">Thinking…</span></summary>
          <div class="agui-reasoning-body"></div>
        </details>
        <div class="agui-bubble agui-bubble-assistant md-body"></div>
      `;
      this.container.appendChild(wrap);
      entry = {
        wrap,
        raw: "",
        startedAt: Date.now(),
        streaming,
        reasoningEl: wrap.querySelector(".agui-reasoning"),
        reasoningLabel: wrap.querySelector(".agui-r-label"),
        reasoningBody: wrap.querySelector(".agui-reasoning-body"),
        bodyEl: wrap.querySelector(".agui-bubble-assistant"),
        streamTag: wrap.querySelector(".agui-stream-tag"),
      };
      this.messages.set(messageId, entry);
    }
    entry.raw = rawText;
    entry.streaming = streaming;
    this._scheduleRender(entry);
  }

  _scheduleRender(entry) {
    this._dirtyEls.add(entry);
    if (this.rafPending) return;
    this.rafPending = true;
    const flush = () => {
      this.rafPending = false;
      for (const item of this._dirtyEls) {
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
          const rendered = renderStreamingMarkdown(answer || (item.streaming && !reasoning ? "…" : ""), { streaming: item.streaming });
          item.bodyEl.innerHTML = rendered;
        }
        if (item.streamTag) item.streamTag.hidden = !item.streaming;
      }
      this._dirtyEls.clear();
      this._scrollBottom();
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(flush);
    else flush();
  }

  handleEvent(ev) {
    if (!ev || !this.container) return;
    if (ev.type === AG_UI_EVENTS.RUN_STARTED) {
      this.onOrbState("thinking");
    } else if (ev.type === AG_UI_EVENTS.RUN_FINISHED) {
      this.onOrbState("done");
      setTimeout(() => this.onOrbState("idle"), 1600);
    } else if (ev.type === AG_UI_EVENTS.RUN_ERROR || ev.type === AG_UI_EVENTS.SUBAGENT_ERROR) {
      this.onOrbState("error");
      this.appendAssistantCard({
        title: "Agent Error",
        tone: "error",
        html: `<p class="agui-err-text">${escapeHtml(ev.message || "Execution failed.")}</p>`,
      });
    } else if (ev.type === AG_UI_EVENTS.TOOL_CALL_START) {
      this.onWelcomeToggle(false);
      this.onOrbState("tool");
      const card = document.createElement("details");
      card.className = "agui-tool-card running";
      card.innerHTML = `
        <summary>
          <span class="agui-tool-spin" aria-hidden="true"></span>
          <span class="agui-tool-name">${escapeHtml(ev.toolCallName || "tool")}</span>
          <span class="agui-tool-status">Running…</span>
        </summary>
        <div class="agui-tool-body">
          <div class="agui-tool-sec"><span>Arguments</span><pre class="agui-tool-args">{}</pre></div>
          <div class="agui-tool-sec"><span>Result</span><pre class="agui-tool-res">Waiting…</pre></div>
        </div>
      `;
      this.container.appendChild(card);
      this.tools.set(ev.toolCallId, { card, args: "" });
      this._scrollBottom();
    } else if (ev.type === AG_UI_EVENTS.TOOL_CALL_ARGS) {
      const t = this.tools.get(ev.toolCallId);
      if (t) {
        t.args += ev.delta || "";
        const el = t.card.querySelector(".agui-tool-args");
        if (el) el.textContent = t.args;
      }
    } else if (ev.type === AG_UI_EVENTS.TOOL_CALL_RESULT) {
      const t = this.tools.get(ev.toolCallId);
      if (t) {
        const isErr = ev.status === "error";
        t.card.className = `agui-tool-card ${isErr ? "error" : "done"}`;
        const st = t.card.querySelector(".agui-tool-status");
        const ms = ev.metadata?.durationMs ? `${ev.metadata.durationMs}ms` : "";
        if (st) st.textContent = isErr ? `Failed ${ms}` : `Done ${ms}`.trim();
        const resEl = t.card.querySelector(".agui-tool-res");
        if (resEl) resEl.textContent = String(ev.content || "ok");
      }
      this.onOrbState("thinking");
    } else if (ev.type === AG_UI_EVENTS.TEXT_MESSAGE_START) {
      this.upsertAssistantText(ev.messageId, "", { streaming: true, model: ev.metadata?.model || "" });
    } else if (ev.type === AG_UI_EVENTS.TEXT_MESSAGE_CONTENT) {
      const prev = this.messages.get(ev.messageId)?.raw || "";
      this.upsertAssistantText(ev.messageId, prev + (ev.delta || ""), { streaming: true });
    } else if (ev.type === AG_UI_EVENTS.REASONING_MESSAGE_CONTENT) {
      const prev = this.messages.get(ev.messageId)?.raw || "";
      this.upsertAssistantText(ev.messageId, prev + (ev.delta || ""), { streaming: true });
    } else if (ev.type === AG_UI_EVENTS.TEXT_MESSAGE_END) {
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
 * Render the VS Code Copilot-style upward model/provider popover listing ALL
 * dynamically fetched models across ALL configured keys in the vault.
 */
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
    items.push(`<div class="mp-empty">No API keys verified yet. Add Google Gemini, Otari, OpenRouter, or Azure keys to list live models.</div>`);
  } else {
    for (const g of groups) {
      items.push(`<div class="mp-group-label">${escapeHtml(g.label)} <span class="mp-count">${g.models.length}</span></div>`);
      for (const m of g.models.slice(0, 24)) {
        const isSelected = vault.mode !== "auto" && active?.providerId === g.providerId && active?.modelId === m.id;
        items.push(
          `<button type="button" class="mp-item${isSelected ? " active" : ""}" data-mp-provider="${escapeHtml(g.providerId)}" data-mp-model="${escapeHtml(m.id)}">
            <span class="mp-model-name">${escapeHtml(m.label)}</span>
            ${isSelected ? '<span class="mp-check">✓</span>' : ""}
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
      if (btn.getAttribute("data-mp-manage")) {
        onManageKeys?.();
      } else if (btn.getAttribute("data-mp-mode") === "auto") {
        onSelect?.({ mode: "auto" });
      } else {
        onSelect?.({
          mode: "manual",
          providerId: btn.getAttribute("data-mp-provider"),
          modelId: btn.getAttribute("data-mp-model"),
        });
      }
    });
  });
}
