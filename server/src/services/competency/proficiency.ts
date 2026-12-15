import type { ProficiencyEval, ProficiencyFramework } from "./types.js";

export type ParsedProficiency = {
  framework: ProficiencyFramework | null;
  level: number | null;
  code: string | null;
};

/** Extract E0–E5 / L1–L5. Never invent a level from years. */
export function parseProficiencyToken(raw: string | null | undefined): ParsedProficiency {
  if (raw == null) return { framework: null, level: null, code: null };
  const s = String(raw).trim();
  if (!s) return { framework: null, level: null, code: null };

  const e = /\be\s*([0-5])\b/i.exec(s);
  if (e) {
    const level = Number(e[1]);
    return { framework: "E", level, code: `E${level}` };
  }
  const l = /\b(?:l|level)\s*([1-5])\b/i.exec(s);
  if (l) {
    const level = Number(l[1]);
    return { framework: "L", level, code: `L${level}` };
  }
  return { framework: null, level: null, code: null };
}

export function evaluateProficiency(
  required: ParsedProficiency,
  held: ParsedProficiency,
): ProficiencyEval {
  if (required.level == null || required.framework == null) return "VERIFICATION_REQUIRED";
  if (held.level == null || held.framework == null) return "MISSING";
  if (held.framework !== required.framework) return "INCOMPATIBLE_FRAMEWORK";
  const gap = required.level - held.level;
  if (gap === 0) return "EXACT";
  if (gap < 0) return "EXCEEDS";
  if (gap === 1) return "GAP_ONE";
  return "GAP_TWO_PLUS";
}

export function proficiencyLabel(p: ParsedProficiency): string {
  if (p.code) return p.code;
  if (p.framework && p.level != null) return `${p.framework}${p.level}`;
  return "Missing";
}
