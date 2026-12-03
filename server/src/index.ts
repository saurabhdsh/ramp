import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";

const app = createApp();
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
