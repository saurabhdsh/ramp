import { Router } from "express";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { qProf, qReq } from "../services/quarters/context.js";

export const searchRouter = Router();

searchRouter.get(
  "/",
  h(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    if (q.length < 2) return res.json({ requirements: [], profiles: [] });
    const [requirements, profiles] = await Promise.all([
      prisma.requirement.findMany({
        where: qReq({ OR: [{ rgsId: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }, { account: { contains: q, mode: "insensitive" } }] }),
        select: { id: true, rgsId: true, title: true, account: true },
        take: 6,
      }),
      prisma.profile.findMany({
        where: qProf({ OR: [{ employeeId: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] }),
        select: { id: true, employeeId: true, name: true, designation: true },
        take: 6,
      }),
    ]);
    res.json({ requirements, profiles });
  }),
);
