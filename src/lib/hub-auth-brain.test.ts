import { describe, expect, it } from "vitest";
import { afterLoginPath, authDecision, canManageBrain } from "./hub-auth";

const ALLOWED = [["hub_admin"], ["meeting_leadership"], ["ai_training_editor", "hub_admin"], ["meeting_leadership", "salon_viewer"]];
const REFUSED = [[], ["meeting_stc_dm"], ["meeting_bcs_dm", "meeting_bcs_gm"], ["salon_viewer"], ["meeting_maintenance", "salon_viewer"], ["salon_editor"], ["ai_training_editor"]];

describe("who may open /admin/brain", () => {
  it.each(ALLOWED)("%j may", (...roles) => {
    expect(canManageBrain(roles)).toBe(true);
    expect(authDecision("/admin/brain", "", roles)).toEqual({ action: "next" });
  });
  it.each(REFUSED.map((r) => [r]))("%j gets a 404, not a redirect", (roles) => {
    expect(canManageBrain(roles)).toBe(false);
    expect(authDecision("/admin/brain", "", roles)).toEqual({ action: "not-found" });
    expect(authDecision("/admin/brain/x", "", roles)).toEqual({ action: "not-found" });
  });
  it("signed out goes to sign-in like every page; unreadable roles fail closed", () => {
    expect(authDecision("/admin/brain", "", null)).toEqual({ action: "redirect", to: "/login?next=%2Fadmin%2Fbrain" });
    expect(authDecision("/admin/brain", "", "error")).toEqual({ action: "unavailable" });
    expect(canManageBrain("error")).toBe(false);
    expect(canManageBrain(null)).toBe(false);
  });
  it("a leader whose only role is the Leadership L10 lands there after signing in, and nowhere else new", () => {
    expect(afterLoginPath("/admin/brain", ["meeting_leadership"])).toBe("/admin/brain");
    expect(afterLoginPath("/admin/brain", ["meeting_stc_dm"])).toBe("/meetings");
    expect(authDecision("/financials", "", ["meeting_leadership"])).toEqual({ action: "redirect", to: "/meetings" });
  });
});
