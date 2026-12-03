import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { extractSopText } from "./sopFile.js";
import { parseSop } from "./sop.js";

const SOP = `
Matching SOP for open RGS.

1. Propose only people in the same city as the requirement.
2. Grade must match the RGS grade.
3. Experience must be within the band.
4. The primary skill must match. Do not count related skills.
5. Minimum proficiency E3 or above.
6. Bench only.
7. The associate must have a valid passport for onsite roles.
`;

describe("SOP parser", () => {
  it("turns stated rules into eligibility and leaves an unknown line unread", () => {
    const read = parseSop(SOP);
    expect(read.rules.location).toBe("same_city");
    expect(read.rules.grade).toBe("exact");
    expect(read.rules.mandatoryDirectOnly).toBe(true);
    expect(read.rules.minProficiency).toBe(3);
    expect(read.rules.experience).toBe("in_band");
    expect(read.rules.pool).toBe("bench_only");
    expect(read.recognized).toBeGreaterThanOrEqual(4);
    expect(read.rulesRead.some((l) => l.includes("same city"))).toBe(true);
    expect(read.notApplied.some((l) => /passport/i.test(l))).toBe(true);
  });

  it("lets a later sentence override an earlier one", () => {
    const read = parseSop("Location is flexible. Only people in the same country may be proposed.");
    expect(read.rules.location).toBe("same_country");
  });

  it("reads a one-band grade rule and a one-year experience tolerance", () => {
    const read = parseSop("Grade may be one grade above or below. Experience may sit up to 1 year outside the band.");
    expect(read.rules.grade).toBe("within_bands");
    expect(read.rules.gradeBands).toBe(1);
    expect(read.rules.experience).toBe("tolerance");
    expect(read.rules.experienceYears).toBe(1);
  });

  it("reads a docx SOP", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<?xml version="1.0"?><w:document><w:p><w:r><w:t>Only people in the same city. Grade must match.</w:t></w:r></w:p></w:document>`);
    const buf = await zip.generateAsync({ type: "nodebuffer" });
    const text = await extractSopText("RMG SOP.docx", buf);
    expect(parseSop(text).rules.location).toBe("same_city");
    expect(parseSop(text).rules.grade).toBe("exact");
  });
});
