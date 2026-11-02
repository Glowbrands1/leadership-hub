import { describe, expect, it } from "vitest";
import { salonDataBlockedReason } from "./access";
import { indexDiscrepancies } from "./discrepancies";
import { isSalonV2Enabled } from "./feature-flag";
import { resolveView, viewHref } from "./navigation";
import { makeFixture } from "./test-fixture";

const codes = new Set(["KS-OP", "NE-LO"]);
const params = (q: string) => new URLSearchParams(q);

describe("resolveView", () => {
  it("opens the salon and tab named in the URL", () => {
    expect(resolveView(params("salon=NE-LO&tab=plan&room=15"), codes)).toEqual({ salon: "NE-LO", tab: "plan", room: "15", fromUrl: true });
  });

  it("falls back to the Portfolio for an unknown salon or tab", () => {
    expect(resolveView(params("salon=XX-NOPE&tab=nope"), codes)).toEqual({ salon: "PORTFOLIO", tab: null, room: null, fromUrl: false });
  });

  it("maps the old Salon page's location links", () => {
    expect(resolveView(params("location=overland-park&tab=hvac"), codes)).toMatchObject({ salon: "KS-OP", tab: "hvac", fromUrl: true });
    expect(resolveView(params("location=overland-park&tab=floorplan"), codes)).toMatchObject({ salon: "KS-OP", tab: "plan" });
    expect(resolveView(params("location=overland-park&tab=team"), codes)).toMatchObject({ salon: "KS-OP", tab: "overview" });
    expect(resolveView(params("location=omaha-west"), codes)).toMatchObject({ salon: "PORTFOLIO", tab: null, fromUrl: true });
    expect(resolveView(params("location=omaha-west&tab=hvac"), codes)).toMatchObject({ salon: "PORTFOLIO", tab: "porthvac" });
  });

  it("honors an original-style #CODE link", () => {
    expect(resolveView(params(""), codes, "#NE-LO")).toMatchObject({ salon: "NE-LO", fromUrl: true });
    expect(resolveView(params(""), codes, "#nothing")).toMatchObject({ salon: "PORTFOLIO", fromUrl: false });
  });

  it("builds shareable links", () => {
    expect(viewHref("/salon", { salon: "NE-LO", tab: "plan", room: "15" })).toBe("/salon?salon=NE-LO&tab=plan&room=15");
    expect(viewHref("/salon", { salon: "PORTFOLIO", tab: "portfolio" })).toBe("/salon?salon=PORTFOLIO&tab=portfolio");
  });
});

describe("feature flag", () => {
  it("is off unless explicitly turned on", () => {
    expect(isSalonV2Enabled({})).toBe(false);
    expect(isSalonV2Enabled({ SALON_V2: "" })).toBe(false);
    expect(isSalonV2Enabled({ SALON_V2: "off" })).toBe(false);
    expect(isSalonV2Enabled({ SALON_V2: "on" })).toBe(true);
    expect(isSalonV2Enabled({ SALON_V2: "TRUE" })).toBe(true);
    expect(isSalonV2Enabled({ SALON_V2: "1" })).toBe(true);
  });
});

describe("data access guard", () => {
  it("never serves salon data on Production before sign-in exists", () => {
    expect(salonDataBlockedReason({ VERCEL_ENV: "production" })).toMatch(/not served on Production/);
    expect(salonDataBlockedReason({ VERCEL_ENV: "preview" })).toBeNull();
    expect(salonDataBlockedReason({})).toBeNull();
  });
});

describe("discrepancy index", () => {
  const idx = indexDiscrepancies(makeFixture().HUB.discrepancies);

  it("links discrepancies to rooms, salons, HVAC units and actions", () => {
    expect(idx.forRoom("KS-TST", "2").map((d) => d.id)).toEqual(["D-T1"]);
    expect(idx.forRoom("KS-TST", "1")).toEqual([]);
    expect(idx.forRoom("KS-TST", null)).toEqual([]);
    expect(idx.forSalon("KS-TST").map((d) => d.id)).toEqual(["D-T1", "L-T1", "L-T3"]);
    expect(idx.forDocument("KS-TST", "Updates/Testville Notice.pdf").map((d) => d.id)).toEqual(["L-T3"]);
    expect(idx.forDocument("KS-TST", "Testville 1.1 Lease.pdf")).toEqual([]);
    expect(idx.forHvac("TST-1").map((d) => d.id)).toEqual(["D-T2"]);
    expect(idx.forAction(1).map((d) => d.id)).toEqual(["L-T1"]);
    expect(idx.portfolio.map((d) => d.id)).toEqual(["L-T2"]);
  });
});
