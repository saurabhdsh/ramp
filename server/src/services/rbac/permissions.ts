import type { Role } from "../../generated/prisma/client.js";

export const PERMISSIONS = [
  "dashboard:read",
  "requirement:read",
  "requirement:write",
  "profile:read",
  "profile:write",
  "match:run",
  "pipeline:write",
  "import:write",
  "ask:use",
  "export:read",
  "skill:write",
  "allocation:run",
  "settings:write",
  "user:manage",
  "audit:read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = new Set<Permission>(PERMISSIONS);
const READ: Permission[] = ["dashboard:read", "requirement:read", "profile:read", "ask:use", "export:read"];

const MATRIX: Record<Role, Set<Permission>> = {
  SUPER_ADMIN: ALL,
  ADMIN: new Set(PERMISSIONS.filter((p) => p !== "settings:write")),
  RMG_MANAGER: new Set<Permission>([
    ...READ,
    "requirement:write",
    "profile:write",
    "match:run",
    "pipeline:write",
    "import:write",
    "skill:write",
    "allocation:run",
    "audit:read",
  ]),
  RMG_ANALYST: new Set<Permission>([...READ, "match:run", "pipeline:write", "import:write"]),
  VIEWER: new Set<Permission>(READ),
};

export function can(role: Role, perm: Permission) {
  return MATRIX[role]?.has(perm) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return [...(MATRIX[role] ?? [])];
}
