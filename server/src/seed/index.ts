/**
 * Idempotent seed: users, skill taxonomy, default match settings, and (optionally) the sample
 * RGS + talent pool sheets from /samples so a fresh install is demo-ready.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { hashPassword } from "../services/auth/authService.js";
import { TAXONOMY, RELATIONS } from "../services/skills/taxonomy.js";
import { normKey } from "../services/skills/normalizer.js";
import { DEFAULT_CONFIG } from "../services/matching/engine.js";
import { invalidateSkillIndex } from "../services/skills/index.js";
import { commitImport } from "../services/ingest/importer.js";
import { dataWasCleared } from "../services/settings/index.js";

async function seedUsers() {
  const users: { email: string; name: string; role: "SUPER_ADMIN" | "RMG_MANAGER" | "RMG_ANALYST" | "VIEWER"; password: string }[] = [
    { email: env.SEED_SUPERADMIN_EMAIL, name: "RAMP Admin", role: "SUPER_ADMIN", password: env.SEED_SUPERADMIN_PASSWORD },
    { email: "rmg.manager@ramp.local", name: "Priya Menon", role: "RMG_MANAGER", password: "Manager@12345" },
    { email: "rmg.analyst@ramp.local", name: "Arjun Iyer", role: "RMG_ANALYST", password: "Analyst@12345" },
    { email: "delivery.viewer@ramp.local", name: "Delivery Viewer", role: "VIEWER", password: "Viewer@12345" },
  ];
  for (const u of users) {
    const exists = await prisma.user.findUnique({ where: { email: u.email } });
    if (!exists) await prisma.user.create({ data: { email: u.email, name: u.name, role: u.role, passwordHash: await hashPassword(u.password) } });
  }
}

async function seedTaxonomy() {
  const ids = new Map<string, string>();
  for (const [name, category, aliases] of TAXONOMY) {
    const s = await prisma.skill.upsert({
      where: { key: normKey(name) },
      update: { category, aliases: [...new Set(aliases.map((a) => a.toLowerCase()))] },
      create: { name, key: normKey(name), category, aliases: [...new Set(aliases.map((a) => a.toLowerCase()))] },
    });
    ids.set(name, s.id);
  }
  for (const [name, , , parent] of TAXONOMY) {
    if (parent && ids.has(parent)) await prisma.skill.update({ where: { id: ids.get(name)! }, data: { parentId: ids.get(parent)! } });
  }
  for (const [a, b, w] of RELATIONS) {
    const fa = ids.get(a);
    const fb = ids.get(b);
    if (!fa || !fb) {
      console.warn(`relation skipped: ${a} ↔ ${b}`);
      continue;
    }
    for (const [x, y] of [[fa, fb], [fb, fa]]) {
      await prisma.skillRelation.upsert({ where: { fromId_toId: { fromId: x, toId: y } }, update: { weight: w }, create: { fromId: x, toId: y, weight: w } });
    }
  }
  invalidateSkillIndex();
}

async function seedSettings() {
  const exists = await prisma.setting.findUnique({ where: { key: "match.config" } });
  if (!exists) await prisma.setting.create({ data: { key: "match.config", value: DEFAULT_CONFIG as unknown as Prisma.InputJsonValue } });
}

async function seedSamples() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.resolve(here, "../../../samples"), path.resolve(here, "../../samples"), "/app/samples"];
  const dir = candidates.find((d) => fs.existsSync(d));
  if (!dir) return console.warn("samples folder not found; skipping sample data");
  if (await dataWasCleared()) return console.log("imported data was cleared; sample sheets stay out");
  if ((await prisma.profile.count()) > 0) return console.log("pool already populated; skipping samples");
  const admin = await prisma.user.findUnique({ where: { email: env.SEED_SUPERADMIN_EMAIL } });
  for (const [kind, file] of [["POOL", "Talent_Pool_Sample.xlsx"], ["RGS", "RGS_Open_Requirements_Sample.xlsx"]] as const) {
    const p = path.join(dir, file);
    if (!fs.existsSync(p)) continue;
    const r = await commitImport({ kind, buffer: fs.readFileSync(p), fileName: file, actorId: admin?.id });
    console.log(`${kind}: +${r.batch.inserted} ~${r.batch.updated} ✗${r.batch.failed}`);
  }
}

async function main() {
  await seedUsers();
  await seedTaxonomy();
  await seedSettings();
  if (env.SEED_SAMPLE_DATA) await seedSamples();
  console.log("seed complete");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
