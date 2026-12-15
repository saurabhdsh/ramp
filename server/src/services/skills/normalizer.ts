/**
 * Skill normalisation: turns messy sheet cells ("Core Java(5 yrs), SpringBoot / K8s; AWS-Lambda")
 * into canonical skills with optional proficiency and years.
 *
 * Competency cells (Talent Pool AA/AB, Open RGS C) are parsed by the centralized competency
 * service — see ../competency/. This module keeps SkillIndex resolution and legacy helpers.
 *
 * Pure functions + an in-memory SkillIndex built from the Skill table. The index is rebuilt
 * after any taxonomy change or import (see skillIndexCache in ./index.ts).
 */

import { parseCompetencyToken, parseTalentPoolCompetencies, toLegacyParsedSkill } from "../competency/parser.js";
import { isProtectedCompetencyName } from "../competency/normalize.js";
import type { CompetencyCategory } from "../competency/types.js";

export type SkillMeta = { id: string; name: string; parentId: string | null; category: string };

export type ParsedSkill = {
  raw: string;
  token: string;
  proficiency?: number;
  years?: number;
  proficiencyCode?: string | null;
  proficiencyFramework?: string | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
  experienceOperator?: string;
  experienceRaw?: string | null;
  category?: CompetencyCategory;
  originalName?: string;
  sourceColumn?: string | null;
};

/** Short/ambiguous aliases that are fine as a whole cell but must not be matched inside prose. */
const AMBIGUOUS_IN_TEXT = new Set([
  "c", "r", "go", "aa", "ba", "cv", "ml", "dl", "ts", "js", "py", "snow", "lambda", "glue", "fusion",
  "lightning", "express", "node", "spring", "basis", "rest", "shell", "mule", "safe", "kube", "sit",
  "uat", "ado", "ocp", "s3", "ec2", "eks", "lld", "hld", "brd", "fico", "vba", "less", "dax",
  "hive", "spark", "oracle", "mongo", "vue", "swift", "rust", "ruby", "helm", "torch", "keras",
  "kanban", "scrum", "statistics", "containers", "unix", "github", "gitlab", "sentinel",
]);

const PROF_WORDS: Record<string, number> = {
  beginner: 1, basic: 1, novice: 1, elementary: 1,
  intermediate: 3, working: 3, moderate: 3, proficient: 3, good: 3,
  advanced: 4, strong: 4, "very good": 4,
  expert: 5, excellent: 5, master: 5, sme: 5,
};

const FILLER = /^(hands[\s-]*on|experience|exp|knowledge|working|good|strong|sound|solid|proven|deep|excellent|in-depth|in depth|expertise|proficiency|proficient|familiarity|exposure)(\s+(in|on|of|with|to))?\s+/i;

export function normKey(s: string) {
  return s
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[_\s]+/g, " ")
    .replace(/\s*-\s*/g, " ")
    .trim();
}

export function compactKey(s: string) {
  return normKey(s).replace(/[\s.]/g, "");
}

function stripVersion(s: string) {
  return s.replace(/\s*v?\d+(\.\d+)*(\.x)?\s*\+?$/i, "").trim();
}

/**
 * Pull proficiency / years annotations off a token.
 * Delegates to the competency parser — never infers proficiency from years.
 */
export function parseAnnotations(piece: string): ParsedSkill {
  let working = piece.trim();
  let wordProf: number | undefined;
  // Legacy soft labels: "Apache Kafka - Expert"
  const wordTail = /\s*(?:-|:|–)\s*([a-z][a-z .]+)$/i.exec(working);
  if (wordTail) {
    const frag = wordTail[1].toLowerCase().trim();
    for (const [w, p] of Object.entries(PROF_WORDS)) {
      if (frag === w || frag.includes(w)) {
        wordProf = p;
        working = working.slice(0, wordTail.index).trim();
        break;
      }
    }
  }
  // Legacy parenthetical years without E/L: "Core Java (5 yrs)"
  let parenYears: number | undefined;
  const paren = /^(.*)\(([^)]*)\)\s*$/.exec(working);
  if (paren && !/\b[el]\s*\d\b/i.test(paren[2]) && /(\d+(?:\.\d+)?)\s*(?:yrs?|years?)/i.test(paren[2])) {
    const y = /(\d+(?:\.\d+)?)/.exec(paren[2]);
    if (y) {
      parenYears = Number(y[1]);
      working = paren[1].trim();
    }
  }

  const parsed = parseCompetencyToken(working, "OTHER", null);
  const legacy = toLegacyParsedSkill(parsed);
  let token = legacy.token.replace(FILLER, "").trim() || legacy.token;
  // Never invent proficiency from years — only from E/L codes or explicit soft words
  const proficiency = legacy.proficiency ?? wordProf;
  const years = legacy.years ?? parenYears;
  return {
    ...legacy,
    token,
    proficiency,
    years,
  };
}

export class SkillIndex {
  private byKey = new Map<string, string>();
  private byCompact = new Map<string, string>();
  readonly meta = new Map<string, SkillMeta>();
  readonly children = new Map<string, Set<string>>();
  readonly related = new Map<string, Map<string, number>>();
  /** alias regexes for prose scanning, longest first */
  private textMatchers: { re: RegExp; id: string; len: number }[] = [];

  constructor(
    skills: (SkillMeta & { aliases: string[] })[],
    relations: { fromId: string; toId: string; weight: number }[],
  ) {
    for (const s of skills) {
      this.meta.set(s.id, { id: s.id, name: s.name, parentId: s.parentId, category: s.category });
      for (const label of [s.name, ...s.aliases]) this.addKey(label, s.id);
      if (s.parentId) {
        if (!this.children.has(s.parentId)) this.children.set(s.parentId, new Set());
        this.children.get(s.parentId)!.add(s.id);
      }
    }
    for (const r of relations) {
      this.link(r.fromId, r.toId, r.weight);
      this.link(r.toId, r.fromId, r.weight);
    }
    this.textMatchers.sort((a, b) => b.len - a.len);
  }

  private addKey(label: string, id: string) {
    const k = normKey(label);
    if (!k) return;
    if (!this.byKey.has(k)) this.byKey.set(k, id);
    const c = compactKey(label);
    if (c && !this.byCompact.has(c)) this.byCompact.set(c, id);
    if (k.length >= 2 && !AMBIGUOUS_IN_TEXT.has(k)) {
      const esc = k.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/ /g, "[\\s-]+");
      this.textMatchers.push({ re: new RegExp(`(^|[^a-z0-9+#])${esc}(?=$|[^a-z0-9+#])`, "i"), id, len: k.length });
    }
  }

  private link(a: string, b: string, w: number) {
    if (!this.related.has(a)) this.related.set(a, new Map());
    this.related.get(a)!.set(b, Math.max(w, this.related.get(a)!.get(b) ?? 0));
  }

  name(id: string) {
    return this.meta.get(id)?.name ?? id;
  }

  /** Resolve one token to a canonical skill id (or null). */
  resolve(token: string): string | null {
    if (!token) return null;
    const tries = [token, stripVersion(token)];
    for (const t of tries) {
      const hit = this.byKey.get(normKey(t)) ?? this.byCompact.get(compactKey(t));
      if (hit) return hit;
    }
    return null;
  }

  /**
   * Split a cell into parsed skills.
   * Competency-style cells (semicolon + [E2 5 Yrs]) use the competency parser.
   * Slashes split only when the whole token is not a known or protected skill name.
   */
  split(cell: string | null | undefined, category: CompetencyCategory = "OTHER"): ParsedSkill[] {
    if (!cell) return [];
    const text = String(cell);
    // Talent-pool style: semicolon-separated competency annotations
    if (/\[[^\]]*\b[eElL]\s*\d/.test(text) || /;\s*[^;]+\[[^\]]+\]/.test(text)) {
      const rows =
        category === "SECONDARY"
          ? parseTalentPoolCompetencies(null, text)
          : parseTalentPoolCompetencies(text, null).map((r) =>
              category === "PRIMARY" ? r : { ...r, category: "OTHER" as const },
            );
      return rows.filter((r) => r.normalizedName).map((r) => toLegacyParsedSkill(r));
    }
    const pieces = text
      .replace(/\r/g, "\n")
      .split(/[,;|\n•·]+|\s+(?:and|&)\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);
    const out: ParsedSkill[] = [];
    for (const piece of pieces) {
      const parsed = parseAnnotations(piece);
      if (!parsed.token) continue;
      if (parsed.token.includes("/") && !isProtectedCompetencyName(parsed.token) && !this.resolve(parsed.token)) {
        for (const sub of parsed.token.split("/").map((s) => s.trim()).filter(Boolean)) {
          out.push({ ...parsed, token: sub });
        }
      } else out.push(parsed);
    }
    return out;
  }

  /** Find known skills mentioned anywhere in prose (JD text, titles). Deterministic AI fallback. */
  scanText(text: string | null | undefined): string[] {
    if (!text) return [];
    let hay = ` ${String(text).toLowerCase()} `;
    const found: string[] = [];
    for (const m of this.textMatchers) {
      const hit = m.re.exec(hay);
      if (hit) {
        if (!found.includes(m.id)) found.push(m.id);
        // blank the matched span so "spring boot" does not also count as "spring"
        hay = hay.slice(0, hit.index) + " ".repeat(hit[0].length) + hay.slice(hit.index + hit[0].length);
      }
    }
    return found;
  }

  private ancMemo = new Map<string, string[]>();
  private descMemo = new Map<string, Set<string>>();

  ancestors(id: string): string[] {
    const memo = this.ancMemo.get(id);
    if (memo) return memo;
    const out: string[] = [];
    let cur = this.meta.get(id)?.parentId;
    while (cur && !out.includes(cur)) {
      out.push(cur);
      cur = this.meta.get(cur)?.parentId ?? null;
    }
    this.ancMemo.set(id, out);
    return out;
  }

  descendants(id: string): Set<string> {
    const memo = this.descMemo.get(id);
    if (memo) return memo;
    const out = new Set<string>();
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const c of this.children.get(cur) ?? []) {
        if (!out.has(c)) {
          out.add(c);
          stack.push(c);
        }
      }
    }
    this.descMemo.set(id, out);
    return out;
  }
}

export function titleCaseSkill(token: string) {
  const t = token.trim().replace(/\s+/g, " ");
  // keep author casing when it carries meaning (RxJS, WebAssembly, RTOS)
  if (/[A-Z]/.test(t)) return t;
  return t
    .split(" ")
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/** Split prose into "required" and "nice to have" text so a JD-only RGS gets sensible importance. */
export function splitRequiredOptional(text: string) {
  const sentences = text.split(/(?<=[.;!?\n])\s+/);
  const optional = /(plus|good to have|nice to have|preferred|desirable|added advantage|bonus|exposure to|familiarity)/i;
  return {
    required: sentences.filter((x) => !optional.test(x)).join(" "),
    optional: sentences.filter((x) => optional.test(x)).join(" "),
  };
}

/** Reject tokens that are sentences or noise rather than skills. */
export function plausibleSkillToken(token: string) {
  const words = token.split(/\s+/).length;
  // Long product names (e.g. SQL Server 2012 Integration Services) are valid competencies.
  return token.length >= 1 && token.length <= 80 && words <= 12 && /[a-z]/i.test(token) && !/^(na|n\/a|nil|none|tbd|any|others?)$/i.test(token);
}
