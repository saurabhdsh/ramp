import { setImmediate } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { SkillIndex } from "../skills/normalizer.js";
import { DEFAULT_CONFIG, type ProfileInput, type RequirementInput } from "./engine.js";
import { IndexedMatcher } from "./indexed.js";
import { createBatchMatcher, runWorkers } from "./workers.js";

const now = new Date("2026-04-01T00:00:00Z");
const skill = (id: string, parentId: string | null = null) => ({ id, name: id, parentId, category: "Test", aliases: [] });
const index = new SkillIndex([
  skill("parent"), skill("zulu", "parent"), skill("alpha", "parent"),
  skill("asked"), skill("other"), skill("left"), skill("right"),
], [
  // Replaying symmetric edges grouped by source would put left before right for "asked".
  { fromId: "left", toId: "other", weight: 0.6 },
  { fromId: "asked", toId: "right", weight: 0.6 },
  { fromId: "asked", toId: "left", weight: 0.6 },
]);
const pool: ProfileInput[] = ["p2", "p1"].map((id) => ({
  id, employeeId: id, name: id, designation: null, grade: null, totalExperience: null, experienceMax: null,
  location: null, country: null, status: "BENCH", isActive: true, availableFrom: null, engagements: [],
  skills: new Map(["alpha", "zulu", "left", "right"].map((key) => [key, { proficiency: 4, years: null, isPrimary: true }])),
}));
const requests = Array.from({ length: 35 }, (_, i): RequirementInput => ({
  id: `r${i}`, rgsId: `R${i}`, title: "Developer", location: null, country: null, workMode: null,
  grade: null, startDate: now, minExperience: null, maxExperience: null,
  skills: ["parent", "asked"].map((skillId) => ({ skillId, importance: "MANDATORY", minProficiency: null })),
}));

describe("matching workers", () => {
  it("preserves insertion order for tied children, related skills and top-N across structured clone", () => {
    const { meta, children, related } = index;
    const match = createBatchMatcher(structuredClone({ pool, index: { meta, children, related }, cfg: DEFAULT_CONFIG, now, limit: 1 }));
    const [{ result }] = match(structuredClone([requests[0]]));
    expect(result).toEqual(new IndexedMatcher(pool, index, DEFAULT_CONFIG, now).match(requests[0], 1));
    expect(result.top.map((m) => m.profileId)).toEqual(["p2"]);
    expect(result.top[0].skills.map((s) => s.via)).toEqual(["zulu", "right"]);
  });

  it.each([0, 2])("yields in TS and awaits each small batch exactly once (workerCount=%i)", async (count) => {
    const ids: string[] = [];
    let batches = 0;
    let busy = false;
    let yielded = false;
    void setImmediate().then(() => { yielded = true; });
    await runWorkers(pool, index, DEFAULT_CONFIG, now, requests, 1, count, async (rows) => {
      expect(yielded).toBe(true);
      expect(busy).toBe(false);
      busy = true;
      await setImmediate();
      batches++;
      ids.push(...rows.map((row) => row.id));
      busy = false;
    }, () => {});
    expect(batches).toBeGreaterThan(1);
    expect(ids).toEqual(requests.map((req) => req.id));
  });

  it("does not write after cancellation or a failed batch", async () => {
    const cancelled = new Error("cancelled");
    const write = vi.fn(async () => {});
    const check = () => { if (write.mock.calls.length) throw cancelled; };
    await expect(runWorkers(pool, index, DEFAULT_CONFIG, now, requests, 1, 2, write, check)).rejects.toBe(cancelled);
    expect(write).toHaveBeenCalledTimes(1);

    const failure = new Error("write failed");
    write.mockClear().mockRejectedValueOnce(failure);
    await expect(runWorkers(pool, index, DEFAULT_CONFIG, now, requests, 1, 0, write, () => {})).rejects.toBe(failure);
    expect(write).toHaveBeenCalledTimes(1);
  });
});
