import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { env } from "./config/env.js";
import { requireAuth } from "./middleware/auth.js";
import { errorHandler } from "./middleware/error.js";
import { authRouter } from "./routes/auth.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { requirementsRouter } from "./routes/requirements.js";
import { profilesRouter } from "./routes/profiles.js";
import { pipelineRouter } from "./routes/pipeline.js";
import { importsRouter } from "./routes/imports.js";
import { askRouter } from "./routes/ask.js";
import { skillsRouter } from "./routes/skills.js";
import { allocationRouter } from "./routes/allocation.js";
import { adminRouter } from "./routes/admin.js";
import { searchRouter } from "./routes/search.js";
import { quartersRouter } from "./routes/quarters.js";
import { bindQuarter } from "./services/quarters/bind.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: env.APP_URL, credentials: true }));
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser() as unknown as express.RequestHandler);

  const loginLimit = rateLimit({ windowMs: 15 * 60_000, max: 100, standardHeaders: true, message: { error: "Too many sign-in attempts. Try again shortly.", code: "RATE_LIMIT" } });
  const apiLimit = rateLimit({ windowMs: 60_000, max: 900, standardHeaders: true });
  const askLimit = rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, message: { error: "Too many questions in a minute.", code: "RATE_LIMIT" } });

  app.get("/api/health", (_req, res) => res.json({ ok: true, name: "RAMP", time: new Date().toISOString() }));
  app.use("/api/auth/login", loginLimit as unknown as express.RequestHandler);
  app.use("/api/auth", authRouter);

  const api = express.Router();
  api.use(apiLimit as unknown as express.RequestHandler, requireAuth);
  api.use(bindQuarter);
  api.use("/quarters", quartersRouter);
  api.use("/dashboard", dashboardRouter);
  api.use("/requirements", requirementsRouter);
  api.use("/profiles", profilesRouter);
  api.use("/pipeline", pipelineRouter);
  api.use("/imports", importsRouter);
  api.use("/ask", askLimit as unknown as express.RequestHandler, askRouter);
  api.use("/skills", skillsRouter);
  api.use("/allocation", allocationRouter);
  api.use("/admin", adminRouter);
  api.use("/search", searchRouter);
  app.use("/api", api);

  app.use(errorHandler as express.ErrorRequestHandler);
  return app;
}
