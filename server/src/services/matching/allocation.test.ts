import { describe, expect, it } from "vitest";
import { assignOnce, type AllocPair } from "./assign.js";

const pair = (requirementId: string, profileId: string, priority: AllocPair["priority"], tier: AllocPair["tier"], score: number): AllocPair => ({
  requirementId,
  profileId,
  priority,
  tier,
  score,
});

describe("allocation", () => {
  it("uses each person once and fills a P1 before a higher-scoring P2", () => {
    const slots = new Map([
      ["p1", 1],
      ["p2", 1],
    ]);
    const picks = assignOnce(
      [pair("p2", "ada", "P2", "EXACT", 99), pair("p1", "ada", "P1", "STRONG", 70), pair("p2", "ben", "P2", "STRONG", 80)],
      slots,
    );
    expect(picks.get("p1")?.map((p) => p.profileId)).toEqual(["ada"]);
    expect(picks.get("p2")?.map((p) => p.profileId)).toEqual(["ben"]);
  });

  it("prefers an exact fit over a higher score in a weaker tier", () => {
    const picks = assignOnce([pair("r", "strong", "P1", "STRONG", 96), pair("r", "exact", "P1", "EXACT", 82)], new Map([["r", 1]]));
    expect(picks.get("r")?.map((p) => p.profileId)).toEqual(["exact"]);
  });

  it("does not fill more seats than the RGS has open", () => {
    const picks = assignOnce(
      [pair("r", "a", "P1", "EXACT", 90), pair("r", "b", "P1", "EXACT", 88), pair("r", "c", "P1", "EXACT", 86)],
      new Map([["r", 2]]),
    );
    expect(picks.get("r")).toHaveLength(2);
    expect(picks.get("r")?.map((p) => p.profileId)).toEqual(["a", "b"]);
  });
});
