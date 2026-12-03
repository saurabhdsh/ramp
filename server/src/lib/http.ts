import type { NextFunction, Request, Response } from "express";

/** Wrap an async route so rejected promises reach the error handler. */
export const h =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);
