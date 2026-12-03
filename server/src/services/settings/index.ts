import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { DEFAULT_CONFIG, type MatchConfig } from "../matching/engine.js";
import { DEFAULT_SOP, type SopDocument } from "../matching/sop.js";

const KEY = "match.config";

export async function getMatchConfig(): Promise<MatchConfig> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  const v = (row?.value ?? {}) as Partial<MatchConfig>;
  return {
    ...DEFAULT_CONFIG,
    ...v,
    weights: { ...DEFAULT_CONFIG.weights, ...(v.weights ?? {}) },
    thresholds: { ...DEFAULT_CONFIG.thresholds, ...(v.thresholds ?? {}) },
    sop: { ...DEFAULT_SOP, ...(v.sop ?? {}) },
    sopDocument: (v.sopDocument ?? null) as SopDocument | null,
  };
}

export async function saveMatchConfig(next: MatchConfig) {
  await prisma.setting.upsert({
    where: { key: KEY },
    update: { value: next as unknown as Prisma.InputJsonValue },
    create: { key: KEY, value: next as unknown as Prisma.InputJsonValue },
  });
}

const ASK_KEY = "ask.openai";

/** Ask stays on the VM unless an admin has turned this on. Default is off. */
export async function askUsesOpenAI(): Promise<boolean> {
  const row = await prisma.setting.findUnique({ where: { key: ASK_KEY } });
  const value = row?.value as { enabled?: boolean } | null;
  return value?.enabled === true;
}

export async function setAskUsesOpenAI(enabled: boolean) {
  await prisma.setting.upsert({
    where: { key: ASK_KEY },
    update: { value: { enabled } },
    create: { key: ASK_KEY, value: { enabled } },
  });
}
