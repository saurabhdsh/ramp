import { prisma } from "../../lib/prisma.js";
import { SkillIndex, normKey, plausibleSkillToken, titleCaseSkill, type ParsedSkill } from "./normalizer.js";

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

export type ResolvedSkill = { skillId: string; proficiency?: number; years?: number; raw: string; created: boolean };

/** Per-import context so newly created skills are reused without rebuilding the index each time. */
export type ResolveContext = { created: Map<string, string>; newSkills: number };
export const newResolveContext = (): ResolveContext => ({ created: new Map(), newSkills: 0 });

/**
 * Resolve parsed tokens to skill ids, creating unknown-but-plausible skills (flagged needsReview)
 * so nothing a sheet says is silently dropped.
 */
export async function resolveTokens(
  tokens: ParsedSkill[],
  ctx: ResolveContext = newResolveContext(),
  createUnknown = true,
): Promise<{ resolved: ResolvedSkill[]; unknown: string[] }> {
  const index = await getSkillIndex();
  const resolved: ResolvedSkill[] = [];
  const unknown: string[] = [];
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
    if (!resolved.some((r) => r.skillId === id)) {
      resolved.push({ skillId: id, proficiency: t.proficiency, years: t.years, raw: t.raw, created });
    }
  }
  return { resolved, unknown };
}
