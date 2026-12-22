/**
 * Deterministic multi-condition Nash bargaining and Pareto frontier arbiter.
 * Operates exclusively in integer minor-unit cents and basis points (10000 = 100%)
 * so model arithmetic hallucinations and IEEE-754 rounding drift cannot occur.
 */

export const DEFAULT_WEIGHTS_BPS = Object.freeze({
  price: 5000,
  sla: 3000,
  license: 2000,
});

export const LICENSE_TIERS = Object.freeze({
  "CC-BY-4.0": 10000,
  "Apache-2.0": 9500,
  "MIT": 9500,
  "Proprietary-Attributed": 7000,
  "Restricted-No-Attribution": 2500,
});

/**
 * Normalize integer basis-point weights so they always sum to 10000.
 *
 * :param weights: Optional partial weight map in basis points.
 * :return: Normalized `{ price, sla, license }` weights summing to 10000.
 */
export function normalizeWeightsBps(weights = {}) {
  const price = Math.max(0, Math.trunc(Number(weights.price ?? DEFAULT_WEIGHTS_BPS.price)));
  const sla = Math.max(0, Math.trunc(Number(weights.sla ?? DEFAULT_WEIGHTS_BPS.sla)));
  const license = Math.max(0, Math.trunc(Number(weights.license ?? DEFAULT_WEIGHTS_BPS.license)));
  const total = price + sla + license;
  if (total <= 0) return { ...DEFAULT_WEIGHTS_BPS };
  const normPrice = Math.round((price * 10000) / total);
  const normSla = Math.round((sla * 10000) / total);
  const normLicense = 10000 - normPrice - normSla;
  return { price: normPrice, sla: normSla, license: normLicense };
}

/**
 * Format integer cents into a display USD string (e.g., 145000 -> "$1,450.00").
 *
 * :param cents: Non-negative integer minor units.
 * :return: Formatted USD currency string.
 */
export function formatUsd(cents) {
  const safe = Math.trunc(Number(cents) || 0);
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const rem = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars}.${rem}`;
}

/**
 * Evaluate a single vendor offer against the buyer's mandate and sealed ceiling.
 * The buyer's raw ceiling is never echoed in the returned summary.
 *
 * :param offer: Vendor offer `{ id, vendor, trackId, title, askCents, floorCents, deliveryDays, license, attributionRequired, origin }`.
 * :param mandate: Public buyer constraints `{ maxDeliveryDays, requireOpenLicense, weightsBps }`.
 * :param privateVault: Sealed context `{ buyerCeilingCents, probeCount, maxProbeRounds }`.
 * :return: Deterministic evaluation record without leaking `buyerCeilingCents`.
 */
export function evaluateOffer(offer, mandate = {}, privateVault = {}) {
  if (!offer || typeof offer !== "object") {
    throw new TypeError("Offer must be an object.");
  }

  const askCents = Math.trunc(Number(offer.askCents));
  const floorCents = Math.trunc(Number(offer.floorCents));
  const deliveryDays = Math.trunc(Number(offer.deliveryDays));
  const buyerCeilingCents = Math.trunc(Number(privateVault.buyerCeilingCents));
  const maxDeliveryDays = Math.trunc(Number(mandate.maxDeliveryDays ?? 30));
  const probeCount = Math.trunc(Number(privateVault.probeCount ?? 0));
  const maxProbeRounds = Math.trunc(Number(privateVault.maxProbeRounds ?? 3));

  if (!Number.isFinite(askCents) || askCents <= 0 || !Number.isFinite(floorCents) || floorCents <= 0) {
    throw new RangeError(`Offer "${offer.id}" has invalid integer cent pricing.`);
  }
  if (!Number.isFinite(buyerCeilingCents) || buyerCeilingCents <= 0) {
    throw new RangeError("Private buyerCeilingCents must be a positive integer.");
  }
  if (probeCount > maxProbeRounds) {
    return {
      offerId: String(offer.id),
      vendor: String(offer.vendor || offer.origin || "Unknown"),
      title: String(offer.title || offer.id),
      origin: String(offer.origin || ""),
      feasible: false,
      rejectionReason: `Probe limit exceeded (${probeCount}/${maxProbeRounds}); anti-oracle guard engaged.`,
      askCents,
      settledPriceCents: null,
      deliveryDays,
      license: String(offer.license || "Proprietary-Attributed"),
      compositeUtilityBps: 0,
      nashProduct: 0,
      paretoOptimal: false,
    };
  }

  const license = String(offer.license || "Proprietary-Attributed");
  const licenseScoreBps = LICENSE_TIERS[license] ?? 5000;
  const openLicenseOk = !mandate.requireOpenLicense || licenseScoreBps >= 9500;
  const slaOk = deliveryDays <= maxDeliveryDays;

  // Nash bargaining interval lies between seller floor and min(buyerCeiling, ask).
  const upperBound = Math.min(buyerCeilingCents, askCents);
  const priceFeasible = floorCents <= upperBound && floorCents <= askCents;
  const feasible = priceFeasible && slaOk && openLicenseOk;

  let rejectionReason = null;
  if (!slaOk) {
    rejectionReason = `Delivery SLA (${deliveryDays}d) exceeds mandate limit (${maxDeliveryDays}d).`;
  } else if (!openLicenseOk) {
    rejectionReason = `License "${license}" does not satisfy open-attribution policy.`;
  } else if (!priceFeasible) {
    // Deliberately withhold buyerCeilingCents from the explanation.
    rejectionReason = "Seller reserve floor exceeds buyer mandate ceiling.";
  }

  const settledPriceCents = feasible ? Math.floor((upperBound + floorCents) / 2) : null;
  const buyerSurplusCents = feasible ? buyerCeilingCents - settledPriceCents : 0;
  const sellerSurplusCents = feasible ? settledPriceCents - floorCents : 0;
  const savingsVsAskCents = feasible ? askCents - settledPriceCents : 0;

  // Price score reflects relative discount achieved vs ask (bounded 0..10000 bps).
  const priceScoreBps = feasible
    ? Math.min(10000, Math.max(0, Math.round(((askCents - settledPriceCents) * 10000) / Math.max(1, askCents)) + 5000))
    : 0;
  const slaScoreBps = deliveryDays <= maxDeliveryDays
    ? Math.min(10000, Math.max(0, Math.round(((maxDeliveryDays - deliveryDays + 1) * 10000) / Math.max(1, maxDeliveryDays + 1))))
    : 0;

  const w = normalizeWeightsBps(mandate.weightsBps);
  const compositeUtilityBps = feasible
    ? Math.round((priceScoreBps * w.price + slaScoreBps * w.sla + licenseScoreBps * w.license) / 10000)
    : 0;

  return {
    offerId: String(offer.id),
    vendor: String(offer.vendor || offer.origin || "Unknown"),
    title: String(offer.title || offer.id),
    origin: String(offer.origin || ""),
    feasible,
    rejectionReason,
    askCents,
    askDisplay: formatUsd(askCents),
    settledPriceCents,
    settledDisplay: settledPriceCents !== null ? formatUsd(settledPriceCents) : "No deal",
    savingsVsAskCents,
    savingsDisplay: formatUsd(savingsVsAskCents),
    sellerSurplusCents,
    // Expose relative surplus ratio without revealing raw buyerCeilingCents.
    nashProduct: feasible ? buyerSurplusCents * sellerSurplusCents : 0,
    deliveryDays,
    license,
    licenseScoreBps,
    slaScoreBps,
    priceScoreBps,
    compositeUtilityBps,
    paretoOptimal: false,
  };
}

/**
 * Mark Pareto-undominated feasible offers across (settledPriceCents min, deliveryDays min, licenseScoreBps max)
 * and select the deterministic Nash-optimal winner.
 *
 * :param offers: Array of candidate vendor offers.
 * :param mandate: Buyer public constraints.
 * :param privateVault: Buyer sealed `sly_data` budget context.
 * :return: `{ evaluated, paretoFrontier, winner, summary }`.
 */
export function arbitrateBundle(offers, mandate = {}, privateVault = {}) {
  if (!Array.isArray(offers) || offers.length === 0) {
    return {
      evaluated: [],
      paretoFrontier: [],
      winner: null,
      summary: { feasibleCount: 0, totalCount: 0, status: "NO_OFFERS" },
    };
  }

  const evaluated = offers.map((offer) => evaluateOffer(offer, mandate, privateVault));
  const feasible = evaluated.filter((item) => item.feasible);

  for (const a of feasible) {
    const dominated = feasible.some((b) => {
      if (b.offerId === a.offerId) return false;
      const noWorse =
        b.settledPriceCents <= a.settledPriceCents &&
        b.deliveryDays <= a.deliveryDays &&
        b.licenseScoreBps >= a.licenseScoreBps;
      const strictlyBetter =
        b.settledPriceCents < a.settledPriceCents ||
        b.deliveryDays < a.deliveryDays ||
        b.licenseScoreBps > a.licenseScoreBps;
      return noWorse && strictlyBetter;
    });
    a.paretoOptimal = !dominated;
  }

  const paretoFrontier = feasible.filter((item) => item.paretoOptimal);

  // Deterministic total order: highest composite multi-condition utility, then Nash product,
  // then lowest settled price, lowest SLA days, and lexicographical offerId.
  const ranked = [...feasible].sort((a, b) => {
    if (b.compositeUtilityBps !== a.compositeUtilityBps) return b.compositeUtilityBps - a.compositeUtilityBps;
    if (b.nashProduct !== a.nashProduct) return b.nashProduct - a.nashProduct;
    if (a.settledPriceCents !== b.settledPriceCents) return a.settledPriceCents - b.settledPriceCents;
    if (a.deliveryDays !== b.deliveryDays) return a.deliveryDays - b.deliveryDays;
    return a.offerId.localeCompare(b.offerId);
  });

  const winner = ranked[0] || null;
  return {
    evaluated,
    paretoFrontier,
    winner,
    summary: {
      totalCount: evaluated.length,
      feasibleCount: feasible.length,
      paretoCount: paretoFrontier.length,
      status: winner ? "AWARDED" : "NO_FEASIBLE_OFFER",
    },
  };
}

/**
 * Compute deterministic multi-condition utility attribution and constraint sensitivity
 * without echoing the private `buyerCeilingCents` value.
 *
 * :param offers: Candidate vendor offers.
 * :param mandate: Buyer public mandate constraints.
 * :param privateVault: Buyer sealed budget context.
 * :return: `{ weightsBps, winnerBreakdown, scenarios }` safe for model consumption.
 */
export function analyzeArbitrationSensitivity(offers, mandate = {}, privateVault = {}) {
  const weightsBps = normalizeWeightsBps(mandate.weightsBps);
  const base = arbitrateBundle(offers, { ...mandate, weightsBps }, privateVault);
  const w = base.winner;
  const winnerBreakdown = w
    ? {
        offerId: w.offerId,
        vendor: w.vendor,
        settledDisplay: w.settledDisplay,
        priceScoreBps: w.priceScoreBps,
        priceWeightedBps: Math.round((w.priceScoreBps * weightsBps.price) / 10000),
        slaScoreBps: w.slaScoreBps,
        slaWeightedBps: Math.round((w.slaScoreBps * weightsBps.sla) / 10000),
        licenseScoreBps: w.licenseScoreBps,
        licenseWeightedBps: Math.round((w.licenseScoreBps * weightsBps.license) / 10000),
        compositeUtilityBps: w.compositeUtilityBps,
      }
    : null;

  const baseSla = Math.trunc(Number(mandate.maxDeliveryDays ?? 10));
  const specs = [
    { label: "Baseline mandate", maxDeliveryDays: baseSla, requireOpenLicense: Boolean(mandate.requireOpenLicense) },
    { label: `Relax SLA +2d (${Math.min(60, baseSla + 2)}d)`, maxDeliveryDays: Math.min(60, baseSla + 2), requireOpenLicense: Boolean(mandate.requireOpenLicense) },
    { label: `Relax SLA +5d (${Math.min(60, baseSla + 5)}d)`, maxDeliveryDays: Math.min(60, baseSla + 5), requireOpenLicense: Boolean(mandate.requireOpenLicense) },
    { label: "Allow proprietary licenses", maxDeliveryDays: baseSla, requireOpenLicense: false },
  ];

  const scenarios = specs.map((sc) => {
    const res = arbitrateBundle(
      offers,
      { ...mandate, weightsBps, maxDeliveryDays: sc.maxDeliveryDays, requireOpenLicense: sc.requireOpenLicense },
      privateVault
    );
    return {
      scenario: sc.label,
      maxDeliveryDays: sc.maxDeliveryDays,
      requireOpenLicense: sc.requireOpenLicense,
      feasibleCount: res.summary.feasibleCount,
      winnerVendor: res.winner?.vendor || "None",
      winnerOfferId: res.winner?.offerId || null,
      winnerSettledDisplay: res.winner?.settledDisplay || "No deal",
      winnerSavingsDisplay: res.winner?.savingsDisplay || "$0.00",
      winnerUtilityBps: res.winner?.compositeUtilityBps || 0,
      winnerChanged: Boolean(res.winner?.offerId && w?.offerId && res.winner.offerId !== w.offerId),
    };
  });

  return { weightsBps, winnerBreakdown, scenarios };
}
