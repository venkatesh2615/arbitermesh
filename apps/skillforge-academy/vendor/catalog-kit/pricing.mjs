/**
 * Deterministic cohort calendar, integer-cent bundle quotes, hold validation,
 * and multi-vendor peer offer generation. Zero LLM arithmetic or float currency.
 */

import { ACADEMY_ORIGIN_PROD, COURSES, DEFAULT_COHORT_OFFSETS_DAYS } from "./courses.mjs";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SANDBOX_ADDON_CENTS = 15000;

/**
 * Format a Date into both ISO YYYY-MM-DD and a readable weekday label.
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
 * Build live cohort window dates relative to the supplied clock.
 */
export function getLiveCalendar(now = new Date(), offsetsDays = DEFAULT_COHORT_OFFSETS_DAYS) {
  // Cohorts change at midnight UTC for every client and the Pages function.
  const base = new Date(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12);
  const today = formatDatePair(base);
  const cohorts = offsetsDays.map((offsetDays) => {
    const dt = new Date(base);
    dt.setDate(dt.getDate() + offsetDays);
    return { offsetDays, ...formatDatePair(dt) };
  });
  return { today, cohorts };
}

/**
 * Format integer cents into a USD display string (e.g., 145000 -> "$1,450.00").
 */
export function formatUsd(cents) {
  const safe = Math.trunc(Number(cents) || 0);
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const rem = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars}.${rem}`;
}

function calculateSeatTotals(course, seats, includeSandboxAddon) {
  // Volume discount tiers: 0% for 1-2 seats, 5% for 3-4 seats, 10% for 5+ seats.
  const discountBps = seats >= 5 ? 1000 : seats >= 3 ? 500 : 0;
  const addonPerSeatCents = includeSandboxAddon ? SANDBOX_ADDON_CENTS : 0;
  const grossAskCents = (course.askCents + addonPerSeatCents) * seats;
  const askCents = Math.round((grossAskCents * (10000 - discountBps)) / 10000);
  const floorCents = (course.floorCents + Math.round(addonPerSeatCents * 0.7)) * seats;
  return { discountBps, askCents, floorCents };
}

/**
 * Deterministically compute a multi-seat / sandbox bundle quote without LLM arithmetic.
 */
export function computeDeterministicQuote(trackId, seats = 1, includeSandboxAddon = false) {
  const track = COURSES.find((t) => t.id === trackId);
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

  const { discountBps, askCents, floorCents } = calculateSeatTotals(track, count, Boolean(includeSandboxAddon));

  return {
    ok: true,
    quote: {
      trackId: track.id,
      title: track.title,
      vendor: track.vendor,
      seats: count,
      includeSandboxAddon: Boolean(includeSandboxAddon),
      discountBps,
      askCents,
      askDisplay: formatUsd(askCents),
      floorCents,
      floorDisplay: formatUsd(floorCents),
      deliveryDays: track.deliveryDays,
      license: track.license,
      attributionText: track.attributionText,
    },
  };
}

/**
 * Public-only bundle quote suitable for LLM prompts, MCP responses, and peer sites.
 * Excludes internal seller `floorCents` / `floorDisplay` and adds next-tier upgrade guidance.
 */
export function computePublicQuote(trackId, seats = 1, includeSandboxAddon = false, { compareTierUpgrade = true } = {}) {
  const res = computeDeterministicQuote(trackId, seats, includeSandboxAddon);
  if (!res.ok) return res;
  const q = res.quote;
  const track = COURSES.find((t) => t.id === trackId);
  const publicQuote = {
    trackId: q.trackId,
    title: q.title,
    vendor: q.vendor,
    seats: q.seats,
    includeSandboxAddon: q.includeSandboxAddon,
    discountBps: q.discountBps,
    discountPercent: `${q.discountBps / 100}%`,
    askCents: q.askCents,
    askDisplay: q.askDisplay,
    effectivePerSeatDisplay: formatUsd(Math.round(q.askCents / q.seats)),
    deliveryDays: q.deliveryDays,
    seatsAvailable: track?.seatsAvailable ?? null,
    license: q.license,
    attributionText: q.attributionText,
  };

  if (compareTierUpgrade && track) {
    const nextTierSeats = q.seats < 3 ? 3 : q.seats < 5 ? 5 : null;
    if (nextTierSeats && nextTierSeats <= track.seatsAvailable) {
      const next = computeDeterministicQuote(trackId, nextTierSeats, includeSandboxAddon);
      if (next.ok) {
        const marginalCents = next.quote.askCents - q.askCents;
        const unitSavingsCents = Math.round(q.askCents / q.seats) - Math.round(next.quote.askCents / nextTierSeats);
        publicQuote.nextTierUpgrade = {
          targetSeats: nextTierSeats,
          discountPercent: `${next.quote.discountBps / 100}%`,
          totalAskDisplay: next.quote.askDisplay,
          effectivePerSeatDisplay: formatUsd(Math.round(next.quote.askCents / nextTierSeats)),
          perSeatSavingsDisplay: formatUsd(Math.max(0, unitSavingsCents)),
          marginalTotalDeltaDisplay: formatUsd(marginalCents),
        };
      }
    }
  }
  return { ok: true, quote: publicQuote };
}

/**
 * Read-only validation for reserving a cohort seat hold against live schedule and locks.
 */
export function validateHoldRequest(params, state, now = new Date()) {
  const { trackId, seats, cohortDate, contactName, contactEmail, includeSandboxAddon } = params || {};
  const quoted = computeDeterministicQuote(trackId, seats, includeSandboxAddon);
  if (!quoted.ok) return quoted;

  const track = COURSES.find((t) => t.id === trackId);
  const cal = getLiveCalendar(now, track?.cohortOffsetsDays || DEFAULT_COHORT_OFFSETS_DAYS);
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

/**
 * Build deterministic candidate vendor offers for multi-vendor Pareto comparison.
 * Accepts either a course object or track ID string; falls back to COURSES[0] if unset.
 */
export function buildPeerOffers(course, seats = 1, addon = false, liveQuote = null, origin = ACADEMY_ORIGIN_PROD) {
  const resolved =
    course && typeof course === "object" && course.id
      ? course
      : COURSES.find((c) => c.id === course) || COURSES[0];

  const clampedSeats = Math.max(1, Math.min(25, Math.trunc(Number(seats || 1))));
  const useAddon = Boolean(addon);
  const { askCents: sfAsk, floorCents: sfFloor } = calculateSeatTotals(resolved, clampedSeats, useAddon);

  const primaryOffer = {
    id: `skillforge_${resolved.id}`,
    vendor: resolved.vendor || "SkillForge Academy",
    trackId: resolved.id,
    title: liveQuote?.title || resolved.title,
    askCents: liveQuote?.askCents || sfAsk,
    floorCents: liveQuote?.floorCents || sfFloor,
    deliveryDays: liveQuote?.deliveryDays || resolved.deliveryDays,
    license: liveQuote?.license || resolved.license,
    origin: origin || ACADEMY_ORIGIN_PROD,
    sourceKind: liveQuote ? "live-mcp-or-bridge" : "published-catalog",
  };

  const peerOffers = (resolved.vendorPeers || []).map((peer) => ({
    id: `${peer.id}_${resolved.id}`,
    vendor: peer.vendor,
    trackId: resolved.id,
    title: `${resolved.title}${peer.titleSuffix || ""}`,
    askCents: Math.round(sfAsk * peer.askMultiplier),
    floorCents: Math.round(sfFloor * peer.floorMultiplier),
    deliveryDays: Math.max(1, resolved.deliveryDays + (peer.deliveryDeltaDays || 0)),
    license: peer.license,
    origin: peer.origin,
    sourceKind: "reference-benchmark",
  }));

  return [primaryOffer, ...peerOffers];
}
