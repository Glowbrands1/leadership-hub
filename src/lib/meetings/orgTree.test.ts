import { describe, expect, it } from "vitest";
import { ORG_ROLES } from "@/lib/data/org";
import { branchIds, buildOrgTree, countSeats, initials, isOpenSeat } from "./orgTree";

describe("company org tree", () => {
  const root = buildOrgTree(ORG_ROLES)!;

  it("nests all 43 seats under the CEO", () => {
    expect(root.title).toBe("CEO / Visionary");
    expect(countSeats(root).seats).toBe(ORG_ROLES.length);
    expect(ORG_ROLES.length).toBe(43);
    expect(root.children.map((c) => c.title)).toEqual(["Executive Vice President", "Chief Financial Operator", "STC RDO", "BCS RDO", "Marketing Manager"]);
  });

  it("puts each seat under the nearest seat one level up", () => {
    const evp = root.children[0];
    const maint = evp.children.find((c) => c.title === "Maintenance Manager")!;
    expect(maint.children.map((c) => c.name)).toEqual(["Jon Baumgartner", "Caden Bowen", null]);
    expect(evp.children.find((c) => c.title === "Payroll & Benefits Coordinator")!.children).toHaveLength(1);
  });

  it("counts open seats and shows responsibilities where the seat has them", () => {
    expect(countSeats(root).open).toBe(ORG_ROLES.filter((r) => !r.name).length);
    expect(isOpenSeat({ name: null })).toBe(true);
    expect(root.responsibilities).toContain("Strategic Dev");
  });

  it("expands every branch and no leaf", () => {
    const ids = branchIds(root);
    expect(ids).toContain(root.id);
    expect(ids).not.toContain("o-3");
  });

  it("makes initials", () => {
    expect(initials("Curt Bowen")).toBe("CB");
    expect(initials(null)).toBe("—");
  });
});
