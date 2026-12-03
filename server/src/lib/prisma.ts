import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

// Prisma 7: Rust-free client over the node-postgres driver adapter.
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL, max: 10 });
export const prisma = new PrismaClient({ adapter });
