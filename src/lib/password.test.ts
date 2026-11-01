import { describe, expect, it } from "vitest";
import { checkNewPassword, createAttemptLimiter } from "./password";

describe("checkNewPassword", () => {
  const ok = "a long enough pass";
  it("accepts a different password of 12 to 72 characters that was typed twice", () => {
    expect(checkNewPassword("old", ok, ok)).toBeNull();
    expect(checkNewPassword("old", "x".repeat(12), "x".repeat(12))).toBeNull();
    expect(checkNewPassword("old", "x".repeat(72), "x".repeat(72))).toBeNull();
  });
  it("refuses anything missing, mismatched, short, too long or unchanged", () => {
    expect(checkNewPassword("", ok, ok)).toBe("missing");
    expect(checkNewPassword("old", "", "")).toBe("missing");
    expect(checkNewPassword("old", ok, "")).toBe("missing");
    expect(checkNewPassword("old", ok, ok + "!")).toBe("mismatch");
    expect(checkNewPassword("old", "x".repeat(11), "x".repeat(11))).toBe("short");
    expect(checkNewPassword("old", "x".repeat(73), "x".repeat(73))).toBe("long");
    expect(checkNewPassword(ok, ok, ok)).toBe("same");
  });
  it("counts characters for the minimum and bytes for the maximum", () => {
    expect(checkNewPassword("old", "é".repeat(12), "é".repeat(12))).toBeNull(); // 12 characters
    expect(checkNewPassword("old", "é".repeat(37), "é".repeat(37))).toBe("long"); // 74 bytes
  });
});

describe("createAttemptLimiter", () => {
  it("locks after the limit inside the window, per person, and frees later or on success", () => {
    const l = createAttemptLimiter(3, 1000);
    for (let i = 0; i < 3; i++) {
      expect(l.locked("a", i)).toBe(false);
      l.fail("a", i);
    }
    expect(l.locked("a", 10)).toBe(true);
    expect(l.locked("b", 10)).toBe(false);
    expect(l.locked("a", 1500)).toBe(false); // all three aged out
    l.fail("a", 2000);
    l.fail("a", 2001);
    l.fail("a", 2002);
    expect(l.locked("a", 2003)).toBe(true);
    l.clear("a");
    expect(l.locked("a", 2004)).toBe(false);
  });
});
