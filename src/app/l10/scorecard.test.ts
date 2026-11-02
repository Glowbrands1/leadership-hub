import { describe, expect, it } from "vitest";
import { formatGoal, formatMeasurable, parseMeasurableInput, shortName } from "./scorecard";

describe("scorecard helpers", () => {
  it("formats values by unit", () => {
    expect(formatMeasurable("currency", 171_400)).toBe("$171.4K");
    expect(formatMeasurable("currency", 165_000)).toBe("$165K");
    expect(formatMeasurable("percent", 5.87)).toBe("5.87%");
    expect(formatMeasurable("percent", 11.6)).toBe("11.6%");
    expect(formatMeasurable("currency", 16.23)).toBe("$16.23");
    expect(formatMeasurable("percent", null)).toBe("—");
    expect(formatMeasurable("count", 131)).toBe("131");
    expect(formatGoal({ id: "x", name: "x", owner: "x", goal: 40, direction: "atMost", unit: "count", weeks: [0] })).toBe("≤ 40");
    expect(formatGoal({ id: "x", name: "x", owner: "x", goal: 14, goalText: "> $14", direction: "atLeast", unit: "currency", weeks: [0] })).toBe("> $14");
  });
  it("parses typed input", () => {
    expect(parseMeasurableInput("currency", "$172.5K")).toBe(172_500);
    expect(parseMeasurableInput("currency", "168,900")).toBe(168_900);
    expect(parseMeasurableInput("percent", "5.87%")).toBe(5.87);
    expect(parseMeasurableInput("count", "abc")).toBeNull();
    expect(parseMeasurableInput("count", "  ")).toBeNull();
  });
  it("shortens owner names", () => {
    expect(shortName("Rachel Stone")).toBe("Rachel S.");
    expect(shortName("Prince")).toBe("Prince");
  });
});
