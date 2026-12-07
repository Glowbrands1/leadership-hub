import { describe, expect, it } from "vitest";
import { ORG_ROLES } from "@/lib/data/org";
import { branchIds, buildOrgTree, countSeats, initials, isOpenSeat } from "./orgTree";

describe("company org tree", () => {
  const root = buildOrgTree(ORG_ROLES)!;

  it("nests all 43 seats under the CEO", () => {
    expect(root.title).toBe("Visionary/CEO");
    expect(countSeats(root).seats).toBe(ORG_ROLES.length);
    expect(ORG_ROLES.length).toBe(43);
    expect(root.children.map((c) => c.title)).toEqual(["Executive Vice President of People and Operations", "Chief Financial Operator", "STC RDO", "BCS RDO", "Marketing Manager"]);
    // The counts on the page stay the same: 43 seats, 25 open. Changed on purpose 7 Dec 2026: 26 open, since STC DMIT —
    // NE is open (Rachael Dugan is no longer with the company).
    expect(countSeats(root)).toMatchObject({ seats: 43, open: 26 });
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

  it("the six top seats match the user's Leadership Team chart (order kept)", () => {
    expect(root.responsibilities?.slice(0, 2)).toEqual(["LMA", "R & D"]);
    expect(root.responsibilities).toHaveLength(7);
    expect(root.children[0].responsibilities?.at(-1)).toBe("Accounting / Book keeping");
    const marketing = root.children.find((c) => c.title === "Marketing Manager")!;
    expect(marketing.responsibilities).toContain("Develop, execute, and manage marketing plans.");
    expect(marketing.responsibilities).toContain("Market Check-ins");
    expect(marketing.responsibilities?.at(-1)).toBe("Inspect, monitor and manage brand and store consistency.");
    // BCS RDO stays an open seat and keeps its responsibilities.
    const bcs = root.children.find((c) => c.title === "BCS RDO")!;
    expect(bcs.name).toBeNull();
    expect(bcs.responsibilities?.length).toBeGreaterThan(0);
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

// Pau, 7 Dec 2026: "make "STC DMIT — NE" an open seat (name: null), don't delete it — the seats under it stay."
describe("STC DMIT — NE is an open seat", () => {
  it("keeps its place and the five SD seats under it, with no name", async () => {
    const { ORG_ROLES } = await import("@/lib/data/org");
    const { buildOrgTree, isOpenSeat } = await import("./orgTree");
    const find = (n: ReturnType<typeof buildOrgTree>, id: string): NonNullable<ReturnType<typeof buildOrgTree>> | null =>
      !n ? null : n.id === id ? n : n.children.reduce<ReturnType<typeof find>>((hit, c) => hit ?? find(c, id), null);
    const seat = find(buildOrgTree(ORG_ROLES), "o-21")!;
    expect(seat.title).toBe("STC DMIT — NE");
    expect(isOpenSeat(seat)).toBe(true);
    expect(seat.children.map((c) => c.title)).toEqual(["SD — Omaha Maple", "SD — Lincoln PL", "SD — Kearney", "SD — Grand Island", "SD — Manhattan"]);
    expect(ORG_ROLES.some((r) => r.name === "Rachael Dugan")).toBe(false);
  });
});
