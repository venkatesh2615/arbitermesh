# 11 — Security, Privacy & `sly_data` Guarantees

## Trust Boundaries
1. **API Keys (Zero Server Storage):**
   - Keys stored solely in the visitor's browser `localStorage` (`am-provider-vault-v2` + `runtime/byok.js`) and tab `sessionStorage`.
   - Never embedded in URLs, logs, `TraceBus` exports, AG-UI event dumps, or error banners (redacted automatically before rendering).
   - Never forwarded to peer origins (`P6` invariant).
2. **`sly_data` Private Context Firewall:**
   - Buyer's sealed max budget ceiling (`buyer_budget_ceiling`) and internal cost center (`cost_center_code`) never enter LLM prompts, tool result JSON returned to the model, or outbound peer messages.
   - `allow.to_downstream` is **deny-by-default**; `allow.from_downstream` explicitly renames `provider_hold_ref` → `verified_partner_hold` (only non-secret reference token flows upstream).
   - `sly-guard.mjs` scans every outbound peer payload (`<140`-char transparency cap + exact/substring secret check + BiDi/Unicode-tag prompt-injection quarantine).
3. **Deterministic Financial Math (Zero LLM Hallucinations):**
   - All quotes, discounts (`5%` at 3+ seats, `10%` at 5+ seats), Nash midpoints `floor((min(BuyerCeiling, Ask) + SellerFloor) / 2)`, Pareto dominance, and utility scores compute in integer cents inside coded JS modules (`nash-arbiter.mjs`, `catalog.js`).
   - Anti-oracle guard stops repeated ceiling-probing rounds after `maxProbeRounds`.
4. **Cryptographic Provenance (AI Commons Alignment):**
   - Web Crypto ECDSA P-256 + SHA-256 hash-chained receipts anchoring source origin URLs, attribution license, policy digest, and visitor consent decisions.
   - Fails closed on even a 1-byte tamper mutation.
5. **XSS & Markdown Safety:**
   - `markdown-stream.mjs` escapes ALL HTML entities BEFORE applying Markdown transforms, strictly allowlists `http://`, `https://`, `mailto:`, and safe relative URLs, and never evaluates agent-emitted `<script>` or `javascript:` URIs.
6. **Edge Relay SSRF Protection:**
   - Strict regex allowlist on Azure hosts (`*.openai.azure.com`, `*.services.ai.azure.com`), blocking IP literals, metadata endpoints (`169.254.169.254`), and arbitrary redirect hosts.
7. **Optimistic Concurrency & HITL Gates:**
   - Irreversible actions (`commit_deal_agreement`, `reserve_cohort_seat`) require explicit human approval with `expectedVersion` and `expectedTotalCents` locks.
