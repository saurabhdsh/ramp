import argon2 from "argon2";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { locked, unauthorized } from "../../lib/errors.js";
import type { Role } from "../../generated/prisma/client.js";

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

export const hashPassword = (pw: string) => argon2.hash(pw, { type: argon2.argon2id });

export function signAccess(user: { id: string; role: Role }) {
  return jwt.sign({ sub: user.id, role: user.role }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions["expiresIn"],
  });
}

export function verifyAccess(token: string) {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET) as { sub: string; role: Role };
  } catch {
    throw unauthorized("Session expired");
  }
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export async function issueRefresh(userId: string) {
  const token = jwt.sign({ sub: userId, jti: crypto.randomUUID() }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_TTL as jwt.SignOptions["expiresIn"],
  });
  const decoded = jwt.decode(token) as { exp: number };
  await prisma.refreshToken.create({
    data: { userId, tokenHash: sha(token), expiresAt: new Date(decoded.exp * 1000) },
  });
  return token;
}

export async function rotateRefresh(token: string) {
  let claims: { sub: string };
  try {
    claims = jwt.verify(token, env.JWT_REFRESH_SECRET) as { sub: string };
  } catch {
    throw unauthorized("Refresh expired");
  }
  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: sha(token) } });
  if (!row || row.revokedAt || row.expiresAt < new Date()) {
    // Reuse of a revoked token → revoke the whole family for safety.
    if (row?.revokedAt) await prisma.refreshToken.updateMany({ where: { userId: row.userId }, data: { revokedAt: new Date() } });
    throw unauthorized("Refresh revoked");
  }
  await prisma.refreshToken.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
  const user = await prisma.user.findUnique({ where: { id: claims.sub } });
  if (!user || !user.isActive) throw unauthorized("Account disabled");
  return { user, accessToken: signAccess(user), refreshToken: await issueRefresh(user.id) };
}

export async function revokeRefresh(token: string | undefined) {
  if (!token) return;
  await prisma.refreshToken.updateMany({ where: { tokenHash: sha(token) }, data: { revokedAt: new Date() } });
}

export async function login(emailOrUser: string, password: string) {
  const ident = emailOrUser.trim().toLowerCase();
  const email = ident.includes("@") ? ident : `${ident}@ramp.local`;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) throw unauthorized("Invalid credentials");
  if (user.lockedUntil && user.lockedUntil > new Date()) throw locked("Account locked. Try again in a few minutes.");
  const ok = await argon2.verify(user.passwordHash, password);
  if (!ok) {
    const fails = user.failedLogins + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLogins: fails >= MAX_FAILS ? 0 : fails,
        lockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    throw unauthorized("Invalid credentials");
  }
  await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  return { user, accessToken: signAccess(user), refreshToken: await issueRefresh(user.id) };
}
