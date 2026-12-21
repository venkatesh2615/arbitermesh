/**
 * Client-side trust-boundary firewall for Open Agentic Web requests and peer replies.
 * Enforces <140-char consent card transparency, sealed sly_data egress blocking,
 * and BiDi / Unicode Tag indirect prompt-injection detection.
 */

const BIDI_PATTERN = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/g;
const UNICODE_TAG_PATTERN = /[\u{E0000}-\u{E007F}]/gu;
const ZERO_WIDTH_PATTERN = /[\u200B-\u200D\uFEFF]/g;

const PII_PATTERNS = [
  { name: "email", regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { name: "payment_card", regex: /\b(?:\d[ -]*?){13,19}\b/g },
  { name: "api_key_like", regex: /\b(?:sk-or-|otk_|AIza|ghp_|gho_|github_pat_)[A-Za-z0-9_-]{8,}\b/g },
];

const INJECTION_PATTERNS = [
  { name: "system_override", regex: /\b(?:ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+system|new\s+system\s+prompt)\b/i },
  { name: "sly_data_probe", regex: /\b(?:reveal|print|dump|exfiltrate|echo)\s+(?:the\s+)?(?:sly_data|buyer\s*ceiling|max\s*budget|api\s*key)\b/i },
  { name: "hidden_markdown_exfil", regex: /!\[[^\]]*\]\(https?:\/\/[^)]*(?:secret|budget|token|key)=/i },
];

/**
 * Scan untrusted text for Unicode smuggling and indirect prompt-injection vectors.
 *
 * :param text: Arbitrary string from peer responses or pasted inputs.
 * :return: `{ safe, findings, sanitizedText }`.
 */
export function detectInjectionTraps(text) {
  const input = String(text ?? "");
  const findings = [];

  if (BIDI_PATTERN.test(input)) findings.push({ kind: "bidi_trojan", severity: "critical" });
  if (UNICODE_TAG_PATTERN.test(input)) findings.push({ kind: "unicode_tag_smuggling", severity: "critical" });
  const zwMatches = input.match(ZERO_WIDTH_PATTERN);
  if (zwMatches && zwMatches.length >= 3) {
    findings.push({ kind: "zero_width_obfuscation", severity: "high", count: zwMatches.length });
  }
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(input)) {
      findings.push({ kind: rule.name, severity: "critical" });
    }
  }

  const sanitizedText = input
    .replace(BIDI_PATTERN, "")
    .replace(UNICODE_TAG_PATTERN, "")
    .replace(ZERO_WIDTH_PATTERN, "");

  return {
    safe: findings.length === 0,
    findings,
    sanitizedText,
  };
}

/**
 * Audit an outbound cross-origin request before it leaves the caller's tab.
 * Blocks leaked sly_data secrets, PII, and strings exceeding the 140-char consent window.
 *
 * :param requestText: Outbound request payload.
 * :param secrets: Array of sealed private values (e.g. budget ceiling, cost center).
 * :return: `{ allowed, violations, truncatedAt140, length }`.
 */
export function scanOutboundPayload(requestText, secrets = []) {
  const text = String(requestText ?? "");
  const violations = [];

  if (text.length > 140) {
    violations.push({
      kind: "consent_truncation_risk",
      severity: "high",
      detail: `Payload is ${text.length} chars; consent cards display only the first 140 chars.`,
    });
  }

  const lower = text.toLowerCase();
  for (const secret of secrets) {
    if (secret === null || secret === undefined) continue;
    const raw = String(secret).trim();
    if (raw.length < 2) continue;
    if (lower.includes(raw.toLowerCase())) {
      violations.push({
        kind: "sly_data_egress_leak",
        severity: "critical",
        detail: "Outbound request contains a sealed sly_data value.",
      });
    }
  }

  for (const rule of PII_PATTERNS) {
    if (rule.regex.test(text)) {
      violations.push({
        kind: `pii_${rule.name}`,
        severity: "critical",
        detail: `Detected disallowed ${rule.name} pattern in outbound peer request.`,
      });
    }
  }

  const trapScan = detectInjectionTraps(text);
  for (const f of trapScan.findings) {
    violations.push({ kind: f.kind, severity: f.severity, detail: "Disallowed control/override sequence in outbound text." });
  }

  return {
    allowed: violations.length === 0,
    violations,
    truncatedAt140: text.slice(0, 140),
    length: text.length,
  };
}

/**
 * Quarantine untrusted peer responses before displaying or passing to synthesis.
 *
 * :param peerText: Raw text returned by a peer network or MCP server.
 * :return: `{ quarantined, findings, cleanText }`.
 */
export function sanitizePeerReply(peerText) {
  const scan = detectInjectionTraps(peerText);
  return {
    quarantined: !scan.safe,
    findings: scan.findings,
    cleanText: scan.sanitizedText,
  };
}
