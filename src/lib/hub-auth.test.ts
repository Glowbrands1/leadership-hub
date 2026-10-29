import { describe, expect, it } from "vitest";
import { authDecision, hardenCookie, hubAuthEnabled, hubAuthMisconfigured, safeNextPath, sameSiteRequest } from "./hub-auth";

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
  it.each([
    "https://evil.test", "//evil.test", "/\\evil.test", "/..//evil.test", "/.//evil.test", "/a/..//evil.test", "/a/../b",
    "/\t/evil.test", "/x\n", "javascript:alert(1)", "", undefined, 5, "/login", "/login?next=/x",
  ])("refuses %j", (v) => {
    expect(safeNextPath(v)).toBe("/salon");
  });
  it("keeps encoded slashes harmless (a path on this site)", () => expect(safeNextPath("/%2F%2Fx")).toBe("/%2F%2Fx"));
});

describe("hubAuthMisconfigured", () => {
  it("is an error only when sign-in is required and not configured", () => {
    expect(hubAuthMisconfigured({ HUB_AUTH: "required" })).toBe(true);
    expect(hubAuthMisconfigured({ ...on, HUB_AUTH: "required" })).toBe(false);
    expect(hubAuthMisconfigured({})).toBe(false);
  });
});

describe("hardenCookie", () => {
  it("makes the session cookie unreadable by scripts, and Secure in production", () => {
    expect(hardenCookie({ maxAge: 5, httpOnly: false }, { NODE_ENV: "production" })).toEqual({ maxAge: 5, httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    expect(hardenCookie(undefined, { NODE_ENV: "development" })).toMatchObject({ httpOnly: true, secure: false });
  });
});

describe("sameSiteRequest", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("accepts the host the browser used, whatever the server calls itself", () => {
    expect(sameSiteRequest(h({ origin: "http://127.0.0.1:3401", host: "127.0.0.1:3401" }))).toBe(true);
    expect(sameSiteRequest(h({ origin: "http://localhost:3401", host: "localhost:3401" }))).toBe(true);
    expect(sameSiteRequest(h({ origin: "https://hub.example", "x-forwarded-host": "hub.example", "x-forwarded-proto": "https", host: "internal:3000" }))).toBe(true);
    expect(sameSiteRequest(h({ "sec-fetch-site": "same-origin" }))).toBe(true);
  });
  it("refuses other sites, look-alikes, scheme mismatches and missing headers", () => {
    expect(sameSiteRequest(h({ origin: "https://evil.test", host: "hub.example" }))).toBe(false);
    expect(sameSiteRequest(h({ origin: "https://hub.example.evil.test", host: "hub.example" }))).toBe(false);
    expect(sameSiteRequest(h({ origin: "http://hub.example", "x-forwarded-host": "hub.example", "x-forwarded-proto": "https" }))).toBe(false);
    expect(sameSiteRequest(h({ origin: "null", host: "hub.example" }))).toBe(false);
    expect(sameSiteRequest(h({ "sec-fetch-site": "cross-site", host: "hub.example" }))).toBe(false);
    expect(sameSiteRequest(h({}))).toBe(false);
  });
});

describe("authDecision", () => {
  it("fails closed but says 'try again' when roles could not be read", () => {
    expect(authDecision("/salon", "", "error")).toEqual({ action: "unavailable" });
    expect(authDecision("/no-access", "", "error")).toEqual({ action: "next" });
    expect(authDecision("/logout", "", "error")).toEqual({ action: "next" });
  });
  it("sends signed-out visitors to /login and remembers where they were going", () => {
    expect(authDecision("/salon", "?tab=hvac", null)).toEqual({ action: "redirect", to: "/login?next=%2Fsalon%3Ftab%3Dhvac" });
    expect(authDecision("/", "", null)).toEqual({ action: "redirect", to: "/login" });
  });
  it("lets signed-out visitors reach only the sign-in and no-access pages", () => {
    expect(authDecision("/login", "", null)).toEqual({ action: "next" });
    expect(authDecision("/no-access", "", null)).toEqual({ action: "next" });
    expect(authDecision("/logout", "", null)).toEqual({ action: "redirect", to: "/login" });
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
