import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

// Prisma 7: Rust-free client over the node-postgres driver adapter.
// Rematch writes one transaction per RGS; keep enough headroom for progress
// updates and UI polls so we do not hit "Unable to start a transaction".
const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  max: env.DATABASE_POOL_MAX,
});
export const prisma = new PrismaClient({ adapter });
