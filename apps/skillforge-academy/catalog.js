/**
 * Shared catalog, dynamic cohort calendar, and deterministic pricing rules
 * for SkillForge Academy (Origin 2). Imported identically by the page UI,
 * site-actions, action bridge, and Cloudflare Pages /mcp function.
 */

export const ACADEMY_ORIGIN_PROD = "https://skillforge-academy.pages.dev";

export const TRACKS = Object.freeze([
  {
    id: "sf-multiagent-pro",
    vendor: "SkillForge Academy",
    title: "Neuro SAN & Multi-Agent Systems Bootcamp",
    category: "Cohort + Cloud Sandbox",
    group: "Multi-Agent",
    excerpt: "Design flat front-man hierarchies, HOCON agent graphs, sly_data isolation boundaries, and deterministic coded tools.",
    image: "./assets/courses/01-multiagent-systems.jpg",
    askCents: 180000,
    floorCents: 126000,
    deliveryDays: 5,
    seatsAvailable: 14,
    license: "Apache-2.0",
    attributionRequired: true,
    attributionText: "SkillForge Academy Curriculum (Apache-2.0)",
    prerequisites: ["Python or JavaScript intermediate", "LLM API fundamentals"],
    syllabusHighlights: [
      "Flat front-man & specialist HOCON architectures",
      "sly_data boundary isolation & coded-tool contracts",
      "Live TraceBus observability and deterministic eval harnesses",
    ],
  },
  {
    id: "sf-mcp-protocol-lab",
    vendor: "SkillForge Academy",
    title: "Streamable HTTP MCP & WebMCP Production Lab",
    category: "Hands-On Lab + Sandbox",
    group: "Protocols & MCP",
    excerpt: "Ship CORS-hardened MCP 2025-06-18 servers, SSE progress streams, and progressive WebMCP browser tool bindings.",
    image: "./assets/courses/02-mcp-protocol-lab.jpg",
    askCents: 145000,
    floorCents: 98000,
    deliveryDays: 3,
    seatsAvailable: 22,
    license: "CC-BY-4.0",
    attributionRequired: true,
    attributionText: "SkillForge Open Protocol Labs (CC-BY-4.0)",
    prerequisites: ["REST / JSON-RPC basics"],
    syllabusHighlights: [
      "MCP 2025-06-18 Streamable HTTP & SSE progress streams",
      "CORS boundary hardening & origin-scoped capability tokens",
      "Browser WebMCP progressive enhancement patterns",
    ],
  },
  {
    id: "sf-trust-provenance-kit",
    vendor: "SkillForge Academy",
    title: "AI Commons Provenance & Cryptographic Receipts",
    category: "Workshop + Reference Kit",
    group: "Trust & Security",
    excerpt: "Anchor every agent answer and source origin with ECDSA P-256 signatures, SHA-256 hash chains, and tamper detection.",
    image: "./assets/courses/03-trust-provenance.jpg",
    askCents: 115000,
    floorCents: 79000,
    deliveryDays: 2,
    seatsAvailable: 30,
    license: "MIT",
    attributionRequired: true,
    attributionText: "SkillForge Trust Engineering Group (MIT)",
    prerequisites: ["Web Crypto basics"],
    syllabusHighlights: [
      "ECDSA P-256 & SHA-256 hash-chained audit ledgers",
      "BiDi & Unicode-tag indirect prompt-injection defense",
      "Human-in-the-loop delegated mandate confirmation flows",
    ],
  },
  {
    id: "sf-gemini-agent-studio",
    vendor: "SkillForge Academy",
    title: "Google Gemini Multimodal Tool & Agent Studio",
    category: "Studio Track + Lab",
    group: "Multi-Agent",
    excerpt: "Build fast browser-direct tool-calling agents on Gemini AI Studio keys with dynamic model discovery and streaming.",
    image: "./assets/courses/04-gemini-agent-studio.jpg",
    askCents: 135000,
    floorCents: 94000,
    deliveryDays: 3,
    seatsAvailable: 18,
    license: "Apache-2.0",
    attributionRequired: true,
    attributionText: "SkillForge Multimodal Studio (Apache-2.0)",
    prerequisites: ["JavaScript ES modules", "Google AI Studio API key"],
    syllabusHighlights: [
      "Dynamic v1beta/openai/models capability discovery",
      "Structured JSON tool-calling & reasoning tag streaming",
      "Multi-provider fallback routing with latency budgets",
    ],
  },
  {
    id: "sf-agui-design-systems",
    vendor: "SkillForge Academy",
    title: "AG-UI, A2UI & Generative Interface Engineering",
    category: "Cohort + UI Kit",
    group: "UI & AG-UI",
    excerpt: "Replace plain text boxes with 31-event AG-UI streams, auto-closing Markdown bubbles, reasoning accordions, and HITL gates.",
    image: "./assets/courses/05-agui-design-systems.jpg",
    askCents: 155000,
    floorCents: 108000,
    deliveryDays: 4,
    seatsAvailable: 16,
    license: "MIT",
    attributionRequired: true,
    attributionText: "SkillForge Interface Lab (MIT)",
    prerequisites: ["HTML/CSS/JS fundamentals"],
    syllabusHighlights: [
      "Optimistic auto-closing streaming Markdown renderers",
      "RFC 6902 JSON Patch shared-state canvas synchronization",
      "Accessible WCAG 2.2 AA tool cards and approval dialogs",
    ],
  },
  {
    id: "sf-ai-evals-observability",
    vendor: "SkillForge Academy",
    title: "Agent Observability, TraceBus & Eval Harnesses",
    category: "Hands-On Lab",
    group: "Trust & Security",
    excerpt: "Instrument every model hop, peer call, and latency spike with HAR-for-Agents traces and zero-key regression evals.",
    image: "./assets/courses/06-ai-evals-observability.jpg",
    askCents: 125000,
    floorCents: 86000,
    deliveryDays: 2,
    seatsAvailable: 25,
    license: "Apache-2.0",
    attributionRequired: true,
    attributionText: "SkillForge Reliability Guild (Apache-2.0)",
    prerequisites: ["Async JS or Python"],
    syllabusHighlights: [
      "End-to-end TraceBus & AG-UI event timeline correlation",
      "Token budget accounting and cold-start latency telemetry",
      "CI-ready deterministic agent eval suites",
    ],
  },
  {
    id: "sf-enterprise-security",
    vendor: "SkillForge Academy",
    title: "Prompt-Injection Defense & Zero-Leak sly_data",
    category: "Security Intensive",
    group: "Trust & Security",
    excerpt: "Harden cross-origin agent bridges against indirect prompt injection, BiDi smuggling, SSRF, and secret exfiltration.",
    image: "./assets/courses/07-enterprise-security.jpg",
    askCents: 160000,
    floorCents: 112000,
    deliveryDays: 4,
    seatsAvailable: 12,
    license: "CC-BY-4.0",
    attributionRequired: true,
    attributionText: "SkillForge Security Engineering (CC-BY-4.0)",
    prerequisites: ["Web security basics"],
    syllabusHighlights: [
      "Outbound egress scanners and <140-char consent windows",
      "Unicode tag / BiDi control stripping for untrusted peer text",
      "Origin-scoped capability allowlists and SSRF relay guards",
    ],
  },
  {
    id: "sf-agentic-commerce",
    vendor: "SkillForge Academy",
    title: "Deterministic Arbitration & Agentic Deal Markets",
    category: "Executive Cohort",
    group: "Protocols & MCP",
    excerpt: "Implement multi-condition Nash bargaining, Pareto frontier ranking, anti-oracle guards, and optimistic settlement locks.",
    image: "./assets/courses/08-agentic-commerce.jpg",
    askCents: 170000,
    floorCents: 119000,
    deliveryDays: 5,
    seatsAvailable: 15,
    license: "MIT",
    attributionRequired: true,
    attributionText: "SkillForge Commerce Research (MIT)",
    prerequisites: ["Discrete math basics", "Web APIs"],
    syllabusHighlights: [
      "Integer-cent Nash midpoint arbitration in coded tools",
      "Weighted multi-condition utility & Pareto dominance math",
      "Sealed budget ceiling protection against probe attacks",
    ],
  },
]);

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Format a Date into both ISO YYYY-MM-DD and readable weekday string.
 *
 * :param date: Target Date instance.
 * :return: `{ iso, label }`.
 */
export function formatDatePair(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return {
    iso: `${y}-${m}-${d}`,
    label: `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}, ${y}`,
  };
}

/**
 * Build live cohort window dates relative to today's clock.
 *
 * :param now: Optional Date override for deterministic testing.
 * :return: `{ today, cohorts }`.
 */
export function getLiveCalendar(now = new Date()) {
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const today = formatDatePair(base);
  const cohorts = [3, 7, 14, 21].map((offsetDays) => {
    const dt = new Date(base);
    dt.setDate(dt.getDate() + offsetDays);
    return { offsetDays, ...formatDatePair(dt) };
  });
  return { today, cohorts };
}

export function formatUsd(cents) {
  const safe = Math.trunc(Number(cents) || 0);
  const dollars = Math.floor(safe / 100).toLocaleString("en-US");
  const rem = String(safe % 100).padStart(2, "0");
  return `$${dollars}.${rem}`;
}

/**
 * Deterministically compute a multi-seat / bundle quote without LLM arithmetic.
 *
 * :param trackId: Track identifier from TRACKS.
 * :param seats: Integer seat count (1..25).
 * :param includeSandboxAddon: Whether to bundle 30-day cloud sandbox access.
 * :return: `{ ok, quote }` or `{ ok: false, reason, field }`.
 */
export function computeDeterministicQuote(trackId, seats = 1, includeSandboxAddon = false) {
  const track = TRACKS.find((t) => t.id === trackId);
  if (!track) {
    return { ok: false, reason: `Unknown track "${trackId}".`, field: "trackId" };
  }
  const count = Number(seats);
  if (!Number.isInteger(count) || count < 1 || count > 25) {
    return { ok: false, reason: "Seats must be an integer between 1 and 25.", field: "seats" };
  }
  if (count > track.seatsAvailable) {
    return { ok: false, reason: `Only ${track.seatsAvailable} seats remain for ${track.title}.`, field: "seats" };
  }

  // Volume discount: 5% for 3-4 seats, 10% for 5+ seats.
  const discountBps = count >= 5 ? 1000 : count >= 3 ? 500 : 0;
  const addonPerSeatCents = includeSandboxAddon ? 15000 : 0;
  const grossAskCents = (track.askCents + addonPerSeatCents) * count;
  const discountedAskCents = Math.round((grossAskCents * (10000 - discountBps)) / 10000);
  const floorTotalCents = (track.floorCents + Math.round(addonPerSeatCents * 0.7)) * count;

  return {
    ok: true,
    quote: {
      trackId: track.id,
      title: track.title,
      vendor: track.vendor,
      seats: count,
      includeSandboxAddon: Boolean(includeSandboxAddon),
      discountBps,
      askCents: discountedAskCents,
      askDisplay: formatUsd(discountedAskCents),
      floorCents: floorTotalCents,
      floorDisplay: formatUsd(floorTotalCents),
      deliveryDays: track.deliveryDays,
      license: track.license,
      attributionText: track.attributionText,
    },
  };
}

/**
 * Read-only validation for reserving a cohort seat hold.
 *
 * :param params: `{ trackId, seats, cohortDate, contactName, contactEmail, includeSandboxAddon }`.
 * :param state: Current store state `{ version, holds }`.
 * :param now: Optional clock Date.
 * :return: `{ ok: true, quote }` or `{ ok: false, reason, field }`.
 */
export function validateHoldRequest(params, state, now = new Date()) {
  const { trackId, seats, cohortDate, contactName, contactEmail, includeSandboxAddon } = params || {};
  const quoted = computeDeterministicQuote(trackId, seats, includeSandboxAddon);
  if (!quoted.ok) return quoted;

  const cal = getLiveCalendar(now);
  const validDates = cal.cohorts.map((c) => c.iso);
  if (!validDates.includes(cohortDate)) {
    return {
      ok: false,
      reason: `Cohort start date must be one of the scheduled dates: ${validDates.join(", ")}.`,
      field: "cohortDate",
    };
  }

  if (typeof contactName !== "string" || contactName.trim().length < 2) {
    return { ok: false, reason: "Please enter a full contact name (at least 2 characters).", field: "contactName" };
  }
  if (typeof contactEmail !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactEmail.trim())) {
    return { ok: false, reason: "Please enter a valid contact email address.", field: "contactEmail" };
  }

  if (state && typeof params.expectedVersion === "number" && params.expectedVersion !== state.version) {
    return {
      ok: false,
      reason: `Page selection changed (version ${params.expectedVersion} vs current ${state.version}). Review the updated quote first.`,
      field: "expectedVersion",
    };
  }
  if (state && typeof params.expectedTotalCents === "number" && params.expectedTotalCents !== quoted.quote.askCents) {
    return {
      ok: false,
      reason: `Quoted total changed (${formatUsd(params.expectedTotalCents)} vs ${quoted.quote.askDisplay}).`,
      field: "expectedTotalCents",
    };
  }

  return { ok: true, quote: quoted.quote };
}
