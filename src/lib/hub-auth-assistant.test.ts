import { describe, expect, it } from "vitest";
import { authDecision } from "./hub-auth";

/*
 * The Leadership Assistant bubble renders on every page (src/app/layout.tsx), /meetings/** included, and calls
 * /api/assistant (chat), /api/voice (mic availability and recordings) and /api/voice/stream (live dictation). A
 * meetings-only person was redirected to /meetings on those calls, so the panel got HTML and said "offline".
 */
describe("the assistant's API for meetings-only people", () => {
  const mgr = ["meeting_stc_dm"];
  const paths = ["/api/assistant", "/api/voice", "/api/voice/stream"];

  it("lets the assistant and mic API through for a meetings-only person", () => {
    for (const p of paths) expect(authDecision(p, "", mgr)).toEqual({ action: "next" });
  });

  it("still redirects every other API path and look-alike to /meetings", () => {
    for (const p of ["/api/other", "/api/assistant/", "/api/assistant/x", "/api/assistantx", "/api/voice/", "/api/voice/other", "/api/voice/stream/x", "/api/voice2", "/api/assistant/../salon"]) {
      expect(authDecision(p, "", mgr)).toEqual({ action: "redirect", to: "/meetings" });
    }
  });

  it("keeps signed-out visitors, people without a role and unreadable roles out", () => {
    for (const p of paths) {
      expect(authDecision(p, "", null)).toMatchObject({ action: "redirect", to: expect.stringMatching(/^\/login/) });
      expect(authDecision(p, "", [])).toEqual({ action: "redirect", to: "/no-access" });
      expect(authDecision(p, "", "error")).toEqual({ action: "unavailable" });
    }
  });

  it("is unchanged for admins and salon roles", () => {
    for (const roles of [["hub_admin"], ["salon_viewer"], ["meeting_stc_dm", "salon_viewer"]]) {
      for (const p of paths) expect(authDecision(p, "", roles)).toEqual({ action: "next" });
    }
  });
});
