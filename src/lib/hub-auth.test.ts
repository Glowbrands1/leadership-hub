import { describe, expect, it } from "vitest";
import { afterLoginPath, authDecision, hardenCookie, hubAuthEnabled, hubAuthMisconfigured, hubNavMode, isLimitedHubUser, isLimitedPath, isManagerOnly, isManagerPath, questionLogUserFilter, safeNextPath, sameSiteRequest } from "./hub-auth";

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

describe("meetings-only people (every role is a meeting_* role)", () => {
  const mgr = ["meeting_stc_dm"];
  it("recognises only a non-empty list of meeting roles", () => {
    expect(isManagerOnly(["meeting_stc_dm"])).toBe(true);
    expect(isManagerOnly(["meeting_bcs_dm", "meeting_bcs_gm"])).toBe(true);
    expect(isManagerOnly([])).toBe(false);
    expect(isManagerOnly(null)).toBe(false);
    expect(isManagerOnly("error")).toBe(false);
    expect(isManagerOnly(["hub_admin"])).toBe(false);
    expect(isManagerOnly(["meeting_stc_dm", "salon_viewer"])).toBe(false);
    expect(isManagerOnly(["meeting_stc_dm", "hub_admin"])).toBe(false);
    expect(isManagerOnly(["xmeeting_a"])).toBe(false);
  });
  it("matches /meetings and below, not look-alikes", () => {
    for (const p of ["/meetings", "/meetings/stc-dm", "/meetings/recaps", "/meetings/org-chart"]) expect(isManagerPath(p)).toBe(true);
    for (const p of ["/", "/meetings2", "/meetingsx/a", "/salon", "/l10", "/api/other"]) expect(isManagerPath(p)).toBe(false);
  });
  it("matches AI Training and its pages (everyone signed in reads it), not look-alikes", () => {
    for (const p of ["/ai-training", "/ai-training/claude/lesson-1", "/ai-training/manage"]) expect(isManagerPath(p)).toBe(true);
    for (const p of ["/ai-training2", "/ai-trainingx/a", "/ai-training/../salon", "/ai-training/./x"]) expect(isManagerPath(p)).toBe(false);
    expect(authDecision("/ai-training/claude/lesson-1", "", mgr)).toEqual({ action: "next" });
    expect(afterLoginPath("/ai-training", mgr)).toBe("/ai-training");
  });
  it("sends them from /login to /meetings", () => {
    expect(authDecision("/login", "", mgr)).toEqual({ action: "redirect", to: "/meetings" });
  });
  it("lets them reach /meetings/** and the open pages", () => {
    for (const p of ["/meetings", "/meetings/stc-dm", "/meetings/recaps", "/no-access", "/logout"]) expect(authDecision(p, "", mgr)).toEqual({ action: "next" });
  });
  it("redirects every other page and API path to /meetings", () => {
    for (const p of ["/", "/salon", "/salon/details", "/l10", "/leases", "/financials", "/business-plan", "/org-chart", "/api/other", "/meetings2", "/meetings/../salon"]) {
      expect(authDecision(p, "", mgr)).toEqual({ action: "redirect", to: "/meetings" });
    }
  });
  it("still fails closed when roles cannot be read, and signed-out visitors still go to /login", () => {
    expect(authDecision("/meetings", "", "error")).toEqual({ action: "unavailable" });
    expect(authDecision("/meetings", "", null)).toMatchObject({ action: "redirect", to: expect.stringMatching(/^\/login/) });
  });
  it("leaves admins and leadership exactly as before", () => {
    for (const roles of [["hub_admin"], ["meeting_stc_dm", "salon_viewer"], ["hub_admin", "meeting_stc_dm"], ["salon_editor", "salon_viewer"], ["reporting_viewer"]]) {
      for (const p of ["/", "/salon", "/l10", "/meetings", "/financials", "/api/other"]) expect(authDecision(p, "", roles)).toEqual({ action: "next" });
      expect(authDecision("/login", "", roles)).toEqual({ action: "redirect", to: "/salon" });
    }
  });
  describe("afterLoginPath", () => {
    it("meetings-only: /meetings unless they were heading to a meetings page", () => {
      expect(afterLoginPath(undefined, mgr)).toBe("/meetings");
      expect(afterLoginPath("/salon", mgr)).toBe("/meetings");
      expect(afterLoginPath("/", mgr)).toBe("/meetings");
      expect(afterLoginPath("/meetings/stc-dm", mgr)).toBe("/meetings/stc-dm");
      expect(afterLoginPath("//evil.example", mgr)).toBe("/meetings");
    });
    it("everyone else: as before", () => {
      expect(afterLoginPath(undefined, ["hub_admin"])).toBe("/salon");
      expect(afterLoginPath("/l10", ["meeting_stc_dm", "salon_viewer"])).toBe("/l10");
      expect(afterLoginPath("/l10", [])).toBe("/no-access");
      expect(afterLoginPath("/l10", ["unknown"])).toBe("/l10");
    });
  });
});

describe("the change-password page for meetings-only people", () => {
  const mgr = ["meeting_bcs_dm"];
  it("is reachable (exactly this path) and nothing else under /account is", () => {
    expect(authDecision("/account/password", "", mgr)).toEqual({ action: "next" });
    for (const p of ["/account", "/account/", "/account/password/x", "/account/passwordx", "/account/other", "/account/password/../salon"]) {
      expect(authDecision(p, "", mgr)).toEqual({ action: "redirect", to: "/meetings" });
    }
    expect(isManagerPath("/account/password")).toBe(true);
    expect(isManagerPath("/account/password/")).toBe(false);
  });
  it("is open to admins and existing roles as any page, and signed-out visitors go to /login", () => {
    for (const roles of [["hub_admin"], ["salon_viewer"]]) expect(authDecision("/account/password", "", roles)).toEqual({ action: "next" });
    expect(authDecision("/account/password", "", null)).toMatchObject({ action: "redirect", to: expect.stringMatching(/^\/login\?next=/) });
    expect(authDecision("/account/password", "", [])).toEqual({ action: "redirect", to: "/no-access" });
  });
  it("lets a meetings-only person land there after sign-in when that is where they were going", () => {
    expect(afterLoginPath("/account/password", mgr)).toBe("/account/password");
  });
});

describe("limited Hub people (salon_viewer, and salon_viewer plus the Maintenance L10)", () => {
  const salon = ["salon_viewer"];
  const maintenance = ["meeting_maintenance", "salon_viewer"];
  const blocked = ["/", "/meetings", "/meetings/calendar", "/meetings/leadership", "/l10", "/financials", "/business-plan", "/business-plan/reference", "/org-chart", "/meetings/tracker", "/meetings/org-chart", "/reporting", "/api/other", "/salon2", "/leasesx"];

  it("recognises only salon_viewer, with or without meeting_maintenance", () => {
    expect(isLimitedHubUser(salon)).toBe(true);
    expect(isLimitedHubUser(maintenance)).toBe(true);
    expect(isLimitedHubUser(["meeting_maintenance"])).toBe(false);
    expect(isLimitedHubUser(["salon_viewer", "meeting_stc_dm"])).toBe(false);
    expect(isLimitedHubUser(["salon_viewer", "hub_admin"])).toBe(false);
    expect(isLimitedHubUser(["salon_editor", "salon_viewer"])).toBe(false);
    expect(isLimitedHubUser([])).toBe(false);
    expect(isLimitedHubUser(null)).toBe(false);
    expect(isLimitedHubUser("error")).toBe(false);
    expect(hubNavMode(salon)).toBe("salon");
    expect(hubNavMode(maintenance)).toBe("maintenance");
    expect(hubNavMode(["meeting_stc_dm"])).toBe("managers");
    expect(hubNavMode(["hub_admin"])).toBe("full");
    expect(hubNavMode(["salon_viewer", "meeting_leadership"])).toBe("full");
    expect(hubNavMode("error")).toBe("full");
  });

  it("sends a salon-only person to Salon Details, Leases and AI Training, and nowhere else", () => {
    for (const p of ["/salon", "/salon/details", "/leases", "/leases/book", "/ai-training", "/ai-training/claude/lesson-1", "/account/password", "/notifications", "/notifications/settings", "/assistant-questions", "/logout"]) {
      expect(authDecision(p, "", salon)).toEqual({ action: "next" });
    }
    for (const p of ["/api/assistant", "/api/voice", "/api/voice/stream"]) expect(authDecision(p, "", salon)).toEqual({ action: "next" });
    for (const p of blocked) expect(authDecision(p, "", salon)).toEqual({ action: "redirect", to: "/salon" });
    expect(authDecision("/meetings/maintenance", "", salon)).toEqual({ action: "redirect", to: "/salon" });
    expect(authDecision("/login", "", salon)).toEqual({ action: "redirect", to: "/salon" });
    expect(isLimitedPath("/salon/../financials", salon)).toBe(false);
  });

  it("lets a Maintenance salon viewer open only the Maintenance L10, plus Salon, Leases and AI Training", () => {
    for (const p of ["/salon", "/leases", "/ai-training", "/meetings", "/meetings/calendar", "/meetings/maintenance", "/meetings/maintenance/history/3", "/meetings/maintenance/report", "/meetings/recaps", "/account/password", "/assistant-questions"]) {
      expect(authDecision(p, "", maintenance)).toEqual({ action: "next" });
    }
    for (const p of ["/", "/meetings/leadership", "/meetings/stc-dm", "/meetings/bcs-dm", "/meetings/bcs-gm", "/meetings/stc-sd-one", "/meetings/tracker", "/meetings/org-chart", "/meetings/report", "/financials", "/business-plan", "/org-chart", "/reporting", "/meetings/maintenancex", "/api/other"]) {
      expect(authDecision(p, "", maintenance)).toEqual({ action: "redirect", to: "/salon" });
    }
    expect(afterLoginPath("/financials", maintenance)).toBe("/salon");
    expect(afterLoginPath("/meetings/maintenance", maintenance)).toBe("/meetings/maintenance");
    expect(afterLoginPath("/ai-training/claude/week-1", salon)).toBe("/ai-training/claude/week-1");
    expect(afterLoginPath("/", salon)).toBe("/salon");
  });

  it("limits the assistant question log to their own rows, and leaves admins and leadership on the team log", () => {
    expect(questionLogUserFilter(salon, "user-a")).toBe("user-a");
    expect(questionLogUserFilter(maintenance, "user-b")).toBe("user-b");
    expect(questionLogUserFilter("error", "user-a")).toBe("user-a");
    expect(questionLogUserFilter(["hub_admin"], "admin")).toBeNull();
    expect(questionLogUserFilter(["meeting_leadership", "salon_viewer"], "lead")).toBeNull();
    expect(questionLogUserFilter(["meeting_stc_dm"], "dm")).toBeNull();
    expect(questionLogUserFilter(salon, null)).toBeNull();
  });
});
