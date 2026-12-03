import { Router } from "express";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { audit } from "../lib/audit.js";
import { aiEnabled } from "../config/env.js";
import { providerLabel } from "../services/ai/provider.js";
import { ask } from "../services/ask/askService.js";
import { askUsesOpenAI, setAskUsesOpenAI } from "../services/settings/index.js";

export const askRouter = Router();

askRouter.get(
  "/mode",
  requirePermission("ask:use"),
  h(async (_req, res) => {
    const enabled = await askUsesOpenAI();
    const keyReady = aiEnabled();
    res.json({ enabled, active: enabled && keyReady, keyReady, provider: keyReady ? providerLabel() : "local" });
  }),
);

askRouter.put(
  "/mode",
  requirePermission("settings:write"),
  validate(z.object({ enabled: z.boolean() })),
  h(async (req, res) => {
    await setAskUsesOpenAI(req.body.enabled);
    await audit(req.user!.id, "settings.ask", "Setting", "ask.openai", { enabled: req.body.enabled });
    const keyReady = aiEnabled();
    res.json({ enabled: req.body.enabled, active: req.body.enabled && keyReady, keyReady, provider: keyReady ? providerLabel() : "local" });
  }),
);

askRouter.post(
  "/",
  requirePermission("ask:use"),
  validate(z.object({ question: z.string().trim().min(2).max(1000) })),
  h(async (req, res) => {
    res.json(await ask(req.body.question, req.user!.id));
  }),
);

askRouter.get(
  "/history",
  requirePermission("ask:use"),
  h(async (req, res) => {
    const rows = await prisma.askLog.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { id: true, question: true, createdAt: true },
    });
    res.json(rows);
  }),
);
