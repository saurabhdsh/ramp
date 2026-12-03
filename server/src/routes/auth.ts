import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { h } from "../lib/http.js";
import { audit } from "../lib/audit.js";
import { validate } from "../middleware/error.js";
import { requireAuth } from "../middleware/auth.js";
import { login, revokeRefresh, rotateRefresh } from "../services/auth/authService.js";
import { permissionsFor } from "../services/rbac/permissions.js";
import { unauthorized } from "../lib/errors.js";

export const authRouter = Router();
const COOKIE = "ramp_refresh";
const cookieOpts = { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: "lax" as const, path: "/api/auth", maxAge: 7 * 86400_000 };

const publicUser = (u: { id: string; email: string; name: string; role: import("../generated/prisma/client.js").Role }) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  permissions: permissionsFor(u.role),
});

authRouter.post(
  "/login",
  validate(z.object({ email: z.string().min(1), password: z.string().min(1) })),
  h(async (req, res) => {
    const r = await login(req.body.email, req.body.password);
    res.cookie(COOKIE, r.refreshToken, cookieOpts);
    await audit(r.user.id, "auth.login", "User", r.user.id);
    res.json({ accessToken: r.accessToken, user: publicUser(r.user) });
  }),
);

authRouter.post(
  "/refresh",
  h(async (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (!token) throw unauthorized();
    const r = await rotateRefresh(token);
    res.cookie(COOKIE, r.refreshToken, cookieOpts);
    res.json({ accessToken: r.accessToken, user: publicUser(r.user) });
  }),
);

authRouter.post(
  "/logout",
  h(async (req, res) => {
    await revokeRefresh(req.cookies?.[COOKIE]);
    res.clearCookie(COOKIE, { path: "/api/auth" });
    res.status(204).end();
  }),
);

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user!) });
});
