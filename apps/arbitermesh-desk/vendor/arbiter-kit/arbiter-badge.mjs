import { verifyProvenanceReceipt } from "./provenance-receipt.mjs";

/**
 * Reusable `<arbiter-receipt-badge>` Shadow DOM Web Component.
 * Other Open Agentic Websites can embed this component to display and verify
 * ArbiterMesh ECDSA P-256 provenance receipts without external dependencies.
 */
export function defineArbiterBadge(customElementsRef = globalThis.customElements) {
  if (!customElementsRef || typeof HTMLElement === "undefined") return;
  if (customElementsRef.get("arbiter-receipt-badge")) return;

  class ArbiterReceiptBadge extends HTMLElement {
    constructor() {
      super();
      this._receipt = null;
      this._status = { state: "idle", message: "No receipt loaded" };
      this.attachShadow({ mode: "open" });
    }

    set receipt(value) {
      this._receipt = value;
      void this._verifyAndRender();
    }

    get receipt() {
      return this._receipt;
    }

    connectedCallback() {
      this._render();
    }

    async _verifyAndRender() {
      if (!this._receipt) {
        this._status = { state: "idle", message: "Awaiting receipt" };
        this._render();
        return;
      }
      const res = await verifyProvenanceReceipt(this._receipt);
      this._status = {
        state: res.valid ? "verified" : "tampered",
        message: res.reason,
      };
      this._render();
    }

    _render() {
      const s = this._status.state;
      const bg =
        s === "verified"
          ? "var(--emerald-bg, #ECFDF5)"
          : s === "tampered"
            ? "var(--rose-bg, #FEF2F2)"
            : "var(--bg-inset, #F1F5F9)";
      const border =
        s === "verified"
          ? "var(--emerald-border, #059669)"
          : s === "tampered"
            ? "var(--rose-border, #DC2626)"
            : "var(--border-strong, #CBD5E1)";
      const fg =
        s === "verified"
          ? "var(--emerald, #065F46)"
          : s === "tampered"
            ? "var(--rose, #991B1B)"
            : "var(--text-secondary, #334155)";
      const digest = this._receipt?.payloadDigest ? `${this._receipt.payloadDigest.slice(0, 12)}…` : "—";
      const id = this._receipt?.receiptId || "unassigned";

      this.shadowRoot.innerHTML = "";
      const style = document.createElement("style");
      style.textContent = `
        :host { display: inline-block; font-family: system-ui, -apple-system, sans-serif; }
        .badge {
          display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px;
          border-radius: 8px; border: 1px solid ${border}; background: ${bg}; color: ${fg};
          font-size: 12px; line-height: 1.3;
        }
        .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; opacity: 0.85; }
      `;
      const box = document.createElement("div");
      box.className = "badge";
      const label = document.createElement("strong");
      label.textContent = s === "verified" ? "ECDSA Verified" : s === "tampered" ? "Tamper Detected" : "Arbiter Receipt";
      const meta = document.createElement("span");
      meta.className = "mono";
      meta.textContent = `${id} · ${digest}`;
      box.append(label, meta);
      box.title = this._status.message;
      this.shadowRoot.append(style, box);
    }
  }

  customElementsRef.define("arbiter-receipt-badge", ArbiterReceiptBadge);
}
