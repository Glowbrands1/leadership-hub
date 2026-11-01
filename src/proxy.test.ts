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
  it("leaves a hub admin and a salon role untouched", () => {
    for (const r of [["hub_admin"], ["salon_viewer"], ["meeting_bcs_dm", "salon_viewer"]]) expect(authDecision("/salon", "", r)).toEqual({ action: "next" });
  });
});

describe("proxy and the change-password page", () => {
  it("gates /account/password like any page", () => {
    expect(gated("/account/password")).toBe(true);
  });
});
