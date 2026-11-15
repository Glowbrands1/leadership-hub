import { describe, expect, it } from "vitest";
import { solvedOwner, solvedTitle } from "./types";

// A recap's solved issues are plain titles (older recaps) or { title, owner } (newer ones); readers take both.
describe("solved issues on a recap", () => {
  it("reads a title and owner from either shape, and tolerates anything malformed", () => {
    expect(solvedTitle("Old title")).toBe("Old title");
    expect(solvedOwner("Old title")).toBe("");
    expect(solvedTitle({ title: "New title", owner: "Bo Lark" })).toBe("New title");
    expect(solvedOwner({ title: "New title", owner: "Bo Lark" })).toBe("Bo Lark");
    expect(solvedTitle({ title: "No owner" })).toBe("No owner");
    expect(solvedOwner({ title: "No owner" })).toBe("");
    expect(solvedTitle(null)).toBe("");
    expect(solvedTitle({} as never)).toBe("");
  });
});
