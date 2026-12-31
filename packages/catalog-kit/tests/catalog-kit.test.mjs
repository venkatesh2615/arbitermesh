import assert from "node:assert/strict";
import test from "node:test";

import {
  ACADEMY_ORIGIN_PROD,
  COURSES,
  COURSE_GROUPS,
  DIFFICULTY_LEVELS,
  OPEN_LICENSES,
  TRACKS,
  buildPeerOffers,
  computeDeterministicQuote,
  formatUsd,
  getLiveCalendar,
  normalizeGroupName,
  queryCourses,
  validateHoldRequest,
} from "../index.mjs";

const LEGACY_IDS = [
  "sf-multiagent-pro",
  "sf-mcp-protocol-lab",
  "sf-trust-provenance-kit",
  "sf-gemini-agent-studio",
  "sf-agui-design-systems",
  "sf-ai-evals-observability",
  "sf-enterprise-security",
  "sf-agentic-commerce",
];

const VALID_IMAGES = new Set([
  "./assets/courses/01-multiagent-systems.jpg",
  "./assets/courses/02-mcp-protocol-lab.jpg",
  "./assets/courses/03-trust-provenance.jpg",
  "./assets/courses/04-gemini-agent-studio.jpg",
  "./assets/courses/05-agui-design-systems.jpg",
  "./assets/courses/06-ai-evals-observability.jpg",
  "./assets/courses/07-enterprise-security.jpg",
  "./assets/courses/08-agentic-commerce.jpg",
]);

test("catalog contains 24 unique courses balanced across 6 groups with normalized schema", () => {
  assert.equal(ACADEMY_ORIGIN_PROD, "https://skillforge-academy.pages.dev");
  assert.equal(TRACKS, COURSES);
  assert.equal(COURSES.length, 24);
  assert.equal(COURSE_GROUPS.length, 6);

  const ids = new Set(COURSES.map((c) => c.id));
  const titles = new Set(COURSES.map((c) => c.title));
  const slugs = new Set(COURSES.map((c) => c.slug));
  assert.equal(ids.size, 24);
  assert.equal(titles.size, 24);
  assert.equal(slugs.size, 24);

  for (const legacyId of LEGACY_IDS) {
    assert.ok(ids.has(legacyId), `Missing legacy track id: ${legacyId}`);
  }

  for (const group of COURSE_GROUPS) {
    const count = COURSES.filter((c) => c.group === group).length;
    assert.equal(count, 4, `Expected 4 courses in ${group}, found ${count}`);
  }

  for (const course of COURSES) {
    assert.equal(course.vendor, "SkillForge Academy");
    assert.ok(VALID_IMAGES.has(course.image), `Invalid image path: ${course.image}`);
    assert.ok(DIFFICULTY_LEVELS.includes(course.difficulty));
    assert.ok(OPEN_LICENSES.includes(course.license));
    assert.equal(course.attributionRequired, true);
    assert.ok(course.rating >= 4.6 && course.rating <= 4.9);
    assert.ok(course.learners >= 380 && course.learners <= 2480);
    assert.ok(course.seatsAvailable >= 10 && course.seatsAvailable <= 35);
    assert.ok(Number.isInteger(course.askCents) && Number.isInteger(course.floorCents));
    assert.ok(course.floorCents < course.askCents, `Floor must be below ask for ${course.id}`);
    assert.ok(course.syllabusHighlights.length >= 3);
    assert.ok(course.syllabusModules.length >= 3);
    const modHours = course.syllabusModules.reduce((sum, m) => sum + m.durationHours, 0);
    assert.equal(course.durationHours, modHours);
  }

  // Page 1 displays all 8 distinct cover images without repetition.
  const page1Images = new Set(COURSES.slice(0, 8).map((c) => c.image));
  assert.equal(page1Images.size, 8);
});

test("queryCourses handles pagination, group alias normalization, filtering, sorting, and facets", () => {
  const p1 = queryCourses({ page: 1, pageSize: 8 });
  const p2 = queryCourses({ page: 2, pageSize: 8 });
  const p3 = queryCourses({ page: 3, pageSize: 8 });

  assert.equal(p1.total, 24);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.hasMore, true);
  assert.equal(p1.items.length, 8);
  assert.equal(p2.items.length, 8);
  assert.equal(p2.hasMore, true);
  assert.equal(p3.items.length, 8);
  assert.equal(p3.hasMore, false);

  const combinedIds = new Set([...p1.items, ...p2.items, ...p3.items].map((c) => c.id));
  assert.equal(combinedIds.size, 24);

  assert.equal(p1.facets.groups.length, 6);
  assert.ok(p1.facets.groups.every((g) => g.count === 4));
  assert.equal(
    p1.facets.licenses.reduce((s, x) => s + x.count, 0),
    24
  );
  assert.equal(
    p1.facets.difficulties.reduce((s, x) => s + x.count, 0),
    24
  );

  // Legacy "UI & AG-UI" alias resolves to "AG-UI & Design".
  assert.equal(normalizeGroupName("UI & AG-UI"), "AG-UI & Design");
  const legacyAlias = queryCourses({ group: "UI & AG-UI", pageSize: 20 });
  const canonical = queryCourses({ group: "AG-UI & Design", pageSize: 20 });
  assert.equal(legacyAlias.total, 4);
  assert.deepEqual(
    legacyAlias.items.map((c) => c.id),
    canonical.items.map((c) => c.id)
  );

  const filtered = queryCourses({ license: "MIT", difficulty: "Foundations", pageSize: 50 });
  assert.ok(filtered.total >= 1);
  assert.ok(filtered.items.every((c) => c.license === "MIT" && c.difficulty === "Foundations"));

  const searched = queryCourses({ query: "nandaindex" });
  assert.equal(searched.total, 1);
  assert.equal(searched.items[0].id, "sf-agent-discovery-nandaindex");

  const byPriceAsc = queryCourses({ sort: "price_asc", pageSize: 24 }).items;
  const byPriceDesc = queryCourses({ sort: "price_desc", pageSize: 24 }).items;
  const byRatingDesc = queryCourses({ sort: "rating_desc", pageSize: 24 }).items;
  const bySlaAsc = queryCourses({ sort: "sla_asc", pageSize: 24 }).items;

  for (let i = 1; i < 24; i += 1) {
    assert.ok(byPriceAsc[i - 1].askCents <= byPriceAsc[i].askCents);
    assert.ok(byPriceDesc[i - 1].askCents >= byPriceDesc[i].askCents);
    assert.ok(byRatingDesc[i - 1].rating >= byRatingDesc[i].rating);
    assert.ok(bySlaAsc[i - 1].deliveryDays <= bySlaAsc[i].deliveryDays);
  }
});

test("computeDeterministicQuote applies 0%, 5%, and 10% volume tiers and validates bounds", () => {
  const q1 = computeDeterministicQuote("sf-multiagent-pro", 2, false);
  assert.equal(q1.ok, true);
  assert.equal(q1.quote.discountBps, 0);
  assert.equal(q1.quote.askCents, 360000);
  assert.equal(q1.quote.askDisplay, "$3,600.00");

  const q3 = computeDeterministicQuote("sf-multiagent-pro", 3, true);
  assert.equal(q3.ok, true);
  assert.equal(q3.quote.discountBps, 500);
  assert.equal(q3.quote.askCents, Math.round((180000 + 15000) * 3 * 0.95));
  assert.equal(q3.quote.floorCents, (126000 + 10500) * 3);

  const q5 = computeDeterministicQuote("sf-multiagent-pro", 5, false);
  assert.equal(q5.ok, true);
  assert.equal(q5.quote.discountBps, 1000);
  assert.equal(q5.quote.askCents, 810000);

  assert.equal(computeDeterministicQuote("nonexistent", 1).field, "trackId");
  assert.equal(computeDeterministicQuote("sf-multiagent-pro", 0).field, "seats");
  assert.equal(computeDeterministicQuote("sf-multiagent-pro", 26).field, "seats");
  assert.equal(computeDeterministicQuote("sf-multiagent-pro", 1.5).field, "seats");
  assert.equal(computeDeterministicQuote("sf-anti-oracle-pricing-defenses", 11).field, "seats");
  assert.equal(formatUsd(-1250), "-$12.50");
});

test("validateHoldRequest enforces live schedule, contact fields, and optimistic locks", () => {
  const fixedNow = new Date("2026-06-01T00:00:00+05:30");
  const cal = getLiveCalendar(fixedNow);
  assert.equal(cal.today.iso, "2026-05-31");
  assert.equal(getLiveCalendar(new Date("2026-06-01T00:00:00Z")).today.iso, "2026-06-01");
  assert.equal(cal.cohorts.length, 4);

  const quote = computeDeterministicQuote("sf-mcp-protocol-lab", 3, false).quote;
  const baseParams = {
    trackId: "sf-mcp-protocol-lab",
    seats: 3,
    includeSandboxAddon: false,
    cohortDate: cal.cohorts[0].iso,
    contactName: "Ada Lovelace",
    contactEmail: "ada@example.org",
    expectedVersion: 2,
    expectedTotalCents: quote.askCents,
  };

  assert.equal(validateHoldRequest(baseParams, { version: 2 }, fixedNow).ok, true);
  assert.equal(validateHoldRequest({ ...baseParams, cohortDate: "2020-01-01" }, { version: 2 }, fixedNow).field, "cohortDate");
  assert.equal(validateHoldRequest({ ...baseParams, contactName: "A" }, { version: 2 }, fixedNow).field, "contactName");
  assert.equal(validateHoldRequest({ ...baseParams, contactEmail: "invalid" }, { version: 2 }, fixedNow).field, "contactEmail");
  assert.equal(validateHoldRequest(baseParams, { version: 3 }, fixedNow).field, "expectedVersion");
  assert.equal(
    validateHoldRequest({ ...baseParams, expectedTotalCents: quote.askCents + 1 }, { version: 2 }, fixedNow).field,
    "expectedTotalCents"
  );
});

test("buildPeerOffers produces SkillForge, CloudBench, and OpenScholars offers without legacy Origin 2 label", () => {
  const course = COURSES.find((c) => c.id === "sf-multiagent-pro");
  const offers = buildPeerOffers(course, 4, true, null);
  assert.equal(offers.length, 3);
  assert.deepEqual(
    offers.map((o) => o.vendor),
    ["SkillForge Academy", "CloudBench Guild", "OpenScholars Commons"]
  );
  assert.equal(JSON.stringify(offers).includes("Origin 2"), false);
  for (const offer of offers) {
    assert.ok(offer.floorCents < offer.askCents);
    assert.ok(offer.deliveryDays >= 1);
  }
  const byId = buildPeerOffers("sf-mcp-protocol-lab", 2, false, {
    title: "Live MCP Quote",
    askCents: 250000,
    floorCents: 180000,
    deliveryDays: 2,
    license: "CC-BY-4.0",
  });
  assert.equal(byId[0].title, "Live MCP Quote");
  assert.equal(byId[0].askCents, 250000);
  assert.equal(byId[0].sourceKind, "live-mcp-or-bridge");
});
