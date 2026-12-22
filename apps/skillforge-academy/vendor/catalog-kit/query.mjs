/**
 * Deterministic filtering, sorting, facet aggregation, and pagination over COURSES.
 */

import { COURSES, COURSE_GROUPS, DIFFICULTY_LEVELS, OPEN_LICENSES } from "./courses.mjs";

const GROUP_ALIASES = new Map([
  ["multi-agent", "Multi-Agent"],
  ["protocols & mcp", "Protocols & MCP"],
  ["ag-ui & design", "AG-UI & Design"],
  // Preserve legacy group label used in pre-v5 callers and bookmarks.
  ["ui & ag-ui", "AG-UI & Design"],
  ["trust & security", "Trust & Security"],
  ["cloud & llmops", "Cloud & LLMOps"],
  ["agentic commerce", "Agentic Commerce"],
]);

/**
 * Normalize a group filter string, resolving legacy aliases such as "UI & AG-UI".
 */
export function normalizeGroupName(group) {
  const raw = String(group || "").trim();
  if (!raw || raw.toLowerCase() === "all") return "";
  return GROUP_ALIASES.get(raw.toLowerCase()) || raw;
}

function buildFacets(source) {
  const countBy = (items, key, orderedValues) => {
    const counts = new Map(orderedValues.map((value) => [value, 0]));
    for (const item of items) {
      const value = item[key];
      counts.set(value, (counts.get(value) || 0) + 1);
    }
    return [...counts.entries()].map(([value, count]) => ({ value, count }));
  };

  return {
    groups: countBy(source, "group", COURSE_GROUPS),
    licenses: countBy(source, "license", OPEN_LICENSES),
    difficulties: countBy(source, "difficulty", DIFFICULTY_LEVELS),
  };
}

function sortCourses(items, sort = "featured") {
  const copy = [...items];
  switch (String(sort || "featured").toLowerCase()) {
    case "price_asc":
      return copy.sort((a, b) => a.askCents - b.askCents || a.deliveryDays - b.deliveryDays || a.id.localeCompare(b.id));
    case "price_desc":
      return copy.sort((a, b) => b.askCents - a.askCents || a.deliveryDays - b.deliveryDays || a.id.localeCompare(b.id));
    case "rating_desc":
      return copy.sort((a, b) => b.rating - a.rating || b.learners - a.learners || a.id.localeCompare(b.id));
    case "sla_asc":
      return copy.sort((a, b) => a.deliveryDays - b.deliveryDays || a.askCents - b.askCents || a.id.localeCompare(b.id));
    case "featured":
    default:
      return copy;
  }
}

/**
 * Filter, sort, and paginate SkillForge courses with catalog-wide facets.
 */
export function queryCourses({
  group = "",
  license = "",
  difficulty = "",
  query = "",
  sort = "featured",
  page = 1,
  pageSize = 8,
} = {}) {
  const normGroup = normalizeGroupName(group);
  const licFilter = String(license || "").trim().toLowerCase();
  const diffFilter = String(difficulty || "").trim().toLowerCase();
  const q = String(query || "").trim().toLowerCase();

  const filtered = COURSES.filter((course) => {
    if (normGroup && course.group !== normGroup) return false;
    if (licFilter && licFilter !== "all" && !course.license.toLowerCase().includes(licFilter)) return false;
    if (diffFilter && diffFilter !== "all" && course.difficulty.toLowerCase() !== diffFilter) return false;
    if (q) {
      const haystack = [
        course.id,
        course.slug,
        course.title,
        course.category,
        course.group,
        course.excerpt,
        course.license,
        course.difficulty,
        ...course.prerequisites,
        ...course.syllabusHighlights,
        ...course.syllabusModules.map((m) => m.title),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sorted = sortCourses(filtered, sort);
  const safePageSize = Math.max(1, Math.min(50, Math.trunc(Number(pageSize) || 8)));
  const total = sorted.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / safePageSize);
  const safePage = Math.max(1, Math.trunc(Number(page) || 1));
  const start = (safePage - 1) * safePageSize;

  return {
    items: sorted.slice(start, start + safePageSize),
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    hasMore: safePage < totalPages,
    facets: buildFacets(COURSES),
  };
}
