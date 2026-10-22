import { describe, expect, it } from "vitest";
import {
  counts,
  daysText,
  daysTo,
  docTag,
  fmtDate,
  fmtTons,
  hvacAge,
  hvacStats,
  leaseTiles,
  modelCensus,
  money,
  planGeometry,
  portfolioTotals,
  roomPlanLabel,
  salonsByState,
  sqftPerTon,
  statusKind,
  systemCards,
  todayInCentral,
  whoClass,
} from "./calc";
import { TODAY, makeFixture } from "./test-fixture";
import type { EquipView } from "./calc";
import type { Room } from "./types";

const data = makeFixture();
const tst = data.SALONS["KS-TST"];

describe("salon counts", () => {
  it("counts numbered rooms by level, spa devices and empty rooms like the original", () => {
    expect(counts(tst)).toEqual({ rooms: 5, uv: 2, spray: 1, spa: 1, spaRooms: 1, empty: 1 });
  });

  it("totals the portfolio", () => {
    const t = portfolioTotals(data, TODAY);
    expect(t).toMatchObject({ rooms: 6, uv: 3, spray: 1, spa: 1, empty: 1, gaps: 1, rtus: 2, tons: 7.5, old: 1 });
  });

  it("orders salons by state, then source order", () => {
    expect(salonsByState(data).map((s) => s.code)).toEqual(["KS-TST", "NE-DMO"]);
  });

  it("builds the bed census in level order", () => {
    expect(modelCensus(data).map((r) => [r.model, r.n, r.salons])).toEqual([
      ["demo4", 1, ["KS-TST"]],
      ["demovpro", 1, ["KS-TST"]],
      ["demo2", 2, ["KS-TST", "NE-DMO"]],
      ["demospa", 1, ["KS-TST"]],
    ]);
  });
});

describe("HVAC", () => {
  it("computes age from the manufacture year against today, not a fixed year", () => {
    expect(hvacAge({ mfg: "Jun 2009" }, "2026-10-22")).toBe(17);
    expect(hvacAge({ mfg: "Jun 2009" }, "2027-01-01")).toBe(18);
    expect(hvacAge({ mfg: "" }, TODAY)).toBeNull();
  });

  it("summarizes active units only", () => {
    expect(hvacStats(tst, TODAY)).toEqual({ n: 2, tons: 7.5, old: 1, ages: [17] });
  });

  it("formats tons and sq ft per ton like the original", () => {
    expect(fmtTons(7.5)).toBe("7.5");
    expect(fmtTons(12)).toBe("12");
    expect(sqftPerTon("2,000", 7.5)).toBe(267);
    expect(sqftPerTon(null, 7.5)).toBeNull();
  });
});

describe("dates and lease helpers", () => {
  it("counts whole days, negative when past", () => {
    expect(daysTo("2026-10-23", TODAY)).toBe(1);
    expect(daysTo("2026-04-30", TODAY)).toBe(-175);
    expect(daysTo("", TODAY)).toBeNull();
    expect(daysText(-3)).toBe("3 days past");
    expect(daysText(0)).toBe("today");
    expect(daysText(10)).toBe("10 days");
  });

  it("formats dates as the original did", () => {
    expect(fmtDate("2026-04-30")).toBe("Apr 30, 2026");
    expect(fmtDate("")).toBe("—");
  });

  it("classifies status and who-pays text", () => {
    expect(statusKind("ACTION NOW")).toBe("now");
    expect(statusKind("OK")).toBe("ok");
    expect(statusKind("WATCH")).toBe("watch");
    expect(whoClass("Landlord")).toBe("ll");
    expect(whoClass("Us, up to the limit")).toBe("amb");
    expect(whoClass("Us")).toBe("us");
  });

  it("tags lease documents exactly as the original, including its pattern quirk", () => {
    expect(docTag("Demo 1.1 Lease.pdf")).toBe("Lease");
    expect(docTag("Demo 1.2 First Amendment.pdf")).toBe("Amendment");
    expect(docTag("Demo Notice of Exercising Option to Renew.pdf")).toBe("Option");
    expect(docTag("Demo Consent to Assignment.pdf")).toBe("Assignment");
    // The original's /lease\b/ was written with a literal backspace, so this is "Notice" there too.
    expect(docTag("Demo 3.4 Addemdum to Lease 7.29.17.pdf")).toBe("Amendment");
    expect(docTag("Demo 4 Lease Summary.pdf")).toBe("Notice");
  });

  it("computes the portfolio lease tiles", () => {
    const t = leaseTiles(data, TODAY);
    expect(t).toMatchObject({ expiring: 1, noOption: 1, landlordReplaces: 1, caps: 1, noAudit: 1 });
    expect(t.billTotal).toEqual({ lo: 100, hi: 250.5 });
    expect(money(t.billTotal.hi)).toBe("$250.50");
  });

  it("gives today's date in Central time", () => {
    expect(todayInCentral(new Date("2026-10-23T03:00:00Z"))).toBe("2026-10-22");
  });
});

describe("floor plan", () => {
  const view = (r: Room): EquipView[] => (r.equip ?? []).map((e) => ({ ...e, m: data.MODELS[e.model] }));

  it("labels a bed room with the model's short name", () => {
    const r = tst.rooms[0];
    expect(roomPlanLabel(r, view(r))).toMatchObject({ numText: "1", sub: "Instant 1000", sub2: "", title: "Room 1 · Instant 1000" });
  });

  it("prefers the map label and splits it over two lines when it does not fit", () => {
    const r: Room = { ...tst.rooms[2], w: 50, h: 60 };
    const lab = roomPlanLabel(r, view(r));
    expect([lab.sub, lab.sub2]).toEqual(["Wellness", "Room"]);
    expect(lab.title).toBe("Room 3 · Wellness Room");
  });

  it("puts a map label inline in a short, wide room", () => {
    const r: Room = { ...tst.rooms[2], w: 200, h: 26 };
    expect(roomPlanLabel(r, view(r))).toMatchObject({ numText: "3 · Wellness Room", sub: "", smallNum: true });
  });

  it("shows no sub-label in an empty room", () => {
    const r = tst.rooms[3];
    expect(roomPlanLabel(r, view(r)).sub).toBe("");
  });

  it("places a door above the top wall as a bar on that wall", () => {
    const g = planGeometry(tst);
    expect(g.doors[0].bar).toEqual({ x: 24, y: -3, w: 52, h: 6, rx: 2 });
    expect(g.viewBox).toBe("-28 -64 336 202");
  });
});

describe("safety and systems", () => {
  it("lists map fixtures, the TV card and legend items not placed on the map", () => {
    expect(systemCards(tst).map((c) => [c.key, c.n, c.legend])).toEqual([
      ["TV", 0, ""],
      ["EX", 1, "Exit sign"],
      ["E", 0, "Emergency light"],
    ]);
  });
});
