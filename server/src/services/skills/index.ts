import { prisma } from "../../lib/prisma.js";
import { SkillIndex, normKey, plausibleSkillToken, titleCaseSkill, type ParsedSkill } from "./normalizer.js";
import { COMPETENCY_NORMALIZATION_VERSION } from "../competency/types.js";

let cached: SkillIndex | null = null;

export async function getSkillIndex(force = false): Promise<SkillIndex> {
  if (cached && !force) return cached;
  const [skills, relations] = await Promise.all([
    prisma.skill.findMany({ select: { id: true, name: true, parentId: true, category: true, aliases: true } }),
    prisma.skillRelation.findMany({ select: { fromId: true, toId: true, weight: true } }),
  ]);
  cached = new SkillIndex(skills, relations);
  return cached;
}

export function invalidateSkillIndex() {
  cached = null;
}

export type ResolvedSkill = {
  skillId: string;
  /** null = sheet omitted proficiency; 0 = E0; never invent a default */
  proficiency?: number | null;
  years?: number;
  raw: string;
  created: boolean;
  proficiencyCode?: string | null;
  proficiencyFramework?: string | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
  experienceOperator?: string;
  experienceRaw?: string | null;
  category?: string;
  originalName?: string;
  sourceColumn?: string | null;
  conflicts?: ParsedSkill[];
  normalizationVersion?: string;
};

/** Per-import context so newly created skills are reused without rebuilding the index each time. */
export type ResolveContext = { created: Map<string, string>; newSkills: number };
export const newResolveContext = (): ResolveContext => ({ created: new Map(), newSkills: 0 });

function betterSkill(a: ParsedSkill, b: ParsedSkill): ParsedSkill {
  const la = a.proficiency ?? -1;
  const lb = b.proficiency ?? -1;
  if (lb !== la) return lb > la ? b : a;
  if (a.category === "PRIMARY" && b.category !== "PRIMARY") return a;
  if (b.category === "PRIMARY" && a.category !== "PRIMARY") return b;
  return a;
}

/**
 * Resolve parsed tokens to skill ids, creating unknown-but-plausible skills (flagged needsReview)
 * so nothing a sheet says is silently dropped.
 *
 * Duplicate competencies collapse to one match row (highest proficiency wins) while conflicts are retained on `conflicts`.
 */
export async function resolveTokens(
  tokens: ParsedSkill[],
  ctx: ResolveContext = newResolveContext(),
  createUnknown = true,
): Promise<{ resolved: ResolvedSkill[]; unknown: string[] }> {
  const index = await getSkillIndex();
  const resolved: ResolvedSkill[] = [];
  const unknown: string[] = [];
  const byId = new Map<string, { chosen: ParsedSkill; conflicts: ParsedSkill[]; created: boolean }>();

  for (const t of tokens) {
    let id = index.resolve(t.token);
    let created = false;
    if (!id) {
      if (!createUnknown || !plausibleSkillToken(t.token)) {
        unknown.push(t.token);
        continue;
      }
      const name = titleCaseSkill(t.token);
      const key = normKey(name);
      id = ctx.created.get(key) ?? null;
      if (!id) {
        const row = await prisma.skill.upsert({
          where: { key },
          update: {},
          create: { name, key, category: "Uncategorized", aliases: [], needsReview: true },
        });
        id = row.id;
        ctx.created.set(key, id);
        ctx.newSkills += 1;
        created = true;
      }
    }
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, { chosen: t, conflicts: [], created });
      continue;
    }
    const winner = betterSkill(prev.chosen, t);
    const loser = winner === prev.chosen ? t : prev.chosen;
    const codes = new Set([prev.chosen.proficiencyCode ?? "∅", t.proficiencyCode ?? "∅"]);
    const conflicts = codes.size > 1 ? [...prev.conflicts, loser] : prev.conflicts;
    byId.set(id, { chosen: winner, conflicts, created: prev.created || created });
  }

  for (const [skillId, row] of byId) {
    const t = row.chosen;
    resolved.push({
      skillId,
      proficiency: t.proficiency,
      years: t.years ?? t.experienceMin ?? undefined,
      raw: t.raw,
      created: row.created,
      proficiencyCode: t.proficiencyCode,
      proficiencyFramework: t.proficiencyFramework,
      experienceMin: t.experienceMin ?? t.years ?? null,
      experienceMax: t.experienceMax ?? null,
      experienceOperator: t.experienceOperator,
      experienceRaw: t.experienceRaw,
      category: t.category,
      originalName: t.originalName,
      sourceColumn: t.sourceColumn,
      conflicts: row.conflicts,
      normalizationVersion: COMPETENCY_NORMALIZATION_VERSION,
    });
  }
  return { resolved, unknown };
}
