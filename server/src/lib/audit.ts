import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";
import { logger } from "./logger.js";

export async function audit(
  actorId: string | undefined,
  action: string,
  entity: string,
  entityId?: string | null,
  meta?: Record<string, unknown>,
) {
  try {
    await prisma.auditEvent.create({
      data: { actorId, action, entity, entityId: entityId ?? undefined, meta: (meta ?? undefined) as Prisma.InputJsonValue },
    });
  } catch (err) {
    logger.warn("audit write failed", { action, err: String(err) });
  }
}
