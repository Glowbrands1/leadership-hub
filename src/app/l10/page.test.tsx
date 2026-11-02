import { describe, expect, it, vi } from "vitest";

const permanentRedirect = vi.fn();
vi.mock("next/navigation", () => ({
  permanentRedirect: (to: string) => {
    permanentRedirect(to);
    throw new Error("NEXT_REDIRECT");
  },
}));

import L10Page from "./page";

describe("/l10", () => {
  it("sends old links and bookmarks permanently to /meetings", () => {
    expect(() => L10Page()).toThrow("NEXT_REDIRECT");
    expect(permanentRedirect).toHaveBeenCalledWith("/meetings");
  });
});
