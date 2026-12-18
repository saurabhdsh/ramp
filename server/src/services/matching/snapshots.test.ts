import { describe, expect, it, vi } from "vitest";
import { SkillIndex } from "../skills/normalizer.js";
import { captureSnapshot, replayInputs } from "./snapshots.js";

const db = vi.hoisted(() => ({
  requirement: { count: vi.fn(), findMany: vi.fn() },
  profile: { count: vi.fn() },
  matchSnapshot: { findFirstOrThrow: vi.fn() },
  pipelineEntry: { findMany: vi.fn() },
  readProfiles: vi.fn(),
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: db }));
vi.mock("../skills/index.js", () => ({ getSkillIndex: vi.fn() }));
vi.mock("./service.js", () => ({
  ACTIVE_RGS_STATUSES: ["OPEN"], readProfiles: db.readProfiles, toRequirementInput: (r: unknown) => r,
}));

const rgs = { id: "rgs", kind: "RGS", quarterId: "q" } as const;
const pool = { id: "pool", kind: "POOL", quarterId: "q" } as const;

describe("re-match snapshots", () => {
  it("does not offer the surviving subset of an overwritten upload", async () => {
    db.profile.count.mockResolvedValueOnce(1);
    expect(await captureSnapshot(pool, 2, "BACKFILL")).toBeNull();
    expect(db.readProfiles).not.toHaveBeenCalled();
  });

  it("restores dates, skill maps and original names but uses current engagements", async () => {
    const index = new SkillIndex([{ id: "java", name: "Java", category: "language", parentId: null, aliases: [] }], []);
    const date = new Date("2027-02-15T00:00:00Z");
    const skills = new Map([["java", { proficiency: 3, isPrimary: true, years: 4 }]]);
    const person = { id: "p", employeeId: "1", name: "Original", availableFrom: date, skills,
      engagements: [{ requirementId: "removed", stage: "SELECTED" }] };
    db.requirement.count.mockResolvedValueOnce(1);
    db.requirement.findMany.mockResolvedValueOnce([{ id: "r", startDate: date, skills: [{ skillId: "java" }] }]);
    db.profile.count.mockResolvedValueOnce(1);
    db.readProfiles.mockResolvedValueOnce([person]);
    const demand = await captureSnapshot(rgs, 1, "IMPORT");
    const supply = await captureSnapshot(pool, 1, "IMPORT");
    person.name = "Updated";
    skills.clear();
    db.matchSnapshot.findFirstOrThrow.mockResolvedValueOnce(demand).mockResolvedValueOnce(supply);
    db.pipelineEntry.findMany.mockResolvedValueOnce([
      { profileId: "p", requirementId: "other", stage: "PROPOSED", requirement: { rgsId: "R2" } },
    ]);
    const restored = await replayInputs("q", rgs.id, pool.id, index);
    expect(restored.targets[0].input.startDate).toEqual(date);
    expect(restored.pool[0]).toMatchObject({ name: "Original", availableFrom: date,
      engagements: [{ requirementId: "other", stage: "PROPOSED", rgsId: "R2" }] });
    expect(restored.pool[0].skills.get("java")?.proficiency).toBe(3);
    db.matchSnapshot.findFirstOrThrow.mockResolvedValueOnce(demand).mockResolvedValueOnce(supply);
    db.pipelineEntry.findMany.mockResolvedValueOnce([]);
    await expect(replayInputs("q", rgs.id, pool.id, new SkillIndex([], []))).rejects.toThrow(/taxonomy/);
  });
});
