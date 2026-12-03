import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { DEFAULT_CONFIG, type MatchConfig } from "../matching/engine.js";

const KEY = "match.config";

export async function getMatchConfig(): Promise<MatchConfig> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  const v = (row?.value ?? {}) as Partial<MatchConfig>;
  return {
    ...DEFAULT_CONFIG,
    ...v,
    weights: { ...DEFAULT_CONFIG.weights, ...(v.weights ?? {}) },
    thresholds: { ...DEFAULT_CONFIG.thresholds, ...(v.thresholds ?? {}) },
  };
}

export async function saveMatchConfig(next: MatchConfig) {
  await prisma.setting.upsert({
    where: { key: KEY },
    update: { value: next as unknown as Prisma.InputJsonValue },
    create: { key: KEY, value: next as unknown as Prisma.InputJsonValue },
  });
}
