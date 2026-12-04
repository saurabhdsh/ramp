/** Financial year starts in April. Q3 27 is October–December 2026. */

export type FiscalQuarter = { fiscalYear: number; quarter: number };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function quarterLabel(fiscalYear: number, quarter: number): string {
  const yy = String(fiscalYear).slice(-2);
  return `Q${quarter} ${yy}`;
}

export function quarterSpan(fiscalYear: number, quarter: number): { startsOn: Date; endsOn: Date } {
  const startYear = fiscalYear - 1;
  if (quarter === 1) return { startsOn: new Date(Date.UTC(startYear, 3, 1)), endsOn: new Date(Date.UTC(startYear, 5, 30, 23, 59, 59)) };
  if (quarter === 2) return { startsOn: new Date(Date.UTC(startYear, 6, 1)), endsOn: new Date(Date.UTC(startYear, 8, 30, 23, 59, 59)) };
  if (quarter === 3) return { startsOn: new Date(Date.UTC(startYear, 9, 1)), endsOn: new Date(Date.UTC(startYear, 11, 31, 23, 59, 59)) };
  return { startsOn: new Date(Date.UTC(fiscalYear, 0, 1)), endsOn: new Date(Date.UTC(fiscalYear, 2, 31, 23, 59, 59)) };
}

export function rangeLabel(fiscalYear: number, quarter: number): string {
  const { startsOn, endsOn } = quarterSpan(fiscalYear, quarter);
  return `${MONTHS[startsOn.getUTCMonth()]} ${startsOn.getUTCFullYear()} – ${MONTHS[endsOn.getUTCMonth()]} ${endsOn.getUTCFullYear()}`;
}

/** The financial quarter that contains this instant. */
export function fiscalQuarterContaining(date: Date): FiscalQuarter {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (month >= 3 && month <= 5) return { fiscalYear: year + 1, quarter: 1 };
  if (month >= 6 && month <= 8) return { fiscalYear: year + 1, quarter: 2 };
  if (month >= 9) return { fiscalYear: year + 1, quarter: 3 };
  return { fiscalYear: year, quarter: 4 };
}

/** "Q3 27", "Q3 FY27", and "Q3 2027" are the same quarter. */
export function parseQuarterLabel(input: string): FiscalQuarter | null {
  const match = /^\s*q\s*([1-4])\s*(?:fy\s*)?(\d{2}|\d{4})\s*$/i.exec(input);
  if (!match) return null;
  const quarter = Number(match[1]);
  const raw = Number(match[2]);
  const fiscalYear = raw < 100 ? 2000 + raw : raw;
  if (fiscalYear < 2000 || fiscalYear > 2100) return null;
  return { fiscalYear, quarter };
}
