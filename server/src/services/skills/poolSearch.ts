/**
 * Talent-pool skill box. "Python, Dynatrace" means a person must hold every named skill.
 * "Dynatrace E3" counts that skill at E3 or above.
 */
import type { Prisma } from "../../generated/prisma/client.js";
import type { SkillIndex } from "./normalizer.js";

export function skillPhrases(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of input.split(/[,;]+/)) {
    const phrase = part.trim();
    const key = phrase.toLowerCase();
    if (phrase.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push(phrase);
    if (out.length === 8) break;
  }
  return out;
}

function bandOf(name: string): { base: string; level: number | null } {
  const key = name.toLowerCase().replace(/[^a-z0-9+.]+/g, " ").replace(/\s+/g, " ").trim();
  const band = /\be\s*([1-5])\b/.exec(key);
  const base = key.replace(/\be\s*[1-5]\b/g, " ").replace(/\s+/g, " ").trim();
  return { base, level: band ? Number(band[1]) : null };
}

/** True when this held skill is one of the reasons the person matched the phrase. */
export function holdsPhrase(name: string, proficiency: number | null, phrase: string, index: SkillIndex): boolean {
  const asked = bandOf(phrase);
  const held = bandOf(name);
  const level =
    held.level ??
    (proficiency != null && proficiency >= 0 && proficiency <= 5 ? Math.round(proficiency) : 3);
  if (asked.base && held.base === asked.base) return asked.level == null || level >= asked.level;
  const direct = index.resolve(phrase) ?? (asked.base ? index.resolve(asked.base) : null);
  const heldId = index.resolve(name);
  if (!direct || !heldId) return false;
  if (heldId !== direct && !index.descendants(direct).has(heldId)) return false;
  return asked.level == null || level >= asked.level;
}

/** A requirement asks for the phrase when its skill is that base at the asked level or above. */
export function asksPhrase(name: string, minProficiency: number | null, phrase: string, index: SkillIndex): boolean {
  const asked = bandOf(phrase);
  const held = bandOf(name);
  if (asked.level != null && held.level == null && (minProficiency == null || minProficiency < asked.level)) return false;
  return holdsPhrase(name, minProficiency ?? 3, phrase, index);
}

type SkillTargets = { namedLevel: string[]; storedLevel: string[]; askedLevel: number | null };

function skillTargets(phrase: string, index: SkillIndex): SkillTargets {
  const asked = bandOf(phrase);
  const seeds = new Set<string>();
  const direct = index.resolve(phrase) ?? (asked.base ? index.resolve(asked.base) : null);
  if (direct) {
    seeds.add(direct);
    for (const child of index.descendants(direct)) seeds.add(child);
  }
  for (const meta of index.meta.values()) {
    const held = bandOf(meta.name);
    if (asked.base && held.base === asked.base) seeds.add(meta.id);
  }
  const namedLevel: string[] = [];
  const storedLevel: string[] = [];
  for (const id of seeds) {
    const meta = index.meta.get(id);
    if (!meta) continue;
    const held = bandOf(meta.name);
    if (asked.level == null || (held.level != null && held.level >= asked.level)) namedLevel.push(id);
    else if (held.level == null) storedLevel.push(id);
  }
  return { namedLevel, storedLevel, askedLevel: asked.level };
}

/** One skill phrase becomes a filter. Several phrases are combined with AND by the caller. */
export function skillClause(phrase: string, index: SkillIndex): Prisma.ProfileWhereInput {
  const { namedLevel, storedLevel, askedLevel } = skillTargets(phrase, index);
  const ors: Prisma.ProfileSkillWhereInput[] = [];
  if (namedLevel.length) ors.push({ skillId: { in: namedLevel } });
  if (askedLevel != null && storedLevel.length) ors.push({ skillId: { in: storedLevel }, proficiency: { gte: askedLevel } });
  if (!ors.length) return { OR: [{ skillsRaw: { contains: phrase, mode: "insensitive" } }, { primarySkillRaw: { contains: phrase, mode: "insensitive" } }] };
  return { skills: { some: ors.length === 1 ? ors[0] : { OR: ors } } };
}

/**
 * One piece of the Demand search. An RGS id, role, account, place, or skill can match it.
 * A skill matches at the asked level or above, on the mandatory or the desired list.
 */
export function requirementPhraseClause(phrase: string, index: SkillIndex): Prisma.RequirementWhereInput {
  const { namedLevel, storedLevel, askedLevel } = skillTargets(phrase, index);
  const ors: Prisma.RequirementWhereInput[] = [
    { rgsId: { contains: phrase, mode: "insensitive" } },
    { title: { contains: phrase, mode: "insensitive" } },
    { account: { contains: phrase, mode: "insensitive" } },
    { location: { contains: phrase, mode: "insensitive" } },
    { mandatorySkillsRaw: { contains: phrase, mode: "insensitive" } },
    { desiredSkillsRaw: { contains: phrase, mode: "insensitive" } },
    { raw: { path: ["Request Id"], string_contains: phrase } },
  ];
  const skillOrs: Prisma.RequirementSkillWhereInput[] = [];
  if (namedLevel.length) skillOrs.push({ skillId: { in: namedLevel } });
  if (askedLevel != null && storedLevel.length) skillOrs.push({ skillId: { in: storedLevel }, minProficiency: { gte: askedLevel } });
  if (skillOrs.length) ors.push({ skills: { some: skillOrs.length === 1 ? skillOrs[0] : { OR: skillOrs } } });
  return { OR: ors };
}
