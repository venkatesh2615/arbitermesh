/**
 * Structured procurement research dossiers, compliance mappings, license terms,
 * vendor trade-off profiles, and compact 24-course index builders.
 * Zero private budget ceilings or internal seller floor prices are emitted here.
 */

import { COURSES, DEFAULT_PRICING_TIERS } from "./courses.mjs";
import { computeDeterministicQuote, formatUsd } from "./pricing.mjs";
import { normalizeGroupName } from "./query.mjs";

export const VENDOR_PROFILES = Object.freeze({
  "SkillForge Academy": Object.freeze({
    vendor: "SkillForge Academy",
    model: "Live cohort + browser-verified hands-on labs",
    strengths: [
      "Open-attribution courseware (Apache-2.0, CC-BY-4.0, or MIT) reusable in internal engineering wikis",
      "Fastest compliant onboarding SLA across verified open-license offers",
      "Optional 30-day isolated cloud sandbox with deterministic per-seat volume discounts",
    ],
    tradeOffs: [
      "Cohort start dates run on scheduled weekly windows rather than instant self-paced download",
      "No direct credit-card billing or custom 1-on-1 private workshops inside this browser portal",
    ],
    lockInRisk: "Low (open-license labs and artifacts remain reusable internally)",
    hiddenTcoNotes: "No mandatory managed-cluster surcharge after training; sandbox add-on is optional ($150/seat before discount).",
    bestFor: "Engineering teams standardizing on reusable open-source labs, governance docs, and predictable SLA timelines.",
  }),
  "CloudBench Guild": Object.freeze({
    vendor: "CloudBench Guild",
    model: "Managed cluster bundle + guided sprint",
    strengths: [
      "Slightly faster provisioning (-1 day vs SkillForge baseline) via pre-warmed managed clusters",
      "Turnkey infrastructure reduces initial DevOps setup effort for short executive pilots",
    ],
    tradeOffs: [
      "Proprietary-Attributed licensing restricts internal redistribution and derivative training packs",
      "~12% ask price premium over open-license cohort alternatives",
    ],
    lockInRisk: "Medium-High (proprietary cluster templates and restricted license terms)",
    hiddenTcoNotes: "Verify post-cohort cluster teardown costs; excluded whenever open-license policy is required.",
    bestFor: "Short-deadline proofs of concept where managed infrastructure matters more than open-license reuse.",
  }),
  "OpenScholars Commons": Object.freeze({
    vendor: "OpenScholars Commons",
    model: "Self-paced open curriculum pack",
    strengths: [
      "Lowest list ask (~6% below SkillForge baseline) with permissive CC-BY-4.0 attribution",
      "Strong fit for asynchronous self-study across distributed time zones",
    ],
    tradeOffs: [
      "Delivery SLA runs +6 days slower than live cohort tracks and omits live instructor triage",
      "Teams typically absorb more internal engineering hours debugging lab environments",
    ],
    lockInRisk: "Low (CC-BY-4.0 open course pack)",
    hiddenTcoNotes: "Factor 4-6 hours of internal mentor time per learner when comparing total cost of ownership.",
    bestFor: "Non-urgent upskilling programs with strict budget caps and internal senior facilitators.",
  }),
});

export const LICENSE_OBLIGATIONS = Object.freeze({
  "Apache-2.0": Object.freeze({
    spdx: "Apache-2.0",
    openApproved: true,
    commercialReuse: "Allowed",
    modificationAndInternalTraining: "Allowed",
    keyObligations: [
      "Retain copyright, license, and NOTICE attribution files in derivative training decks",
      "Document significant modifications when republishing internally or externally",
    ],
    patentGrant: "Explicit patent grant included",
    legalReviewEffort: "Low",
  }),
  "MIT": Object.freeze({
    spdx: "MIT",
    openApproved: true,
    commercialReuse: "Allowed",
    modificationAndInternalTraining: "Allowed",
    keyObligations: [
      "Include the original copyright notice and MIT permission notice in copies",
    ],
    patentGrant: "No explicit patent clause",
    legalReviewEffort: "Minimal",
  }),
  "CC-BY-4.0": Object.freeze({
    spdx: "CC-BY-4.0",
    openApproved: true,
    commercialReuse: "Allowed",
    modificationAndInternalTraining: "Allowed",
    keyObligations: [
      "Credit the creator/source title, link to license, and indicate if edits were made",
      "Ideal for AI Commons source-provenance receipts and public documentation reuse",
    ],
    patentGrant: "Content/curriculum license (not software patents)",
    legalReviewEffort: "Low",
  }),
  "Proprietary-Attributed": Object.freeze({
    spdx: "Proprietary-Attributed",
    openApproved: false,
    commercialReuse: "Limited to licensed seats",
    modificationAndInternalTraining: "Restricted",
    keyObligations: [
      "Do not redistribute labs, slides, or benchmark packs outside enrolled seats",
      "Requires legal review before internal reuse in shared engineering portals",
    ],
    patentGrant: "None",
    legalReviewEffort: "High",
  }),
});

export const ENTERPRISE_TERMS = Object.freeze({
  volumeTiers: DEFAULT_PRICING_TIERS.map((t) => ({
    range: t.label,
    discountPercent: `${t.discountBps / 100}%`,
    discountBps: t.discountBps,
  })),
  sandboxAddonPerSeatDisplay: "$150.00",
  cancellationWindow: "Confirmed holds cannot be modified online; unconfirmed drafts expire cleanly in-browser.",
  slaCreditPolicy: "Cohort start SLA guarantees instructor-verified lab access by target delivery days.",
  seatTransferPolicy: "Team seat holds apply per named cohort; reassigning after confirmation requires manual registrar coordination.",
  supportChannel: "Live cohort lab Q&A during scheduled hours plus repository issue tracker for Apache/MIT/CC-BY packs.",
  unsupportedOperations: [
    "Live credit-card checkout or payment card entry",
    "Automated corporate purchase-order / NET-30 invoicing",
    "Custom 1-on-1 private workshops inside this browser portal",
    "Online editing or cancellation of already-confirmed holds",
  ],
});

const GROUP_COMPLIANCE = Object.freeze({
  "Multi-Agent": ["NIST AI RMF 1.0 (Govern/Map)", "ISO/IEC 42001 Agent Orchestration", "Least-Privilege Tool Scoping"],
  "Protocols & MCP": ["MCP 2025-06-18 Streamable HTTP", "CORS Origin Isolation", "JSON-RPC 2.0 Schema Validation"],
  "AG-UI & Design": ["AG-UI v1.0 Event Taxonomy", "WCAG 2.2 AA Contrast & Keyboard", "XSS-Safe Streaming Markdown"],
  "Trust & Security": ["OWASP LLM Top 10 (LLM01/LLM06)", "EU AI Act Art. 50 Transparency", "ECDSA P-256 + SHA-256 Provenance"],
  "Cloud & LLMOps": ["OpenTelemetry-Style Span Tracing", "BYOK Key Residency & Redaction", "Prompt-Cache Cost Governance"],
  "Agentic Commerce": ["Integer-Cent Financial Accuracy", "Optimistic Version Locking", "Anti-Oracle Reserve Protection"],
});

const GROUP_OUTCOMES = Object.freeze({
  "Multi-Agent": [
    "Production shallow coordinator + specialist network graph with scoped tool access",
    "Strict separation between user-facing dialogue and irreversible action specialists",
    "Automated multi-agent regression checks verifying tool routing and private-state boundaries",
  ],
  "Protocols & MCP": [
    "CORS-hardened Streamable HTTP MCP endpoint emitting SSE progress events",
    "Strict JSON Schema input validation and origin-scoped cross-site bridge policies",
    "Progressive browser tool integration preserving explicit human approval gates",
  ],
  "AG-UI & Design": [
    "Streaming Markdown thread with auto-closing fences, tables, and safe link allowlisting",
    "Live progress tree, skeleton loaders, stop-generation controls, and telemetry popovers",
    "Responsive light/dark executive design system passing keyboard and mobile audits",
  ],
  "Trust & Security": [
    "Prompt-injection, BiDi smuggling, and outbound egress scanner checks",
    "Tamper-evident ECDSA P-256 + SHA-256 provenance receipt generation and verification",
    "Consent boundary workflows with clear request previews and least-disclosure guarantees",
  ],
  "Cloud & LLMOps": [
    "Structured trace pipelines measuring TTFT, latency, token usage, and fallback reliability",
    "Dynamic provider vault probing live vs quota-limited vs retired models cleanly",
    "Cache-stable static prompt prefixes reducing cross-turn token waste",
  ],
  "Agentic Commerce": [
    "Integer-cent deterministic Nash bargaining engine free of floating-point drift",
    "Multi-condition Pareto frontier scoring across price, delivery SLA, and open licensing",
    "Version-locked irreversible settlement flows with human-in-the-loop confirmation cards",
  ],
});

function pickRelatedTracks(course) {
  const sameGroup = COURSES.filter((c) => c.group === course.group && c.id !== course.id).slice(0, 2);
  const crossGroup = COURSES.filter(
    (c) => c.group !== course.group && (c.license === course.license || c.difficulty === course.difficulty)
  ).slice(0, 1);
  return [...sameGroup, ...crossGroup].map((c) => ({
    id: c.id,
    title: c.title,
    group: c.group,
    difficulty: c.difficulty,
    askDisplay: formatUsd(c.askCents),
    deliveryDays: c.deliveryDays,
    license: c.license,
  }));
}

/**
 * Compact catalog index covering all 24 tracks (~3k tokens total) so agents can
 * compare alternatives across groups without loading full module prose on every call.
 */
export function buildCompactCatalogIndex() {
  return COURSES.map((c) => ({
    id: c.id,
    title: c.title,
    group: c.group,
    difficulty: c.difficulty,
    askDisplay: formatUsd(c.askCents),
    askCents: c.askCents,
    durationHours: c.durationHours,
    deliveryDays: c.deliveryDays,
    seatsAvailable: c.seatsAvailable,
    rating: c.rating,
    learners: c.learners,
    license: c.license,
    prereqs: c.prerequisites.join("; "),
  }));
}

/**
 * Rich, public-only research dossier for a single track (no floorCents exposed).
 */
export function buildCourseDossier(trackId, { seats = 3, includeSandboxAddon = true } = {}) {
  const course = COURSES.find((c) => c.id === trackId);
  if (!course) return null;

  const safeSeats = Math.max(1, Math.min(course.seatsAvailable, Math.trunc(Number(seats) || 1)));
  const tiers = [1, 3, 5]
    .filter((s) => s <= course.seatsAvailable)
    .map((s) => {
      const q = computeDeterministicQuote(course.id, s, Boolean(includeSandboxAddon));
      if (!q.ok) return null;
      return {
        seats: s,
        discountPercent: `${q.quote.discountBps / 100}%`,
        totalAskDisplay: q.quote.askDisplay,
        effectivePerSeatDisplay: formatUsd(Math.round(q.quote.askCents / s)),
      };
    })
    .filter(Boolean);

  const activeQuote = computeDeterministicQuote(course.id, safeSeats, Boolean(includeSandboxAddon));
  return {
    id: course.id,
    slug: course.slug,
    title: course.title,
    vendor: course.vendor,
    group: course.group,
    category: course.category,
    difficulty: course.difficulty,
    excerpt: course.excerpt,
    durationHours: course.durationHours,
    deliveryDays: course.deliveryDays,
    seatsAvailable: course.seatsAvailable,
    rating: course.rating,
    learners: course.learners,
    unitAskDisplay: formatUsd(course.askCents),
    license: course.license,
    attributionText: course.attributionText,
    prerequisites: [...course.prerequisites],
    syllabusHighlights: [...course.syllabusHighlights],
    syllabusModules: course.syllabusModules.map((m) => ({ ...m })),
    expectedOutcomes: [...(GROUP_OUTCOMES[course.group] || [])],
    complianceMappings: [...(GROUP_COMPLIANCE[course.group] || [])],
    licenseObligations: LICENSE_OBLIGATIONS[course.license] || null,
    tierPricingPreview: tiers,
    currentSelectionPublicAsk: activeQuote.ok ? activeQuote.quote.askDisplay : null,
    relatedTracks: pickRelatedTracks(course),
  };
}

/**
 * Assemble a bounded, high-signal multi-track portfolio research payload
 * for cross-course comparison, syllabus checks, and TCO analysis.
 */
export function buildPortfolioResearch({
  query = "",
  group = "",
  difficulty = "",
  license = "",
  compareTrackIds = [],
  seats = 3,
  includeSandboxAddon = true,
  limit = 6,
} = {}) {
  const normGroup = normalizeGroupName(group);
  const licFilter = String(license || "").trim().toLowerCase();
  const diffFilter = String(difficulty || "").trim().toLowerCase();
  const q = String(query || "").trim().toLowerCase();
  const maxDossiers = Math.max(1, Math.min(8, Math.trunc(Number(limit) || 6)));

  const pinnedIds = Array.isArray(compareTrackIds)
    ? [...new Set(compareTrackIds.filter((id) => COURSES.some((c) => c.id === id)))].slice(0, maxDossiers)
    : [];

  let matched = COURSES.filter((course) => {
    if (normGroup && course.group !== normGroup) return false;
    if (licFilter && licFilter !== "all" && !course.license.toLowerCase().includes(licFilter)) return false;
    if (diffFilter && diffFilter !== "all" && course.difficulty.toLowerCase() !== diffFilter) return false;
    if (q) {
      const hay = [
        course.id,
        course.title,
        course.group,
        course.difficulty,
        course.license,
        course.excerpt,
        ...course.syllabusHighlights,
        ...course.syllabusModules.map((m) => `${m.title} ${m.summary}`),
        ...(GROUP_COMPLIANCE[course.group] || []),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  matched.sort((a, b) => b.rating - a.rating || a.askCents - b.askCents);

  const selectedIds = [...pinnedIds];
  for (const c of matched) {
    if (selectedIds.length >= maxDossiers) break;
    if (!selectedIds.includes(c.id)) selectedIds.push(c.id);
  }

  return {
    matchedCount: matched.length,
    detailedCount: selectedIds.length,
    dossiers: selectedIds.map((id) => buildCourseDossier(id, { seats, includeSandboxAddon })).filter(Boolean),
    vendorProfiles: VENDOR_PROFILES,
    enterpriseTerms: ENTERPRISE_TERMS,
    catalogIndex: buildCompactCatalogIndex(),
  };
}
