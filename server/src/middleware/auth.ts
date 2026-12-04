import type { NextFunction, Request, Response } from "express";
import type { Role } from "../generated/prisma/client.js";
import { verifyAccess } from "../services/auth/authService.js";
import { can, type Permission } from "../services/rbac/permissions.js";
import { forbidden, unauthorized } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";

export type AuthUser = { id: string; email: string; name: string; role: Role };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      quarterId?: string;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!token) throw unauthorized();
    const claims = verifyAccess(token);
    const user = await prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user || !user.isActive) throw unauthorized("Account disabled");
    req.user = { id: user.id, email: user.email, name: user.name, role: user.role };
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(...perms: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!perms.some((p) => can(req.user!.role, p))) return next(forbidden());
    next();
  };
}
