import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { authDecision } from "@/lib/hub-auth";
import { config } from "./proxy";

const gated = (url: string) => unstable_doesMiddlewareMatch({ config, url });

describe("proxy matcher", () => {
  it("skips exactly the Python upload function (it checks the caller's role itself)", () => {
    expect(gated("/api/salon_parse")).toBe(false);
  });

  it.each(["/", "/salon", "/salon/details", "/l10", "/leases", "/financials", "/login", "/no-access", "/logout",
    "/api/other", "/api/salon_parse/x", "/api/salon_parse2", "/api/salon_parsex", "/api/salon", "/api"])("gates %s", (url) => {
    expect(gated(url)).toBe(true);
  });

  it("sends signed-out visitors on every gated page or other API path to /login", () => {
    for (const path of ["/", "/salon", "/l10", "/api/other", "/api/salon_parse/x"]) {
      expect(authDecision(path, "", null)).toMatchObject({ action: "redirect", to: expect.stringMatching(/^\/login/) });
    }
  });
});

describe("proxy decision for a meetings-only person (every role is meeting_*)", () => {
  const roles = ["meeting_bcs_dm", "meeting_bcs_gm"];
  it("lets them reach /meetings/** and the open pages only", () => {
    for (const path of ["/meetings", "/meetings/bcs-dm", "/meetings/recaps", "/meetings/org-chart", "/login", "/logout", "/no-access"]) {
      const d = authDecision(path, "", roles);
      expect(d.action === "next" || (path === "/login" && d.action === "redirect")).toBe(true);
    }
  });
  it("sends every other gated page to /meetings (the salon function itself is not gated by the proxy)", () => {
    for (const path of ["/", "/salon", "/l10", "/leases", "/financials", "/business-plan", "/org-chart", "/api/other"]) {
      expect(gated(path)).toBe(true);
      expect(authDecision(path, "", roles)).toEqual({ action: "redirect", to: "/meetings" });
    }
    expect(gated("/api/salon_parse")).toBe(false);
  });
  it("leaves a hub admin and a leadership salon role on Salon Details, and still lets a salon-only person open it", () => {
    for (const r of [["hub_admin"], ["salon_viewer"], ["meeting_bcs_dm", "salon_viewer"]]) expect(authDecision("/salon", "", r)).toEqual({ action: "next" });
    expect(authDecision("/financials", "", ["salon_viewer"])).toEqual({ action: "redirect", to: "/salon" });
    expect(authDecision("/financials", "", ["meeting_bcs_dm", "salon_viewer"])).toEqual({ action: "next" });
  });
});

describe("proxy matcher: the reporting webhook exemption", () => {
  it("exempts exactly /api/reporting/inbound-email (Resend has no session; the route checks its signature first)", () => {
    expect(gated("/api/reporting/inbound-email")).toBe(false);
  });

  it.each([
    "/api/reporting", "/api/reporting/", "/api/reporting/other", "/api/reporting/inbound-email/", "/api/reporting/inbound-email/x",
    "/api/reporting/inbound-email2", "/api/reporting/inbound-emai", "/api/reporting/inbound-email.json", "/api/reporting/../salon",
    "/api/reporting/inbound-email/../other", "/reporting", "/reporting/inbound-email", "/api/inbound-email", "/api/reporting/x/inbound-email",
    "/%61pi/reporting/inbound-email", "/api/reporting/inbound%2Demail",
  ])("still gates %s", (url) => {
    expect(gated(url)).toBe(true);
  });

  it("every Route Handler under src/app/api is either gated or on the reviewed exemption list", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const { join, relative } = await import("node:path");
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/^route\.(ts|js|tsx|jsx)$/.test(name)) found.push("/" + relative(join(process.cwd(), "src/app"), dir).replace(/\\/g, "/"));
      }
    };
    walk(join(process.cwd(), "src/app/api"));
    const open = found.filter((url) => !gated(url));
    // /api/ai-training/sync added 30 Nov 2026 (AI Training published from Ask Sunny / Ask Bubbles; it checks its shared key first).
    // /api/ai-training/notify added 7 Dec 2026 (work submitted in Ask Sunny / Ask Bubbles rings the bell; it checks the review key first).
    // /api/reporting/bcs-intake added 15 Dec 2026 (the nightly BCS report build uploads its workbook; it checks BCS_INTAKE_SECRET first).
    // /api/ai-training/submitters added 15 Dec 2026 (Ask Sunny / Ask Bubbles' Assignments trackers read who submitted here; it checks the review key first).
    expect(open.sort()).toEqual(["/api/ai-training/notify", "/api/ai-training/submitters", "/api/ai-training/sync", "/api/partner/l10", "/api/reporting/bcs-intake", "/api/reporting/inbound-email"]);
  });
});

describe("proxy matcher: the partner API exemption", () => {
  it("exempts exactly /api/partner/l10 (a partner app's server has no Hub session; the route checks its signature first)", () => {
    expect(gated("/api/partner/l10")).toBe(false);
  });

  it.each([
    "/api/partner", "/api/partner/", "/api/partner/l10/", "/api/partner/l10/x", "/api/partner/l102", "/api/partner/l1",
    "/api/partner/l10.json", "/api/partner/l10/../other", "/api/partner/x/l10", "/partner/l10", "/meetings/stc-dm",
    "/%61pi/partner/l10", "/api/partner/L10",
  ])("still gates %s", (url) => {
    expect(gated(url)).toBe(true);
  });
});

describe("proxy matcher: the AI Training sync exemption", () => {
  it("exempts exactly /api/ai-training/sync (Ask Sunny's or Ask Bubbles' server has no Hub session; the route checks its key first)", () => {
    expect(gated("/api/ai-training/sync")).toBe(false);
  });

  it.each(["/api/ai-training", "/api/ai-training/", "/api/ai-training/sync/", "/api/ai-training/sync/x", "/api/ai-training/sync2", "/api/ai-training/syncx", "/ai-training", "/ai-training/sync", "/api/ai-training/SYNC"])(
    "still gates %s",
    (url) => {
      expect(gated(url)).toBe(true);
    },
  );
});

describe("proxy matcher: the AI Training notify exemption", () => {
  it("exempts exactly /api/ai-training/notify (Ask Sunny's or Ask Bubbles' server has no Hub session; the route checks its key first)", () => {
    expect(gated("/api/ai-training/notify")).toBe(false);
  });

  it("exempts exactly /api/ai-training/submitters (the trackers in Ask Sunny / Ask Bubbles call it with no Hub session; the route checks its key first)", () => {
    expect(gated("/api/ai-training/submitters")).toBe(false);
    expect(gated("/api/ai-training/submitters/x")).toBe(true);
    expect(gated("/api/ai-training/submittersx")).toBe(true);
  });

  it.each(["/api/ai-training/notify/", "/api/ai-training/notify/x", "/api/ai-training/notifyx", "/ai-training/notify", "/api/ai-training/NOTIFY"])("still gates %s", (url) => {
    expect(gated(url)).toBe(true);
  });
});

describe("proxy and the change-password page", () => {
  it("gates /account/password like any page", () => {
    expect(gated("/account/password")).toBe(true);
  });
});

describe("proxy matcher: the BCS intake exemption", () => {
  it("exempts exactly /api/reporting/bcs-intake (the report server has no Hub session; the route checks its key first)", () => {
    expect(gated("/api/reporting/bcs-intake")).toBe(false);
  });

  it.each([
    "/api/reporting/bcs-intake/", "/api/reporting/bcs-intake/x", "/api/reporting/bcs-intakex", "/api/reporting/bcs-intak", "/api/reporting/bcs-intake.json",
    "/api/reporting/x/bcs-intake", "/api/bcs-intake", "/reporting/bcs-intake", "/api/reporting/BCS-INTAKE", "/%61pi/reporting/bcs-intake", "/financials",
  ])("still gates %s", (url) => {
    expect(gated(url)).toBe(true);
  });
});
