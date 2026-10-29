import { describe, expect, it } from "vitest";
import { authDecision, hubAuthEnabled, safeNextPath } from "./hub-auth";

const on = { SALON_DATA_SOURCE: "supabase", LEADERSHIP_HUB_SUPABASE_URL: "https://x.supabase.co", LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY: "k" };

describe("hubAuthEnabled", () => {
  it("needs the supabase source and both Hub settings", () => {
    expect(hubAuthEnabled(on)).toBe(true);
    expect(hubAuthEnabled({ ...on, SALON_DATA_SOURCE: "sample" })).toBe(false);
    expect(hubAuthEnabled({ ...on, LEADERSHIP_HUB_SUPABASE_URL: undefined })).toBe(false);
    expect(hubAuthEnabled({ ...on, LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY: "" })).toBe(false);
    expect(hubAuthEnabled({})).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("keeps paths on this site", () => {
    expect(safeNextPath("/salon?tab=hvac")).toBe("/salon?tab=hvac");
    expect(safeNextPath("/l10")).toBe("/l10");
  });
  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "", undefined, 5, "/login", "/login?next=/x"])("refuses %s", (v) => {
    expect(safeNextPath(v)).toBe("/salon");
  });
});

describe("authDecision", () => {
  it("sends signed-out visitors to /login and remembers where they were going", () => {
    expect(authDecision("/salon", "?tab=hvac", null)).toEqual({ action: "redirect", to: "/login?next=%2Fsalon%3Ftab%3Dhvac" });
    expect(authDecision("/", "", null)).toEqual({ action: "redirect", to: "/login" });
  });
  it("lets signed-out visitors reach only the sign-in and no-access pages", () => {
    expect(authDecision("/login", "", null)).toEqual({ action: "next" });
    expect(authDecision("/no-access", "", null)).toEqual({ action: "next" });
    expect(authDecision("/logout", "", null).action).toBe("redirect");
  });
  it("sends a signed-in person with no active role to /no-access", () => {
    expect(authDecision("/salon", "", [])).toEqual({ action: "redirect", to: "/no-access" });
    expect(authDecision("/l10", "", [])).toEqual({ action: "redirect", to: "/no-access" });
    expect(authDecision("/no-access", "", [])).toEqual({ action: "next" });
    expect(authDecision("/logout", "", [])).toEqual({ action: "next" });
    expect(authDecision("/login", "", [])).toEqual({ action: "redirect", to: "/no-access" });
  });
  it("lets people with a role in, and away from /login", () => {
    expect(authDecision("/salon", "", ["salon_viewer"])).toEqual({ action: "next" });
    expect(authDecision("/login", "", ["salon_viewer"])).toEqual({ action: "redirect", to: "/salon" });
  });
});
