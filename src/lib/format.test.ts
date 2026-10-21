import { describe, expect, it } from "vitest";
import { addMonths, daysBetween, formatCompactCurrency, formatCurrency, formatDate, formatSignedPercent } from "./format";

describe("format", () => {
  it("formats currency", () => {
    expect(formatCurrency(54050)).toBe("$54,050");
    expect(formatCompactCurrency(493_686)).toBe("$494K");
    expect(formatCompactCurrency(1_234_567)).toBe("$1.23M");
    expect(formatCompactCurrency(-208_000)).toBe("-$208K");
  });
  it("formats signed percentages without negative zero", () => {
    expect(formatSignedPercent(4.53)).toBe("+4.5%");
    expect(formatSignedPercent(-4.6)).toBe("-4.6%");
    expect(formatSignedPercent(-0.01)).toBe("0.0%");
  });
  it("handles dates in UTC", () => {
    expect(formatDate("2026-03-01")).toBe("03/01/2026");
    expect(daysBetween("2026-10-21", "2026-11-30")).toBe(40);
    expect(addMonths("2026-10-21", 12)).toBe("2027-10-21");
  });
});
