import { describe, expect, it } from "vitest";
import { canonicalName, checkSources, sourceKind, validateSourceFiles } from "./sources";

describe("source file names", () => {
  it("treats spaces and underscores as the same and stores the names the parser looks for", () => {
    expect(sourceKind("Lease Portfolio Master (Sep 11).xlsx")).toBe("leases");
    expect(sourceKind("lease portfolio_master.xlsx")).toBe("leases");
    expect(canonicalName("Lease Portfolio Master (Sep 11).xlsx")).toBe("Lease_Portfolio_Master (Sep 11).xlsx");
    expect(canonicalName("Lease_Portfolio_Master.xlsx")).toBe("Lease_Portfolio_Master.xlsx");
    expect(canonicalName("SALON_DETAILS (August 31, 2026).xlsx")).toBe("SALON DETAILS (August 31, 2026).xlsx");
    expect(canonicalName("Assets_Export_20261006.csv")).toBe("Assets Export_20261006.csv");
    expect(canonicalName("HVAC_Quick_Reference - Sun Tan City.xlsx")).toBe("HVAC Quick Reference - Sun Tan City.xlsx");
    expect(canonicalName("lease docs.json")).toBe("lease_docs.json");
    expect(canonicalName("other.xlsx")).toBe("other.xlsx");
  });
  it("checks a chosen set: missing, extra and doubled files", () => {
    const names = ["SALON DETAILS.xlsx", "Assets Export.csv", "Lease_Portfolio_Master.xlsx", "HVAC Quick Reference.xlsx"];
    expect(checkSources(names).ok).toBe(true);
    const c = checkSources([...names.slice(0, 2), "notes.txt", "Assets Export 2.csv"]);
    expect(c).toMatchObject({ ok: false, missing: ["leases", "hvacref"], extra: ["notes.txt"], duplicate: ["assets"] });
  });
  it("says what is wrong in plain words", () => {
    expect(validateSourceFiles([{ name: "x.txt", size: 1 }])?.message).toContain("is not one of the files we need");
    expect(validateSourceFiles([{ name: "SALON DETAILS.xlsx", size: 1 }])?.message).toBe("Still missing: Equipment export (CSV), Lease portfolio master (Excel), HVAC quick reference (Excel)");
  });
});
