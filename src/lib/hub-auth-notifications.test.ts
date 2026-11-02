import { describe, expect, it } from "vitest";
import { authDecision, isManagerPath } from "./hub-auth";

describe("notifications pages and access", () => {
  const managers = ["meeting_leadership"];
  it("lets a meetings-only person open exactly the two notification pages", () => {
    expect(isManagerPath("/notifications")).toBe(true);
    expect(isManagerPath("/notifications/settings")).toBe(true);
    expect(isManagerPath("/notifications/other")).toBe(false);
    expect(isManagerPath("/notifications/../salon")).toBe(false);
    expect(authDecision("/notifications", "", managers)).toEqual({ action: "next" });
    expect(authDecision("/salon", "", managers)).toEqual({ action: "redirect", to: "/meetings" });
  });
  it("keeps signed-out visitors and no-role people out", () => {
    expect(authDecision("/notifications", "", null).action).toBe("redirect");
    expect(authDecision("/notifications", "", [])).toEqual({ action: "redirect", to: "/no-access" });
  });
});
