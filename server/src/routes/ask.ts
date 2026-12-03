import { Router } from "express";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { ask } from "../services/ask/askService.js";

export const askRouter = Router();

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
