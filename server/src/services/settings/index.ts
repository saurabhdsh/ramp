import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { DEFAULT_CONFIG, DEFAULT_NO_FIT_RECOVERY, type MatchConfig, type NoFitRecovery } from "../matching/engine.js";
import { DEFAULT_SOP, type SopDocument } from "../matching/sop.js";

const KEY = "match.config";

export async function getMatchConfig(): Promise<MatchConfig> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  const v = (row?.value ?? {}) as Partial<MatchConfig>;
  const recovery = (v.noFitRecovery ?? {}) as Partial<NoFitRecovery>;
  return {
    ...DEFAULT_CONFIG,
    ...v,
    weights: { ...DEFAULT_CONFIG.weights, ...(v.weights ?? {}) },
    thresholds: { ...DEFAULT_CONFIG.thresholds, ...(v.thresholds ?? {}) },
    sop: { ...DEFAULT_SOP, ...(v.sop ?? {}) },
    sopDocument: (v.sopDocument ?? null) as SopDocument | null,
    noFitRecovery: {
      ...DEFAULT_NO_FIT_RECOVERY,
      ...recovery,
      sop: { ...DEFAULT_NO_FIT_RECOVERY.sop, ...(recovery.sop ?? {}) },
    },
  };
}

export async function saveMatchConfig(next: MatchConfig) {
  await prisma.setting.upsert({
    where: { key: KEY },
    update: { value: next as unknown as Prisma.InputJsonValue },
    create: { key: KEY, value: next as unknown as Prisma.InputJsonValue },
  });
}

const CLEARED_KEY = "data.cleared";

/** Set by Reset. Stops the next server start from loading the sample sheets back in. */
export async function dataWasCleared(): Promise<boolean> {
  const row = await prisma.setting.findUnique({ where: { key: CLEARED_KEY } });
  const value = row?.value as { cleared?: boolean } | null;
  return value?.cleared === true;
}

export async function markDataCleared() {
  await prisma.setting.upsert({
    where: { key: CLEARED_KEY },
    update: { value: { cleared: true } },
    create: { key: CLEARED_KEY, value: { cleared: true } },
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
