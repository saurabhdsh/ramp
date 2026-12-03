import { rematch } from "../services/matching/service.js";
import { prisma } from "../lib/prisma.js";

rematch()
  .then((r) => console.log(JSON.stringify(r)))
  .finally(() => prisma.$disconnect());
