import { prisma } from "../../lib/prisma.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { fiscalQuarterContaining, parseQuarterLabel, quarterLabel, quarterSpan, rangeLabel, type FiscalQuarter } from "./period.js";
import { ACTIVE_RGS_STATUSES } from "../matching/service.js";

const Q3_27 = "q3270000-0000-4000-8000-000000000327";

export async function ensureQuarter(part: FiscalQuarter) {
  const label = quarterLabel(part.fiscalYear, part.quarter);
  const span = quarterSpan(part.fiscalYear, part.quarter);
  return prisma.quarter.upsert({
    where: { fiscalYear_quarter: { fiscalYear: part.fiscalYear, quarter: part.quarter } },
    update: {},
    create: {
      ...(part.fiscalYear === 2027 && part.quarter === 3 ? { id: Q3_27 } : {}),
      label,
      fiscalYear: part.fiscalYear,
      quarter: part.quarter,
      startsOn: span.startsOn,
      endsOn: span.endsOn,
    },
  });
}

export async function quarterById(id: string) {
  return prisma.quarter.findUnique({ where: { id } });
}

/** The quarter a request is looking at. A missing header uses the financial quarter that contains today. */
export async function resolveQuarter(requestedId?: string | null) {
  if (requestedId) {
    const chosen = await quarterById(requestedId);
    if (chosen) return chosen;
  }
  const today = fiscalQuarterContaining(new Date());
  const current = await prisma.quarter.findUnique({ where: { fiscalYear_quarter: { fiscalYear: today.fiscalYear, quarter: today.quarter } } });
  if (current) return current;
  const latest = await prisma.quarter.findFirst({ orderBy: [{ fiscalYear: "desc" }, { quarter: "desc" }] });
  if (latest) return latest;
  return ensureQuarter(today);
}

export async function createQuarter(input: { label?: string; fiscalYear?: number; quarter?: number }) {
  const parsed = input.label ? parseQuarterLabel(input.label) : null;
  const fiscalYear = parsed?.fiscalYear ?? (input.fiscalYear != null && input.fiscalYear < 100 ? 2000 + input.fiscalYear : input.fiscalYear);
  const quarter = parsed?.quarter ?? input.quarter;
  if (!fiscalYear || !quarter || quarter < 1 || quarter > 4) throw badRequest("Choose a quarter such as Q4 27");
  const existing = await prisma.quarter.findUnique({ where: { fiscalYear_quarter: { fiscalYear, quarter } } });
  if (existing) return existing;
  return ensureQuarter({ fiscalYear, quarter });
}

export async function listQuarters(selectedId: string) {
  const quarters = await prisma.quarter.findMany({ orderBy: [{ fiscalYear: "asc" }, { quarter: "asc" }] });
  const rows = await Promise.all(
    quarters.map(async (quarter) => {
      const [openRgs, people, rgsImport, poolImport] = await Promise.all([
        prisma.requirement.count({ where: { quarterId: quarter.id, status: { in: [...ACTIVE_RGS_STATUSES] } } }),
        prisma.profile.count({ where: { quarterId: quarter.id, isActive: true } }),
        prisma.importBatch.findFirst({
          where: { quarterId: quarter.id, kind: "RGS" },
          orderBy: { createdAt: "desc" },
          select: { fileName: true, createdAt: true, inserted: true, updated: true, status: true },
        }),
        prisma.importBatch.findFirst({
          where: { quarterId: quarter.id, kind: "POOL" },
          orderBy: { createdAt: "desc" },
          select: { fileName: true, createdAt: true, inserted: true, updated: true, status: true },
        }),
      ]);
      return {
        id: quarter.id,
        label: quarter.label,
        fiscalYear: quarter.fiscalYear,
        quarter: quarter.quarter,
        range: rangeLabel(quarter.fiscalYear, quarter.quarter),
        startsOn: quarter.startsOn,
        endsOn: quarter.endsOn,
        openRgs,
        people,
        rgsImport,
        poolImport,
      };
    }),
  );
  return { selectedId, quarters: rows };
}

export async function requireQuarter(id: string) {
  const quarter = await quarterById(id);
  if (!quarter) throw notFound("Quarter not found");
  return quarter;
}
