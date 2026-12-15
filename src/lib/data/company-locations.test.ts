import { describe, expect, it } from "vitest";
import { COMPANIES, COMPANY_LOCATIONS, filterLocations, salonLink, STATES } from "./company-locations";

describe("the real location list", () => {
  it("has 15 Sun Tan City and 7 Buff City Soap locations, each with a unique id", () => {
    expect(COMPANY_LOCATIONS.filter((l) => l.company === "sun-tan-city")).toHaveLength(15);
    expect(COMPANY_LOCATIONS.filter((l) => l.company === "buff-city-soap")).toHaveLength(7);
    expect(new Set(COMPANY_LOCATIONS.map((l) => l.id)).size).toBe(22);
  });
  it("keeps the same town in both companies as two rows, each with its own company", () => {
    for (const town of ["Grand Island", "Kearney"]) {
      const rows = COMPANY_LOCATIONS.filter((l) => l.name === town);
      expect(rows.map((r) => r.company).sort()).toEqual(["buff-city-soap", "sun-tan-city"]);
    }
  });
  it("has the Sun Tan City store numbers and salon codes it was given", () => {
    const byNumber = Object.fromEntries(COMPANY_LOCATIONS.filter((l) => l.storeNumber).map((l) => [l.storeNumber, l.salonCode]));
    expect(byNumber).toEqual({
      "0306": "MO-WOR", "0307": "NE-GI", "0309": "NE-KEA", "0310": "NE-L27", "0311": "NE-LO", "0312": "NE-LPL", "0313": "NE-OM", "0314": "NE-OC",
      "0394": "MO-LIB", "0410": "NE-OP", "0462": "KS-MAN", "0463": "KS-SHA", "0468": "KS-LAW", "0476": "KS-OP", "0495": "MO-STJ",
    });
  });
  it("has the Buff City Soap Woven numbers (none for Dawley Farms) and no salon codes", () => {
    const bcs = COMPANY_LOCATIONS.filter((l) => l.company === "buff-city-soap");
    expect(Object.fromEntries(bcs.map((l) => [`${l.state} ${l.name}`, l.wovenNumber ?? null]))).toEqual({
      "NE Grand Island": "123", "MO Lee's Summit": "219", "NE Omaha Dodge": "225", "SD Sioux Falls": "264", "NE Kearney": "66", "NE Bellevue": "67", "SD Dawley Farms": null,
    });
    expect(bcs.some((l) => l.salonCode)).toBe(false);
  });
  it("carries only names, numbers, company and state: no people, districts or figures", () => {
    const allowed = new Set(["id", "name", "company", "state", "storeNumber", "wovenNumber", "salonCode", "leaseBookKey", "bcsStoreNumber"]);
    for (const l of COMPANY_LOCATIONS) for (const k of Object.keys(l)) expect(allowed.has(k)).toBe(true);
  });
  it("has the four states, South Dakota included", () => {
    expect(STATES.map((s) => s.code)).toEqual(["NE", "KS", "MO", "SD"]);
    expect(COMPANIES.map((c) => c.id)).toEqual(["sun-tan-city", "buff-city-soap"]);
  });
});

describe("filterLocations", () => {
  it("filters by company and by state, together", () => {
    expect(filterLocations("ALL", "ALL")).toHaveLength(22);
    expect(filterLocations("sun-tan-city", "ALL")).toHaveLength(15);
    expect(filterLocations("buff-city-soap", "ALL")).toHaveLength(7);
    expect(filterLocations("ALL", "SD").map((l) => l.name)).toEqual(["Sioux Falls", "Dawley Farms"]);
    expect(filterLocations("sun-tan-city", "SD")).toHaveLength(0);
    expect(filterLocations("buff-city-soap", "NE").map((l) => l.name)).toEqual(["Grand Island", "Omaha Dodge", "Kearney", "Bellevue"]);
    expect(filterLocations("ALL", "MO")).toHaveLength(4); // Wornall, Liberty, St Joseph + Lee's Summit
  });
});

describe("salonLink", () => {
  it("opens the real Salon Details page on the HVAC or floorplan tab", () => {
    expect(salonLink("KS-LAW", "hvac")).toBe("/salon/details?salon=KS-LAW&tab=hvac");
    expect(salonLink("NE-L27", "plan")).toBe("/salon/details?salon=NE-L27&tab=plan");
  });
});

describe("Buff City Soap lease book keys", () => {
  it("points every Buff City Soap store at a store in the BCS Lease Book", async () => {
    const { LEASE_BOOK } = await import("./lease-book");
    const bcs = COMPANY_LOCATIONS.filter((l) => l.company === "buff-city-soap");
    for (const l of bcs) expect(LEASE_BOOK.stores[l.leaseBookKey!], l.name).toBeDefined();
    expect(new Set(bcs.map((l) => l.leaseBookKey)).size).toBe(LEASE_BOOK.order.length);
  });
});

describe("Buff City Soap sales store numbers", () => {
  it("matches each Buff City Soap store to its sales-report store by name", async () => {
    const { BCS_STORES } = await import("@/lib/bcs/metrics");
    const bcs = COMPANY_LOCATIONS.filter((l) => l.company === "buff-city-soap");
    expect(Object.fromEntries(bcs.map((l) => [l.name, l.bcsStoreNumber]))).toEqual({
      "Grand Island": "0236", "Lee's Summit": "0219", "Omaha Dodge": "0264", "Sioux Falls": "0225", Kearney: "0066", Bellevue: "0067", "Dawley Farms": "0309",
    });
    for (const l of bcs) expect(BCS_STORES.find((s) => s.number === l.bcsStoreNumber)!.name, l.name).toContain(l.name);
  });
});
