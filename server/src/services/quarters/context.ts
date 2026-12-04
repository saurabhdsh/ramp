import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma } from "../../generated/prisma/client.js";

const store = new AsyncLocalStorage<string>();

export function runInQuarter<T>(quarterId: string, fn: () => T): T {
  return store.run(quarterId, fn);
}

export function activeQuarterId(): string | null {
  return store.getStore() ?? null;
}

export function qReq(where: Prisma.RequirementWhereInput = {}): Prisma.RequirementWhereInput {
  const quarterId = activeQuarterId();
  return quarterId ? { ...where, quarterId } : where;
}

export function qProf(where: Prisma.ProfileWhereInput = {}): Prisma.ProfileWhereInput {
  const quarterId = activeQuarterId();
  return quarterId ? { ...where, quarterId } : where;
}
