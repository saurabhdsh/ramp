import { Router } from "express";
import { z } from "zod";
import { h } from "../lib/http.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { createQuarter, listQuarters } from "../services/quarters/service.js";

export const quartersRouter = Router();

quartersRouter.get(
  "/",
  h(async (req, res) => {
    res.json(await listQuarters(req.quarterId!));
  }),
);

const createBody = z.object({
  label: z.string().max(20).optional(),
  fiscalYear: z.coerce.number().int().optional(),
  quarter: z.coerce.number().int().min(1).max(4).optional(),
});

quartersRouter.post(
  "/",
  requirePermission("import:write"),
  validate(createBody),
  h(async (req, res) => {
    const quarter = await createQuarter(req.body);
    res.status(201).json(quarter);
  }),
);
