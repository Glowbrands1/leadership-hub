import { describe, expect, it } from "vitest";
import { PORTFOLIO } from "./calc";
import { movedLeaseHref, stcLeaseHref } from "./navigation";

describe("Salon Details tabs that moved to Leases → STC Lease Book", () => {
  it("send a salon's Lease and Documents tabs to that salon in the STC Lease Book", () => {
    expect(movedLeaseHref("KS-TST", "lease")).toBe("/leases/stc?salon=KS-TST");
    expect(movedLeaseHref("KS-TST", "docs")).toBe("/leases/stc?salon=KS-TST&view=docs");
    expect(movedLeaseHref("KS-TST", "documents")).toBe("/leases/stc?salon=KS-TST&view=docs"); // the old page's tab name
  });

  it("send the portfolio Leases tab to the book's overview", () => {
    expect(movedLeaseHref(PORTFOLIO, "portleases")).toBe("/leases/stc");
    expect(movedLeaseHref(null, "portleases")).toBe("/leases/stc");
    expect(movedLeaseHref(null, "lease")).toBe("/leases/stc");
  });

  it("leave every other tab in Salon Details", () => {
    for (const t of ["overview", "plan", "hvac", "gaps", "porthvac", "allgaps", null, undefined]) expect(movedLeaseHref("KS-TST", t)).toBeNull();
  });

  it("encode the salon code", () => {
    expect(stcLeaseHref("KS TST&x")).toBe("/leases/stc?salon=KS+TST%26x");
    expect(stcLeaseHref()).toBe("/leases/stc");
  });
});
