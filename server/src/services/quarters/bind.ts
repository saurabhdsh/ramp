import type { NextFunction, Request, Response } from "express";
import { runInQuarter } from "./context.js";
import { resolveQuarter } from "./service.js";

export async function bindQuarter(req: Request, _res: Response, next: NextFunction) {
  try {
    const requested = req.header("x-ramp-quarter");
    const quarter = await resolveQuarter(requested);
    req.quarterId = quarter.id;
    runInQuarter(quarter.id, () => next());
  } catch (err) {
    next(err);
  }
}
