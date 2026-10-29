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
