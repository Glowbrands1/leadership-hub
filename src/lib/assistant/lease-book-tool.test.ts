import { describe, expect, it } from "vitest";
import { LEASE_BOOK } from "../data/lease-book";
import { findStore, makeLeaseBookTool, summarizeLeaseBook, tenantScores, urgencyLabel } from "./lease-book-tool";

const TODAY = "2026-11-23";
type Out = { source: string; href: string; data: Record<string, unknown> };
const run = async (input: unknown) => {
  const t = makeLeaseBookTool(() => TODAY);
  return (await t.execute!(input as never, { toolCallId: "t", messages: [] } as never)) as Out;
};

describe("getLeaseBook", () => {
  it("overview lists every BCS store soonest deadline first, with days left and urgency", async () => {
    const r = await run({});
    expect(r.href).toBe("/leases");
    const stores = r.data.stores as { store: string; daysUntilNoticeDeadline: number; urgency: string; nextAction: string }[];
    expect(stores).toHaveLength(7);
    expect(stores[0]).toMatchObject({ store: "Dodge", daysUntilNoticeDeadline: -52, urgency: "Past due" });
    expect(stores[0].nextAction).toMatch(/call the landlord/);
    expect(r.data.caution).toMatch(/signed originals/);
  });

  it("filters the overview to deadlines within a window", () => {
    const r = summarizeLeaseBook(LEASE_BOOK, "overview", TODAY, { withinDays: 365 }) as { stores: { store: string }[] };
    expect(r.stores.map((s) => s.store)).toEqual(["Dodge", "Grand Island", "Bellevue"]);
  });

  it("compare rates every term per store and scores the tenant side", () => {
    const r = summarizeLeaseBook(LEASE_BOOK, "compare", TODAY) as { terms: { term: string; byStore: { rating: string }[] }[] };
    expect(r.terms).toHaveLength(12);
    expect(r.terms[0].byStore).toHaveLength(7);
    expect(tenantScores(LEASE_BOOK)[0]).toEqual({ store: "Kearney", score: 18, outOf: 24 });
  });

  it("store returns the full abstract and the documents on file", async () => {
    const r = await run({ part: "store", store: "grand island" });
    expect(r.source).toBe("BCS Lease Book · grand island");
    const d = r.data as { summary: { store: string }; fullAbstract: { renewal_negotiation_levers: string[] }; documentsOnFile: { title: string; uploaded: boolean }[] };
    expect(d.summary.store).toBe("Grand Island");
    expect(d.fullAbstract.renewal_negotiation_levers.length).toBeGreaterThan(0);
    expect(d.documentsOnFile[0]).toEqual({ title: "4. Lease Agreement (Grand Island, NE) 7.2.21", note: undefined, uploaded: false });
    expect((await run({ part: "store", store: "Nowhere" })).data.error).toMatch(/No BCS store/);
  });

  it("flags the Lease portfolio tab as sample data", async () => {
    const r = await run({ part: "portfolio" });
    expect(r.data.warning).toMatch(/SAMPLE/);
  });

  it("matches stores by name, key or city and labels urgency", () => {
    expect(findStore(LEASE_BOOK, "Lee's Summit")).toBe("lees-summit");
    expect(findStore(LEASE_BOOK, "omaha")).toBe("dodge");
    expect([urgencyLabel(-1), urgencyLabel(100), urgencyLabel(500), urgencyLabel(900)]).toEqual(["Past due", "Due within 12 months", "Due in 1–2 years", "More than 2 years out"]);
  });
});
