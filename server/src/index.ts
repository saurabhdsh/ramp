import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { recoverBackgroundRematches } from "./services/ingest/importer.js";
import { recoverSelectedRematches } from "./services/matching/rematches.js";
import { backfillCurrentSnapshots } from "./services/matching/snapshots.js";

const app = createApp();
await recoverSelectedRematches().catch((err) => logger.error("re-match cleanup failed", { err: String(err) }));
await backfillCurrentSnapshots().catch((err) => logger.error("import snapshot recovery failed", { err: String(err) }));
await recoverBackgroundRematches().catch((err) => logger.error("rematch recovery failed", { err: String(err) }));
const server = app.listen(env.API_PORT, () => logger.info("RAMP API listening", { port: env.API_PORT, ai: env.AI_PROVIDER }));
// A full talent-pool or open-RGS workbook can take several minutes to read and match.
server.requestTimeout = 900_000;
server.headersTimeout = 910_000;
server.timeout = 900_000;

const shutdown = async () => {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
