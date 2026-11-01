import { describe, expect, it } from "vitest";
import { DEFAULT_ASK_BUBBLES_URL, DEFAULT_ASK_SUNNY_URL, resolveAppLinks, safeAppUrl } from "./app-links";

describe("app links", () => {
  it("lists the hub (current), Ask Sunny and Ask Bubbles with the production addresses by default", () => {
    const links = resolveAppLinks({});
    expect(links.map((l) => [l.label, l.href, l.current])).toEqual([
      ["Leadership Hub", "/", true],
      ["Ask Sunny", "https://ask-sunny.vercel.app", false],
      ["Ask Bubbles", "https://askbubbles.vercel.app", false],
    ]);
    expect(DEFAULT_ASK_SUNNY_URL).toBe("https://ask-sunny.vercel.app");
    expect(DEFAULT_ASK_BUBBLES_URL).toBe("https://askbubbles.vercel.app");
  });
  it("uses the settings when they are given", () => {
    const links = resolveAppLinks({ sunny: "https://sunny.example.test/app", bubbles: " http://localhost:3001 " });
    expect(links[1].href).toBe("https://sunny.example.test/app");
    expect(links[2].href).toBe("http://localhost:3001");
  });
  it("never turns a bad setting into a link: empty, malformed, javascript: and data: fall back", () => {
    for (const bad of ["", "   ", "not a url", "javascript:alert(1)", "data:text/html,hi", "ftp://x.test", undefined]) {
      expect(safeAppUrl(bad as string | undefined, "https://fallback.test")).toBe("https://fallback.test");
    }
  });
});
