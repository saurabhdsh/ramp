/**
 * From server/: node --import tsx src/scripts/benchmarkMatching.ts [employees] [requests] [sample]
 * CPU-only synthetic rematch. No database, environment configuration or persistence.
 */
import { deepStrictEqual } from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  DEFAULT_CONFIG, matchProfile, rankMatches,
  type MatchOutcome, type ProfileInput, type RequirementInput,
} from "../services/matching/engine.js";
import { IndexedMatcher } from "../services/matching/indexed.js";
import { SkillIndex } from "../services/skills/normalizer.js";

const [employees = 14_428, requestCount = 5_160, sampleSize = Math.min(12, requestCount)] = process.argv.slice(2).map(Number);
if (![employees, requestCount, sampleSize].every(n => Number.isSafeInteger(n) && n > 0) || sampleSize > requestCount) {
  throw new Error("Expected positive integers: [employees] [requests] [sample <= requests]");
}
const now = new Date("2026-04-01T00:00:00Z");
const day = (offset: number) => new Date(now.getTime() + offset * 86_400_000);
const limit = 50;
const seed = 20260401;
let state = seed;
function randomInt(size: number) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * size);
}
const pick = <T>(items: readonly T[]) => items[randomInt(items.length)];

// Cluster skills by specialty so multi-skill requests aren't independent draws
// from the entire catalog. Shared skills produce much wider posting lists.
const families = Array.from({ length: 256 }, (_, i) => {
  const prefix = `Platform ${i}`;
  return [prefix, `${prefix} API`, `${prefix} SDK`, `${prefix} Ops`, `${prefix} Admin`,
    `${prefix} Data`, `${prefix} Data E2`, `${prefix} Data E4`];
});
const shared = Array.from({ length: 48 }, (_, i) => `Tool ${i}`);
const skill = (id: string, parentId: string | null = null) => ({ id, name: id, parentId, category: "Synthetic", aliases: [] });
const index = new SkillIndex([
  ...families.flatMap(f => [
    skill(f[0]), skill(f[1], f[0]), skill(f[2], f[1]), ...f.slice(3).map(id => skill(id)),
  ]),
  ...shared.map(id => skill(id)),
], families.map(f => ({ fromId: f[3], toId: f[4], weight: 0.5 })));

const cities = ["Bengaluru", "Pune", "Chennai", "Noida", "Hyderabad", "Gurgaon", "Dallas"];
const grades = ["C1", "C2", "C3A", "C3B", "C4"];
const country = (city: string) => city === "Dallas" ? "USA" : "India";
function makeProfile(i: number): ProfileInput {
  const id = `p${i}`;
  const family = pick(families);
  const held = new Set<string>();
  while (held.size < 3) held.add(pick(family));
  while (held.size < 4) held.add(pick(pick(families)));
  held.add(pick(shared));
  const location = pick(cities);
  const status = pick(["BENCH", "BENCH", "BENCH", "RELEASING", "ALLOCATED"] as const);
  return {
    id, employeeId: id, name: id, grade: pick(grades), designation: null,
    totalExperience: 2 + randomInt(12), experienceMax: null, location, country: country(location),
    status, availableFrom: status === "BENCH" ? null : day(randomInt(100)), isActive: true, engagements: [],
    skills: new Map([...held].map((key, j) => [key, {
      proficiency: pick([null, 1, 2, 3, 4, 5]), years: randomInt(6), isPrimary: j === 0,
    }])),
  };
}

// Every 12-request block, including the default comparison sample, has the same mix.
function makeRequest(i: number): RequirementInput {
  const f = pick(families);
  const kind = i % 12;
  const first = kind < 6 ? [pick(shared), f[1], f[0], f[6], f[3], f[2]][kind] : pick(f);
  const skills: RequirementInput["skills"] = [
    { skillId: first, importance: kind === 1 ? "DESIRED" : "MANDATORY", minProficiency: pick([null, null, 2, 3]) },
  ];
  if (kind >= 6) skills.push({ skillId: pick(f.filter(id => id !== first)), importance: "MANDATORY", minProficiency: null });
  if (kind >= 2) skills.push({ skillId: pick(shared), importance: "DESIRED", minProficiency: null });
  const location = pick(cities);
  const minExperience = 2 + randomInt(7);
  return {
    id: `r${i}`, rgsId: `R${i}`, title: first, skills, grade: pick(grades),
    location, country: country(location), workMode: randomInt(5) === 0 ? "Remote" : "Office",
    minExperience, maxExperience: minExperience + 4, startDate: day(randomInt(90)),
  };
}

const pool = Array.from({ length: employees }, (_, i) => makeProfile(i));
const byId = new Map(pool.map(p => [p.id, p]));
const requests = Array.from({ length: requestCount }, (_, i) => makeRequest(i));
const sample = requests.slice(0, sampleSize);
const build = () => new IndexedMatcher(pool, index, DEFAULT_CONFIG, now);
function exhaustive(req: RequirementInput) {
  const counts = { EXACT: 0, STRONG: 0, PARTIAL: 0, STRETCH: 0 };
  const outcomes: MatchOutcome[] = [];
  for (const p of pool) {
    const outcome = matchProfile(req, p, index, DEFAULT_CONFIG, now);
    if (!outcome) continue;
    counts[outcome.tier]++;
    outcomes.push(outcome);
  }
  return { counts, top: rankMatches(outcomes, byId).slice(0, limit) };
}

function time<T>(run: () => T) {
  const start = performance.now();
  const value = run();
  return { value, ms: performance.now() - start };
}

console.log(`Synthetic CPU-only rematch: ${employees} employees × ${requestCount} requests, seed ${seed}, DEFAULT_CONFIG, top ${limit}.`);
console.log(`Uniform ${families.length} specialties with hierarchy, related pairs and bands; 3 specialty + 1 random + 1 of ${shared.length} shared skills per employee.`);
console.log("Active pool: ~60% bench, 20% releasing, 20% allocated; no engagements. Seven cities, ~20% remote requests.");
console.log("Per 12 requests: 1 shared, 1 desired-only, 4 single and 6 dual mandatory specialty asks; last 10 also have a desired tool.");

// Warm both paths; use fresh matchers for the sample and the quarter so the
// verification run cannot pre-populate either measured matcher's credit cache.
const warmup = makeRequest(requestCount);
exhaustive(warmup);
build().match(warmup, limit);
const baseline = time(() => sample.map(exhaustive));
const sampleMatcher = time(build);
const indexed = time(() => sample.map(req => sampleMatcher.value.match(req, limit)));
let sampleEvaluated = 0;
indexed.value.forEach(({ counts, top, evaluated }, i) => {
  deepStrictEqual({ counts, top }, baseline.value[i], `Mismatch on ${sample[i].id}`);
  sampleEvaluated += evaluated;
});
const sampleMs = sampleMatcher.ms + indexed.ms;
console.log(`Parity passed: all tier counts and ordered top ${limit} for ${sampleSize} requests.`);
console.log(`Sample exhaustive: ${baseline.ms.toFixed(1)} ms, ${employees * sampleSize} evaluations.`);
console.log(`Sample indexed: ${sampleMs.toFixed(1)} ms including build, ${sampleEvaluated} evaluations, ${(baseline.ms / sampleMs).toFixed(2)}× speedup.`);

const matcher = time(build);
const quarter = time(() => {
  let evaluated = 0;
  let returned = 0;
  let matched = 0;
  for (const req of requests) {
    const { counts, top, evaluated: n } = matcher.value.match(req, limit);
    evaluated += n;
    returned += top.length;
    matched += counts.EXACT + counts.STRONG + counts.PARTIAL + counts.STRETCH;
  }
  return { evaluated, returned, matched };
});
const { evaluated, returned, matched } = quarter.value;
const totalMs = matcher.ms + quarter.ms;
const pairs = employees * requestCount;
console.log(`Full indexed: ${matcher.ms.toFixed(1)} ms build + ${quarter.ms.toFixed(1)} ms matching = ${totalMs.toFixed(1)} ms, ${(requestCount * 1000 / totalMs).toFixed(1)} requests/s.`);
console.log(`${evaluated} / ${pairs} profile evaluations (${(100 * (1 - evaluated / pairs)).toFixed(2)}% skipped); ${matched} matches, ${returned} top results.`);
console.log("Excludes data generation, DB reads/writes and worker overhead. Evaluations count profile scoring calls, not skill lookups.");
