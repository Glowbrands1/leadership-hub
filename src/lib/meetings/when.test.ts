import { describe, expect, it } from "vitest";
import { formatCentral } from "./when";

describe("formatCentral", () => {
  it("shows Central time with its abbreviation, across daylight saving", () => {
    expect(formatCentral("2026-10-26T20:00:00Z")).toBe("Mon, Oct 26, 2026, 3:00 PM CT"); // Changed on purpose 18 Nov 2026: always "CT" (the owner: everything in CT), never CDT/CST.
    expect(formatCentral("2026-11-02T21:00:00Z")).toBe("Mon, Nov 2, 2026, 3:00 PM CT");
  });
  it("copes with missing or broken values", () => {
    expect(formatCentral(null)).toBe("an unknown time");
    expect(formatCentral("nonsense")).toBe("an unknown time");
  });
});
